#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
#  deploy.sh — SignSpeak AI production bootstrap & deploy (bare metal)
#  Target: Ubuntu 22.04/24.04 VPS. Idempotent and safe to re-run.
# ─────────────────────────────────────────────────────────────
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/signspeak}"
GIT_REPO="${GIT_REPO:-}"
NODE_MAJOR=20

say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }

# Read a single KEY=VALUE line from .env without evaluating arbitrary shell syntax.
read_env_var() {
  local file="$1" key="$2" default_val="${3:-}"
  if [[ ! -f "$file" ]]; then
    printf '%s' "$default_val"
    return
  fi
  local val
  val="$(grep -E "^${key}=" "$file" | tail -n 1 | cut -d '=' -f 2- || true)"
  val="${val%\"}" ; val="${val#\"}"
  val="${val%\'}" ; val="${val#\'}"
  printf '%s' "${val:-$default_val}"
}

if [[ $EUID -ne 0 ]]; then
  echo "Run as root: sudo bash deploy/deploy.sh"; exit 1
fi

say "1/9  System packages"
apt-get update -qq
apt-get install -y -qq curl ca-certificates gnupg nginx git python3 python3-venv ufw certbot python3-certbot-nginx

if ! command -v node >/dev/null || [[ "$(node -v | sed 's/v\([0-9]*\).*/\1/')" -lt "$NODE_MAJOR" ]]; then
  say "2/9  Node via NodeSource (v${NODE_MAJOR})"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y -qq nodejs
fi
if ! command -v pm2 >/dev/null; then
  npm install -g pm2@latest
fi

say "3/9  Application files"
mkdir -p "$APP_DIR"
if [[ ! -d "$APP_DIR/.git" ]]; then
  if [[ -z "$GIT_REPO" ]]; then
    echo "Set GIT_REPO (e.g. GIT_REPO=https://github.com/OwaisAlam546/Sign-Language-Interpreter.git sudo -E bash deploy/deploy.sh)"
    exit 1
  fi
  git clone "$GIT_REPO" "$APP_DIR"
fi
cd "$APP_DIR"
git pull --ff-only

say "4/9  Environment file (secrets live only on the server)"
if [[ ! -f "$APP_DIR/.env" ]]; then
  cp "$APP_DIR/deploy/.env.production" "$APP_DIR/.env"
  chmod 600 "$APP_DIR/.env"
  echo "!! Fill $APP_DIR/.env with real secrets, then re-run this script."
  exit 0
fi
chmod 600 "$APP_DIR/.env"
ln -sfn "$APP_DIR/.env" "$APP_DIR/backend/gateway/.env"
ln -sfn "$APP_DIR/.env" "$APP_DIR/backend/ai-service/.env"

DOMAIN="$(read_env_var "$APP_DIR/.env" "DOMAIN" "${DOMAIN:-signspeak.example.com}")"
ADMIN_EMAIL="$(read_env_var "$APP_DIR/.env" "ADMIN_EMAIL" "${ADMIN_EMAIL:-}")"
VITE_AI_API_BASE_VAL="$(read_env_var "$APP_DIR/.env" "VITE_AI_API_BASE" "/api/v1/ai")"
VITE_API_BASE_URL_VAL="$(read_env_var "$APP_DIR/.env" "VITE_API_BASE_URL" "")"
GATEWAY_PORT="$(read_env_var "$APP_DIR/.env" "PORT" "5000")"
AI_HOST_VAL="$(read_env_var "$APP_DIR/.env" "AI_HOST" "127.0.0.1")"
AI_PORT_VAL="$(read_env_var "$APP_DIR/.env" "AI_PORT" "8000")"
GATEWAY_INSTANCES_VAL="$(read_env_var "$APP_DIR/.env" "GATEWAY_INSTANCES" "1")"
export PORT="$GATEWAY_PORT" AI_HOST="$AI_HOST_VAL" AI_PORT="$AI_PORT_VAL" GATEWAY_INSTANCES="$GATEWAY_INSTANCES_VAL"

say "5/9  Gateway (Express) — prod deps & idempotent seed"
cd "$APP_DIR/backend/gateway"
npm ci --omit=dev
npm run seed

say "6/9  AI service (FastAPI + TensorFlow) — venv"
cd "$APP_DIR/backend/ai-service"
if [[ ! -d .venv ]]; then
  python3 -m venv .venv
fi
"$APP_DIR/backend/ai-service/.venv/bin/pip" install --no-cache-dir -r requirements.txt

say "7/9  Frontend atomic build"
cd "$APP_DIR/frontend"
npm ci
rm -rf dist_next dist_prev
VITE_AI_API_BASE="$VITE_AI_API_BASE_VAL" VITE_API_BASE_URL="$VITE_API_BASE_URL_VAL" npm run build -- --outDir dist_next
if [[ -d dist ]]; then
  mv dist dist_prev
fi
mv dist_next dist
rm -rf dist_prev

say "8/9  PM2 processes + nginx site"
cd "$APP_DIR"
pm2 startOrReload deploy/ecosystem.config.js --update-env
pm2 save
if ! systemctl is-enabled --quiet pm2-root 2>/dev/null; then
  pm2 startup systemd -u root --hp /root >/dev/null || true
fi

SITE_CONF="/etc/nginx/sites-available/signspeak"
if [[ ! -f "$SITE_CONF" ]] || ! grep -q "ssl_certificate" "$SITE_CONF" || [[ "${FORCE_NGINX_TEMPLATE:-0}" == "1" ]]; then
  cp deploy/nginx/nginx.baremetal.conf "$SITE_CONF"
  sed -i -e "s|SERVER_NAME_PLACEHOLDER|${DOMAIN}|g" -e "s|/opt/signspeak/frontend/dist|${APP_DIR}/frontend/dist|g" "$SITE_CONF"
fi
ln -sf "$SITE_CONF" /etc/nginx/sites-enabled/signspeak
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

say "9/9  Firewall + HTTPS + Health checks"
ufw allow OpenSSH && ufw allow 'Nginx Full' && ufw --force enable || true
if command -v certbot >/dev/null && [[ "$DOMAIN" != "signspeak.example.com" ]] && [[ -n "$ADMIN_EMAIL" ]]; then
  if ! grep -q "ssl_certificate" "$SITE_CONF"; then
    certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$ADMIN_EMAIL" --redirect --hsts
  fi
fi

for attempt in $(seq 1 30); do
  if curl -fsS --max-time 5 "http://127.0.0.1:${GATEWAY_PORT}/health" >/dev/null && \
     curl -fsS --max-time 5 "http://${AI_HOST_VAL}:${AI_PORT_VAL}/health" >/dev/null; then
    break
  fi
  if [[ "$attempt" -eq 30 ]]; then
    echo "Services failed to become healthy within 60s" >&2
    exit 1
  fi
  sleep 2
done

say "Done. Services healthy:"
pm2 status
