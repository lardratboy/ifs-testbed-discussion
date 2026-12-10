/* The near plane against a reference depth (docs/depth-precision.md).

   The raster's depth is 24 bits, and its precision is set by the near plane.
   Capped at 64 voxels, it held to about 2.7 million voxels from the eye, and
   from the deep grammar worlds' opening views far faces won the depth test:
   21% of the pixels at D = 26, 60% at D = 38 (the z-fighting you saw). The
   page's nearOf takes the cap off and keeps a true bound on everything drawn.
   depthSelftest() draws each view three ways: the page's frame, a log-depth
   reference with the page's near plane, and the reference with the near plane
   at 0.05. `precision` counts the wrong faces, `clipped` what the near plane
   cut. Three views:

     - frame10 at D = 26 from its opening view, then the eye jumped deep inside
       with view.clear left from the opening (a push-through, camTo): the cap;
       the eye's move taken off the clearance;
     - frame10 at D = 38 from its opening view: the deepest the menu goes;
     - the sphere at D = 12 under the locked lod 6, 38 voxels off its surface:
       a 64-voxel cell holding the nearest voxel stands nearer the eye than half
       the clearance, so the bound has to take the cell off. The cap of 64 cut
       this view whole before (near 20, the cell's face 14 off). Then the
       swap: the clearance measured at the same eye in the sphere at D = 13,
       where it's many times as far, and this world loaded back under it, as
       raySelftest's cases follow one another. The near plane must measure
       again, not carry another world's clearance.

   Every view runs twice (step 2, §7 of the doc): under reversed Z, where
   the browser has EXT_clip_control (headless Chrome does), and under the
   old 24-bit mapping (?reversez=0), which is what a browser without it
   draws. Reversed Z must also hold the views from inside, the jumps, to the
   reference, where the old mapping still fights (179 pixels at D = 26);
   and frustumPlanes must cut at the mapping's own near and far planes.

   Then DEPTH_MUTANTS, copies of the page (mutant-depth-<k>.html, gitignored,
   removed after), each of which must fail, each in the mode it is about:
   step 1's under the old mapping (reversed Z hides a near plane at 64),
   step 2's under reversed Z. STREAM_PAGE picks the page. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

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
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const VIEWS = {
  deep26: { q: 'world=grammar:frame10&depth=26', jump: true },
  deep38: { q: 'world=grammar:frame10&depth=38', jump: true },
  locked: { q: 'world=shape:sphere&depth=12&rule=locked&lock=6&eye=372,2048.3,2048.7&yaw=1.5708&pitch=0', jump: false,
            swap: { world: 'shape:sphere', depth: 13 } },
};
const MODES = { reversed: '', old: '&reversez=0' };
async function run(page, name, mode = 'reversed'){
  const s = browser.session, { q, jump, swap = null } = VIEWS[name];
  await s.send('Page.navigate', { url: `${server.origin}/${page}?${q}&workers=2${MODES[mode]}` });
  await s.waitFor('!!window.__stream?.world && !!window.depthSelftest', { timeout: 120000, label: `${page}: ${name}` });
  return s.evaluate(`depthSelftest({ jump: ${jump}, swap: ${JSON.stringify(swap)} })`, { awaitPromise: true });
}
const holds = (name, r, mode = 'reversed') => {
  assert.equal(r.depthMode, mode === 'reversed' ? 'reversed Z, float32' : '24-bit', `${name}: drawn in the wrong mode`);
  assert.ok(r.converged, `${name}: didn't converge`);
  // Only reversed Z's: today's z row, (f + n)/(n − f), is −1 − 2n/f, and viewProj's float32
  // matrix keeps 2n/f to a digit or two (the locked view's far plane cuts a few percent
  // out) or, past f/n ~ 10^7 (D = 26 from outside), rounds it to 0 and never cuts.
  // Harmless (the GPU clips there), and as old as the viewer.
  if (mode === 'reversed') assert.equal(r.planes, 0, `${name}: frustumPlanes cut ${r.planes} of 4 points on the view axis wrongly`);
  assert.ok(r.covered > 1000, `${name}: drew almost nothing (${r.covered} pixels)`);
  assert.equal(r.precision, 0, `${name}: ${r.precision} of ${r.covered} pixels show the wrong face (near ${r.near})`);
  assert.equal(r.clipped, 0, `${name}: the near plane (${r.near}) cut ${r.clipped} pixels`);
  if (r.jump){
    assert.ok(r.jump.moved > r.clear / 2, `${name}: the jump moved only ${r.jump.moved}`);
    assert.ok(r.jump.covered > 1000, `${name}: drew almost nothing after the jump`);
    // From inside, under the old mapping far walls through the holes still fight: only reversed Z holds it.
    if (mode === 'reversed') assert.equal(r.jump.precision, 0, `${name}: after the jump ${r.jump.precision} of ${r.jump.covered} pixels show the wrong face`);
    assert.equal(r.jump.clipped, 0, `${name}: after the jump the near plane (${r.jump.near}) cut ${r.jump.clipped} pixels`);
  }
  if (r.swap){
    assert.ok(r.swap.other > 4 * r.swap.here, `${name}: the other world's clearance (${r.swap.other}) isn't far beyond this one's (${r.swap.here})`);
    assert.ok(r.swap.covered > 1000, `${name}: drew almost nothing after the swap`);
    assert.equal(r.swap.clipped, 0, `${name}: under ${r.swap.world}'s clearance the near plane (${r.swap.near}) cut ${r.swap.clipped} pixels`);
  }
};

test('the depth: no wrong faces, from outside in both mappings and from inside under reversed Z, nothing cut', { skip, timeout: 900000 }, async t => {
  consoleErrors.length = 0;
  for (const mode of Object.keys(MODES)) for (const name of Object.keys(VIEWS)){
    const r = await run(PAGE, name, mode);
    t.diagnostic(JSON.stringify({ name, mode: r.depthMode, planes: r.planes, near: r.near, clear: r.clear, covered: r.covered, precision: r.precision, clipped: r.clipped, jump: r.jump && { moved: r.jump.moved, near: r.jump.near, precision: r.jump.precision, clipped: r.jump.clipped },
      swap: r.swap && { other: r.swap.other, here: r.swap.here, near: r.swap.near, clipped: r.swap.clipped } }));
    holds(name, r, mode);
  }
  assert.deepEqual(consoleErrors, []);
});

const DEPTH_MUTANTS = [
  ['the cap of 64', 'const near = 0.5 * Math.min(best, actorClear);', 'const near = Math.min(64, 0.5 * Math.min(best, actorClear));', 'deep26', 'old'],
  ['the locked cell not taken off', 'best = Math.min(best, Math.max(box, clear - Math.sqrt(3) * (cell - voxel)));', 'best = Math.min(best, Math.max(box, clear));', 'locked', 'old'],
  ['the eye\'s move not taken off', 'const clear = c0 ? c0 - Math.hypot(', 'const clear = c0 ? c0 - 0 * Math.hypot(', 'deep26', 'old'],
  ['another world\'s clearance carried', 'cw && cw[0] === W && cw[1] === streamer.S.world && cw[2] === W.universe ? view.clear : 0', 'view.clear', 'locked', 'old'],
  ['the matrix reversed, clip space not', 'if (ext) ext.clipControlEXT(ext.LOWER_LEFT_EXT, ext.ZERO_TO_ONE_EXT);', ';', 'deep26', 'reversed'],
  // (Not "reversed Z in 24 bits": Metal backs DEPTH_COMPONENT24 with float32, so on the
  // Apple GPU that mutant is the page itself.)
  ['today\'s far plane under reversed Z', 'out.push(DEPTH.reversed ? r2.slice() : r3.map((v, i) => v + r2[i]),', 'out.push(r3.map((v, i) => v + r2[i]),', 'locked', 'reversed'],
];
test('the depth test catches every mutant of the page', { skip, timeout: 900000 }, async t => {
  const src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to, view, mode]] of DEPTH_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-depth-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      let caught = null;
      try { holds(view, await run(file, view, mode), mode); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});
