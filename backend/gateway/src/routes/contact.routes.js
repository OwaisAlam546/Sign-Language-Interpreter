// ─────────────────────────────────────────────────────────────
//  routes/contact.routes.js — PUBLIC CONTACT INQUIRY ENDPOINT
//  Validated, rate-limited, honeypot-protected inquiry dispatch.
// ─────────────────────────────────────────────────────────────
const express = require('express');
const Joi = require('joi');
const validate = require('../middleware/validate');
const rateLimiter = require('../middleware/rateLimiter');
const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const emailService = require('../services/email.service');
const emailTemplates = require('../services/emailTemplates');
const env = require('../config/env');

const router = express.Router();

const contactSchema = Joi.object({
  name: Joi.string().trim().min(2).max(80).required(),
  email: Joi.string().trim().email().max(160).required(),
  role: Joi.string().trim().allow('').max(80).default(''),
  subject: Joi.string().trim().min(2).max(150).required(),
  message: Joi.string().trim().min(10).max(2000).required(),
  website: Joi.string().allow('').max(0).optional(), // honeypot
});

router.post('/', rateLimiter.contact, validate(contactSchema), asyncHandler(async (req, res) => {
  const recipient = env.contactRecipient || env.smtpUser;
  if (!recipient && env.isProd) {
    throw new ApiError(503, 'CONTACT_NOT_CONFIGURED', 'Contact email delivery is not configured.');
  }
  const to = recipient || 'ops@signspeak.local';
  const mail = emailTemplates.contactInquiryEmail(req.body);
  await emailService.sendEmail({
    to,
    replyTo: req.body.email,
    ...mail,
  });
  ApiResponse.ok(res, { message: 'Inquiry delivered to the SignSpeak team.' });
}));

module.exports = router;
