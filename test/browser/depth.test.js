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

   Then DEPTH_MUTANTS, copies of the page (mutant-depth-<k>.html, gitignored,
   removed after), each of which must fail. STREAM_PAGE picks the page. */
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
  deep38: { q: 'world=grammar:frame10&depth=38', jump: false },
  locked: { q: 'world=shape:sphere&depth=12&rule=locked&lock=6&eye=372,2048.3,2048.7&yaw=1.5708&pitch=0', jump: false,
            swap: { world: 'shape:sphere', depth: 13 } },
};
async function run(page, name){
  const s = browser.session, { q, jump, swap = null } = VIEWS[name];
  await s.send('Page.navigate', { url: `${server.origin}/${page}?${q}&workers=2` });
  await s.waitFor('!!window.__stream?.world && !!window.depthSelftest', { timeout: 120000, label: `${page}: ${name}` });
  return s.evaluate(`depthSelftest({ jump: ${jump}, swap: ${JSON.stringify(swap)} })`, { awaitPromise: true });
}
const holds = (name, r) => {
  assert.ok(r.converged, `${name}: didn't converge`);
  assert.ok(r.covered > 1000, `${name}: drew almost nothing (${r.covered} pixels)`);
  assert.equal(r.precision, 0, `${name}: ${r.precision} of ${r.covered} pixels show the wrong face (near ${r.near})`);
  assert.equal(r.clipped, 0, `${name}: the near plane (${r.near}) cut ${r.clipped} pixels`);
  if (r.jump){
    assert.ok(r.jump.moved > r.clear / 2, `${name}: the jump moved only ${r.jump.moved}`);
    assert.ok(r.jump.covered > 1000, `${name}: drew almost nothing after the jump`);
    // Not its precision: from inside, far walls through the holes still fight (step 2).
    assert.equal(r.jump.clipped, 0, `${name}: after the jump the near plane (${r.jump.near}) cut ${r.jump.clipped} pixels`);
  }
  if (r.swap){
    assert.ok(r.swap.other > 4 * r.swap.here, `${name}: the other world's clearance (${r.swap.other}) isn't far beyond this one's (${r.swap.here})`);
    assert.ok(r.swap.covered > 1000, `${name}: drew almost nothing after the swap`);
    assert.equal(r.swap.clipped, 0, `${name}: under ${r.swap.world}'s clearance the near plane (${r.swap.near}) cut ${r.swap.clipped} pixels`);
  }
};

test('the near plane: no wrong faces from the deep worlds\' opening views, nothing cut', { skip, timeout: 600000 }, async t => {
  consoleErrors.length = 0;
  for (const name of Object.keys(VIEWS)){
    const r = await run(PAGE, name);
    t.diagnostic(JSON.stringify({ name, near: r.near, clear: r.clear, covered: r.covered, precision: r.precision, clipped: r.clipped, jump: r.jump && { moved: r.jump.moved, near: r.jump.near, precision: r.jump.precision, clipped: r.jump.clipped },
      swap: r.swap && { other: r.swap.other, here: r.swap.here, near: r.swap.near, clipped: r.swap.clipped } }));
    holds(name, r);
  }
  assert.deepEqual(consoleErrors, []);
});

const DEPTH_MUTANTS = [
  ['the cap of 64', 'const near = 0.5 * Math.min(best, actorClear);', 'const near = Math.min(64, 0.5 * Math.min(best, actorClear));', 'deep26'],
  ['the locked cell not taken off', 'best = Math.min(best, Math.max(box, clear - Math.sqrt(3) * (cell - voxel)));', 'best = Math.min(best, Math.max(box, clear));', 'locked'],
  ['the eye\'s move not taken off', 'const clear = c0 ? c0 - Math.hypot(', 'const clear = c0 ? c0 - 0 * Math.hypot(', 'deep26'],
  ['another world\'s clearance carried', 'cw && cw[0] === W && cw[1] === streamer.S.world && cw[2] === W.universe ? view.clear : 0', 'view.clear', 'locked'],
];
test('the depth test catches every mutant of the page', { skip, timeout: 900000 }, async t => {
  const src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to, view]] of DEPTH_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-depth-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      let caught = null;
      try { holds(view, await run(file, view)); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});
