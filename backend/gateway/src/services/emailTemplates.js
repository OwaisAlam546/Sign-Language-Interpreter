// ─────────────────────────────────────────────────────────────
//  services/emailTemplates.js — EMAIL CONTENT BUILDERS
//  Escapes all user-supplied fields before embedding into HTML.
// ─────────────────────────────────────────────────────────────

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function verificationEmail({ name, link }) {
  const safeName = escapeHtml(name);
  const safeLink = escapeHtml(link);
  return {
    subject: 'SignSpeak AI — verify your email',
    text:
      `Hi ${name},\n\n` +
      `Welcome to SignSpeak AI! Please confirm your email address by opening this link (valid for 1 hour):\n\n` +
      `${link}\n\n` +
      `If you did not create an account, you can safely ignore this email.\n\n` +
      `— The SignSpeak AI team`,
    html:
      `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;background:#0B0F19;color:#E2E8F0;border-radius:12px;padding:32px">` +
      `<h2 style="color:#38BDF8;margin-top:0">SignSpeak&nbsp;AI</h2>` +
      `<p>Hi <strong>${safeName}</strong>,</p>` +
      `<p>Welcome! Please confirm your email address to activate your account.</p>` +
      `<p style="text-align:center;margin:28px 0">` +
      `<a href="${safeLink}" style="display:inline-block;background:#38BDF8;color:#0B0F19;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:bold">Verify email</a>` +
      `</p>` +
      `<p style="color:#94A3B8;font-size:12px">Link valid for 1 hour. If you didn't create an account, ignore this email.</p>` +
      `</div>`,
  };
}

function resetPasswordEmail({ name, link }) {
  const safeName = escapeHtml(name);
  const safeLink = escapeHtml(link);
  return {
    subject: 'SignSpeak AI — reset your password',
    text:
      `Hi ${name},\n\n` +
      `We received a request to reset your SignSpeak AI password. Click the link below to choose a new one (valid for 15 minutes):\n\n` +
      `${link}\n\n` +
      `If you did not request this, you can safely ignore this email — your password stays unchanged.\n\n` +
      `— The SignSpeak AI team`,
    html:
      `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;background:#0B0F19;color:#E2E8F0;border-radius:12px;padding:32px">` +
      `<h2 style="color:#38BDF8;margin-top:0">SignSpeak&nbsp;AI</h2>` +
      `<p>Hi <strong>${safeName}</strong>,</p>` +
      `<p>We received a request to reset your password. Click below to set a new one.</p>` +
      `<p style="text-align:center;margin:28px 0">` +
      `<a href="${safeLink}" style="display:inline-block;background:#38BDF8;color:#0B0F19;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:bold">Reset password</a>` +
      `</p>` +
      `<p style="color:#94A3B8;font-size:12px">Link valid for 15 minutes. If you didn't request this, ignore this email.</p>` +
      `</div>`,
  };
}

function sanitizeHeaderValue(value) {
  // Strip CR, LF, NUL, and ASCII control characters to prevent email header injection
  return String(value ?? '')
    .replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ')
    .trim();
}

function contactInquiryEmail({ name, email, role, subject, message, submittedAt = new Date() }) {
  const cleanName = sanitizeHeaderValue(name);
  const cleanEmail = sanitizeHeaderValue(email);
  const cleanRole = sanitizeHeaderValue(role) || 'Not specified';
  const cleanSubject = sanitizeHeaderValue(subject).slice(0, 150);
  const timestamp = submittedAt instanceof Date ? submittedAt : new Date(submittedAt);
  const formattedTime = Number.isNaN(timestamp.getTime())
    ? new Date().toISOString()
    : `${timestamp.toISOString().replace('T', ' ').slice(0, 19)} UTC`;

  const safeName = escapeHtml(cleanName);
  const safeEmail = escapeHtml(cleanEmail);
  const safeRole = escapeHtml(cleanRole);
  const safeSubject = escapeHtml(cleanSubject);
  const safeTime = escapeHtml(formattedTime);
  const safeMessage = escapeHtml(String(message ?? '').trim()).replace(/\n/g, '<br/>');

  return {
    subject: `[SignSpeak Contact] ${cleanSubject.slice(0, 120)}`,
    text:
      `New inquiry via SignSpeak AI Contact Form\n` +
      `Submitted: ${formattedTime}\n\n` +
      `Name:    ${cleanName}\n` +
      `Email:   ${cleanEmail}\n` +
      `Role:    ${cleanRole}\n` +
      `Subject: ${cleanSubject}\n\n` +
      `Message:\n${String(message ?? '').trim()}\n`,
    html:
      `<div style="font-family:Arial,sans-serif;max-width:580px;margin:0 auto;background:#0B0F19;color:#E2E8F0;border-radius:12px;padding:28px;border:1px solid #1E293B">` +
      `<h2 style="color:#38BDF8;margin:0 0 6px">SignSpeak&nbsp;AI Contact Inquiry</h2>` +
      `<p style="color:#94A3B8;font-size:12px;margin:0 0 18px">Submitted on ${safeTime}</p>` +
      `<table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:16px">` +
      `<tr><td style="padding:6px 0;color:#94A3B8;width:90px"><strong>Name</strong></td><td style="padding:6px 0;color:#F8FAFC">${safeName}</td></tr>` +
      `<tr><td style="padding:6px 0;color:#94A3B8"><strong>Email</strong></td><td style="padding:6px 0"><a href="mailto:${safeEmail}" style="color:#38BDF8;text-decoration:none">${safeEmail}</a></td></tr>` +
      `<tr><td style="padding:6px 0;color:#94A3B8"><strong>Role</strong></td><td style="padding:6px 0;color:#F8FAFC">${safeRole}</td></tr>` +
      `<tr><td style="padding:6px 0;color:#94A3B8"><strong>Subject</strong></td><td style="padding:6px 0;color:#F8FAFC">${safeSubject}</td></tr>` +
      `</table>` +
      `<div style="border-top:1px solid #1E293B;padding-top:16px;line-height:1.6;color:#E2E8F0;white-space:pre-line">${safeMessage}</div>` +
      `</div>`,
  };
}

module.exports = {
  verificationEmail,
  resetPasswordEmail,
  contactInquiryEmail,
  escapeHtml,
  sanitizeHeaderValue,
};
