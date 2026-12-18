// ─────────────────────────────────────────────────────────────
//  services/email.service.js — EMAIL DELIVERY
//  Uses real SMTP transport when credentials are configured.
//  Only allows in-memory jsonTransport during NODE_ENV=test so
//  development/production never report fake delivery success.
// ─────────────────────────────────────────────────────────────
const nodemailer = require('nodemailer');
const env = require('../config/env');
const logger = require('../utils/logger');
const ApiError = require('../utils/ApiError');

const sentEmails = [];
const hasSmtp = Boolean(env.smtpHost && env.smtpUser && env.smtpPass);
const previewMode = !hasSmtp && env.isTest;

function createTransport() {
  if (hasSmtp) {
    logger.info(`Email service ready (SMTP ${env.smtpHost}:${env.smtpPort}, secure=${env.smtpSecure})`);
    return nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpSecure,
      auth: { user: env.smtpUser, pass: env.smtpPass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      tls: {
        rejectUnauthorized: env.smtpRejectUnauthorized,
      },
    });
  }
  if (env.isTest) {
    logger.info('Email service in TEST capture mode (no SMTP credentials set for NODE_ENV=test).');
    return nodemailer.createTransport({ jsonTransport: true });
  }
  logger.error('Email service not configured: SMTP_USER and SMTP_PASS are missing.');
  return null;
}

const transport = createTransport();

function mapSmtpError(err) {
  if (err instanceof ApiError) return err;
  const code = String(err?.code || '').toUpperCase();
  const responseCode = Number(err?.responseCode || 0);

  logger.error(`SMTP delivery failure (code=${code || 'UNKNOWN'}, responseCode=${responseCode || 'NONE'})`);

  if (code === 'EAUTH' || responseCode === 534 || responseCode === 535) {
    return new ApiError(
      503,
      'EMAIL_AUTH_FAILED',
      'Email delivery service authentication failed. Please try again later or use direct email.'
    );
  }
  if (
    code === 'ECONNECTION' ||
    code === 'ECONNREFUSED' ||
    code === 'ETIMEDOUT' ||
    code === 'ENOTFOUND' ||
    code === 'ESOCKET' ||
    code === 'EDNS'
  ) {
    return new ApiError(
      503,
      'EMAIL_PROVIDER_UNAVAILABLE',
      'Unable to reach the email delivery server. Please try again later or use direct email.'
    );
  }
  return new ApiError(
    502,
    'EMAIL_DELIVERY_FAILED',
    'The email server could not accept the message right now. Please try again later.'
  );
}

async function sendEmail({ to, subject, text, html, replyTo }) {
  if (!transport) {
    throw new ApiError(
      503,
      'EMAIL_NOT_CONFIGURED',
      'Email delivery service is not configured on the server. Please use the direct email address.'
    );
  }

  let info;
  try {
    info = await transport.sendMail({
      from: env.emailFrom,
      to,
      replyTo,
      subject,
      text,
      html,
    });
  } catch (err) {
    throw mapSmtpError(err);
  }

  if (previewMode) {
    sentEmails.push({ to, replyTo, subject, text, html, at: new Date().toISOString() });
    if (sentEmails.length > 200) sentEmails.shift();
    logger.info(`📧 [test capture] To: ${to} | ${subject}`);
    return info;
  }

  const accepted = Array.isArray(info?.accepted) ? info.accepted : [];
  const rejected = Array.isArray(info?.rejected) ? info.rejected : [];
  if (accepted.length === 0 || rejected.length > 0) {
    logger.error(`SMTP server rejected recipient (accepted=${accepted.length}, rejected=${rejected.length})`);
    throw new ApiError(
      502,
      'EMAIL_DELIVERY_REJECTED',
      'The mail server rejected delivery for the configured recipient.'
    );
  }

  logger.info(`📧 Delivered "${subject}" to ${to} (messageId ${info.messageId})`);
  return info;
}

async function verifyConnection() {
  if (!transport) return false;
  if (previewMode) return true;
  await transport.verify();
  return true;
}

function getSentEmails() {
  return sentEmails;
}

module.exports = {
  sendEmail,
  verifyConnection,
  getSentEmails,
  previewMode,
  isConfigured: Boolean(transport),
  hasSmtp,
};
