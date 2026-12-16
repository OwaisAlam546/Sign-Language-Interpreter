import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const refLandmarks = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'dataset_reference_landmarks.json'), 'utf8')
);
const SAMPLE_HAND_A = refLandmarks.A;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_BIN,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function waitForServer(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status < 500) return;
    } catch {
      /* waiting for server startup */
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

async function openCdpSession(chromePort) {
  const deadline = Date.now() + 15000;
  let target = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${chromePort}/json/list`);
      if (res.ok) {
        const list = await res.json();
        target = list.find((t) => t.type === 'page');
        if (target?.webSocketDebuggerUrl) break;
      }
    } catch {
      /* waiting for Chrome CDP */
    }
    await sleep(200);
  }
  if (!target?.webSocketDebuggerUrl) {
    throw new Error('Could not connect to Chrome DevTools target');
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  let nextId = 1;
  const pending = new Map();
  const exceptions = [];
  const consoleErrors = [];
  const responses = [];

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      exceptions.push(`${d.text}: ${d.exception?.description || ''}`);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      if (!text.includes('/api/v1/ai')) {
        consoleErrors.push(text);
      }
    } else if (msg.method === 'Network.responseReceived') {
      responses.push({
        url: msg.params.response.url,
        status: msg.params.response.status,
        mimeType: msg.params.response.mimeType,
      });
    }
  };

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evalJS = async (expression) => {
    const out = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (out.exceptionDetails) {
      throw new Error(
        `Browser eval threw: ${out.exceptionDetails.exception?.description || out.exceptionDetails.text}`
      );
    }
    return out.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');

  return {
    send,
    evalJS,
    exceptions,
    consoleErrors,
    responses,
    resetLogs() {
      exceptions.length = 0;
      consoleErrors.length = 0;
      responses.length = 0;
    },
    close() {
      ws.close();
    },
  };
}

async function waitForOnnxBadge(cdp, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await cdp.evalJS(`(() => {
      const hasOverlay = Boolean(document.querySelector('vite-error-overlay'));
      const overlayText = document.querySelector('vite-error-overlay')?.shadowRoot?.textContent || '';
      const txt = document.body?.textContent || '';
      return {
        hasOverlay,
        overlayText: overlayText.slice(0, 300),
        onnxActive: txt.includes('Browser ONNX Active'),
        onnxError: txt.includes('Browser ONNX Error'),
      };
    })()`);
    assert.equal(
      state.hasOverlay,
      false,
      `Vite error overlay appeared: ${state.overlayText}`
    );
    assert.equal(state.onnxError, false, 'LiveDemo reported Browser ONNX Error');
    if (state.onnxActive) return;
    await sleep(250);
  }
  throw new Error('Timed out waiting for "Browser ONNX Active" badge in browser');
}

async function verifyHttpAssets(baseUrl, modeLabel) {
  const mjsUrl = `${baseUrl}/models/onnxruntime/ort-wasm-simd-threaded.mjs`;
  const mjsHead = await fetch(mjsUrl, { method: 'HEAD' });
  assert.equal(mjsHead.status, 200, `[${modeLabel}] HEAD ${mjsUrl} expected 200, got ${mjsHead.status}`);

  const mjsRes = await fetch(mjsUrl);
  assert.equal(mjsRes.status, 200, `[${modeLabel}] GET ${mjsUrl} expected 200, got ${mjsRes.status}`);
  const ct = (mjsRes.headers.get('content-type') || '').toLowerCase();
  assert.ok(
    ct.includes('javascript'),
    `[${modeLabel}] Expected JavaScript MIME type for .mjs, got "${ct}"`
  );
  const mjsBody = await mjsRes.text();
  assert.ok(
    mjsBody.length > 1000 && !mjsBody.includes('ERR_LOAD_PUBLIC_URL'),
    `[${modeLabel}] .mjs payload looks invalid or returned Vite error`
  );

  const wasmUrl = `${baseUrl}/models/onnxruntime/ort-wasm-simd-threaded.wasm`;
  const wasmRes = await fetch(wasmUrl);
  assert.equal(wasmRes.status, 200, `[${modeLabel}] GET ${wasmUrl} expected 200, got ${wasmRes.status}`);
  const wasmBuf = await wasmRes.arrayBuffer();
  assert.ok(wasmBuf.byteLength > 1000000, `[${modeLabel}] .wasm payload too small`);

  // Unrelated path inside /models/onnxruntime must not be hijacked as JavaScript by our dev middleware
  const nonExistent = await fetch(`${baseUrl}/models/onnxruntime/nonexistent.mjs`);
  if (modeLabel === 'dev') {
    const nonExistentCt = (nonExistent.headers.get('content-type') || '').toLowerCase();
    assert.ok(
      !nonExistentCt.includes('javascript'),
      `[dev] Dev middleware must pass unrelated .mjs paths through next(), got MIME "${nonExistentCt}"`
    );
  }

  console.log(`  [PASS] [${modeLabel}] HTTP checks for .mjs (200, ${ct}) and .wasm (200)`);
}

function assertBrowserNetworkClean(responses, baseUrl, modeLabel) {
  const bad = responses.filter(
    (r) => r.url.startsWith(baseUrl) && !r.url.includes('/api/') && r.status >= 400
  );
  assert.deepEqual(bad, [], `[${modeLabel}] Non-API HTTP errors in browser: ${JSON.stringify(bad)}`);

  const mjsResp = responses.find((r) => r.url.includes('/models/onnxruntime/ort-wasm-simd-threaded.mjs'));
  assert.ok(mjsResp && mjsResp.status === 200, `[${modeLabel}] Browser did not load ONNX .mjs with 200`);
  assert.ok(
    (mjsResp.mimeType || '').toLowerCase().includes('javascript'),
    `[${modeLabel}] Browser .mjs response MIME unexpected: ${mjsResp.mimeType}`
  );

  const wasmResp = responses.find((r) => r.url.includes('/models/onnxruntime/ort-wasm-simd-threaded.wasm'));
  assert.ok(wasmResp && wasmResp.status === 200, `[${modeLabel}] Browser did not load ONNX .wasm with 200`);

  const modelResp = responses.find((r) => r.url.includes('/models/alphabet_landmark_model.onnx'));
  assert.ok(modelResp && modelResp.status === 200, `[${modeLabel}] Browser did not load .onnx model with 200`);
}

console.log('Running Vite dev & production preview ONNX browser integration suite...');

const browserBin = findBrowserExecutable();
assert.ok(browserBin, 'No Chrome/Chromium/Edge binary found to verify browser ONNX execution');

const devPort = await getFreePort();
const previewPort = await getFreePort();
const cdpPort = await getFreePort();
const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'signspeak-dev-onnx-'));

// Ensure production dist/ exists for preview verification
if (!fs.existsSync(path.join(rootDir, 'dist', 'index.html'))) {
  console.log('  Building production bundle (dist/) for preview check...');
  execFileSync('node', ['node_modules/vite/bin/vite.js', 'build'], { cwd: rootDir, stdio: 'inherit' });
}

const viteDev = spawn(
  'node',
  ['node_modules/vite/bin/vite.js', '--port', String(devPort), '--strictPort', '--host', '127.0.0.1'],
  { cwd: rootDir, stdio: 'ignore' }
);
const vitePreview = spawn(
  'node',
  ['node_modules/vite/bin/vite.js', 'preview', '--port', String(previewPort), '--strictPort', '--host', '127.0.0.1'],
  { cwd: rootDir, stdio: 'ignore' }
);
const chrome = spawn(
  browserBin,
  [
    '--headless=new',
    '--no-sandbox',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${tmpProfile}`,
    '--no-first-run',
    '--disable-gpu',
    'about:blank',
  ],
  { stdio: 'ignore' }
);

let cdp = null;
try {
  const devUrl = `http://127.0.0.1:${devPort}`;
  const previewUrl = `http://127.0.0.1:${previewPort}`;

  await Promise.all([waitForServer(`${devUrl}/`), waitForServer(`${previewUrl}/`)]);

  // ── Environment 1: Development (npm run dev) HTTP + Browser ──
  await verifyHttpAssets(devUrl, 'dev');
  cdp = await openCdpSession(cdpPort);

  await cdp.send('Page.navigate', { url: `${devUrl}/` });
  await waitForOnnxBadge(cdp);
  assertBrowserNetworkClean(cdp.responses, devUrl, 'dev');
  assert.deepEqual(cdp.exceptions, [], `Dev browser uncaught exceptions: ${cdp.exceptions.join('; ')}`);
  assert.deepEqual(cdp.consoleErrors, [], `Dev console errors: ${cdp.consoleErrors.join('; ')}`);

  // Run actual ONNX model inference inside Vite Dev browser context
  const devInference = await cdp.evalJS(`(async () => {
    const mod = await import('/src/lib/onnxAlphabetLandmark.js');
    return await mod.inferAlphabetLandmark(${JSON.stringify(SAMPLE_HAND_A)}, false);
  })()`);
  assert.equal(devInference.gesture, 'A', `[dev] Expected ONNX inference 'A', got '${devInference.gesture}'`);
  assert.ok(devInference.confidence > 0.8, `[dev] Expected high confidence, got ${devInference.confidence}`);
  console.log(
    `  [PASS] [dev] Browser loaded ONNX session & inferred 'A' (${(devInference.confidence * 100).toFixed(2)}%) without Vite errors`
  );

  // ── Environment 2: Production Preview (vite preview) HTTP + Browser ──
  await verifyHttpAssets(previewUrl, 'preview');
  cdp.resetLogs();
  await cdp.send('Page.navigate', { url: `${previewUrl}/` });
  await waitForOnnxBadge(cdp);
  assertBrowserNetworkClean(cdp.responses, previewUrl, 'preview');
  assert.deepEqual(cdp.exceptions, [], `Preview browser uncaught exceptions: ${cdp.exceptions.join('; ')}`);
  assert.deepEqual(cdp.consoleErrors, [], `Preview console errors: ${cdp.consoleErrors.join('; ')}`);
  console.log('  [PASS] [preview] Production preview loaded ONNX WASM session cleanly in browser');

  console.log('DEV & PREVIEW ONNX RUNTIME INTEGRATION CHECKS PASSED');
} finally {
  try { cdp?.close(); } catch {}
  try { chrome.kill(); } catch {}
  try { viteDev.kill(); } catch {}
  try { vitePreview.kill(); } catch {}
  await sleep(200);
  try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
}
