// ─────────────────────────────────────────────────────────────
//  config/env.js — ENVIRONMENT CONFIGURATION
//  Loads .env once, validates required secrets and numeric bounds,
//  and FAILS FAST at boot if production config is unsafe.
// ─────────────────────────────────────────────────────────────
const crypto = require('crypto');
const path = require('path');
const dotenv = require('dotenv');

if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

const resolvedClientUrl = (process.env.CLIENT_URL || process.env.CLIENT_ORIGIN || '').trim();
if (!process.env.CLIENT_URL && resolvedClientUrl) {
  process.env.CLIENT_URL = resolvedClientUrl;
}

const REQUIRED = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];
const missing = REQUIRED.filter((key) => !process.env[key] || !process.env[key].trim());
if (!resolvedClientUrl) missing.push('CLIENT_URL');
if (missing.length > 0) {
  throw new Error(
    `Missing required env vars: ${missing.join(', ')} — copy .env.example to .env`
  );
}

function parsePositiveInt(name, raw, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid integer env var ${name}: "${raw}" (expected integer in [${min}, ${max}])`);
  }
  return value;
}

const COMMITTED_TEMPLATE_SECRETS = new Set([
  'bc591a20308fd787b6cca8d7d9144cd42bf359804d96b6fa91a2017ca07b3acbda771c6cfa6369675764216f9b8821d06fd76c627e2191cffab7d67d6320bebe',
  '40c2b04c86e8b66fba36bfe5478991cfb6e29ca8d9fa8d46f4351b23dcd1bc72939bf10931c7903fc429cf142c87fb47b4d7f12a03c99afdfc7424206b90e4e9',
]);

function isPlaceholderSecret(secret) {
  const s = String(secret || '').trim();
  return (
    !s ||
    /^<.*>$/.test(s) ||
    /^change-me/i.test(s) ||
    /^CHANGE_ME/i.test(s) ||
    COMMITTED_TEMPLATE_SECRETS.has(s)
  );
}

const jwtAccessSecret = process.env.JWT_ACCESS_SECRET.trim();
const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET.trim();
const explicitPurposeSecret = (process.env.JWT_PURPOSE_SECRET || '').trim();
const aiInternalSecret = (process.env.AI_INTERNAL_SECRET || '').trim();

if (!isTest && jwtAccessSecret === jwtRefreshSecret) {
  throw new Error('Unsafe JWT config: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct');
}

if (isProd) {
  for (const [name, val] of [
    ['JWT_ACCESS_SECRET', jwtAccessSecret],
    ['JWT_REFRESH_SECRET', jwtRefreshSecret],
  ]) {
    if (isPlaceholderSecret(val) || val.length < 32) {
      throw new Error(`Unsafe ${name} in production: must be a non-placeholder secret >= 32 characters`);
    }
  }
  if (explicitPurposeSecret && (isPlaceholderSecret(explicitPurposeSecret) || explicitPurposeSecret.length < 32)) {
    throw new Error('Unsafe JWT_PURPOSE_SECRET in production: must be >= 32 characters');
  }
  if (isPlaceholderSecret(aiInternalSecret) || aiInternalSecret.length < 16) {
    throw new Error('Unsafe AI_INTERNAL_SECRET in production: must be a non-placeholder secret >= 16 characters');
  }
  if (!process.env.MONGO_URI || !process.env.MONGO_URI.trim()) {
    throw new Error('Missing required MONGO_URI in production (in-memory MongoDB fallback is disabled in production)');
  }
}

// Derive a distinct purpose-token key when JWT_PURPOSE_SECRET is omitted so
// purpose tokens (verify-email, password-reset) never verify as access tokens.
const jwtPurposeSecret =
  explicitPurposeSecret ||
  crypto.createHmac('sha256', jwtAccessSecret).update('signspeak-purpose-token-v1').digest('hex');

const allowedOrigins = resolvedClientUrl
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

if (allowedOrigins.length === 0) {
  throw new Error('CLIENT_URL must contain at least one valid origin URL');
}
for (const origin of allowedOrigins) {
  if (!/^https?:\/\//i.test(origin)) {
    throw new Error(`Invalid origin in CLIENT_URL: "${origin}"`);
  }
}

const rawTrustProxy = process.env.TRUST_PROXY;
let trustProxy = isProd ? 1 : false;
if (rawTrustProxy !== undefined && rawTrustProxy !== '') {
  if (rawTrustProxy === 'true') trustProxy = true;
  else if (rawTrustProxy === 'false') trustProxy = false;
  else trustProxy = parsePositiveInt('TRUST_PROXY', rawTrustProxy, { min: 0, max: 10 });
}

const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
const smtpPort = parsePositiveInt('SMTP_PORT', process.env.SMTP_PORT || '587', { min: 1, max: 65535 });
const smtpUser = (process.env.SMTP_USER || '').trim();
const rawSmtpPass = process.env.SMTP_PASS || '';
const compactGmailPass = rawSmtpPass.replace(/\s+/g, '');
const smtpPass =
  smtpHost.toLowerCase().includes('gmail') && /^[a-zA-Z0-9]{16}$/.test(compactGmailPass)
    ? compactGmailPass
    : rawSmtpPass.trim();
const rawSmtpSecure = (process.env.SMTP_SECURE || '').trim().toLowerCase();
const smtpSecure = rawSmtpSecure === 'true' ? true : rawSmtpSecure === 'false' ? false : smtpPort === 465;
const smtpRejectUnauthorized = (process.env.SMTP_REJECT_UNAUTHORIZED || '').trim().toLowerCase() !== 'false';
const explicitEmailFrom = (process.env.EMAIL_FROM || '').trim();
const emailFrom = explicitEmailFrom || (smtpUser ? `"SignSpeak AI" <${smtpUser}>` : '"SignSpeak AI" <no-reply@signspeak.ai>');

module.exports = {
  nodeEnv,
  isProd,
  isTest,
  port: parsePositiveInt('PORT', process.env.PORT || '5000', { min: 1, max: 65535 }),
  trustProxy,

  // Empty MONGO_URI → db.js spins up an in-memory MongoDB (non-production only)
  mongoUri: (process.env.MONGO_URI || '').trim(),

  jwtAccessSecret,
  jwtRefreshSecret,
  jwtPurposeSecret,
  accessTokenTtl: process.env.ACCESS_TOKEN_TTL || '15m',
  refreshTokenTtlDays: parsePositiveInt('REFRESH_TOKEN_TTL_DAYS', process.env.REFRESH_TOKEN_TTL_DAYS || '7', { min: 1, max: 365 }),
  verifyTokenTtl: process.env.VERIFY_TOKEN_TTL || '1h',
  resetTokenTtl: process.env.RESET_TOKEN_TTL || '15m',
  requireEmailVerification:
    process.env.REQUIRE_EMAIL_VERIFICATION === 'true' || isProd,

  clientUrl: resolvedClientUrl,
  appUrl: allowedOrigins[0],
  allowedOrigins,

  aiServiceUrl: (process.env.AI_SERVICE_URL || 'http://localhost:8000').replace(/\/+$/, ''),
  aiInternalSecret,
  aiTimeoutMs: parsePositiveInt('AI_TIMEOUT_MS', process.env.AI_TIMEOUT_MS || '8000', { min: 50, max: 120000 }),

  smtpHost,
  smtpPort,
  smtpUser,
  smtpPass,
  smtpSecure,
  smtpRejectUnauthorized,
  emailFrom,
  contactRecipient: (process.env.CONTACT_RECIPIENT || process.env.ADMIN_EMAIL || '').trim(),

  seedAdmin: process.env.SEED_ADMIN === 'true',
  adminEmail: (process.env.ADMIN_EMAIL || '').trim(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  logLevel: (process.env.LOG_LEVEL || 'info').toLowerCase(),
};
