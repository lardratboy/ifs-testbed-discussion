// occlusion-core: the skip decisions, by hand and in a simulated flight with
// a fake GPU (results land 1–3 frames late, in the order they were asked).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createOcclusion, nearEye, nearRadius, hiddenByTiles, DEPTH_MAX, OCCLUSION } from '../occlusion-core.js';

// One frame of the page's loop: results first, then every candidate.
function frameOf(occ, cands, answer){
  occ.begin();
  const out = new Map();
  for (const [key, owner] of cands){
    const c = occ.consider(key, owner);
    if (c.query){ occ.query(c.state); answer(c.state, key); }
    out.set(key, c);
  }
  occ.end();
  return out;
}

test('a chunk is drawn until a result says hidden, then skipped, and queried again', () => {
  const occ = createOcclusion({ revisit: 4 }), owner = {}, asked = [];
  let r = frameOf(occ, [['a', owner]], s => asked.push(s));
  assert.ok(r.get('a').draw && r.get('a').query);
  // In flight: drawn, not asked again.
  r = frameOf(occ, [['a', owner]], s => asked.push(s));
  assert.ok(r.get('a').draw && !r.get('a').query);
  assert.equal(asked.length, 1);
  assert.ok(occ.landed(asked.pop(), false));
  r = frameOf(occ, [['a', owner]], s => asked.push(s));
  assert.ok(!r.get('a').draw, 'hidden: skipped');
  assert.ok(r.get('a').query, 'hidden: asked again at once');
  assert.ok(occ.landed(asked.pop(), true));
  r = frameOf(occ, [['a', owner]], s => asked.push(s));
  assert.ok(r.get('a').draw);
  assert.equal(occ.stats.hidden, 0);
});

test('a visible chunk is asked again every `revisit` frames, staggered by arrival', () => {
  const occ = createOcclusion({ revisit: 4 }), owners = Array.from({ length: 8 }, () => ({}));
  const cands = owners.map((o, i) => ['k' + i, o]);
  // Every chunk asked once and found visible.
  frameOf(occ, cands, s => occ.landed(s, true));
  const asks = new Map(cands.map(([k]) => [k, []]));
  for (let f = 0; f < 16; f++){
    const r = frameOf(occ, cands, s => occ.landed(s, true));
    for (const [k, c] of r){ assert.ok(c.draw); if (c.query) asks.get(k).push(f); }
  }
  for (const [k, fs] of asks){
    assert.equal(fs.length, 4, `${k}: ${fs}`);
    for (let i = 1; i < fs.length; i++) assert.equal(fs[i] - fs[i - 1], 4);
  }
  // Staggered: the eight chunks spread over the four phases, two each.
  const phases = [...asks.values()].map(fs => fs[0] % 4).sort();
  assert.deepEqual(phases, [0, 0, 1, 1, 2, 2, 3, 3]);
});

test('a result belongs to its entry and its stay in the list', () => {
  const occ = createOcclusion({ revisit: 1 });
  const e1 = {}, e2 = {};
  let pending = null;
  frameOf(occ, [['a', e1]], s => { pending = s; });
  occ.landed(pending, false);
  assert.ok(!frameOf(occ, [['a', e1]], () => {}).get('a').draw);
  // A new entry for the same key (a job result replaced it): drawn.
  let old = null;
  const r = frameOf(occ, [['a', e2]], s => { old = s; });
  assert.ok(r.get('a').draw && r.get('a').query);
  // A frame out of the list: forgotten, drawn on return.
  frameOf(occ, [['a', e2]], () => {});
  occ.landed(old, false);
  assert.ok(!frameOf(occ, [['a', e2]], () => {}).get('a').draw);
  frameOf(occ, [], () => {});
  assert.equal(occ.size, 0);
  let back = null;
  assert.ok(frameOf(occ, [['a', e2]], s => { back = s; }).get('a').draw);
  // A result for a dropped state is ignored.
  frameOf(occ, [], () => {});
  assert.ok(!occ.landed(back, false));
  assert.equal(occ.stats.stale, 1);
  assert.ok(frameOf(occ, [['a', e2]], () => {}).get('a').draw);
});

test('a page frame without a render forgets every result', () => {
  const occ = createOcclusion({ revisit: 1 }), owner = {};
  const at = (tick, cands) => { occ.begin(tick); const out = cands.map(([k, o]) => occ.consider(k, o)); occ.end(); return out; };
  const [c] = at(0, [['a', owner]]);
  occ.query(c.state); occ.landed(c.state, false);
  assert.ok(!at(1, [['a', owner]])[0].draw, 'hidden, the next frame');
  assert.ok(!at(1, [['a', owner]])[0].draw, 'two renders in one frame (the bench) are no pause');
  assert.ok(!at(2, [['a', owner]])[0].draw);
  assert.ok(at(4, [['a', owner]])[0].draw, 'frame 3 rendered nothing: drawn');
  assert.equal(occ.stats.pauses, 1);
});

test('nearEye: the box within the near rectangle\'s corner distance', () => {
  const r = nearRadius(1, 2, Math.tan(0.45));
  assert.ok(Math.abs(r - Math.sqrt(1 + Math.tan(0.45) ** 2 * 5)) < 1e-12);
  assert.ok(nearEye([-4, -4, -4], 8, r), 'eye inside');
  assert.ok(nearEye([r * 0.99, -4, -4], 8, r), 'just inside the ball');
  assert.ok(!nearEye([r * 1.01, -4, -4], 8, r), 'just outside');
  // The nearest point, not a face: a corner diagonal.
  const c = r / Math.sqrt(3) * 1.01;
  assert.ok(!nearEye([c, c, c], 8, r));
  assert.ok(nearEye([-8 - c * 0.98, -8 - c * 0.98, -8 - c * 0.98], 8, r));
  // Every point of the near rectangle is within the radius.
  const t = Math.tan(0.45), a = 2;
  for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]])
    assert.ok(Math.hypot(1, x * t * a, y * t) <= r + 1e-12);
});

/* A flight. Chunks come and go from the list (culled, cut), get new
   entries (jobs), and are truly visible or hidden in runs. The fake GPU
   answers each query with the truth at the frame it was asked, 1 to 3
   frames later, in the order asked (a GPU finishes queries in order).
   Checked every frame:
     skip    only on a result for this entry, from its current stay, that
             said hidden, and the latest such result;
     fresh   the first frame of a stay or an entry is drawn;
     flight  at most one query in flight per chunk;
     late    a chunk truly visible for 2·LMAX frames running is drawn on
             the last of them (2·LMAX − 1 frames is the bound);
     useful  most of the frames a steady hidden chunk spends in the list,
             it's skipped (the culling does something). */
test('a simulated flight keeps every rule, frame by frame', () => {
  const LMAX = 3, K = 60, FRAMES = 3000;
  for (const revisit of [1, OCCLUSION.REVISIT, 7]){
    let seed = 12345 + revisit;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    const occ = createOcclusion({ revisit });
    const chunks = Array.from({ length: K }, (_, i) => ({ key: 'c' + i, owner: {}, listed: true, visible: rnd() < 0.5, runVisible: 0,
                                                          lastResult: null, stayStart: 0, steadyHidden: 0, steadySkipped: 0 }));
    const fifo = [];
    let violations = [], f = 0;
    const bad = m => { if (violations.length < 10) violations.push(`revisit ${revisit} frame ${f}: ${m}`); };
    for (f = 0; f < FRAMES; f++){
      // The GPU: what's due, in order.
      while (fifo.length && fifo[0].due <= f){
        const q = fifo.shift(), c = chunks[q.i];
        if (occ.landed(q.state, q.truth) && c.owner === q.owner) c.lastResult = q.truth;
      }
      // The world moves on.
      for (const c of chunks){
        if (rnd() < 0.08) c.visible = !c.visible;
        c.runVisible = c.visible ? c.runVisible + 1 : 0;
        if (rnd() < 0.01){ c.owner = {}; c.lastResult = null; c.stayStart = f; }
        const was = c.listed;
        if (rnd() < 0.02) c.listed = !c.listed;
        if (c.listed && !was){ c.lastResult = null; c.stayStart = f; }
      }
      occ.begin();
      for (const [i, c] of chunks.entries()){
        if (!c.listed) continue;
        const r = occ.consider(c.key, c.owner);
        if (!r.draw && c.lastResult !== false) bad(`${c.key} skipped on ${c.lastResult}`);
        if (f === c.stayStart && !r.draw) bad(`${c.key} skipped on its first frame`);
        if (r.query && r.state.pending) bad(`${c.key} asked twice`);
        if (c.runVisible >= 2 * LMAX && !r.draw) bad(`${c.key} visible ${c.runVisible} frames, still skipped`);
        if (r.query){
          occ.query(r.state);
          fifo.push({ i, state: r.state, owner: c.owner, truth: c.visible, due: f + 1 + Math.floor(rnd() * LMAX) });
        }
        if (f - c.stayStart > 4 * LMAX && !c.visible && c.runVisible === 0){
          c.steadyHidden++; if (!r.draw) c.steadySkipped++;
        }
      }
      occ.end();
      // A chunk off the list loses its stay, as the tracker drops it.
      for (const c of chunks) if (!c.listed) c.lastResult = null;
    }
    assert.deepEqual(violations, []);
    const hid = chunks.reduce((a, c) => a + c.steadyHidden, 0), skipped = chunks.reduce((a, c) => a + c.steadySkipped, 0);
    assert.ok(hid > 1000, `revisit ${revisit}: too few hidden frames (${hid})`);
    assert.ok(skipped / hid > 0.3, `revisit ${revisit}: skipped ${skipped} of ${hid} hidden frames`);
  }
});

/* hiddenByTiles against a per-pixel depth image. The camera is viewProj's
   (the viewer's projection, the eye at the origin looking down +z, so
   eye-relative boxes are world boxes). */
function camera(w, h, near, far){
  const f = 1 / Math.tan(0.45), a = w / h;
  // P · V with V turning +z forward into −z (x flipped to keep it right-handed), column-major.
  const P = [f / a, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];
  const V = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1];
  const M = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++){ let s = 0; for (let k = 0; k < 4; k++) s += P[k * 4 + r] * V[c * 4 + k]; M[c * 4 + r] = s; }
  return M;
}
const project = (M, p, w, h) => {
  const cw = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15];
  return [((M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12]) / cw * 0.5 + 0.5) * w,
          ((M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]) / cw * 0.5 + 0.5) * h,
          (M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]) / cw * 0.5 + 0.5, cw];
};
// Per-pixel depth of a wall (z = d) with a rectangular hole, as integers; and its tiles.
function wallImage(M, w, h, d, hole){
  const k = Math.round(project(M, [0, 0, d], w, h)[2] * DEPTH_MAX), px = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    px[y * w + x] = hole && x >= hole[0] && x < hole[1] && y >= hole[2] && y < hole[3] ? DEPTH_MAX : k;
  return px;
}
function tilesOf(px, w, h, tile){
  const tw = Math.ceil(w / tile), th = Math.ceil(h / tile), out = new Uint32Array(tw * th);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++){ const i = ((y / tile) | 0) * tw + ((x / tile) | 0); out[i] = Math.max(out[i], px[y * w + x]); }
  return out;
}

test('hiddenByTiles: behind a wall, in front of it, through a hole, across the near plane', () => {
  const w = 160, h = 120, near = 1, M = camera(w, h, near, 4000), opt = { w, h, tile: 16, near };
  const tiles = tilesOf(wallImage(M, w, h, 100), w, h, 16);
  assert.ok(hiddenByTiles(M, [-10, -10, 200, 20], tiles, opt), 'behind the wall');
  assert.ok(!hiddenByTiles(M, [-10, -10, 50, 20], tiles, opt), 'in front of it');
  assert.ok(!hiddenByTiles(M, [-10, -10, 95, 20], tiles, opt), 'through it');
  assert.ok(!hiddenByTiles(M, [-10, -10, 0.5, 20], tiles, opt), 'a corner nearer than the near plane');
  assert.ok(!hiddenByTiles(M, [-10, -10, -30, 20], tiles, opt), 'behind the eye');
  // Just behind the wall: hidden past the margin, not within it.
  assert.ok(hiddenByTiles(M, [-10, -10, 100.5, 20], tiles, opt));
  // A one-pixel hole lets its whole tile through.
  const holed = tilesOf(wallImage(M, w, h, 100, [80, 81, 60, 61]), w, h, 16);
  assert.ok(!hiddenByTiles(M, [-10, -10, 200, 20], holed, opt), 'the hole');
  assert.ok(hiddenByTiles(M, [-60, -40, 200, 20], holed, opt), 'away from the hole');
});

/* The promise, as a property: whenever a box is called hidden, every point
   of it projects behind the depth drawn at its pixel. Random walls with
   random holes, random boxes, points sampled inside each hidden box. */
test('hiddenByTiles never hides a point that would show', () => {
  const w = 96, h = 72, near = 0.5, M = camera(w, h, near, 2000);
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  let hidden = 0, shown = 0;
  for (let trial = 0; trial < 300; trial++){
    const d = 20 + rnd() * 200, x0 = (rnd() * w) | 0, y0 = (rnd() * h) | 0;
    const px = wallImage(M, w, h, d, rnd() < 0.7 ? [x0, x0 + 1 + ((rnd() * 20) | 0), y0, y0 + 1 + ((rnd() * 20) | 0)] : null);
    for (const tile of [8, 16]){
      const tiles = tilesOf(px, w, h, tile);
      for (let b = 0; b < 20; b++){
        const s = 1 + rnd() * 40, box = [(rnd() - 0.5) * 300, (rnd() - 0.5) * 200, rnd() * 400 - 20, s];
        if (!hiddenByTiles(M, box, tiles, { w, h, tile, near })){ shown++; continue; }
        hidden++;
        for (let k = 0; k < 64; k++){
          const p = [box[0] + rnd() * s, box[1] + rnd() * s, box[2] + rnd() * s], [sx, sy, sz, cw] = project(M, p, w, h);
          assert.ok(cw > near, 'a hidden box reaches the near plane');
          if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
          const drawn = px[((sy | 0) * w) + (sx | 0)];
          assert.ok(sz * DEPTH_MAX > drawn, `trial ${trial}: a point of a hidden box shows (${sz * DEPTH_MAX} vs ${drawn})`);
        }
      }
    }
  }
  assert.ok(hidden > 500 && shown > 500, `hidden ${hidden}, shown ${shown}`);
});

/* The same two under reversed Z (docs/depth-precision.md §7): viewProj's
   reversed z row, depth 1 at the near plane and 0 at the far one, no
   remapping, the tiles the least depth of their pixels as float32 (the
   depth target's own values), a cleared pixel 0. The page's copy of the
   matrix is the same arithmetic as camera()'s, with the z row swapped. */
function cameraReversed(w, h, near, far){
  const M = camera(w, h, near, far), f = 1 / Math.tan(0.45), a = w / h;
  const P = [f / a, 0, 0, 0, 0, f, 0, 0, 0, 0, near / (far - near), -1, 0, 0, far * near / (far - near), 0];
  const V = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1];
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++){ let s = 0; for (let k = 0; k < 4; k++) s += P[k * 4 + r] * V[c * 4 + k]; M[c * 4 + r] = s; }
  return M;
}
const depthReversed = (M, p) => {
  const cw = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15];
  return [(M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]) / cw, cw];
};
function wallImageReversed(M, w, h, d, hole){
  const z = Math.fround(depthReversed(M, [0, 0, d])[0]), px = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    px[y * w + x] = hole && x >= hole[0] && x < hole[1] && y >= hole[2] && y < hole[3] ? 0 : z;
  return px;
}
function tilesOfReversed(px, w, h, tile){
  const tw = Math.ceil(w / tile), th = Math.ceil(h / tile), out = new Float32Array(tw * th).fill(1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++){ const i = ((y / tile) | 0) * tw + ((x / tile) | 0); out[i] = Math.min(out[i], px[y * w + x]); }
  return out;
}

function reversedCases(hiddenByTiles){
  const w = 160, h = 120, near = 1, M = cameraReversed(w, h, near, 4000), opt = { w, h, tile: 16, near, reversed: true };
  const tiles = tilesOfReversed(wallImageReversed(M, w, h, 100), w, h, 16);
  assert.ok(hiddenByTiles(M, [-10, -10, 200, 20], tiles, opt), 'behind the wall');
  assert.ok(!hiddenByTiles(M, [-10, -10, 50, 20], tiles, opt), 'in front of it');
  assert.ok(!hiddenByTiles(M, [-10, -10, 95, 20], tiles, opt), 'through it');
  assert.ok(!hiddenByTiles(M, [-10, -10, 0.5, 20], tiles, opt), 'a corner nearer than the near plane');
  assert.ok(!hiddenByTiles(M, [-10, -10, -30, 20], tiles, opt), 'behind the eye');
  assert.ok(hiddenByTiles(M, [-10, -10, 100.5, 20], tiles, opt), 'just behind the wall');
  assert.ok(!hiddenByTiles(M, [-10, -10, 100.0001, 20], tiles, opt), 'within the margin');
  const holed = tilesOfReversed(wallImageReversed(M, w, h, 100, [80, 81, 60, 61]), w, h, 16);
  assert.ok(!hiddenByTiles(M, [-10, -10, 200, 20], holed, opt), 'the hole');
  assert.ok(hiddenByTiles(M, [-60, -40, 200, 20], holed, opt), 'away from the hole');
  // What the floats are for: a deep world's wall 10^8 off with the near plane at 0.05,
  // where 24 integer bits of today's mapping would put wall and box in one unit.
  const Mf = cameraReversed(w, h, 0.05, 4e9), far = tilesOfReversed(wallImageReversed(Mf, w, h, 1e8), w, h, 16), o = { ...opt, near: 0.05 };
  assert.ok(hiddenByTiles(Mf, [-1e6, -1e6, 1.01e8, 2e6], far, o), 'a box 1% behind a far wall');
  assert.ok(!hiddenByTiles(Mf, [-1e6, -1e6, 0.97e8, 2e6], far, o), 'a box just in front of it');
}
test('hiddenByTiles, reversed Z: behind a wall, in front of it, through a hole, across the near plane, and far out', () => reversedCases(hiddenByTiles));

function reversedProperty(hiddenByTiles){
  const w = 96, h = 72, near = 0.5, M = cameraReversed(w, h, near, 2000);
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  let hidden = 0, shown = 0;
  for (let trial = 0; trial < 300; trial++){
    const d = 20 + rnd() * 200, x0 = (rnd() * w) | 0, y0 = (rnd() * h) | 0;
    const px = wallImageReversed(M, w, h, d, rnd() < 0.7 ? [x0, x0 + 1 + ((rnd() * 20) | 0), y0, y0 + 1 + ((rnd() * 20) | 0)] : null);
    for (const tile of [8, 16]){
      const tiles = tilesOfReversed(px, w, h, tile);
      for (let b = 0; b < 20; b++){
        const s = 1 + rnd() * 40, box = [(rnd() - 0.5) * 300, (rnd() - 0.5) * 200, rnd() * 400 - 20, s];
        if (!hiddenByTiles(M, box, tiles, { w, h, tile, near, reversed: true })){ shown++; continue; }
        hidden++;
        for (let k = 0; k < 64; k++){
          const p = [box[0] + rnd() * s, box[1] + rnd() * s, box[2] + rnd() * s], [sx, sy] = project(M, p, w, h), [z, cw] = depthReversed(M, p);
          assert.ok(cw > near, 'a hidden box reaches the near plane');
          if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
          const drawn = px[((sy | 0) * w) + (sx | 0)];
          assert.ok(z < drawn, `trial ${trial}: a point of a hidden box shows (${z} vs ${drawn})`);
        }
      }
    }
  }
  assert.ok(hidden > 500 && shown > 500, `hidden ${hidden}, shown ${shown}`);
}
test('hiddenByTiles, reversed Z, never hides a point that would show', () => reversedProperty(hiddenByTiles));

// The reversed branch's mutants, each a copy of occlusion-core.js imported from a temporary folder.
const MUTANTS = [
  ['remapped: reversed depth taken as −1…1', 'sz = reversed ? nz : nz * 0.5 + 0.5', 'sz = nz * 0.5 + 0.5'],
  ['no margin', 'const zBox = zMax * (1 + margin);', 'const zBox = zMax;'],
  ['the far corner', 'const zBox = zMax * (1 + margin);', 'const zBox = zMin * (1 + margin);'],
];
test('every mutant of the reversed tiles is caught', async t => {
  const src = readFileSync(new URL('../occlusion-core.js', import.meta.url), 'utf8');
  const dir = mkdtempSync(join(tmpdir(), 'occlusion-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in occlusion-core.js`);
      const file = join(dir, `${k}.mjs`);
      writeFileSync(file, src.replace(from, to));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { reversedCases(M.hiddenByTiles); reversedProperty(M.hiddenByTiles); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
