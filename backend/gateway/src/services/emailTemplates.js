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

function contactInquiryEmail({ name, email, role, subject, message }) {
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safeRole = escapeHtml(role || 'Not specified');
  const safeSubject = escapeHtml(subject);
  const safeMessage = escapeHtml(message).replace(/\n/g, '<br/>');
  return {
    subject: `[SignSpeak Contact] ${String(subject || '').replace(/[\r\n]+/g, ' ').slice(0, 120)}`,
    text:
      `New inquiry via SignSpeak AI Contact Form\n\n` +
      `Name: ${name}\nEmail: ${email}\nRole: ${role || 'Not specified'}\nSubject: ${subject}\n\n` +
      `${message}\n`,
    html:
      `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;background:#0B0F19;color:#E2E8F0;border-radius:12px;padding:28px">` +
      `<h2 style="color:#38BDF8;margin-top:0">SignSpeak&nbsp;AI Contact Inquiry</h2>` +
      `<p><strong>Name:</strong> ${safeName}<br/><strong>Email:</strong> ${safeEmail}<br/><strong>Role:</strong> ${safeRole}<br/><strong>Subject:</strong> ${safeSubject}</p>` +
      `<hr style="border-color:#1E293B;margin:16px 0"/>` +
      `<p style="white-space:pre-line">${safeMessage}</p>` +
      `</div>`,
  };
}

module.exports = { verificationEmail, resetPasswordEmail, contactInquiryEmail, escapeHtml };
