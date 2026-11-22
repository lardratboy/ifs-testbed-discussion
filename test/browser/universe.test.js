/* A universe drawn by stream-viewer.html (docs/universe-plan.md step 3,
   docs/universe-log.md): universeSelftest() on the page, raster only, real workers,
   every frame held to the page's invariants() per instance:
     - one world as one identity instance is the plain world's frame, byte for byte,
       in five colour modes (the turned shader against the plain one);
     - instances against the same placements baked into one DAG, at lod 0: turned,
       mirrored and off the chunk grid, the words and the shading byte for byte and the
       distances within a hair; at ×2, the words differing only on edges;
     - the clearance, the depth in rock (the fly speed's, 2026-11-21), the pick past it (the orbit camera's) and the picks against the bake's, the HUD's "you are in", copies
       sharing chunks, occlusion changing nothing at rest, the wireframe turned;
     - the demo, universe:1, through the menu's road: 21 instances of 7 worlds, every
       ground at the plane's height, converged, all in view, the tint, what it refuses;
       a shelf world put in it;
     - walking across (step 4): the walker taking the bake's steps on the instances,
       frame for frame; in the demo, flat ground onto a city's road and back, standing
       at the plane's height; a dungeon off the shelf with its secret doors as holes.
   Then mutants of the page's wiring (UNIVERSE_MUTANTS), each a copy that must fail
   the selftest. And the endless lattice (step 5), endlessSelftest(): its opening window
   built in the world workers (three worlds against buildTile's bytes), a flight and a
   walk across re-centres with the eye exactly where its steps put it and nothing
   flushed, a frame unchanged by the origin, the link, a new seed, the budget; then its
   own mutants (ENDLESS_MUTANTS). STREAM_PAGE picks the page. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.STREAM_PAGE || 'stream-viewer.html';
const QUERY = 'world=kit:1&workers=2&ray=off';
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
  await s.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 680, deviceScaleFactor: 1, mobile: false });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function run(file){
  const s = browser.session;
  await s.send('Page.navigate', { url: `${server.origin}/${file}?${QUERY}` });
  await s.waitFor(`typeof universeSelftest === 'function' && window.__stream?.world?.id === 'kit:1'`, { timeout: 120000, label: `${file} to boot` });
  return s.evaluate('universeSelftest()');
}

test('the page draws a universe: instances as their bake, one as the plain world, the demo', { skip, timeout: 600000 }, async t => {
  consoleErrors = [];
  const r = await run(PAGE);
  t.diagnostic(`identity: ${JSON.stringify(r.identity)} (${r.identityLit} lit)`);
  for (const k of ['bake', 'scaled']) t.diagnostic(`${k}: ${JSON.stringify(r[k]?.eyes?.map(e => ({ words: e.words.n, shade: e.shade.n, dist: e.dist.max, lit: e.lit })))} picks ${JSON.stringify(r[k]?.picks)}`);
  t.diagnostic(`copies ${JSON.stringify(r.copies)}, occlusion ${JSON.stringify(r.occlusion)}, wire ${JSON.stringify(r.wire)}`);
  t.diagnostic(`walk ${JSON.stringify(r.walk)}`);
  t.diagnostic(`demo ${JSON.stringify(r.demo)}, ${r.frames} frames, ${r.ms} ms`);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.violations, []);
  assert.ok(r.ok);
  assert.deepEqual(consoleErrors, []);
});

/* Each must fail the selftest, and its text must occur exactly once in the page. */
const UNIVERSE_MUTANTS = [
  ['the centre in rock about the rock', 'return pickUniverse(o, d, { tMin: out });', 'return hit;'],
  ['the depth in rock unturned', 'solidDepth(W.worlds.get(inst.world), toLocal(inst.frame, cam.eye), 2048)', 'solidDepth(W.worlds.get(inst.world), cam.eye, 2048)'],
  ['no turn', "vec3 q = ${turned ? 'uTurn * p' : 'p'};", "vec3 q = ${turned ? 'p' : 'p'};"],
  ['the normal not turned', "vNormal = ${turned ? 'uTurn * NORMAL[face] / uScale' : 'NORMAL[face]'};", "vNormal = ${turned ? 'NORMAL[face]' : 'NORMAL[face]'};"],
  ['a mirror\'s winding kept', 'gl.frontFace(P.mirrored ? gl.CW : gl.CCW);', 'gl.frontFace(gl.CCW);'],
  ['mirrors the wrong way round', 'mirrored: det < 0,', 'mirrored: det > 0,'],
  ['the turn transposed', 'gl.uniformMatrix3fv(U.uTurn, false, P.M);', 'gl.uniformMatrix3fv(U.uTurn, true, P.M);'],
  ['the origin in the universe', 'gl.uniform3f(U.uOrigin, origin[0], origin[1], origin[2]);', 'gl.uniform3f(U.uOrigin, rel[0], rel[1], rel[2]);'],
  ['clearance in the universe\'s frame', 'clearanceOf(W.worlds.get(inst.world), toLocal(inst.frame, eye), 2048).d * inst.frame.k', 'clearanceOf(W.worlds.get(inst.world), eye, 2048).d * inst.frame.k'],
  ['clearance unscaled', 'toLocal(inst.frame, eye), 2048).d * inst.frame.k);', 'toLocal(inst.frame, eye), 2048).d);'],
  ['a pick\'s direction unturned', 'toLocal(inst.frame, o), dirToLocal(inst.frame, d), { tMin });', 'toLocal(inst.frame, o), d, { tMin });'],
  ['copies counted from 0', 'copy: copies.indexOf(u.instances[i]) + 1,', 'copy: copies.indexOf(u.instances[i]),'],
  ['no colour to the workers', 'worldSnapshot(w.store, w.root, w.D, { counts, colour: w.colour ?? null })', 'worldSnapshot(w.store, w.root, w.D, { counts, colour: null })'],
  ['the scatter groundless', "ground: scatterGround(desc), colour: { kind: 'scatter'", "ground: null, colour: { kind: 'scatter'"],
  ['no tint', 'const a = state.tint ? tintAt(lod) : 0;', 'const a = 0;'],
  ['no instance in view', '    view.inView.add(P.index);\n', '\n'],
  ['walking refused in a universe', 'else if (on && W?.universe){ try { walkWorld(); }', 'else if (on && W?.universe){ on = false; try { walkWorld(); }'],
  ['the walker\'s world the plain one', '  if (W.universe){\n    // By the universe, not W', '  if (false){\n    // By the universe, not W'],
  ['the universe walked unturned', 'walk.world = openWorld(withHoles(universeWorld(W.universe, W.side).solid, holes), W.side);', 'walk.world = openWorld(withHoles(universeWorld({ ...W.universe, instances: W.universe.instances.map(x => ({ ...x, turn: 0 })) }, W.side).solid, holes), W.side);'],
  ['no doors in a universe', 'universeHoles(W.universe, (key, w) => doorsOf(w.colour))', '[]'],
  ['walking stopped by a universe', '  if (walk.on){ try { walkWorld(); } catch { setWalk(true); } }\n', '  if (walk.on) setWalk(false);\n'],
  // Actors across worlds (actors-log step 4).
  ['actors: the universe as a plain world', '  if (W.universe){\n    if (actors.worldOf !== W.universe){', '  if (false){\n    if (actors.worldOf !== W.universe){'],
  ['actors: no crossings counted', '    if (W.universe) whereActors();\n', '\n'],
  ['actors: the twin of fliers', 'for (let i = 0; i < n; i++){ A.kind[i] = kindOfSlot(i); spawnSlot(world, A, i, at); }', 'for (let i = 0; i < n; i++){ A.kind[i] = 0; spawnSlot(world, A, i, at); }'],
  ['the shelf world left out', '  if (!state.uniFiles.includes(W.id)) state.uniFiles.push(W.id);\n', '\n'],
];
test('the universe test catches every mutant of the page', { skip, timeout: 1800000 }, async t => {
  const src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of UNIVERSE_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-universe-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      let r = null, thrown = null;
      try { r = await run(file); } catch (e){ thrown = e; }
      const caught = thrown ? thrown.message : r.ok ? null : (r.errors[0] ?? r.violations[0]);
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${String(caught).split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});

/* ---- the endless lattice (step 5): endlessSelftest(), then its mutants ---------------- */
async function runEndless(file, opts = {}){
  const s = browser.session;
  await s.send('Page.navigate', { url: `${server.origin}/${file}?${QUERY}` });
  await s.waitFor(`typeof endlessSelftest === 'function' && window.__stream?.world?.id === 'kit:1'`, { timeout: 120000, label: `${file} to boot` });
  return s.evaluate(`endlessSelftest(${JSON.stringify(opts)})`);
}
test('the endless lattice: worlds built in workers, the origin rolling under a flight and a walk, no flush, the link, a seed, the budget', { skip, timeout: 600000 }, async t => {
  consoleErrors = [];
  const r = await runEndless(PAGE);
  for (const k of ['opening', 'flight', 'actors', 'origin', 'link', 'seed', 'walk', 'walk_probe', 'budget']) t.diagnostic(`${k}: ${JSON.stringify(r[k])}`);
  t.diagnostic(`${r.frames} frames, ${r.ms} ms`);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.violations, []);
  assert.ok(r.ok);
  assert.deepEqual(consoleErrors, []);
});
const ENDLESS_MUTANTS = [
  ['the walker not shifted', '    if (walk.w) walk.w.p[a] += d[a];\n', '\n'],
  ['the actors not shifted', '  if (actors.A && actors.of === W) shiftActors(actors.A, d);\n', '\n'],
  ['the origin shifted the wrong way', 'shiftOrigin(E.win.offset.map((v, a) => v - win.offset[a]))', 'shiftOrigin(E.win.offset.map((v, a) => win.offset[a] - v))'],
  ['the link in the window\'s coordinates', "q.set('eye', absoluteEye().map(", "q.set('eye', cam.eye.map("],
  ['a new seed reads the eye as absolute', '  const abs = absoluteEye();\n', '  const abs = cam.eye.slice();\n'],
  ['a flush every window', '    streamer.setUniverse(u, { keep: true });', '    streamer.setUniverse(u);'],
  ['the pool told nothing', '    pool.updateUniverse(snaps);', '    ;'],
  ['a world landing never drawn', 'if (E.win.want.some(t => t.world === tile.world)) E.landed = true;', ';'],
  ['a new seed forgets its worlds', 'held: old ? old.held : new Map()', 'held: new Map()'],
  ['the budget lets wanted worlds go', 'worldsToDrop([...E.held.values()].filter(h => !h.pinned), want, E.budget)', 'worldsToDrop([...E.held.values()].filter(h => !h.pinned), new Set(), E.budget)'],
  ['the walker\'s world made once', '    if (walk.of !== W.universe){', '    if (!walk.of?.universe){'],
];
test('the endless test catches every mutant of the page', { skip, timeout: 1800000 }, async t => {
  const src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of ENDLESS_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-endless-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      let r = null, thrown = null;
      // Stopping at the first error: a mutant that never lands a world waits out every settle otherwise.
      try { r = await runEndless(file, { bail: true }); } catch (e){ thrown = e; }
      const caught = thrown ? thrown.message : r.ok ? null : (r.errors[0] ?? r.violations[0]);
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${String(caught).split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});
