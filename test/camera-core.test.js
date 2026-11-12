/* The mouse camera's decisions (camera-core.js, docs/camera.md), against
   promises stated without its arithmetic.

   - **The basis** is the page's: forward from yaw and pitch written out here,
     right and up orthonormal and right-handed, right level.
   - **Orbit** keeps the target, the radius, and turns a whole turn for a drag
     the view's height; out and back is the start; pitch stops at its ends.
   - **Pan** keeps the angles and moves the target's point on the page by
     exactly the drag, by a projection written here (the page's viewProj
     arithmetic, as scene.test.js's pageOf).
   - **Dolly** keeps the target and multiplies the radius, out and back is the
     start, a dolly in never comes nearer than the threshold, and nearer it moves
     the eye along the view, as far as the radius it gave up past the threshold.
   - **Easing** adds up to exactly what was asked, by any frame times.
   - **Gestures** by button, wheel units, and two fingers.

   Then mutants, the gizmo-core way: each a replaced string that must occur
   exactly once in camera-core.js, written to a temp file, imported, run through
   this suite, and caught. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as core from '../camera-core.js';

const rng = seed => () => (seed = (Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 2 ** 32;
const fail = m => { throw new Error(m); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = a => Math.hypot(a[0], a[1], a[2]), dist = (a, b) => len(sub(a, b));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const near = (a, b, tol, what) => { if (!(Math.abs(a - b) <= tol)) fail(`${what}: ${a} where ${b} (±${tol})`); };
// The page's projection (viewProj, screenOf), with its own forward: CSS pixels, or null behind the eye.
function pageOf(cam, p, W, H){
  const f = [Math.cos(cam.pitch) * Math.sin(cam.yaw), Math.sin(cam.pitch), Math.cos(cam.pitch) * Math.cos(cam.yaw)];
  const rr = cross(f, [0, 1, 0]), r = rr.map(v => v / len(rr)), u = cross(r, f), v = sub(p, cam.eye), d = dot(v, f), k = Math.tan(0.45);
  return d > 0 ? [(dot(v, r) / d / (k * W / H) + 1) / 2 * W, (1 - dot(v, u) / d / k) / 2 * H] : null;
}

function suite(C){
  const { orbit, pan, dolly, basisOf, forwardOf, targetOf, modeOf, wheelLog, addPending, easeStep, pinchOf, CAMERA } = C, q = rng(17);
  const uni = (a, b) => a + (b - a) * q();
  const camAt = () => ({ eye: [uni(-500, 1500), uni(-500, 1500), uni(-500, 1500)], yaw: uni(-7, 7), pitch: uni(-1.5, 1.5) });
  if (CAMERA.half !== 0.45 || CAMERA.pitchMax !== 1.55) fail(`the camera's half field of view ${CAMERA.half} and pitch stop ${CAMERA.pitchMax} aren't the page's 0.45 and 1.55`);
  if (CAMERA.wheel !== 0.001 || CAMERA.drag !== 0.005 || CAMERA.ease !== 8 || CAMERA.pendingMax !== 8) fail('the dolly\'s rates aren\'t sol-v4\'s (0.001 a wheel pixel, 0.005 a drag pixel, e^−8 a second, ±8)');
  // The basis.
  for (let n = 0; n < 500; n++){
    const yaw = uni(-7, 7), pitch = uni(-1.55, 1.55), { f, r, u } = basisOf(yaw, pitch);
    const want = [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)];
    if (dist(f, want) > 1e-12 || dist(forwardOf(yaw, pitch), want) > 1e-12) fail(`forward at yaw ${yaw}, pitch ${pitch}`);
    near(len(r), 1, 1e-12, 'right\'s length'); near(len(u), 1, 1e-12, 'up\'s length');
    near(dot(r, f), 0, 1e-12, 'right · forward'); near(dot(u, f), 0, 1e-12, 'up · forward'); near(dot(r, u), 0, 1e-12, 'right · up');
    near(r[1], 0, 0, 'right is level');
    if (u[1] <= 0) fail(`up points down at pitch ${pitch}`);
    // Right-handed as the page's: right × up is back toward the eye.
    if (dist(cross(r, u), f.map(v => -v)) > 1e-12) fail('right × up isn\'t −forward');
  }
  // Orbit.
  let clamped = 0, turned = 0;
  for (let n = 0; n < 2000; n++){
    // A third of them small drags from a level view, where the direction is checked.
    const small = n % 3 === 0, cam = small ? { ...camAt(), pitch: uni(-0.6, 0.6) } : camAt(), R = uni(0.5, 3000), H = uni(200, 1400);
    const dx = small ? uni(-0.15, 0.15) * H : uni(-900, 900), dy = small ? uni(-0.05, 0.05) * H : uni(-600, 600), T = targetOf(cam, R);
    const o = orbit(cam, R, dx, dy, H);
    if (dist(targetOf(o, R), T) > 1e-9 * (R + len(T))) fail(`an orbit moved the target by ${dist(targetOf(o, R), T)}`);
    near(dist(o.eye, T), R, 1e-9 * R, 'an orbit\'s radius');
    near(o.yaw, cam.yaw - dx * 2 * Math.PI / H, 1e-12, 'the yaw a drag gives');
    const p = cam.pitch - dy * 2 * Math.PI / H;
    if (p > 1.55 || p < -1.55){ clamped++; near(o.pitch, Math.sign(p) * 1.55, 0, 'a pitch past its end'); }
    else {
      near(o.pitch, p, 1e-12, 'the pitch a drag gives');
      const back = orbit(o, R, -dx, -dy, H);
      if (dist(back.eye, cam.eye) > 1e-8 * (R + len(cam.eye)) || Math.abs(back.yaw - cam.yaw) > 1e-12 || Math.abs(back.pitch - cam.pitch) > 1e-12) fail('an orbit out and back isn\'t the start');
    }
    // Drag right: what's nearer than the target goes right with the hand (the camera goes round to the left).
    if (Math.abs(dx) > 5 && Math.abs(dx) < 0.2 * H && Math.abs(cam.pitch) < 1 && Math.abs(o.pitch) < 1){
      const P = T.map((v, a) => v - 0.5 * R * forwardOf(cam.yaw, cam.pitch)[a]), a0 = pageOf(cam, P, 1000, 700), a1 = pageOf(o, P, 1000, 700);
      if (a0 && a1 && Math.sign(a1[0] - a0[0]) !== Math.sign(dx)) fail(`a drag ${dx > 0 ? 'right' : 'left'} took the near side the other way`);
      if (a0 && a1) turned++;
    }
  }
  if (clamped < 100 || turned < 100) fail(`only ${clamped} orbits reached the pitch's end, ${turned} were checked for their direction`);
  // Pan: the target's point follows the pointer exactly.
  for (let n = 0; n < 2000; n++){
    const cam = camAt(), R = uni(0.5, 3000), H = uni(200, 1400), W = H * uni(0.5, 2.5), dx = uni(-300, 300), dy = uni(-300, 300), T = targetOf(cam, R);
    const p = pan(cam, R, dx, dy, H), a = pageOf(cam, T, W, H), b = pageOf(p, T, W, H);
    if (p.yaw !== cam.yaw || p.pitch !== cam.pitch) fail('a pan turned the camera');
    near(b[0] - a[0], dx, 1e-6, 'a pan\'s x on the page'); near(b[1] - a[1], dy, 1e-6, 'a pan\'s y on the page');
    near(dot(sub(T, p.eye), forwardOf(cam.yaw, cam.pitch)), R, 1e-8 * R, 'a pan\'s depth');
  }
  // Dolly.
  let pushed = 0, outward = 0, capped = 0;
  for (let n = 0; n < 3000; n++){
    // A third of them near: radii of the threshold's size, where a dolly in pushes through.
    const cam = camAt(), th = uni(0.5, 64), R = n % 3 === 0 ? uni(0.2, 3) * th : uni(0.2, 3000), s = uni(-3, 3), maxRadius = n % 5 === 4 ? uni(1, 3) * Math.max(R, th) : Infinity;    // the page's most (8 worlds) is far past any threshold
    const r0 = Math.max(R, th), T = targetOf(cam, r0), d = dolly(cam, R, s, { threshold: th, maxRadius }), f = forwardOf(cam.yaw, cam.pitch);
    if (d.yaw !== cam.yaw || d.pitch !== cam.pitch) fail('a dolly turned the camera');
    // Along the view, only.
    const moved = sub(d.eye, cam.eye);
    if (len(cross(moved, f)) > 1e-9 * (len(moved) + 1) * (R + 1)) fail('a dolly moved the eye off the view');
    near(dist(targetOf(d, d.radius), d.eye), d.radius, 1e-9 * (d.radius + 1), 'the radius a dolly reports');
    if (d.radius < th - 1e-12) fail(`a dolly came to ${d.radius}, nearer than the threshold ${th}`);
    if (d.radius > maxRadius + 1e-9 * maxRadius) fail(`a dolly went to ${d.radius}, past ${maxRadius}`);
    const want = Math.min(maxRadius, r0 * Math.exp(s));
    if (want >= th){
      if (dist(targetOf(d, d.radius), T) > 1e-9 * (r0 + len(T))) fail('a dolly above the threshold moved the target');
      near(d.radius, want, 1e-9 * want, 'a dolly\'s radius');
      if (want === maxRadius && maxRadius < Infinity) capped++;
      if (s > 0) outward++;
      if (want === r0 * Math.exp(s)){
        const back = dolly(d, d.radius, -s, { threshold: th });
        if (r0 === R && dist(back.eye, cam.eye) > 1e-8 * (R + len(cam.eye))) fail('a dolly out and back isn\'t the start');
      }
    } else {
      pushed++;
      // Through: the eye goes on by what the radius gave up, and the target is pushed past.
      near(d.radius, th, 1e-12, 'a pushed dolly\'s radius');
      near(dot(moved, f), r0 - want, 1e-9 * (r0 + 1), 'how far a pushed dolly goes');
    }
  }
  if (pushed < 300 || outward < 300 || capped < 50) fail(`the dolly's sample: ${pushed} pushed through, ${outward} out, ${capped} at the most`);
  // A radius below the threshold counts as the threshold: a dolly in still goes the threshold's way.
  { const cam = { eye: [0, 0, 0], yaw: 0, pitch: 0 }, d = dolly(cam, 0.01, -0.1, { threshold: 10 });
    near(d.eye[2], 10 * (1 - Math.exp(-0.1)), 1e-12, 'a dolly from a radius under the threshold'); }
  // Easing: any frame times, and the steps add up to what was asked.
  for (let n = 0; n < 400; n++){
    let want = 0, pending = 0, done = 0, frames = 0;
    for (let k = 0; k < 1 + (n % 6); k++){ const s = uni(-2, 2); want = Math.max(-8, Math.min(8, want + s)); pending = addPending(pending, s); }
    near(pending, want, 1e-12, 'what\'s waiting');
    for (; pending !== 0 && frames < 2000; frames++){
      const dt = uni(1, 40), step = easeStep(pending, dt);
      if (Math.sign(step) !== Math.sign(pending) || Math.abs(step) > Math.abs(pending)) fail(`a step of ${step} with ${pending} waiting`);
      if (Math.abs(pending - step) >= 1e-5) near(step, pending * (1 - Math.exp(-8 * dt / 1000)), 1e-15, 'a frame\'s share');
      pending -= step; done += step;
    }
    if (pending !== 0) fail(`after ${frames} frames ${pending} is still waiting`);
    near(done, want, 1e-12, 'the steps\' sum');
  }
  if (easeStep(0, 16) !== 0 || addPending(0.5, NaN) !== 0.5 || addPending(7, 3) !== 8 || addPending(-7, -3) !== -8) fail('easing\'s edges');
  // Gestures.
  const modes = [[0, false, 'orbit'], [0, true, 'pan'], [2, false, 'pan'], [2, true, 'pan'], [1, false, 'dolly'], [1, true, 'dolly'], [3, false, null], [4, false, null]];
  for (const [b, sh, m] of modes) if (modeOf(b, sh) !== m) fail(`button ${b}${sh ? ' with shift' : ''} is ${modeOf(b, sh)}, not ${m}`);
  near(wheelLog(100, 0, 700), 0.1, 1e-15, 'a wheel of 100 pixels'); near(wheelLog(3, 1, 700), 0.048, 1e-15, 'three lines'); near(wheelLog(1, 2, 700), 0.7, 1e-15, 'a page');
  { const p = pinchOf({ x: 10, y: 20, distance: 100 }, { x: 13, y: 16, distance: 200 });
    near(p.log, Math.log(0.5), 1e-15, 'fingers apart'); near(p.dx, 3, 0, 'the middle\'s x'); near(p.dy, -4, 0, 'the middle\'s y');
    if (pinchOf({ x: 0, y: 0, distance: 0 }, { x: 0, y: 0, distance: 5 }).log !== 0) fail('fingers from one point'); }
}

test('the camera orbits, pans and dollies as sol-v4\'s, about a target that stays put', () => suite(core));

const MUTANTS = [
  ['wrong: a drag right orbits right', 'const yaw = cam.yaw - dx * speed,', 'const yaw = cam.yaw + dx * speed,'],
  ['speed: a turn for the width', 'const speed = CAMERA.turn / Math.max(height, 1)', 'const speed = CAMERA.turn / Math.max(1.6 * height, 1)'],
  ['about: orbit about the eye', 'return { eye: [0, 1, 2].map(a => target[a] - radius * f[a]), yaw, pitch };', 'return { eye: cam.eye.slice(), yaw, pitch };'],
  ['upside: pitch the other way', 'pitch = clampPitch(cam.pitch - dy * speed)', 'pitch = clampPitch(cam.pitch + dy * speed)'],
  ['loose: no pitch stop', 'const clampPitch = p => Math.max(-CAMERA.pitchMax, Math.min(CAMERA.pitchMax, p));', 'const clampPitch = p => p;'],
  ['fov: pan for sol-v4\'s field of view', 'k = 2 * radius * Math.tan(CAMERA.half) / Math.max(height, 1);', 'k = 2 * radius / (1.8 * Math.max(height, 1));'],
  ['drag: a pan that pushes', 'cam.eye[a] + k * (-dx * r[a] + dy * u[a])', 'cam.eye[a] + k * (dx * r[a] + dy * u[a])'],
  ['lift: a pan up the world, not the view', 'cam.eye[a] + k * (-dx * r[a] + dy * u[a])', 'cam.eye[a] + k * (-dx * r[a] + dy * [0, 1, 0][a])'],
  ['stop: a dolly that stops at the threshold', 'for (let a = 0; a < 3; a++) target[a] += f[a] * (threshold - next);', ';'],
  ['crawl: a radius under the threshold is used', 'r0 = Math.max(radius, threshold);', 'r0 = radius;'],
  ['through: no threshold', 'if (next < threshold){', 'if (false){'],
  ['far: no most', 'let next = Math.min(maxRadius, r0 * Math.exp(s));', 'let next = r0 * Math.exp(s);'],
  ['wheel: lines as pixels', 'const unit = deltaMode === 1 ? 16 :', 'const unit = deltaMode === 1 ? 1 :'],
  ['ease: never quite there', 'return Math.abs(pending - step) < 1e-5 ? pending : step;', 'return step;'],
  ['rate: eased per frame, not per second', 'pending * (1 - Math.exp(-CAMERA.ease * dtMs / 1000));', 'pending * (1 - Math.exp(-CAMERA.ease / 60));'],
  ['cap: no most for what waits', 'Math.max(-CAMERA.pendingMax, Math.min(CAMERA.pendingMax, pending + s))', 'pending + s'],
  ['shift: shift and left orbits', "if (button === 2 || (button === 0 && shift)) return 'pan';", "if (button === 2) return 'pan';"],
  ['middle: the middle pans', "if (button === 1) return 'dolly';", "if (button === 1) return 'pan';"],
  ['pinch: fingers apart go out', 'Math.log(before.distance / after.distance)', 'Math.log(after.distance / before.distance)'],
  ['right: the basis\'s right is left', 'const r = [-f[2] / rl, 0, f[0] / rl];', 'const r = [f[2] / rl, 0, -f[0] / rl];'],
];
test('every mutant of the camera is caught', async t => {
  const src = readFileSync(new URL('../camera-core.js', import.meta.url), 'utf8');
  const dir = mkdtempSync(join(tmpdir(), 'camera-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in camera-core.js`);
      const file = join(dir, `${k}-${name.split(':')[0]}.mjs`);
      writeFileSync(file, src.replace(from, to));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { suite(M); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
