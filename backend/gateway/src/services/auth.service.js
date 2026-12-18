// ─────────────────────────────────────────────────────────────
//  services/auth.service.js — AUTHENTICATION BUSINESS LOGIC
// ─────────────────────────────────────────────────────────────
const crypto = require('crypto');
const User = require('../models/user.model');
const tokenService = require('./token.service');
const passwordService = require('./password.service');
const emailService = require('./email.service');
const emailTemplates = require('./emailTemplates');
const logger = require('../utils/logger');
const ApiError = require('../utils/ApiError');
const env = require('../config/env');

// Valid cost-12 bcrypt hash for constant-time dummy verification when email misses.
const DUMMY_PASSWORD_HASH = '$2b$12$CwTycUXWue0Thq9StjUM0uJ8u3I3v9yD8zO6j9f2hW0xV2y9V4tOa';

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function sendVerificationEmailSafely(user) {
  try {
    const token = tokenService.signEmailVerificationToken(user);
    const link = `${env.appUrl}/verify-email?token=${encodeURIComponent(token)}`;
    await emailService.sendEmail({
      to: user.email,
      ...emailTemplates.verificationEmail({ name: user.name, link }),
    });
  } catch (err) {
    logger.warn(`Verification email to ${user.email} failed`, err.message);
  }
}

async function sendPasswordResetEmailSafely(user) {
  try {
    const token = tokenService.signPasswordResetToken(user);
    const link = `${env.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
    await emailService.sendEmail({
      to: user.email,
      ...emailTemplates.resetPasswordEmail({ name: user.name, link }),
    });
  } catch (err) {
    logger.warn(`Reset email to ${user.email} failed`, err.message);
  }
}

// ── Register + email verification ─────────────────────────────
async function registerUser({ name, email, password }) {
  const exists = await User.findOne({ email });
  if (exists) throw new ApiError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');

  let user;
  try {
    user = await User.create({ name, email, password });
  } catch (err) {
    if (err && err.code === 11000) {
      throw new ApiError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    }
    throw err;
  }
  await sendVerificationEmailSafely(user);
  return user;
}

async function verifyEmail(token) {
  const payload = tokenService.verifyEmailVerificationToken(token);
  const user = await User.findById(payload.sub);
  if (!user) throw new ApiError(400, 'INVALID_TOKEN', 'This link is invalid or has expired.');

  if (user.isEmailVerified) return user;
  user.isEmailVerified = true;
  await user.save();
  return user;
}

async function resendVerification({ email }) {
  const user = await User.findOne({ email });
  if (user && !user.isEmailVerified) {
    if (env.isTest) {
      await sendVerificationEmailSafely(user);
    } else {
      setImmediate(() => {
        sendVerificationEmailSafely(user).catch(() => {});
      });
    }
  }
}

// ── Login / logout / refresh ──────────────────────────────────
async function loginUser({ email, password }) {
  const user = await User.findOne({ email }).select('+password');
  const candidateHash = user ? user.password : DUMMY_PASSWORD_HASH;
  const passwordMatches = await passwordService.comparePassword(password, candidateHash);
  if (!user || !passwordMatches) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
  }

  if (env.requireEmailVerification && !user.isEmailVerified) {
    throw new ApiError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email before logging in.');
  }

  const accessToken = tokenService.signAccessToken(user);
  const refreshToken = tokenService.signRefreshToken(user);
  await tokenService.storeRefreshToken(user._id, refreshToken);

  return { accessToken, refreshToken, user };
}

async function refreshTokens(refreshToken) {
  if (!refreshToken) {
    throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'No refresh token provided.');
  }

  const payload = tokenService.verifyRefreshToken(refreshToken);

  // Verify user exists and remains eligible BEFORE minting a replacement token.
  const user = await User.findById(payload.sub);
  if (!user) {
    throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'This account no longer exists.');
  }
  if (env.requireEmailVerification && !user.isEmailVerified) {
    throw new ApiError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email before continuing.');
  }

  const nextToken = await tokenService.rotateRefreshToken(refreshToken, payload.sub);
  if (!nextToken) {
    throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token has been revoked or expired.');
  }

  return { accessToken: tokenService.signAccessToken(user), refreshToken: nextToken, user };
}

async function logoutUser(refreshToken) {
  if (refreshToken) await tokenService.revokeRefreshToken(refreshToken);
}

// ── Password reset (forgot → email link → new password) ───────
async function forgotPassword({ email }) {
  const user = await User.findOne({ email }).select('+password');
  if (!user) return;
  if (env.isTest) {
    await sendPasswordResetEmailSafely(user);
  } else {
    setImmediate(() => {
      sendPasswordResetEmailSafely(user).catch(() => {});
    });
  }
}

async function resetPassword({ token, password }) {
  const payload = tokenService.verifyPasswordResetToken(token);
  const user = await User.findById(payload.sub).select('+password');
  if (!user) throw new ApiError(400, 'INVALID_TOKEN', 'This link is invalid or has expired.');

  // Enforce single-use reset tokens: reject if password changed since token issuance.
  const currentFp = tokenService.passwordFingerprint(user.password);
  if (!payload.pwd || !timingSafeEqualStr(payload.pwd, currentFp)) {
    throw new ApiError(400, 'INVALID_TOKEN', 'This link is invalid or has expired.');
  }

  user.password = password;
  await user.save();
  await tokenService.revokeAllUserSessions(user._id);
  return user;
}

module.exports = {
  registerUser,
  verifyEmail,
  resendVerification,
  loginUser,
  refreshTokens,
  logoutUser,
  forgotPassword,
  resetPassword,
};
