/* Worlds dropped into the kit, through the viewer's real workers and input
   (docs/scene-plan.md step 4, docs/scene-log.md §4).

   stream-viewer.html carries sceneSelftest(): shelf worlds (a named sphere, the
   same sphere with its colours baked, a torus, a blob with no colour) dropped into
   a D = 10 kit through editStep('drop'), turned, at ½, ×1 and ×2, snapped to 16 or
   the voxel, with undos and redos between, and a worker killed part way. Every
   frame keeps invariants() with oneRoot on. Then, raster only and ray only, **byte
   for byte**: every drop undone is the kit's own frame, redone is the frame before,
   a twin baked from scratch in its own store is that frame too, and the baked
   sphere is the named sphere's frame with every worker killed as it draws. Twice:
   with workers, and on the main thread (?workers=0).

   The input test drives the real keys, wheel and mouse through DevTools.
   STREAM_PAGE picks the page (default stream-viewer.html). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { findChrome, serveStatic, launchChrome } from './harness.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.STREAM_PAGE || 'stream-viewer.html';
const KIT = 'world=kit:1&kit=10,8.6,4,1,2';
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

const open = async query => {
  const s = browser.session;
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?${query}` });
  await s.waitFor(`!!window.__stream && !!window.__edit && window.__stream.world?.kit`, { timeout: 120000, label: 'the stream viewer to boot on the kit' });
};
const SAME = { raster: 0, ray: 0, settled: true };

function holdScene(r, { baked = true } = {}){
  assert.deepEqual(r.violations, []);
  assert.equal(r.kit.kind, 'scene', 'the kit has no scene log');
  assert.ok(r.kit.realMs >= 0, 'the kit has no real store');
  assert.deepEqual(r.snap, { ...r.snap, first: true, second: true, snapped: true, aligned: true, moved: true }, `the second copy didn't snap to the first: ${JSON.stringify(r.snap)}`);
  assert.ok(r.done >= 5, `only ${r.done} drops landed`);
  assert.ok(r.afterUndo >= 1, 'no drop after an undo: the epoch went untested');
  assert.ok(r.worlds === 4, `${r.worlds} of the 4 worlds were dropped`);
  assert.ok(r.exportDisabled, 'export should be off while drops exist');
  assert.ok(r.hudBake, 'the HUD doesn\'t say what the bake cost');
  assert.ok(r.voxelsEqualLog, 'the HUD\'s voxels aren\'t the log\'s');
  assert.ok(r.changed > 0, 'the drops changed no pixel, so the comparisons say nothing');
  assert.deepEqual(r.undone, { root: true, voxels: true, exportEnabled: true, canRedo: true }, 'after undoing every drop');
  assert.deepEqual(r.undoneVsKit, SAME, 'undoing every drop isn\'t the kit\'s own frame');
  assert.deepEqual(r.redoneVsEdited, SAME, 'redoing every drop isn\'t the frame before');
  assert.deepEqual(r.twin, { drops: true, bake: true, voxels: true }, 'the twin');
  assert.deepEqual(r.twinVsEdited, SAME, 'a twin baked from scratch draws another frame');
  if (!baked) return;
  const b = r.baked;
  assert.ok(b.named && b.baked && b.sameAt, `the two spheres didn't land in one place: ${JSON.stringify(b)}`);
  assert.deepEqual(b.lods, [0], 'the sphere should be seen at lod 0, where baked and named words agree');
  assert.ok(b.shows > 0, 'the named sphere changed no pixel');
  assert.deepEqual(b.vsNamed, SAME, 'the baked sphere doesn\'t draw the named sphere\'s colours');
}

test('sceneSelftest with workers: drops, undo, redo, a twin and a baked child, byte for byte', { skip, timeout: 1800000 }, async t => {
  await open(`${KIT}&workers=2&nolock`);
  const r = await browser.session.evaluate(process.env.SCENE_QUICK ? 'sceneSelftest({ drops: 6 })' : 'sceneSelftest()');
  t.diagnostic(JSON.stringify(r));
  holdScene(r);
  assert.equal(r.kit.mode, 'workers');
  assert.ok(r.killedAt >= 0, 'no worker was killed');
  assert.ok(r.baked.killed >= 1 && r.baked.restarted >= 1, 'the baked sphere drew with no worker restarted');
  // A restarted worker that missed a tail throws on the next one and dies for good.
  assert.equal(r.liveWorkers, 2, 'a killed worker did not come back and stay');
  assert.equal(r.glError, 0);
  assert.deepEqual(consoleErrors, []);
});

test('sceneSelftest on the main thread: the fallback follows drops too', { skip, timeout: 1200000 }, async t => {
  consoleErrors.length = 0;
  await open(`${KIT}&workers=0&nolock`);
  const r = await browser.session.evaluate('sceneSelftest({ drops: 8, baked: false })');
  t.diagnostic(JSON.stringify(r));
  holdScene(r, { baked: false });
  assert.equal(r.mode, 'compatibility');
  assert.deepEqual(consoleErrors, []);
});

/* The real events: B, the keys, the wheel, the mouse, the picker. Waits count what
   the page did, not milliseconds. */
test('real input: B in the kit, Q E G - = 1-8 Tab, the wheel, drop, undo, redo, the picker', { skip, timeout: 300000 }, async () => {
  consoleErrors.length = 0;
  await open(`${KIT}&workers=2&nolock&ray=off`);
  const s = browser.session;
  const st = () => s.evaluate('__edit.state()');
  const key = async (code, { key: k = code, shift = false } = {}) => {
    const modifiers = shift ? 8 : 0;
    await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: k, modifiers, windowsVirtualKeyCode: 0 });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, modifiers });
  };
  const X = 430, Y = 60;
  const mouse = (type, button = 'left') => s.send('Input.dispatchMouseEvent', { type, x: X, y: Y, button, buttons: { none: 0, left: 1, right: 2, middle: 4 }[button], clickCount: 1 });
  const click = async button => { await mouse('mousePressed', button); await mouse('mouseReleased', button); };
  const until = (expr, label) => s.waitFor(expr, { timeout: 60000, label });
  await until(`window.__stream.resident > 0`, 'the kit to stream');
  const ids = await s.evaluate('__edit.children()');
  assert.equal(ids.length, 4);
  assert.deepEqual(await s.evaluate(`['editL', 'placeL'].map(id => document.getElementById(id).hidden)`), [false, false], 'the edit button and the picker should show in the kit');
  await s.evaluate('__edit.over(300.5, 300.5, 90.5)');
  await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: X, y: Y });
  await key('KeyB', { key: 'b' });
  await until(`__edit.state().on`, 'B to enter edit mode');
  const a = await st();
  assert.equal(a.kind, 'scene');
  assert.equal(a.entry, ids[0], 'the first shelf world should be the one to drop');
  assert.ok(a.aim?.drop && a.aim.ghost, `nothing to drop on from here: ${JSON.stringify(a.aim)}`);
  assert.ok(a.cross && a.bar, 'no crosshair or bar');
  // Turns, the snap, the scale.
  await key('KeyQ', { key: 'q' }); await until(`__edit.state().turn === 3`, 'Q to turn back');
  await key('KeyE', { key: 'e' }); await until(`__edit.state().turn === 0`, 'E to turn on');
  await key('KeyE', { key: 'e' }); await until(`__edit.state().turn === 1 && __edit.state().aim.drop.turn === 41`, 'E to a quarter turn (41)');
  await key('KeyG', { key: 'g' }); await until(`__edit.state().grid === 1`, 'G to the voxel snap');
  await key('KeyG', { key: 'g' }); await until(`__edit.state().grid === 16`, 'G back to 16');
  await key('Equal', { key: '=' }); await until(`__edit.state().scale === 1`, '= for ×2');
  await key('Minus', { key: '-' }); await until(`__edit.state().scale === 0`, '- for ×1');
  await s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: X, y: Y, deltaX: 0, deltaY: -120 });
  await until(`__edit.state().scale === 1`, 'the wheel up for ×2');
  await s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: X, y: Y, deltaX: 0, deltaY: 120 });
  await until(`__edit.state().scale === 0`, 'the wheel down for ×1');
  await key('Digit2', { key: '2' }); await until(`__edit.state().entry === ${JSON.stringify(ids[1])}`, '2 for the second shelf world');
  // Q and E turn here: they don't fly.
  const eye0 = await s.evaluate('__stream.eye');
  await key('Tab', { key: 'Tab' });
  await until(`/blocks in the kit/.test(__edit.state().bar)`, 'Tab to say blocks wait');
  assert.equal((await st()).kind, 'scene');
  // Drop, undo with the right button, redo and undo with the keys.
  await click('left');
  await until(`__edit.state().ops === 1`, 'a left click to drop');
  await until(`__edit.state().shownRoot === __edit.state().root`, 'the flip');
  const dropped = await st();
  assert.ok(dropped.exportDisabled && dropped.addDisabled, 'export stays on with a drop');
  assert.equal(dropped.last.kind, 'drop');
  assert.equal(dropped.held.length, 0, 'a drop shouldn\'t repeat');
  await click('right');
  await until(`__edit.state().ops === 0`, 'a right click to undo');
  await key('KeyZ', { key: 'Z', shift: true });
  await until(`__edit.state().ops === 1`, 'shift-Z to redo');
  await key('KeyZ', { key: 'z' });
  await until(`__edit.state().ops === 0 && __edit.state().canRedo`, 'Z to undo');
  assert.deepEqual(await s.evaluate('__stream.eye'), eye0, 'the eye moved: Q or E flew');
  // The picker in the panel.
  await s.evaluate(`(() => { const el = document.getElementById('placeWorld'); el.value = ${JSON.stringify(ids[2])}; el.dispatchEvent(new Event('change')); })()`);
  await until(`__edit.state().entry === ${JSON.stringify(ids[2])}`, 'the picker');
  await key('Escape', { key: 'Escape' });
  await until(`!__edit.state().on`, 'Esc to leave edit mode');
  await until(`!__edit.state().exportDisabled`, 'export back with every drop undone');
  assert.deepEqual(consoleErrors, []);
});
