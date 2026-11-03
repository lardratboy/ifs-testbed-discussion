/* stream-viewer.html with real module workers on a real (software) GPU
   (docs/stream-plan.md, "What gets built" 10).

   The page carries its own checker, streamSelftest(): it flies the real
   streamer, pool and workers over a testbed row (converge, fly, stop),
   repeats the flight under §6's tiny cache, then switches to a shape with
   jobs still in flight. Every frame is held to the invariants that
   stream-core.test.js holds in Node (no overlap, nothing drawn that isn't
   resident, upload budget, eviction only of unprotected chunks, no holes
   once the top chunk is in), and every phase must end converged and draw
   something. The decisions themselves are tested in Node; this is the
   check that the threads, the buffers and the shader agree with them.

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
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?world=row:146&depth=6&workers=2` });
  await s.waitFor(`!!window.__stream`, { timeout: 60000, label: 'the stream viewer to boot' });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

test('the viewer boots: rows load from sol-v4, workers start, the cut streams in', { skip }, async t => {
  await browser.session.waitFor(`window.__stream && window.__stream.mode === 'workers' && window.__stream.resident > 0`,
                                { timeout: 60000, label: 'workers to deliver a chunk' });
  const v = await browser.session.evaluate('window.__stream');
  t.diagnostic(JSON.stringify({ world: v.world, cut: v.cut, resident: v.resident, mode: v.mode }));
  assert.equal(v.world.id, 'row:146');
  assert.equal(v.world.D, 12);
  assert.deepEqual(consoleErrors, []);
});

test('streamSelftest: flights, the tiny cache and a world switch keep every invariant', { skip, timeout: 600000 }, async t => {
  const r = await browser.session.evaluate('streamSelftest()', { timeout: 600000 });
  for (const p of r.phases) t.diagnostic(`${p.phase}: ${p.frames} frames, converged ${p.converged}, resident ${p.resident}, ` +
                                         `drawn ${p.drawn}, max lods up ${p.maxUp}, lit ${p.lit}`);
  t.diagnostic(`${r.frames} frames, ${r.completed} jobs (${r.mode}), ${r.discarded} discarded, ${r.ms} ms; ` +
               `tiny cache kept ${r.tinyResident} of ${r.tinyProtected} protected`);
  assert.deepEqual(r.violations, []);
  for (const p of r.phases){
    if (!/flight/.test(p.phase)) assert.ok(p.converged, `${p.phase} didn't converge`);
    assert.ok(p.lit > 500, `${p.phase}: the frame drew almost nothing (${p.lit} pixels)`);
  }
  assert.ok(r.tinyResident <= r.tinyProtected, 'the tiny cache kept an unprotected chunk');
  // The scatter world (docs/scatter-plan.md) built in its own workers, and
  // the same world Node builds (scatter-core.test.js): 16 specimens at D = 9.
  t.diagnostic(`scatter: ${JSON.stringify(r.scatter)}`);
  assert.equal(r.scatter.specimens, 16);
  assert.equal(r.scatter.voxels, 55656241, 'not the voxels Node builds (buildScatter, D = 9, seed 1)');
  assert.ok(r.scatter.threads > 0 && !r.scatter.fellBack, `the scatter world was built on the main thread: ${r.scatter.fellBack}`);
  assert.ok(r.phases.some(p => p.phase === 'switch to scatter'), 'no scatter phase');
  // The lattice world (docs/lattice3d-plan.md): a build at R = 64 asked
  // for and superseded before it landed, then R = 11 built in workers and
  // equal to Node's (lattice-core.test.js builds it the same way).
  t.diagnostic(`lattice: ${JSON.stringify(r.lattice)}`);
  assert.equal(r.lattice.firstLanded, false, 'the superseded lattice build installed');
  assert.equal(r.lattice.secondLanded, true);
  assert.equal(r.lattice.param, '11,6,5,4,3,1,random,0');
  assert.equal(r.lattice.voxels, 24412, 'not the voxels Node builds (buildLattice, R = 11, 6×5×4, turned)');
  // Pruned (dag-core's prune): only the nodes the root reaches, which the
  // voxels decide, so it doesn't depend on how the build was split.
  assert.equal(r.lattice.nodes, 3184);
  assert.ok(r.lattice.threads > 0 && !r.lattice.fellBack, `the lattice was built on the main thread: ${r.lattice.fellBack}`);
  assert.ok(r.lattice.toastHidden, 'the build toast stayed up');
  assert.equal(r.mode, 'workers');
  assert.equal(r.glError, 0);
  assert.deepEqual(consoleErrors, []);
});
