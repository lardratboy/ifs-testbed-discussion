/* =====================================================================
   UNIVERSE CORE: worlds drawn as instances (docs/universe-plan.md,
   docs/universe-log.md). Pure: imports scene-core.js's checks and boxes
   only, no DOM, no gl, so it runs in Node, a worker or the page.

   Asked for 2026-11-19: "demonstrating that we can move from world to world
   in a universe of worlds", starting with "simple world instancing with
   different transforms", exact turns first, the grounds lined up.

   An INSTANCE is scene-core's placement, never baked: a world { store,
   root, D } named by a key, drawn in its own frame with a transform.
     at      the world's cube corner, in whole universe voxels
     turn    one of dag-core's 48 Oh elements (e >> 3 the permutation,
             e & 7 the flips), about the world's cube centre
     scale   2^scale universe voxels a world voxel
   Turn about the centre, scale, move: childFrame's order. A whole-voxel
   offset, a signed permutation and a power of two keep every box a box in
   both frames, so the cut, collision and occlusion stay exact (§2).

   A UNIVERSE is { worlds, instances }, the worlds by key, each named by any
   number of instances. stream-core's selectForest cuts every instance at
   once with the eye mapped into each one's frame (toLocal), and its cache
   holds a world's chunks once, however many copies draw them.

   THE PLANE (§4): planeOf lays worlds out on a grid with every ground at
   one height, and fills the rest with flat ground: instances of a few flat
   worlds of side 2^k, never under a world that brings its own ground.
   ===================================================================== */
import { checkPlacement, contentBox } from './scene-core.js';

const PERM = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

/* ---- an instance's frame ---------------------------------------------------
   A world point v (world voxels, 0…R on each axis) lands at
     u[i] = at[i] + k · (fl[i] ? R − v[P[i]] : v[P[i]]),   k = 2^scale,
   which is rotateOcc's map on box coordinates (scatter-core), scaled and
   moved. Both directions are exact in float64 for any eye a page holds:
   the only division is by a power of two. */
export function frameOf(inst, D){
  const e = inst.turn ?? 0, s = inst.scale ?? 0;
  return { D, R: 2 ** D, s, k: 2 ** s, turn: e, P: PERM[e >> 3], fl: [e & 1, e >> 1 & 1, e >> 2 & 1], at: inst.at };
}
// A universe point to the world's voxels.
export function toLocal(f, u, out = [0, 0, 0]){
  for (let i = 0; i < 3; i++){
    const w = (u[i] - f.at[i]) / f.k;
    out[f.P[i]] = f.fl[i] ? f.R - w : w;
  }
  return out;
}
// A world point to the universe.
export function toUniverse(f, v, out = [0, 0, 0]){
  for (let i = 0; i < 3; i++){
    const a = v[f.P[i]];
    out[i] = f.at[i] + f.k * (f.fl[i] ? f.R - a : a);
  }
  return out;
}
/* A world box [lo, hi) to the universe's box [lo, hi). A turned box is still
   a box: each axis is one source axis, maybe flipped, so its ends swap. */
export function boxToUniverse(f, lo, hi){
  const ulo = [0, 0, 0], uhi = [0, 0, 0];
  for (let i = 0; i < 3; i++){
    const j = f.P[i], a = f.fl[i] ? f.R - hi[j] : lo[j], b = f.fl[i] ? f.R - lo[j] : hi[j];
    ulo[i] = f.at[i] + f.k * a; uhi[i] = f.at[i] + f.k * b;
  }
  return { lo: ulo, hi: uhi };
}
export const cubeOf = f => boxToUniverse(f, [0, 0, 0], [f.R, f.R, f.R]);
/* The linear part, for the vertex shader: a world vector (eye-relative, say)
   to a universe vector, as a column-major mat3 (GLSL's order). Row i has
   ±k in column P[i]. */
export function turnMatrix(f){
  const m = new Float32Array(9);
  for (let i = 0; i < 3; i++) m[f.P[i] * 3 + i] = f.fl[i] ? -f.k : f.k;
  return m;
}
// Does turn e keep up up? Its y comes from y, unflipped: the turns about y.
export const keepsUp = e => PERM[e >> 3][1] === 1 && !(e & 2);

/* ---- the universe ------------------------------------------------------------
   worlds     a Map (or an object) of key → { store, root, D, ground? }.
              ground is the datum (§4): the y a walker stands on at the
              world's edges, in its own voxels, or null for a world with
              none (a file, a shape), which stands on the plane instead.
   instances  [{ world: key, at, turn, scale }]
   Each instance gets its frame and its content's box in the universe
   (`content`, null for an empty world). **Overlaps are refused** until their
   rule is decided (universe-plan question 2): two instances whose content
   boxes meet. Boxes that only touch are fine, which is a gap of zero. */
const boxMemo = new WeakMap();
function worldBox(w){
  let b = boxMemo.get(w);
  if (b === undefined){ b = contentBox(w.store, w.root, w.D); boxMemo.set(w, b); }
  return b;
}
export function createUniverse(worlds, instances){
  const map = worlds instanceof Map ? worlds : new Map(Object.entries(worlds));
  const out = [];
  for (const [n, inst] of instances.entries()){
    const w = map.get(inst.world);
    if (!w) throw new Error(`universe: instance ${n} names a world '${inst.world}' it doesn't have`);
    checkPlacement({ world: w, at: inst.at, turn: inst.turn ?? 0, scale: inst.scale ?? 0 });
    const frame = frameOf(inst, w.D), box = worldBox(w);
    out.push({ world: inst.world, at: inst.at.slice(), turn: inst.turn ?? 0, scale: inst.scale ?? 0, frame,
               cube: cubeOf(frame), content: box ? boxToUniverse(frame, box.lo, box.hi) : null });
  }
  const meet = (a, b) => [0, 1, 2].every(i => a.lo[i] < b.hi[i] && b.lo[i] < a.hi[i]);
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++){
    const a = out[i].content, b = out[j].content;
    if (a && b && meet(a, b)) throw new RangeError(`universe: instances ${i} (${out[i].world}) and ${j} (${out[j].world}) overlap, and overlaps aren't decided yet`);
  }
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const { cube } of out) for (let i = 0; i < 3; i++){ lo[i] = Math.min(lo[i], cube.lo[i]); hi[i] = Math.max(hi[i], cube.hi[i]); }
  return { universe: true, worlds: map, instances: out, box: out.length ? { lo, hi } : null };
}
/* The first instance whose cube holds universe point p, or −1: the HUD's
   "you are in". planeOf lists the tiles before the flat ground, so a tile
   wins over the filler whose cube a groundless world's cube shares. */
export function instanceAt(u, p){
  return u.instances.findIndex(({ cube }) => [0, 1, 2].every(i => p[i] >= cube.lo[i] && p[i] < cube.hi[i]));
}

/* ---- the plane (§4) ------------------------------------------------------------
   Flat ground is clay's (clay-core: clayDesc({ D: k, lump: 0, ground: true })),
   a slab GROUND_DEPTH deep under its cube's centre plane, so its datum is
   2^(k − 1). Clay's smallest world is D = 8, so the smallest flat tile is 256,
   and every world on the plane sits on a 256 grid (`unit`). The test holds
   flatGround to clayVoxel. */
export const FLAT_MIN_D = 8, FLAT_UNIT = 2 ** FLAT_MIN_D;
export const flatGround = k => 2 ** (k - 1);
export const flatKey = k => 'flat:' + k;

/* worlds  as createUniverse's (a groundless world needs its store and root,
           for its content box; a grounded one only D and ground)
   tiles   [{ world: key, turn, scale }], laid out row by row, `cols` a row,
           x across and z down, each centred in its cell (rounded down to
           the unit)
   opts    cols; cell, the cell's side (default the largest world's); gap
           between cells (default 0, worlds touching when they fill their
           cell); unit (FLAT_UNIT); flat (true: fill the plane)
   Returns { instances (the tiles', then the flat ones), flats (the flat
   worlds' k, sorted), Y (the plane's height), size: [x, z] }. A grounded
   world must keep up up (keepsUp) and fill whole units; the cell and the gap
   must be whole units, so the fill comes out in tiles of 2^k ≥ unit with
   nothing left over. Each flat tile is the largest aligned square that
   meets no grounded world's footprint, a quadtree over the plane. */
export function planeOf(worlds, tiles, { cols, cell = null, gap = 0, unit = FLAT_UNIT, flat = true } = {}){
  const map = worlds instanceof Map ? worlds : new Map(Object.entries(worlds));
  if (!Number.isInteger(cols) || cols < 1) throw new RangeError(`planeOf: cols ${cols}`);
  if (flat && unit < FLAT_UNIT) throw new RangeError(`planeOf: flat ground comes in tiles of ${FLAT_UNIT} or more (clay's smallest world), so the unit can't be ${unit}`);
  const placed = tiles.map((t, n) => {
    const w = map.get(t.world);
    if (!w) throw new Error(`planeOf: tile ${n} names a world '${t.world}' it doesn't have`);
    const turn = t.turn ?? 0, scale = t.scale ?? 0, side = 2 ** (w.D + scale), grounded = w.ground != null;
    let lift;    // how far above its cube's bottom the world meets the plane, in universe voxels
    if (grounded){
      if (!keepsUp(turn)) throw new RangeError(`planeOf: tile ${n} (${t.world}) has a ground, so it turns about y only; turn ${turn} doesn't`);
      if (side % unit) throw new RangeError(`planeOf: tile ${n} (${t.world}) is ${side} a side, not whole units of ${unit}`);
      lift = w.ground * 2 ** scale;
      if (!Number.isInteger(lift)) throw new RangeError(`planeOf: tile ${n} (${t.world}) at scale ${scale} puts its ground between voxels`);
    } else {
      // Scaled down, the content's bottom can fall inside a voxel: rounded
      // down, it stands a fraction above the plane rather than in it.
      const box = worldBox(w);
      lift = box ? Math.floor(boxToUniverse(frameOf({ at: [0, 0, 0], turn, scale }, w.D), box.lo, box.hi).lo[1]) : 0;
    }
    return { n, t, w, turn, scale, side, grounded, lift };
  });
  const big = Math.max(unit, ...placed.map(p => p.side));
  cell ??= Math.ceil(big / unit) * unit;
  if (cell % unit || gap % unit || gap < 0) throw new RangeError(`planeOf: the cell (${cell}) and the gap (${gap}) must be whole units of ${unit}`);
  if (big > cell) throw new RangeError(`planeOf: a world of side ${big} doesn't fit a cell of ${cell}`);
  const pitch = cell + gap, rows = Math.ceil(tiles.length / cols), size = [cols * pitch - gap, rows * pitch - gap];
  const feet = [];
  for (const p of placed){
    const off = Math.floor((cell - p.side) / 2 / unit) * unit;
    p.x = (p.n % cols) * pitch + off; p.z = Math.floor(p.n / cols) * pitch + off;
    if (p.grounded) feet.push([p.x, p.z, p.x + p.side, p.z + p.side]);
  }
  const squares = [];
  if (flat){
    let S = unit;
    while (S < size[0] || S < size[1]) S *= 2;
    const meets = (x, z, s) => feet.some(f => x < f[2] && f[0] < x + s && z < f[3] && f[1] < z + s);
    const inside = (x, z, s) => x + s <= size[0] && z + s <= size[1];
    const fill = (x, z, s) => {
      if (x >= size[0] || z >= size[1]) return;
      if (inside(x, z, s) && !meets(x, z, s)){ squares.push([x, z, Math.log2(s)]); return; }
      if (s === unit) return;         // under a grounded world: whole units, so never half
      const h = s / 2;
      fill(x, z, h); fill(x + h, z, h); fill(x, z + h, h); fill(x + h, z + h, h);
    };
    fill(0, 0, S);
  }
  /* The plane's height: as low as every world's ground and every flat tile's
     centre plane allow, so nothing sits below y = 0. */
  let Y = 0;
  for (const p of placed) Y = Math.max(Y, p.lift);
  for (const [, , k] of squares) Y = Math.max(Y, flatGround(k));
  const instances = placed.map(p => ({ world: p.t.world, at: [p.x, Y - p.lift, p.z], turn: p.turn, scale: p.scale }));
  for (const [x, z, k] of squares) instances.push({ world: flatKey(k), at: [x, Y - flatGround(k), z], turn: 0, scale: 0 });
  return { instances, flats: [...new Set(squares.map(q => q[2]))].sort((a, b) => a - b), Y, size };
}
