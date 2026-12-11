// ─────────────────────────────────────────────────────────────
//  routes/health.routes.js — LIVENESS + DEPENDENCY PROBES
//  GET /health        → checks gateway + MongoDB connectivity (503 when disconnected)
//  GET /health/ai     → checks FastAPI AI service reachability
// ─────────────────────────────────────────────────────────────
const express = require('express');
const mongoose = require('mongoose');
const asyncHandler = require('../utils/asyncHandler');
const aiService = require('../services/ai.service');

const router = express.Router();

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
  asyncHandler(async (req, res) => {
    try {
      const health = await aiService.health();
      res.json({ success: true, data: { ai: 'up', ...(health.data || health) } });
    } catch {
      res.status(503).json({
        success: false,
        error: {
          code: 'AI_SERVICE_UNAVAILABLE',
          message: 'AI service is currently unreachable.',
        },
      });
    }
  })
);

module.exports = router;
