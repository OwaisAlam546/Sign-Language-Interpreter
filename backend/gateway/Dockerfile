# ── SignSpeak AI · gateway (Express API) ─────────────────────
# Production image: prod deps only, non-root `node` user, direct SIGTERM.
FROM node:20-alpine

WORKDIR /app

# Install prod deps first (layer caching) — devDeps like
# mongodb-memory-server are NOT needed when MONGO_URI is set in production.
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --chown=node:node src ./src

ENV NODE_ENV=production
EXPOSE 5000

USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Run seeds separately as a one-off / init step (`npm run seed`) rather than
# wrapping `node` in `sh -c`, so PID 1 receives SIGTERM directly on shutdown.
CMD ["node", "src/server.js"]
