/* The placement box's decisions (gizmo-core.js; docs/gizmo-plan.md §5.1 and §6,
   docs/gizmo-log.md), against its promises stated without its arithmetic.

   The boxes are real children's: three 32³ worlds with lopsided content (odd
   sizes, even sizes, off their cubes' centres), and ctx.boxOf is scene-core's
   childFrame, as in the page. Beside it runs a dense oracle that shares only
   scatter-core's rotateOcc with anything: the turned occupancy's bounds by a
   scan, scaled by its own floor and ceil.

   - **The tables.** A quarter turn about each axis is the right-handed one, by a
     rotation written out here; the three reach 24 turns, and a mirror the other
     24. upTo sends the child's up to the face's normal and is a rotation.
   - **A state's box** is the dense oracle's box at the state's placement, its
     centre on the pivot or half a voxel above it, and a bake of that placement
     into an empty world fills exactly that box (scene-core's contentBox).
   - **Turns** keep the pivot, compose in the world's frame (not the child's), and
     four quarters are the state you started with, exactly.
   - **Mirrors** keep the box and flip the world axis they name.
   - **Scales** keep the faces the anchor names, stop at the range's ends, and
     come back.
   - **Every answer** still has a voxel's width in the world on every axis, and
     the scene log takes it.
   - **Handles**: a length in pixels is that many pixels at the handle's depth;
     an arrow unless the face across from it looks at the eye, and never end on, corners unless
     hidden behind the box, all three rings from any side; far to near.
   - **hitHandle** against a dense sample of each handle's own shape, the nearest
     handle first, a handle before the body.
   - **Drags.** An arrow's answer is, of every step of the grid still in the
     world, the one that puts the grabbed point nearest the pointer's ray (a brute
     force over all of them); a ring's is how far along its tangent the pointer went,
     as an arc of the ring, to the nearest quarter, edge on too;
     a corner's the ratio along the diagonal to the nearest power of two, the
     opposite corner kept. Out and back is the start. A ray that can't say (behind
     the eye, parallel) is the start.
   - **The keys** mean what they look like from any heading.
   - **The marks** are on the faces the child's underside and front are on, and a
     mirror puts the flag on the other side.
   - **The preview** (plan step 3): previewLod's cells are at most `cells` across,
     never smaller than a parent voxel, and no finer than those two need. Every
     cell expandChunk keeps at that lod, through previewMap and stamped into a
     dense D = 7 world, is the bake of the same placement **by root id** when the
     cells are parent voxels (lod = −scale, or lod 0 at scale ≥ 0), and holds the
     bake when they're coarser. `mirrored` is the turn not being one of the 24.
   - **The preview's detail** (gizmo-log §11): previewPlan against a plan written
     out here as a filter and a minimum (the coarse lod first; at rest the finest
     complete lod down to the bake's or the keys', and the next finer one asked
     for unless four times the last passes the budget; moving, nothing made and
     nothing drawn over the moving budget but the coarse lod). Then it's run:
     from the coarse lod alone, making what it asks for ends at the bake's own
     lod, one lod a step, or held by the budget and nowhere else. The keys step
     the rest one lod and come back to "all the way".

   Then the mutants, the scene-core way: each a replaced string that must occur
   exactly once in gizmo-core.js, written to a temp file, imported, run through
   this suite, and caught. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as core from '../gizmo-core.js';
import { createStore, createCounts, applyG, EMPTY } from '../dag-core.js';
import { expandChunk } from '../chunk-core.js';
import { childFrame, createSceneLog, bakeScene, contentBox } from '../scene-core.js';
import { rotateOcc, PROPER } from '../scatter-core.js';

const rng = seed => () => (seed = (Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 2 ** 32;
const R = 32, DC = 5, SIDE = 256, DP = 8, SCALES = [-2, 2];
const fail = m => { throw new Error(m); };

/* ---- the children, and the dense oracle for their boxes ---------------------- */
function child(name, solid){
  const occ = new Uint8Array(R ** 3);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) if (solid(x, y, z)) occ[x + R * (y + R * z)] = 1;
  const store = createStore();
  return { name, occ, store, root: store.fromDense(occ, R).root, D: DC, boxes: new Map(), dense: new Map() };
}
let KIDS = null;
const kids = () => KIDS ||= [
  // 19 × 23 × 7, every size odd: an L.
  child('ell', (x, y, z) => z >= 5 && z < 12 && ((x >= 3 && x < 14 && y >= 2 && y < 25) || (x >= 14 && x < 22 && y >= 2 && y < 7))),
  // 24 × 9 × 11: a slab with a nub at one end.
  child('slab', (x, y, z) => (x >= 4 && x < 28 && y < 5 && z >= 10 && z < 21) || (x >= 4 && x < 9 && y < 9 && z >= 10 && z < 14)),
  // 12 × 30 × 16, every size even, a notch out of one edge.
  child('post', (x, y, z) => x >= 6 && x < 18 && y >= 1 && y < 31 && z >= 8 && z < 24 && !(x >= 12 && z >= 16 && y >= 10 && y < 20)),
];
// The turned, scaled content's box with the cube's corner at 0, by a scan.
function denseBox(kid, turn, scale){
  const key = `${turn}|${scale}`;
  let b = kid.dense.get(key);
  if (b) return b;
  const occ = rotateOcc(kid.occ, R, turn), lo = [R, R, R], hi = [0, 0, 0];
  for (let z = 0, i = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, i++) if (occ[i]){
    const v = [x, y, z];
    for (let a = 0; a < 3; a++){ lo[a] = Math.min(lo[a], v[a]); hi[a] = Math.max(hi[a], v[a] + 1); }
  }
  const k = 2 ** Math.abs(scale);
  b = scale >= 0 ? { lo: lo.map(v => v * k), hi: hi.map(v => v * k) } : { lo: lo.map(v => Math.floor(v / k)), hi: hi.map(v => Math.ceil(v / k)) };
  kid.dense.set(key, b);
  return b;
}
function ctxOf(kid, grid = 1){
  return { side: SIDE, scales: SCALES, grid, boxOf(turn, scale){
    const key = `${turn}|${scale}`;
    let b = kid.boxes.get(key);
    if (!b){ const f = childFrame({ world: kid, at: [0, 0, 0], turn, scale }); kid.boxes.set(key, b = { lo: f.lo, hi: f.hi }); }
    return b;
  } };
}

/* ---- arithmetic of this file's own -------------------------------------------- */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(a[0], a[1], a[2]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = len(a); return [a[0] / l, a[1] / l, a[2] / l]; };
const E = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
// A quarter turn about an axis, counter-clockwise seen from its positive end.
const rot = (v, a) => a === 0 ? [v[0], -v[2], v[1]] : a === 1 ? [v[2], v[1], -v[0]] : [-v[1], v[0], v[2]];
const rotN = (v, a, n) => { for (let q = ((n % 4) + 4) % 4; q > 0; q--) v = rot(v, a); return v; };
const eq3 = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
// An element by what it does to (1, 2, 3): no two do the same.
const PROBE = [1, 2, 3];
const img = e => applyG(PROBE, e).map(v => v + 0);
// Two lines P1 + t·d1 and P2 + s·d2 by cross products: [t, s], or null if they're parallel.
function lines(P1, d1, P2, d2){
  const n = cross(d1, d2), nn = dot(n, n), w = sub(P2, P1);
  if (nn < 1e-12 * dot(d1, d1) * dot(d2, d2)) return null;
  return [dot(cross(w, d2), n) / nn, dot(cross(w, d1), n) / nn];
}
const pointLine = (p, o, d) => len(cross(sub(p, o), d)) / len(d);
// A point to a ray with its far end open.
const pointRay = (p, o, d) => { const s = Math.max(0, dot(sub(p, o), d) / dot(d, d)); return len(sub(p, add(o, d, s))); };

function gizmoSuite(G){
  const { QUARTER, MIRROR, upTo, openTurn, closeTurn, frameOf, placementOf, boxAt, fromPlacement, settle, sameState,
          moveBy, turned, mirrored, turnAbout, mirrorAcross, scaleBy, viewAxes, viewTurn, handlesOf, hitHandle, startDrag, dragTo, marksOf, clipSegments, HANDLE } = G;
  const K = kids(), q = rng(41);
  const int = (a, b) => a + Math.floor(q() * (b - a + 1));
  const proper = new Set(PROPER);

  /* -- the tables -- */
  for (let a = 0; a < 3; a++){
    if (!eq3(img(QUARTER[a]), rot(PROBE, a))) fail(`QUARTER[${a}] = ${QUARTER[a]} isn't a quarter turn about ${'xyz'[a]}, counter-clockwise from its positive end`);
    const flipped = PROBE.slice(); flipped[a] = -flipped[a];
    if (!eq3(img(MIRROR[a]), flipped)) fail(`MIRROR[${a}] = ${MIRROR[a]} doesn't flip ${'xyz'[a]} alone`);
  }
  for (let a = 0; a < 3; a++) for (const sign of [-1, 1]){
    const e = upTo(a, sign), want = E[a].map(v => v * sign);
    if (!proper.has(e)) fail(`upTo(${a}, ${sign}) = ${e} is a mirror`);
    if (!eq3(applyG([0, 1, 0], e).map(v => v + 0), want)) fail(`upTo(${a}, ${sign}) = ${e} doesn't send the child's up to the normal`);
    for (let T = 0; T < 48; T++){
      const o = openTurn(T, { axis: a, normal: sign }, true);
      if (closeTurn(o, e) !== T) fail(`closeTurn(openTurn(${T})) on face ${a}, ${sign} isn't ${T}`);
      // A turn that keeps up (a spin, with or without a mirror across the floor) opens with its up on the normal.
      if (eq3(applyG([0, 1, 0], T).map(v => v + 0), [0, 1, 0]) && !eq3(applyG([0, 1, 0], o).map(v => v + 0), want)) fail(`openTurn(${T}) on face ${a}, ${sign}: the child's up isn't the normal`);
      if (openTurn(T, { axis: a, normal: sign }, false) !== T || openTurn(T, null, true) !== T || openTurn(T, { axis: -1, normal: 0 }, true) !== T) fail('openTurn: off, or with no face, it\'s the turn you hold');
    }
  }
  for (let e = 0; e < 48; e++){
    const f = frameOf(e), dir = v => { const w = applyG(v, e); for (let a = 0; a < 3; a++) if (w[a]) return [a, w[a]]; };
    const same = (x, y) => x[0] === y[0] && x[1] === y[1];
    if (!same(f.down, dir([0, -1, 0])) || !same(f.up, dir([0, 1, 0])) || !same(f.front, dir([0, 0, 1])) || !same(f.side, dir([1, 0, 0]))) fail(`frameOf(${e}): ${JSON.stringify(f)}`);
    if (f.mirrored !== !proper.has(e)) fail(`frameOf(${e}).mirrored`);
  }

  /* -- states, placements, boxes; and every answer in the world -- */
  const inWorld = (ctx, s, label) => {
    const b = boxAt(ctx, s), p = placementOf(ctx, s);
    if (!p.at.every(Number.isInteger) || !(p.turn >= 0 && p.turn < 48) || !(p.scale >= SCALES[0] && p.scale <= SCALES[1])) fail(`${label}: ${JSON.stringify(p)} isn't a placement`);
    for (let i = 0; i < 3; i++) if (b.hi[i] < 1 || b.lo[i] > SIDE - 1) fail(`${label}: the box ${b.lo}..${b.hi} has no voxel in the world on axis ${i}`);
  };
  const random = (kid, ctx, inside = false) => fromPlacement(ctx, { at: inside ? [int(70, 130), int(70, 130), int(70, 130)] : [int(-40, 260), int(-40, 260), int(-40, 260)], turn: int(0, 47), scale: int(SCALES[0], SCALES[1]) }, { kid });
  let halves = 0;
  for (let n = 0; n < 400; n++){
    const kid = K[n % 3], ctx = ctxOf(kid), at = [int(10, 120), int(10, 120), int(10, 120)], turn = int(0, 47), scale = int(SCALES[0], SCALES[1]);
    const s = fromPlacement(ctx, { at, turn, scale }, { tag: 7 }), p = placementOf(ctx, s), d = denseBox(kid, turn, scale), b = boxAt(ctx, s);
    if (s.tag !== 7) fail('fromPlacement drops the caller\'s fields');
    if (!eq3(p.at, at) || p.turn !== turn || p.scale !== scale) fail(`fromPlacement then placementOf: ${JSON.stringify(p)}, not ${at} turn ${turn} scale ${scale}`);
    if (!eq3(b.lo, at.map((v, i) => v + d.lo[i])) || !eq3(b.hi, at.map((v, i) => v + d.hi[i]))) fail(`boxAt ${b.lo}..${b.hi} isn't the dense box at ${at}`);
    // Turned, the centre is on the pivot or half a voxel above it, never below.
    const t = turnAbout(ctx, s, int(0, 2), int(1, 3)), tb = boxAt(ctx, t), td = denseBox(kid, t.turn, t.scale), tp = placementOf(ctx, t);
    for (let i = 0; i < 3; i++){
      const off = (tb.lo[i] + tb.hi[i]) / 2 - t.c2[i] / 2;
      if (off !== 0 && off !== 0.5) fail(`a turned box's centre is ${off} from the pivot on axis ${i}`);
      if (off === 0.5) halves++;
      if (tb.hi[i] - tb.lo[i] !== td.hi[i] - td.lo[i] || tb.lo[i] !== tp.at[i] + td.lo[i]) fail('a turned box isn\'t the dense box of its placement');
    }
  }
  if (halves < 50) fail(`the sample: ${halves} half-voxel centres`);
  // Baked into an empty world, a state's placement fills its box and no more.
  { const S = createStore(), log = createSceneLog(EMPTY);
    let wholes = 0;
    for (let n = 0; n < 48; n++){
      const kid = K[n % 3], ctx = ctxOf(kid);
      let s = random(kid, ctx);
      s = turnAbout(ctx, mirrorAcross(ctx, scaleBy(ctx, s, int(-1, 1), [int(-1, 1), int(-1, 1), int(-1, 1)]), int(0, 2)), int(0, 2), int(0, 3));
      s = moveBy(ctx, s, int(0, 2), n % 3 ? int(-40, 40) : int(-400, 400));
      inWorld(ctx, s, 'after a scale, a mirror, a turn and a move');
      const p = { world: kid, ...placementOf(ctx, s) }, b = boxAt(ctx, s), got = contentBox(S, bakeScene(S, EMPTY, DP, [p]), DP);
      // A box cut by the world's edge may show only a part of the child that doesn't span it
      // (or, for a box by one layer in, none of it), so only a whole box is held exactly.
      const whole = b.lo.every(v => v >= 0) && b.hi.every(v => v <= SIDE);
      if (whole){ wholes++; if (!got) fail(`baking ${JSON.stringify(placementOf(ctx, s))} left the world empty`); }
      if (got) for (let i = 0; i < 3; i++) if (whole ? got.lo[i] !== b.lo[i] || got.hi[i] !== b.hi[i] : got.lo[i] < b.lo[i] || got.hi[i] > b.hi[i]) fail(`the bake fills ${got.lo}..${got.hi}, the box is ${b.lo}..${b.hi}`);
      if (!log.drop(S, DP, p)) fail(`the log refused ${JSON.stringify(placementOf(ctx, s))}`);
    }
    if (wholes < 12) fail(`the sample: ${wholes} boxes wholly in the world`); }
  // The edge: far outside comes back until one voxel is in, and moves stop there.
  for (let n = 0; n < 300; n++){
    const kid = K[n % 3], ctx = ctxOf(kid), far = [int(-900, 900), int(-900, 900), int(-900, 900)];
    const s = fromPlacement(ctx, { at: far, turn: int(0, 47), scale: int(SCALES[0], SCALES[1]) });
    inWorld(ctx, s, `fromPlacement at ${far}`);
    const b = boxAt(ctx, s), raw = denseBox(kid, s.turn, s.scale);
    for (let i = 0; i < 3; i++){
      const lo = far[i] + raw.lo[i], hi = far[i] + raw.hi[i], want = hi < 1 ? 1 : lo > SIDE - 1 ? SIDE - 1 : null;
      if (want === null ? b.lo[i] !== lo : (hi < 1 ? b.hi[i] : b.lo[i]) !== want) fail(`settle moved axis ${i} from ${lo}..${hi} to ${b.lo[i]}..${b.hi[i]}`);
    }
    const axis = int(0, 2), m = moveBy(ctx, s, axis, q() < 0.5 ? -2000 : 2000), mb = boxAt(ctx, m);
    inWorld(ctx, m, 'a long move');
    if (mb.hi[axis] !== 1 && mb.lo[axis] !== SIDE - 1) fail(`a long move stopped at ${mb.lo[axis]}..${mb.hi[axis]}, not at the edge`);
    const k = int(-30, 30), o = (axis + 1) % 3, s2 = random(kid, ctx, true), m2 = moveBy(ctx, s2, axis, k);
    if (m2.c2[axis] - s2.c2[axis] !== 2 * k || m2.c2[o] !== s2.c2[o] || m2.turn !== s2.turn || m2.scale !== s2.scale) fail('moveBy moves one axis by n voxels');
  }

  /* -- turns and mirrors -- */
  for (let n = 0; n < 300; n++){
    const kid = K[n % 3], ctx = ctxOf(kid), s = random(kid, ctx, true), a = int(0, 2), k = int(-5, 5);
    const t = turnAbout(ctx, s, a, k);
    if (!eq3(t.c2, s.c2) || t.scale !== s.scale || t.kid !== kid) fail('a turn moved the pivot, the scale or the caller\'s fields');
    if (!eq3(img(t.turn), rotN(img(s.turn), a, k))) fail(`turnAbout(${'xyz'[a]}, ${k}) from ${s.turn} gave ${t.turn}: not that many quarter turns about the world's axis`);
    let four = s;
    for (let i = 0; i < 4; i++) four = turnAbout(ctx, four, a, 1);
    if (!sameState(four, s)) fail('four quarter turns aren\'t the state they started from');
    if (!sameState(turnAbout(ctx, t, a, -k), s)) fail('a turn and its opposite aren\'t the start');
    const m = mirrorAcross(ctx, s, a), flipped = img(s.turn); flipped[a] = -flipped[a];
    const b0 = boxAt(ctx, s), b1 = boxAt(ctx, m);
    if (!eq3(img(m.turn), flipped)) fail(`mirrorAcross(${'xyz'[a]}) from ${s.turn} gave ${m.turn}: it doesn't flip that world axis`);
    if (!eq3(b0.lo, b1.lo) || !eq3(b0.hi, b1.hi) || !eq3(m.c2, s.c2)) fail('a mirror moved the box');
    if (proper.has(m.turn) === proper.has(s.turn)) fail('a mirror of a rotation is a mirror, and back');
    if (!sameState(mirrorAcross(ctx, m, a), s)) fail('two mirrors aren\'t the start');
    if (turned(s.turn, a, k) !== t.turn || mirrored(s.turn, a) !== m.turn) fail('turned and mirrored aren\'t what the states\' turns become');
  }
  { const ctx = ctxOf(K[0]), seen = new Set([0]), todo = [fromPlacement(ctx, { at: [100, 100, 100], turn: 0, scale: 0 })];
    while (todo.length){ const s = todo.pop(); for (let a = 0; a < 3; a++){ const t = turnAbout(ctx, s, a, 1); if (!seen.has(t.turn)){ seen.add(t.turn); todo.push(t); } } }
    if (seen.size !== 24 || ![...seen].every(e => proper.has(e))) fail(`quarter turns reach ${seen.size} turns, not the 24`);
    const all = new Set(seen);
    for (const e of seen) all.add(mirrorAcross(ctx, { c2: [200, 200, 200], turn: e, scale: 0 }, 0).turn);
    if (all.size !== 48) fail(`with a mirror, ${all.size} turns, not 48`); }

  /* -- scales -- */
  for (let n = 0; n < 400; n++){
    const kid = K[n % 3], ctx = ctxOf(kid), s = random(kid, ctx, true), k = int(-4, 4), anchor = [int(-1, 1), int(-1, 1), int(-1, 1)];
    const t = scaleBy(ctx, s, k, anchor), want = Math.max(SCALES[0], Math.min(SCALES[1], s.scale + k));
    if (t.scale !== want || t.turn !== s.turn) fail(`scaleBy(${k}) from ${s.scale} gave ${t.scale}, not ${want}`);
    const b0 = boxAt(ctx, s), b1 = boxAt(ctx, t);
    for (let i = 0; i < 3; i++){
      if (anchor[i] < 0 && b1.lo[i] !== b0.lo[i]) fail(`scaleBy: the low face of axis ${i} moved from ${b0.lo[i]} to ${b1.lo[i]}`);
      if (anchor[i] > 0 && b1.hi[i] !== b0.hi[i]) fail(`scaleBy: the high face of axis ${i} moved from ${b0.hi[i]} to ${b1.hi[i]}`);
      if (anchor[i] === 0 && t.c2[i] !== s.c2[i]) fail(`scaleBy: the pivot moved on axis ${i}`);
    }
    if (!sameState(scaleBy(ctx, t, s.scale - t.scale, anchor), s)) fail('a scale and back isn\'t the start');
  }

  /* -- the keys, from any heading -- */
  for (let n = 0; n < 400; n++){
    const yaw = (q() - 0.5) * 20;
    if (Math.abs(Math.abs(Math.sin(yaw)) - Math.abs(Math.cos(yaw))) < 1e-3) continue;      // a tie between two headings
    const f = [Math.sin(yaw), 0, Math.cos(yaw)], r = cross(f, [0, 1, 0]);
    const nearest = v => { const a = Math.abs(v[0]) > Math.abs(v[2]) ? 0 : 2; return E[a].map(x => x * Math.sign(v[a])); };
    const F = nearest(f), Rt = nearest(r), V = viewAxes(yaw), neg = v => v.map(x => -x || 0), up = [0, 1, 0];
    if (!eq3(E[V.forward[0]].map(x => x * V.forward[1]), F) || !eq3(E[V.right[0]].map(x => x * V.right[1]), Rt)) fail(`viewAxes(${yaw}): ${JSON.stringify(V)}`);
    const ctx = ctxOf(K[0]), s = fromPlacement(ctx, { at: [100, 100, 100], turn: 0, scale: 0 });
    const after = (name, v) => applyG(v, turnAbout(ctx, s, ...viewTurn(yaw, name)).turn).map(x => x + 0);
    const cases = [['tipAway', up, F], ['tipToward', up, neg(F)], ['rollRight', up, Rt], ['rollLeft', up, neg(Rt)], ['spinRight', neg(F), Rt], ['spinLeft', neg(F), neg(Rt)]];
    for (const [name, v, want] of cases) if (!eq3(after(name, v), want)) fail(`${name} at yaw ${yaw.toFixed(2)} sends ${v} to ${after(name, v)}, not ${want}`);
    if (!eq3(after('spinRight', up), up) || !eq3(after('spinLeft', up), up)) fail('a spin moved up');
  }

  /* -- handles -- */
  const viewAt = (b, dist) => {
    const mid = [0, 1, 2].map(i => (b.lo[i] + b.hi[i]) / 2), dir = unit([q() - 0.5, q() - 0.5, q() - 0.5]), eye = add(mid, dir, dist);
    return { eye, fwd: unit(add(sub(mid, eye), [q() - 0.5, q() - 0.5, q() - 0.5], 0.25 * dist)), pixel: 2 * Math.tan(0.45) / 720 };
  };
  let arrows = 0, rings = 0, corners = 0, hiddenArrows = 0, edgeRings = 0, levelArrows = 0, heldShown = 0;
  const scenes = [];
  for (let n = 0; n < 150; n++){
    const kid = K[n % 3], ctx = ctxOf(kid, n % 2 ? 16 : 1), s = random(kid, ctx, true), b = boxAt(ctx, s), view = viewAt(b, 40 + q() * 500), H = handlesOf(ctx, s, view);
    const depth = p => dot(sub(p, view.eye), view.fwd), pivot = s.c2.map(c => c / 2), mid = [0, 1, 2].map(i => (b.lo[i] + b.hi[i]) / 2);
    scenes.push({ kid, ctx, s, b, view, H });
    for (let i = 1; i < H.length; i++) if (H[i].depth > H[i - 1].depth) fail('handles aren\'t far to near');
    const ids = new Set(H.map(h => h.id));
    if (ids.size !== H.length) fail('two handles with one id');
    for (const h of H){
      for (const [p, e] of h.shape) if (depth(p) <= 0 || depth(e) <= 0) fail(`${h.id} is behind the eye`);
      if (h.segs.length % 6) fail(`${h.id}: segs isn't whole segments`);
    }
    for (let a = 0; a < 3; a++) for (const sign of [-1, 1]){
      const base = mid.slice(); base[a] = sign > 0 ? b.hi[a] : b.lo[a];
      const h = H.find(x => x.kind === 'arrow' && x.axis === a && x.sign === sign), end = Math.abs(unit(sub(base, view.eye))[a]);
      // The face across from this one: does it look at the eye? Then this arrow is behind the box.
      const across = sign > 0 ? view.eye[a] < b.lo[a] : view.eye[a] > b.hi[a], level = view.eye[a] >= b.lo[a] && view.eye[a] <= b.hi[a];
      if (Math.abs(end - HANDLE.endOn) < 1e-3) continue;
      const want = !across && depth(base) > 0 && end < HANDLE.endOn;
      if (!!h !== want) fail(`the ${'xyz'[a]}${sign > 0 ? '+' : '-'} arrow is ${h ? 'shown' : 'hidden'}: the face across from it ${across ? 'looks at' : 'doesn\'t look at'} the eye, end-on ${end.toFixed(3)}`);
      if (!h){ hiddenArrows++; continue; }
      arrows++; if (level) levelArrows++;
      const [p, tip] = h.shape[0], along = sub(tip, p);
      if (!eq3(p, base) || along[(a + 1) % 3] !== 0 || along[(a + 2) % 3] !== 0 || along[a] * sign <= 0) fail(`${h.id} doesn't start on its face's centre and point out`);
      if (Math.abs(len(along) - HANDLE.arrow * view.pixel * depth(base)) > 1e-6 * len(along)) fail(`${h.id} is ${len(along)} long, not ${HANDLE.arrow} pixels at its depth`);
      if (Math.abs(h.r - HANDLE.hit * view.pixel * depth(base)) > 1e-9 * h.r) fail(`${h.id}'s reach isn't ${HANDLE.hit} pixels`);
    }
    for (let a = 0; a < 3; a++){
      const h = H.find(x => x.kind === 'ring' && x.axis === a), edge = Math.abs(unit(sub(pivot, view.eye))[a]);
      if (!!h !== depth(pivot) > 0) fail(`the ${'xyz'[a]} ring is ${h ? 'shown' : 'hidden'}, its pivot ${depth(pivot) > 0 ? 'before' : 'behind'} the eye`);
      if (!h) continue;
      rings++; if (edge < 0.2) edgeRings++;
      const want = HANDLE.ring * view.pixel * depth(pivot);
      if (h.shape.length !== HANDLE.ringSegs) fail('a ring\'s segments');
      for (const [p, e] of h.shape) for (const x of [p, e])
        if (x[a] !== pivot[a] || Math.abs(len(sub(x, pivot)) - want) > 1e-6 * want) fail(`${h.id} isn't a circle of ${HANDLE.ring} pixels about the pivot, across its axis`);
      for (let i = 0; i < h.shape.length; i++) if (!eq3(h.shape[i][1], h.shape[(i + 1) % h.shape.length][0])) fail(`${h.id} isn't closed`);
    }
    for (let bits = 0; bits < 8; bits++){
      const hi = [bits & 1, bits >> 1 & 1, bits >> 2 & 1], p = hi.map((x, i) => x ? b.hi[i] : b.lo[i]);
      const seen = hi.some((x, i) => x ? view.eye[i] > b.hi[i] : view.eye[i] < b.lo[i]), h = H.find(x => x.kind === 'corner' && x.bits === bits);
      if (!!h !== (seen && depth(p) > 0)) fail(`corner ${bits} is ${h ? 'shown' : 'hidden'}`);
      if (h){ corners++; if (!eq3(h.at, p) || !eq3(h.shape[0][0], p)) fail(`corner ${bits} isn't on its corner`); }
      // In the hand, it's hidden for nothing but being behind the eye.
      if (!h && depth(p) > 0){ heldShown++; if (!handlesOf(ctx, s, view, `corner:${bits}`).some(x => x.id === `corner:${bits}`)) fail(`corner ${bits} is hidden while it's held`); }
    }
    for (let a = 0; a < 3; a++) for (const sign of [-1, 1]){
      const id = `arrow:${'xyz'[a]}${sign > 0 ? '+' : '-'}`, base = mid.slice(); base[a] = sign > 0 ? b.hi[a] : b.lo[a];
      if (ids.has(id) || depth(base) <= 0) continue;
      const with1 = handlesOf(ctx, s, view, id);
      heldShown++;
      if (!with1.some(x => x.id === id) || with1.length !== H.length + 1) fail(`${id} is hidden while it's held, or holding it showed another`);
    }
  }
  if (arrows < 150 || levelArrows < 20 || rings < 400 || corners < 600 || hiddenArrows < 150 || edgeRings < 20 || heldShown < 300) fail(`the sample: ${arrows} arrows (${levelArrows} with the eye level), ${rings} rings (${edgeRings} nearly edge on), ${corners} corners, ${hiddenArrows} hidden arrows`);

  /* -- what a ray is on -- */
  let hits = 0, misses = 0, bodies = 0;
  for (const { b, view, H } of scenes.slice(0, 60)){
    for (const h of H){
      // The shape, densely.
      const pts = [];
      for (const [p, e] of h.shape){ const m = h.kind === 'arrow' ? 200 : h.kind === 'ring' ? 10 : 1; for (let i = 0; i <= m; i++) pts.push(add(p, sub(e, p), i / m)); }
      for (let n = 0; n < 6; n++){
        const p = pts[int(0, pts.length - 1)], to = sub(p, view.eye), w = unit(cross(to, [q() - 0.5, q() - 0.5, q() - 0.5]));
        const d = sub(add(p, w, h.r * q() * 3), view.eye);
        let near = Infinity;
        for (const x of pts) near = Math.min(near, pointRay(x, view.eye, d));
        const got = hitHandle([h], { o: view.eye, d });
        if (near < 0.9 * h.r){ hits++; if (!got || got.id !== h.id) fail(`a ray ${(near / h.r).toFixed(2)} reaches from ${h.id} missed it`); if (!(got.t > 0)) fail('a hit has no distance'); }
        else if (near > 1.15 * h.r){ misses++; if (got) fail(`a ray ${(near / h.r).toFixed(2)} reaches from ${h.id} hit it`); }
      }
      // Looking the other way: the ray's line goes through the handle, behind the eye.
      for (const p of [pts[0], pts[pts.length - 1], pts[int(0, pts.length - 1)]])
        if (hitHandle([h], { o: view.eye, d: sub(view.eye, p) })) fail(`a ray pointing away from ${h.id} hit it`);
    }
    // The body: a ray at a point inside is on it, and one that clears its bounding ball isn't.
    const mid = [0, 1, 2].map(i => (b.lo[i] + b.hi[i]) / 2), rad = len(sub(b.hi, b.lo)) / 2;
    const inside = [0, 1, 2].map(i => b.lo[i] + (0.05 + 0.9 * q()) * (b.hi[i] - b.lo[i])), on = hitHandle([], { o: view.eye, d: sub(inside, view.eye) }, b);
    if (on?.kind !== 'body' || !(on.t >= 0)) fail('a ray at a point in the box isn\'t on the body');
    if (hitHandle([], { o: view.eye, d: sub(inside, view.eye) }) !== null) fail('with no box there\'s no body');
    const w = unit(cross(sub(mid, view.eye), [q() - 0.5, q() - 0.5, q() - 0.5])), off = add(mid, w, rad * (1.05 + q()));
    if (pointLine(mid, view.eye, sub(off, view.eye)) > rad * 1.01 && hitHandle([], { o: view.eye, d: sub(off, view.eye) }, b)) fail('a ray clear of the box is on the body');
    if (hitHandle([], { o: view.eye, d: sub(view.eye, inside) }, b)) fail('a ray pointing away is on the body');
    bodies++;
    // A handle before the body, and the nearest handle first.
    const d = sub(inside, view.eye), u = unit(d), dotAt = (id, t) => { const p = add(view.eye, u, t); return { id, kind: 'corner', shape: [[p, p]], r: 0.5 }; };
    const two = hitHandle([dotAt('far', 30), dotAt('near', 12)], { o: view.eye, d }, b), two2 = hitHandle([dotAt('near', 12), dotAt('far', 30)], { o: view.eye, d }, b);
    if (two?.id !== 'near' || two2?.id !== 'near' || Math.abs(two.t - 12) > 1e-6) fail(`of two handles on a ray, ${two?.id} at ${two?.t}`);
  }
  if (hits < 300 || misses < 300 || bodies < 50) fail(`the sample: ${hits} hits, ${misses} misses, ${bodies} bodies`);

  /* -- drags -- */
  let arrowDrags = 0, moved = 0, clamped = 0, mute = 0, ringDrags = 0, turns = 0, edgeDrags = 0, cornerDrags = 0, scaled = 0;
  for (const { kid, ctx, s, b, view, H } of scenes){
    const o = view.eye;
    for (const h of H.filter(x => x.kind === 'arrow')){
      const a = h.axis, [base, tip] = h.shape[0], grab = add(add(base, sub(tip, base), 0.2 + 0.6 * q()), [q() - 0.5, q() - 0.5, q() - 0.5], 0.3 * h.r);
      const ray0 = { o, d: sub(grab, o) }, drag = startDrag(ctx, s, h, ray0), L0 = lines(base, E[a], o, ray0.d);
      if (!L0 || L0[1] <= 0) continue;
      if (!sameState(dragTo(ctx, drag, ray0), s)) fail(`${h.id}: a drag that hasn't moved isn't the start`);
      const G0 = add(base, E[a], L0[0]), g = ctx.grid, far = [];
      for (let n = 0; n < 8; n++){
        const target = add(G0, E[a], n < 2 ? (q() - 0.5) * 3000 : (q() - 0.5) * 300), d = n === 7 ? sub(o, target) : sub(add(target, [q() - 0.5, q() - 0.5, q() - 0.5], 4), o);
        const ray = { o, d: n % 2 ? d.map(v => v * 3.7) : d }, t = dragTo(ctx, drag, ray), L = lines(base, E[a], o, ray.d);
        inWorld(ctx, t, `${h.id} dragged`);
        if (t.turn !== s.turn || t.scale !== s.scale || t.c2[(a + 1) % 3] !== s.c2[(a + 1) % 3] || t.c2[(a + 2) % 3] !== s.c2[(a + 2) % 3]) fail(`${h.id}: the drag changed more than its axis`);
        const step = (t.c2[a] - s.c2[a]) / 2;
        if (!L || L[1] <= 0){ mute++; if (step !== 0) fail(`${h.id}: a ray that can't say moved the box ${step}`); continue; }
        if (step % g !== 0) fail(`${h.id}: moved ${step}, not whole steps of ${g}`);
        // Every step of the grid still in the world: the grabbed point, moved, nearest the ray.
        let best = Infinity, bestK = 0;
        for (let k = Math.ceil((1 - b.hi[a]) / g); k <= Math.floor((SIDE - 1 - b.lo[a]) / g); k++){
          const dist = pointLine(add(G0, E[a], g * k), o, ray.d);
          if (dist < best){ best = dist; bestK = k; }
        }
        const mine = pointLine(add(G0, E[a], step), o, ray.d);
        if (mine > best + 1e-6 * (1 + best)) fail(`${h.id}: moved ${step}, which leaves the grabbed point ${mine.toFixed(3)} from the ray; ${g * bestK} leaves it ${best.toFixed(3)}`);
        arrowDrags++; if (step) moved++;
        if (bestK === Math.ceil((1 - b.hi[a]) / g) || bestK === Math.floor((SIDE - 1 - b.lo[a]) / g)) clamped++;
        far.push(ray);
      }
      // The answer is of the start and this ray: asked after others, and asked again.
      for (const ray of far) if (!sameState(dragTo(ctx, drag, ray), dragTo(ctx, startDrag(ctx, s, h, ray0), ray))) fail(`${h.id}: the answer depends on the rays before it`);
      if (!sameState(dragTo(ctx, drag, ray0), s)) fail(`${h.id}: out and back isn't the start`);
      // Parallel to the axis: no answer.
      if (!sameState(dragTo(ctx, drag, { o, d: E[a] }), s)) fail(`${h.id}: a ray along the axis moved the box`);
    }
    for (const h of H.filter(x => x.kind === 'ring')){
      // Taken at a point of the ring: the tangent there is the way it goes on a counter-clockwise turn.
      const a = h.axis, O = s.c2.map(c => c / 2), k0 = int(0, h.shape.length - 1), grab = h.shape[k0][0], ray0 = { o, d: sub(grab, o) }, drag = startDrag(ctx, s, h, ray0);
      const T = unit(cross(E[a], sub(grab, O))), Rr = len(sub(grab, O)), arc = Rr * Math.PI / 2, L0 = lines(grab, T, o, ray0.d);
      if (!L0 || L0[1] <= 0 || len(cross(T, unit(ray0.d))) < 0.05) continue;       // taken where the tangent points at the eye
      if (!sameState(dragTo(ctx, drag, ray0), s)) fail(`${h.id}: a drag that hasn't moved isn't the start`);
      for (let n = 0; n < 8; n++){
        // A point along the tangent, and a little off it.
        const want = (q() - 0.5) * 9, P = add(add(grab, T, want * arc), [q() - 0.5, q() - 0.5, q() - 0.5], 0.2 * Rr);
        const ray = { o, d: (n === 7 ? sub(o, P) : sub(P, o)).map(v => v * (n % 2 ? 0.01 : 1)) }, t = dragTo(ctx, drag, ray), L = lines(grab, T, o, ray.d);
        if (!eq3(t.c2, s.c2) || t.scale !== s.scale) fail(`${h.id}: a ring moved the pivot or the scale`);
        if (!L || L[1] <= 0){ if (!sameState(t, s)) fail(`${h.id}: a ray that can't say turned the box`); continue; }
        const swept = (L[0] - L0[0]) / arc;
        if (Math.abs(Math.abs(swept - Math.round(swept)) - 0.5) < 1e-3) continue;
        if (!eq3(img(t.turn), rotN(img(s.turn), a, Math.round(swept)))) fail(`${h.id}: pulled ${swept.toFixed(2)} quarters round and turned ${s.turn} to ${t.turn}`);
        ringDrags++; if (t.turn !== s.turn) turns++;
        if (Math.abs(unit(sub(O, o))[a]) < 0.2) edgeDrags++;
      }
      // A ray along the tangent can't say.
      if (!sameState(dragTo(ctx, drag, { o, d: T }), s)) fail(`${h.id}: a ray along the tangent turned the box`);
    }
    for (const h of H.filter(x => x.kind === 'corner')){
      const hi = [h.bits & 1, h.bits >> 1 & 1, h.bits >> 2 & 1], here = hi.map((x, i) => x ? b.hi[i] : b.lo[i]), far = hi.map((x, i) => x ? b.lo[i] : b.hi[i]);
      const dir = unit(sub(here, far)), L = len(sub(here, far)), ray0 = { o, d: sub(add(here, [q() - 0.5, q() - 0.5, q() - 0.5], 0.5 * h.r), o) }, drag = startDrag(ctx, s, h, ray0), L0 = lines(far, dir, o, ray0.d);
      if (!L0 || L0[1] <= 0) continue;
      if (!sameState(dragTo(ctx, drag, ray0), s)) fail(`${h.id}: a drag that hasn't moved isn't the start`);
      for (let n = 0; n < 8; n++){
        const ratio0 = n === 0 ? -0.5 : 2 ** ((q() - 0.5) * 7), ray = { o, d: sub(add(far, dir, L0[0] + (ratio0 - 1) * L), o) }, Ln = lines(far, dir, o, ray.d), t = dragTo(ctx, drag, ray);
        if (!Ln || Ln[1] <= 0){ if (!sameState(t, s)) fail(`${h.id}: a ray that can't say scaled the box`); continue; }
        const ratio = (L + Ln[0] - L0[0]) / L, lg = ratio > 0 ? Math.log2(ratio) : -Infinity;
        if (Number.isFinite(lg) && Math.abs(Math.abs(lg - Math.round(lg)) - 0.5) < 1e-3) continue;
        const want = Math.max(SCALES[0], Math.min(SCALES[1], s.scale + (Number.isFinite(lg) ? Math.round(lg) : -99)));
        if (t.scale !== want || t.turn !== s.turn) fail(`${h.id}: a ratio of ${ratio.toFixed(3)} from scale ${s.scale} gave ${t.scale}, not ${want}`);
        const tb = boxAt(ctx, t), kept = hi.map((x, i) => x ? tb.lo[i] : tb.hi[i]);
        if (!eq3(kept, far)) fail(`${h.id}: the opposite corner moved from ${far} to ${kept}`);
        cornerDrags++; if (t.scale !== s.scale) scaled++;
      }
    }
    // The body: where the page's landing put it, turn and scale kept; no landing, the start.
    const body = startDrag(ctx, s, { kind: 'body', id: 'body' }, { o, d: view.fwd }), at = [int(20, 120), int(20, 120), int(20, 120)], landed = dragTo(ctx, body, { o, d: view.fwd }, at);
    if (!eq3(placementOf(ctx, landed).at, at) || landed.turn !== s.turn || landed.scale !== s.scale || landed.kid !== kid) fail('a body drag isn\'t the landing it was handed');
    if (!sameState(dragTo(ctx, body, { o, d: view.fwd }, null), s)) fail('a body drag with no landing isn\'t the start');
  }
  if (arrowDrags < 1200 || moved < 800 || clamped < 30 || mute < 100 || ringDrags < 1200 || turns < 600 || edgeDrags < 100 || cornerDrags < 1500 || scaled < 800)
    fail(`the sample: ${arrowDrags} arrow drags (${moved} moved, ${clamped} at the edge, ${mute} mute), ${ringDrags} ring drags (${turns} turned, ${edgeDrags} edge on), ${cornerDrags} corner drags (${scaled} scaled)`);

  /* -- the marks -- */
  for (let n = 0; n < 200; n++){
    const kid = K[n % 3], ctx = ctxOf(kid), s = random(kid, ctx, true), b = boxAt(ctx, s), M = marksOf(ctx, s);
    const faceOf = v => { const w = applyG(v, s.turn); for (let a = 0; a < 3; a++) if (w[a]) return [a, w[a] > 0 ? b.hi[a] : b.lo[a], w.map(x => x + 0)]; };
    const pts = list => { const out = []; for (let i = 0; i < list.length; i += 3) out.push(list.slice(i, i + 3)); return out; };
    const [ua, uplane] = faceOf([0, -1, 0]), U = pts(M.under);
    if (U.length !== 4 || !U.every(p => p[ua] === uplane)) fail('the underside\'s mark isn\'t on the face the child\'s underside is on');
    const cornersSeen = new Set(U.map(p => p.join()));
    if (cornersSeen.size !== 4 || !U.every(p => p.every((v, i) => i === ua || v === b.lo[i] || v === b.hi[i]))) fail('the underside\'s mark isn\'t that face\'s two diagonals');
    const [fa, fplane, fn] = faceOf([0, 0, 1]), F = pts(M.front), up = applyG([0, 1, 0], s.turn), side = applyG([1, 0, 0], s.turn);
    if (!F.every(p => p[fa] === fplane && p.every((v, i) => v >= b.lo[i] && v <= b.hi[i]))) fail('the front\'s mark isn\'t on the face the child\'s front is on');
    const shaft = sub(F[1], F[0]), flag = sub(F[F.length - 1], F[F.length - 2]);
    if (!(dot(shaft, up) > 0) || len(cross(shaft, up)) > 1e-9) fail('the front\'s arrow doesn\'t point the child\'s up');
    if (!(dot(flag, side) > 0) || len(cross(flag, side)) > 1e-9) fail('the front\'s flag doesn\'t point the child\'s +x');
    // Seen from in front, a rotation's flag is on one side of the arrow and a mirror's on the other.
    if (Math.sign(dot(cross(shaft, flag), fn)) !== (proper.has(s.turn) ? -1 : 1)) fail('the flag doesn\'t tell a mirror from a rotation');
  }

  /* -- lines for the page -- */
  for (let n = 0; n < 300; n++){
    const eye = [q() * 100, q() * 100, q() * 100], fwd = unit([q() - 0.5, q() - 0.5, q() - 0.5]), near = 0.5;
    const p = add(eye, [q() - 0.5, q() - 0.5, q() - 0.5], 60), e = add(eye, [q() - 0.5, q() - 0.5, q() - 0.5], 60), dp = dot(sub(p, eye), fwd), de = dot(sub(e, eye), fwd);
    const out = clipSegments([...p, ...e, ...p, ...e], eye, fwd, near);
    if (!(out instanceof Float32Array)) fail('clipSegments: a Float32Array');
    if (dp < near && de < near){ if (out.length) fail('a segment nearer than the plane was kept'); continue; }
    if (out.length !== 12) fail(`two segments in front gave ${out.length / 6}`);
    const a = [...out.slice(0, 3)], c = [...out.slice(3, 6)], tol = 1e-3;
    for (const [x, d, world] of [[a, dp, p], [c, de, e]]){
      if (d >= near){ if (len(sub(x, sub(world, eye))) > tol) fail('an end in front moved'); }
      else if (Math.abs(dot(x, fwd) - near) > tol || pointLine(add(x, eye), p, sub(e, p)) > tol) fail('a cut end isn\'t on the plane and the segment');
    }
  }
}

test('the box, its handles, its drags and its keys keep their promises', () => {
  gizmoSuite(core);
});

/* The preview. The children are the three above and one at D = 7 (the L
   four times over), whose 128 cells at lod 0 are more than 64: the lod rule's
   first term. The parent is D = 7, so a dense stamp is 2 M bytes. */
let BIG = null;
const big = () => BIG ||= child('ell×4', (x, y, z) => { const a = x >> 2, b = y >> 2, c = z >> 2; return c >= 5 && c < 12 && ((a >= 3 && a < 14 && b >= 2 && b < 25) || (a >= 14 && a < 22 && b >= 2 && b < 7)); });
big.D = 7;
function previewSuite(G){
  const { previewLod, previewMap, cellBoxOf, PREVIEW_CELLS } = G, q = rng(53), int = (a, b) => a + Math.floor(q() * (b - a + 1)), proper = new Set(PROPER);
  if (PREVIEW_CELLS !== 64) fail(`PREVIEW_CELLS is ${PREVIEW_CELLS}: plan §5.2 measured 64 across`);
  // The lod rule, by its promises.
  for (let D = 0; D <= 16; D++) for (let scale = -3; scale <= 3; scale++) for (const cells of [8, 16, 64, 256]){
    const lod = previewLod(D, scale, cells);
    if (!Number.isInteger(lod) || lod < 0) fail(`previewLod(${D}, ${scale}, ${cells}) = ${lod}`);
    if (2 ** (D - lod) > cells) fail(`previewLod(${D}, ${scale}, ${cells}) = ${lod}: ${2 ** (D - lod)} cells across, more than ${cells}`);
    if (lod + scale < 0) fail(`previewLod(${D}, ${scale}, ${cells}) = ${lod}: a cell is 2^${lod + scale} parent voxels, less than one`);
    // The least that keeps both: a finer lod breaks one of them.
    if (lod > 0 && 2 ** (D - lod + 1) <= cells && lod - 1 + scale >= 0) fail(`previewLod(${D}, ${scale}, ${cells}) = ${lod}: ${lod - 1} would do`);
  }
  // The map, held to the bake.
  const Dp = 7, side = 2 ** Dp, kids = [...kids3(), big()];
  let exact = 0, coarser = 0, mirrors = 0;
  for (let n = 0; n < 160; n++){
    const kid = kids[n % 4], D = kid.D, scale = kid === BIG ? int(-1, 0) : n < 48 ? 1 : int(-2, 1), turn = n < 48 ? n : int(0, 47), cells = n % 7 === 6 ? 8 : 64;
    const lod = previewLod(D, scale, cells), R = 2 ** (D + scale), at = [0, 1, 2].map(() => int(0, side - R));
    const map = previewMap({ at, turn, scale }, D, lod);
    if (map.mirrored === proper.has(turn)) fail(`previewMap's mirrored for turn ${turn}`);
    if (map.mirrored) mirrors++;
    const e = expandChunk(kid.store, kid.root, D, { lod }, { cells: true }), occ = new Uint8Array(side ** 3);
    for (let i = 0; i < e.occupied; i++){
      const c = e.cells[i], b = cellBoxOf(map, c & 255, c >> 8 & 255, c >> 16);
      for (let z = Math.floor(b.lo[2]); z < Math.ceil(b.hi[2]); z++) for (let y = Math.floor(b.lo[1]); y < Math.ceil(b.hi[1]); y++)
        for (let x = Math.floor(b.lo[0]); x < Math.ceil(b.hi[0]); x++) occ[x + side * (y + side * z)] = 1;
    }
    const S = createStore(), shown = S.fromDense(occ, side).root, baked = bakeScene(S, EMPTY, Dp, [{ world: kid, at, turn, scale }]);
    const label = `the preview of ${kid.name} (D = ${D}) at turn ${turn}, scale ${scale}, lod ${lod}`;
    if (lod === Math.max(0, -scale)){ exact++; if (shown !== baked) fail(`${label}: its cells aren't the bake`); }
    else { coarser++; if (S.union(shown, baked) !== shown) fail(`${label}: its cells don't hold the bake`); }
    // A cell is never smaller than a parent voxel, and its corners are whole.
    if (map.cell < 1 || !map.shift.every(Number.isInteger) || !Number.isInteger(map.half)) fail(`${label}: the map's cell ${map.cell}, half ${map.half}, shift ${map.shift}`);
  }
  if (exact < 100 || coarser < 15 || mirrors < 40) fail(`the sample: ${exact} exact, ${coarser} coarser, ${mirrors} mirrored`);
}
const kids3 = () => kids();

test('the preview\'s cells are the bake\'s voxels, turned, scaled and placed', () => previewSuite(core));

/* The preview's detail. The oracle is a filter and a minimum over the lods, with
   its own notion of the bake's lod (the least lod whose cell is a parent voxel
   or more), so it shares no line with previewPlan. */
function planSuite(G){
  const { previewPlan, previewLod, previewFine, detailStep, PREVIEW_REST_CUBES, PREVIEW_MOVE_CUBES } = G, q = rng(71), int = (a, b) => a + Math.floor(q() * (b - a + 1));
  if (G.PREVIEW_SPAN !== 16) fail(`PREVIEW_SPAN is ${G.PREVIEW_SPAN}: the page packs a chunk's place as 10 bits an axis, 64 cells a chunk`);
  if (PREVIEW_REST_CUBES !== 2 ** 22 || PREVIEW_MOVE_CUBES !== 2 ** 18) fail(`the budgets are ${PREVIEW_REST_CUBES} and ${PREVIEW_MOVE_CUBES}: gizmo-log §11 says 2^22 and 2^18`);
  const bakeLod = scale => { let l = 0; while (2 ** (l + scale) < 1) l++; return l; };
  for (let s = -4; s <= 4; s++) if (previewFine(s) !== bakeLod(s)) fail(`previewFine(${s}) = ${previewFine(s)}: the bake's cells are lod ${bakeLod(s)}`);
  let moved = 0, held = 0, made = 0, sharp = 0, bounds = 0;
  for (let n = 0; n < 6000; n++){
    const D = int(0, 20), scale = int(-3, 3), cells = [16, 64, 64, 256][int(0, 3)], detail = [Infinity, Infinity, 0, 1, 2, 3, 5][int(0, 6)], moving = q() < 0.4;
    const coarse = previewLod(D, scale, cells), fine = Math.min(coarse, bakeLod(scale));
    const restCubes = n % 5 === 4 ? 4 * int(1, 5000) : [2 ** 22, 2 ** 22, 40000, 4000][int(0, 3)], moveCubes = [2 ** 18, 3000, 300][int(0, 2)];
    const cubes = new Map();
    for (let l = 0; l <= coarse; l++) if (q() < (l === coarse ? 0.9 : 0.5)) cubes.set(l, int(1, 2000) * 4 ** Math.min(6, coarse - l));
    // The budget's edge: four times the finest complete lod exactly on it, or one over.
    if (n % 5 === 4 && cubes.size){ const f = Math.min(...cubes.keys()); cubes.set(f, restCubes / 4 + (n % 10 === 9 ? 1 : 0)); bounds++; }
    const p = previewPlan(D, scale, { detail, moving, have: l => cubes.get(l), cells, restCubes, moveCubes });
    const label = `previewPlan(D ${D}, scale ${scale}, cells ${cells}, detail ${detail}, ${moving ? 'moving' : 'at rest'}, have ${JSON.stringify([...cubes])}, budgets ${restCubes} / ${moveCubes}) = ${JSON.stringify(p)}`;
    // Never more than 2^16 cells across: the page's chunk places are 10 bits an axis.
    let floor = fine; while (2 ** (D - floor) > 65536) floor++;
    const rest = Math.min(coarse, Math.max(floor, detail === Infinity ? 0 : coarse - detail));
    if (p.coarse !== coarse || p.fine !== fine || p.rest !== rest) fail(`${label}: coarse ${coarse}, fine ${fine}, rest ${rest}`);
    if (!cubes.has(coarse)){ if (p.draw !== null || p.make !== coarse || p.held) fail(`${label}: the coarse lod comes first, and nothing is drawn before it`); continue; }
    const done = [...cubes.keys()].filter(l => l >= rest && l <= coarse);
    if (moving){
      const want = Math.min(coarse, ...done.filter(l => cubes.get(l) <= moveCubes));
      if (p.draw !== want || p.make !== null || p.held) fail(`${label}: moving draws lod ${want} and makes nothing`);
      if (want !== Math.min(...done)) moved++;
      continue;
    }
    const want = Math.min(...done), over = 4 * cubes.get(want) > restCubes;
    const make = want > rest && !over ? want - 1 : null;
    if (p.draw !== want || p.make !== make || p.held !== (want > rest && over)) fail(`${label}: at rest it draws lod ${want}, makes ${make}${want > rest && over ? ', held by the budget' : ''}`);
    if (p.held) held++; if (p.make !== null) made++; if (p.draw === fine && fine < coarse) sharp++;
  }
  if (moved < 300 || held < 150 || made < 300 || sharp < 150 || bounds < 800) fail(`the plan's sample: ${moved} moving draws coarser than rest's, ${held} held, ${made} asking for a lod, ${sharp} at the bake's lod, ${bounds} on the budget's edge`);
  // Run: from nothing, making what it asks for, each lod four times the last.
  for (let D = 0; D <= 20; D++) for (let scale = -3; scale <= 3; scale++) for (const first of [1, 10, 7800, 300000, 2 ** 21]){
    // `fine` here is where the rest ends: the bake's lod, or 2^16 cells across for the few children past D = 16.
    const cubes = new Map(), have = l => cubes.get(l), coarse = previewLod(D, scale), fine = Math.min(coarse, Math.max(bakeLod(scale), D - 16));
    let p = previewPlan(D, scale, { have }), steps = 0;
    if (p.make !== coarse) fail(`the run at D ${D}, scale ${scale}: the first lod made is ${p.make}, not the coarse ${coarse}`);
    cubes.set(coarse, first);
    for (;;){
      p = previewPlan(D, scale, { have });
      if (previewPlan(D, scale, { have, moving: true }).make !== null) fail(`the run at D ${D}, scale ${scale}: a moving box made a lod`);
      if (p.make === null) break;
      if (p.make !== p.draw - 1 || cubes.has(p.make)) fail(`the run at D ${D}, scale ${scale}: drawing ${p.draw}, it asks for ${p.make}`);
      cubes.set(p.make, first === 1 ? 1 : 4 * cubes.get(p.draw));       // one voxel in a big world is one cube at every lod
      if (++steps > 20) fail('the run never ends');
    }
    const stopped = 4 * cubes.get(p.draw) > 2 ** 22;
    if (p.draw !== fine && !(p.held && stopped)) fail(`the run at D ${D}, scale ${scale}, ${first} cubes: it rests at lod ${p.draw}, not the bake's ${fine}, and the budget didn't stop it`);
    if (p.draw === fine && p.held) fail(`the run at D ${D}, scale ${scale}: held at the bake's own lod`);
    // The keys, from all the way: one lod coarser a press down to the coarse lod, and back.
    let detail = Infinity;
    for (let k = 1; k <= coarse - fine + 1; k++){
      detail = detailStep(D, scale, detail, -1);
      const want = Math.min(coarse, fine + k);
      if (previewPlan(D, scale, { detail, have }).rest !== want) fail(`detail ${detail} after ${k} presses down at D ${D}, scale ${scale}: the rest is lod ${previewPlan(D, scale, { detail, have }).rest}, not ${want}`);
    }
    for (let k = 1; k <= coarse - fine + 1; k++){
      detail = detailStep(D, scale, detail, 1);
      const want = Math.max(fine, coarse - k);
      if (previewPlan(D, scale, { detail, have }).rest !== want) fail(`detail ${detail} after ${k} presses up at D ${D}, scale ${scale}: the rest is lod ${previewPlan(D, scale, { detail, have }).rest}, not ${want}`);
    }
    if (detail !== Infinity) fail(`at the bake's lod the detail is ${detail}, not "all the way": the next child would stop short`);
  }
}
test('the preview\'s detail: coarse first, the bake\'s lod at rest, less while it moves, a budget, the keys', () => planSuite(core));

const MUTANTS = [
  ['spin: a quarter about y the other way', 'export const QUARTER = [10, 44, 17];', 'export const QUARTER = [10, 41, 17];'],
  ['flip: a mirror that isn\'t one axis', 'export const MIRROR = [1, 2, 4];', 'export const MIRROR = [1, 2, 5];'],
  ['wall: the walls\' turns swapped', 'return sign > 0 ? INV[QUARTER[2]] : QUARTER[2];', 'return sign > 0 ? QUARTER[2] : INV[QUARTER[2]];'],
  ['open: the face\'s turn before the held one', 'MUL[upTo(face.axis, face.normal) * 48 + turn] : turn;', 'MUL[turn * 48 + upTo(face.axis, face.normal)] : turn;'],
  ['close: the lift again, not undone', 'MUL[INV[lift] * 48 + turn]', 'MUL[lift * 48 + turn]'],
  ['under: the underside is the top', 'return { down: [up[0], -up[1]], up,', 'return { down: [up[0], up[1]], up,'],
  ['half: the half goes down', 'Math.floor((c - sum[i] + 1) / 2)', 'Math.floor((c - sum[i]) / 2)'],
  ['edge: settled a voxel outside', 'const d = b.hi[i] < 1 ? 1 - b.hi[i] :', 'const d = b.hi[i] < 0 ? -b.hi[i] :'],
  ['over: a move past the far edge', 'Math.min(ctx.side - 1 - b.lo[axis], n)', 'Math.min(ctx.side - b.lo[axis], n)'],
  ['own: a turn about the child\'s axis', 'turn = MUL[QUARTER[axis] * 48 + turn];', 'turn = MUL[turn * 48 + QUARTER[axis]];'],
  ['back: quarters counted the other way', 'for (let q = ((quarters % 4) + 4) % 4;', 'for (let q = ((-quarters % 4) + 4) % 4;'],
  ['inner: a mirror along the child\'s axis', 'MUL[MIRROR[axis] * 48 + turn];', 'MUL[turn * 48 + MIRROR[axis]];'],
  ['range: a scale past the most', 'Math.max(ctx.scales[0], Math.min(ctx.scales[1], s.scale + k));', 'Math.max(ctx.scales[0], s.scale + k);'],
  ['anchor: the low face kept as the high one', 'if (anchor[i] < 0) c2[i] = 2 * (was.lo[i] - b.lo[i])', 'if (anchor[i] < 0) c2[i] = 2 * (was.hi[i] - b.hi[i])'],
  ['heading: east and west swapped', 'const forward = [[2, 1], [0, 1], [2, -1], [0, -1]][q];', 'const forward = [[2, 1], [0, -1], [2, -1], [0, 1]][q];'],
  ['right: the screen\'s right mirrored', 'const right = forward[0] === 2 ? [0, -forward[1]] : [2, forward[1]];', 'const right = forward[0] === 2 ? [0, forward[1]] : [2, forward[1]];'],
  ['tip: away tips toward', "case 'tipAway': return [right[0], -right[1]];", "case 'tipAway': return [right[0], right[1]];"],
  ['roll: a roll about the right', "case 'rollRight': return [forward[0], forward[1]];", "case 'rollRight': return [right[0], right[1]];"],
  ['size: handles a size in the world, not on screen', 'px = (p, n) => n * view.pixel * depth(p);', 'px = (p, n) => n * view.pixel * 300;'],
  ['behind: arrows on the faces that look away', 'const faces = [[0, 1, 2].map(a => view.eye[a] < box.lo[a]), [0, 1, 2].map(a => view.eye[a] > box.hi[a])];', 'const faces = [[0, 1, 2].map(a => view.eye[a] > box.lo[a]), [0, 1, 2].map(a => view.eye[a] < box.hi[a])];'],
  ['hand: the arrow in your hand hidden', "(id !== held && (faces[sign > 0 ? 0 : 1][a]", "((faces[sign > 0 ? 0 : 1][a]"],
  ['grip: the corner in your hand hidden', "(`corner:${bits}` !== held && !hi.some((h, i) => faces[h][i]))", "(!hi.some((h, i) => faces[h][i]))"],
  ['level: with the eye level, no arrow either side', '(faces[sign > 0 ? 0 : 1][a] || Math.abs(unit(sub(base, view.eye))[a]) > HANDLE.endOn))) continue;', '(!faces[sign > 0 ? 1 : 0][a] || Math.abs(unit(sub(base, view.eye))[a]) > HANDLE.endOn))) continue;'],
  ['reach: twice the reach', 'if (m.dist <= h.r && (!near || m.s < near.s)) near = m;', 'if (m.dist <= 2 * h.r && (!near || m.s < near.s)) near = m;'],
  ['farthest: the far handle wins', 'if (near && (!best || near.s < best.t)) best', 'if (near && (!best || near.s > best.t)) best'],
  ['clamp: a ray\'s nearest point behind the eye', 'else if (u > 1){ u = 1; s = Math.max(0, b - c); }', 'else if (u > 1){ u = 1; s = b - c; }'],
  ['eye: a ray that can\'t say still answers', 'return dw + t * ad > 0 ? t : null;', 'return t;'],
  ['grab: the arrow jumps to the pointer', 'Math.round((t - drag.t0) / g)));', 'Math.round(t / g)));'],
  ['grid: an arrow that ignores the grid', 'return moveBy(ctx, s, drag.axis, g * n);', 'return moveBy(ctx, s, drag.axis, n);'],
  ['sweep: a ring turned the other way', 'Math.round((t - drag.t0) / drag.arc));', 'Math.round((drag.t0 - t) / drag.arc));'],
  ['arc: a quarter turn for half the pull', 'drag.arc = handle.R * Math.PI / 2;', 'drag.arc = handle.R * Math.PI / 4;'],
  ['spoke: a ring pulled along its radius', 'drag.dir = unit([a[1] * r[2] - a[2] * r[1], a[2] * r[0] - a[0] * r[2], a[0] * r[1] - a[1] * r[0]]);', 'drag.dir = unit(r);'],
  ['held: a ring taken at its first point, wherever it was taken', 'if (!best || m.dist < best.dist) best =', 'if (!best) best ='],
  ['corner: the grabbed corner kept', 'drag.anchor = hi.map(h => h ? -1 : 1);', 'drag.anchor = hi.map(h => h ? 1 : -1);'],
  ['linear: a corner that adds, not doubles', 'ratio > 0 ? Math.round(Math.log2(ratio)) : -64', 'ratio > 0 ? Math.round(ratio - 1) : -64'],
  ['land: a body drag keeps the old corner', 'return landed ? fromPlacement(ctx, { at: landed, turn: s.turn, scale: s.scale }, s) : s;', 'return landed ? fromPlacement(ctx, { at: placementOf(ctx, s).at, turn: s.turn, scale: s.scale }, s) : s;'],
  ['top: the underside\'s mark on the top', 'const under = [], c = on(f.down),', 'const under = [], c = on(f.up),'],
  ['flag: the flag on the other side', '...o, ...along(o, f.side, 0.5)];', '...o, ...along(o, f.side, -0.5)];'],
  ['fine: the preview finer than a parent voxel', 'Math.max(0, D - Math.log2(cells), -(scale ?? 0));', 'Math.max(0, D - Math.log2(cells));'],
  ['many: the preview twice as fine', 'Math.max(0, D - Math.log2(cells), -(scale ?? 0));', 'Math.max(0, D - 1 - Math.log2(cells), -(scale ?? 0));'],
  ['transposed: the turn\'s matrix the wrong way round', 'M[3 * r + c] = col[r] + 0;', 'M[3 * c + r] = col[r] + 0;'],
  ['whole: the cube turned about its corner', 'const half = 2 ** D * s / 2, cell', 'const half = 0, cell'],
  ['unscaled: cells of the child\'s voxels', 'cell = 2 ** lod * s;', 'cell = 2 ** lod;'],
  ['winding: mirrored for rotations', 'shift: p.at.map(v => v + half), mirrored: det < 0 };', 'shift: p.at.map(v => v + half), mirrored: det > 0 };'],
  ['shut: a cell box from its low corner only', 'a += Math.min(p0, p1); b += Math.max(p0, p1);', 'a += p0; b += p1;'],
  ['bake: the rest finer than what\'s placed', 'export const previewFine = scale => Math.max(0, -(scale ?? 0));', 'export const previewFine = scale => Math.max(0, -(scale ?? 0) - 1);'],
  ['first: drawn before the coarse lod is made', 'if (have(coarse) === undefined){ out.make = coarse; return out; }', 'if (have(coarse) === undefined){ out.make = coarse; out.draw = coarse; return out; }'],
  ['keys: a lod finer than the keys say', 'span), coarse - Math.max(0, detail));', 'span), coarse - Math.max(0, detail) - 1);'],
  ['blunt: at rest it never sharpens', 'out.draw = finest;', 'out.draw = coarse;'],
  ['heavy: moving draws the finest there is', 'if (have(l) <= moveCubes) out.draw = l;', 'if (have(l) !== undefined) out.draw = l;'],
  ['busy: a moving box makes lods', 'for (let l = coarse - 1; l >= rest; l--) if (have(l) <= moveCubes) out.draw = l;\n    return out;', 'for (let l = coarse - 1; l >= rest; l--) if (have(l) <= moveCubes) out.draw = l;\n    if (out.draw > rest) out.make = out.draw - 1;\n    return out;'],
  ['unbounded: no budget at rest', 'if (4 * have(finest) <= restCubes) out.make', 'if (4 * have(finest) <= Infinity) out.make'],
  ['estimate: the next lod costed as the last', 'if (4 * have(finest) <= restCubes) out.make', 'if (have(finest) <= restCubes) out.make'],
  ['edge: a lod exactly on the budget refused', 'if (4 * have(finest) <= restCubes) out.make', 'if (4 * have(finest) < restCubes) out.make'],
  ['leap: straight to the rest lod, no steps', 'out.make = finest - 1; else out.held = true;', 'out.make = rest; else out.held = true;'],
  ['quiet: stopped by the budget and not said', 'out.make = finest - 1; else out.held = true;', 'out.make = finest - 1;'],
  ['gap: a finer lod behind an unmade one ignored', 'if (have(l) !== undefined) finest = l;', 'if (have(l) !== undefined && finest === l + 1) finest = l;'],
  ['wide: a lod of more cells across than a chunk\'s place can say', 'Math.min(coarse, Math.max(previewFine(scale), D - span));', 'Math.min(coarse, previewFine(scale));'],
  ['down: the finer key coarsens', 'Math.min(most, Math.min(detail, most) + k));', 'Math.min(most, Math.min(detail, most) - k));'],
  ['stuck: at the bake\'s lod the detail is a number', 'return next >= most ? Infinity : next;', 'return next;'],
  ['near: a segment kept though one end is near', 'if (dp < near && dq < near) continue;', 'if (dp < near || dq < near) continue;'],
];
test('every mutant of the gizmo is caught', async t => {
  const src = readFileSync(new URL('../gizmo-core.js', import.meta.url), 'utf8');
  const href = f => pathToFileURL(new URL(`../${f}`, import.meta.url).pathname).href;
  const dir = mkdtempSync(join(tmpdir(), 'gizmo-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in gizmo-core.js`);
      const file = join(dir, `${k}-${name.split(':')[0]}.mjs`);
      writeFileSync(file, src.replace(from, to).replace(/from '\.\/([a-z-]+\.js)'/g, (_, f) => `from '${href(f)}'`));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { gizmoSuite(M); previewSuite(M); planSuite(M); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
