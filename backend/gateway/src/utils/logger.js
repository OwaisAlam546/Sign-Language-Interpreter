// ─────────────────────────────────────────────────────────────
//  utils/logger.js — STRUCTURED LOGGER
//  Plain console-based logger with levels and timestamps.
//  Safely serializes Error instances without dumping Axios secrets.
// ─────────────────────────────────────────────────────────────
const env = require('../config/env');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[env.logLevel] || 20;

function safeMeta(meta) {
  if (meta === undefined || meta === null) return undefined;
  if (meta instanceof Error) {
    return {
      err: {
        name: meta.name,
        message: meta.message,
        code: meta.code,
        status: meta.status || meta.response?.status,
        stack: env.isProd ? undefined : meta.stack,
      },
    };
  }
  if (typeof meta === 'object') return meta;
  return { detail: String(meta) };
}

function safeStringify(obj) {
  try {
    return JSON.stringify(obj);
  } catch {
    return JSON.stringify({ note: 'unserializable log metadata' });
  }
}

function write(level, message, meta) {
  if (LEVELS[level] < threshold) return;
  const serializedMeta = safeMeta(meta);
  const line = env.isProd
    ? safeStringify({ ts: new Date().toISOString(), level, message, ...(serializedMeta || {}) })
    : `[${new Date().toISOString()}] ${level.toUpperCase()} ${message}${serializedMeta ? ` ${safeStringify(serializedMeta)}` : ''}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

module.exports = {
  debug: (message, meta) => write('debug', message, meta),
  info: (message, meta) => write('info', message, meta),
  warn: (message, meta) => write('warn', message, meta),
  error: (message, meta) => write('error', message, meta),
};
