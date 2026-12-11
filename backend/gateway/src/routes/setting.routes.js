// ─────────────────────────────────────────────────────────────
//  routes/setting.routes.js — SETTINGS FEATURE
// ─────────────────────────────────────────────────────────────
const express = require('express');
const Joi = require('joi');
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const settingController = require('../controllers/setting.controller');

const router = express.Router();

router.get('/', settingController.system);

router.use(auth);

const settingValueSchema = Joi.alternatives().try(
  Joi.string().max(500),
  Joi.number(),
  Joi.boolean(),
  Joi.array().items(Joi.string().max(100)).max(20)
);

const settingSchema = Joi.object({
  key: Joi.string().pattern(/^[a-zA-Z0-9._-]+$/).max(60).required(),
  value: settingValueSchema.required(),
});

const keyParamSchema = Joi.object({
  key: Joi.string().pattern(/^[a-zA-Z0-9._-]+$/).max(60).required(),
});

router.get('/me', settingController.listMine);
router.patch('/me', validate(settingSchema), settingController.setMine);
router.delete('/me/:key', validate(keyParamSchema, 'params'), settingController.removeUserKey);

module.exports = router;
