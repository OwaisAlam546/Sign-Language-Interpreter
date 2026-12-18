// ─────────────────────────────────────────────────────────────
//  middleware/auth.js — AUTHENTICATION GUARD
//  Verifies Bearer access token AND checks live DB user state so
//  deleted, unverified, password-reset, or role-changed accounts take
//  effect immediately rather than trusting stale JWT claims.
// ─────────────────────────────────────────────────────────────
const ApiError = require('../utils/ApiError');
const User = require('../models/user.model');
const env = require('../config/env');
const { verifyAccessToken } = require('../services/token.service');

async function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return next(new ApiError(401, 'AUTH_REQUIRED', 'Please log in to access this resource.'));
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return next(new ApiError(401, 'INVALID_TOKEN', 'Your session is invalid or has expired.'));
  }

  try {
    const user = await User.findById(payload.sub)
      .select('role isEmailVerified passwordChangedAt tokenVersion')
      .lean();

    if (!user) {
      return next(new ApiError(401, 'INVALID_TOKEN', 'Your session is invalid or has expired.'));
    }

    if (env.requireEmailVerification && !user.isEmailVerified) {
      return next(new ApiError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email before continuing.'));
    }

    if (payload.tv !== undefined && payload.tv !== (user.tokenVersion ?? 0)) {
      return next(new ApiError(401, 'INVALID_TOKEN', 'Your session is invalid or has expired.'));
    }

    if (user.passwordChangedAt && payload.iat) {
      const changedAtSec = Math.floor(new Date(user.passwordChangedAt).getTime() / 1000);
      if (changedAtSec > payload.iat) {
        return next(new ApiError(401, 'INVALID_TOKEN', 'Your session is invalid or has expired.'));
      }
    }

    req.user = { id: String(user._id), role: user.role };
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = auth;
