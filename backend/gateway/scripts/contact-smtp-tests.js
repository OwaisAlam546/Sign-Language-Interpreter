// ─────────────────────────────────────────────────────────────
//  scripts/contact-smtp-tests.js — REAL TCP SMTP CONTACT SUITE
//  Exercises real Express Gateway /api/v1/contact against real
//  local TCP SMTP servers (acceptance, auth failure, refusal,
//  validation, size limit, duplicate blocking, rate limiting).
// ─────────────────────────────────────────────────────────────
const assert = require('node:assert/strict');
const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');

function startMockTcpSmtpServer({ mode = 'accept' } = {}) {
  const receivedMessages = [];
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let dataBuffer = '';
    let envelope = { mailFrom: '', rcptTo: [], authLines: [] };
    let authStep = 0;

    socket.write('220 localhost ESMTP SignSpeak Test Server\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (true) {
        if (inData) {
          const endIdx = buffer.indexOf('\r\n.\r\n');
          const emptyEnd = buffer.startsWith('.\r\n');
          if (emptyEnd || endIdx !== -1) {
            const payload = emptyEnd ? '' : buffer.slice(0, endIdx);
            dataBuffer += payload;
            buffer = emptyEnd ? buffer.slice(3) : buffer.slice(endIdx + 5);
            inData = false;
            receivedMessages.push({
              ...envelope,
              raw: dataBuffer,
            });
            dataBuffer = '';
            socket.write('250 2.0.0 OK queued as test-msg-001\r\n');
            continue;
          }
          break;
        }

        const lineEnd = buffer.indexOf('\r\n');
        if (lineEnd === -1) break;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const upper = line.toUpperCase();

        if (authStep === 1) {
          envelope.authLines.push(line);
          authStep = 2;
          socket.write('334 UGFzc3dvcmQ6\r\n');
        } else if (authStep === 2) {
          envelope.authLines.push(line);
          authStep = 0;
          if (mode === 'auth_fail') {
            socket.write('535 5.7.8 Authentication credentials invalid\r\n');
          } else {
            socket.write('235 2.7.0 Authentication successful\r\n');
          }
        } else if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-localhost Hello\r\n250 AUTH LOGIN PLAIN\r\n');
        } else if (upper.startsWith('AUTH PLAIN')) {
          if (mode === 'auth_fail') {
            socket.write('535 5.7.8 Authentication credentials invalid\r\n');
          } else {
            socket.write('235 2.7.0 Authentication successful\r\n');
          }
        } else if (upper.startsWith('AUTH LOGIN')) {
          authStep = 1;
          socket.write('334 VXNlcm5hbWU6\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
          envelope.mailFrom = line.slice(10).trim();
          socket.write('250 2.1.0 Originator OK\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          envelope.rcptTo.push(line.slice(8).trim());
          socket.write('250 2.1.5 Recipient OK\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        receivedMessages,
        close: () => new Promise((res) => server.close(res)),
      });
    });
  });
}

function getUnusedPort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function startGatewayChild(extraEnv = {}) {
  const gatewayRoot = path.resolve(__dirname, '..');
  const childEnv = {
    ...process.env,
    NODE_ENV: 'development',
    JWT_ACCESS_SECRET: 'test-contact-access-secret-0123456789-abcdef',
    JWT_REFRESH_SECRET: 'test-contact-refresh-secret-9876543210-fedcba',
    CLIENT_URL: 'http://localhost:5173',
    AI_SERVICE_URL: 'http://127.0.0.1:59999',
    SMTP_HOST: '127.0.0.1',
    SMTP_SECURE: 'false',
    SMTP_REJECT_UNAUTHORIZED: 'false',
    ...extraEnv,
  };

  const script = `
    const http = require('http');
    const app = require('./src/app');
    const s = http.createServer(app);
    s.listen(0, '127.0.0.1', () => {
      console.log('GATEWAY_PORT:' + s.address().port);
    });
  `;

  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['-e', script], {
      cwd: gatewayRoot,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error(`Timeout booting gateway child. Output:\n${output}`));
    }, 10000);

    proc.stdout.on('data', (d) => {
      output += d.toString();
      const m = output.match(/GATEWAY_PORT:(\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve({
          baseUrl: `http://127.0.0.1:${m[1]}`,
          stop: () => proc.kill(),
        });
      }
    });
    proc.stderr.on('data', (d) => {
      output += d.toString();
    });
    proc.on('exit', (code) => {
      if (code !== null && !output.includes('GATEWAY_PORT:')) {
        clearTimeout(timer);
        reject(new Error(`Gateway child exited (${code}):\n${output}`));
      }
    });
  });
}

async function postContact(baseUrl, body) {
  const res = await fetch(`${baseUrl}/api/v1/contact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function run() {
  console.log('================================================================');
  console.log('SIGNSPEAK AI: REAL SMTP CONTACT DELIVERY INTEGRATION SUITE');
  console.log('================================================================\n');

  // 1. Unconfigured SMTP in development MUST NOT fake 200 OK
  {
    const gw = await startGatewayChild({
      SMTP_USER: '',
      SMTP_PASS: '',
      CONTACT_RECIPIENT: '',
      EMAIL_FROM: '',
    });
    try {
      const res = await postContact(gw.baseUrl, {
        name: 'Alice Visitor',
        email: 'alice@example.com',
        subject: 'Question',
        message: 'Testing unconfigured SMTP behavior must fail honestly.',
      });
      assert.strictEqual(res.status, 503);
      assert.strictEqual(res.data?.success, false);
      console.log('  [PASS] 1. Unconfigured dev SMTP rejects with HTTP 503 (never fake 200)');
    } finally {
      gw.stop();
    }
  }

  // 2. Real TCP SMTP delivery + email format + duplicate blocking + rate limiting
  {
    const smtp = await startMockTcpSmtpServer({ mode: 'accept' });
    const gw = await startGatewayChild({
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtp.port),
      SMTP_USER: 'smtp-sender@signspeak.test',
      SMTP_PASS: 'super-secret-smtp-password',
      EMAIL_FROM: '"SignSpeak AI" <no-reply@signspeak.test>',
      CONTACT_RECIPIENT: 'inbox@signspeak.test',
    });

    try {
      const validBody = {
        name: 'Jordan Mercer',
        email: 'jordan.mercer@example.com',
        role: 'AI / ML Researcher',
        subject: 'Research Collaboration Request',
        message: 'Hello SignSpeak team,\nWe would like to evaluate your 28-class ONNX pipeline.',
        website: '',
      };
      const ok = await postContact(gw.baseUrl, validBody);
      assert.strictEqual(ok.status, 200);
      assert.strictEqual(ok.data?.success, true);
      assert.strictEqual(smtp.receivedMessages.length, 1);

      const rawMail = smtp.receivedMessages[0].raw;
      assert.ok(smtp.receivedMessages[0].rcptTo.some((r) => r.includes('inbox@signspeak.test')), 'Recipient inbox must receive mail');
      assert.ok(rawMail.includes('From: SignSpeak AI <no-reply@signspeak.test>'), 'From must use configured sender, not visitor');
      assert.ok(rawMail.includes('Reply-To: Jordan Mercer <jordan.mercer@example.com>'), 'Reply-To must be visitor email');
      assert.ok(rawMail.includes('[SignSpeak Contact] Research Collaboration Request'), 'Subject header must be present');
      assert.ok(rawMail.includes('Submitted:'), 'Timestamp must be included in email body');
      assert.ok(rawMail.includes('Jordan Mercer') && rawMail.includes('jordan.mercer@example.com'), 'Visitor name & email must appear in body');
      assert.ok(rawMail.includes('We would like to evaluate your 28-class ONNX pipeline.'), 'Full message must appear in body');
      console.log('  [PASS] 2. Valid contact submission delivered over TCP SMTP with Reply-To, sender & timestamp');

      // Duplicate submission within cooldown -> 409 DUPLICATE_SUBMISSION (second SMTP email NOT sent)
      const dup = await postContact(gw.baseUrl, validBody);
      assert.strictEqual(dup.status, 409);
      assert.strictEqual(dup.data?.error?.code, 'DUPLICATE_SUBMISSION');
      assert.strictEqual(smtp.receivedMessages.length, 1);
      console.log('  [PASS] 3. Duplicate submission blocked with HTTP 409 without resending email');

      // Rate limit enforcement (RATE_LIMITS.CONTACT_MAX = 5 in non-test mode; hit until 429)
      let hit429 = false;
      for (let i = 0; i < 6; i++) {
        const r = await postContact(gw.baseUrl, {
          name: `RateUser ${i}`,
          email: `rate${i}@example.com`,
          subject: `Rate Check ${i}`,
          message: `Rate limit check submission number ${i} with sufficient length.`,
        });
        if (r.status === 429) {
          hit429 = true;
          assert.strictEqual(r.data?.error?.code, 'RATE_LIMITED');
          break;
        }
      }
      assert.ok(hit429, 'Contact rate limiter must return HTTP 429 after burst threshold');
      console.log('  [PASS] 4. Contact rate limiter triggers HTTP 429 RATE_LIMITED cleanly');
    } finally {
      gw.stop();
      await smtp.close();
    }
  }

  // 3. Input Validation, Header Injection Prevention & Payload Size Bounds
  {
    const smtp = await startMockTcpSmtpServer({ mode: 'accept' });
    const gw = await startGatewayChild({
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtp.port),
      SMTP_USER: 'smtp-sender@signspeak.test',
      SMTP_PASS: 'super-secret-smtp-password',
      EMAIL_FROM: '"SignSpeak AI" <no-reply@signspeak.test>',
      CONTACT_RECIPIENT: 'inbox@signspeak.test',
    });

    try {
      const missing = await postContact(gw.baseUrl, { name: '', email: '', subject: '', message: '' });
      assert.strictEqual(missing.status, 422);
      assert.ok(Array.isArray(missing.data?.error?.details) && missing.data.error.details.length >= 4);
      console.log('  [PASS] 5. Missing required fields rejected with 422 + field details');

      const badEmail = await postContact(gw.baseUrl, {
        name: 'Bad Email',
        email: 'not-an-email',
        subject: 'Hello',
        message: 'Long enough message body here.',
      });
      assert.strictEqual(badEmail.status, 422);
      console.log('  [PASS] 6. Invalid email address rejected with 422');

      const inj = await postContact(gw.baseUrl, {
        name: 'Attacker\r\nBcc: victim@example.com',
        email: 'attacker@example.com',
        subject: 'Hello\nCc: leak@example.com',
        message: 'Long enough message body attempting injection.',
      });
      assert.strictEqual(inj.status, 422);
      console.log('  [PASS] 7. CR/LF email header injection rejected cleanly (422)');

      const longMsg = await postContact(gw.baseUrl, {
        name: 'Long Msg',
        email: 'long@example.com',
        subject: 'Too long',
        message: 'A'.repeat(2500),
      });
      assert.strictEqual(longMsg.status, 422);

      const hugePayload = JSON.stringify({
        name: 'Huge Body',
        email: 'huge@example.com',
        subject: 'Too huge',
        message: 'B'.repeat(20000),
      });
      const tooLarge = await postContact(gw.baseUrl, hugePayload);
      assert.strictEqual(tooLarge.status, 413);
      assert.strictEqual(tooLarge.data?.error?.code, 'PAYLOAD_TOO_LARGE');
      console.log('  [PASS] 8. Oversized message (422) and oversized >16KB payload (413) rejected');
    } finally {
      gw.stop();
      await smtp.close();
    }
  }

  // 3. SMTP Authentication Failure (535) -> 503 EMAIL_AUTH_FAILED without credential leaks
  {
    const smtp = await startMockTcpSmtpServer({ mode: 'auth_fail' });
    const gw = await startGatewayChild({
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtp.port),
      SMTP_USER: 'wrong-user@signspeak.test',
      SMTP_PASS: 'TOP_SECRET_DO_NOT_LEAK',
      EMAIL_FROM: 'wrong-user@signspeak.test',
      CONTACT_RECIPIENT: 'inbox@signspeak.test',
    });
    try {
      const res = await postContact(gw.baseUrl, {
        name: 'Auth Test',
        email: 'auth@example.com',
        subject: 'Auth Check',
        message: 'Testing SMTP 535 auth failure error handling.',
      });
      assert.strictEqual(res.status, 503);
      assert.strictEqual(res.data?.error?.code, 'EMAIL_AUTH_FAILED');
      const serialized = JSON.stringify(res.data);
      assert.ok(!serialized.includes('TOP_SECRET_DO_NOT_LEAK'), 'Must never leak SMTP password');
      assert.ok(!serialized.includes('wrong-user@signspeak.test'), 'Must never leak SMTP user');
      console.log('  [PASS] 9. SMTP 535 auth failure returns safe HTTP 503 EMAIL_AUTH_FAILED with no leaks');
    } finally {
      gw.stop();
      await smtp.close();
    }
  }

  // 4. SMTP Connection Failure (ECONNREFUSED) -> 503 EMAIL_PROVIDER_UNAVAILABLE
  {
    const deadPort = await getUnusedPort();
    const gw = await startGatewayChild({
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(deadPort),
      SMTP_USER: 'sender@signspeak.test',
      SMTP_PASS: 'secret-pass',
      EMAIL_FROM: 'sender@signspeak.test',
      CONTACT_RECIPIENT: 'inbox@signspeak.test',
    });
    try {
      const res = await postContact(gw.baseUrl, {
        name: 'Conn Test',
        email: 'conn@example.com',
        subject: 'Conn Check',
        message: 'Testing unreachable SMTP server failure handling.',
      });
      assert.strictEqual(res.status, 503);
      assert.strictEqual(res.data?.error?.code, 'EMAIL_PROVIDER_UNAVAILABLE');
      console.log('  [PASS] 10. SMTP connection failure returns safe HTTP 503 EMAIL_PROVIDER_UNAVAILABLE');
    } finally {
      gw.stop();
    }
  }

  console.log('\nALL 10 REAL SMTP CONTACT DELIVERY CHECKS PASSED!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
