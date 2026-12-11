// ─────────────────────────────────────────────────────────────
//  routes/translation.routes.js — TRANSLATION HISTORY FEATURE
// ─────────────────────────────────────────────────────────────
const express = require('express');
const Joi = require('joi');
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const translationController = require('../controllers/translation.controller');
const { TRANSLATION_TYPES } = require('../constants');

const router = express.Router();

const createSchema = Joi.object({
  type: Joi.string().valid(...TRANSLATION_TYPES).required(),
  text: Joi.string().trim().max(500).required(),
  prediction: Joi.string().trim().max(200),
  userSpeech: Joi.string().trim().max(2000),
  gesture: Joi.string().trim().max(100),
  confidence: Joi.number().min(0).max(1),
  fps: Joi.number().min(0),
  latencyMs: Joi.number().min(0),
  engine: Joi.string().valid('mediapipe', 'lstm'),
  status: Joi.string().valid('completed', 'failed'),
  inputMode: Joi.string().valid('webcam', 'upload', 'audio'),
  errorMessage: Joi.string().trim().max(500),
  audioUrl: Joi.string().trim().uri({ scheme: ['http', 'https'] }).max(500).allow(''),
});

const updateSchema = Joi.object({
  text: Joi.string().trim().max(500),
  prediction: Joi.string().trim().max(200),
  gesture: Joi.string().trim().max(100),
  userSpeech: Joi.string().trim().max(2000),
  confidence: Joi.number().min(0).max(1),
  engine: Joi.string().valid('mediapipe', 'lstm'),
  status: Joi.string().valid('completed', 'failed'),
  inputMode: Joi.string().valid('webcam', 'upload', 'audio'),
});

const listQuerySchema = Joi.object({
  search: Joi.string().trim().max(100).allow(''),
  type: Joi.string().valid(...TRANSLATION_TYPES),
  engine: Joi.string().valid('mediapipe', 'lstm'),
  status: Joi.string().valid('completed', 'failed'),
  page: Joi.number().integer().min(1).max(10000),
  limit: Joi.number().integer().min(1).max(50),
  sort: Joi.string().valid('newest', 'oldest', 'confidence'),
});

const exportQuerySchema = Joi.object({
  format: Joi.string().valid('csv', 'json').default('csv'),
});

router.use(auth);

router.post('/', validate(createSchema), translationController.create);
router.get('/', validate(listQuerySchema, 'query'), translationController.list);
router.get('/stats', translationController.stats);
router.get('/export', validate(exportQuerySchema, 'query'), translationController.exportHistory);
router.get('/:id', translationController.getOne);
router.patch('/:id', validate(updateSchema), translationController.update);
router.delete('/:id', translationController.remove);
router.delete('/', translationController.clear);

module.exports = router;
