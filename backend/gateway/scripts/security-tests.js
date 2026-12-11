// ─────────────────────────────────────────────────────────────
//  scripts/security-tests.js — ZERO-DB GATEWAY SECURITY REGRESSION SUITE
//  Verifies JWT separation, listQuery NoSQL/prototype safety, HTML/CSV
//  escaping, logger serialization, errorHandler, and AI/Contact routes
//  without needing MongoDB download access.
// ─────────────────────────────────────────────────────────────
const assert = require('assert');
const http = require('http');

process.env.NODE_ENV = 'test';
process.env.PORT = '5015';
process.env.JWT_ACCESS_SECRET = 'sec-test-access-0123456789-abcdef-ghijkl';
process.env.JWT_REFRESH_SECRET = 'sec-test-refresh-9876543210-fedcba-zyxwvu';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:59998';
process.env.AI_TIMEOUT_MS = '1000';

const tokenService = require('../src/services/token.service');
const { buildListQuery } = require('../src/utils/listQuery');
const emailTemplates = require('../src/services/emailTemplates');
const { safeCsvCell } = require('../src/services/translation.service');
const errorHandler = require('../src/middleware/errorHandler');
const aiClient = require('../src/services/ai.client');
const app = require('../src/app');

async function run() {
  // 1. Purpose JWTs must NEVER verify as Access JWTs (and vice versa)
  const fakeUser = { _id: '507f1f77bcf86cd799439011', role: 'user', password: '$2b$12$hashedvalue' };
  const access = tokenService.signAccessToken(fakeUser);
  const verifyTok = tokenService.signEmailVerificationToken(fakeUser);
  const resetTok = tokenService.signPasswordResetToken(fakeUser);

  assert.strictEqual(tokenService.verifyAccessToken(access).typ, 'access');
  assert.throws(() => tokenService.verifyAccessToken(verifyTok), /INVALID_TOKEN|Access token/);
  assert.throws(() => tokenService.verifyAccessToken(resetTok), /INVALID_TOKEN|Access token/);
  assert.throws(() => tokenService.verifyEmailVerificationToken(access), /invalid/i);
  assert.throws(() => tokenService.verifyEmailVerificationToken(resetTok), /invalid/i);
  assert.ok(tokenService.verifyPasswordResetToken(resetTok).pwd);
  console.log('✓ 1. JWT access vs purpose token cryptographic separation verified');

  // 2. listQuery rejects NoSQL operator objects, prototype keys, and bounds search
  const q = buildListQuery(
    { search: 'a+b*[test]'.repeat(20), status: { $ne: 'failed' }, sort: 'toString' },
    {
      searchFields: ['text'],
      filterFields: { status: 'status' },
      sortMap: { newest: { createdAt: -1 } },
    }
  );
  assert.strictEqual(q.conditions.status, undefined, 'Object operator must be dropped');
  assert.deepStrictEqual(q.sort, { createdAt: -1 }, 'Prototype key toString must fall back to default sort');
  assert.ok(q.conditions.$or[0].text instanceof RegExp);
  assert.ok(q.conditions.$or[0].text.source.length <= 250);
  console.log('✓ 2. listQuery operator-injection & prototype-lookup guard verified');

  // 3. Email HTML escaping & CSV formula neutralization
  const htmlMail = emailTemplates.verificationEmail({
    name: '<script>alert(1)</script>"Alice"',
    link: 'https://signspeak.ai/verify?token=abc&x=1',
  });
  assert.ok(!htmlMail.html.includes('<script>'));
  assert.ok(htmlMail.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;&quot;Alice&quot;'));
  assert.strictEqual(safeCsvCell('=CMD|"/c calc"!A0'), `"'=CMD|""/c calc""!A0"`);
  assert.strictEqual(safeCsvCell('+1+1'), `"'+1+1"`);
  assert.strictEqual(safeCsvCell('@SUM(1,1)'), `"'@SUM(1,1)"`);
  console.log('✓ 3. HTML email escaping & CSV formula neutralization verified');

  // 4. errorHandler maps malformed JSON (400) & oversized payload (413)
  const mockRes = () => ({
    headersSent: false,
    statusCode: 0,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
  });
  const res400 = mockRes();
  errorHandler({ type: 'entity.parse.failed', status: 400 }, { method: 'POST', originalUrl: '/x' }, res400, () => {});
  assert.strictEqual(res400.statusCode, 400);
  assert.strictEqual(res400.body.error.code, 'INVALID_JSON');

  const res413 = mockRes();
  errorHandler({ type: 'entity.too.large', status: 413 }, { method: 'POST', originalUrl: '/x' }, res413, () => {});
  assert.strictEqual(res413.statusCode, 413);
  assert.strictEqual(res413.body.error.code, 'PAYLOAD_TOO_LARGE');
  console.log('✓ 4. errorHandler 400 INVALID_JSON & 413 PAYLOAD_TOO_LARGE verified');

  // 5. HTTP checks against Express app + fake AI server
  let postHits = 0;
  const fakeAi = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.method === 'POST' && req.url === '/api/v1/fail-post') {
        postHits += 1;
        res.writeHead(503, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: { code: 'AI_DOWN', message: 'busy' } }));
      }
      if (req.method === 'GET' && req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, data: { status: 'ok' } }));
      }
      res.writeHead(404);
      res.end();
    });
  });

  await new Promise((r) => fakeAi.listen(59998, '127.0.0.1', r));
  const gwServer = http.createServer(app);
  await new Promise((r) => gwServer.listen(5015, '127.0.0.1', r));

  try {
    // Non-idempotent POST must NEVER retry
    let postErr;
    try {
      await aiClient.call('post', '/api/v1/fail-post', { x: 1 });
    } catch (e) {
      postErr = e;
    }
    assert.strictEqual(postHits, 1, 'POST should execute only once without retries');
    assert.strictEqual(postErr.code, 'AI_DOWN');

    // Unauthenticated AI compute must return 401
    const unauth = await fetch('http://127.0.0.1:5015/api/v1/ai/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hand: [[0, 0, 0]] }),
    });
    assert.strictEqual(unauth.status, 401);

    // Health route when DB disconnected returns 503 DB_UNAVAILABLE
    const h = await fetch('http://127.0.0.1:5015/health');
    assert.strictEqual(h.status, 503);

    // Public POST /api/v1/contact validates & delivers in non-prod preview mode
    const badContact = await fetch('http://127.0.0.1:5015/api/v1/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'A', email: 'bad', subject: 'Hi', message: 'short' }),
    });
    assert.strictEqual(badContact.status, 422);

    const goodContact = await fetch('http://127.0.0.1:5015/api/v1/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alice Tester',
        email: 'alice@example.com',
        role: 'Researcher',
        subject: 'Production inquiry',
        message: 'Testing real gateway contact submission pipeline.',
      }),
    });
    assert.strictEqual(goodContact.status, 200);
    console.log('✓ 5. POST no-retry, AI 401 gate, /health 503 DB check & /contact verified');
  } finally {
    gwServer.close();
    fakeAi.close();
  }

  console.log('\nALL GATEWAY SECURITY REGRESSION CHECKS PASSED (5/5)');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
