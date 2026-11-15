/* Walking in stream-viewer.html, by real input (docs/dungeon-log.md §11): keys,
   mouse and wheel through DevTools on the D = 9 dungeon. walk-core.js's own
   promises are held in Node (test/walk-core.test.js); this holds the page's
   wiring to them:
     - C (a real key) walks, the link says so, and the walker falls from the
       opening view and stands flush (feet at an integer, on the ground), with
       the eye at the walker's (feet + 4 − lift);
     - a held W walks the way the eye faces on the ground; a held space jumps
       and comes back down;
     - Alt (a real key, as a modifier) held with W: the walker meets a wall
       and climbs it (walk-core's climbing, more than a voxel up); Alt let go,
       it comes back down and stands;
     - a left drag looks where you stand, by lookBy written out here (yaw
       − dx · 2.4 / height), and a right drag the same; the wheel doesn't dolly,
       then or once you fly again;
     - a click asks for the pointer's lock (a stand-in counts the asks:
       headless Chrome has no lock to give);
     - an eye moved by something else takes the walker with it;
     - the dungeon's secret doors are holes;
     - C again flies: W then moves the eye along the view, pitch and all, and
       the link forgets.
   Then mutants of the page's wiring (WALK_MUTANTS), each a copy that must
   fail the run. STREAM_PAGE picks the page. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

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
  const VK = { KeyC: 67, KeyW: 87, Space: 32, AltLeft: 18 }, KEY = { KeyC: 'c', KeyW: 'w', Space: ' ', AltLeft: 'Alt' };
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
  // Alt held (as a modifier: W pressed under it), W held: on to a wall, and up it. A
  // diagonal push climbs too, so any wall W meets will do. Alt let go: down to stand.
  { const a = await st();
    await down('AltLeft', 1); await down('KeyW', 1);
    try {
      await until(`(() => { const w = __walk.state(); return w.climbing && w.p[1] > ${a.p[1] + 1}; })()`, 'Alt and W to climb a wall');
    } finally { await up('AltLeft'); }
    await sleep(300); await up('KeyW');
    await still();
    const b = await st();
    assert.ok(!b.climbing, 'still climbing with Alt let go'); }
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
  ['no secret doors', 'holes = secretDoors(planFromTable(W.colour, W.colour.table));', 'holes = [];'],
  ['no climb key', "const climb = keys.has('AltLeft') || keys.has('AltRight') ||", "const climb = keys.has('KeyJ') || keys.has('KeyK') ||"],
  ['climb not handed in', '{ move: wishOf(cam.yaw, fw, st), sprint, jump, climb }', '{ move: wishOf(cam.yaw, fw, st), sprint, jump }'],
  ['no lock', "&& document.pointerLockElement !== canvas) canvas.requestPointerLock?.();", '&& false) canvas.requestPointerLock?.();'],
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
