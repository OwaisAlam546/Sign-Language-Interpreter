// ─────────────────────────────────────────────────────────────
//  routes/notification.routes.js — NOTIFICATIONS FEATURE
// ─────────────────────────────────────────────────────────────
const express = require('express');
const Joi = require('joi');
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const notificationController = require('../controllers/notification.controller');

const router = express.Router();

const listQuerySchema = Joi.object({
  type: Joi.string().valid('feedback', 'translation', 'system', 'admin'),
  read: Joi.string().valid('read', 'unread'),
  page: Joi.number().integer().min(1).max(10000),
  limit: Joi.number().integer().min(1).max(50),
  sort: Joi.string().valid('newest', 'oldest'),
});

router.use(auth);

router.get('/unread-count', notificationController.unreadCount);
router.patch('/read-all', notificationController.markAllRead);
router.patch('/:id/read', notificationController.markRead);
router.get('/', validate(listQuerySchema, 'query'), notificationController.list);
router.get('/:id', notificationController.getOne);
router.delete('/:id', notificationController.remove);

module.exports = router;
