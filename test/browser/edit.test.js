/* Edit mode through the viewer's real input and real workers
   (docs/edit-mode-log.md; realtimecsg.md §11.8 step 4).

   stream-viewer.html carries editSelftest(): clicks through editStep on the real
   streamer, pool and workers, a worker killed part way, every frame held to
   invariants() with oneRoot on. A world then has to draw the same frame **byte for
   byte**, raster only and ray only, as itself before any edit once every step is
   undone, as itself once they're redone, and as a twin that replays the log in a
   store of its own. Twice: with workers, and on the main thread (?workers=0).

   The input test drives the real events through DevTools, keys, wheel and mouse,
   and asks for real pointer lock.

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
  await s.send('Emulation.setDeviceMetricsOverride', { width: 480, height: 360, deviceScaleFactor: 1, mobile: false });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const open = async (query, ready = `!!window.__stream && !!window.__edit`) => {
  const s = browser.session;
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?${query}` });
  await s.waitFor(ready, { timeout: 120000, label: 'the stream viewer to boot' });
};
const SAME = { raster: 0, ray: 0, settled: true };

function holdWorld(r){
  assert.equal(r.undoneVsBase.settled, true, `${r.name}: undone frames didn't settle`);
  assert.deepEqual(r.undoneVsBase, SAME, `${r.name}: undoing every step isn't the world before`);
  assert.deepEqual(r.redoneVsEdited, SAME, `${r.name}: redoing every step isn't the edited world`);
  assert.deepEqual(r.twinVsEdited, SAME, `${r.name}: a twin replaying the log draws another frame`);
  assert.ok(r.twinVoxels, `${r.name}: the twin's voxels`);
  assert.ok(r.changed > 0, `${r.name}: the edits changed no pixel of the frame, so the comparisons say nothing`);
  assert.ok(r.done > 0, `${r.name}: no click landed`);
  assert.equal(r.samples >= 1, true, `${r.name}: no latency sample`);
  assert.deepEqual(r.recolour, { steps: [true, true, true], sameRoot: true }, `${r.name}: the recolour trap didn't run`);
  assert.deepEqual(r.paintOnly, { red: true, opened: true, gone: true, blue: true, sameBlock: true }, `${r.name}: the paint-only recolour didn't run`);
  assert.ok(r.taken, `${r.name}: the colour taken isn't the block's`);
  assert.deepEqual(r.doubleBreak, { twice: [true, true], ops: 2, voxels: 2 }, `${r.name}: two breaks before a flip`);
  assert.deepEqual(r.undone, { root: true, voxels: true, exportEnabled: true, canRedo: true }, `${r.name}: after undoing every step`);
  assert.ok(r.exportDisabled, `${r.name}: export should be off while there are edits`);
  assert.ok(r.voxelsEqualLog, `${r.name}: the HUD's voxels aren't the log's`);
}

test('editSelftest with workers: tails, undo, redo and a twin, byte for byte', { skip, timeout: 1500000 }, async t => {
  await open('world=clay&workers=2&nolock');
  // EDIT_QUICK=1: the first world only, for mutation checks.
  const r = await browser.session.evaluate(process.env.EDIT_QUICK ? `editSelftest({ worlds: ['lump'], clicks: 12 })` : 'editSelftest()');
  for (const w of r.worlds) t.diagnostic(JSON.stringify(w));
  t.diagnostic(`${r.frames} frames, ${r.ms} ms`);
  assert.deepEqual(r.violations, []);
  for (const w of r.worlds.filter(w => w.undoneVsBase)){
    holdWorld(w);
    assert.equal(w.mode, 'workers');
  }
  assert.equal(r.killed, 'lump', 'no worker was killed');
  // The frames can't say this: a worker that restarts without its tails throws on the
  // next one and dies, and the other worker draws everything right on its own.
  assert.equal(r.liveWorkers, 2, 'the worker that was killed did not come back and stay');
  const empty = r.worlds.find(w => w.name === 'empty');
  assert.equal(empty.before, 0, 'an empty world drew something');
  assert.ok(empty.aim, 'an empty world should offer a block in the air');
  assert.ok(empty.breakRefused, 'there is nothing to break in an empty world');
  assert.ok(empty.placed && empty.broke);
  assert.equal(empty.clearBefore, 'infinite');
  assert.ok(empty.outline > 0, 'the first block\'s outline can\'t be seen: the near plane');
  assert.ok(Number.isFinite(empty.clearAfter), 'the near plane should know about the first block by its flip');
  assert.equal(empty.voxels, 64);
  assert.ok(empty.aimHit, 'the first block should be there to aim at');
  assert.equal(empty.voxelsAfter, 0);
  assert.ok(empty.rootEmpty);
  assert.equal(empty.after, 0, 'emptied, and still something drawn');
  const misses = r.worlds.find(w => w.name === 'misses');
  assert.deepEqual([misses.skyPlace, misses.skyBreak, misses.farPlace, misses.ops], [false, false, false, 0], 'a click on nothing changed something');
  assert.ok(misses.far > misses.reach, 'the default view should be out of a voxel\'s reach');
  assert.deepEqual(r.toShape, { leftMode: true, kind: 'scene', entered: true, cross: false }, 'from clay to a shape: the mode should drop (another tool), and the world tool should be there');
  assert.deepEqual(r.offClay, { leftMode: true, refused: true, still: true, step: false });
  assert.equal(r.glError, 0);
  assert.equal(r.mode, 'workers');
  assert.deepEqual(consoleErrors, []);
});

test('editSelftest on the main thread: the fallback follows edits too', { skip, timeout: 900000 }, async t => {
  consoleErrors.length = 0;
  await open('world=clay&workers=0&nolock');
  const r = await browser.session.evaluate(`editSelftest({ worlds: ['lump'], clicks: 12 })`);
  for (const w of r.worlds) t.diagnostic(JSON.stringify(w));
  assert.deepEqual(r.violations, []);
  const lump = r.worlds.find(w => w.name === 'lump');
  holdWorld(lump);
  assert.equal(lump.mode, 'compatibility');
  assert.deepEqual(consoleErrors, []);
});

/* The real events. The page's own loop runs, so held buttons repeat, and the eye is
   put where a click lands. Waits count what the page did, not milliseconds: under
   SwiftShader a frame can take a long time. */
test('real input: B, the mouse, the wheel, the keys, holding, Esc', { skip, timeout: 300000 }, async t => {
  consoleErrors.length = 0;
  await open(`world=clay&clay=12,64,ball,0&workers=2&eye=2051,2120,2053&yaw=0.588&pitch=-1.5&ray=off`);
  const s = browser.session;
  const st = () => s.evaluate('__edit.state()');
  const key = async (code, { key: k = code, shift = false } = {}) => {
    const modifiers = shift ? 8 : 0;
    await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: k, modifiers, windowsVirtualKeyCode: 0 });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, modifiers });
  };
  // Right of the panel: with no pointer lock the mouse lands where it is.
  const X = 430, Y = 60;
  const mouse = (type, button = 'left', extra = {}) => s.send('Input.dispatchMouseEvent', { type, x: X, y: Y, button, buttons: { none: 0, left: 1, right: 2, middle: 4 }[button], clickCount: 1, ...extra });
  const click = async button => { await mouse('mousePressed', button); await mouse('mouseReleased', button); };
  const until = (expr, label) => s.waitFor(expr, { timeout: 60000, label });
  await until(`window.__stream.resident > 0 && !__edit.state().editing`, 'clay to stream');
  // Focus lands on the page, not on a select.
  await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: X, y: Y });
  assert.equal((await st()).on, false);
  await key('KeyB', { key: 'b' });
  await until(`__edit.state().on`, 'B to enter edit mode');
  const entered = await st();
  assert.ok(entered.cross && entered.bar, 'no crosshair or bar');
  t.diagnostic(`pointer lock: ${entered.locked}, refused: ${entered.noLock}`);
  await until(`__edit.state().locked || __edit.state().noLock`, 'the pointer lock to answer');
  // A click right after Enter may only take the mouse, if the lock came late.
  const a = await st();
  assert.ok(a.aim?.breakAt && a.aim?.placeAt, `nothing to aim at from here: ${JSON.stringify(a)}`);
  await click('left');
  await until(`__edit.state().ops === 1`, 'a left click to break');
  await until(`__edit.state().shownRoot === __edit.state().root`, 'the flip');
  const broke = await st();
  assert.ok(broke.exportDisabled && broke.addDisabled, 'export stays on with edits');
  assert.ok(broke.last.ms > 0 && broke.last.chunks >= 0, JSON.stringify(broke.last));
  await click('right');
  await until(`__edit.state().ops === 2`, 'a right click to place');
  // Colours and sizes.
  await key('Digit3', { key: '3' });
  await until(`__edit.state().slot === 2`, 'a digit to pick a colour');
  await key('Equal', { key: '=' });
  await until(`__edit.state().level === 1`, '= for a larger block');
  await key('Minus', { key: '-' });
  await until(`__edit.state().level === 0`, '- for a smaller one');
  await s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: X, y: Y, deltaX: 0, deltaY: -120 });
  await until(`__edit.state().level === 1`, 'the wheel up for a larger block');
  await s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: X, y: Y, deltaX: 0, deltaY: 120 });
  await until(`__edit.state().level === 0`, 'the wheel down for a smaller one');
  await click('middle');
  await until(`__edit.state().slot === -1`, 'a middle click to take a colour');
  // Undo, redo, with the real shift.
  await key('KeyZ', { key: 'z' });
  await until(`__edit.state().ops === 1`, 'Z to undo');
  await key('KeyZ', { key: 'Z', shift: true });
  await until(`__edit.state().ops === 2`, 'shift-Z to redo');
  // Holding repeats, at a rate, and stops when you let go.
  const before = (await st()).ops;
  await mouse('mousePressed', 'left');
  await until(`__edit.state().ops >= ${before + 3}`, 'a held button to repeat');
  await mouse('mouseReleased', 'left');
  await until(`__edit.state().held.length === 0`, 'the button to let go');
  const stopped = (await st()).ops;
  await s.waitFor(`window.__stream.edit.ops === ${stopped} && !__edit.state().editing`, { timeout: 60000, label: 'the view to catch up' });
  assert.equal((await st()).ops, stopped, 'it kept going after the button came up');
  // The seed keys do nothing here. (Clay has no seed: this says they don't reload either.)
  const url = await s.evaluate('location.search');
  await key('KeyR', { key: 'r' });
  assert.equal((await st()).ops, stopped);
  assert.equal(await s.evaluate('location.search'), url);
  // The mouse looks, locked or not.
  const yaw0 = (await st()).yaw;
  await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: X - 20, y: Y + 10 });
  await until(`__edit.state().yaw !== ${yaw0}`, 'the mouse to look');
  // Esc leaves, and what you built stays.
  await key('Escape', { key: 'Escape' });
  await until(`!__edit.state().on`, 'Esc to leave edit mode');
  const out = await st();
  assert.ok(!out.cross, 'the crosshair stayed up');
  assert.equal(out.ops, stopped);
  // In fly mode a left click is a drag, not a break.
  await click('left');
  assert.equal((await st()).ops, stopped);
  assert.deepEqual(consoleErrors, []);
});

/* Headless Chrome refuses pointer lock, so the lock's own path gets a stand-in: a
   requestPointerLock that answers as a browser does. It's the page's handling that's
   tested here, not any browser's lock, which only a real one can say. */
test('the pointer lock: asked for, a click that only takes the mouse back, Esc leaves', { skip, timeout: 300000 }, async () => {
  consoleErrors.length = 0;
  await open(`world=clay&clay=12,64,ball,0&workers=2&eye=2051,2120,2053&yaw=0.588&pitch=-1.5&ray=off&hud=1`);
  const s = browser.session;
  const st = () => s.evaluate('__edit.state()');
  const until = (expr, label) => s.waitFor(expr, { timeout: 60000, label });
  const hiddenNow = () => s.evaluate(`['hud', 'ctl', 'hudToggle', 'fps', 'wireToggle'].map(id => document.getElementById(id).hidden)`);
  await s.evaluate(`(() => {
    const canvas = document.getElementById('gl');
    window.__lock = { asked: 0, element: null, answer: 'grant' };
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => __lock.element });
    const set = el => { __lock.element = el; document.dispatchEvent(new Event('pointerlockchange')); };
    canvas.requestPointerLock = () => { __lock.asked++; if (__lock.answer === 'grant') set(canvas); else if (__lock.answer === 'refuse') document.dispatchEvent(new Event('pointerlockerror')); return Promise.resolve(); };
    document.exitPointerLock = () => set(null);
    window.__lockSet = set;
    return true; })()`);
  const left = async () => {
    for (const type of ['mousePressed', 'mouseReleased'])
      await s.send('Input.dispatchMouseEvent', { type, x: 430, y: 60, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
  };
  const ask = 'document.getElementById("editToggle").click()';
  // No answer yet: a click only asks again, and breaks nothing.
  await s.evaluate(`__lock.answer = 'wait'; ${ask}`);
  await until(`__edit.state().on`, 'edit mode');
  assert.equal(await s.evaluate('__lock.asked'), 1);
  await left();
  await until(`__lock.asked === 2`, 'a click to ask for the lock again');
  assert.equal((await st()).ops, 0, 'the click that only takes the mouse back broke something');
  // Granted: now a click acts.
  await s.evaluate(`__lockSet(document.getElementById('gl'))`);
  await until(`__edit.state().locked`, 'the lock');
  assert.deepEqual(await hiddenNow(), [false, true, true, true, true], 'under the lock: the numbers stay, the controls and the button go');
  // H under the lock: no pointer needed, and the corner takes over from the numbers.
  const pressH = `dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyH' }))`;
  await s.evaluate(pressH);
  assert.deepEqual(await hiddenNow(), [true, true, true, false, true], 'the HUD off under the lock should leave the fps corner');
  await s.evaluate(pressH);
  await left();
  await until(`__edit.state().ops === 1`, 'a click under the lock');
  // The browser's Esc: the lock goes, and edit mode with it.
  await s.evaluate(`__lockSet(null)`);
  await until(`!__edit.state().on`, 'losing the lock to leave edit mode');
  assert.deepEqual(await hiddenNow(), [false, false, false, true, false], 'the panels didn\'t come back with the mouse');
  // Refused (Chrome does, just after an Esc): the mode still works, on the arrow keys.
  await s.evaluate(`__lock.answer = 'refuse'; ${ask}`);
  await until(`__edit.state().on && __edit.state().noLock`, 'a refusal');
  assert.match((await st()).bar, /arrow keys/);
  await left();
  await until(`__edit.state().ops === 2`, 'a click with no lock');
  // Leaving by our own hand lets go of the lock once, with no echo.
  await s.evaluate(`__lock.answer = 'grant'; ${ask}`);
  await until(`!__edit.state().on`, 'leaving');
  await s.evaluate(ask);
  await until(`__edit.state().on && __edit.state().locked`, 'in again, locked');
  await s.evaluate(ask);
  await until(`!__edit.state().on && !__edit.state().locked`, 'out again, let go');
  assert.equal(await s.evaluate('__lock.element'), null);
  assert.deepEqual(consoleErrors, []);
});

test('editBench runs, and says what a click cost', { skip, timeout: 900000 }, async t => {
  consoleErrors.length = 0;
  await open('world=clay&workers=2');
  // One world: flat ground takes minutes to settle while software GL draws it.
  const r = await browser.session.evaluate(`editBench({ clicks: 3, gapMs: 50, worlds: ['lump'] })`);
  for (const x of r.rows) t.diagnostic(JSON.stringify(x));
  assert.equal(r.rows.length, 2);
  for (const x of r.rows){
    assert.ok(x.converged, `${x.world} ${x.kind}: didn't converge`);
    assert.equal(x.clicks + x.misses, 3, `${x.world} ${x.kind}`);
    assert.ok(x.clicks > 0, `${x.world} ${x.kind}: every click missed`);
    assert.equal(x.late, 0, `${x.world} ${x.kind}: a click never reached the screen`);
    assert.ok(x.ms.median > 0);
  }
  assert.deepEqual(consoleErrors, []);
});
