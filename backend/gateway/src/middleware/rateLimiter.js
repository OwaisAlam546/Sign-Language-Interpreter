// ─────────────────────────────────────────────────────────────
//  middleware/rateLimiter.js — RATE LIMITING
// ─────────────────────────────────────────────────────────────
const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const { RATE_LIMITS } = require('../constants');

const envelope = (message) => ({
  success: false,
  error: { code: 'RATE_LIMITED', message },
});

const api = rateLimit({
  windowMs: RATE_LIMITS.API_WINDOW_MS,
  limit: RATE_LIMITS.API_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: (req) => env.isTest || req.path.startsWith('/ai'),
  message: envelope('Too many requests — please slow down.'),
});

const auth = rateLimit({
  windowMs: RATE_LIMITS.API_WINDOW_MS,
  limit: RATE_LIMITS.AUTH_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => env.isTest,
  message: envelope('Too many authentication attempts — please try again later.'),
});

const ai = rateLimit({
  windowMs: RATE_LIMITS.AI_WINDOW_MS,
  limit: RATE_LIMITS.AI_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => env.isTest,
  message: envelope('Too many AI inference requests — please slow down.'),
});

const health = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => env.isTest,
  message: envelope('Too many health probe requests — please slow down.'),
});

const contact = rateLimit({
  windowMs: RATE_LIMITS.CONTACT_WINDOW_MS,
  limit: RATE_LIMITS.CONTACT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => env.isTest,
  message: envelope('Too many contact submissions — please try again later.'),
});

module.exports = { api, auth, ai, health, contact };
