import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

function read(relPath) {
  return readFileSync(resolve(rootDir, relPath), 'utf-8');
}

console.log('Running Batch 4 frontend remediation regression tests...');

// 1. SplitText must not leave headings permanently invisible and must pause/clean up properly
const splitTextSrc = read('src/components/SplitText.jsx');
assert.ok(!splitTextSrc.includes('style={{ opacity: 0 }}'), 'SplitText root element must not carry inline opacity: 0');
assert.ok(splitTextSrc.includes('paused: !play'), 'SplitText GSAP timeline must start paused when !play');
assert.ok(splitTextSrc.includes('tl.kill()'), 'SplitText useEffect cleanup must kill timeline');
console.log('  [PASS] SplitText visibility, pause, and cleanup');

// 2. RouterContext preserves /analytics and /contact on direct load / reload
const routerSrc = read('src/context/RouterContext.jsx');
assert.ok(!routerSrc.includes('isReloadOrDirect'), 'RouterContext must not overwrite deep links on reload/direct load');
assert.ok(routerSrc.includes('normalizeRoutePath'), 'RouterContext must export normalizeRoutePath helper');
assert.ok(routerSrc.includes("rawNorm === '/analyst'"), 'RouterContext preserves /analyst -> /analytics alias');
console.log('  [PASS] RouterContext deep-link preservation');

// 3. HandOverlay bbox scaling + mirrored text + roundRect fallback
const overlaySrc = read('src/components/HandOverlay.jsx');
assert.ok(!overlaySrc.includes('ctx.strokeRect(x * w, y * h, bw * w, bh * h)'), 'HandOverlay must not double-scale bbox dimensions');
assert.ok(overlaySrc.includes('ctx.strokeRect(x, y, bw, bh)'), 'HandOverlay must draw already-mapped bbox dimensions');
assert.ok(overlaySrc.includes('ctx.setTransform(dpr, 0, 0, dpr, 0, 0);'), 'HandOverlay must restore unflipped transform before drawing text');
assert.ok(overlaySrc.includes("typeof ctx.roundRect === 'function'"), 'HandOverlay must include fallback when ctx.roundRect is unavailable');
console.log('  [PASS] HandOverlay scaling, text orientation, and canvas fallback');

// 4. onnxAlphabetLandmark resets failed session promises
const onnxSrc = read('src/lib/onnxAlphabetLandmark.js');
assert.ok(onnxSrc.includes('sessionPromise = undefined;'), 'onnxAlphabetLandmark must clear rejected sessionPromise to permit retries');
assert.ok(onnxSrc.includes('if (!res.ok) throw new Error'), 'onnxAlphabetLandmark must reject non-OK label responses');
console.log('  [PASS] onnxAlphabetLandmark retry recovery');

// 5. LiveDemo lifecycle, camera error recovery, Try Demo visibility, and env consistency
import { resolveGatewayV1Base, resolveAiApiBase } from '../src/lib/apiBase.js';

assert.equal(resolveGatewayV1Base({}), '/api/v1');
assert.equal(resolveGatewayV1Base({ VITE_API_BASE_URL: '/api' }), '/api/v1');
assert.equal(resolveGatewayV1Base({ VITE_API_BASE_URL: 'https://api.example.com/' }), 'https://api.example.com/api/v1');
assert.equal(resolveGatewayV1Base({ VITE_API_BASE_URL: 'https://api.example.com/api' }), 'https://api.example.com/api/v1');
assert.equal(resolveAiApiBase({ VITE_API_BASE_URL: '/api' }), '/api/v1/ai');
assert.equal(resolveAiApiBase({ VITE_AI_API_BASE: 'https://ai.example.com/api/v1' }), 'https://ai.example.com/api/v1');

const liveDemoSrc = read('src/sections/LiveDemo.jsx');
assert.ok(liveDemoSrc.includes("from '../lib/apiBase.js'"), 'LiveDemo must use resolveAiApiBase helper');
assert.ok(liveDemoSrc.includes('Try Demo'), 'LiveDemo camError recovery overlay must surface Try Demo');
assert.ok(liveDemoSrc.includes('{camError && !demoMode && ('), 'LiveDemo camError overlay must remain visible even after setRun(false)');
assert.ok(liveDemoSrc.includes('landmarkerRef.current?.close()'), 'LiveDemo unmount cleanup must close MediaPipe HandLandmarker');
console.log('  [PASS] LiveDemo camera error recovery, API base normalization, and unmount cleanup');

// 6. ContactPage submits to real gateway contact endpoint + handles clipboard failures
const contactSrc = read('src/sections/ContactPage.jsx');
assert.ok(!contactSrc.includes('Simulate verified asynchronous dispatch process'), 'ContactPage must not fake delivery');
assert.ok(contactSrc.includes('/contact'), 'ContactPage must POST to backend /contact endpoint');
assert.ok(contactSrc.includes("submitStatus === 'error'"), 'ContactPage must render error feedback UI');
assert.ok(contactSrc.includes('await navigator.clipboard.writeText'), 'ContactPage must handle async clipboard rejections');
console.log('  [PASS] ContactPage real submission & clipboard error handling');

// 7. Links, Suspense fallback, HandSkeleton IDs, Navbar drawer, Team placeholders
const heroSrc = read('src/sections/Hero.jsx');
assert.ok(!heroSrc.includes("scrollTo('about')"), 'Hero must not link to non-existent #about section');

const footerSrc = read('src/sections/Footer.jsx');
assert.ok(footerSrc.includes("id === 'analytics' ? '/analytics'"), 'Footer Analytics link must point to /analytics');

const appSrc = read('src/App.jsx');
assert.ok(!appSrc.includes('fallback={null}'), 'App Suspense boundaries must render a non-empty fallback');

const handSkeletonSrc = read('src/components/HandSkeleton.jsx');
assert.ok(handSkeletonSrc.includes('useId()'), 'HandSkeleton must generate unique gradient IDs via useId()');

const navbarSrc = read('src/components/Navbar.jsx');
assert.ok(navbarSrc.includes('tabIndex={open ? undefined : -1}'), 'Navbar mobile drawer links must not be tabbable when closed');
assert.ok(navbarSrc.includes("e.key === 'Escape'"), 'Navbar mobile drawer must close on Escape');

const teamSrc = read('src/sections/Team.jsx');
assert.ok(!teamSrc.includes('@example.com'), 'Team section must not contain placeholder @example.com emails');

const analyticsSrc = read('src/sections/AnalyticsPage.jsx');
assert.ok(analyticsSrc.includes("from '../lib/apiBase.js'"), 'AnalyticsPage must use resolveAiApiBase helper');
console.log('  [PASS] Links, Suspense, unique SVG IDs, drawer focus, and placeholders');

console.log('ALL BATCH 4 UI REGRESSION CHECKS PASSED');
