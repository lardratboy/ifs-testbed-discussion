/* Walking in stream-viewer.html, by real input (docs/dungeon-log.md §11): keys,
   mouse and wheel through DevTools on the D = 9 dungeon. walk-core.js's own
   promises are held in Node (test/walk-core.test.js); this holds the page's
   wiring to them:
     - C (a real key) walks, the link says so, and the walker falls from the
       opening view and stands flush (feet at an integer, on the ground), with
       the eye at the walker's (feet + 4 − lift);
     - a held W walks the way the eye faces on the ground; a held space jumps
       and comes back down;
     - shift (a real key, as a modifier) held with W, a run: the walker meets
       a wall and climbs it (walk-core's climbing, more than a voxel up);
       shift let go,
       it comes back down and stands;
     - a left drag looks where you stand, by lookBy written out here (yaw
       − dx · 2.4 / height), and a right drag the same; the wheel doesn't dolly,
       then or once you fly again;
     - a click asks for the pointer's lock (a stand-in counts the asks:
       headless Chrome has no lock to give);
     - an eye moved by something else takes the walker with it;
     - the dungeon's secret doors are holes;
     - C again flies: W then moves the eye along the view, pitch and all, and
       the link forgets;
     - a new world opened walking (the kit, from the menu) lands the walker at
       once, level, exactly where Node lands it on the same kit (2026-12-05: it
       used to fall from the flier's opening view);
     - flying in rock (2026-11-21): the fly speed's scale is how deep the eye is
       (stream-core's solidDepth, worked out here on the same dungeon built in
       Node), not the clearance's 0, which held the keys at their floor of 2
       voxels a second anywhere inside a solid; the HUD says so. And a right drag
       there pans about what the middle of the view shows, past the rock: the
       radius the raster's own distance at the middle pixel and edit-core's pick
       past leaveSolid in Node, the pan camera-core's, not about the half voxel
       the pick from inside the rock gave.
   Then mutants of the page's wiring (WALK_MUTANTS), each a copy that must
   fail the run. STREAM_PAGE picks the page. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';
import { buildDungeon, dungeonDesc } from '../../dungeon-core.js';
import { solidDepth } from '../../stream-core.js';
import { pick, leaveSolid } from '../../edit-core.js';
import * as camera from '../../camera-core.js';
import { buildKit, kitDesc } from '../../kit-core.js';
import { dagWorld } from '../../actor-core.js';
import { openWorld, createWalker, settle, drop, walkerEye, WALK } from '../../walk-core.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.STREAM_PAGE || 'stream-viewer.html';
const QUERY = 'world=dungeon:1&dungeon=9,3&workers=2&ray=off';
const W = 1000, H = 680;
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
async function walkInput(s, { wait = 30000 } = {}){
  const ev = x => s.evaluate(x), st = () => ev('__walk.state()');
  const until = (cond, label) => s.waitFor(cond, { timeout: wait, label });
  const VK = { KeyC: 67, KeyW: 87, Space: 32, ShiftLeft: 16 }, KEY = { KeyC: 'c', KeyW: 'w', Space: ' ', ShiftLeft: 'Shift' };
  const down = (code, modifiers = 0) => s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: KEY[code], windowsVirtualKeyCode: VK[code], modifiers });
  const up = (code, modifiers = 0) => s.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: KEY[code], windowsVirtualKeyCode: VK[code], modifiers });
  const press = async code => { await down(code); await up(code); };
  const mouse = (type, x, y, button = 'none', buttons = 0) => s.send('Input.dispatchMouseEvent', { type, x, y, button, buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
  const still = () => until(`(() => { const w = __walk.state(); return w.ground && !w.lift && Number.isInteger(w.p[1]); })()`, 'the walker to stand');
  // The canvas has the focus, as after a click on it; the lock is a stand-in that counts the asks.
  await ev(`(() => { window.__lockAsks = 0; const c = document.querySelector('canvas'); c.requestPointerLock = () => { window.__lockAsks++; }; c.focus(); return true; })()`);

  await press('KeyC');
  { const w = await st();
    assert.ok(w.on, 'C didn\'t start walking');
    assert.equal(w.url, '1', 'the link doesn\'t say walking'); }
  const top = (await st()).eye[1];
  await still();
  { const w = await st();
    assert.ok(w.eye[1] < top, 'the walker didn\'t fall from the opening view');
    assert.ok(Math.abs(w.eye[1] - (w.p[1] + 4)) < 1e-9 && w.eye[0] === w.p[0] && w.eye[2] === w.p[2], `the eye ${w.eye} isn't the walker's at ${w.p}`);
    assert.ok(w.holes > 0, 'the secret doors aren\'t holes'); }

  // A left drag of 100 px right and 40 up: the look, by lookBy written out here.
  { const a = await st(), k = 2.4 / a.height;
    await mouse('mouseMoved', 500, 340);
    await mouse('mousePressed', 500, 340, 'left', 1);
    for (let i = 1; i <= 10; i++) await mouse('mouseMoved', 500 + 10 * i, 340 - 4 * i, 'left', 1);
    await mouse('mouseReleased', 600, 300, 'left', 0);
    const b = await st();
    assert.ok(Math.abs(b.yaw - (a.yaw - 100 * k)) < 1e-9 && Math.abs(b.pitch - Math.max(-1.55, Math.min(1.55, a.pitch + 40 * k))) < 1e-9,
      `a left drag turned yaw ${a.yaw} → ${b.yaw} and pitch ${a.pitch} → ${b.pitch}`);
    assert.ok(b.p.every((v, i) => v === a.p[i]), 'a drag moved the walker');
    assert.ok(await ev('__lockAsks') >= 1, 'a click while walking didn\'t ask for the pointer\'s lock'); }
  // A right drag looks too.
  { const a = await st(), k = 2.4 / a.height;
    await mouse('mousePressed', 600, 300, 'right', 2);
    for (let i = 1; i <= 5; i++) await mouse('mouseMoved', 600 - 10 * i, 300, 'right', 2);
    await mouse('mouseReleased', 550, 300, 'right', 0);
    const b = await st();
    assert.ok(Math.abs(b.yaw - (a.yaw + 50 * k)) < 1e-9, `a right drag turned yaw ${a.yaw} → ${b.yaw}`); }
  // The wheel doesn't dolly.
  { const a = await st();
    await s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 500, y: 340, deltaX: 0, deltaY: -400 });
    await sleep(400);
    const b = await st();
    assert.deepEqual(b.eye, a.eye, 'the wheel moved the eye while walking');
    // Nor is a dolly left waiting for when you fly: standing still, C, and the eye stays.
    await press('KeyC'); await sleep(400);
    assert.deepEqual((await st()).eye, a.eye, 'a wheel turned while walking dollied once flying');
    await press('KeyC'); await still(); }

  // W, held: on the ground, the way the eye faces.
  { const a = await st(), f = [Math.sin(a.yaw), Math.cos(a.yaw)];
    await down('KeyW'); await sleep(500); await up('KeyW');
    await still();
    const b = await st(), went = (b.p[0] - a.p[0]) * f[0] + (b.p[2] - a.p[2]) * f[1];
    assert.ok(went > 2, `a held W went ${went} the way the eye faces`); }
  // Space, held a moment: up, and down again to stand.
  { const a = await st();
    await down('Space');
    await until(`__walk.state().p[1] > ${a.p[1] + 1}`, 'space to jump');
    await up('Space');
    await still();
    const b = await st();
    assert.ok(Math.abs(b.p[1] - a.p[1]) <= 1, `a jump came down at ${b.p[1]}, from ${a.p[1]}`); }
  // Shift held (as a modifier: W pressed under it), W held, a run: on to a wall, and up
  // it. A diagonal push climbs too, so any wall W meets will do. Shift let go: down to stand.
  { const a = await st();
    await down('ShiftLeft', 8); await down('KeyW', 8);
    try {
      await until(`(() => { const w = __walk.state(); return w.climbing && w.p[1] > ${a.p[1] + 1}; })()`, 'a run (shift and W) to climb a wall');
    } finally { await up('ShiftLeft'); }
    await sleep(300); await up('KeyW');
    await still();
    const b = await st();
    assert.ok(!b.climbing, 'still climbing with shift let go'); }
  // An eye moved by something else: the walker goes there.
  { const a = await st(), to = [a.eye[0] + 2, a.eye[1] + 12, a.eye[2]];
    await ev(`__walk.eyeTo(${JSON.stringify(to)})`);
    await until(`__walk.state().p[0] === ${to[0]}`, 'the walker to follow the eye');
    await still(); }

  // C again: flying. W moves the eye along the view, pitch and all; the link forgets.
  await press('KeyC');
  { const a = await st();
    assert.ok(!a.on && a.url === null, 'C didn\'t go back to flying, or the link still says walking');
    await down('KeyW'); await sleep(300); await up('KeyW');
    const b = await st(), d = b.eye.map((v, i) => v - a.eye[i]), f = [Math.cos(a.pitch) * Math.sin(a.yaw), Math.sin(a.pitch), Math.cos(a.pitch) * Math.cos(a.yaw)];
    const l = Math.hypot(...d), along = (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]) / (l || 1);
    assert.ok(l > 0 && along > 0.999, `flying, W moved the eye by ${d} (${along} along the view)`); }
  // Flying in rock: the eye put at the deepest of a grid of points in the dungeon's rock,
  // the speed min(side / 3, max(2, depth)) times alt-wheel's (1 here).
  { const deep = deepRock();
    await ev(`__walk.eyeTo(${JSON.stringify(deep.eye)})`);
    await until(`(() => { const c = __camera.state(); return c.eye[0] === ${deep.eye[0]} && c.clear === 0 && c.depth > 0; })()`, 'the eye in rock');
    const c = await ev('__camera.state()'), want = Math.min(512 / 3, Math.max(2, deep.d)) * c.speed;
    assert.ok(Math.abs(c.depth - deep.d) < 1e-9, `in rock at ${deep.eye}: the page's depth ${c.depth}, Node's ${deep.d}`);
    assert.ok(Math.abs(c.fly - want) < 1e-9 && c.fly > 2 * c.speed, `in rock ${deep.d} deep, the fly speed ${c.fly}, want ${want}`);
    await until(`/in rock, [0-9.]+ deep/.test(document.getElementById('hud').textContent)`, 'the HUD to say the eye is in rock');
    // A right drag in rock: looking where Node says a wall lies past the rock.
    await ev(`(() => { __edit.look(${JSON.stringify(deep.eye)}, ${deep.yaw}, ${deep.pitch}); return true; })()`);
    await until(`window.__stream.cut && window.__stream.missing === 0 && window.__stream.pending === 0 && window.__stream.holes === 0`, 'the view in rock to settle');
    const centre = await ev('__camera.centre()'), a = await ev('__camera.state()');
    await mouse('mouseMoved', 500, 340);
    await mouse('mousePressed', 500, 340, 'right', 2);
    for (let i = 1; i <= 4; i++) await mouse('mouseMoved', 500 - 10 * i, 340 + 8 * i, 'right', 2);
    await mouse('mouseReleased', 460, 372, 'right', 0);
    const b = await ev('__camera.state()'), panned = camera.pan(a, b.radius, -40, 32, a.height);
    assert.ok(Math.abs(b.radius - deep.past) < 1e-9, `in rock, the pan's radius ${b.radius}, Node's pick past the rock ${deep.past}`);
    assert.ok(Math.abs(b.radius - centre) <= 0.75, `in rock, the pan's radius ${b.radius}, the raster's distance at the middle pixel ${centre}`);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(b.eye[k] - panned.eye[k]) < 1e-9 * Math.max(1, Math.hypot(...panned.eye)), `in rock, a right drag took the eye to ${b.eye}, camera-core's pan ${panned.eye}`); }

  // A new world opened walking (2026-12-05): the kit from the menu, walking. The walker
  // stands at once where Node lands it on the same kit, not falling from the flier's view.
  await press('KeyC');
  { assert.ok((await st()).on, 'C didn\'t walk again');
    await ev(`(() => { const sel = document.getElementById('world'); sel.value = [...sel.options].find(o => o.value.startsWith('kit:')).value; sel.dispatchEvent(new Event('change')); return true; })()`);
    await s.waitFor(`window.__stream?.world?.id === 'kit:1'`, { timeout: 120000, label: 'the kit to open' });
    await until(`__walk.state().landed?.of === 'kit:1'`, 'the walker to land in the kit');
    const w = await st(), want = kitLanding();
    assert.ok(w.on && w.ground && w.pitch === 0, `in the kit: walking ${w.on}, on the ground ${w.ground}, pitch ${w.pitch}`);
    assert.deepEqual(w.p, want.p, `the walker landed in the kit at ${w.p}, Node's ${want.p}`);
    assert.ok(w.eye.every((v, a) => v === want.eye[a]), `the eye ${w.eye} isn't the landed walker's ${want.eye}`); }
}
// Where the page lands a walker opening the kit (kit:1 at D = 8, the menu's): the
// kit's opening view (defaultView's, written out), the middle of the view's first
// voxel by edit-core's pick, LAND_BACK (8) back toward the eye, into the footprint,
// settled, and dropped, all on the kit built here.
function kitLanding(){
  const k = buildKit(kitDesc({ seed: 1, D: 8, colourLevel: 1 })), s = 256, world = openWorld(dagWorld(k.store, k.root, 8).solid, s);
  const eye0 = [-0.35 * s, 0.9 * s, -0.45 * s], yaw = 0.68, pitch = -0.5;
  const d = [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)], hit = pick(k.store, k.root, 8, eye0, d);
  assert.ok(hit && hit.t > 8, 'the kit\'s opening view sees nothing');
  const eye = eye0.map((v, a) => v + (hit.t - 8) * d[a]);
  for (const a of [0, 2]) eye[a] = Math.min(Math.max(eye[a], WALK.half), s - WALK.half);
  const w = createWalker(eye);
  if (!settle(w, world)) w.p[1] = Math.max(w.p[1], s);
  assert.ok(drop(w, world) && w.p[1] + WALK.eye < eye0[1] && w.p[1] > 0, `Node's landing in the kit is at ${w.p}`);
  return { p: w.p, eye: walkerEye(w) };
}
// The page's world (dungeon:1 at D = 9, 3 floors), built here, and its deepest rock on a grid.
let deepMemo = null;
function deepRock(){
  if (deepMemo) return deepMemo;
  const b = buildDungeon(dungeonDesc({ D: 9, seed: 1, floors: 3 })), world = { store: b.store, root: b.root, D: 9 };
  let best = { d: 0, eye: null };
  for (let x = 8; x < 512; x += 16) for (let y = 2; y < 48; y += 4) for (let z = 8; z < 512; z += 16){
    const eye = [x + 0.5, y + 0.5, z + 0.5], { d, exact } = solidDepth(world, eye, 1e7);
    if (exact && d > best.d) best = { d, eye };
  }
  assert.ok(best.d >= 4, `the dungeon's deepest rock on the grid is ${best.d} deep`);
  // A heading from there whose view meets a wall past the rock, 8 to 200 away, by edit-core.
  const f = (yaw, pitch) => [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)];
  for (let i = 0; i < 64 && best.past === undefined; i++){
    const yaw = i * Math.PI / 8 + 0.1, pitch = -0.15 * (i >> 4), d = f(yaw, pitch);
    const out = leaveSolid(b.store, b.root, 9, best.eye, d), hit = pick(b.store, b.root, 9, best.eye, d, { tMin: out });
    if (hit && hit.t > 8 && hit.t < 200 && hit.t - out > 4) Object.assign(best, { yaw, pitch, past: hit.t });
  }
  assert.ok(best.past !== undefined, 'no heading from the deep rock sees a wall past it');
  return deepMemo = best;
}

test('walking: C, the fall, W, space, the look, no dolly, the lock, following the eye, and back to flying', { skip, timeout: 300000 }, async () => {
  consoleErrors.length = 0;
  const s = browser.session;
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?${QUERY}` });
  await s.waitFor(`!!window.__walk && window.__stream?.world?.id === 'dungeon:1'`, { timeout: 120000, label: 'the viewer to boot' });
  await walkInput(s);
  assert.deepEqual(consoleErrors, []);
});

/* Each mutant is one string of the page replaced (its text must occur exactly once),
   written beside it as mutant-walk-<k>.html (gitignored) and removed after. */
const WALK_MUTANTS = [
  ['C does nothing', "if (e.code === 'KeyC' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat) setWalk(!walk.on);", ''],
  ['the link forgets', "  linkFlag('walk', on);\n", '\n'],
  ['a drag orbits', "if (walk.on){ if (mode !== 'dolly') lookTo(dx, dy); return; }", ''],
  ['the wheel dollies', 'const dollyBy = s => { if (walk.on) return; orbitRadius();', 'const dollyBy = s => { orbitRadius();'],
  ['no jump', "const jump = keys.has('Space') ||", "const jump = keys.has('KeyJ') ||"],
  ['the eye not followed', 'if (!walk.w || !walk.eye || walk.eye.some((v, a) => v !== e[a])){', 'if (!walk.w){'],
  ['no secret doors', 'const holes = doorsOf(W.colour) ?? [];', 'const holes = [];'],
  ['a run doesn\'t climb', '{ move: wishOf(cam.yaw, fw, st), sprint, jump, climb: sprint }', '{ move: wishOf(cam.yaw, fw, st), sprint, jump }'],
  ['no lock', "&& document.pointerLockElement !== canvas) canvas.requestPointerLock?.();", '&& false) canvas.requestPointerLock?.();'],
  ['rock flies at the floor', 'const flyScale = () => view.clear > 0 ? view.clear : depthHere();', 'const flyScale = () => view.clear;'],
  ['no depth in rock', 'view.depth = view.clear > 0 ? 0 : depthHere();', 'view.depth = 0;'],
  ['a new world falls from the flier\'s view', '        if (walk.on) landWalker();\n', '\n'],
  ['a new world lands where the eye is', 'hit = centreHit(), back = hit ? Math.max(0, hit.t - LAND_BACK) : 0;', 'hit = null, back = 0;'],
  ['a pan in rock about the rock', 'return pick(W.store, root, W.D, o, d, { tMin: leaveSolid(W.store, root, W.D, o, d) ?? 0 });', 'return hit;'],
];
test('the walk test catches every mutant of the page', { skip, timeout: 900000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of WALK_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-walk-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      await s.send('Page.navigate', { url: `${server.origin}/${file}?${QUERY}` });
      await s.waitFor(`!!window.__walk && window.__stream?.world?.id === 'dungeon:1'`, { timeout: 120000, label: `mutant ${name} to boot` });
      let caught = null;
      try { await walkInput(s, { wait: 8000 }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});
