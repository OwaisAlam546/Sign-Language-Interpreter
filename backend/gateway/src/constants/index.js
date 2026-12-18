// ─────────────────────────────────────────────────────────────
//  constants/index.js — SHARED ENUMS & LIMITS
//  Single source of truth so values never drift between files.
// ─────────────────────────────────────────────────────────────
module.exports = {
  ROLES: { USER: 'user', ADMIN: 'admin' },

  COOKIE: {
    REFRESH: 'refreshToken',
    MAX_AGE_DAYS: 7,
    PATH: '/api/v1/auth',
  },

  TRANSLATION_TYPES: ['letter', 'word', 'phrase'],
  GESTURE_CATEGORIES: ['letter', 'control'],
  DIFFICULTY_LEVELS: ['easy', 'medium', 'hard'],

  PAGINATION: {
    DEFAULT_PAGE: 1,
    DEFAULT_LIMIT: 20,
    MAX_LIMIT: 50,
  },

  RATE_LIMITS: {
    API_WINDOW_MS: 15 * 60 * 1000, // 15 minutes
    API_MAX: 120,
    AUTH_MAX: 10,
    AI_WINDOW_MS: 60 * 1000, // 1 minute
    AI_MAX: 60,
    CONTACT_WINDOW_MS: 15 * 60 * 1000,
    CONTACT_MAX: 5,
  },
};
