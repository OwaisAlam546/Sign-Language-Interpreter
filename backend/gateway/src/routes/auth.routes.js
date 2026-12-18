// ─────────────────────────────────────────────────────────────
//  routes/auth.routes.js — AUTHENTICATION FEATURE
//  Applies strict brute-force rate limiting on credential/email endpoints
//  while allowing normal refresh/logout/verification flows under API limits.
// ─────────────────────────────────────────────────────────────
const express = require('express');
const Joi = require('joi');
const validate = require('../middleware/validate');
const rateLimiter = require('../middleware/rateLimiter');
const authController = require('../controllers/auth.controller');

const router = express.Router();

const passwordRule = Joi.string()
  .min(8)
  .max(72)
  .pattern(/(?=.*[A-Za-z])/, 'must contain a letter')
  .pattern(/(?=.*\d)/, 'must contain a number');

const registerSchema = Joi.object({
  name: Joi.string().trim().min(2).max(50).required(),
  email: Joi.string().trim().email().max(160).required(),
  password: passwordRule.required(),
});

const loginSchema = Joi.object({
  email: Joi.string().trim().email().required(),
  password: Joi.string().max(128).required(),
});

const emailOnlySchema = Joi.object({
  email: Joi.string().trim().email().max(160).required(),
});

const resetSchema = Joi.object({
  token: Joi.string().max(2048).required(),
  password: passwordRule.required(),
});

const verifyEmailQuerySchema = Joi.object({
  token: Joi.string().max(2048).required(),
});

router.post('/register', rateLimiter.auth, validate(registerSchema), authController.register);
router.post('/login', rateLimiter.auth, validate(loginSchema), authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);

router.get('/verify-email', rateLimiter.auth, validate(verifyEmailQuerySchema, 'query'), authController.verifyEmail);
router.post('/resend-verification', rateLimiter.auth, validate(emailOnlySchema), authController.resendVerification);

router.post('/forgot-password', rateLimiter.auth, validate(emailOnlySchema), authController.forgotPassword);
router.post('/reset-password', rateLimiter.auth, validate(resetSchema), authController.resetPassword);

module.exports = router;
