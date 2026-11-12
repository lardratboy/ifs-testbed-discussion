/* The mouse camera in stream-viewer.html, by real input (docs/camera.md).

   Sol-v4's camera: left drag orbits, right drag (or shift and left) pans, middle
   drag and the wheel dolly, eased, with push-through, and two fingers pinch and
   pan. Every gesture here is sent through DevTools as the browser would send it,
   and the page's camera after it must be **the state camera-core.js gives in this
   file**, from the page's camera before it: so the page's wiring is held (which
   button is which, which height, what's eased, what's kept), not the core again.

   The target is what the middle of the view is on: the radius the page picks must
   be the raster's own distance at the middle pixel (an odd-sized frame), which the
   GPU drew and the page's pick never saw. After WASD moves the eye it must be
   picked again. The wheel through the ground must come out the other side.
   Edit mode's world tool uses the same camera off its handles; the block tool,
   under the pointer lock, keeps its first-person look and isn't here.

   Then mutants of the page's wiring (CAMERA_MUTANTS), each a copy of the page that
   must fail the run. STREAM_PAGE picks the page. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';
import * as camera from '../../camera-core.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.STREAM_PAGE || 'stream-viewer.html';
const QUERY = 'world=shape:hills&depth=9&workers=2&nolock&ray=off';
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

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a}, want ${b} (±${tol})`);
function same(got, want, what, rel = 1e-9){
  const R = Math.max(1, Math.hypot(...want.eye));
  for (let a = 0; a < 3; a++) near(got.eye[a], want.eye[a], rel * R + 1e-9, `${what}: the eye's ${'xyz'[a]}`);
  near(got.yaw, want.yaw, 1e-12, `${what}: the yaw`);
  near(got.pitch, want.pitch, 1e-12, `${what}: the pitch`);
}

async function cameraInput(s, { wait = 60000 } = {}){
  const st = () => s.evaluate('__camera.state()');
  const until = async (expr, label) => {
    try { return await s.waitFor(expr, { timeout: wait, label }); }
    catch (e){ throw new Error(`${e.message}; camera ${JSON.stringify(await st())}`); }
  };
  const settled = label => until(`window.__stream.cut && window.__stream.missing === 0 && window.__stream.pending === 0 && window.__stream.holes === 0`, label);
  const buttons = { none: 0, left: 1, right: 2, middle: 4 };
  const mouse = (type, [x, y], button = 'none', modifiers = 0) => s.send('Input.dispatchMouseEvent', { type, x, y, button, buttons: buttons[button], clickCount: type === 'mouseMoved' ? 0 : 1, modifiers });
  // A drag of (dx, dy) in four moves: the page must add them up.
  const drag = async (from, [dx, dy], button, modifiers = 0) => {
    await mouse('mouseMoved', from);
    await mouse('mousePressed', from, button, modifiers);
    for (let i = 1; i <= 4; i++) await mouse('mouseMoved', [from[0] + dx * i / 4, from[1] + dy * i / 4], button, modifiers);
    await mouse('mouseReleased', [from[0] + dx, from[1] + dy], button, modifiers);
  };
  const wheel = async (deltaY, modifiers = 0) => s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 240, y: 180, deltaX: 0, deltaY, modifiers });
  const glided = label => until(`__camera.state().pending === 0`, label);
  const at = [240, 180];

  await until(`window.__stream.resident > 0`, 'hills to stream');
  // 140 over the hills, looking down and along: the ground about 235 off along the view.
  const OVER = `(() => { __edit.over(256.5, 200.5, 140, 0.3, -0.6); return true; })()`;
  await s.evaluate(OVER);
  await settled('the view to settle');
  const view = await st(), centre = await s.evaluate('__camera.centre()');
  assert.ok(centre > 50 && centre < 400, `the middle of the view should be on the ground, ${centre} off`);
  const H = view.height;

  // Left: orbit about the ground in the middle of the view. The radius is the raster's distance there.
  const s0 = await st();
  await drag(at, [64, 24], 'left');
  const s1 = await st();
  near(s1.radius, centre, 0.75, 'the target\'s distance against the raster\'s at the middle pixel');
  same(s1, camera.orbit(s0, s1.radius, 64, 24, H), 'a left drag');
  assert.ok(s1.held, 'the page let go of its target');
  // A left click that doesn't move changes nothing.
  await mouse('mousePressed', at, 'left'); await mouse('mouseReleased', at, 'left');
  same(await st(), s1, 'a click', 0);
  // Right: pan, the target's point under the pointer.
  await drag(at, [-40, 30], 'right');
  const s2 = await st();
  same(s2, camera.pan(s1, s1.radius, -40, 30, H), 'a right drag');
  near(s2.radius, s1.radius, 0, 'a pan\'s radius');
  // Shift and left: pan too.
  await drag(at, [36, -18], 'left', 8);
  const s3 = await st();
  same(s3, camera.pan(s2, s2.radius, 36, -18, H), 'a shift-left drag');
  // Middle: dolly, eased; up is out. 40 px down is e^−0.2, far from the threshold.
  await drag(at, [0, 40], 'middle');
  await glided('the middle drag\'s dolly to glide in');
  const s4 = await st(), d4 = camera.dolly(s3, s3.radius, -0.2, { threshold: s3.threshold });
  same(s4, d4, 'a middle drag', 1e-7);
  near(s4.radius, s3.radius * Math.exp(-0.2), 1e-7 * s3.radius, 'a middle drag\'s radius');
  // The wheel: 150 px out, then 150 and 50 back in.
  await wheel(150);
  await glided('the wheel out');
  const s5 = await st();
  same(s5, camera.dolly(s4, s4.radius, 0.15, { threshold: s4.threshold }), 'the wheel out', 1e-7);
  await wheel(-150); await wheel(-50);
  await glided('the wheel in');
  const s6 = await st();
  same(s6, camera.dolly(s5, s5.radius, -0.2, { threshold: s5.threshold }), 'the wheel in', 1e-7);
  // Alt and the wheel: the fly speed, and the camera stays.
  await wheel(-300, 1);
  const s7 = await st();
  near(s7.speed, s6.speed * Math.exp(0.6), 1e-9, 'alt-wheel\'s speed');
  same(s7, s6, 'alt-wheel', 0);
  // A right click on the canvas has no menu: right drags pan.
  assert.equal(await s.evaluate(`document.querySelector('canvas').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`), false, 'the browser\'s menu on a right click');

  // WASD moves the eye: the next gesture picks its target again.
  await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyD', key: 'd', windowsVirtualKeyCode: 0 });
  await until(`Math.hypot(...__camera.state().eye.map((v, i) => v - ${JSON.stringify(s7.eye)}[i])) > 20`, 'D to fly');
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyD', key: 'd' });
  assert.equal((await st()).held, false, 'the target outlived a move by the keys');
  await settled('the view to settle after flying');
  const centre2 = await s.evaluate('__camera.centre()'), s8 = await st();
  await drag(at, [-30, 0], 'left');
  const s9 = await st();
  near(s9.radius, centre2, 0.75, 'the target picked again after WASD');
  same(s9, camera.orbit(s8, s9.radius, -30, 0, H), 'a left drag after flying');

  // Through the ground: the wheel all the way in comes out under it.
  const f = camera.forwardOf(s9.yaw, s9.pitch), R9 = s9.radius;
  for (let i = 0; i < 10; i++) await wheel(-1000);
  await glided('the wheel through the ground');
  const s10 = await st(), went = [0, 1, 2].reduce((a, k) => a + (s10.eye[k] - s9.eye[k]) * f[k], 0);
  assert.ok(went > R9 + 100, `the wheel went ${went.toFixed(1)} along the view, where the ground was ${R9.toFixed(1)} off: it should go through, a hundred voxels or more past`);
  assert.ok(Math.abs(s10.yaw - s9.yaw) < 1e-12 && Math.abs(s10.pitch - s9.pitch) < 1e-12, 'the wheel turned the camera');
  near(s10.radius, s9.threshold, 1e-9 * s9.threshold, 'pushed through, the radius rests at the threshold');

  // Two fingers apart: in, about their middle (which doesn't move), from a target picked again.
  await wheel(300, 1);    // alt-wheel back to speed ×1, so the threshold is under where the pinch goes
  await s.evaluate(OVER);
  await settled('the view to settle for the pinch');
  const centre3 = await s.evaluate('__camera.centre()'), t0 = await st();
  const touch = (type, pts) => s.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  await touch('touchStart', [[200, 180], [280, 180]]);
  for (const k of [1, 2, 3, 4]) await touch('touchMove', [[200 - 5 * k, 180], [280 + 5 * k, 180]]);
  await touch('touchEnd', []);
  await glided('the pinch to glide');
  const t1 = await st();
  near(t1.yaw, t0.yaw, 1e-12, 'a pinch\'s yaw'); near(t1.pitch, t0.pitch, 1e-12, 'a pinch\'s pitch');
  // 80 px apart to 120: two thirds of the radius. The middle's pans add to nothing but a float's worth.
  assert.ok(t0.threshold < centre3 / 2, `the threshold ${t0.threshold} would stop the pinch`);
  near(t1.radius, centre3 * 2 / 3, 0.5, 'a pinch apart to 1.5 times the spread, about the target picked again');
  near(Math.hypot(...t1.eye.map((v, i) => v - t0.eye[i])), centre3 - t1.radius, 0.5, 'how far a pinch went');
  assert.equal(t1.pointers, 0, 'a finger is still held');

  // Edit mode's world tool, off its handles: the same camera. Middle is a dolly and opens nothing,
  // with worlds on the shelf a left click would open a box for.
  assert.equal((await s.evaluate('__edit.children()')).length, 4);
  await s.evaluate(OVER);
  await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyB', key: 'b', windowsVirtualKeyCode: 0 });
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyB', key: 'b' });
  await until(`__edit.state().on && __edit.state().kind === 'scene'`, 'B for the world tool');
  const e0 = await st();
  await drag(at, [-40, 30], 'right');
  const e1 = await st();
  same(e1, camera.pan(e0, e1.radius, -40, 30, H), 'a right drag in the world tool');
  await drag(at, [0, -40], 'middle');
  await glided('the world tool\'s middle drag');
  const e2 = await st();
  same(e2, camera.dolly(e1, e1.radius, 0.2, { threshold: e1.threshold }), 'a middle drag in the world tool', 1e-7);
  await mouse('mousePressed', at, 'middle'); await mouse('mouseReleased', at, 'middle');
  const e3 = await s.evaluate('__edit.state()');
  assert.ok(e3.aim?.drop, `a left click here would open a box: ${JSON.stringify(e3.aim)}`);
  assert.ok(!e3.box && e3.ops === 0, 'a middle click in the world tool opened a box or dropped');
  await drag(at, [50, 0], 'left');
  same(await st(), camera.orbit(e2, e2.radius, 50, 0, H), 'a left drag off the box in the world tool');
  await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 0 });
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Escape', key: 'Escape' });
  await until(`!__edit.state().on`, 'Esc to leave edit mode');
}

test('the mouse camera is sol-v4\'s: orbit, pan, dolly, the wheel through the ground, two fingers, and in the world tool', { skip, timeout: 300000 }, async () => {
  consoleErrors.length = 0;
  const s = browser.session;
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?${QUERY}` });
  await s.waitFor(`!!window.__stream && !!window.__camera && window.__stream.world?.id === 'shape:hills'`, { timeout: 120000, label: 'the viewer to boot' });
  await cameraInput(s);
  assert.deepEqual(consoleErrors, []);
});

/* Each mutant is one string of the page replaced (its text must occur exactly once),
   written beside it as mutant-camera-<k>.html (gitignored) and removed after. */
const CAMERA_MUTANTS = [
  ['a right drag orbits', "camera.modeOf(e.button, e.shiftKey);", "camera.modeOf(e.button === 2 ? 0 : e.button, e.shiftKey);"],
  ['the target kept after the keys moved the eye', 'if (orbitCam.radius !== null && orbitCam.seen === camKey()) return orbitCam.radius;', 'if (orbitCam.radius !== null) return orbitCam.radius;'],
  ['the wheel is still the speed', 'else dollyBy(camera.wheelLog(e.deltaY, e.deltaMode, innerHeight));', 'else setSpeed(cam.speedMul * Math.exp(-e.deltaY * 0.002));'],
  ['the wheel never glides', '  cameraEase(dt);\n', '\n'],
  ['the threshold measured as the eye goes', 'const pushThreshold = () => 0.5 * orbitCam.scale * cam.speedMul;', 'const pushThreshold = () => 0.5 * flySpeed();'],
  ['a pan by the page\'s width', 'camTo(camera.pan(cam, R, dx, dy, innerHeight));', 'camTo(camera.pan(cam, R, dx, dy, innerWidth));'],
  ['the browser\'s menu on a right click', "canvas.addEventListener('contextmenu', e => e.preventDefault());", "canvas.addEventListener('contextmenu', e => { if (edit.on) e.preventDefault(); });"],
  ['the world tool\'s drags all orbit', 'else cameraBy(p.look, e.clientX - p.lx, e.clientY - p.ly);', "else cameraBy('orbit', e.clientX - p.lx, e.clientY - p.ly);"],
  ['a middle click in the world tool opens a box', "else if (p.button === 'left' && !p.grab) sceneClick(p.shift);", 'else if (!p.grab) sceneClick(p.shift);'],
  ['two fingers pan apart', 'if (before && after){ const g = camera.pinchOf(before, after); dollyBy(g.log);', 'if (before && after){ const g = camera.pinchOf(before, after); dollyBy(-g.log);'],
  ['the target picked under the pointer\'s first press, not the view', 'pick(W.store, W.edit ? W.edit.log.root : W.root, W.D, cam.eye, fwd())', 'pick(W.store, W.edit ? W.edit.log.root : W.root, W.D, cam.eye, pointerRay([innerWidth / 3, innerHeight / 3]).d)'],
];
test('the camera test catches every mutant of the page\'s wiring', { skip, timeout: 900000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of CAMERA_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-camera-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      await s.send('Page.navigate', { url: `${server.origin}/${file}?${QUERY}` });
      await s.waitFor(`!!window.__stream && !!window.__camera && window.__stream.world?.id === 'shape:hills'`, { timeout: 120000, label: `mutant ${name} to boot` });
      let caught = null;
      try { await cameraInput(s, { wait: 8000 }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});
