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
     - walking across (step 4): universeWorld against the same instances baked
       by bakeScene into one DAG (which shares nothing with compositeWorld but
       boxHits), on random boxes, and a walker taking the same steps on both,
       frame for frame, across turned, mirrored and scaled worlds and across a
       plane of a kit, a city and flat ground, never inside; on that plane,
       crossings at corridors read off each world's own DAG, standing at the
       plane's height every frame; and a turned dungeon's and a mirrored ×2
       copy's secret doors (universeHoles) against the plain dungeon with its
       holes, box for box.
   The forest cut and cover are stream-core's, held in test/stream-core.test.js.
   Then mutants of universe-core.js's text (the actor-core way: one string
   replaced each, its text exactly once in the file, each caught). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createStore, applyG, EMPTY } from '../dag-core.js';
import { rotateOcc, buildScatter, scatterDesc, scatterGround, groundOf } from '../scatter-core.js';
import { childFrame, Y_TURNS, bakeScene } from '../scene-core.js';
import * as WK from '../walk-core.js';
import * as DG from '../dungeon-core.js';
import { dagWorld } from '../actor-core.js';
import * as AC from '../actor-core.js';
import { buildKit, kitDesc, kitGround, KIT_GROUND_Y } from '../kit-core.js';
import { buildCity, cityDesc, cityGround } from '../city-core.js';
import { buildClay, clayDesc, clayVoxel } from '../clay-core.js';
import * as U from '../universe-core.js';
import { SHAPES, fieldOf, CRUST } from '../experiments/shapes.mjs';
import { buildMath, mathDesc, mathGround, TABLE_WORDS as MATH_WORDS } from '../math-core.js';
import { buildTile, tileGrounds } from '../tile-worlds.js';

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
  if (!FLATS.has(k)){ const w = buildClay(U.flatDesc(k)); FLATS.set(k, { store: w.store, root: w.root, D: k, ground: U.flatGround(k) }); }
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

function flatSuite(M){
  for (const k of [8, 9, 11]){
    const desc = M.flatDesc(k), b = buildClay(desc), dw = dagWorld(b.store, b.root, k), c = M.flatGround(k), side = 2 ** k, d = CRUST;
    const rand = seeded(k);
    for (let n = 0; n < 64; n++){
      const x = Math.floor(rand() * side), z = Math.floor(rand() * side), at = y => dw.solid([x, y, z], [x + 1, y + 1, z + 1]);
      assert.ok(clayVoxel(desc, x, c - 1, z) && at(c - 1), `D = ${k}: solid just under the datum at ${x},${z}`);
      assert.ok(!clayVoxel(desc, x, c, z) && !at(c), `D = ${k}: air at the datum`);
      assert.ok(at(c - d) && !at(c - d - 1) && clayVoxel(desc, x, c - d, z) && !clayVoxel(desc, x, c - d - 1, z), `D = ${k}: ${d} deep`);
    }
  }
  assert.throws(() => clayDesc({ D: M.FLAT_MIN_D - 1, lump: 0, ground: true }), /outside/, 'FLAT_MIN_D is clay\'s smallest');
  // As thick as the hills beside it (asked for 2026-11-19).
  assert.equal(M.FLAT_DEPTH, CRUST, 'the flat ground the hills\' crust');
}
test('flat ground: its slab under the centre plane, the hills\' crust deep, as clayVoxel and the DAG say', () => flatSuite(U));

/* ---- the datums, against the voxels --------------------------------------------------- */
function edgeColumns(D, fn){
  const side = 2 ** D;
  for (let i = 0; i < side; i++){ fn(i, 0); fn(i, side - 1); if (i > 0 && i < side - 1){ fn(0, i); fn(side - 1, i); } }
}
test('the datums: the kit, the city and the dungeon solid under theirs at every edge column, with air at it somewhere', () => {
  const cases = [['kit D = 8', kitDesc({ D: 8 }), d => buildKit(d), kitGround], ['kit D = 8 seed 2', kitDesc({ D: 8, seed: 2 }), d => buildKit(d), kitGround],
                 ['kit D = 10', kitDesc({ D: 10 }), d => buildKit(d), kitGround],
                 ['city D = 9', cityDesc({ D: 9 }), d => buildCity(d), cityGround], ['city D = 9 seed 2', cityDesc({ D: 9, seed: 2 }), d => buildCity(d), cityGround],
                 // The dungeon's (step 5): its slab's top, the top floor roofless under it.
                 ['dungeon D = 9', DG.dungeonDesc({ D: 9, floors: 3 }), d => DG.buildDungeon(d), DG.dungeonGround],
                 ['dungeon D = 9 seed 2', DG.dungeonDesc({ D: 9, floors: 3, seed: 2 }), d => DG.buildDungeon(d), DG.dungeonGround],
                 ['dungeon D = 8, 4 floors', DG.dungeonDesc({ D: 8, floors: 4, seed: 3 }), d => DG.buildDungeon(d), DG.dungeonGround]];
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
    if (label.startsWith('dungeon')) assert.equal(air, cols, `${label}: the slab's top all round the edge`);
  }
  assert.equal(kitGround(kitDesc({ D: 8, ground: false })), null, 'a kit without its ground has none');
  assert.equal(KIT_GROUND_Y, 4);
});
/* The math world in the endless lattice (docs/math-world.md §8 question 6): its datum
   is the scatter's rule on the same hills, so read off its own DAG the same way (its
   cells' margin keeps every object off the edge), equal to the scatter's at D = 9 and
   to tileGrounds'; and a math tile is buildMath's world, its colour the world's own
   descriptor with the table. */
test('the math world as a tile: its datum off its DAG, the scatter\'s; buildTile is buildMath', () => {
  for (const seed of [1, 2]){
    const desc = mathDesc({ D: 9, seed }), w = buildMath(desc), dw = dagWorld(w.store, w.root, 9), g = groundOf(desc);
    let low = Infinity;
    edgeColumns(9, (x, z) => {
      let y = 511;
      while (y >= 0 && !dw.solid([x, y, z], [x + 1, y + 1, z + 1])) y--;
      assert.equal(y, g.top(x, z), `seed ${seed}: the edge at ${x},${z} is the ground's`);
      low = Math.min(low, y);
    });
    assert.equal(mathGround(desc), low + 1, `seed ${seed}'s datum`);
    assert.equal(mathGround(desc), scatterGround(scatterDesc({ D: 9, seed })), `seed ${seed}: the scatter's datum`);
    const tile = buildTile({ kind: 'math', seed, D: 9 }), map = w.store.importKeys(tile.store.snapshot().keys);
    assert.equal(map[tile.root], w.root, `seed ${seed}: the tile is buildMath's world`);
    assert.deepEqual([tile.colour.kind, tile.colour.seed, tile.colour.D, tile.ground], ['math', seed, 9, mathGround(desc)]);
    assert.deepEqual(tile.colour.table, w.table);
    assert.equal(tile.colour.table.length, MATH_WORDS * 4, 'four objects at D = 9');
  }
  const G = tileGrounds(U.ENDLESS_KINDS);
  assert.equal(G.math, G.scatter);
  assert.deepEqual(Object.keys(G).sort(), [...U.GROUNDED].sort(), 'a datum for every grounded kind');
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
      if (y > low + CRUST) steps++;
    });
    const datum = scatterGround(desc);
    assert.equal(datum, low + 1, `seed ${seed}`);
    t.diagnostic(`scatter seed ${seed}: datum ${datum}, ${steps} edge columns stand more than the crust's ${CRUST} above the lowest`);
  }
});

/* ---- walking across worlds (step 4) ---------------------------------------------------
   The oracle is the bake: the same instances as placements, bakeScene'd into one DAG
   in a store of its own, asked by actor-core's dagWorld. compositeWorld and bakeScene
   share only boxHits (scene-core.test.js holds them to a dense stamp), so a box the
   universe maps wrong answers differently. The bakes, layouts and corridors are
   made once with the real core (U); a mutant is asked only for its universe, its
   walking world and its holes. */
const KIT6 = (() => { const d = kitDesc({ D: 6 }), w = buildKit(d); return { store: w.store, root: w.root, D: 6 }; })();
const bakeOf = (worlds, instances, D) => {
  const store = createStore();
  const root = bakeScene(store, EMPTY, D, instances.map(x => ({ world: worlds.get(x.world), at: x.at, turn: x.turn ?? 0, scale: x.scale ?? 0 })));
  return dagWorld(store, root, D);
};
// Apart in a 256 box: the four turns about y and others off it, a mirror (1, x
// flipped), the lopsided 16³ at ×2 and at ½, off the chunk grid.
const SMALL_WORLDS = new Map([['kit6', KIT6], ['ball', BALL], ['lop', LOP]]);
const SMALL = [
  { world: 'kit6', at: [4, 4, 4], turn: 0 },     { world: 'ball', at: [148, 2, 6], turn: 41 },
  { world: 'kit6', at: [6, 3, 158], turn: 44 },  { world: 'kit6', at: [152, 132, 40], turn: 1 },
  { world: 'ball', at: [178, 9, 140], turn: 8 }, { world: 'lop', at: [96, 0, 100], turn: 17, scale: 1 },
  { world: 'lop', at: [61, 0, 87], turn: 5, scale: -1 },
].map(x => ({ turn: 0, scale: 0, ...x }));
let WALK_FIXTURE = null;
function walkFixture(){
  if (WALK_FIXTURE) return WALK_FIXTURE;
  const small = { worlds: SMALL_WORLDS, instances: SMALL, side: 256, bake: bakeOf(SMALL_WORLDS, SMALL, 8) };
  // The plane: the D = 8 kit and the D = 9 city on two cells of 512, flat ground round the kit.
  const pw = new Map([['kit', KIT], ['city', CITY]]), pl = U.planeOf(pw, [{ world: 'kit' }, { world: 'city' }], { cols: 2 });
  const worlds = withFlats(pw, pl.flats);
  const plane = { worlds, instances: pl.instances, Y: pl.Y, side: 1024, bake: bakeOf(worlds, pl.instances, 10) };
  // Corridors across a border, read off each world's own DAG (every instance here is
  // upright, so a world's voxel is the universe's less its corner): along `a`, from
  // `from` to `to`, at c on the other axis, the walker's three voxels across clear
  // for 6 above the plane and solid under it, on both sides.
  const own = (lo, hi) => {
    for (const x of pl.instances){
      const w = worlds.get(x.world), L = lo.map((v, i) => Math.max(v, x.at[i]) - x.at[i]), H = hi.map((v, i) => Math.min(v, x.at[i] + 2 ** w.D) - x.at[i]);
      if (L.every((v, i) => v < H[i]) && dagWorld(w.store, w.root, w.D).solid(L, H)) return true;
    }
    return false;
  };
  const Y = pl.Y, b = (a, u, c, y0, y1) => { const lo = [0, y0, 0], hi = [0, y1, 0]; lo[a] = Math.min(u[0], u[1]); hi[a] = Math.max(u[0], u[1]); lo[2 - a] = c - 1; hi[2 - a] = c + 2; return [lo, hi]; };
  const corridor = (a, from, to, cs) => {
    for (const c of cs){
      const [l1, h1] = b(a, [from - 2, to + 2], c, Y, Y + 6), [l2, h2] = b(a, [from - 2, to + 2], c, Y - 1, Y);
      if (!own(l1, h1)){
        // Solid under every voxel of the way, so the walker never steps down.
        let floor = true;
        for (let v = Math.min(from, to) - 2; v < Math.max(from, to) + 2 && floor; v++){ const lo = l2.slice(), hi = h2.slice(); lo[a] = v; hi[a] = v + 1; for (let d = -1; d < 2 && floor; d++){ lo[2 - a] = hi[2 - a] = c + d; hi[2 - a]++; floor = own(lo, hi); } }
        if (floor) return { a, from, to, c };
      }
    }
    return null;
  };
  const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
  plane.crossings = [
    ['the kit to flat ground along x', corridor(0, 246, 266, range(8, 248))],
    ['the kit to flat ground along z', corridor(2, 246, 266, range(8, 248))],
    ['flat ground to the city along x', corridor(0, 500, 524, range(8, 504))],
  ];
  for (const [what, c] of plane.crossings) assert.ok(c, `no clear corridor for ${what}`);
  // The dungeon, turned about y, and a mirrored copy at ×2 beside it.
  const dd = DG.dungeonDesc({ D: 8, floors: 4, seed: 1 }), plan = DG.dungeonPlan(dd), dg = DG.buildDungeon(dd, { plan });
  const dungeon = { store: dg.store, root: dg.root, D: 8, holes: DG.secretDoors(plan) };
  WALK_FIXTURE = { small, plane, dungeon };
  return WALK_FIXTURE;
}
// Steer through (x, z) targets with the run held (so it climbs what it meets), a jump
// and a sway when it stops getting nearer; every frame's walker as numbers.
function walkRoute(world, start, targets, { max = 60 * 120, each } = {}){
  const w = WK.createWalker(start), trace = [];
  let ti = 0, frames = 0, best = Infinity, since = 0;
  while (ti < targets.length && frames < max){
    const [x, z] = targets[ti], dx = x - w.p[0], dz = z - w.p[2], l = Math.hypot(dx, dz);
    if (l < 2){ ti++; best = Infinity; since = 0; continue; }
    if (l < best - 0.5){ best = l; since = 0; } else since++;
    const sway = since > 120 ? [Math.cos(frames / 40), Math.sin(frames / 40)] : [0, 0], m = [dx / l + sway[0], dz / l + sway[1]], ml = Math.hypot(...m) || 1;
    WK.stepWalk(w, world, { move: [m[0] / ml, m[1] / ml], sprint: true, climb: true, jump: since > 60 && since % 90 < 10 }, 1 / 60);
    frames++;
    trace.push(w.p[0], w.p[1], w.p[2], w.v[0], w.v[1], w.v[2], w.lift, +w.ground, +w.climbing);
    each?.(w);
  }
  return { reached: ti, frames, trace, w };
}
function walkSuite(M){
  const { small, plane, dungeon } = walkFixture();
  assert.throws(() => M.universeWorld(M.createUniverse(small.worlds, small.instances), 255), /power of two/);
  assert.throws(() => M.universeWorld(M.createUniverse(small.worlds, small.instances), 128), /inside/);
  assert.throws(() => M.universeWorld(M.createUniverse(small.worlds, [{ world: 'ball', at: [-4, 0, 0] }]), 256), /inside/);
  for (const [name, f] of [['small', small], ['plane', plane]]){
    const u = M.createUniverse(f.worlds, f.instances), C = M.universeWorld(u, f.side), B = f.bake, rnd = seeded(name.length * 7 + 1);
    // Random boxes, from walker-sized to a few voxels, some reaching outside.
    for (let i = 0; i < 20000; i++){
      const lo = [0, 1, 2].map(() => Math.floor(rnd() * (f.side + 16)) - 8), hi = lo.map(v => v + 1 + Math.floor(rnd() * 6));
      if (C.solid(lo, hi) !== B.solid(lo, hi)) assert.fail(`${name}: the box [${lo}, ${hi}) is ${C.solid(lo, hi) ? 'solid' : 'clear'} in the universe and not in the bake`);
    }
    // Walk round the instances' tops and back, on both, frame for frame.
    const centre = x => [0, 2].map(a => (x.cube.lo[a] + x.cube.hi[a]) / 2 + 0.5);
    const route = name === 'small' ? [0, 1, 4, 2, 0].map(i => centre(u.instances[i])) : [centre(u.instances[1]), centre(u.instances[0])];
    const start = [route[0][0], name === 'small' ? 100 : 600, route[0][1]];
    const wb = WK.openWorld(B.solid, f.side), wc = WK.openWorld(C.solid, f.side), seen = [];
    const a = walkRoute(wb, start, route.slice(1)), b = walkRoute(wc, start, route.slice(1), { each: w => {
      if (WK.inside(wb, w.o, w.p)) assert.fail(`${name}: the walker is inside the bake at ${w.p}`);
      const i = M.instanceAt(u, [w.p[0], w.p[1] + 2, w.p[2]]); if (i >= 0 && seen[seen.length - 1] !== i) seen.push(i);
    } });
    assert.equal(a.reached, route.length - 1, `${name}: the walk on the bake didn't get round (${a.reached} of ${route.length - 1} at ${a.w.p})`);
    assert.equal(b.frames, a.frames, `${name}: ${b.frames} frames on the universe, ${a.frames} on the bake`);
    for (let i = 0; i < a.trace.length; i++) if (a.trace[i] !== b.trace[i]) assert.fail(`${name}: frame ${Math.floor(i / 9)}, the walker isn't the bake's (${b.trace[i]} for ${a.trace[i]})`);
    // Through three instances at least, of two kinds (small) or all three (the kit, flat ground, the city).
    const kinds = new Set(seen.map(i => u.instances[i].world.split(':')[0]));
    assert.ok(new Set(seen).size >= 3 && kinds.size >= (name === 'small' ? 2 : 3), `${name}: the walk went through ${seen.map(i => u.instances[i].world)}`);
    // The plane: across each border at a clear corridor, on the ground at the plane's height every frame.
    if (name === 'plane') for (const [what, c] of f.crossings){
      const p0 = [0, plane.Y + WK.WALK.eye, 0]; p0[c.a] = c.from + 0.5; p0[2 - c.a] = c.c + 0.5;
      const w = WK.createWalker(p0), was = [];
      for (const [goal, dir] of [[c.to + 0.5, 1], [c.from + 0.5, -1]]){
        for (let n = 0; n < 600 && dir * (goal - w.p[c.a]) > 0; n++){
          const mv = [0, 0]; mv[c.a ? 1 : 0] = dir;
          WK.stepWalk(w, wc, { move: mv }, 1 / 60);
          if (!w.ground || w.p[1] !== plane.Y) assert.fail(`${what}: at ${w.p} the walker isn't standing at the plane's ${plane.Y}`);
          const i = M.instanceAt(u, [w.p[0], w.p[1] + 2, w.p[2]]); if (was[was.length - 1] !== i) was.push(i);
        }
        assert.ok(dir * (goal - w.p[c.a]) <= 0, `${what}: stopped at ${w.p}`);
      }
      assert.equal(was.length, 3, `${what}: the walker went through ${was.map(i => i < 0 ? 'nothing' : u.instances[i].world)}, not there and back`);
      assert.notEqual(was[0], was[1]); assert.equal(was[0], was[2]);
    }
  }
  // Holes: the dungeon turned about y, and a mirrored copy at ×2. A box of the dungeon's
  // voxels, taken to the universe corner by corner, answers as the plain dungeon with its
  // holes answers that box: so every door is where its copy put it, at its size.
  const dw = new Map([['dungeon', dungeon], ['ball', BALL]]), list = [{ world: 'dungeon', at: [0, 0, 0], turn: 41 }, { world: 'dungeon', at: [256, 0, 0], turn: 1, scale: 1 }, { world: 'ball', at: [800, 0, 0] }];
  const u = M.createUniverse(dw, list), asked = [];
  const holes = M.universeHoles(u, (key, w) => { asked.push(key); return w.holes ?? null; });
  assert.deepEqual(asked, ['dungeon', 'ball'], 'holes are asked once a world');
  assert.equal(holes.length, 2 * dungeon.holes.length);
  const plain = WK.withHoles(dagWorld(dungeon.store, dungeon.root, 8).solid, dungeon.holes), held = WK.withHoles(M.universeWorld(u, 1024).solid, holes);
  const dag = dagWorld(dungeon.store, dungeon.root, 8).solid, rnd = seeded(41);
  let doors = 0;
  for (const x of u.instances.slice(0, 2)){
    const toU = (lo, hi) => {
      const ulo = [Infinity, Infinity, Infinity], uhi = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < 8; k++){ const q = U.toUniverse(x.frame, [k & 1 ? hi[0] : lo[0], k & 2 ? hi[1] : lo[1], k & 4 ? hi[2] : lo[2]]); for (let i = 0; i < 3; i++){ ulo[i] = Math.min(ulo[i], q[i]); uhi[i] = Math.max(uhi[i], q[i]); } }
      return [ulo, uhi];
    };
    const boxes = [];
    for (const h of dungeon.holes){
      boxes.push([h.slice(0, 3), h.slice(3)]);
      for (let k = 0; k < 4; k++){ const lo = h.slice(0, 3).map(v => v - 2 + Math.floor(rnd() * 4)); boxes.push([lo, lo.map(v => v + 1 + Math.floor(rnd() * 5))]); }
    }
    for (const [lo, hi] of boxes){
      const want = plain(lo, hi), got = held(...toU(lo, hi));
      if (want !== got) assert.fail(`the dungeon at turn ${x.turn}, scale ${x.scale}: its box [${lo}, ${hi}) is ${got ? 'solid' : 'clear'} in the universe and ${want ? 'solid' : 'clear'} alone`);
      if (!want && dag(lo, hi)) doors++;
    }
  }
  assert.ok(doors >= 2 * dungeon.holes.length, `only ${doors} boxes were doors (solid, and passed)`);
}
test('walking across worlds: the universe as the bake answers, a walker taking the bake\'s steps, the plane\'s borders flush, the dungeon\'s doors turned', () => walkSuite(U));

/* ---- actors across worlds (actors-log step 4, asked for 2026-11-19) ---------------------
   The plane of the walk test (the D = 8 kit and the D = 9 city on two cells, flat ground
   round the kit), and a crowd of fliers, explorers and vehicles led across it by a leash
   moving from the flat ground beside the kit into the city. (Not from inside the kit:
   it's a maze to anything on the ground, actors.md §7, and the page's regather is what
   fetches one stuck there.) The oracle is the bake again: the same population
   ticked on universeWorld and on the instances baked into one DAG must be the same bytes
   every 50 ticks (so compositeWorld's solid and room answer every kind's probes as the
   bake does), never in the bake's rock, and the vehicles must have driven from flat ground
   into the city, the explorers through two instances at least. */
function actorsAcross(M){
  const { plane: f } = walkFixture(), u = M.createUniverse(f.worlds, f.instances), C = M.universeWorld(u, f.side), B = f.bake;
  const N = 60, Y = f.Y, from = [384, Y + 12, 128], to = [800, Y + 12, 256], T = 2400;
  const make = world => {
    const A = AC.createActors(N);
    for (let i = 0; i < N; i++){ AC.spawnNear(world, A, i, [3 + i % 5, 3 + i % 5, 3 + i % 5], 4, from, 24, 32, 0); A.kind[i] = i % 3; }
    return A;
  };
  const a = make(C), b = make(B);
  const hash = A => { let h = A.t; for (const arr of [A.alive, A.pos, A.vel, A.hold, A.heading, A.down, A.goal, A.speed]) for (let i = 0; i < arr.length; i++) h = AC.mix(h, arr[i]); return h; };
  if (hash(a) !== hash(b)) assert.fail('actors: the spawns differ between the universe and the bake');
  const seen = [new Set(), new Set(), new Set()];
  for (let t = 0; t < T; t++){
    const k = Math.min(1, t / (0.8 * T)), at = from.map((v, i) => Math.round((v + (to[i] - v) * k) * AC.ONE));
    const params = { ...AC.FLIER, seed: 4, leash: { at, radius: 48, shift: 4, max: 256, inner: 16, innerShift: 2, innerMax: 192 } };
    AC.tickActors(C, a, params); AC.tickActors(B, b, params);
    if (t % 50 === 49 && hash(a) !== hash(b)) assert.fail(`actors: tick ${t}, the universe's population isn't the bake's`);
    for (let i = 0; i < N; i++){
      if (!a.alive[i]) continue;
      const [lo, hi] = AC.restBox(a, i);
      if (B.solid(lo, hi)) assert.fail(`actors: tick ${t}, ${AC.KINDS[a.kind[i]]} ${i} is in the bake's rock at ${lo}`);
      const j = M.instanceAt(u, [(lo[0] + hi[0]) >> 1, lo[1], (lo[2] + hi[2]) >> 1]);
      if (j >= 0) seen[a.kind[i]].add(j);
    }
  }
  const names = s => [...s].map(j => u.instances[j].world);
  const vw = new Set(names(seen[2]).map(w => w.split(':')[0]));
  assert.ok(vw.has('city') && vw.has('flat'), `actors: the vehicles went through ${names(seen[2])}`);
  assert.ok(seen[1].size >= 2, `actors: the explorers went through ${names(seen[1])}`);
}
test('actors across worlds: fliers, explorers and vehicles on the universe as on the bake, the vehicles from flat ground into the city', () => actorsAcross(U));

/* ---- the endless lattice (step 5) ------------------------------------------------------
   endlessOf, districtOf, cellOf, cellsAround, endlessWindow, recentre and worldsToDrop
   against promises stated without their arithmetic:
     - the plane's height is the highest ground any cell could bring (given grounds
       where each term in turn is the highest);
     - districts against a brute force over the centres three squares round (the core
       searches two), with the centre written in floats;
     - every tile a world of its district's kind (or a park), named as the page names
       it, turned about y, at ×2 only if a kit, the scatter's seeds three;
     - the disc against a brute force;
     - a window: every cell of the disc once, every 256 square of it under one ground
       (a grounded world's footprint or a flat tile), flat under a groundless world,
       every ground at Y, the cubes inside [0, side) and over y = 0, no overlaps
       (createUniverse), an unbuilt cell a park, the wanted worlds each once, nearest
       first; and THE ROLLING ORIGIN: a cell's instances in absolute voxels (at plus
       the window's offset) are the same in every window that holds it, and the walker's
       world (universeWorld) answers a box the same in both;
     - re-centring against a brute force of its rule; the held worlds' drops against
       theirs.
   The worlds are stand-ins of the right depth and datum (the real kit and city, a
   terrain at D = 9 for the dungeon and the scatter), since planeOf asks only that. */
const GROUNDS = { kit: kitGround(kitDesc({ D: 8 })), city: cityGround(cityDesc({ D: 9 })), dungeon: DG.dungeonGround(DG.dungeonDesc({ D: 9, floors: 3 })), scatter: 195, math: 195 };
const TERRAIN9 = shapeWorld('terrain', 9);
// A file whose content floats: the lopsided 16³ baked 200 up a D = 8 cube.
const FLOATER = (() => { const store = createStore(); return { store, root: bakeScene(store, EMPTY, 8, [{ world: LOP, at: [40, 200, 40], turn: 0, scale: 0 }]), D: 8 }; })();
const standIn = (L, t) => t.kind === 'kit' ? { ...KIT, ground: L.grounds.kit } : t.kind === 'city' ? { ...CITY, ground: L.grounds.city }
  : t.kind === 'file' ? { ...(t.world === 'file:9' ? FLOATER : BALL), ground: null } : { ...TERRAIN9, ground: L.grounds[t.kind] };
function builtFor(L, win, every = 1){
  const m = new Map([[U.flatKey(8), flatWorld(8)]]);
  win.want.forEach((t, n) => { if (n % every === 0) m.set(t.world, standIn(L, t)); });
  return m;
}
// The district by brute force: centres three squares round, in floats.
function districtOracle(M, L, i, j){
  const G = L.district, I0 = Math.floor(i / G), J0 = Math.floor(j / G);
  let best = null;
  for (let J = J0 - 3; J <= J0 + 3; J++) for (let I = I0 - 3; I <= I0 + 3; I++){
    const h = hashOf(L.seed, I, J), cx = I * G + h % G + 0.5, cz = J * G + (h >>> 8) % G + 0.5;
    const d = (i + 0.5 - cx) ** 2 + (j + 0.5 - cz) ** 2;
    if (!best || d < best.d || (d === best.d && h < best.h)) best = { I, J, h, d };
  }
  return best;
}
// The core's hash, written out (it's the lattice's definition, not its arithmetic).
function hashOf(a, b, c){
  const h2 = (a, b) => {
    let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d); h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
    return (h ^ (h >>> 16)) >>> 0;
  };
  return h2(h2(a, b), c);
}
function endlessSuite(M){
  // The plane's height: each term the highest in turn.
  const base = { kit: 4, city: 8, dungeon: 48, scatter: 100, math: 100 };
  assert.equal(M.endlessOf(1, { grounds: base }).Y, 128, 'flat ground\'s centre plane the highest');
  assert.equal(M.endlessOf(1, { grounds: { ...base, scatter: 195 } }).Y, 195, 'the scatter\'s');
  assert.equal(M.endlessOf(1, { grounds: { ...base, dungeon: 150 } }).Y, 150, 'the dungeon\'s');
  assert.equal(M.endlessOf(1, { grounds: { ...base, math: 170 } }).Y, 170, 'the math world\'s');
  assert.throws(() => M.endlessOf(1, { grounds: { kit: 4, city: 8, dungeon: 48, scatter: 100 } }), /datum for the math/);
  assert.equal(M.endlessOf(1, { grounds: { ...base, city: 140 } }).Y, 140, 'the city\'s');
  assert.equal(M.endlessOf(1, { grounds: { ...base, kit: 90 } }).Y, 180, 'the kit\'s at ×2');
  assert.equal(M.endlessOf(1, { grounds: base, files: [{ key: 'file:9', world: FLOATER }] }).Y, 200, 'a file\'s content bottom');
  assert.throws(() => M.endlessOf(0, { grounds: base }), /seed/);
  assert.throws(() => M.endlessOf(1, { grounds: { kit: 4, city: 8, dungeon: 48 } }), /datum/);
  const wide = M.endlessOf(1, { grounds: base, files: [{ key: 'file:1', world: { ...KIT, D: 10 } }, { key: 'file:2', world: BALL }] });
  assert.deepEqual([wide.files, wide.left], [[{ key: 'file:2', D: BALL.D }], 1], 'a file wider than a cell left out');
  assert.ok(!M.endlessOf(1, { grounds: base }).kinds.some(k => k.kind === 'file'), 'no file districts without files');

  for (const [seed, files] of [[1, []], [7, [{ key: 'file:2', world: BALL }, { key: 'file:9', world: FLOATER }]]]){
    const L = M.endlessOf(seed, { grounds: GROUNDS, files }), label = `seed ${seed}${files.length ? ' with files' : ''}`;
    assert.equal(L.Y, files.length ? 200 : 195, `${label}: Y`);
    // Districts and tiles over a region either side of zero.
    const kinds = new Map(), worlds = new Map(), byDistrict = new Map();
    let tiles = 0, parksIn = 0, cellsIn = 0;
    for (let j = -40; j < 40; j++) for (let i = -40; i < 40; i++){
      const d = M.districtOf(L, i, j), o = districtOracle(M, L, i, j);
      assert.deepEqual([d.I, d.J], [o.I, o.J], `${label}: cell ${i},${j}'s district`);
      const t = M.cellOf(L, i, j);
      assert.deepEqual(M.cellOf(L, i, j), t, `${label}: cell ${i},${j} the same twice`);
      const dk = `${d.I},${d.J}`;
      if (!byDistrict.has(dk)) byDistrict.set(dk, d.kind.kind);
      assert.equal(byDistrict.get(dk), d.kind.kind, `${label}: district ${dk} one kind`);
      if (d.kind.kind !== 'park'){ cellsIn++; if (!t) parksIn++; }
      if (!t){ kinds.set('park', (kinds.get('park') ?? 0) + 1); continue; }
      tiles++;
      assert.equal(t.kind, d.kind.kind, `${label}: cell ${i},${j} is its district's kind`);
      kinds.set(t.kind, (kinds.get(t.kind) ?? 0) + 1);
      assert.ok(Y_TURNS.includes(t.turn), `${label}: cell ${i},${j} turned ${t.turn}, not about y`);
      assert.ok(t.scale === 0 || (t.scale === 1 && t.kind === 'kit'), `${label}: cell ${i},${j} (${t.kind}) at scale ${t.scale}`);
      if (t.kind === 'file') assert.ok(files.some(f => f.key === t.world), `${label}: a file not on the shelf`);
      else {
        assert.equal(t.world, `${t.kind}:${t.seed}`, `${label}: ${t.world} named as the page names it`);
        assert.ok(Number.isInteger(t.seed) && t.seed >= 1 && t.seed <= 0xffff, `${label}: seed ${t.seed}`);
        assert.equal(t.D, M.ENDLESS_KINDS.find(k => k.kind === t.kind).D, `${label}: ${t.world}'s depth`);
        if (t.kind === 'scatter') assert.ok([0, 1, 2].some(k => t.seed === (seed + k - 1) % 0xffff + 1), `${label}: scatter seed ${t.seed}`);
      }
      const w = worlds.get(t.world);
      if (w) assert.deepEqual([w.D, w.kind], [t.D, t.kind], `${label}: ${t.world} the same world wherever it's named`);
      else worlds.set(t.world, t);
    }
    for (const k of ['kit', 'city', 'dungeon', 'scatter', 'math', 'park', ...(files.length ? ['file'] : [])]) assert.ok(kinds.get(k) > 0, `${label}: no ${k} in 6,400 cells`);
    assert.ok([...kinds.keys()].every(k => k === 'park' || L.kinds.some(x => x.kind === k)), `${label}: a kind it doesn't have`);
    assert.ok(parksIn / cellsIn > 0.05 && parksIn / cellsIn < 0.15, `${label}: ${parksIn} of ${cellsIn} cells in built districts are parks`);
    assert.ok(worlds.size < tiles / 4, `${label}: ${worlds.size} worlds for ${tiles} tiles: they should repeat`);
    assert.ok(new Set([...worlds.values()].filter(t => t.kind === 'scatter').map(t => t.seed)).size <= 3, `${label}: three scatters at most`);
    assert.ok(byDistrict.size > 300, `${label}: ${byDistrict.size} districts`);

    // The disc.
    for (const r of [0, 1, 3, 4]){
      const got = M.cellsAround([5, -3], r), want = [];
      for (let dj = -r - 1; dj <= r + 1; dj++) for (let di = -r - 1; di <= r + 1; di++) if (di * di + dj * dj <= r * r + r) want.push(`${5 + di},${-3 + dj}`);
      assert.deepEqual(got.map(c => `${c[0]},${c[1]}`).sort(), want.sort(), `the disc of ${r}`);
      for (let n = 1; n < got.length; n++) assert.ok(got[n][2] >= got[n - 1][2], `the disc of ${r}, nearest first`);
      assert.ok(got.some(c => c[0] === 5 + r) && got.some(c => c[1] === -3 - r), `the disc of ${r} reaches ${r} on the axes`);
    }

    // Windows.
    const C = L.cell, r = L.radius, wins = [];
    for (const [centre, every] of [[[0, 0], 1], [[1, 0], 1], [[3, -2], 1], [[-60, 41], 1], [[0, 0], 2], [[40000, -70000], 1]]){
      const at = `${label}, centre ${centre}${every > 1 ? ', half built' : ''}`;
      const first = M.endlessWindow(L, centre, new Map());
      const built = builtFor(L, first, every), win = M.endlessWindow(L, centre, built);
      wins.push({ win, built, every });
      assert.deepEqual(win.origin, [centre[0] - r, centre[1] - r], `${at}: the origin`);
      assert.deepEqual(win.offset, [win.origin[0] * C, 0, win.origin[1] * C], `${at}: the offset`);
      assert.ok(win.side >= (2 * r + 1) * C && win.side / 2 < (2 * r + 1) * C, `${at}: side ${win.side}`);
      assert.deepEqual(win.cells.map(c => `${c.i},${c.j}`), M.cellsAround(centre, r).map(c => `${c[0]},${c[1]}`), `${at}: the disc's cells, nearest first`);
      // The wanted worlds: each once, in the order of the nearest cell naming it.
      const wantKeys = [];
      for (const c of win.cells) if (c.tile && !wantKeys.includes(c.tile.world)) wantKeys.push(c.tile.world);
      assert.deepEqual(win.want.map(t => t.world), wantKeys, `${at}: the wanted worlds`);
      for (const c of win.cells) assert.equal(c.built, !!c.tile && built.has(c.tile.world), `${at}: cell ${c.i},${c.j} built`);
      // createUniverse takes it: no overlaps; every cube in [0, side) and over 0.
      const u = M.createUniverse(built, win.instances);
      for (const x of u.instances) for (let a = 0; a < 3; a++) assert.ok(x.cube.lo[a] >= 0 && x.cube.hi[a] <= win.side, `${at}: ${x.world}'s cube on axis ${a}`);
      // Every 256 square of every cell under one ground, flat under a groundless world,
      // every ground at Y; an unbuilt cell four flat tiles.
      const cover = new Map(), F = 256;
      const mark = (x, z, s, what) => { for (let b = z; b < z + s; b += F) for (let a = x; a < x + s; a += F){ const k = `${a},${b}`; assert.ok(!cover.has(k), `${at}: ${k} under ${cover.get(k)} and ${what}`); cover.set(k, what); } };
      for (const x of u.instances){
        const w = built.get(x.world), side = 2 ** (w.D + x.scale);
        if (x.world === U.flatKey(8)){ assert.equal(x.at[1] + U.flatGround(8), L.Y, `${at}: flat ground at Y`); mark(x.at[0], x.at[2], side, x.world); continue; }
        if (w.ground != null){ assert.equal(x.at[1] + w.ground * 2 ** x.scale, L.Y, `${at}: ${x.world}'s ground at Y`); mark(x.at[0], x.at[2], side, x.world); }
        else {
          assert.equal(Math.floor(x.content.lo[1]), L.Y, `${at}: ${x.world} stands on the plane`);
          for (let b = x.at[2]; b < x.at[2] + side; b += F) for (let a = x.at[0]; a < x.at[0] + side; a += F) assert.ok(u.instances.some(f => f.world === U.flatKey(8) && f.at[0] <= a && a < f.at[0] + F * 1 && f.at[2] <= b && b < f.at[2] + F), `${at}: no flat ground under ${x.world} at ${a},${b}`);
        }
      }
      for (const c of win.cells){
        const x0 = (c.i - win.origin[0]) * C, z0 = (c.j - win.origin[1]) * C;
        for (let b = z0; b < z0 + C; b += F) for (let a = x0; a < x0 + C; a += F) assert.ok(cover.has(`${a},${b}`), `${at}: cell ${c.i},${c.j} has a hole at ${a},${b}`);
        if (!c.built){
          const inCell = u.instances.filter(x => x.at[0] >= x0 && x.at[0] < x0 + C && x.at[2] >= z0 && x.at[2] < z0 + C);
          assert.ok(inCell.length === 4 && inCell.every(x => x.world === U.flatKey(8)), `${at}: unbuilt cell ${c.i},${c.j} isn't a park`);
        }
      }
      assert.equal(cover.size, win.cells.length * 4, `${at}: covered beyond its cells`);
    }
    // The rolling origin: a cell's instances in absolute voxels, the same in every window holding it.
    const absOf = ({ win }) => {
      const m = new Map();
      for (const x of win.instances){
        const a = [x.at[0] + win.offset[0], x.at[1], x.at[2] + win.offset[2]], k = `${Math.floor(a[0] / C)},${Math.floor(a[2] / C)}`;
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(`${x.world}@${a}/${x.turn}/${x.scale}`);
      }
      return m;
    };
    const A = absOf(wins[0]), B = absOf(wins[1]), Cc = absOf(wins[2]);
    let shared = 0;
    for (const [k, list] of A) for (const other of [B, Cc]) if (other.has(k)){ shared++; assert.deepEqual(other.get(k), list, `${label}: cell ${k} moved with the origin`); }
    assert.ok(shared > 40, `${label}: ${shared} cells shared`);
    // And the walker's world answers a box the same in both (universeWorld over each window).
    const wa = M.universeWorld(M.createUniverse(wins[0].built, wins[0].win.instances), wins[0].win.side);
    const wb = M.universeWorld(M.createUniverse(wins[1].built, wins[1].win.instances), wins[1].win.side);
    const d = [wins[0].win.offset[0] - wins[1].win.offset[0], 0, wins[0].win.offset[2] - wins[1].win.offset[2]], rand = seeded(seed);
    let solid = 0;
    for (let n = 0; n < 3000; n++){
      // Absolute cells −2…2 on x and z are in both windows (centres 0,0 and 1,0, radius 4).
      const lo = [(-2 + rand() * 5) * C, L.Y - 40 + rand() * 120, (-2 + rand() * 5) * C].map(Math.floor), s = [1 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 6)];
      const la = lo.map((v, a) => v - wins[0].win.offset[a]), lb = la.map((v, a) => v + d[a]);
      const ha = la.map((v, a) => v + s[a]), hb = lb.map((v, a) => v + s[a]), ga = wa.solid(la, ha);
      assert.equal(wb.solid(lb, hb), ga, `${label}: the box at ${lo} answered differently in the two windows`);
      solid += ga;
    }
    assert.ok(solid > 300 && solid < 2700, `${label}: ${solid} of 3,000 boxes solid`);

    // Re-centring against its rule written out.
    const win = wins[2].win, m = L.margin;
    for (let n = 0; n < 4000; n++){
      const eye = [rand() * win.side * 0.6, 300, rand() * win.side * 0.6], got = M.recentre(L, win, eye);
      const cell = [win.origin[0] + Math.floor(eye[0] / C), win.origin[1] + Math.floor(eye[2] / C)];
      const lo = [(win.centre[0] - win.origin[0]) * C - m, (win.centre[1] - win.origin[1]) * C - m];
      const near = eye[0] >= lo[0] && eye[0] < lo[0] + C + 2 * m && eye[2] >= lo[1] && eye[2] < lo[1] + C + 2 * m;
      assert.deepEqual(got, near ? win.centre : cell, `${label}: re-centring at ${eye}`);
    }
    const x0 = (win.centre[0] - win.origin[0]) * C;
    assert.deepEqual(M.recentre(L, win, [x0 + C + m - 1, 0, (win.centre[1] - win.origin[1]) * C + 1]), win.centre, `${label}: the margin`);
    assert.deepEqual(M.recentre(L, win, [x0 + C + m, 0, (win.centre[1] - win.origin[1]) * C + 1]), [win.centre[0] + 1, win.centre[1]], `${label}: past it`);
    assert.deepEqual(M.cellAt(L, [-1, 7, 513]), [-1, 1], 'cellAt');
  }

  // The held worlds' drops.
  const rand = seeded(77);
  for (let n = 0; n < 400; n++){
    const held = Array.from({ length: 1 + Math.floor(rand() * 20) }, (_, k) => ({ key: 'w' + k, bytes: 1 + Math.floor(rand() * 100), seen: Math.floor(rand() * 10) }));
    const want = new Set(held.filter(() => rand() < 0.3).map(h => h.key)), budget = Math.floor(rand() * 1000);
    const drop = M.worldsToDrop(held, want, budget), dropped = new Set(drop), total = held.reduce((a, h) => a + h.bytes, 0);
    const left = held.filter(h => !dropped.has(h.key)), rest = left.reduce((a, h) => a + h.bytes, 0);
    assert.equal(dropped.size, drop.length, 'a world dropped once');
    for (const k of drop) assert.ok(!want.has(k), 'a wanted world dropped');
    const coldLeft = left.filter(h => !want.has(h.key));
    if (rest > budget) assert.equal(coldLeft.length, 0, 'over budget with an unwanted world kept');
    if (total <= budget) assert.equal(drop.length, 0, 'dropped under budget');
    if (drop.length){
      const last = held.find(h => h.key === drop[drop.length - 1]);
      assert.ok(rest + last.bytes > budget, 'dropped one too many');
      const newest = Math.max(...drop.map(k => held.find(h => h.key === k).seen));
      for (const h of coldLeft) assert.ok(h.seen >= newest, 'a newer world dropped before an older one');
    }
  }
}
test('the endless lattice: the plane\'s height, districts by brute force, tiles, the disc, windows covered and at Y, the rolling origin, re-centring, the held worlds', () => endlessSuite(U));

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
  ['plane: flat tiles of one unit only', 'if (inside(x, z, s) && !meets(x, z, s) &&', 'if (s === unit && inside(x, z, s) && !meets(x, z, s) &&'],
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
  ['walking: the turns left out', 'at: x.at, turn: x.turn, scale', 'at: x.at, turn: 0, scale'],
  ['walking: the scales left out', 'turn: x.turn, scale: x.scale }));', 'turn: x.turn, scale: 0 }));'],
  ['walking: worlds outside the side', 'if (u.box.lo[i] < 0 || u.box.hi[i] > side) throw', 'if (false) throw'],
  ['holes: not turned', 'const b = boxToUniverse(inst.frame, [h[0], h[1], h[2]], [h[3], h[4], h[5]]);', 'const b = { lo: [h[0], h[1], h[2]], hi: [h[3], h[4], h[5]] };'],
  ['holes: the first copy\'s only', 'if (!memo.has(inst.world)) memo.set(', 'if (memo.has(inst.world)) continue; else memo.set('],
  ['holes: y and z swapped', 'out.push([b.lo[0], b.lo[1], b.lo[2], b.hi[0], b.hi[1], b.hi[2]]);', 'out.push([b.lo[0], b.lo[1], b.lo[2], b.hi[0], b.hi[2], b.hi[1]]);'],
  ['tint: one hue', 'const kind = key.slice(0, key.indexOf(\':\')), base = TINT_KIND[kind] ?? TINT_KIND.file;', 'const kind = key.slice(0, key.indexOf(\':\')), base = TINT_KIND.file;'],
  // The endless lattice (step 5).
  ['plane: a given Y ignored', '    Y = fixedY;\n', '\n'],
  ['plane: flatMax ignored', '!meets(x, z, s) && Math.log2(s) <= flatMax)', '!meets(x, z, s))'],
  ['endless: the math world\'s datum unasked', "export const GROUNDED = ['kit', 'city', 'dungeon', 'scatter', 'math'];", "export const GROUNDED = ['kit', 'city', 'dungeon', 'scatter'];"],
  ['endless: no math districts', "  { kind: 'math', weight: 2, D: 9, pool: 2 },\n", ''],
  ['endless: Y without the kit at ×2', 'Y = Math.max(Y, 2 * grounds.kit);', 'Y = Math.max(Y, grounds.kit);'],
  ['endless: Y without the files', 'if (b) Y = Math.max(Y, Math.floor(b.lo[1]));', 'if (b) Y = Math.max(Y, 0);'],
  ['endless: a file of any width', 'fit = files.filter(f => 2 ** f.world.D <= C)', 'fit = files.filter(f => 2 ** f.world.D <= 4 * C)'],
  ['districts: ties to the larger hash', '(d === best.d && h < best.h)', '(d === best.d && h > best.h)'],
  ['districts: centres unjittered on z', 'cz = 2 * (J * G + (h >>> 8) % G) + 1;', 'cz = 2 * (J * G + h % G) + 1;'],
  ['cells: no parks in districts', 'if (K.kind === \'park\' || h % L.park === 0) return null;', 'if (K.kind === \'park\') return null;'],
  ['cells: turns off y', 'const turn = Y_TURNS[(h >>> 4) & 3],', 'const turn = (h >>> 4) & 3,'],
  ['cells: any kind at ×2', "const scale = K.kind === 'kit' && ((h >>> 16) & 3) === 0 ? 1 : 0;", 'const scale = ((h >>> 16) & 3) === 0 ? 1 : 0;'],
  ['cells: scatters by the district', 'wrapSeed(L.seed + (d.base + pick) % SCATTER_SEEDS)', 'wrapSeed(d.base + pick)'],
  ['cells: no pool, a seed a cell', 'pick = (h >>> 8) % (K.pool ?? 1);', 'pick = (h >>> 8) % 60000;'],
  ['disc: a square', 'if (d <= r * r + r) out.push(', 'if (true) out.push('],
  ['window: the origin not rolled', 'origin = [centre[0] - r, centre[1] - r]', 'origin = [-r, -r]'],
  ['window: unbuilt cells empty', 'instances.push({ world: fk, at: [x0 + a, L.Y - flatGround(L.flatK), z0 + b], turn: 0, scale: 0 });', ';'],
  ['window: a wanted world twice', 'if (tile && !named.has(tile.world)){ named.add(tile.world); want.push(tile); }', 'if (tile){ named.add(tile.world); want.push(tile); }'],
  ['window: z by i', 'z0 = (j - origin[1]) * C', 'z0 = (i - origin[0]) * C'],
  ['window: the side a cell short', 'while (side < (2 * r + 1) * C) side *= 2;', 'while (side < 2 * r * C) side *= 2;'],
  ['recentre: no margin', 'const C = L.cell, m = L.margin;', 'const C = L.cell, m = 0;'],
  ['recentre: the cell from y', 'win.origin[1] + Math.floor(eye[2] / C)]', 'win.origin[1] + Math.floor(eye[1] / C)]'],
  ['held: a wanted world dropped', 'const cold = held.filter(h => !want.has(h.key))', 'const cold = held.filter(h => true)'],
  ['held: the newest dropped first', 'sort((a, b) => a.seen - b.seen ||', 'sort((a, b) => b.seen - a.seen ||'],
  ['held: one too many', 'if (total <= budget) break;', 'if (total < 0) break;'],
  // The flat ground the hills' crust deep (asked for 2026-11-19).
  ['flat: clay\'s 64 deep', 'export const flatDesc = k => clayDesc({ D: k, lump: 0, ground: true, depth: FLAT_DEPTH });', 'export const flatDesc = k => clayDesc({ D: k, lump: 0, ground: true });'],
  ['flat: a crust of 16', 'FLAT_DEPTH = 2;', 'FLAT_DEPTH = 16;'],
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
      for (const suite of [framesSuite, universeSuite, planeSuite, demoSuite, walkSuite, endlessSuite, flatSuite]){
        try { suite(M); } catch (e){ caught = e; break; }
      }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
