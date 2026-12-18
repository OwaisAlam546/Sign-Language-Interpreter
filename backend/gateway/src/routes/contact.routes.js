// ─────────────────────────────────────────────────────────────
//  routes/contact.routes.js — PUBLIC CONTACT INQUIRY ENDPOINT
//  Validated, size-limited, rate-limited, deduplicated,
//  honeypot-protected real SMTP inquiry dispatch.
// ─────────────────────────────────────────────────────────────
const crypto = require('crypto');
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

const MAX_CONTACT_BODY_BYTES = 16 * 1024;
const DUPLICATE_WINDOW_MS = 60 * 1000;
const recentSubmissions = new Map();

function enforceContactBodySize(req, res, next) {
  const declaredLen = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_CONTACT_BODY_BYTES) {
    return next(new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Contact submission exceeds maximum allowed size.'));
  }
  const serializedBytes = Buffer.byteLength(JSON.stringify(req.body || {}), 'utf8');
  if (serializedBytes > MAX_CONTACT_BODY_BYTES) {
    return next(new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Contact submission exceeds maximum allowed size.'));
  }
  next();
}

const noControlChars = /^[^\r\n\u0000-\u001F\u007F]*$/;

const contactSchema = Joi.object({
  name: Joi.string().trim().pattern(noControlChars).min(2).max(80).required().messages({
    'string.pattern.base': 'Name contains invalid control characters.',
  }),
  email: Joi.string().trim().pattern(noControlChars).email({ tlds: { allow: false } }).max(160).required().messages({
    'string.pattern.base': 'Email contains invalid control characters.',
  }),
  role: Joi.string().trim().pattern(noControlChars).allow('').max(80).default('').messages({
    'string.pattern.base': 'Role contains invalid control characters.',
  }),
  subject: Joi.string().trim().pattern(noControlChars).min(2).max(150).required().messages({
    'string.pattern.base': 'Subject contains invalid control characters.',
  }),
  message: Joi.string().trim().min(10).max(2000).required(),
  website: Joi.string().allow('').max(0).optional(), // honeypot
});

function buildSubmissionKey(ip, { email, subject, message }) {
  return crypto
    .createHash('sha256')
    .update(`${ip}|${email.toLowerCase()}|${subject.toLowerCase()}|${message}`)
    .digest('hex');
}

function pruneExpiredSubmissions(now) {
  for (const [key, expiresAt] of recentSubmissions.entries()) {
    if (expiresAt <= now) recentSubmissions.delete(key);
  }
  while (recentSubmissions.size > 500) {
    const oldestKey = recentSubmissions.keys().next().value;
    recentSubmissions.delete(oldestKey);
  }
}

router.post(
  '/',
  rateLimiter.contact,
  enforceContactBodySize,
  validate(contactSchema),
  asyncHandler(async (req, res) => {
    const recipient = env.contactRecipient || env.smtpUser;
    if (!recipient && !env.isTest) {
      throw new ApiError(
        503,
        'CONTACT_NOT_CONFIGURED',
        'Contact email delivery is not configured on the server. Please use the direct email address.'
      );
    }

    const now = Date.now();
    pruneExpiredSubmissions(now);
    const dedupeKey = buildSubmissionKey(req.ip || 'unknown', req.body);
    const existingExpiry = recentSubmissions.get(dedupeKey);
    if (existingExpiry && existingExpiry > now) {
      throw new ApiError(
        409,
        'DUPLICATE_SUBMISSION',
        'This message was already submitted. Please wait a minute before sending it again.'
      );
    }
    // Claim immediately before async SMTP send to block parallel duplicate clicks
    recentSubmissions.set(dedupeKey, now + DUPLICATE_WINDOW_MS);

    try {
      const to = recipient || 'ops@signspeak.local';
      const cleanName = emailTemplates.sanitizeHeaderValue(req.body.name);
      const cleanEmail = emailTemplates.sanitizeHeaderValue(req.body.email);
      const submittedAt = new Date();
      const mail = emailTemplates.contactInquiryEmail({
        ...req.body,
        submittedAt,
      });

      const info = await emailService.sendEmail({
        to,
        replyTo: { name: cleanName, address: cleanEmail },
        ...mail,
      });

      ApiResponse.ok(res, {
        message: 'Inquiry delivered to the SignSpeak team.',
        deliveredAt: submittedAt.toISOString(),
        messageId: info?.messageId || null,
      });
    } catch (err) {
      // Allow immediate retry if SMTP failed before provider acceptance
      recentSubmissions.delete(dedupeKey);
      throw err;
    }
  })
);

router._resetDuplicateGuard = () => recentSubmissions.clear();

module.exports = router;
