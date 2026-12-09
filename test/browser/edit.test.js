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
  assert.ok(r.exportEnabled, `${r.name}: an edited world exports and shelves (flattened)`);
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
  assert.deepEqual(r.toShape, { leftMode: true, kind: 'scene', entered: true }, 'from clay to a shape: the mode should drop (another tool), and the world tool should be there');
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
   SwiftShader a frame can take a long time.

   **The block tool works as the world tool does** (docs/onelog-plan.md step 3, Q3):
   no pointer lock and no crosshair; the pointer aims; a click acts on release; a drag
   is the camera; a button held still digs at the repeat's rate, aiming where the
   pointer goes, and the camera stays. `Tab` is the world tool on clay, which has both
   (Q1), and Z takes back the latest op of either kind (Q4), picking a drop up into its
   box, in the world tool. */
const CLAY_INPUT = `world=clay&clay=12,64,ball,0&workers=2&eye=2051,2120,2053&yaw=0.588&pitch=-1.5&ray=off`;
async function blockInput(s, { wait = 60000 } = {}){
  const st = () => s.evaluate('__edit.state()');
  const key = async (code, { key: k = code, shift = false } = {}) => {
    const modifiers = shift ? 8 : 0;
    await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: k, modifiers, windowsVirtualKeyCode: 0 });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, modifiers });
  };
  // The middle of the view, where the ball's top is: the eye is 40 over it, looking down.
  const X = 240, Y = 180;
  const mouse = (type, button = 'none', [x, y] = [X, Y]) => s.send('Input.dispatchMouseEvent', { type, x, y, button, buttons: { none: 0, left: 1, right: 2, middle: 4 }[button], clickCount: type === 'mouseMoved' ? 0 : 1 });
  const click = async (button, at = [X, Y]) => { await mouse('mouseMoved', 'none', at); await mouse('mousePressed', button, at); await mouse('mouseReleased', button, at); };
  const until = async (expr, label) => {
    try { return await s.waitFor(expr, { timeout: wait, label }); }
    catch (e){ const x = await st(); throw new Error(`${e.message}; ops ${x.ops}, kind ${x.kind}, aim ${JSON.stringify(x.aim)}, bar: ${x.bar}`); }
  };
  // A pause the page measures: for "nothing happened", which no wait can see.
  const pause = async ms => { const t = await s.evaluate('performance.now()'); await s.waitFor(`performance.now() > ${t + ms}`, { timeout: 60000 + ms, label: `${ms} ms` }); };
  await until(`window.__stream.resident > 0 && !__edit.state().editing`, 'clay to stream');
  await mouse('mouseMoved');
  assert.equal((await st()).on, false);
  await key('KeyB', { key: 'b' });
  await until(`__edit.state().on`, 'B to enter edit mode');
  const entered = await st();
  assert.deepEqual([entered.kind, entered.tools], ['blocks', ['blocks', 'scene']], 'clay should open in the block tool, with both');
  assert.ok(entered.bar && !entered.locked, 'the block tool should have a bar and no pointer lock');
  assert.equal(await s.evaluate(`!!document.getElementById('cross')`), false, 'a crosshair is back');
  await mouse('mouseMoved');
  await until(`!!__edit.state().aim?.breakAt && !!__edit.state().aim?.placeAt`, 'the pointer to aim at the ball');
  // The pointer aims: somewhere else on the ball is another block.
  const here = (await st()).aim.breakAt;
  await mouse('mouseMoved', 'none', [X + 60, Y + 20]);
  await until(`(b => b && (b.X !== ${here.X} || b.Z !== ${here.Z}))(__edit.state().aim?.breakAt)`, 'the aim to follow the pointer');
  await mouse('mouseMoved');
  await until(`(b => b && b.X === ${here.X} && b.Z === ${here.Z})(__edit.state().aim?.breakAt)`, 'the aim to come back with the pointer');
  // A press breaks nothing; its release does.
  await mouse('mousePressed', 'left');
  assert.equal((await st()).ops, 0, 'a press acted before its release');
  await mouse('mouseReleased', 'left');
  await until(`__edit.state().ops === 1`, 'a left click to break');
  await until(`__edit.state().shownRoot === __edit.state().root`, 'the flip');
  const broke = await st();
  assert.ok(!broke.exportDisabled && !broke.addDisabled, 'an edited world exports and shelves (flattened)');
  assert.ok(broke.last.ms > 0 && broke.last.chunks >= 0, JSON.stringify(broke.last));
  await key('Digit1', { key: '1' });
  await until(`__edit.state().slot === 0`, '1 for the first colour');
  const first = (await st()).colour;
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
  // A middle click takes the colour under the pointer: the block just placed, in the first colour.
  await click('middle');
  await until(`__edit.state().slot === -1`, 'a middle click to take a colour');
  assert.equal((await st()).colour, first, 'the colour taken isn\'t the block\'s under the pointer');
  // Undo, redo, with the real shift.
  await key('KeyZ', { key: 'z' });
  await until(`__edit.state().ops === 1`, 'Z to undo');
  await key('KeyZ', { key: 'Z', shift: true });
  await until(`__edit.state().ops === 2`, 'shift-Z to redo');
  // A drag is the camera's, held as long as a dig would need: it turns the view and digs nothing.
  { const b = await st();
    await mouse('mousePressed', 'left');
    await mouse('mouseMoved', 'left', [X + 30, Y + 10]);
    await pause(500);
    await mouse('mouseReleased', 'left', [X + 30, Y + 10]);
    const a = await st();
    assert.ok(a.yaw !== b.yaw || a.pitch !== b.pitch, 'a left drag didn\'t orbit');
    assert.equal(a.ops, b.ops, 'a drag dug or broke something');
    await s.evaluate(`__edit.look([2051, 2120, 2053], 0.588, -1.5)`);
    await mouse('mouseMoved'); }
  // Held still, it digs, at a rate; the pointer then aims and the camera stays; and it stops when you let go.
  { const before = (await st()).ops, look = await st();
    await mouse('mousePressed', 'left');
    await until(`__edit.state().ops >= ${before + 2} && __edit.state().dug`, 'a held button to dig');
    await mouse('mouseMoved', 'left', [X + 40, Y]);
    const mid = (await st()).ops;
    await until(`__edit.state().ops >= ${mid + 2}`, 'digging to go on where the pointer went');
    const moved = await st();
    assert.deepEqual([moved.yaw, moved.pitch], [look.yaw, look.pitch], 'digging moved the camera');
    await mouse('mouseReleased', 'left', [X + 40, Y]);
    await until(`__edit.state().held.length === 0 && !__edit.state().pressed`, 'the button to let go');
    const stopped = (await st()).ops;
    await s.waitFor(`window.__stream.edit.ops === ${stopped} && !__edit.state().editing`, { timeout: 60000, label: 'the view to catch up' });
    await pause(400);
    assert.equal((await st()).ops, stopped, 'it kept going after the button came up'); }
  // Tab: the world tool, here too (clay has both). A box opened by a click, Enter bakes it.
  const ops0 = (await st()).ops;
  const kids = await s.evaluate('__edit.children()');
  await mouse('mouseMoved', 'none', [X - 60, Y - 30]);
  await key('Tab', { key: 'Tab' });
  await until(`__edit.state().kind === 'scene'`, 'Tab for the world tool');
  // At ¼, 16 across: the sphere at ×1 would land on the eye, 40 over the ball, and is refused.
  await key('Minus', { key: '-' }); await key('Minus', { key: '-' });
  await until(`__edit.state().scale === -2 && !!__edit.state().aim?.drop`, `${kids[0]} at ¼ to aim on the clay`);
  await click('left', [X - 60, Y - 30]);
  await until(`!!__edit.state().box`, 'a click to open a box');
  await key('Enter', { key: 'Enter' });
  await until(`__edit.state().ops === ${ops0 + 1} && __edit.state().drops === 1 && !__edit.state().box`, 'Enter to bake it');
  // Back to blocks; a block on the clay; then one Z for the block, and one for the drop, which picks it up in the world tool.
  await key('Tab', { key: 'Tab' });
  await until(`__edit.state().kind === 'blocks'`, 'Tab for the block tool again');
  await click('right');
  await until(`__edit.state().ops === ${ops0 + 2}`, 'a block after the drop');
  await key('KeyZ', { key: 'z' });
  await until(`__edit.state().ops === ${ops0 + 1} && __edit.state().kind === 'blocks' && !__edit.state().box`, 'Z to undo the block and keep the block tool');
  await key('KeyZ', { key: 'z' });
  await until(`__edit.state().ops === ${ops0} && __edit.state().kind === 'scene' && !!__edit.state().box?.picked`, 'Z to undo the drop and pick it up in the world tool');
  await key('Escape', { key: 'Escape' });
  await until(`!__edit.state().box && __edit.state().on && __edit.state().drops === 0`, 'Esc to leave it undone');
  await key('Tab', { key: 'Tab' });
  await until(`__edit.state().kind === 'blocks'`, 'Tab for blocks');
  // The seed keys do nothing here. (Clay has no seed: this says they don't reload either.)
  const stopped = (await st()).ops, url = await s.evaluate('location.search');
  await key('KeyR', { key: 'r' });
  assert.equal((await st()).ops, stopped);
  assert.equal(await s.evaluate('location.search'), url);
  // Esc leaves, and what you built stays.
  await key('Escape', { key: 'Escape' });
  await until(`!__edit.state().on`, 'Esc to leave edit mode');
  assert.equal((await st()).ops, stopped);
  // In fly mode a left click is a drag, not a break.
  await click('left');
  assert.equal((await st()).ops, stopped);
}

test('real input: B, the mouse, the wheel, the keys, holding, Tab, Z, Esc', { skip, timeout: 300000 }, async () => {
  consoleErrors.length = 0;
  await open(CLAY_INPUT);
  await blockInput(browser.session);
  assert.deepEqual(consoleErrors, []);
});

/* No pointer lock is asked for, and the panels stay: the block tool held the lock and
   hid the controls under it until onelog-plan step 3. A stand-in requestPointerLock
   counts the asks (headless Chrome refuses the real one). */
test('the block tool takes no pointer lock, and the panels stay', { skip, timeout: 300000 }, async () => {
  consoleErrors.length = 0;
  await open(CLAY_INPUT);
  const s = browser.session;
  const until = (expr, label) => s.waitFor(expr, { timeout: 60000, label });
  const hiddenNow = () => s.evaluate(`['hud', 'ctl', 'hudToggle', 'fps', 'wireToggle'].map(id => document.getElementById(id).hidden)`);
  await s.evaluate(`(() => { window.__asked = 0; document.getElementById('gl').requestPointerLock = () => { __asked++; return Promise.resolve(); }; return true; })()`);
  await until(`window.__stream.resident > 0`, 'clay to stream');
  await s.evaluate('document.getElementById("editToggle").click()');
  await until(`__edit.state().on`, 'edit mode');
  // The middle of the view, on the ball (the panels open after: at this size they'd cover it).
  const at = (type, button = 'left') => s.send('Input.dispatchMouseEvent', { type, x: 240, y: 180, button, buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
  await at('mouseMoved', 'none');
  await until(`!!__edit.state().aim?.breakAt`, 'the pointer to aim at the ball');
  await at('mousePressed'); await at('mouseReleased');
  await until(`__edit.state().ops === 1`, 'a click to break, the first time');
  assert.equal(await s.evaluate('__asked'), 0, 'the pointer lock was asked for');
  assert.deepEqual(await hiddenNow(), [true, true, false, false, false], 'with the HUD off: the button, the fps corner and the wireframe button');
  await s.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyH' }))`);
  assert.deepEqual(await hiddenNow(), [false, false, false, true, false], 'the panels didn\'t open in edit mode');
  assert.ok((await s.evaluate('__edit.state()')).on, 'H left edit mode');
  assert.deepEqual(consoleErrors, []);
});

/* Blocks and drops in one log on flat ground, byte for byte (docs/onelog-plan.md step 3). */
test('mixedSelftest: blocks and drops in one log on flat ground, undo, redo and a twin, byte for byte', { skip, timeout: 1500000 }, async t => {
  consoleErrors.length = 0;
  await open('world=clay&workers=2&nolock');
  const r = await browser.session.evaluate(`mixedSelftest(${process.env.EDIT_QUICK ? '{ steps: 20 }' : ''})`, { timeout: 1500000 });
  t.diagnostic(JSON.stringify(r));
  holdMixed(r);
  assert.ok(r.killedAt >= 0, 'no worker was killed');
  assert.equal(r.liveWorkers, 2, 'a killed worker did not come back and stay');
  assert.deepEqual(consoleErrors, []);
});
function holdMixed(r){
  assert.deepEqual(r.violations, []);
  assert.deepEqual([r.world.D, r.world.tools, r.world.kind], [20, ['blocks', 'scene'], 'blocks'], 'flat ground should open in the block tool, with both');
  const n = r.steps;
  assert.ok(n.drop >= 3 && n.boxed >= 1 && n.place >= 3 && n.break >= 2 && n.onDrop >= 2 && n.undo >= 1 && n.switched >= 4, `too little of each kind: ${JSON.stringify(n)}`);
  assert.ok(r.drops >= 2 && r.blocks >= 2 && r.worlds >= 2, `the log should end with both kinds: ${r.drops} drops, ${r.blocks} blocks, ${r.worlds} worlds`);
  const c = r.carve;
  assert.deepEqual({ dropped: c.dropped, broke: c.broke, takenSphere: c.takenSphere, placed: c.placed, sameBlock: c.sameBlock, takenBlock: c.takenBlock, again: c.again },
    { dropped: true, broke: true, takenSphere: true, placed: true, sameBlock: true, takenBlock: true, again: true }, `the carved drop: ${JSON.stringify(c)}`);
  assert.deepEqual(c.pickup, { z: [true, true, true], kept: true, picked: true, tool: 'scene', at: true, ops: true, baked: true }, `Z from the block tool: ${JSON.stringify(c.pickup)}`);
  assert.ok(r.exportEnabled, 'an edited world exports and shelves (flattened)');
  assert.ok(r.voxelsEqualLog, 'the HUD\'s voxels aren\'t the log\'s');
  assert.ok(r.changed > 0, 'the edits changed no pixel, so the comparisons say nothing');
  assert.deepEqual(r.undone, { root: true, voxels: true, exportEnabled: true, canRedo: true }, 'after undoing every op');
  assert.deepEqual(r.undoneVsGround, SAME, 'undoing every op isn\'t flat ground\'s own frame');
  assert.deepEqual(r.redoneVsEdited, SAME, 'redoing every op isn\'t the frame before');
  assert.deepEqual(r.twin, { ops: true, replay: true, voxels: true }, 'the twin');
  assert.deepEqual(r.twinVsEdited, SAME, 'a twin made from scratch draws another frame');
  assert.equal(r.glError, 0);
}

/* The input test bites. Each mutant is one string of the page replaced, written beside it
   as mutant-block-<k>.html (.gitignore keeps mutant-*.html out) and removed after: the
   block tool's wiring to the mouse, the keys and the one log, which no Node test sees. Each
   must fail the clay run above. A mutant whose text no longer occurs exactly once fails the
   test, so change it with the page. */
const BLOCK_MUTANTS = [
  ['a press acts at once, as it used to', 'edit.repeat.press(p.dig, performance.now()); }', 'edit.repeat.press(p.dig, performance.now()); editStep(p.dig); }'],
  ['a drag digs on', 'if (p.dig){ edit.repeat.release(p.dig); p.dig = null; }', ';'],
  ['digging moves the camera', 'if (p.dug){ showEdit(); return; }', ';'],
  ['the block tool aims at the middle of the view', 'const root = W.edit.log.root, ray = pointerRay(),', 'const root = W.edit.log.root, ray = pointerRay(null),'],
  ['a right click undoes in the block tool', "if (!isScene()){ if (p.button === 'middle') takeColour(); else if (!p.dug) editStep(p.dig); return; }", ';'],
  ['the colour taken is the world\'s, not the log\'s', 'edit.colour = E.table.field(colourOf(W.colour,', 'edit.colour = (f => f)(colourOf(W.colour,'],
  ['Tab does nothing', 'if (other){ setTool(other);', 'if (false){ setTool(other);'],
  ['Z picks a drop up in the block tool', "if (op.kind === 'drop'){ setTool('scene'); openBox(op, { picked: true }); }", "if (op.kind === 'drop'){ openBox(op, { picked: true }); }"],
  // (The dungeon shares clay's line since it came, 2026-11-14; this mutant's text went stale then.)
  // (And the city since 2026-11-17.)
  // (And the line became a ternary's second arm with the grammar worlds, 3eb31cb, 2026-12-08.)
  ['clay takes blocks alone', ": clay || dungeon || city ? newEdit(store, root, counts, classes, snap.keys, ['blocks', 'scene'])", ": clay || dungeon || city ? newEdit(store, root, counts, classes, snap.keys, ['blocks'])"],
];
test('the input test catches every mutant of the block tool\'s wiring', { skip, timeout: 900000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of BLOCK_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-block-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      await s.send('Page.navigate', { url: `${server.origin}/${file}?${CLAY_INPUT}` });
      await s.waitFor(`!!window.__stream && !!window.__edit`, { timeout: 120000, label: `mutant ${name} to boot` });
      let caught = null;
      try { await blockInput(s, { wait: 8000 }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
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
