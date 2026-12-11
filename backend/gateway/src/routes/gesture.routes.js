// ─────────────────────────────────────────────────────────────
//  routes/gesture.routes.js — DICTIONARY FEATURE (public)
// ─────────────────────────────────────────────────────────────
const express = require('express');
const Joi = require('joi');
const validate = require('../middleware/validate');
const gestureController = require('../controllers/gesture.controller');
const { GESTURE_CATEGORIES } = require('../constants');

const router = express.Router();

const listQuerySchema = Joi.object({
  category: Joi.string().valid(...GESTURE_CATEGORIES),
  q: Joi.string().trim().max(100),
});

const labelParamSchema = Joi.object({
  label: Joi.string().trim().min(1).max(60).required(),
});

router.get('/', validate(listQuerySchema, 'query'), gestureController.list);
router.get('/:label', validate(labelParamSchema, 'params'), gestureController.getOne);

module.exports = router;
