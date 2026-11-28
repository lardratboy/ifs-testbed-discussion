/* Block editing's pure core (edit-core.js) against plain answers.

   - place: a dense array replays the same ops by hand, and the root must be the
     id fromDense gives those bytes. Equal sets are equal ids, so a wrong node
     anywhere in the world fails, not just one at a sampled point.
   - pick: a brute force over every solid voxel. It computes each voxel's piece
     of the ray and takes the earliest, so it knows nothing of the walk's order.
     On integer rays it does this in exact fractions, because those are the ties.
   - the colour table: a backward scan of the ops, at points and (latestIn, A″)
     over whole coarse cells, with mutants of edit-core.js for the second.
   - float64 counts: the last section. A count can't feel a voxel past 2^53, and
     realtimecsg.md §11.4 guessed that was harmless. It wasn't quite. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createStore, createCounts, EMPTY, FULL, FIRST_NODE, isFull, COUNT_EXACT_LEVEL } from '../dag-core.js';
import { place, pick, leaveSolid, breakTarget, placeTarget, boxOf, enclosesEye, reachOf, aimAt, aimInAir, boxEdges, createRepeat, PALETTE, MAX_BLOCK_LEVEL, createBlockTable, editedField, createEditLog, replay, OP_WORDS, BREAK } from '../edit-core.js';
import { expandChunk, keepCount } from '../chunk-core.js';
import { worldSnapshot, createJobRunner } from '../stream-core.js';
import { buildClay, clayDesc } from '../clay-core.js';
import { attrOf8, rgb8 } from '../attr-core.js';

function mulberry(seed){ let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* A world with some of everything: blobs, so faces, edges and hollows at once. */
function blobs(D, seed, n = 8){
  const R = 2 ** D, rand = mulberry(seed), occ = new Uint8Array(R ** 3);
  const list = Array.from({ length: n }, () => [rand() * R, rand() * R, rand() * R, R * (0.08 + rand() * 0.2)]);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
    for (const [a, b, c, r] of list) if ((x + 0.5 - a) ** 2 + (y + 0.5 - b) ** 2 + (z + 0.5 - c) ** 2 <= r * r){ occ[x + R * (y + R * z)] = 1; break; }
  return occ;
}
const randomTarget = (rand, D, levels) => {
  const level = levels[Math.floor(rand() * levels.length)], n = 2 ** (D - level);
  return { level, X: Math.floor(rand() * n), Y: Math.floor(rand() * n), Z: Math.floor(rand() * n) };
};
const fill = (arr, R, t, v) => {
  const { lo, hi } = boxOf(t);
  for (let z = lo[2]; z < hi[2]; z++) for (let y = lo[1]; y < hi[1]; y++) for (let x = lo[0]; x < hi[0]; x++) arr[x + R * (y + R * z)] = v;
};

/* ---- place ------------------------------------------------------------------ */
test('place equals a dense replay, and the id says so', () => {
  const D = 6, R = 64, rand = mulberry(11), occ = blobs(D, 1), store = createStore();
  let root = store.fromDense(occ, R).root;
  for (let i = 0; i < 400; i++){
    const t = randomTarget(rand, D, [0, 0, 0, 1, 2, 3, 5, 6]), solid = rand() < 0.6;
    fill(occ, R, t, solid ? 1 : 0);
    root = place(store, root, D, t.level, t.X, t.Y, t.Z, solid ? store.solid(t.level) : EMPTY);
    // Second store, so a node that only looks right in this one can't help.
    assert.equal(root, store.fromDense(occ, R).root, `op ${i}: the root isn't what these voxels intern to`);
    for (let id = FIRST_NODE; id <= store.maxId; id += 97)
      for (let o = 0; o < 8; o++) assert.ok(store.child(id, o) < id, 'a child interned after its parent');
  }
});

test('place in a deep world: the voxels replayed by hand, nothing else touched', () => {
  const D = 28, store = createStore(), c = 2 ** 27, rand = mulberry(5), voxels = new Map(), key = (x, y, z) => `${x},${y},${z}`;
  let root = EMPTY;
  for (let i = 0; i < 800; i++){
    const x = c + Math.floor(rand() * 16) - 8, y = c + Math.floor(rand() * 16) - 8, z = c + Math.floor(rand() * 16) - 8;
    const solid = rand() < 0.7;
    root = place(store, root, D, 0, x, y, z, solid ? FULL : EMPTY);
    if (solid) voxels.set(key(x, y, z), [x, y, z]); else voxels.delete(key(x, y, z));
  }
  assert.ok(voxels.size > 300);
  for (let z = c - 9; z < c + 9; z++) for (let y = c - 9; y < c + 9; y++) for (let x = c - 9; x < c + 9; x++)
    assert.equal(store.query(root, D, x, y, z), voxels.has(key(x, y, z)) ? 1 : 0, `(${x}, ${y}, ${z})`);
  assert.equal(createCounts(store).of(root), voxels.size);
});

test('a place that changes nothing returns the root and makes no node', () => {
  const D = 8, store = createStore(), { root } = store.fromField(D, (k, x, y) => (y + 1) * 2 ** k <= 128 ? 1 : y * 2 ** k >= 128 ? 0 : -1);
  const before = store.size, solid = store.solid(3);
  assert.equal(place(store, root, D, 3, 1, 1, 1, solid), root, 'solid on solid');
  assert.equal(place(store, root, D, 3, 1, 25, 1, EMPTY), root, 'air out of air');
  assert.equal(store.size, before, 'neither of those should have interned anything');
  assert.equal(place(store, EMPTY, D, 2, 3, 3, 3, EMPTY), EMPTY, 'nothing out of nothing');
});

test('putting a world back hands back the same root id', () => {
  const D = 10, store = createStore(), { root } = buildClay(clayDesc({ D, lump: 64 }), store);
  const a = place(store, root, D, 0, 3, 3, 3, FULL);
  assert.notEqual(a, root);
  assert.equal(place(store, a, D, 0, 3, 3, 3, EMPTY), root);
});

test('place refuses a cell outside the world', () => {
  const store = createStore();
  for (const [lev, X, Y, Z] of [[0, 64, 0, 0], [0, 0, -1, 0], [2, 0, 0, 16], [7, 0, 0, 0], [0, 1.5, 0, 0]])
    assert.throws(() => place(store, EMPTY, 6, lev, X, Y, Z, FULL), RangeError, `level ${lev} (${X}, ${Y}, ${Z})`);
  assert.throws(() => place(store, EMPTY, 31, 0, 0, 0, 0, FULL), RangeError);
});

/* ---- pick -------------------------------------------------------------------
   The oracle's rule, in its own words: of the solid voxels the ray spends a
   positive length inside, the one it enters first. Each is a box, so that's one
   interval per voxel, and those intervals are disjoint. */
function solidVoxels(occ, R){
  const out = [];
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) if (occ[x + R * (y + R * z)]) out.push([x, y, z]);
  return out;
}
function bruteFloat(voxels, o, d, tMax = Infinity, tMin = 0){
  let best = null, bestT = Infinity;
  for (const v of voxels){
    let tin = -Infinity, tout = Infinity, axis = -1, skip = false;
    for (let a = 0; a < 3 && !skip; a++){
      if (d[a] === 0){ if (o[a] < v[a] || o[a] >= v[a] + 1) skip = true; continue; }
      const t0 = (v[a] - o[a]) / d[a], t1 = (v[a] + 1 - o[a]) / d[a], near = Math.min(t0, t1), far = Math.max(t0, t1);
      if (near > tin){ tin = near; axis = a; }
      tout = Math.min(tout, far);
    }
    if (skip || !(tin < tout) || tout <= tMin || tin > tMax) continue;
    if (tin < bestT){ bestT = tin; best = { x: v[0], y: v[1], z: v[2], axis: tin < tMin ? -1 : axis, t: Math.max(tin, tMin) }; }
  }
  return best;
}
/* The same in exact fractions p / q over integers, q > 0: every number here is
   small, so products stay exact. No rounding can make or break a tie. */
function bruteExact(voxels, o, d){
  const lt = (a, b) => a[0] * b[1] < b[0] * a[1];   // a < b
  let best = null, bestT = null;
  for (const v of voxels){
    let tin = null, tout = null, axis = -1, skip = false;
    for (let a = 0; a < 3 && !skip; a++){
      if (d[a] === 0){ if (o[a] < v[a] || o[a] >= v[a] + 1) skip = true; continue; }
      const q = Math.abs(d[a]), s = Math.sign(d[a]), t0 = [s * (v[a] - o[a]), q], t1 = [s * (v[a] + 1 - o[a]), q];
      const near = lt(t0, t1) ? t0 : t1, far = lt(t0, t1) ? t1 : t0;
      if (tin === null || lt(tin, near)){ tin = near; axis = a; }
      if (tout === null || lt(far, tout)) tout = far;
    }
    if (skip || !lt(tin, tout) || tout[0] <= 0) continue;
    if (bestT === null || lt(tin, bestT)){ bestT = tin; best = { x: v[0], y: v[1], z: v[2], axis: tin[0] < 0 ? -1 : axis }; }
  }
  return best;
}
const same = (p, q, why) => {
  assert.equal(!p, !q, `${why}: pick says ${JSON.stringify(p)}, the oracle ${JSON.stringify(q)}`);
  if (p) assert.deepEqual([p.x, p.y, p.z, p.axis], [q.x, q.y, q.z, q.axis], why);
};

test('pick equals a brute force over every voxel, on random rays', () => {
  const D = 5, R = 32, occ = blobs(D, 3), store = createStore(), { root } = store.fromDense(occ, R), voxels = solidVoxels(occ, R), rand = mulberry(21);
  let hits = 0, inside = 0;
  for (let i = 0; i < 4000; i++){
    const o = [rand() * R * 1.6 - R * 0.3, rand() * R * 1.6 - R * 0.3, rand() * R * 1.6 - R * 0.3];
    const d = [rand() - 0.5, rand() - 0.5, rand() - 0.5];
    const p = pick(store, root, D, o, d), q = bruteFloat(voxels, o, d);
    same(p, q, `ray ${o} ${d}`);
    if (p){ hits++; if (p.axis < 0) inside++; }
  }
  assert.ok(hits > 300 && inside > 50, `the rays should do something: ${hits} hits, ${inside} from inside`);
});

/* tMin and leaveSolid (2026-11-21, the orbit camera in rock, docs/camera.md §7).
   leaveSolid's oracle in its own words: of the places the ray spends a positive
   length out of rock (an empty voxel, or outside the world's box), the first it's
   in; 0 if it starts outside. pick past it is the brute force with tMin. A world
   of blobs and one with a solid slab 16 deep under a pillar and blobs, whose
   solid nodes leaveSolid skips whole. */
function slabWorld(D){
  const R = 2 ** D, occ = blobs(D, 7, 12);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
    if (y < 16 || (x >= 10 && x < 13 && z >= 4 && z < 9 && y < 22)) occ[x + R * (y + R * z)] = 1;
  return occ;
}
function bruteLeave(occ, R, o, d){
  const piece = (lo, S) => {
    let tin = -Infinity, tout = Infinity;
    for (let a = 0; a < 3; a++){
      if (d[a] === 0){ if (o[a] < lo[a] || o[a] >= lo[a] + S) return null; continue; }
      const t0 = (lo[a] - o[a]) / d[a], t1 = (lo[a] + S - o[a]) / d[a];
      tin = Math.max(tin, Math.min(t0, t1)); tout = Math.min(tout, Math.max(t0, t1));
    }
    return tin < tout && tout > 0 ? [tin, tout] : null;
  };
  const world = piece([0, 0, 0], R);
  if (!world || world[0] > 0) return 0;
  let best = world[1];
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
    if (occ[x + R * (y + R * z)]) continue;
    const p = piece([x, y, z], 1);
    if (p) best = Math.min(best, Math.max(p[0], 0));
  }
  return best;
}
test('leaveSolid and pick past it equal brute forces, from inside rock and out', () => {
  for (const [name, D, occ] of [['blobs', 5, blobs(5, 3)], ['slab', 5, slabWorld(5)]]){
    const R = 2 ** D, store = createStore(), { root } = store.fromDense(occ, R), voxels = solidVoxels(occ, R), rand = mulberry(31);
    let inRock = 0, past = 0, deep = 0, heldAt = 0;
    for (let i = 0; i < 1500; i++){
      // Half the eyes in a solid voxel, the rest anywhere round the world.
      const v = i % 2 ? voxels[Math.floor(rand() * voxels.length)] : null;
      const o = v ? v.map(c => c + 0.05 + 0.9 * rand()) : [rand() * R * 1.6 - R * 0.3, rand() * R * 1.6 - R * 0.3, rand() * R * 1.6 - R * 0.3];
      const d = [rand() - 0.5, rand() - 0.5, rand() - 0.5];
      if (i % 50 === 7) d[i % 3] = 0;
      const t = leaveSolid(store, root, D, o, d), want = bruteLeave(occ, R, o, d);
      assert.ok(Math.abs(t - want) < 1e-9, `${name} ray ${o} ${d}: leaveSolid ${t}, the oracle ${want}`);
      const p = pick(store, root, D, o, d, { tMin: t }), q = bruteFloat(voxels, o, d, Infinity, t);
      same(p, q, `${name} ray ${o} ${d} past ${t}`);
      if (p) assert.ok(Math.abs(p.t - q.t) < 1e-9, `${name}: pick past ${t} at ${p.t}, the oracle ${q.t}`);
      // Any tMin, so a voxel holding the ray at tMin is met too (axis −1, hit at tMin).
      const m = rand() * R, pm = pick(store, root, D, o, d, { tMin: m }), qm = bruteFloat(voxels, o, d, Infinity, m);
      same(pm, qm, `${name} ray ${o} ${d} past ${m}`);
      if (pm) assert.ok(Math.abs(pm.t - qm.t) < 1e-9, `${name}: pick past ${m} at ${pm.t}, the oracle ${qm.t}`);
      if (pm && pm.axis < 0 && pm.t > 0) heldAt++;
      if (t > 0){ inRock++; if (p) past++; if (t > 3) deep++; }
    }
    assert.ok(inRock > 500 && past > 50, `${name}: the rays should do something: ${inRock} in rock, ${past} hits past it`);
    assert.ok(heldAt > 20, `${name}: only ${heldAt} rays held at tMin`);
    if (name === 'slab') assert.ok(deep > 100, `the slab: only ${deep} rays more than 3 deep`);
  }
  assert.equal(leaveSolid(createStore(), EMPTY, 4, [3, 3, 3], [1, 0, 0]), 0, 'an empty world');
  assert.equal(leaveSolid(createStore(), EMPTY, 4, [3, 3, 3], [0, 0, 0]), null, 'no direction');
});

test('pick equals exact arithmetic on integer rays: ties, edges and corners', () => {
  // Integer eyes on voxel corners, with small integer directions, so rays run
  // along faces and through edges and corners constantly. The sketch's 1e-4 hid
  // every one of these, and a stored 1/d would turn each into a coin flip.
  const D = 4, R = 16, occ = blobs(D, 9, 6), store = createStore(), { root } = store.fromDense(occ, R), voxels = solidVoxels(occ, R), rand = mulberry(31);
  let hits = 0, zeros = 0;
  for (let i = 0; i < 12000; i++){
    const o = [0, 1, 2].map(() => Math.floor(rand() * 28) - 6), d = [0, 1, 2].map(() => Math.floor(rand() * 7) - 3);
    if (!d[0] && !d[1] && !d[2]) continue;
    if (!d[0] || !d[1] || !d[2]) zeros++;
    const p = pick(store, root, D, o, d), q = bruteExact(voxels, o, d);
    same(p, q, `ray ${o} ${d}`);
    if (p) hits++;
  }
  assert.ok(hits > 1000 && zeros > 3000, `${hits} hits, ${zeros} with a zero component`);
});

test('pick: straight down an axis, negative zero, half-integer eyes', () => {
  const D = 4, store = createStore();
  const root = place(store, EMPTY, D, 0, 5, 3, 7, FULL);
  const at = (o, d) => { const h = pick(store, root, D, o, d); return h && [h.x, h.y, h.z, h.axis, h.normal, h.t]; };
  assert.deepEqual(at([5.5, 10, 7.5], [0, -1, 0]), [5, 3, 7, 1, 1, 6]);
  assert.deepEqual(at([5.5, 10, 7.5], [-0, -1, -0]), [5, 3, 7, 1, 1, 6]);
  assert.deepEqual(at([0, 3.5, 7.5], [1, 0, 0]), [5, 3, 7, 0, -1, 5]);
  assert.deepEqual(at([5.5, 3.5, 20], [0, 0, -2]), [5, 3, 7, 2, 1, 6]);
  // Along a face: x = 5 is this voxel's own low face, so it's in; x = 6 isn't.
  assert.deepEqual(at([5, 10, 7.5], [0, -1, 0]), [5, 3, 7, 1, 1, 6]);
  assert.equal(at([6, 10, 7.5], [0, -1, 0]), null);
  // From inside, then pointing away from a voxel just behind the eye.
  assert.deepEqual(at([5.5, 3.5, 7.5], [1, 0, 0]), [5, 3, 7, -1, 0, 0]);
  assert.equal(at([6.5, 3.5, 7.5], [1, 0, 0]), null);
  // From exactly on the far face going away: no length inside, no hit.
  assert.equal(at([6, 3.5, 7.5], [1, 0, 0]), null);
  // Looking at it from a face it touches: the voxel starts here, entered at 0.
  assert.deepEqual(at([5, 3.5, 7.5], [1, 0, 0]), [5, 3, 7, 0, -1, 0]);
});

test('pick: nothing to hit, or nothing to go on', () => {
  const D = 4, store = createStore(), root = store.solid(D);
  assert.equal(pick(store, EMPTY, D, [0, 0, 0], [1, 1, 1]), null, 'an empty world');
  assert.equal(pick(store, root, D, [1, 1, 1], [0, 0, 0]), null, 'no direction');
  for (const v of [NaN, Infinity]){
    assert.equal(pick(store, root, D, [v, 1, 1], [1, 0, 0]), null);
    assert.equal(pick(store, root, D, [-1, 1, 1], [v, 0, 0]), null);
  }
  assert.equal(pick(store, root, D, [-5, 1, 1], [-1, 0, 0]), null, 'pointing away from the world');
  assert.equal(pick(store, root, D, [-5, 20, 1], [1, 0, 0]), null, 'a miss along an axis');
  // A component so small its t overflows: another one carries the ray, and alone
  // it's a miss rather than a NaN (the hit is past any t a double can hold).
  assert.equal(pick(store, root, D, [1.5, 20, 1.5], [5e-324, -1, 0]).y, 15);
  assert.equal(pick(store, root, D, [-1, 1, 1], [5e-324, 0, 0]), null);
});

test('pick: a world\'s own face reports an entry, and tMax is a reach', () => {
  const D = 4, store = createStore(), root = store.solid(D);
  const h = pick(store, root, D, [-3, 1.5, 1.5], [1, 0, 0]);
  assert.deepEqual([h.x, h.axis, h.normal, h.t], [0, 0, -1, 3]);
  assert.equal(pick(store, root, D, [-3, 1.5, 1.5], [1, 0, 0], { tMax: 2.99 }), null);
  assert.equal(pick(store, root, D, [-3, 1.5, 1.5], [1, 0, 0], { tMax: 3 }).x, 0);
  const stats = {};
  pick(store, root, D, [-3, 1.5, 1.5], [1, 0, 0], { stats });
  assert.equal(stats.visited, D + 1, 'the first path down is the hit, in a solid world');
});

test('pick and place at depth: a build by hand at D = 28, brute forced', () => {
  const D = 28, c = 2 ** 27, store = createStore(), rand = mulberry(77), voxels = [];
  let root = EMPTY;
  for (let i = 0; i < 400; i++){
    const v = [c + Math.floor(rand() * 24) - 12, c + Math.floor(rand() * 24) - 12, c + Math.floor(rand() * 24) - 12];
    root = place(store, root, D, 0, v[0], v[1], v[2], FULL);
    voxels.push(v);
  }
  let hits = 0;
  for (let i = 0; i < 1500; i++){
    const o = [c + rand() * 80 - 40, c + rand() * 80 - 40, c + rand() * 80 - 40];
    const d = [c + rand() * 24 - 12 - o[0], c + rand() * 24 - 12 - o[1], c + rand() * 24 - 12 - o[2]];
    const p = pick(store, root, D, o, d);
    same(p, bruteFloat(voxels, o, d), `ray ${o} ${d}`);
    if (p) hits++;
  }
  assert.ok(hits > 200, `${hits} hits`);
});

/* ---- targets ---------------------------------------------------------------- */
test('break is the block holding the hit, place the one past the face', () => {
  const hit = { x: 37, y: 18, z: 9, t: 2, axis: 1, normal: 1 };
  assert.deepEqual(breakTarget(hit, 0), { level: 0, X: 37, Y: 18, Z: 9 });
  assert.deepEqual(breakTarget(hit, 3), { level: 3, X: 4, Y: 2, Z: 1 });
  assert.deepEqual(placeTarget(hit, 0, 8), { level: 0, X: 37, Y: 19, Z: 9 });
  assert.deepEqual(placeTarget(hit, 3, 8), { level: 3, X: 4, Y: 2, Z: 1 }, 'the voxel past the face is in the same side-8 block');
  assert.deepEqual(placeTarget({ ...hit, y: 23 }, 3, 8), { level: 3, X: 4, Y: 3, Z: 1 }, 'and across its boundary in the next');
  assert.deepEqual(placeTarget({ x: 8, y: 0, z: 0, axis: 0, normal: -1 }, 3, 8), { level: 3, X: 0, Y: 0, Z: 0 }, 'the normal can be negative');
});

test('place refuses from inside and past the world\'s edge', () => {
  assert.equal(placeTarget({ x: 3, y: 3, z: 3, axis: -1, normal: 0 }, 0, 8), null, 'no face was crossed');
  assert.equal(placeTarget({ x: 0, y: 3, z: 3, axis: 0, normal: -1 }, 0, 8), null);
  assert.equal(placeTarget({ x: 255, y: 3, z: 3, axis: 0, normal: 1 }, 0, 8), null);
  assert.equal(placeTarget({ x: 3, y: 255, z: 3, axis: 1, normal: 1 }, 2, 8), null);
  assert.deepEqual(placeTarget({ x: 254, y: 3, z: 3, axis: 0, normal: 1 }, 0, 8), { level: 0, X: 255, Y: 3, Z: 3 });
});

test('enclosesEye: the block\'s closed box', () => {
  const t = { level: 2, X: 1, Y: 1, Z: 1 };
  assert.deepEqual(boxOf(t), { lo: [4, 4, 4], hi: [8, 8, 8] });
  for (const e of [[6, 6, 6], [4, 4, 4], [8, 8, 8], [4, 8, 6]]) assert.ok(enclosesEye(t, e), `${e}`);
  for (const e of [[3.9, 6, 6], [6, 8.1, 6], [6, 6, 100]]) assert.ok(!enclosesEye(t, e), `${e}`);
});

test('aimAt: one call for the outline and the click', () => {
  const D = 10, c = 512, store = createStore(), root = place(store, EMPTY, D, 0, c, c, c, FULL);
  const a = aimAt(store, root, D, [c + 0.5, c + 40, c + 0.5], [0, -1, 0], 0);
  assert.deepEqual(a.breakAt, { level: 0, X: c, Y: c, Z: c });
  assert.deepEqual(a.placeAt, { level: 0, X: c, Y: c + 1, Z: c });
  assert.equal(aimAt(store, root, D, [c + 0.5, c + 129.5, c + 0.5], [0, -1, 0], 0), null, 'side 1 reaches 128');
  assert.ok(aimAt(store, root, D, [c + 0.5, c + 129.5, c + 0.5], [0, -1, 0], 1), 'side 2 reaches 256');
  assert.equal(reachOf(3), 1024);
  // The eye in the block it would place, so breaking still works and placing doesn't.
  const b = aimAt(store, root, D, [c + 0.5, c + 1.5, c + 0.5], [0, -1, 0], 0);
  assert.equal(b.placeAt, null);
  assert.deepEqual(b.breakAt, { level: 0, X: c, Y: c, Z: c });
  const big = aimAt(store, root, D, [c + 0.5, c + 5, c + 0.5], [0, -1, 0], 4);
  assert.equal(big.placeAt, null, 'a side-16 block around the eye');
  assert.deepEqual(aimAt(store, EMPTY, D, [c, c, c], [0, -1, 0], 0), null);
});

test('every click on a surface changes the world: 0 of thousands left the root', () => {
  // §11.1's claim, on real picks, and only a ray through an exact edge can break
  // it. Random rays don't find those, and the log's no-change rule handles them.
  const D = 10, store = createStore();
  let { root } = buildClay(clayDesc({ D, lump: 64 }), store);
  const c = 512, rand = mulberry(8);
  let clicks = 0;
  for (let i = 0; i < 3000; i++){
    const a = rand() * 6.283, e = (rand() - 0.5) * 3, r = 60 + rand() * 30;
    const o = [c + r * Math.cos(e) * Math.cos(a), c + r * Math.sin(e), c + r * Math.cos(e) * Math.sin(a)];
    const d = [c + (rand() - 0.5) * 30 - o[0], c + (rand() - 0.5) * 30 - o[1], c + (rand() - 0.5) * 30 - o[2]];
    const aim = aimAt(store, root, D, o, d, [0, 0, 2][i % 3]);
    if (!aim) continue;
    const placing = rand() < 0.6, t = placing ? aim.placeAt : aim.breakAt;
    if (!t) continue;
    const out = place(store, root, D, t.level, t.X, t.Y, t.Z, placing ? store.solid(t.level) : EMPTY);
    assert.notEqual(out, root, `click ${i} changed nothing: ${JSON.stringify(aim)}`);
    root = out;
    clicks++;
  }
  assert.ok(clicks > 2000, `${clicks} clicks`);
});

/* ---- the colour table --------------------------------------------------------- */
test('the table equals a backward scan, across block sizes', () => {
  const rand = mulberry(101), ops = [], t = createBlockTable();
  for (let i = 0; i < 4000; i++){
    const l = [0, 0, 0, 3, 5][Math.floor(rand() * 5)];
    const X = Math.floor(rand() * 256) >> l, Y = Math.floor(rand() * 256) >> l, Z = Math.floor(rand() * 256) >> l;
    ops.push([l, X, Y, Z, i]); t.add(l, X, Y, Z, i, i);
  }
  for (let i = 0; i < 20000; i++){
    const x = rand() * 256, y = rand() * 256, z = rand() * 256;
    let want = -1;
    for (let j = ops.length - 1; j >= 0; j--){
      const [l, X, Y, Z, c] = ops[j];
      if ((Math.floor(x) >> l) === X && (Math.floor(y) >> l) === Y && (Math.floor(z) >> l) === Z){ want = c; break; }
    }
    assert.equal(t.lookup(x, y, z), want, `(${x}, ${y}, ${z})`);
  }
});

test('the table: growing past its first size loses nothing, and a re-placed cell takes one entry', () => {
  const t = createBlockTable(), N = 20000;
  assert.equal(t.lookup(1, 1, 1), -1, 'an empty table');
  for (let i = 0; i < N; i++) t.add(0, i, i & 7, i >> 3, i & 0xffffff, i);
  assert.equal(t.used, N);
  assert.ok(t.bytes() > 4096 * 24, 'it grew');
  for (let i = 0; i < N; i += 37) assert.equal(t.lookup(i + 0.5, (i & 7) + 0.5, (i >> 3) + 0.5), i);
  assert.equal(t.lookup(N + 1, 0, 0), -1);
  t.add(0, 3, 3, 0, 77, N);
  assert.equal(t.used, N, 'an overwrite isn\'t a new entry');
  assert.equal(t.lookup(3, 3, 0), 77);
  assert.deepEqual(t.sizes, [0]);
});

test('a coordinate at the deep end of the world still has its own entry', () => {
  const t = createBlockTable(), far = 2 ** 28 - 1;
  t.add(0, far, far, far, 5, 0);
  t.add(6, far >> 6, far >> 6, far >> 6, 6, 1);
  assert.equal(t.lookup(far + 0.5, far + 0.5, far + 0.5), 6, 'the later, coarser block');
  assert.equal(t.lookup(far - 64 + 0.5, far, far), -1);
  assert.equal(t.lookup(far - 1 + 0.5, far, far), 6);
});

/* A coarse cell's latest block (latestIn, docs/edit-saved-log.md §5): the
   latest op whose block has a voxel in the cell, by a backward scan that tests
   the two boxes for overlap, so it knows nothing of nesting or the index. Asked
   before any add (an empty index), after a first query built the index (so the
   later adds go through `add`), at the origin's cells, at every level up to
   past the world, across a sync to a new epoch, and with a block re-placed. */
function latestScan(ops, l, X, Y, Z){
  const lo = [X, Y, Z].map(v => v * 2 ** l), s = 2 ** l;
  for (let j = ops.length - 1; j >= 0; j--){
    const [k, bx, by, bz, c] = ops[j], b = 2 ** k, blo = [bx * b, by * b, bz * b];
    if ([0, 1, 2].every(i => blo[i] < lo[i] + s && lo[i] < blo[i] + b)) return [c, j];
  }
  return [-1, -1];
}
function latestSuite(createBlockTable, n = 1500, asks = 6000){
  const rand = mulberry(77), t = createBlockTable(), ops = [];
  if (t.latestIn(3, 1, 1, 1) !== -1 || t.seq !== -1) throw new Error('an empty table has a block');
  const ask = (count, top) => {
    for (let i = 0; i < count; i++){
      const l = Math.floor(rand() * (top + 1)), n = 256 >> Math.min(8, l), pick = () => rand() < 0.15 ? 0 : Math.floor(rand() * Math.max(1, n));
      const X = pick(), Y = pick(), Z = pick(), [want, seq] = latestScan(ops, l, X, Y, Z), got = t.latestIn(l, X, Y, Z);
      if (got !== want || t.seq !== seq) throw new Error(`level ${l} cell ${X},${Y},${Z}: ${got} (op ${t.seq}), the scan ${want} (op ${seq})`);
    }
  };
  const put = count => {
    for (let i = 0; i < count; i++){
      const k = [0, 0, 0, 1, 2, 3, 5][Math.floor(rand() * 7)], m = 256 >> k;
      // Clumped near a few spots, so cells hold several blocks of several sizes, and a re-place now and then.
      const c = Math.floor(rand() * 3) * 80, at = () => Math.floor(Math.min(255, c + rand() * 48) / 2 ** k);
      const op = rand() < 0.05 && ops.length ? ops[Math.floor(rand() * ops.length)].slice(0, 4) : [k, at(), at(), at()];
      ops.push([...op, ops.length * 7 + 1]); t.add(op[0], op[1], op[2], op[3], ops.length * 7 - 6, ops.length - 1);
    }
  };
  put(n / 2); ask(asks / 2, 10); put(n / 2); ask(asks / 2, 10);
  // A new epoch empties it, index and all.
  t.sync({ epoch: 1, from: 0, count: 1, ops: new Int32Array([0, 9, 9, 9, 42]) });
  if (t.latestIn(4, 0, 0, 0) !== 42 || t.latestIn(4, 1, 0, 0) !== -1 || t.latestIn(0, 9, 9, 9) !== 42) throw new Error('a new epoch kept the old blocks or lost the new one');
  return t;
}
test('latestIn: a coarse cell\'s latest block equals a backward scan of the ops', () => {
  const t = latestSuite(createBlockTable);
  assert.ok(t.indexed > 0, 'the index was built');
});

test('latestIn: the index is built only when asked, and is about a seventh of the table on a clump', () => {
  const t = createBlockTable();
  for (let i = 0; i < 20000; i++) t.add(0, i & 31, (i >> 5) & 31, i >> 10, i, i);
  assert.equal(t.indexed, 0, 'no index before latestIn');
  const before = t.bytes();
  assert.equal(t.latestIn(5, 0, 0, 0), 19999);
  // 20,000 voxels in a 32×32×20 clump: 2,560 + 320 + 40 + … cells above them.
  assert.ok(t.indexed < 20000 * 0.2, `${t.indexed} index entries`);
  assert.ok(t.bytes() > before);
});

const LATEST_MUTANTS = [
  ['blocks inside the cell ignored', 'const h = index.find(l, X, Y, Z);', 'const h = -1;'],
  ['the origin\'s cells ignored', 'if ((X | Y | Z) === 0){ best = originSeq[l]', 'if (false){ best = originSeq[l]'],
  ['the index keeps the first block, not the latest', 'else if (latest && vals[h * 2] >= seq) return;', 'else if (latest) return;'],
  ['adds after the first query left out', 'if (index) climb(l, X, Y, Z, colour, seq);', ''],
  ['coarser blocks ignored', 'if (k < l) continue;', 'continue;'],
  ['a block the cell\'s size ignored', 'if (k < l) continue;', 'if (k <= l) continue;'],
  ['the climb starts a level up', 'for (let m = l; m < TOP_LEVEL;', 'for (let m = l + 1; m < TOP_LEVEL;'],
  ['the origin from the level above', 'for (let k = m; k < TOP_LEVEL; k++) if (seq > originSeq[k])', 'for (let k = m + 1; k < TOP_LEVEL; k++) if (seq > originSeq[k])'],
  ['a new epoch keeps the index', 'map = createCellMap(); index = null;', 'map = createCellMap();'],
];
test('latestIn: every mutant of edit-core.js is caught', async t => {
  const src = readFileSync(new URL('../edit-core.js', import.meta.url), 'utf8'), dir = mkdtempSync(join(tmpdir(), 'edit-core-mutants-'));
  const dag = pathToFileURL(new URL('../dag-core.js', import.meta.url).pathname).href;
  try {
    for (const [k, [name, from, to]] of LATEST_MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in edit-core.js`);
      const file = join(dir, `${k}.mjs`);
      writeFileSync(file, src.replace(from, to).replace("from './dag-core.js'", `from '${dag}'`));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { latestSuite(M.createBlockTable, 600, 3000); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.slice(0, 160)}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/* ---- the log, and a twin world held by hand ---------------------------------- */
test('the log: dense twin through places, breaks, undos and redos', () => {
  // A dense occupancy and a dense colour, both replayed by hand, with their own
  // undo stack of whole arrays. Solid voxels' colours must match the table, and
  // the root must be what the voxels intern to, at every step.
  const D = 5, R = 32, base = (x, y, z) => rgb8(x * 8, y * 8, z * 8), rand = mulberry(303);
  const occ0 = blobs(D, 12, 5), store = createStore(), start = store.fromDense(occ0, R).root;
  const log = createEditLog(start), table = createBlockTable(), field = editedField(base, table);
  let occ = occ0.slice(), col = new Int32Array(R ** 3).fill(-1);
  const undoStack = [], redoStack = [];
  let undos = 0, redos = 0, noops = 0;
  for (let i = 0; i < 600; i++){
    const r = rand();
    if (r < 0.1 && log.canUndo){
      assert.ok(log.undo());
      redoStack.push([occ, col]); [occ, col] = undoStack.pop(); undos++;
    } else if (r < 0.25 && log.canRedo){
      assert.ok(log.redo());
      undoStack.push([occ, col]); [occ, col] = redoStack.pop(); redos++;
    } else {
      const t = randomTarget(rand, D, [0, 0, 1, 2, 3]), colour = rand() < 0.65 ? Math.floor(rand() * 0xffffff) : BREAK;
      const occ2 = occ.slice(), col2 = col.slice();
      fill(occ2, R, t, colour === BREAK ? 0 : 1);
      if (colour !== BREAK) fill(col2, R, t, colour);
      const changed = colour === BREAK ? log.erase(store, D, t) : log.place(store, D, t, colour);
      const differs = occ.some((v, j) => v !== occ2[j]);
      assert.equal(!!changed, differs, `op ${i}: whether it changed`);
      if (changed){ undoStack.push([occ, col]); redoStack.length = 0; occ = occ2; col = col2; }
      else noops++;
    }
    assert.equal(log.root, store.fromDense(occ, R).root, `op ${i}: the root`);
    assert.equal(log.count, undoStack.length, `op ${i}: the count`);
    assert.equal(log.canRedo, redoStack.length > 0);
    assert.equal(replay(store, D, start, log.ops()), log.root, `op ${i}: replay`);
    if (i % 11 === 0){
      table.sync(log.delta(table.epoch, table.seen));
      for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
        const j = x + R * (y + R * z);
        if (occ[j]) assert.equal(field(x + 0.5, y + 0.5, z + 0.5), col[j] >= 0 ? col[j] : base(x + 0.5, y + 0.5, z + 0.5), `op ${i}: colour at (${x}, ${y}, ${z})`);
      }
    }
  }
  assert.ok(undos > 30 && redos > 5 && noops > 3, `undos ${undos}, redos ${redos}, no-ops ${noops}`);
});

test('a block broken and placed in another colour: the root is back, the colour isn\'t', () => {
  // §5's trap and §11.5's everyday case. A stamp reads node ids, so it sees
  // nothing here: step 3 has to dirty by box, and this is the half that shows why.
  const D = 8, store = createStore(), base = () => 0x123456;
  const start = buildClay(clayDesc({ D, lump: 64 }), store).root;
  const t = { level: 0, X: 3, Y: 3, Z: 3 }, log = createEditLog(start), table = createBlockTable(), field = editedField(base, table);
  log.place(store, D, t, 0xff0000);
  const red = log.root;
  table.sync(log.delta(table.epoch, table.seen));
  assert.equal(field(3.5, 3.5, 3.5), 0xff0000);
  log.erase(store, D, t);
  assert.equal(log.root, start, 'broken: the root is what it was');
  log.place(store, D, t, 0x0000ff);
  assert.equal(log.root, red, 'placed again: the same root as the red one');
  table.sync(log.delta(table.epoch, table.seen));
  assert.equal(field(3.5, 3.5, 3.5), 0x0000ff, 'and a different colour');
  assert.equal(log.count, 3, 'three real ops, though the root repeats');
  assert.notEqual(log.rootAt(0), log.rootAt(1));
  assert.equal(log.rootAt(0), log.rootAt(2));
});

test('a block swallows what it covers, and undo gives it back', () => {
  const D = 6, store = createStore(), field0 = () => 7;
  const start = store.fromDense(new Uint8Array(64 ** 3).fill(1), 64).root;
  const edge = place(store, start, D, 0, 1, 1, 1, EMPTY);   // a hole, so the big block changes something
  const log = createEditLog(edge), table = createBlockTable(), f = editedField(field0, table);
  assert.ok(log.place(store, D, { level: 3, X: 0, Y: 0, Z: 0 }, 0xabc));
  table.sync(log.delta(table.epoch, table.seen));
  assert.equal(f(1.5, 1.5, 1.5), 0xabc);
  assert.equal(f(7.5, 7.5, 7.5), 0xabc, 'its whole cell is that colour');
  assert.equal(f(8.5, 7.5, 7.5), 7, 'and nothing past the cell');
  assert.ok(log.undo());
  table.sync(log.delta(table.epoch, table.seen));
  assert.equal(log.root, edge);
  assert.equal(f(7.5, 7.5, 7.5), 7);
});

test('a click that changes nothing isn\'t an op: nothing to undo, redo kept', () => {
  const D = 6, store = createStore(), start = store.solid(D), log = createEditLog(start);
  assert.equal(log.place(store, D, { level: 0, X: 1, Y: 1, Z: 1 }, 5), null, 'solid on solid: no recolour, by decision');
  assert.equal(log.count, 0);
  assert.ok(log.erase(store, D, { level: 0, X: 1, Y: 1, Z: 1 }));
  assert.ok(log.undo());
  assert.equal(log.place(store, D, { level: 0, X: 2, Y: 2, Z: 2 }, 5), null);
  assert.ok(log.canRedo, 'a no-op keeps the redo steps');
  assert.ok(log.redo());
  assert.equal(log.undo() && log.undo(), null, 'nothing before the first op');
  assert.equal(log.root, start);
  for (const bad of [-1, 0x1000000, 1.5, NaN, undefined])
    assert.throws(() => log.place(store, D, { level: 0, X: 1, Y: 1, Z: 1 }, bad), RangeError, `colour ${bad}`);
});

test('a table falling behind catches up, and an undone op can\'t stay in it', () => {
  // The worker's side: it takes deltas when it can, not one per op. The trap is
  // undo-then-a-different-place, which leaves the same count with a new op on
  // the end; the epoch is what makes that a rebuild.
  const D = 6, store = createStore(), log = createEditLog(EMPTY), rand = mulberry(404), behind = createBlockTable();
  const scan = (x, y, z) => {
    const ops = log.ops();
    for (let j = log.count - 1; j >= 0; j--){
      const i = j * OP_WORDS, l = ops[i];
      if (ops[i + 4] === BREAK) continue;
      if ((x >> l) === ops[i + 1] && (y >> l) === ops[i + 2] && (z >> l) === ops[i + 3]) return ops[i + 4];
    }
    return -1;
  };
  let rebuilds = 0, epochSeen = behind.epoch;
  for (let i = 0; i < 3000; i++){
    const r = rand();
    if (r < 0.1) log.undo();
    else if (r < 0.15) log.redo();
    else if (r < 0.25) log.erase(store, D, randomTarget(rand, D, [0, 1]));
    else log.place(store, D, randomTarget(rand, D, [0, 0, 1, 2]), Math.floor(rand() * 0xffffff));
    if (rand() < 0.25){
      behind.sync(log.delta(behind.epoch, behind.seen));
      if (behind.epoch !== epochSeen){ rebuilds++; epochSeen = behind.epoch; }
      assert.equal(behind.seen, log.count);
      for (let k = 0; k < 200; k++){
        const x = Math.floor(rand() * 64), y = Math.floor(rand() * 64), z = Math.floor(rand() * 64);
        assert.equal(behind.lookup(x + 0.5, y + 0.5, z + 0.5), scan(x, y, z), `after op ${i} at (${x}, ${y}, ${z})`);
      }
    }
  }
  assert.ok(rebuilds > 20, `${rebuilds} rebuilds`);
  // A delta that doesn't start where the table stopped has lost ops.
  const t = createBlockTable(), L = createEditLog(EMPTY);
  L.place(store, D, { level: 0, X: 0, Y: 0, Z: 0 }, 1);
  L.place(store, D, { level: 0, X: 1, Y: 0, Z: 0 }, 2);
  assert.throws(() => t.sync(L.delta(L.epoch, 1)), /starts at 1/);
  L.undo();
  assert.throws(() => t.sync({ epoch: L.epoch, from: 1, count: 1, ops: new Int32Array(0) }), /new epoch/);
});

test('the log\'s buffers grow past their first size', () => {
  const D = 16, store = createStore(), log = createEditLog(EMPTY), n = 1000;
  for (let i = 0; i < n; i++) assert.ok(log.place(store, D, { level: 0, X: i, Y: 0, Z: 0 }, i));
  assert.equal(log.count, n);
  assert.equal(replay(createStore(), D, EMPTY, log.ops()) > 0, true);
  assert.equal(replay(store, D, EMPTY, log.ops()), log.root);
  const ops = log.ops();
  for (let i = 0; i < n; i += 97) assert.deepEqual([...ops.subarray(i * OP_WORDS, (i + 1) * OP_WORDS)], [0, i, 0, 0, i]);
});

/* ---- colour through a real job -------------------------------------------------
   The field goes through expandChunk as any world's does. So every word it emits
   at lod 0 and lod 1, where the mean is exact (meanDepth 1), must equal the dense
   twin's, whichever block sizes are mixed in. */
test('the edited field through expandChunk equals a dense twin\'s words, lod 0 and 1', () => {
  const D = 7, R = 128, rand = mulberry(17), occ = new Uint8Array(R ** 3), col = new Int32Array(R ** 3).fill(-1);
  for (let z = 0; z < R; z++) for (let y = 0; y < 40; y++) for (let x = 0; x < R; x++) occ[x + R * (y + R * z)] = 1;
  const base = (x, y, z) => rgb8(Math.floor(x) * 2, 90, Math.floor(z) * 2);
  const store = createStore(), start = store.fromDense(occ, R).root;
  const log = createEditLog(start), table = createBlockTable();
  for (let i = 0; i < 500; i++){
    const t = randomTarget(rand, D, [0, 0, 0, 1, 2, 3]);
    t.Y = Math.min(t.Y, Math.floor(70 / 2 ** t.level));
    if (rand() < 0.75){
      // Solid on solid isn't an op, so it doesn't recolour: the twin has to agree.
      const c = Math.floor(rand() * 0xffffff);
      if (log.place(store, D, t, c)){ fill(occ, R, t, 1); fill(col, R, t, c); }
    } else { log.erase(store, D, t); fill(occ, R, t, 0); }
  }
  table.sync(log.delta());
  const counts = createCounts(store), root = log.root, field = editedField(base, table);
  assert.equal(root, store.fromDense(occ, R).root);
  const voxelColour = (x, y, z) => { const c = col[x + R * (y + R * z)]; return c >= 0 ? c : base(x + 0.5, y + 0.5, z + 0.5); };
  let words = 0;
  for (const lod of [0, 1]){
    const span = 64 * 2 ** lod, n = R / span;
    for (let cz = 0; cz < n; cz++) for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++){
      const c = expandChunk(store, root, D, { lod, cx, cy, cz }, { counts, lodRule: lod ? 'adaptive' : 'any', seams: true, colour: field, meanDepth: 1 });
      for (let i = 0; i < c.records.length; i++){
        const m = c.records[i] & 0x3ffff;
        let x = 0, y = 0, z = 0;
        for (let b = 0; b < 6; b++){ x |= (m >> 3 * b & 1) << b; y |= (m >> 3 * b + 1 & 1) << b; z |= (m >> 3 * b + 2 & 1) << b; }
        const s = 2 ** lod, X = (cx * 64 + x) * s, Y = (cy * 64 + y) * s, Z = (cz * 64 + z) * s;
        let r = 0, g = 0, b = 0, w = 0;
        for (let e = 0; e < s; e++) for (let f = 0; f < s; f++) for (let h = 0; h < s; h++){
          if (!occ[X + h + R * (Y + f + R * (Z + e))]) continue;
          const v = voxelColour(X + h, Y + f, Z + e);
          r += v & 255; g += v >> 8 & 255; b += v >> 16 & 255; w++;
        }
        assert.equal(c.attrs[i], attrOf8(r / w, g / w, b / w), `lod ${lod}, chunk (${cx}, ${cy}, ${cz}), cell (${x}, ${y}, ${z})`);
        words++;
      }
    }
  }
  assert.ok(words > 3000, `${words} words`);
});

/* ---- float64 counts: can a coarse job hide a real change? -----------------------
   realtimecsg.md §11.4 worried about this and guessed no, from reading the code.
   The chunk's own count can't feel a voxel from lod 12 up, since 8^(12 + 6) = 2^54.
   Two tests asked "is this node full?" by comparing that count, and the answer
   decides real output:

   - the buried-chunk shortcut, on the chunk and its six neighbours (lod 12 up);
   - the seam tail, on a boundary cell's coarser neighbour (lod 17 up).

   With a hole the count couldn't feel, the shortcut said "nothing to draw" where
   expandChunk draws 4 tail records, which breaks the rule that a job is
   expandChunk. docs/edit-log.md §2 tells it. Both tests now ask isFull, and these
   tests hold it, across the whole range of lods on a D = 28 world.

   The oracle is scale: a world of solid with a hole, at the same place relative
   to its cells, must expand to the same records at every lod. Records are
   chunk-relative, and lods up to 11 have exact counts, so lod 8 is the truth and
   every coarser lod is held to it, through both the runner and expandChunk. */
const D_DEEP = 28, LODS = [8, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];   // 21 has only 2 chunks a side: (1, 1, 1) touches the world's walls
const solidWithHoles = (store, holes) => {
  let root = store.solid(D_DEEP);
  for (const [level, x, y, z] of holes) root = place(store, root, D_DEEP, level, x >> level, y >> level, z >> level, EMPTY);
  return root;
};
const snapOf = (store, root, counts) => worldSnapshot(store, root, D_DEEP, { counts });
const JOB = { cx: 1, cy: 1, cz: 1, lodRule: 'adaptive', kind: 'records' };
/* Where a hole goes, as a function of the lod: a place relative to the chunk, as
   cells (fractions of a chunk would scale wrongly). The `self` hole sits inside
   this chunk's own cell; `across` in the +x neighbour, in the cell that faces us. */
const PLACES = {
  self: span => [span + span / 2, span + span / 2, span + span / 2],
  across: span => [2 * span, span + span / 2, span + span / 2],
  below: span => [span + span / 2, span - 1, span + span / 2],
  corner: span => [span, span, span],
};

test('the counts really can\'t feel it: the trap is real', () => {
  const store = createStore(), root = solidWithHoles(store, [[0, 2 ** 20, 2 ** 20, 2 ** 20]]);
  const counts = createCounts(store);
  // Walk to the holed node at level 18: 2^54 − 1 rounds to 2^54.
  let id = root;
  for (let k = D_DEEP - 1; k >= 18; k--) id = store.child(id, ((2 ** 20 >> k) & 1) | ((2 ** 20 >> k) & 1) << 1 | ((2 ** 20 >> k) & 1) << 2);
  assert.notEqual(id, store.solid(18), 'this node has a hole');
  assert.equal(counts.of(id), 8 ** 18, 'and its count can\'t tell');
  assert.equal(isFull(store, counts, id, 18), false, 'isFull can');
  assert.equal(isFull(store, counts, store.solid(18), 18), true);
});

test('isFull against exact counts: holes, blocks and big sparse nodes, every level', () => {
  const rand = mulberry(66), store = createStore();
  // Exact counts in BigInt, walking the same store. Nothing float64 can touch it.
  const exact = new Map([[EMPTY, 0n], [FULL, 1n]]);
  const exactOf = id => {
    if (exact.has(id)) return exact.get(id);
    let c = 0n;
    for (let o = 0; o < 8; o++) c += exactOf(store.child(id, o));
    exact.set(id, c);
    return c;
  };
  const walk = (id, k, seen, visit) => {
    if (id < FIRST_NODE || seen.has(id)) return;
    seen.add(id); visit(id, k);
    for (let o = 0; o < 8; o++) walk(store.child(id, o), k - 1, seen, visit);
  };
  let holed = 0, solid = 0, checked = 0;
  for (let i = 0; i < 60; i++){
    let root = rand() < 0.8 ? store.solid(D_DEEP) : EMPTY;
    for (let j = 0; j < 6; j++){
      const t = randomTarget(rand, D_DEEP, [0, 0, 0, 1, 4, 9, 12, 16, 20, 23]);
      root = place(store, root, D_DEEP, t.level, t.X, t.Y, t.Z, rand() < 0.7 ? EMPTY : store.solid(t.level));
    }
    const counts = createCounts(store);
    walk(root, D_DEEP, new Set(), (id, k) => {
      const truth = exactOf(id) === 8n ** BigInt(k);
      assert.equal(isFull(store, counts, id, k), truth, `node ${id} at level ${k}, ${exactOf(id)} voxels`);
      checked++;
      if (truth) solid++;
      else if (counts.of(id) === 8 ** k) holed++;
    });
  }
  assert.ok(checked > 2000 && solid > 20 && holed > 50, `${checked} nodes, ${solid} solid, ${holed} holed and float-blind`);
  assert.equal(COUNT_EXACT_LEVEL, 17);
  // Why 17: the largest level whose every sum is exact. Below it nothing rounds.
  assert.equal(2 ** 51 - 1 + 1, 2 ** 51);
  assert.notEqual(2 ** 54 - 2, 2 ** 54);
  assert.equal(2 ** 54 - 1, 2 ** 54);
});

for (const [where, at] of Object.entries(PLACES)){
  test(`a one-voxel hole ${where}: the same records at every lod, runner and expandChunk`, () => {
    const results = new Map();
    for (const lod of LODS){
      const store = createStore(), span = 2 ** (lod + 6), root = solidWithHoles(store, [[0, ...at(span)]]);
      const counts = createCounts(store), run = createJobRunner(snapOf(store, root, counts));
      const r = run({ ...JOB, lod }), e = expandChunk(store, root, D_DEEP, { lod, cx: 1, cy: 1, cz: 1 }, { counts, lodRule: 'adaptive', seams: true });
      assert.deepEqual([...r.records], [...e.records], `lod ${lod}: the runner against expandChunk`);
      assert.ok(!r.buriedChunk, `lod ${lod}: a chunk touching a hole isn't buried`);
      results.set(lod, e.records);
    }
    const truth = [...results.get(8)];
    for (const lod of LODS) assert.deepEqual([...results.get(lod)], truth, `lod ${lod} against lod 8`);
  });
}

test('the hole\'s far side: chunks one over from a hole still take the shortcut', () => {
  // isFull must not turn the shortcut off for everyone. A solid chunk with solid
  // neighbours, in a world with a hole elsewhere, is still buried at every lod.
  for (const lod of LODS){
    const store = createStore(), span = 2 ** (lod + 6), root = solidWithHoles(store, [[0, 2 ** 28 - 1, 2 ** 28 - 1, 2 ** 28 - 1]]);
    const counts = createCounts(store), run = createJobRunner(snapOf(store, root, counts));
    const r = run({ ...JOB, lod });
    if (span * 3 < 2 ** 28 - 1) assert.equal(r.buriedChunk, true, `lod ${lod}`);
    assert.equal(r.records.length, 0, `lod ${lod}`);
  }
});

test('a page over a holed chunk equals the walked page, not the full-page shortcut', () => {
  // fullPage fills the page's grid with one brick's node. With a hole in the first
  // brick, that claimed every brick was the holed one.
  for (const lod of [11, 12, 14, 17, 20]){
    const store = createStore(), span = 2 ** (lod + 6), root = solidWithHoles(store, [[0, span, span, span]]);
    const counts = createCounts(store), run = createJobRunner(snapOf(store, root, counts));
    const p = run({ ...JOB, lod, kind: 'page' });
    assert.equal(p.fullChunk, undefined, `lod ${lod}: it isn't a full chunk`);
    assert.equal(p.ids.length, 2, `lod ${lod}: the holed brick and the solid one`);
    assert.equal(p.count, 64 ** 3, `lod ${lod}: every cell still occupied`);
    const solid = store.solid(lod + 3), holes = [...p.grid].filter(id => id !== solid).length;
    assert.equal(holes, 1, `lod ${lod}: one brick in the grid has the hole`);
  }
});

test('a hole the size of a cell changes the output at every lod', () => {
  // The other direction: holes big enough to matter must show, and identically,
  // because a whole missing cell is exact at every lod.
  const results = new Map();
  for (const lod of LODS){
    const store = createStore(), span = 2 ** (lod + 6), c = span + span / 2;
    const root = solidWithHoles(store, [[lod, c, c, c]]);
    const counts = createCounts(store), run = createJobRunner(snapOf(store, root, counts));
    const r = run({ ...JOB, lod });
    assert.equal(r.count, 6, `lod ${lod}: the six cells around the hole show a face`);
    results.set(lod, [...r.records]);
  }
  for (const lod of LODS) assert.deepEqual(results.get(lod), results.get(8), `lod ${lod} against lod 8`);
});

/* Half a world: solid below y. Built by memo on (level, Y), because fromField has
   none and walks every cell along the plane, 4^(D − k) of them a level. */
function groundAt(store, D, y){
  const memo = new Map();
  const build = (k, Y) => {
    const S = 2 ** k;
    if ((Y + 1) * S <= y) return store.solid(k);
    if (Y * S >= y) return EMPTY;
    const key = k * 2 ** 30 + Y;
    if (memo.has(key)) return memo.get(key);
    const lo = build(k - 1, 2 * Y), hi = build(k - 1, 2 * Y + 1), c = new Uint32Array(8);
    for (let o = 0; o < 8; o++) c[o] = o >> 1 & 1 ? hi : lo;
    const id = store.intern(k, c);
    memo.set(key, id);
    return id;
  };
  return build(D, 0);
}
test('a hole and a voxel on open ground: the same records at every coarse lod', () => {
  // On the surface, not buried, so this job really walks, and the per-brick rule
  // reads counts past 2^53. Neither edit can move a cell this size, so the records
  // must be the plane's own, at every lod, with the edit or without it.
  const records = (lod, edit) => {
    const store = createStore(), span = 2 ** (lod + 6), y = 2 * span;
    let root = groundAt(store, D_DEEP, y);
    if (edit){
      root = place(store, root, D_DEEP, 0, span + 5, y - 1, span + 5, EMPTY);
      root = place(store, root, D_DEEP, 0, span + 900, y, span + 900, FULL);
    }
    const counts = createCounts(store);
    return [...createJobRunner(snapOf(store, root, counts))({ ...JOB, lod }).records];
  };
  const truth = records(11, false);
  assert.ok(truth.length >= 4096, `the plane's top should be drawn, got ${truth.length}`);
  for (const lod of [11, 12, 14, 16, 18, 20]){
    assert.deepEqual(records(lod, false), truth, `lod ${lod}, plain ground, against lod 11`);
    assert.deepEqual(records(lod, true), truth, `lod ${lod}, edited, against plain ground`);
  }
});

test('keepCount can\'t be fooled at the ends of the range', () => {
  // The rule's inputs past 2^53. A near-full brick keeps everything, a speck in a
  // huge brick keeps nothing, and neither returns NaN.
  for (const lod of [12, 15, 18, 21]){
    const n = 512, v = 8 ** lod, full = n * v;
    assert.equal(keepCount('adaptive', full, n, lod, n), n, `lod ${lod}, full`);
    assert.equal(keepCount('adaptive', full - 1, n, lod, n), n, `lod ${lod}, one voxel short`);
    assert.equal(keepCount('adaptive', 1, n, lod, 1), 0, `lod ${lod}, a speck`);
    assert.equal(keepCount('adaptive', 512, n, lod, 512), 0, `lod ${lod}, a speck in every cell`);
  }
});

/* ---- edit mode's small decisions (docs/edit-mode-log.md) ------------------------ */
test('aimInAir: only an empty world, the right cell, never the eye, never outside', () => {
  const store = createStore(), D = 10;
  assert.equal(aimInAir(place(store, EMPTY, D, 0, 1, 2, 3, FULL), D, [5, 5, 5], [0, 0, 1], 0), null, 'a world with something in it');
  const dir = [0, 0, 1];
  assert.deepEqual(aimInAir(EMPTY, D, [100.5, 200.5, 300.5], dir, 0).placeAt, { level: 0, X: 100, Y: 200, Z: 316 });
  assert.deepEqual(aimInAir(EMPTY, D, [100.5, 200.5, 300.5], [0, 0, 7], 0).placeAt, { level: 0, X: 100, Y: 200, Z: 316 }, "a direction's length doesn't matter");
  assert.deepEqual(aimInAir(EMPTY, D, [100.5, 200.5, 300.5], dir, 3).placeAt, { level: 3, X: 12, Y: 25, Z: 53 });
  assert.equal(aimInAir(EMPTY, D, [100, 200, 1020], dir, 0), null, 'past the far wall');
  assert.equal(aimInAir(EMPTY, D, [100, 200, -40], dir, 0), null, 'short of the near wall');
  assert.equal(aimInAir(EMPTY, D, [5, 5, 5], [0, 0, 0], 0), null, 'no direction');
  const rand = mulberry(3);
  for (let i = 0; i < 4000; i++){
    const level = Math.floor(rand() * 7), eye = [rand() * 1024, rand() * 1024, rand() * 1024], d = [rand() - 0.5, rand() - 0.5, rand() - 0.5];
    const a = aimInAir(EMPTY, D, eye, d, level);
    if (!a) continue;
    assert.ok(!enclosesEye(a.placeAt, eye), 'a block in the air held the eye');
    assert.ok(a.breakAt === null && a.hit === null);
    // A real place: the target must be inside the world, or place throws.
    assert.notEqual(place(store, EMPTY, D, level, a.placeAt.X, a.placeAt.Y, a.placeAt.Z, store.solid(level)), EMPTY);
  }
});

test('boxEdges: what a solid box would show, and nothing behind the eye', () => {
  const lo = [10, 10, 10], hi = [12, 12, 12], fwd = [0, 0, 1], count = eye => boxEdges(lo, hi, eye, fwd, -Infinity).length / 6;
  assert.equal(count([11, 11, 0]), 4, 'one face: its outline');
  assert.equal(count([11, 0, 0]), 7, 'two faces');
  assert.equal(count([0, 0, 0]), 9, 'three faces');
  assert.equal(count([11, 11, 11]), 12, 'inside: all of it');
  assert.equal(boxEdges(lo, hi, [11, 11, 11], fwd).length / 6, 8, 'inside, near plane at the eye: the 4 behind it go');
  // The edge test against a brute force: an edge shows if the eye sees a point just
  // off it on a face next to it, and from outside a convex box a face is seen or not whole.
  // (A near plane of −∞ keeps this about which edges, not where the eye looks.)
  const rand = mulberry(5);
  for (let i = 0; i < 2000; i++){
    const eye = [rand() * 24, rand() * 24, rand() * 24], inside = eye.every((v, a) => v >= lo[a] && v <= hi[a]);
    const seen = [0, 1, 2].flatMap(a => [eye[a] < lo[a], eye[a] > hi[a]]);
    const want = inside ? 12 : [4, 4, 7, 9][seen.filter(Boolean).length];
    if (seen.some(Boolean) || inside) assert.equal(count(eye), want, JSON.stringify(eye));
  }
  // Ends are eye-relative and small, whatever the depth.
  const far = boxEdges([2 ** 28, 2 ** 28, 2 ** 28], [2 ** 28 + 1, 2 ** 28 + 1, 2 ** 28 + 1], [2 ** 28 + 0.25, 2 ** 28 + 0.25, 2 ** 28 - 5], fwd);
  for (const v of far) assert.ok(Math.abs(v) < 6, `${v}: not eye-relative`);
  assert.ok(far.some(v => v === -0.25), 'a quarter of a voxel survives at 2^28');
  // The near plane: every end in front of it, an edge wholly behind it gone, an edge
  // crossing it cut where it crosses.
  for (let i = 0; i < 2000; i++){
    const eye = [rand() * 24, rand() * 24, rand() * 24], near = 0.1 + rand(), d = [rand() - 0.5, rand() - 0.5, rand() - 0.5], l = Math.hypot(...d), f = d.map(v => v / l);
    const e = boxEdges(lo, hi, eye, f, near);
    for (let j = 0; j < e.length; j += 3) assert.ok(e[j] * f[0] + e[j + 1] * f[1] + e[j + 2] * f[2] >= near - 1e-4, 'an end behind the near plane');
  }
  const cut = boxEdges([-1, -1, -1], [1, 1, 1], [0, 0, 0], [0, 0, 1], 0.5);
  assert.equal(cut.length / 6, 8, 'inside a box looking along z: the 4 edges along z cut, the 4 at z = 1 whole, the 4 at z = -1 gone');
  for (let j = 0; j < cut.length; j += 6) assert.ok(cut[j + 2] === 0.5 || cut[j + 2] === 1, `an end at z = ${cut[j + 2]}`);
});

test('createRepeat: one action per interval held, no burst after a stall, gone on release', () => {
  const r = createRepeat(200);
  r.press('break', 1000);
  assert.deepEqual(r.due(1000), [], 'the press acted in its own event');
  assert.deepEqual(r.due(1199), []);
  assert.deepEqual(r.due(1200), ['break']);
  assert.deepEqual(r.due(1201), [], 'not twice for one interval');
  assert.deepEqual(r.due(1400), ['break']);
  // A frame's late arrival doesn't slow the rate: next is still on the old grid.
  assert.deepEqual(r.due(1610), ['break']);
  assert.deepEqual(r.due(1800), ['break']);
  // A stall gets one, then the count starts again.
  assert.deepEqual(r.due(5000), ['break']);
  assert.deepEqual(r.due(5000), []);
  assert.deepEqual(r.due(5199), []);
  assert.deepEqual(r.due(5200), ['break']);
  r.press('place', 5200);
  assert.deepEqual(r.held.sort(), ['break', 'place']);
  assert.deepEqual(r.due(5400).sort(), ['break', 'place']);
  r.release('break');
  assert.deepEqual(r.due(5600), ['place']);
  r.clear();
  assert.deepEqual(r.due(9000), []);
});

test('PALETTE: colours the log takes, all different; MAX_BLOCK_LEVEL is a chunk', () => {
  const store = createStore(), log = createEditLog(EMPTY);
  assert.equal(new Set(PALETTE).size, PALETTE.length);
  PALETTE.forEach((c, i) => assert.ok(log.place(store, 10, { level: 0, X: i, Y: 0, Z: 0 }, c)));
  assert.equal(2 ** MAX_BLOCK_LEVEL, 64);
  // The first swatch is what it says: r in the low byte, as rgb8 packs it.
  assert.equal(PALETTE[0] & 255, 0xb5);
  assert.equal(PALETTE[0] >> 16, 0x4f);
});
