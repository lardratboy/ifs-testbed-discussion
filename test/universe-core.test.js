/* universe-core.js: instances, the universe, the plane (docs/universe-plan.md
   step 1, docs/universe-log.md).

   Every promise is held to arithmetic the core doesn't share:
     - a frame against scatter-core's rotateOcc, stamped densely, and against
       scene-core's childFrame (the overlay's frame, which the bake is held to),
       in all 48 turns and five scales, and its matrix against the map itself;
     - the plane against a coverage map of its own at the unit's resolution
       (every square once, by a world or by flat ground; flat ground under every
       world with no ground; each flat tile the largest square the quadtree
       could make), and every ground at the plane's height;
     - each world's datum against its own voxels: the kit and the city solid
       under it at every edge column, the scatter's lowest edge top one below
       it, read off the DAG, and clay's flat ground's slab against clayVoxel.
   The forest cut and cover are stream-core's, held in test/stream-core.test.js.
   Then mutants of universe-core.js's text (the actor-core way: one string
   replaced each, its text exactly once in the file, each caught). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createStore, applyG } from '../dag-core.js';
import { rotateOcc, buildScatter, scatterDesc, scatterGround, groundOf } from '../scatter-core.js';
import { childFrame, Y_TURNS } from '../scene-core.js';
import { dagWorld } from '../actor-core.js';
import { buildKit, kitDesc, kitGround, KIT_GROUND_Y } from '../kit-core.js';
import { buildCity, cityDesc, cityGround } from '../city-core.js';
import { buildClay, clayDesc, clayVoxel } from '../clay-core.js';
import * as U from '../universe-core.js';
import { SHAPES, fieldOf } from '../experiments/shapes.mjs';

// −0 and 0 are one number here (a flip of zero is −0, and assert.equal is Object.is).
const z0 = x => x + 0;
const seeded = s => () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;

/* ---- worlds -------------------------------------------------------------------- */
// A lopsided 16³: a slab, a post off one corner, a bar along x. No turn fixes it.
function lopsided(){
  const R = 16, occ = new Uint8Array(R ** 3), set = (x, y, z) => { occ[x + R * (y + R * z)] = 1; };
  for (let x = 2; x < 12; x++) for (let z = 1; z < 7; z++) set(x, 0, z);
  for (let y = 0; y < 13; y++) set(2, y, 1);
  for (let x = 3; x < 15; x++) set(x, 9, 2);
  const store = createStore(), { root } = store.fromDense(occ, R);
  return { store, root, D: 4, occ, R };
}
const LOP = lopsided();
const shapeWorld = (name, D) => { const store = createStore(); return { store, root: store.fromField(D, fieldOf(SHAPES.find(s => s.name === name), D)).root, D }; };
const KIT = (() => { const d = kitDesc({ D: 8 }), w = buildKit(d); return { store: w.store, root: w.root, D: 8, ground: kitGround(d) }; })();
const CITY = (() => { const d = cityDesc({ D: 9 }), w = buildCity(d); return { store: w.store, root: w.root, D: 9, ground: cityGround(d) }; })();
const BALL = { ...shapeWorld('sphere', 6), ground: null };
const FLATS = new Map();
const flatWorld = k => {
  if (!FLATS.has(k)){ const w = buildClay(clayDesc({ D: k, lump: 0, ground: true })); FLATS.set(k, { store: w.store, root: w.root, D: k, ground: U.flatGround(k) }); }
  return FLATS.get(k);
};
const withFlats = (worlds, flats) => { const m = new Map(worlds); for (const k of flats) m.set(U.flatKey(k), flatWorld(k)); return m; };

/* ---- frames ----------------------------------------------------------------------- */
/* Each universe voxel a turned, scaled world fills, by rotateOcc and nothing
   of the core's: the stamp the frame must agree with. */
function stampOf(occ, R, e, s, at){
  const rot = rotateOcc(occ, R, e), k = 2 ** s, out = new Set();
  for (let z = 0, i = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, i++){
    if (!rot[i]) continue;
    for (let c = 0; c < k; c++) for (let b = 0; b < k; b++) for (let a = 0; a < k; a++)
      out.add(`${at[0] + x * k + a},${at[1] + y * k + b},${at[2] + z * k + c}`);
  }
  return out;
}
function framesSuite(M){
  const { occ, R } = LOP, rand = seeded(5);
  for (let e = 0; e < 48; e++) for (const s of [-2, -1, 0, 1, 2]){
    const at = [Math.floor(rand() * 200) - 100, Math.floor(rand() * 200) - 100, Math.floor(rand() * 200) - 100];
    const f = M.frameOf({ at, turn: e, scale: s }, LOP.D), label = `turn ${e} scale ${s}`;
    // Round trips, exact: dyadic points.
    for (let n = 0; n < 8; n++){
      const v = [rand() * 16, rand() * 16, rand() * 16].map(x => Math.round(x * 64) / 64);
      assert.deepEqual(M.toLocal(f, M.toUniverse(f, v)).map(z0), v, `${label}: toLocal ∘ toUniverse`);
    }
    // The matrix is the map's linear part, written out as GLSL multiplies.
    const m = M.turnMatrix(f);
    for (let n = 0; n < 4; n++){
      const v = [rand() * 16, rand() * 16, rand() * 16].map(x => Math.round(x * 8) / 8), o = [rand() * 16, rand() * 16, rand() * 16].map(x => Math.round(x * 8) / 8);
      const d = [v[0] - o[0], v[1] - o[1], v[2] - o[2]], a = M.toUniverse(f, v), b = M.toUniverse(f, o);
      for (let i = 0; i < 3; i++) assert.equal(z0(m[i] * d[0] + m[3 + i] * d[1] + m[6 + i] * d[2]), z0(a[i] - b[i]), `${label}: the matrix, row ${i}`);
      // dirToLocal is toLocal's linear part (a ray's direction): the difference of two
      // points' images, and the matrix takes it back to the universe's direction.
      const ud = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], ld = M.dirToLocal(f, ud), la = M.toLocal(f, a), lb = M.toLocal(f, b);
      for (let i = 0; i < 3; i++){
        assert.equal(z0(ld[i]), z0(la[i] - lb[i]), `${label}: dirToLocal, axis ${i}`);
        assert.equal(z0(m[i] * ld[0] + m[3 + i] * ld[1] + m[6 + i] * ld[2]), z0(ud[i]), `${label}: the matrix of dirToLocal, row ${i}`);
      }
    }
    // The content's box against childFrame's (rounded out, as it rounds, when scaled down).
    const u = M.createUniverse({ w: LOP }, [{ world: 'w', at, turn: e, scale: s }]), c = childFrame({ world: LOP, at, turn: e, scale: s });
    const box = u.instances[0].content;
    assert.deepEqual(box.lo.map(Math.floor), c.lo, `${label}: the content's low corner`);
    assert.deepEqual(box.hi.map(Math.ceil), c.hi, `${label}: the content's high corner`);
    assert.deepEqual(u.box, u.instances[0].cube, `${label}: one instance's universe is its cube`);
    if (s < 0) continue;
    // Every voxel's centre lands in the stamp, and the stamp is all of them.
    const want = stampOf(occ, R, e, s, at), got = new Set(), k = 2 ** s;
    for (let z = 0, i = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, i++){
      if (!occ[i]) continue;
      // The world voxel's box in the universe, voxel by voxel.
      const { lo, hi } = M.boxToUniverse(f, [x, y, z], [x + 1, y + 1, z + 1]);
      const p = M.toUniverse(f, [x + 0.5, y + 0.5, z + 0.5]);
      for (let a = 0; a < 3; a++) assert.ok(lo[a] < p[a] && p[a] < hi[a] && hi[a] - lo[a] === k, `${label}: voxel ${x},${y},${z}'s box`);
      for (let cc = lo[2]; cc < hi[2]; cc++) for (let b = lo[1]; b < hi[1]; b++) for (let a = lo[0]; a < hi[0]; a++) got.add(`${a},${b},${cc}`);
    }
    assert.equal(got.size, want.size, `${label}: voxels`);
    for (const v of got) assert.ok(want.has(v), `${label}: ${v} isn't in rotateOcc's stamp`);
  }
  // Up stays up exactly for the turns that send y to y (applyG, about the centre).
  let ups = 0;
  for (let e = 0; e < 48; e++){
    const y = applyG([0, 1, 0], e);
    assert.equal(M.keepsUp(e), y[0] === 0 && y[1] === 1 && y[2] === 0, `keepsUp(${e})`);
    ups += M.keepsUp(e);
  }
  assert.equal(ups, 8, 'four turns about y and their four mirrors');
  for (const e of Y_TURNS) assert.ok(M.keepsUp(e), `scene-core's Y_TURNS[${e}] keeps up`);
}
test('a frame: rotateOcc stamped densely, childFrame\'s box, its matrix, round trips, in all 48 turns and five scales', () => framesSuite(U));

/* ---- the universe --------------------------------------------------------------------- */
function universeSuite(M){
  const worlds = { lop: LOP, ball: BALL };
  assert.throws(() => M.createUniverse(worlds, [{ world: 'nope', at: [0, 0, 0] }]), /doesn't have/);
  assert.throws(() => M.createUniverse(worlds, [{ world: 'lop', at: [0, 0, 0], turn: 48 }]), /48/);
  assert.throws(() => M.createUniverse(worlds, [{ world: 'lop', at: [0.5, 0, 0] }]), /whole voxels/);
  // Touching is a gap of zero; one voxel more is an overlap.
  const lopBox = M.createUniverse(worlds, [{ world: 'lop', at: [0, 0, 0] }]).instances[0].content;
  const w = lopBox.hi[0] - lopBox.lo[0];
  const touching = M.createUniverse(worlds, [{ world: 'lop', at: [0, 0, 0] }, { world: 'lop', at: [w, 0, 0] }]);
  assert.equal(touching.instances.length, 2);
  assert.throws(() => M.createUniverse(worlds, [{ world: 'lop', at: [0, 0, 0] }, { world: 'lop', at: [w - 1, 0, 0] }]), /overlap/);
  // Content, not cubes: two cubes sharing space whose contents don't meet are fine.
  assert.equal(M.createUniverse(worlds, [{ world: 'ball', at: [0, 0, 0] }, { world: 'lop', at: [0, 0, -8] }]).instances.length, 2);
  const apart = M.createUniverse(worlds, [{ world: 'ball', at: [0, 0, 0] }, { world: 'ball', at: [0, 64, 0] }, { world: 'lop', at: [40, 300, -7], turn: 17, scale: 1 }]);
  assert.deepEqual(apart.box, { lo: [0, 0, -7], hi: [72, 332, 64] }, 'the universe\'s box is its cubes\'');
  assert.equal(M.instanceAt(apart, [10, 70, 10]), 1);
  assert.equal(M.instanceAt(apart, [10, 64, 63.5]), 1);
  assert.equal(M.instanceAt(apart, [10, 64, 64]), -1, 'a cube is half open');
  assert.equal(M.instanceAt(apart, [41, 301, -7]), 2);
  assert.equal(M.createUniverse(worlds, []).box, null);
}
test('the universe: refusals, a gap of zero allowed and one voxel of overlap not, its box, instanceAt', () => universeSuite(U));

/* ---- the plane ---------------------------------------------------------------------- */
/* What a plane must be, in arithmetic of its own: a map of the plane at the
   unit's resolution, each square counting who covers it. */
function checkPlane(M, worlds, tiles, opts, label){
  const unit = opts.unit ?? M.FLAT_UNIT, p = M.planeOf(worlds, tiles, opts), all = withFlats(worlds, p.flats);
  const nx = p.size[0] / unit, nz = p.size[1] / unit;
  assert.ok(Number.isInteger(nx) && Number.isInteger(nz), `${label}: the plane is whole units`);
  const ground = new Uint8Array(nx * nz), flat = new Uint8Array(nx * nz), under = new Uint8Array(nx * nz);
  const mark = (arr, x0, z0, s) => {
    for (let z = z0 / unit; z < (z0 + s) / unit; z++) for (let x = x0 / unit; x < (x0 + s) / unit; x++){
      assert.ok(x >= 0 && z >= 0 && x < nx && z < nz, `${label}: ${x0},${z0} (${s}) off the plane`);
      arr[x + nx * z]++;
    }
  };
  assert.equal(p.instances.length - tiles.length, p.instances.filter(i => i.world.startsWith('flat:')).length, `${label}: tiles first, then flat ground`);
  for (const [n, inst] of p.instances.entries()){
    for (const v of inst.at) assert.ok(Number.isInteger(v) && v >= 0, `${label}: instance ${n} at ${inst.at}`);
    const w = all.get(inst.world), s = 2 ** (w.D + inst.scale), k = 2 ** inst.scale;
    if (n < tiles.length){
      assert.equal(inst.world, tiles[n].world, `${label}: tile ${n} in order`);
      // Centred in its cell on the unit grid.
      const pitch = (opts.cell ?? null) === null ? null : opts.cell + (opts.gap ?? 0);
      if (pitch !== null){
        const cx = (n % opts.cols) * pitch, cz = Math.floor(n / opts.cols) * pitch;
        assert.ok(inst.at[0] >= cx && inst.at[0] + s <= cx + opts.cell && inst.at[2] >= cz && inst.at[2] + s <= cz + opts.cell, `${label}: tile ${n} in its cell`);
      }
      assert.equal(inst.at[0] % unit, 0, `${label}: tile ${n} on the unit grid`);
      if (w.ground != null){
        assert.equal(inst.at[1] + w.ground * k, p.Y, `${label}: tile ${n}'s ground at the plane`);
        mark(ground, inst.at[0], inst.at[2], s);
      } else {
        // The content's bottom, turned and scaled by applyG about the centre.
        let lowest = Infinity;
        const { lo, hi } = LOWEST(w);
        for (const c of [[lo[0], lo[1], lo[2]], [hi[0], lo[1], lo[2]], [lo[0], hi[1], lo[2]], [lo[0], lo[1], hi[2]], [hi[0], hi[1], lo[2]], [hi[0], lo[1], hi[2]], [lo[0], hi[1], hi[2]], [hi[0], hi[1], hi[2]]]){
          const h = 2 ** w.D / 2, r = applyG([c[0] - h, c[1] - h, c[2] - h], inst.turn);
          lowest = Math.min(lowest, inst.at[1] + k * (r[1] + h));
        }
        assert.ok(lowest >= p.Y && lowest < p.Y + 1, `${label}: tile ${n} stands on the plane (its bottom at ${lowest}, the plane ${p.Y})`);
        mark(under, inst.at[0], inst.at[2], s);
      }
    } else {
      assert.equal(inst.turn, 0); assert.equal(inst.scale, 0);
      assert.ok(w.D >= M.FLAT_MIN_D, `${label}: a flat world of D = ${w.D}`);
      assert.equal(inst.at[0] % s, 0, `${label}: flat ${n} aligned to its size`);
      assert.equal(inst.at[2] % s, 0, `${label}: flat ${n} aligned to its size`);
      assert.equal(inst.at[1] + w.ground, p.Y, `${label}: flat ${n}'s ground at the plane`);
      mark(flat, inst.at[0], inst.at[2], s);
    }
  }
  for (let i = 0; i < nx * nz; i++){
    const at = `${label}: square ${i % nx},${Math.floor(i / nx)}`;
    if (opts.flat === false){ assert.equal(flat[i], 0, at); assert.ok(ground[i] <= 1, `${at}: two worlds`); continue; }
    assert.equal(ground[i] + flat[i], 1, `${at} covered ${ground[i]} by worlds and ${flat[i]} by flat ground`);
    if (under[i]) assert.equal(flat[i], 1, `${at}: flat ground under a world with none`);
  }
  // The quadtree's: each flat tile is as large as it can be, so its parent
  // square (aligned, twice the side) would leave the plane or meet a world.
  if (opts.flat !== false) for (const inst of p.instances.slice(tiles.length)){
    const s = 2 ** all.get(inst.world).D, S = 2 * s, x = inst.at[0] - inst.at[0] % S, z = inst.at[2] - inst.at[2] % S;
    let free = x + S <= p.size[0] && z + S <= p.size[1];
    for (let zz = z / unit; free && zz < (z + S) / unit; zz++) for (let xx = x / unit; free && xx < (x + S) / unit; xx++) if (ground[xx + nx * zz]) free = false;
    assert.ok(!free, `${label}: the flat tile at ${inst.at[0]},${inst.at[2]} (${s}) could have been ${S}`);
  }
  // And it's a universe: nothing overlaps.
  const u = M.createUniverse(all, p.instances);
  assert.equal(u.instances.length, p.instances.length);
  return p;
}
const BOX = new WeakMap();
// A world's content box by a dense scan of its own (small worlds only).
function LOWEST(w){
  if (!BOX.has(w)){
    const R = 2 ** w.D, dw = dagWorld(w.store, w.root, w.D), lo = [R, R, R], hi = [0, 0, 0];
    for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) if (dw.solid([x, y, z], [x + 1, y + 1, z + 1])){
      const v = [x, y, z];
      for (let a = 0; a < 3; a++){ lo[a] = Math.min(lo[a], v[a]); hi[a] = Math.max(hi[a], v[a] + 1); }
    }
    BOX.set(w, { lo, hi });
  }
  return BOX.get(w);
}
const PLANE_WORLDS = new Map([['kit', KIT], ['city', CITY], ['ball', BALL], ['lop', { ...LOP, ground: null }]]);
const PLANES = [
  ['kits and cities touching', [{ world: 'kit' }, { world: 'city' }, { world: 'kit', turn: Y_TURNS[1] }, { world: 'city', turn: Y_TURNS[2] }], { cols: 2 }],
  ['a row with gaps', [{ world: 'kit' }, { world: 'city' }, { world: 'kit', turn: Y_TURNS[3] }], { cols: 3, gap: 256 }],
  ['big cells', [{ world: 'kit' }, { world: 'ball' }, { world: 'city' }, { world: 'lop', turn: 29, scale: 3 }, { world: 'kit', scale: 1 }], { cols: 3, cell: 1024 }],
  ['groundless only', [{ world: 'ball', scale: 2 }, { world: 'lop', turn: 5, scale: 4 }, { world: 'ball', turn: 40, scale: -1 }], { cols: 2 }],
  ['a kit scaled down', [{ world: 'kit', scale: -1 }, { world: 'kit' }], { cols: 2, unit: 128, cell: 256, flat: false }],
  ['no fill', [{ world: 'kit' }, { world: 'city' }], { cols: 1, flat: false }],
];
function planeSuite(M){
  for (const [label, tiles, opts] of PLANES) checkPlane(M, PLANE_WORLDS, tiles, opts, label);
  const one = M.planeOf(PLANE_WORLDS, [{ world: 'kit' }], { cols: 1 });
  assert.deepEqual(one.instances, [{ world: 'kit', at: [0, one.Y - 4, 0], turn: 0, scale: 0 }], 'a kit alone is its own plane');
  assert.deepEqual(one.flats, []);
  const two = M.planeOf(PLANE_WORLDS, [{ world: 'kit' }, { world: 'city' }], { cols: 2 });
  assert.deepEqual(two.size, [1024, 512]);
  assert.deepEqual(two.instances[0].at.filter((_, i) => i !== 1), [0, 0], 'the kit centred in its 512 cell, rounded down to the unit');
  assert.equal(two.Y, 128, 'as low as the 256 tiles\' centre plane allows (the kit needs 4, the city 8)');
  assert.deepEqual(M.planeOf(PLANE_WORLDS, [{ world: 'kit' }, { world: 'city' }, { world: 'kit' }], { cols: 3, gap: 256 }).size, [2048, 512], 'three 512 cells and two gaps');
  assert.equal(M.planeOf(PLANE_WORLDS, [{ world: 'kit' }, { world: 'kit' }], { cols: 2, flat: false }).Y, 4, 'no flat ground: the kit\'s own ground');
  assert.equal(two.flats.join(), '8', 'three 256 tiles round a 256 kit in a 512 cell');
  assert.equal(two.instances.length, 5);
  // Refusals.
  assert.throws(() => M.planeOf(PLANE_WORLDS, [{ world: 'kit', turn: 2 }], { cols: 1 }), /turns about y only/);
  assert.throws(() => M.planeOf(PLANE_WORLDS, [{ world: 'kit', scale: -3 }], { cols: 1, unit: 32, flat: false }), /between voxels/);
  assert.throws(() => M.planeOf(PLANE_WORLDS, [{ world: 'kit' }], { cols: 1, unit: 128 }), /tiles of 256/);
  assert.throws(() => M.planeOf(PLANE_WORLDS, [{ world: 'kit', scale: -1 }], { cols: 1 }), /whole units/);
  assert.throws(() => M.planeOf(PLANE_WORLDS, [{ world: 'city' }], { cols: 1, cell: 256 }), /doesn't fit/);
  assert.throws(() => M.planeOf(PLANE_WORLDS, [{ world: 'kit' }], { cols: 1, gap: 100 }), /whole units/);
  assert.throws(() => M.planeOf(PLANE_WORLDS, [{ world: 'nope' }], { cols: 1 }), /doesn't have/);
}
test('the plane: every square once, flat ground under groundless worlds and never under grounded ones, the quadtree\'s largest tiles, every ground at Y', () => planeSuite(U));

/* ---- the demo and the tint (step 3) ----------------------------------------------------
   demoUniverse against what universe-plan question 1 asks of it (the kit, the city and
   the scatter, some repeated at another turn about y), laid out by planeOf with each
   core's own datum, so the page's universe:<seed> always lays out; the tint against its
   promises (none close up, rising with the lod, a hue a kind). */
const datumOf = w => w.kind === 'kit' ? kitGround(kitDesc({ D: w.D, seed: w.seed })) : w.kind === 'city' ? cityGround(cityDesc({ D: w.D, seed: w.seed }))
  : scatterGround(scatterDesc({ D: w.D, seed: w.seed }));
function demoSuite(M){
  assert.throws(() => M.demoUniverse(0), /seed/);
  for (let seed = 1; seed <= 12; seed++){
    const d = M.demoUniverse(seed), label = `seed ${seed}`;
    assert.equal(d.tiles.length, 9, `${label}: nine tiles`);
    assert.equal(d.tiles.length % d.cols, 0, `${label}: whole rows`);
    const keys = d.worlds.map(w => w.key);
    assert.equal(new Set(keys).size, keys.length, `${label}: a world once`);
    assert.deepEqual(keys.slice().sort(), [`city:${seed}`, `city:${seed + 1}`, `kit:${seed}`, `kit:${seed + 1}`, `kit:${seed + 2}`, `scatter:${seed}`].sort(), `${label}: the kits, the cities and the scatter`);
    for (const w of d.worlds){
      assert.equal(w.key, `${w.kind}:${w.seed}`, `${label}: ${w.key} named as the page names it`);
      assert.equal(w.D, w.kind === 'kit' ? 8 : 9, `${label}: ${w.key}'s depth`);
    }
    // Every world drawn; three repeats, each at a quarter turn about y or ×2, never at the first copy's turn and scale.
    const seen = new Map();
    let repeats = 0;
    for (const t of d.tiles){
      assert.ok(keys.includes(t.world), `${label}: a tile names ${t.world}`);
      assert.ok(Y_TURNS.includes(t.turn) && M.keepsUp(t.turn), `${label}: ${t.world} turned ${t.turn}, not about y`);
      const first = seen.get(t.world);
      if (first){ repeats++; assert.ok(t.turn !== first.turn || t.scale !== first.scale, `${label}: a repeat of ${t.world} as its first copy`); }
      else { seen.set(t.world, t); assert.equal(t.turn, 0, `${label}: ${t.world}'s first copy turned`); assert.equal(t.scale, 0, `${label}: ${t.world}'s first copy scaled`); }
    }
    assert.equal(seen.size, keys.length, `${label}: every world drawn`);
    assert.equal(repeats, 3, `${label}: three repeats`);
    assert.ok(d.tiles.some(t => t.scale === 1), `${label}: one at ×2`);
    assert.ok(d.tiles.filter(t => t.turn).length >= 2, `${label}: two turned`);
    // It lays out, every ground at Y, the scatter's setting it.
    const worlds = new Map(d.worlds.map(w => [w.key, { D: w.D, ground: datumOf(w) }]));
    const plane = M.planeOf(worlds, d.tiles, { cols: d.cols });
    assert.equal(plane.Y, datumOf(d.worlds.find(w => w.kind === 'scatter')), `${label}: the plane at the scatter's datum`);
    assert.deepEqual(plane.size, [1536, 1536], `${label}: cells of 512`);
  }
  // The shelf's worlds after the nine, upright and unscaled.
  const d = M.demoUniverse(3, ['file:2', 'file:5']);
  assert.deepEqual(d.tiles.slice(9), [{ world: 'file:2', turn: 0, scale: 0 }, { world: 'file:5', turn: 0, scale: 0 }], 'files as tiles');
  assert.deepEqual(d.worlds.slice(-2).map(w => [w.key, w.kind]), [['file:2', 'file'], ['file:5', 'file']], 'files as worlds');
  assert.deepEqual(M.demoUniverse(3, ['file:2']).tiles.slice(0, 9), M.demoUniverse(3).tiles, 'a file moves no demo tile');
  // The tint: none close up, a step a lod, at most TINT_MAX.
  for (let l = 0; l < M.TINT_FROM; l++) assert.equal(M.tintAt(l), 0, `no tint at lod ${l}`);
  let last = 0;
  for (let l = M.TINT_FROM; l < 24; l++){ const a = M.tintAt(l); assert.ok(a > 0 && a >= last && a <= M.TINT_MAX, `the tint at lod ${l}: ${a}`); last = a; }
  assert.equal(last, M.TINT_MAX, 'far off, the most tint');
  const hue = k => M.tintOf(k);
  for (const k of ['kit:1', 'city:1', 'scatter:1', 'flat:8', 'file:3']) assert.ok(hue(k).every(v => v >= 0 && v <= 1) && hue(k).length === 3, `${k}'s tint`);
  assert.ok(hue('kit:1')[0] > hue('kit:1')[2] && hue('city:1')[2] > hue('city:1')[0] && hue('scatter:1')[1] > Math.max(hue('scatter:1')[0], hue('scatter:1')[2]), 'a hue a kind');
  assert.notDeepEqual(hue('kit:1'), hue('kit:2'), 'two kits apart');
  assert.deepEqual(hue('kit:1'), hue('kit:1'), 'the same kit the same');
}
test('the demo universe: the kit, the city and the scatter, three repeats, laid out with each core\'s datum; the tint', () => demoSuite(U));

test('flat ground: its slab under the centre plane, as clayVoxel and the DAG say', () => {
  for (const k of [8, 9, 11]){
    const desc = clayDesc({ D: k, lump: 0, ground: true }), w = flatWorld(k), dw = dagWorld(w.store, w.root, w.D), c = U.flatGround(k), side = 2 ** k;
    const rand = seeded(k);
    for (let n = 0; n < 64; n++){
      const x = Math.floor(rand() * side), z = Math.floor(rand() * side), at = y => dw.solid([x, y, z], [x + 1, y + 1, z + 1]);
      assert.ok(clayVoxel(desc, x, c - 1, z) && at(c - 1), `D = ${k}: solid just under the datum at ${x},${z}`);
      assert.ok(!clayVoxel(desc, x, c, z) && !at(c), `D = ${k}: air at the datum`);
      assert.ok(at(c - 64) && !at(c - 65), `D = ${k}: 64 deep`);
    }
  }
  assert.throws(() => clayDesc({ D: U.FLAT_MIN_D - 1, lump: 0, ground: true }), /outside/, 'FLAT_MIN_D is clay\'s smallest');
});

/* ---- the datums, against the voxels --------------------------------------------------- */
function edgeColumns(D, fn){
  const side = 2 ** D;
  for (let i = 0; i < side; i++){ fn(i, 0); fn(i, side - 1); if (i > 0 && i < side - 1){ fn(0, i); fn(side - 1, i); } }
}
test('the datums: the kit and the city solid under theirs at every edge column, with air at it somewhere', () => {
  const cases = [['kit D = 8', kitDesc({ D: 8 }), d => buildKit(d), kitGround], ['kit D = 8 seed 2', kitDesc({ D: 8, seed: 2 }), d => buildKit(d), kitGround],
                 ['kit D = 10', kitDesc({ D: 10 }), d => buildKit(d), kitGround],
                 ['city D = 9', cityDesc({ D: 9 }), d => buildCity(d), cityGround], ['city D = 9 seed 2', cityDesc({ D: 9, seed: 2 }), d => buildCity(d), cityGround]];
  for (const [label, desc, build, groundOfDesc] of cases){
    const w = build(desc), dw = dagWorld(w.store, w.root, desc.D), y0 = groundOfDesc(desc), at = (x, y, z) => dw.solid([x, y, z], [x + 1, y + 1, z + 1]);
    let air = 0, cols = 0;
    edgeColumns(desc.D, (x, z) => {
      cols++;
      assert.ok(dw.solid([x, 0, z], [x + 1, y0, z + 1]) && (() => { for (let y = 0; y < y0; y++) if (!at(x, y, z)) return false; return true; })(), `${label}: a hole under the datum at ${x},${z}`);
      if (!at(x, y0, z)) air++;
    });
    assert.ok(air > 0, `${label}: the datum layer is solid all round the edge`);
    if (label.startsWith('city')) assert.equal(air, cols, `${label}: the road all round the edge`);
  }
  assert.equal(kitGround(kitDesc({ D: 8, ground: false })), null, 'a kit without its ground has none');
  assert.equal(KIT_GROUND_Y, 4);
});
test('the datums: the scatter at one above its lowest edge top, read off the DAG, steps and all', t => {
  for (const seed of [1, 3]){
    const desc = scatterDesc({ D: 9, seed }), w = buildScatter(desc), dw = dagWorld(w.store, w.root, 9), g = groundOf(desc);
    let low = Infinity, steps = 0;
    edgeColumns(9, (x, z) => {
      let y = 511;
      while (y >= 0 && !dw.solid([x, y, z], [x + 1, y + 1, z + 1])) y--;
      assert.equal(y, g.top(x, z), `seed ${seed}: the edge at ${x},${z} is the ground's, not a specimen's`);
      low = Math.min(low, y);
      if (y > low + 8) steps++;
    });
    const datum = scatterGround(desc);
    assert.equal(datum, low + 1, `seed ${seed}`);
    t.diagnostic(`scatter seed ${seed}: datum ${datum}, ${steps} edge columns stand more than the crust's 8 above the lowest`);
  }
});

/* ---- mutants ------------------------------------------------------------------------- */
const MUTANTS = [
  ['toLocal: the flip on the wrong axis', 'out[f.P[i]] = f.fl[i] ? f.R - w : w;', 'out[i] = f.fl[i] ? f.R - w : w;'],
  ['toUniverse: a voxel short', 'out[i] = f.at[i] + f.k * (f.fl[i] ? f.R - a : a);', 'out[i] = f.at[i] + f.k * (f.fl[i] ? f.R - 1 - a : a);'],
  ['frame: flips read in the wrong order', 'fl: [e & 1, e >> 1 & 1, e >> 2 & 1]', 'fl: [e & 1, e >> 2 & 1, e >> 1 & 1]'],
  ['box: a flipped low end from low', 'a = f.fl[i] ? f.R - hi[j] : lo[j]', 'a = f.fl[i] ? f.R - lo[j] : lo[j]'],
  ['box: the scale left out', 'ulo[i] = f.at[i] + f.k * a; uhi[i] = f.at[i] + f.k * b;', 'ulo[i] = f.at[i] + a; uhi[i] = f.at[i] + f.k * b;'],
  ['matrix: transposed', 'm[f.P[i] * 3 + i] = f.fl[i] ? -f.k : f.k;', 'm[i * 3 + f.P[i]] = f.fl[i] ? -f.k : f.k;'],
  ['matrix: no flips', 'm[f.P[i] * 3 + i] = f.fl[i] ? -f.k : f.k;', 'm[f.P[i] * 3 + i] = f.k;'],
  ['keepsUp: the x flip', 'PERM[e >> 3][1] === 1 && !(e & 2)', 'PERM[e >> 3][1] === 1 && !(e & 1)'],
  ['overlap: touching refused', 'a.lo[i] < b.hi[i] && b.lo[i] < a.hi[i]', 'a.lo[i] <= b.hi[i] && b.lo[i] <= a.hi[i]'],
  ['overlap: never refused', 'if (a && b && meet(a, b)) throw', 'if (false) throw'],
  ['box: the union from low corners', 'hi[i] = Math.max(hi[i], cube.hi[i]);', 'hi[i] = Math.max(hi[i], cube.lo[i]);'],
  ['instanceAt: closed cubes', 'p[i] >= cube.lo[i] && p[i] < cube.hi[i]', 'p[i] >= cube.lo[i] && p[i] <= cube.hi[i]'],
  ['plane: a ground not scaled', 'lift = w.ground * 2 ** scale;', 'lift = w.ground;'],
  ['plane: a groundless world by its x', '.lo[1]) : 0;', '.lo[0]) : 0;'],
  ['plane: any turn on a ground', 'if (!keepsUp(turn)) throw', 'if (false) throw'],
  ['plane: centred off the unit grid', 'const off = Math.floor((cell - p.side) / 2 / unit) * unit;', 'const off = (cell - p.side) / 2;'],
  ['plane: flat tiles under a unit', 'if (flat && unit < FLAT_UNIT) throw', 'if (false) throw'],
  ['plane: worlds a voxel high', "at: [p.x, Y - p.lift, p.z]", "at: [p.x, Y - p.lift + 1, p.z]"],
  ['plane: no flat ground under groundless worlds', 'if (p.grounded) feet.push(', 'feet.push('],
  ['plane: flat ground a voxel high', "instances.push({ world: flatKey(k), at: [x, Y - flatGround(k), z], turn: 0, scale: 0 });", "instances.push({ world: flatKey(k), at: [x, Y - flatGround(k) + 1, z], turn: 0, scale: 0 });"],
  ['plane: flat tiles of one unit only', 'if (inside(x, z, s) && !meets(x, z, s)){', 'if (s === unit && inside(x, z, s) && !meets(x, z, s)){'],
  ['plane: Y under the flat tiles', 'for (const [, , k] of squares) Y = Math.max(Y, flatGround(k));', ''],
  ['plane: Y under the worlds', 'for (const p of placed) Y = Math.max(Y, p.lift);', ''],
  ['flatGround: the cube\'s quarter', 'export const flatGround = k => 2 ** (k - 1);', 'export const flatGround = k => 2 ** (k - 2);'],
  ['plane: cells off by the gap', 'const pitch = cell + gap,', 'const pitch = cell + 2 * gap,'],
  ['dirToLocal: the flip on the wrong axis', 'out[f.P[i]] = f.fl[i] ? -w : w;', 'out[i] = f.fl[i] ? -w : w;'],
  ['dirToLocal: the scale left out', 'const w = d[i] / f.k;', 'const w = d[i];'],
  ['demo: a repeat unturned', 'const turn = i => Y_TURNS[1 + hash(s, i) % 3];', 'const turn = i => Y_TURNS[hash(s, i) % 4];'],
  ['demo: no world at ×2', '{ world: kit(s), scale: 1 },', '{ world: kit(s) },        '],
  ['demo: the scatter left out', '{ world: scatter },', '{ world: kit(s + 1) },'],
  ['demo: files untiled', 'tiles.push({ world: key, turn: 0, scale: 0 });', ''],
  ['tint: at lod 2 none', 'lod < TINT_FROM ? 0', 'lod <= TINT_FROM ? 0'],
  ['tint: unbounded', 'Math.min(TINT_MAX, 0.15 * (lod - TINT_FROM + 1))', '0.15 * (lod - TINT_FROM + 1)'],
  ['tint: one hue', 'const kind = key.slice(0, key.indexOf(\':\')), base = TINT_KIND[kind] ?? TINT_KIND.file;', 'const kind = key.slice(0, key.indexOf(\':\')), base = TINT_KIND.file;'],
];
test('every mutant of universe-core.js is caught', async t => {
  const src = readFileSync(new URL('../universe-core.js', import.meta.url), 'utf8');
  const href = f => pathToFileURL(new URL(`../${f}`, import.meta.url).pathname).href;
  const dir = mkdtempSync(join(tmpdir(), 'universe-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in universe-core.js`);
      const file = join(dir, `${k}-${name.split(':')[0]}.mjs`);
      writeFileSync(file, src.replace(from, to).replace(/from '\.\/([a-z-]+\.js)'/g, (_, f) => `from '${href(f)}'`));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      for (const suite of [framesSuite, universeSuite, planeSuite, demoSuite]){
        try { suite(M); } catch (e){ caught = e; break; }
      }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
