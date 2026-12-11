// ─────────────────────────────────────────────────────────────
//  middleware/cors.js — CROSS-ORIGIN POLICY
// ─────────────────────────────────────────────────────────────
const cors = require('cors');
const env = require('../config/env');

module.exports = cors({
  origin: env.allowedOrigins,
  credentials: true,
});
