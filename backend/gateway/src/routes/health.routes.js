// ─────────────────────────────────────────────────────────────
//  routes/health.routes.js — LIVENESS + DEPENDENCY PROBES
//  GET /health        → checks gateway + MongoDB connectivity (503 when disconnected)
//  GET /health/ai     → checks FastAPI AI service reachability
// ─────────────────────────────────────────────────────────────
const express = require('express');
const mongoose = require('mongoose');
const asyncHandler = require('../utils/asyncHandler');
const aiService = require('../services/ai.service');
const rateLimiter = require('../middleware/rateLimiter');
const env = require('../config/env');

const router = express.Router();
let aiHealthCache = null;
const AI_HEALTH_CACHE_TTL_MS = 3000;

router.get('/', asyncHandler(async (req, res) => {
  const dbConnected = mongoose.connection.readyState === 1;
  if (!dbConnected) {
    return res.status(503).json({
      success: false,
      error: {
        code: 'DB_UNAVAILABLE',
        message: 'Database connection is not ready.',
      },
    });
  }

  res.json({
    success: true,
    data: {
      status: 'ok',
      db: 'up',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      version: '1.0.0',
    },
  });
}));

router.get(
  '/ai',
  rateLimiter.health,
  asyncHandler(async (req, res) => {
    const now = Date.now();
    if (!env.isTest && aiHealthCache && aiHealthCache.expiresAt > now) {
      return res.status(aiHealthCache.status).json(aiHealthCache.body);
    }

    try {
      const health = await aiService.health();
      const body = { success: true, data: { ai: 'up', ...(health.data || health) } };
      aiHealthCache = { status: 200, body, expiresAt: now + AI_HEALTH_CACHE_TTL_MS };
      res.json(body);
    } catch {
      const body = {
        success: false,
        error: {
          code: 'AI_SERVICE_UNAVAILABLE',
          message: 'AI service is currently unreachable.',
        },
      };
      aiHealthCache = { status: 503, body, expiresAt: now + AI_HEALTH_CACHE_TTL_MS };
      res.status(503).json(body);
    }
  })
);

module.exports = router;
