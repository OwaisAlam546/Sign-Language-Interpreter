// ─────────────────────────────────────────────────────────────
//  routes/admin.routes.js — ADMINISTRATION FEATURE
// ─────────────────────────────────────────────────────────────
const express = require('express');
const Joi = require('joi');
const auth = require('../middleware/auth');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const adminController = require('../controllers/admin.controller');
const { ROLES } = require('../constants');

const router = express.Router();

const updateRoleSchema = Joi.object({
  role: Joi.string().valid(ROLES.USER, ROLES.ADMIN).required(),
});

const predictionLogSchema = Joi.object({
  userId: Joi.string().hex().length(24),
  translationId: Joi.string().hex().length(24),
  engine: Joi.string().valid('mediapipe', 'lstm'),
  gesture: Joi.string().max(100),
  confidence: Joi.number().min(0).max(1),
  inputFrames: Joi.number().integer().min(0),
  latencyMs: Joi.number().min(0),
  inputMode: Joi.string().valid('webcam', 'upload', 'audio'),
  fallbackUsed: Joi.boolean(),
});

const settingValueSchema = Joi.alternatives().try(
  Joi.string().max(500),
  Joi.number(),
  Joi.boolean(),
  Joi.array().items(Joi.string().max(100)).max(20)
);

const systemSettingSchema = Joi.object({
  key: Joi.string().pattern(/^[a-zA-Z0-9._-]+$/).max(60).required(),
  value: settingValueSchema.required(),
  description: Joi.string().max(200),
});

const keyParamSchema = Joi.object({
  key: Joi.string().pattern(/^[a-zA-Z0-9._-]+$/).max(60).required(),
});

const resolveSchema = Joi.object({
  resolved: Joi.boolean().required(),
});

const listUsersQuerySchema = Joi.object({
  search: Joi.string().trim().max(100).allow(''),
  role: Joi.string().valid(ROLES.USER, ROLES.ADMIN),
  page: Joi.number().integer().min(1).max(10000),
  limit: Joi.number().integer().min(1).max(50),
  sort: Joi.string().valid('newest', 'oldest'),
});

const listLogsQuerySchema = Joi.object({
  engine: Joi.string().valid('mediapipe', 'lstm'),
  inputMode: Joi.string().valid('webcam', 'upload', 'audio'),
  page: Joi.number().integer().min(1).max(10000),
  limit: Joi.number().integer().min(1).max(50),
  sort: Joi.string().valid('newest', 'oldest'),
});

const listFeedbackQuerySchema = Joi.object({
  category: Joi.string().valid('accuracy', 'speed', 'language', 'ui', 'other'),
  rating: Joi.number().integer().min(1).max(5),
  resolved: Joi.string().valid('true', 'false'),
  page: Joi.number().integer().min(1).max(10000),
  limit: Joi.number().integer().min(1).max(50),
  sort: Joi.string().valid('newest', 'oldest'),
});

router.use(auth, authorize('admin'));

router.get('/users', validate(listUsersQuerySchema, 'query'), adminController.listUsers);
router.get('/users/:id', adminController.getUser);
router.patch('/users/:id/role', validate(updateRoleSchema), adminController.setRole);
router.delete('/users/:id', adminController.removeUser);

router.get('/stats', adminController.getStats);
router.get('/analytics', adminController.getAnalytics);
router.get('/analytics/dashboard', adminController.getAnalyticsDashboard);
router.get('/prediction-logs', validate(listLogsQuerySchema, 'query'), adminController.listPredictionLogs);
router.post('/prediction-logs', validate(predictionLogSchema), adminController.createPredictionLog);
router.get('/prediction-logs/:id', adminController.getPredictionLog);
router.delete('/prediction-logs/:id', adminController.deletePredictionLog);
router.get('/feedback', validate(listFeedbackQuerySchema, 'query'), adminController.listFeedback);
router.patch('/feedback/:id/resolve', validate(resolveSchema), adminController.resolveFeedback);
router.delete('/feedback/:id', adminController.deleteFeedback);
router.get('/settings', adminController.listSystemSettings);
router.patch('/settings', validate(systemSettingSchema), adminController.setSystemSetting);
router.delete('/settings/:key', validate(keyParamSchema, 'params'), adminController.deleteSystemSetting);

module.exports = router;
