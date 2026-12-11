// ─────────────────────────────────────────────────────────────
//  routes/index.js — ROUTER AGGREGATOR
// ─────────────────────────────────────────────────────────────
const express = require('express');

const authRoutes = require('./auth.routes');
const userRoutes = require('./user.routes');
const adminRoutes = require('./admin.routes');
const gestureRoutes = require('./gesture.routes');
const translationRoutes = require('./translation.routes');
const feedbackRoutes = require('./feedback.routes');
const notificationRoutes = require('./notification.routes');
const settingRoutes = require('./setting.routes');
const healthRoutes = require('./health.routes');
const aiRoutes = require('./ai.routes');
const analyticsRoutes = require('./analytics.routes');
const contactRoutes = require('./contact.routes');

const api = express.Router();

api.use('/auth', authRoutes);
api.use('/users', userRoutes);
api.use('/admin', adminRoutes);
api.use('/gestures', gestureRoutes);
api.use('/translations', translationRoutes);
api.use('/feedback', feedbackRoutes);
api.use('/notifications', notificationRoutes);
api.use('/settings', settingRoutes);
api.use('/ai', aiRoutes);
api.use('/analytics', analyticsRoutes);
api.use('/contact', contactRoutes);
api.use('/health', healthRoutes);

module.exports = { api, health: healthRoutes };
