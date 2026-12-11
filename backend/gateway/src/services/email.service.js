// ─────────────────────────────────────────────────────────────
//  services/email.service.js — EMAIL DELIVERY
//  In production without SMTP credentials, refuses silent preview
//  mode so live verification/reset tokens are never buffered or logged.
// ─────────────────────────────────────────────────────────────
const nodemailer = require('nodemailer');
const env = require('../config/env');
const logger = require('../utils/logger');
const ApiError = require('../utils/ApiError');

const sentEmails = [];
const hasSmtp = Boolean(env.smtpUser && env.smtpPass);
const previewMode = !hasSmtp && !env.isProd;

function createTransport() {
  if (hasSmtp) {
    logger.info(`Email service ready (SMTP ${env.smtpHost}:${env.smtpPort})`);
    return nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      auth: { user: env.smtpUser, pass: env.smtpPass },
    });
  }
  if (env.isProd) {
    logger.error('Email service not configured: SMTP_USER and SMTP_PASS are missing in production.');
    return null;
  }
  logger.info('Email service in DEV PREVIEW mode — messages print to console, nothing is sent.');
  return nodemailer.createTransport({ jsonTransport: true });
}

const transport = createTransport();

async function sendEmail({ to, subject, text, html, replyTo }) {
  if (!transport) {
    throw new ApiError(503, 'EMAIL_NOT_CONFIGURED', 'Email delivery service is not configured.');
  }

  const info = await transport.sendMail({
    from: env.emailFrom,
    to,
    replyTo,
    subject,
    text,
    html,
  });

  if (previewMode) {
    sentEmails.push({ to, subject, text, at: new Date().toISOString() });
    if (sentEmails.length > 200) sentEmails.shift();
    logger.info(`📧 [dev preview] To: ${to} | ${subject}`);
    if (env.isTest) {
      logger.debug(`   ${text.split('\n').join('\n   ')}`);
    }
  } else {
    logger.info(`📧 Sent "${subject}" to ${to} (messageId ${info.messageId})`);
  }
  return info;
}

function getSentEmails() {
  return sentEmails;
}

module.exports = { sendEmail, getSentEmails, previewMode, isConfigured: Boolean(transport) };
