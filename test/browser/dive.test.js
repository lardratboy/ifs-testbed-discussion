/* The dive in stream-viewer.html (docs/cyclicworld.md step 4, grammar-log §11).
   grammar-core's own promises (reroot is the oracle's deeper world, the colour
   'fixed' is one field, the decisions) are held in Node (test/grammar-core.test.js);
   this holds the page's wiring to them, with the page's own frame loop driving it:
     - the twisting frame at D = 12, the eye over a solid voxel (Node's airAbove)
       and 8 to 16 voxels clear: the page re-roots by itself, once;
     - the new world is the one Node builds from reroot at diveCorner of that eye:
       its nodes and voxels; the eye is (eye − corner)·4, exactly; the streamer draws
       it; the colour carries the frames; the fog is the top's, 4× in the new voxels;
     - the link names the re-root's corner, and opening it lands in the same world
       with the same eye;
     - out (held still, as ?dive=off holds it) gives back the eye the dive started
       from, exactly, and the top world's nodes and voxels;
     - the octahedron flake says why it doesn't dive.
   Then mutants of the page's wiring (DIVE_MUTANTS), each a copy that must fail the
   run. STREAM_PAGE picks the page. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';
import { createStore, createCounts } from '../../dag-core.js';
import * as G from '../../grammar-core.js';
import { airAbove } from '../../experiments/grammar-dive.mjs';
import { createWorld, clearance } from '../../stream-core.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.STREAM_PAGE || 'stream-viewer.html';
const D = 12, NAME = 'frame10', W = 900, H = 600;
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
  await s.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const sleep = ms => new Promise(r => setTimeout(r, ms));
/* The eye: over a solid voxel, its exact clearance in [8, 16), so the page re-roots
   once: a re-root at least quadruples the clearance (the new world's solid is in the
   old's voxels), so 32 or more after, and short of out's 128. */
const EYE = (() => {
  const V = G.validate(G.grammarByName(NAME)), st = createStore(), root = G.buildGrammar(st, V, D).root;
  for (let i = 1; ; i++){
    const e = airAbove(NAME, D, 10, i), c = clearance(createWorld(st, root, D), e, 1 << 20);
    if (c.exact && c.d >= 8 && c.d < 16) return e;
  }
})();
// Node's worlds: the top, and the one a re-root at diveCorner of the eye makes.
function nodeWorld(start){
  const st = createStore(), V = G.validate(G.grammarByName(NAME)), b = G.buildGrammar(st, V, D, start);
  return { nodes: st.size, voxels: createCounts(st).of(b.root) };
}

async function dive(page){
  const s = browser.session, ev = x => s.evaluate(x), st = async () => JSON.parse(await ev('JSON.stringify(__dive.state())'));
  const eye = EYE, V = G.validate(G.grammarByName(NAME)), corner = G.diveCorner(D, 2, eye);
  const next = G.reroot(V, G.diveTop(V, D), D, corner, 2), want = nodeWorld(next.start), top = nodeWorld();
  const open = q => s.send('Page.navigate', { url: `${server.origin}/${page}?${q}` });

  await open(`world=grammar:${NAME}&depth=${D}&eye=${eye.join(',')}&yaw=0.6&pitch=-1.0`);
  await s.waitFor('window.__dive && __dive.state() && __dive.state().depth >= 1 && __dive.state().last', { timeout: 60000, label: 'the page to re-root by itself' });
  await sleep(1500);
  const a = await st();
  assert.equal(a.depth, 1, `the page re-rooted ${a.depth} times from one place (the clearance it asks must be exact)`);
  assert.deepEqual(a.corners, [corner], 'not the box diveCorner gives for the eye');
  assert.deepEqual([a.nodes, a.voxels], [want.nodes, want.voxels], 'not the world Node builds from reroot');
  assert.deepEqual(a.eye, eye.map((v, i) => (v - corner[i]) * 4), 'the eye isn\'t scaled about the corner by 4, exactly');
  assert.ok(a.streamRoot, 'the streamer draws another root');
  assert.equal(a.fog, 1.5 * 2 ** D * 4, 'the fog isn\'t the top\'s');
  assert.deepEqual([a.colour.kind, a.colour.c, a.colour.frames.length], ['grammar', next.c, next.frames.length], 'the colour doesn\'t carry the frames');
  assert.ok(a.last.buildMs >= 0 && a.last.heldMs > 0, `no hitch measured: ${JSON.stringify(a.last)}`);
  const url = new URLSearchParams(a.url);
  assert.equal(url.get('dive'), corner.join('.'), 'the link doesn\'t name the re-root');

  // The link, opened: the same world, the same eye.
  await open(a.url.slice(1));
  await s.waitFor('window.__dive && __dive.state() && __dive.state().depth === 1', { timeout: 60000, label: 'the link to open dived' });
  { const b = await st();
    assert.deepEqual([b.nodes, b.voxels, b.corners], [want.nodes, want.voxels, [corner]], 'the link opens another world');
    assert.deepEqual(b.eye.map(Math.round), a.eye.map(Math.round), 'the link moved the eye'); }

  // Out, held still: the eye the dive started from, and the top world.
  await ev('__dive.pause(true)');
  await ev(`__dive.move('out')`);
  await s.waitFor('!__dive.held()', { timeout: 60000, label: 'the hold after out' });
  { const c = await st();
    assert.equal(c.depth, 0);
    assert.deepEqual([c.nodes, c.voxels], [top.nodes, top.voxels], 'out isn\'t the top world');
    assert.deepEqual(c.eye.map(Math.round), eye.map(Math.round), 'out doesn\'t give back the eye');
    assert.equal(c.fog, 1.5 * 2 ** D);
    assert.match(c.why, /off/);
    await sleep(300);
    assert.equal(new URLSearchParams(await ev('location.search')).get('dive'), null, 'the link still names a dive'); }

  // The octahedron flake doesn't dive, and says why.
  await open(`world=grammar:flake&depth=10`);
  await s.waitFor('window.__dive && __dive.state() && __dive.state().why', { timeout: 60000, label: 'the flake' });
  assert.match((await st()).why, /octahedra/);
}

test('the dive: the page re-roots once, Node\'s world and eye, the link, out, the flake', { skip, timeout: 300000 }, async () => {
  consoleErrors.length = 0;
  await dive(PAGE);
  assert.deepEqual(consoleErrors, []);
});

const DIVE_MUTANTS = [
  ['the eye left behind', 'cam.eye = eyeMap(cam.eye); lastEye = [NaN, NaN, NaN];', 'lastEye = [NaN, NaN, NaN];'],
  ['the fog per root', '1.5 * W.side * (W?.grammar?.dive ? 2 ** (W.grammar.dive.p * W.grammar.dive.stack.length) : 1)', '1.5 * W.side'],
  ['no link replay', 'if (W.grammar?.dive) diveReplay();', ''],
  ['out to the origin', 'e.map((v, a) => v / k + top.corner[a])', 'e.map(v => v / k)'],
  ['the link forgets', "if (dv?.stack.length) q.set('dive', diveCorners(dv));", 'if (false) q.set(\'dive\', diveCorners(dv));'],
  ['every grammar dives', "if (!Dv.fixed) return 'the octahedra", "if (false) return 'the octahedra"],
];
test('the dive catches every mutant of its wiring', { skip, timeout: 1800000 }, async t => {
  const src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of DIVE_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-dive-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      let caught = null;
      try { await dive(file); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});
