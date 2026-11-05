/* Occlusion culling on a real (software) GPU (docs/occlusion.md).

   stream-viewer.html carries occlusionSelftest(). On the caves from their
   start chamber (raster only, then by density with the ray pass on top)
   and a terrain from above, through the real queries, with a task
   between frames so the results land as they do in flight:
     same     at rest, every frame with hidden chunks skipped equals the
              frame without, byte for byte;
     skips    in the caves, something is skipped (most of the cubes);
     near     the chunks near the eye are drawn unasked;
     reveal   with the cut frozen, the eye goes through the wall ahead:
              the frame comes back to the plain one, and some chunk that
              was skipped is drawn again.
   Each case three times: queries re-asking visible chunks every frame,
   queries at their default, and the depth readback (docs/occlusion.md §6).
   Three streamBench rows run too (raster, then each method), to check
   the occlusion rows report.

   STREAM_PAGE picks the page (default stream-viewer.html). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { findChrome, serveStatic, launchChrome } from './harness.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.STREAM_PAGE || 'stream-viewer.html';
let server, browser, consoleErrors = [];

before(async () => {
  if (skip) return;
  server = await serveStatic();
  browser = await launchChrome(chrome);
  const s = browser.session;
  s.ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      consoleErrors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
    if (m.method === 'Runtime.exceptionThrown')
      consoleErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  await s.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 240, deviceScaleFactor: 1, mobile: false });
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?world=caves:1&depth=10&workers=2&quiet` });
  await s.waitFor(`typeof occlusionSelftest === 'function' && !!window.__stream`, { timeout: 120000, label: 'the stream viewer to boot' });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

test('occlusionSelftest: skipping hidden chunks never changes a frame at rest, and they come back', { skip, timeout: 900000 }, async t => {
  const r = await browser.session.evaluate('occlusionSelftest()');
  assert.equal(r.cases.length, 3);
  for (const c of r.cases){
    assert.ok(c.converged, `${c.world} ${c.path}: didn't converge`);
    assert.equal(c.failedJobs, 0, `${c.world}: failed jobs`);
    for (const p of c.probes){
      const L = p.last, who = `${c.world} ${c.path} ${p.method}${p.method === 'queries' ? ` revisit ${p.revisit}` : ''}`;
      t.diagnostic(`${who}: ${p.lit} of ${p.pixels} pixels lit; last frame ${L.skipped} chunks skipped (${L.cubes} cubes, ${L.drawnCubes} drawn), ` +
        `${L.queried} queried, ${L.near} near the eye; differing pixels by frame ${p.frames.map(f => f.differ).join(',')}` +
        (p.reveal ? `; through the wall (${p.reveal.step.toFixed(0)} voxels): ${p.reveal.hiddenBefore} hidden before, ${p.reveal.revealed} drawn again, ` +
                    `${p.reveal.lit} lit, differing by frame ${p.reveal.frames.join(',')}` : ''));
      assert.ok(p.lit > 1000, `${who}: the view shows too little`);
      assert.equal(p.differ, 0, `${who}: frames with hidden chunks skipped differ from the plain frame: ${p.frames.map(f => f.differ)}`);
      if (c.world.startsWith('caves')){
        assert.ok(L.near > 0, `${who}: no chunk near the eye`);
        // Raster only, most of the cubes are behind the chamber's walls. By
        // density, the rule already traces many hidden chunks (whose boxes
        // the stencil's depth test then rejects, path-occupancy.md §8), so
        // fewer raster ones are left to skip.
        assert.ok(L.skipped > 0 && (c.path !== 'off' || L.cubes > L.drawnCubes), `${who}: skipped too little (${L.skipped} chunks, ${L.cubes} of ${L.cubes + L.drawnCubes} cubes)`);
        if (c.path !== 'off') assert.ok(c.rayChunks > 0, `${who}: nothing traced`);
      }
      if (p.reveal){
        assert.ok(p.reveal.lit > 1000, `${who}: through the wall shows too little`);
        assert.ok(p.reveal.settled, `${who}: through the wall, the frame didn't come back: ${p.reveal.frames}`);
        assert.ok(p.reveal.revealed > 0, `${who}: through the wall, no skipped chunk came back`);
      }
    }
  }
  assert.equal(r.glError, 0);
  assert.deepEqual(consoleErrors, []);
});

for (const clock of ['timer', 'wall']){
  test(`streamBench (${clock} clock): the occlusion rows report their pairs`, { skip, timeout: 600000 }, async t => {
    // occlusionSelftest's last case leaves the caves at their default view.
    assert.equal(await browser.session.evaluate('window.__stream.world.id'), 'caves:1');
    // The caves' default is the queries (docs/occlusion.md §7).
    const before = await browser.session.evaluate('__occlusion.mode()');
    assert.equal(before, 'queries');
    const r = await browser.session.evaluate(`streamBench({ frames: 8, clock: '${clock}', modes: ['off', 'off/queries', 'off/depth'] })`);
    if (r.error){ assert.equal(clock, 'timer', r.error); t.diagnostic(r.error); return; }
    t.diagnostic(r.rows.map(x => `${x.mode}: ${x.totalMs.toFixed(1)} ms, ${x.cubes} cubes` +
      (Number.isFinite(x.withoutMs) ? ` (${x.withoutMs.toFixed(1)} without; ${x.occluded} skipped, ${x.queried} asked` +
        (Number.isFinite(x.pollMs) ? `, poll ${x.pollMs.toFixed(2)} ask ${x.askMs.toFixed(2)} ms` : '') + ')' : '') + ' (SwiftShader)').join('; '));
    assert.equal(r.rows.length, 3);
    const [base, ...occ] = r.rows;
    assert.ok(!Number.isFinite(base.withoutMs) && base.occluded === 0, 'the base row runs with occlusion off');
    assert.ok(occ[0].mode.endsWith('(occlusion queries)') && occ[1].mode.endsWith('(depth readback)'), occ.map(x => x.mode).join(' / '));
    assert.equal(occ[1].withoutMs, occ[0].withoutMs, 'the second method reuses the first one\'s timing without');
    for (const o of occ){
      assert.ok(Number.isFinite(o.withoutMs) && o.withoutMs > 0, `${o.mode}: no timing without`);
      assert.ok(o.occluded > 0 && o.cubes < base.cubes, `${o.mode} skipped nothing (${o.occluded}, ${o.cubes} of ${base.cubes} cubes)`);
      assert.equal(o.cubes + o.occludedCubes, base.cubes, `${o.mode}: drawn and skipped should add up to the base row`);
    }
    assert.equal(await browser.session.evaluate('__occlusion.mode()'), before, 'the bench gives the mode back');
    assert.deepEqual(consoleErrors, []);
  });
}
