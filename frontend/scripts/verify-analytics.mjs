import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ANALYTICS_DATA } from '../src/lib/analyticsData.js';

console.log('Testing Analytics Data Architecture...');

// 1. Held-out A–Z Benchmark Integrity (from benchmarkEvaluationData.json)
assert.equal(ANALYTICS_DATA.classes.length, 26);
assert.equal(ANALYTICS_DATA.classes[0], 'A');
assert.equal(ANALYTICS_DATA.classes[25], 'Z');
assert.equal(ANALYTICS_DATA.raw.total_samples, 1762);
assert.equal(typeof ANALYTICS_DATA.raw.accuracy, 'number');
assert.ok(ANALYTICS_DATA.raw.accuracy > 0.99 && ANALYTICS_DATA.raw.accuracy <= 1.0);
assert.equal(ANALYTICS_DATA.status.badge, 'Historical 26-Class Benchmark Snapshot');

// 2. Class-wise A–Z performance & 26x26 Confusion Matrix
assert.equal(ANALYTICS_DATA.classPerformance.length, 26);
assert.equal(ANALYTICS_DATA.classPerformance[0].label, 'A');
assert.equal(ANALYTICS_DATA.classPerformance[25].label, 'Z');
assert.equal(ANALYTICS_DATA.classPerformance.every((c) => typeof c.accuracy === 'number' && c.support > 0), true);
assert.equal(ANALYTICS_DATA.confusionMatrix.length, 26);
assert.equal(ANALYTICS_DATA.confusionMatrix[0].length, 26);
assert.equal(ANALYTICS_DATA.confusions.totalErrors, 6);
assert.equal(ANALYTICS_DATA.confusions.testMisclassifications.length, 6);

// 3. Global Sign Language Landscape
assert.equal(ANALYTICS_DATA.globalLinguistics.regions.length >= 3, true);

// 4. Analytics Page & Navigation Integration (must NOT reference legacy 27-class HELLO prototype)
const analyticsSrc = await readFile(new URL('../src/sections/AnalyticsPage.jsx', import.meta.url), 'utf8');
assert.equal(analyticsSrc.includes('offlineValidationReport'), false, 'AnalyticsPage must not import stale 27-class report');
assert.equal(analyticsSrc.includes('27 Prototype'), false, 'AnalyticsPage must not display 27 Prototype Classes');
assert.equal(analyticsSrc.includes('HELLO'), false, 'AnalyticsPage must not include HELLO class');
assert.match(analyticsSrc, /Per-Class Validation Matrix \(28 Classes: A–Z, DEL, SPACE\)/);

const modelSrc = await readFile(new URL('../src/sections/Model.jsx', import.meta.url), 'utf8');
assert.match(modelSrc, /View Detailed Analysis/);
assert.match(modelSrc, /\/analytics/);

const routerSrc = await readFile(new URL('../src/context/RouterContext.jsx', import.meta.url), 'utf8');
assert.match(routerSrc, /\/analytics/);

const appSrc = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
assert.match(appSrc, /AnalyticsPage/);
assert.match(appSrc, /isAnalyticsPage/);

const navSrc = await readFile(new URL('../src/components/Navbar.jsx', import.meta.url), 'utf8');
assert.match(navSrc, /to:\s*'\/analytics'/);

const footerSrc = await readFile(new URL('../src/sections/Footer.jsx', import.meta.url), 'utf8');
assert.match(footerSrc, /'analytics'/);

console.log('✓ All Analytics tests and integrity checks PASSED successfully!');
