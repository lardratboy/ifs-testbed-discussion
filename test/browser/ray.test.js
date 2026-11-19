/* The ray path on a real (software) GPU (docs/ray-plan.md, decision 8).

   stream-viewer.html carries raySelftest(). On a porous testbed row and a
   smooth sphere traced from lod 0, and a terrain split between raster
   (lod 0) and ray (above), it checks three things against ray-core.js's
   CPU twin:
     classify  GLSL classifyPages against classifyPagesCPU, EXACTLY (the
               classifier is integer-only, so one difference is a bug);
     trace     GLSL traceRay against traceCPU in float64, with sol-v4's
               graze excuses (bad must be 0);
     bound     the depth bound: the raster's depth, read back, must be its
               own distance, and the bounded march must equal traceCPU's
               with the same tMax (docs/ray-depth-plan.md);
     mask      the stencil (docs/stencil-pass.md): the pixels the ray
               pass runs on must be those whose ray enters a traced box
               before the raster's surface, none missed and none far
               outside;
     raster against ray  the same converged view drawn both ways, by
               distance: every disagreement must be a sub-pixel graze.
   streamBench() runs too, on both clocks, to check it reports without
   throwing; its numbers are SwiftShader's and mean nothing.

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
  await s.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 600, deviceScaleFactor: 1, mobile: false });
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?world=row:146&depth=6&workers=2&quiet` });
  await s.waitFor(`typeof raySelftest === 'function' && !!window.__stream`, { timeout: 60000, label: 'the stream viewer to boot' });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

test('raySelftest: classify exact, trace without bad rays, raster and ray draw the same voxels and words', { skip, timeout: 900000 }, async t => {
  const r = await browser.session.evaluate('raySelftest()');
  assert.equal(r.cases.length, 5);
  for (const c of r.cases){
    const v = c.rasterVsRay;
    t.diagnostic(`${c.world} D=${c.depth} path ${c.path}: ${c.rayChunks} ray chunks, ${c.rasterChunks} raster, ${c.pages} pages on ${c.bricks} bricks; ` +
      `classify ${c.classify.cells} cells, ${c.classify.mismatches} mismatches; trace ${c.trace.rays} rays, ${c.trace.same} same, ` +
      `${c.trace.sameCoarse} same coarse cell, ${c.trace.graze} graze, ${c.trace.bad} bad, steps median ${c.trace.stepStats.median} max ${c.trace.stepStats.max}; ` +
      `raster vs ray ${(100 * v.agree).toFixed(2)}% agree, ${v.graze} graze, ${v.bad} bad; ` +
      `attr ${c.attr.hits} hits, ${c.attr.mismatches} mismatches, ${c.attr.none} without a word; ` +
      `words ${c.words.compared} same cell (${c.words.same} same word, ${c.words.differ} differ, ${c.words.rayNone} ray none), ${c.words.otherCell} other cells`);
    assert.ok(c.convergedRaster && c.converged, `${c.world}: didn't converge`);
    assert.equal(c.failedJobs, 0, `${c.world}: failed jobs`);
    assert.ok(c.rayChunks > 0, `${c.world}: nothing was traced`);
    assert.ok(c.classify.hits > 0, `${c.world}: the classify sample hit nothing`);
    assert.equal(c.classify.mismatches, 0, `${c.world}: ${JSON.stringify(c.classify.first)}`);
    assert.equal(c.trace.bad, 0, `${c.world}: ${JSON.stringify(c.trace.first)}`);
    assert.equal(c.trace.truncated, 0, `${c.world}: truncated rays`);
    assert.equal(v.bad, 0, `${c.world}: raster and ray disagree: ${JSON.stringify(v.first)}`);
    assert.ok(v.both > 1000, `${c.world}: the comparison saw too little`);
    // Step 6: the GPU's word lookup equals the CPU's at every hit, exactly;
    // the heap never filled; and where the two paths hit the same cell
    // they show the same word, exactly.
    // Hits with a word: a hit on a buried cell only says both sides have none (the
    // terrain's 64-voxel crust once passed this on 1,238 of them, 5730d19).
    assert.ok(c.attr.hits - c.attr.none > 1000, `${c.world}: the attr probe hit too few words (${c.attr.hits} hits, ${c.attr.none} without one)`);
    assert.equal(c.attr.mismatches, 0, `${c.world}: ${JSON.stringify(c.attr.first)}`);
    assert.equal(c.heapFull, 0, `${c.world}: the heap filled`);
    assert.ok(c.words.compared > 1000, `${c.world}: the word comparison saw too little`);
    assert.equal(c.words.differ, 0, `${c.world}: raster and ray words differ on one cell: ${JSON.stringify(c.words.first)}`);
    assert.equal(c.words.rayNone, 0, `${c.world}: ray hits without a word`);
    // The depth bound (docs/ray-depth-plan.md): the raster's depth read back
    // as its own distances, and the bounded march equal to traceCPU's.
    const b = c.bound;
    t.diagnostic(`  bound: ${b.covered} of ${b.rays} pixels covered by raster, depth max rel ${b.depthMaxRel.toExponential(1)}; ` +
      `${b.same} same, ${b.sameCoarse} same coarse, ${b.graze} graze, ${b.atBound} at the bound, ${b.bad} bad; ${b.cut} hits hidden; ` +
      `steps mean ${b.steps.unbounded.mean.toFixed(1)} → ${b.steps.bounded.mean.toFixed(1)}, max ${b.steps.unbounded.max} → ${b.steps.bounded.max}`);
    assert.equal(b.depthBad, 0, `${c.world}: depth doesn't read back as the raster's distance: ${JSON.stringify(b.first)}`);
    assert.equal(b.bad, 0, `${c.world}: bounded march: ${JSON.stringify(b.first)}`);
    assert.equal(b.truncated, 0, `${c.world}: bounded rays truncated`);
    // The stencil: the ray pass runs wherever a traced box is, and only there.
    const m = c.mask;
    t.diagnostic(`  mask: ${m.boxesMarked} of ${m.boxes} traced boxes drawn, ${m.marked} of ${m.pixels} pixels marked (${(100 * m.share).toFixed(1)}%), ` +
      `${m.inside} into a box before the raster, ${m.hidden} only behind it; ${m.missed} missed, ${m.extra} extra; ` +
      `steps a pixel ${m.steps.all.toFixed(1)} → ${m.steps.marked.toFixed(1)}`);
    assert.equal(m.missed, 0, `${c.world}: the stencil missed pixels of traced chunks: ${JSON.stringify(m.first)}`);
    assert.equal(m.extra, 0, `${c.world}: the stencil marked pixels far from every traced chunk: ${JSON.stringify(m.first)}`);
    assert.ok(m.inside > 1000 && m.boxesMarked > 0, `${c.world}: the mask saw too little`);
    // The eye inside a traced chunk: its own box marks the screen from within.
    const mi = c.maskInside;
    t.diagnostic(`  mask, eye inside ${mi.chunk}: ${mi.marked} marked (${(100 * mi.share).toFixed(1)}%), ${mi.inside} into a box before the raster; ` +
      `${mi.missed} missed, ${mi.extra} extra`);
    assert.equal(mi.missed, 0, `${c.world}: eye inside ${mi.chunk}, the stencil missed pixels: ${JSON.stringify(mi.first)}`);
    assert.equal(mi.extra, 0, `${c.world}: eye inside ${mi.chunk}, extra pixels: ${JSON.stringify(mi.first)}`);
    assert.ok(mi.inside > 1000, `${c.world}: eye inside ${mi.chunk}, the probe saw too little`);
    if (c.path !== '0'){
      // A hybrid: some pixels see traced boxes only behind the raster, and
      // those must be left unmarked (the depth test).
      assert.ok(m.hidden > 0 && m.share < 0.99, `${c.world} ${c.path}: the stencil limited nothing (${m.hidden} hidden, ${(100 * m.share).toFixed(1)}% marked)`);
      assert.ok(c.rasterChunks > 0, `${c.world} ${c.path}: nothing was rasterized`);
      assert.ok(b.covered > 1000 && b.cut > 0, `${c.world}: the bound was never exercised (${b.covered} covered, ${b.cut} cut)`);
      assert.ok(b.steps.bounded.mean < b.steps.unbounded.mean, `${c.world}: the bound saved no steps`);
    }
  }
  assert.equal(r.glError, 0);
  assert.deepEqual(consoleErrors, []);
});

/* Both clocks: the timer queries where this Chrome has them (SwiftShader
   usually doesn't, and the test used to stop there), and always the
   wall-clock fallback, which is what a browser without the extension
   gets. The fallback also reports submitMs. */
for (const clock of ['timer', 'wall']){
  test(`streamBench (${clock} clock) runs and reports every mode`, { skip, timeout: 900000 }, async t => {
    // The seven rows from before occlusion: with its three rows (each timed
    // twice) the run passed 15 min under SwiftShader. occlusion.test.js
    // checks the occlusion pair on the caves, where it skips something.
    const MODES = ['off', 'density', 'density/discard', 'density/full', '3', '1', '0'];
    const r = await browser.session.evaluate(`streamBench({ frames: 8, clock: '${clock}', modes: ${JSON.stringify(MODES)} })`);
    if (r.error){ assert.equal(clock, 'timer', r.error); t.diagnostic(r.error); return; }
    t.diagnostic(r.rows.map(x => `${x.mode}: ${x.totalMs.toFixed(1)} ms` +
      (Number.isFinite(x.submitMs) ? ` (submit ${x.submitMs.toFixed(2)})` : '') + ' (SwiftShader)').join('; '));
    assert.equal(r.clock, clock);
    assert.equal(r.rows.length, MODES.length);
    const row = Object.fromEntries(MODES.map((m, i) => [m, r.rows[i]]));
    assert.ok(row.density.mode.startsWith('density'), row.density.mode);
    // The stencil (docs/stencil-pass.md): the density row marks its traced
    // chunks; the next two are the same view with the old discarding ray
    // pass, then with the full-screen pass, and each reports its mask.
    assert.ok(row['density/discard'].mode.includes('discarded'), row['density/discard'].mode);
    assert.ok(row['density/full'].mode.endsWith('full-screen ray pass'), row['density/full'].mode);
    assert.equal(row['density/full'].marked, 0);
    for (const m of ['density/discard', 'density/full'])
      assert.equal(row[m].rayChunks, row.density.rayChunks, `${m} should trace what the density row traces`);
    assert.ok(row.density.rayChunks === 0 || row.density.marked > 0, 'the density row traced chunks but marked none');
    if (row.density.rayChunks){
      assert.equal(row['density/full'].maskShare, 1, 'the full-screen pass runs on every pixel');
      assert.ok(row.density.maskShare > 0 && row.density.maskShare <= 1 && row['density/discard'].maskShare === row.density.maskShare, JSON.stringify(r.rows.map(x => x.maskShare)));
    }
    assert.ok(row['0'].rayChunks > 0 && row['0'].cubes === 0 && row['0'].marked > 0, 'ray only should draw no cubes');
    assert.ok(row.off.rayChunks === 0 && row.off.cubes > 0, 'raster only should trace nothing');
    assert.ok(row.off.rasterMs > 0 && row['0'].rayMs > 0, 'each pass should cost something');
    assert.deepEqual(consoleErrors, []);
  });
}
