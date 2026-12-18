// ─────────────────────────────────────────────────────────────
//  services/token.service.js — JWT & REFRESH-TOKEN LOGIC
//  Access token : short-lived (15m), explicit `typ: 'access'`, signed with jwtAccessSecret.
//  Purpose token: short-lived single-purpose email/reset tokens, signed with
//                 distinct jwtPurposeSecret (`purp` claim + password fingerprint).
//  Refresh token: long-lived, httpOnly cookie, hashed in MongoDB, rotated
//                 atomically with token-reuse family revocation.
// ─────────────────────────────────────────────────────────────
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const RefreshToken = require('../models/refreshToken.model');

const sha256 = (token) => crypto.createHash('sha256').update(token).digest('hex');
const passwordFingerprint = (passwordHash) => sha256(String(passwordHash || '')).slice(0, 16);

// ── Access tokens ────────────────────────────────────────────
function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      tv: user.tokenVersion ?? 0,
      typ: 'access',
    },
    env.jwtAccessSecret,
    { expiresIn: env.accessTokenTtl }
  );
}

function verifyAccessToken(token) {
  try {
    const payload = jwt.verify(token, env.jwtAccessSecret);
    if (!payload || payload.typ !== 'access' || payload.purp || !payload.sub) {
      throw new ApiError(401, 'INVALID_TOKEN', 'Access token is invalid or expired.');
    }
    return payload;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(401, 'INVALID_TOKEN', 'Access token is invalid or expired.');
  }
}

// ── Refresh tokens ───────────────────────────────────────────
function signRefreshToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), jti: crypto.randomUUID(), typ: 'refresh' },
    env.jwtRefreshSecret,
    { expiresIn: `${env.refreshTokenTtlDays}d` }
  );
}

function verifyRefreshToken(token) {
  try {
    const payload = jwt.verify(token, env.jwtRefreshSecret);
    if (!payload || !payload.sub || payload.typ !== 'refresh') {
      throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.');
    }
    return payload;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.');
  }
}

async function storeRefreshToken(userId, token) {
  await RefreshToken.create({
    userId,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + env.refreshTokenTtlDays * 24 * 60 * 60 * 1000),
  });
}

async function revokeRefreshToken(token) {
  await RefreshToken.findOneAndUpdate(
    { tokenHash: sha256(token), revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

async function revokeAllUserSessions(userId) {
  await RefreshToken.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

// Atomic rotation + reuse detection:
// Only one concurrent caller can consume the active tokenHash; a replay of an
// already-revoked token triggers full session-family revocation for that user.
async function rotateRefreshToken(oldToken, userId) {
  const now = new Date();
  const tokenHash = sha256(oldToken);

  const consumed = await RefreshToken.findOneAndUpdate(
    { tokenHash, userId, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { revokedAt: now } },
    { new: false }
  );

  if (!consumed) {
    const existing = await RefreshToken.findOne({ tokenHash }).select('userId revokedAt').lean();
    if (existing && existing.revokedAt) {
      await revokeAllUserSessions(existing.userId);
    }
    return null;
  }

  const nextToken = jwt.sign(
    { sub: userId.toString(), jti: crypto.randomUUID(), typ: 'refresh' },
    env.jwtRefreshSecret,
    { expiresIn: `${env.refreshTokenTtlDays}d` }
  );
  await storeRefreshToken(userId, nextToken);
  return nextToken;
}

// ── Short-lived single-purpose tokens (emails) ───────────────
// Signed with distinct jwtPurposeSecret so purpose tokens can never verify
// as access tokens. Reset tokens include `pwd` so password changes invalidate them.
function signPurposeToken(user, purpose, ttl, extra = {}) {
  return jwt.sign(
    { sub: user._id.toString(), purp: purpose, typ: 'purpose', jti: crypto.randomUUID(), ...extra },
    env.jwtPurposeSecret,
    { expiresIn: ttl }
  );
}

function verifyPurposeToken(token, purpose) {
  try {
    const payload = jwt.verify(token, env.jwtPurposeSecret);
    if (!payload || payload.purp !== purpose || payload.typ !== 'purpose' || !payload.sub) {
      throw new ApiError(400, 'INVALID_TOKEN', 'This link is invalid or has expired.');
    }
    return payload;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, 'INVALID_TOKEN', 'This link is invalid or has expired.');
  }
}

const signEmailVerificationToken = (user) =>
  signPurposeToken(user, 'email_verify', env.verifyTokenTtl);

const verifyEmailVerificationToken = (token) =>
  verifyPurposeToken(token, 'email_verify');

const signPasswordResetToken = (user) =>
  signPurposeToken(user, 'password_reset', env.resetTokenTtl, {
    pwd: passwordFingerprint(user.password),
  });

const verifyPasswordResetToken = (token) =>
  verifyPurposeToken(token, 'password_reset');

module.exports = {
  signAccessToken,
  verifyAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  storeRefreshToken,
  revokeRefreshToken,
  rotateRefreshToken,
  revokeAllUserSessions,
  signEmailVerificationToken,
  verifyEmailVerificationToken,
  signPasswordResetToken,
  verifyPasswordResetToken,
  passwordFingerprint,
};
