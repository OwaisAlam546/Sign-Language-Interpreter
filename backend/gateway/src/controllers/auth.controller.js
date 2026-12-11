// ─────────────────────────────────────────────────────────────
//  controllers/auth.controller.js — AUTH HANDLERS
//  Enforces matching cookie options on clearCookie and Origin/CSRF checks
//  on cookie-authenticated /refresh and /logout endpoints.
// ─────────────────────────────────────────────────────────────
const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const authService = require('../services/auth.service');
const env = require('../config/env');
const { COOKIE } = require('../constants');

function refreshCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd,
    maxAge: env.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
    path: COOKIE.PATH,
  };
}

function clearRefreshCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd,
    path: COOKIE.PATH,
  };
}

function assertAllowedCookieOrigin(req) {
  const origin = (req.headers.origin || '').trim().replace(/\/+$/, '');
  const referer = (req.headers.referer || '').trim();
  const hasCustomHeader = Boolean(req.headers['x-requested-with']);

  if (origin) {
    if (!env.allowedOrigins.includes(origin)) {
      throw new ApiError(403, 'CSRF_ORIGIN_FORBIDDEN', 'Cross-site request rejected.');
    }
    return;
  }

  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (!env.allowedOrigins.includes(refOrigin)) {
        throw new ApiError(403, 'CSRF_ORIGIN_FORBIDDEN', 'Cross-site request rejected.');
      }
      return;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(403, 'CSRF_ORIGIN_FORBIDDEN', 'Cross-site request rejected.');
    }
  }

  // In production browsers, require Origin/Referer or explicit X-Requested-With
  if (env.isProd && !hasCustomHeader) {
    throw new ApiError(403, 'CSRF_HEADER_REQUIRED', 'Missing Origin or X-Requested-With header.');
  }
}

exports.register = asyncHandler(async (req, res) => {
  const user = await authService.registerUser(req.body);
  ApiResponse.created(res, { user });
});

exports.login = asyncHandler(async (req, res) => {
  const { accessToken, refreshToken, user } = await authService.loginUser(req.body);
  res.cookie(COOKIE.REFRESH, refreshToken, refreshCookieOptions());
  ApiResponse.ok(res, { accessToken, user });
});

exports.refresh = asyncHandler(async (req, res) => {
  assertAllowedCookieOrigin(req);
  const { accessToken, refreshToken, user } = await authService.refreshTokens(
    req.cookies[COOKIE.REFRESH]
  );
  res.cookie(COOKIE.REFRESH, refreshToken, refreshCookieOptions());
  ApiResponse.ok(res, { accessToken, user });
});

exports.logout = asyncHandler(async (req, res) => {
  assertAllowedCookieOrigin(req);
  await authService.logoutUser(req.cookies[COOKIE.REFRESH]);
  res.clearCookie(COOKIE.REFRESH, clearRefreshCookieOptions());
  ApiResponse.noContent(res);
});

exports.verifyEmail = asyncHandler(async (req, res) => {
  const user = await authService.verifyEmail(req.query.token);
  ApiResponse.ok(res, { user, message: 'Email verified — you can now log in.' });
});

exports.resendVerification = asyncHandler(async (req, res) => {
  await authService.resendVerification(req.body);
  ApiResponse.ok(res, { message: 'If that account exists and is unverified, a new link is on its way.' });
});

exports.forgotPassword = asyncHandler(async (req, res) => {
  await authService.forgotPassword(req.body);
  ApiResponse.ok(res, { message: 'If that email is registered, a reset link has been sent.' });
});

exports.resetPassword = asyncHandler(async (req, res) => {
  await authService.resetPassword(req.body);
  ApiResponse.ok(res, { message: 'Password updated. All your other sessions were signed out.' });
});
