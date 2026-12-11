// ─────────────────────────────────────────────────────────────
//  routes/feedback.routes.js — FEEDBACK FEATURE
// ─────────────────────────────────────────────────────────────
const express = require('express');
const Joi = require('joi');
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const feedbackController = require('../controllers/feedback.controller');

const router = express.Router();

const FEEDBACK_CATEGORIES = ['accuracy', 'speed', 'language', 'ui', 'other'];

const createSchema = Joi.object({
  message: Joi.string().trim().min(5).max(500).required(),
  rating: Joi.number().integer().min(1).max(5).required(),
  category: Joi.string().valid(...FEEDBACK_CATEGORIES),
  translationId: Joi.string().hex().length(24),
});

const updateSchema = Joi.object({
  message: Joi.string().trim().min(5).max(500),
  rating: Joi.number().integer().min(1).max(5),
  category: Joi.string().valid(...FEEDBACK_CATEGORIES),
});

const listQuerySchema = Joi.object({
  category: Joi.string().valid(...FEEDBACK_CATEGORIES),
  page: Joi.number().integer().min(1).max(10000),
  limit: Joi.number().integer().min(1).max(50),
  sort: Joi.string().valid('newest', 'oldest'),
});

router.use(auth);

router.post('/', validate(createSchema), feedbackController.create);
router.get('/', validate(listQuerySchema, 'query'), feedbackController.list);
router.get('/:id', feedbackController.getOne);
router.patch('/:id', validate(updateSchema), feedbackController.update);
router.delete('/:id', feedbackController.remove);

module.exports = router;
