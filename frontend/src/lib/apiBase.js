/**
 * Normalizes Vite API environment variables so both empty (same-origin Nginx),
 * "/api" prefix, and external API origin URLs resolve without "/api/api/v1".
 */
function stripTrailingApiSegments(raw) {
  return String(raw || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api(?:\/v1)?$/i, '');
}

export function resolveGatewayV1Base(env = import.meta.env) {
  const origin = stripTrailingApiSegments(env?.VITE_API_BASE_URL);
  return origin ? `${origin}/api/v1` : '/api/v1';
}

export function resolveAiApiBase(env = import.meta.env) {
  const explicitAi = String(env?.VITE_AI_API_BASE || '').trim().replace(/\/+$/, '');
  if (explicitAi) return explicitAi;
  return `${resolveGatewayV1Base(env)}/ai`;
}
