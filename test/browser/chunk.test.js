/* chunk-viewer.html on a real (software) GPU: the record decode in the
   vertex shader against chunk-core's CPU decode (docs/expand-plan.md).

   The page carries its own checker, chunkSelftest(): it runs the vertex
   shader's GLSL_DECODE under transform feedback over every Morton index
   and over the real chunks of three shapes at lod 0–2, and compares cell,
   mask, pose, the six faceShown() answers and the f32 centre with the CPU.
   The bar is exact, as for sol-v4's classify probe: every field is an
   integer or an exactly representable float, so one difference is a bug.

   CHUNK_PAGE picks the page (default chunk-viewer.html), for mutation runs. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { findChrome, serveStatic, launchChrome } from './harness.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.CHUNK_PAGE || 'chunk-viewer.html';

let server, browser, consoleErrors = [];

before(async () => {
  if (skip) return;
  server = await serveStatic();
  browser = await launchChrome(chrome);
  const s = browser.session;
  // A shader that fails to compile does not throw: compile() logs it.
  s.ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      consoleErrors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
    if (m.method === 'Runtime.exceptionThrown')
      consoleErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  await s.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 600, deviceScaleFactor: 1, mobile: false });
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?shape=sphere&R=64&color=0` });
  await s.waitFor(`!!window.__chunkViewer`, { timeout: 60000, label: 'the chunk viewer to boot' });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

test('the viewer boots, compiles, and expands the sphere', { skip }, async t => {
  assert.deepEqual(consoleErrors, []);
  const v = await browser.session.evaluate('window.__chunkViewer');
  t.diagnostic(JSON.stringify(v.stats));
  assert.equal(v.stats.chunks, 1);
  assert.ok(v.stats.records > 1000, 'the sphere drew almost nothing');
  assert.ok(v.stats.buried > 0, 'a solid sphere has buried voxels to skip');
});

test('decode probe: GPU decode equals CPU decode exactly, and a frame draws', { skip }, async t => {
  const r = await browser.session.evaluate('chunkSelftest()');
  t.diagnostic(`${r.cases} cases, ${r.records} records, ${r.mismatches} mismatches, ${r.ms} ms; ` +
               `centre pixels lit ${r.render.centrePixelsLit}/${r.render.of}`);
  assert.ok(r.records > (1 << 19), 'the probe decoded too little');
  assert.equal(r.mismatches, 0, `first mismatches:\n${JSON.stringify(r.first.slice(0, 4), null, 1)}`);
  assert.equal(r.glError, 0, 'gl error after the probe');
  assert.ok(r.render.centrePixelsLit > 2000, 'the sphere should cover the middle of the frame');
  assert.deepEqual(consoleErrors, []);
});
