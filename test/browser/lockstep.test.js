/* classifyCPU ↔ GLSL lockstep, on a real (software) GPU.

   The page carries its own checker, towerSelftest() (see the "lockstep
   selftest" block in sol-v4-tower-contact-sheet.html): it renders the
   classifier and the tracer into integer targets, reads them back and
   compares them with classifyCPU / solidExtentCPU / traceCPU. This file just
   drives it headless, one axis at a time so a failure names its axis, and
   turns the report into assertions. The numbers it prints are what
   docs/measurements.md records.

   The bar:
     classify  exact. The classifier is integer arithmetic end to end, so a
               single differing cell is a bug, never a rounding difference.
     trace     no "bad" rays and no runaway reference walks. Grazes (a float32
               ray picking a neighbouring cell at an edge) are counted and
               reported, not failed; see GRAZE in the page.

   TESTBED_PAGE picks the page (default sol-v4-tower-contact-sheet.html).
   TESTBED_QUICK=1 runs the short settings matrix. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { findChrome, serveStatic, launchChrome, loadSheet } from './harness.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.TESTBED_PAGE || 'sol-v4-tower-contact-sheet.html';
const FULL = process.env.TESTBED_QUICK !== '1';
const AXES = ['shell subsets', 'Td tetrahedra', 'convex polyhedra', 'graph-directed', 'symmetry groups', 'seed scan'];

let server, browser, consoleErrors = [];

before(async () => {
  if (skip) return;
  server = await serveStatic();
  browser = await launchChrome(chrome);
  const s = browser.session;
  // A shader that fails to compile does not throw: compile() logs the info
  // log with console.error and the program is simply missing. Catch that.
  s.ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      consoleErrors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
  });
  await s.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });
  await loadSheet(s, `${server.origin}/${PAGE}`);
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const brief = list => JSON.stringify(list.slice(0, 4), null, 1);

test('the page boots and every program compiles', { skip }, async () => {
  assert.deepEqual(consoleErrors, []);
  const errors = await browser.session.evaluate('window.__errors');
  assert.deepEqual(errors, []);
});

for (let axis = 0; axis < AXES.length; axis++){
  test(`classify probe agrees exactly: ${AXES[axis]}`, { skip }, async t => {
    const r = await browser.session.evaluate(`towerSelftest({ kind: 'classify', full: ${FULL}, axes: [${axis}] })`);
    assert.ok(!r.error, r.error);
    t.diagnostic(`radix ${r.radix}: ${r.classify.cases} cases, ${r.classify.cells} cells, ${r.classify.mismatches} mismatches, ${r.ms} ms`);
    assert.ok(r.classify.cells > 0, 'the probe classified nothing');
    assert.equal(r.classify.mismatches, 0, `first mismatches:\n${brief(r.classify.first)}`);
  });
}

for (let axis = 0; axis < AXES.length; axis++){
  test(`trace probe has no bad rays: ${AXES[axis]}`, { skip }, async t => {
    const r = await browser.session.evaluate(`towerSelftest({ kind: 'trace', full: ${FULL}, axes: [${axis}] })`);
    assert.ok(!r.error, r.error);
    const x = r.trace;
    t.diagnostic(`radix ${r.radix}: ${x.cases} cases, ${x.rays} rays: same ${x.same}, graze ${x.graze}, bad ${x.bad}, ` +
                 `truncated ${x.truncated}, runaway ${x.runaway}; steps p50 ${x.p50} p99 ${x.p99} p99.9 ${x.p999} ` +
                 `max ${x.max}, >384: ${x.over384}; ${r.ms} ms`);
    assert.ok(x.rays > 0, 'the probe traced nothing');
    assert.equal(x.runaway, 0, 'traceCPU hit its guard: the reference walk itself is broken');
    assert.equal(x.bad, 0, `first bad rays:\n${brief(x.first)}`);
  });
}
