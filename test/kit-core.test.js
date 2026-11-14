/* kit-core.js against independent computations (docs/kit-plan.md,
   decision 8). Nothing here reuses kit-core's composition, its turns or
   its colour walk; what is shared is the plan (kitPlan's choices), the
   part definitions (PARTS) and the gamut's two constants:
   - the world, voxel for voxel, against a dense stamp at D = 8: each
     part's voxels carried up through affine maps (a signed permutation
     from dag-core's applyG about the child's centre, plus the slot's
     corner), composed here, with the ground on and off;
   - deeper worlds (D = 10, 12) at sampled points, by the inverse walk
     of the same maps, since 1,024³ is too big to stamp;
   - the colour field against the same maps: the point's position in its
     level-c entry's frame, from the map that entry was stamped with, for
     every colour level;
   - the plan's promises: grounded masks fill their bottom layer with
     floors turned about y, the top two levels are upright, a grounded
     world is solid for y < 4 edge to edge, and without the ground the
     lower levels are turned every way;
   - ids children-first, and the prune keeping exactly what the root
     reaches;
   - the descriptor's checks and the permalink round trip;
   - the ornament share (kit-findings §5): one draw, so only level 1's
     children move, and its promise at 0, 25 and 100%; the ornament
     library the same for every seed, and a kit assembled from ranges
     built in stores of their own equal to the plain build. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyG, FIRST_NODE, EMPTY } from '../dag-core.js';
import { createSpecimenCore } from '../specimen-core.js';
import { createCounts } from '../dag-core.js';
import { recipeOf } from '../lattice-core.js';
import { rgb8 } from '../attr-core.js';
import { kitDesc, kitPlan, buildKit, kitColour, kitParam, kitFromParam, PARTS, PART_NAMES, PART, sideOf, Y_TURNS, GROUNDED,
         FAMILIES, GROUND_PARTS, GAMUT_LIFT, GAMUT_SPAN, KIT_DEFAULTS, ORNAMENT_SEED, ornamentRanges, buildOrnamentRange,
         assembleKit, ornamentOcc } from '../kit-core.js';

const core = createSpecimenCore();
// The parts, from their definitions and block-showroom's recipes.
function partsOf(desc){
  const occs = PART_NAMES.map(n => {
    const o = new Uint8Array(PART ** 3);
    for (let z = 0, i = 0; z < PART; z++) for (let y = 0; y < PART; y++) for (let x = 0; x < PART; x++, i++) o[i] = PARTS[n](x, y, z) ? 1 : 0;
    return o;
  });
  for (let n = 0; n < desc.ornaments; n++){
    const r = recipeOf(core, { R: PART, seed: ORNAMENT_SEED, axes: 'random', n: [1, 1, 1] }, n);
    occs.push(core.buildBlock(r.P, r.levels).occ);
  }
  return occs;
}

/* ---- affine maps: world = M·v + b, M a signed permutation (rows) -------- */
const matOf = e => {
  const cols = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(v => applyG(v, e));
  return [0, 1, 2].map(i => [0, 1, 2].map(k => cols[k][i]));
};
const mv = (M, v) => M.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const mm = (A, B) => A.map(r => [0, 1, 2].map(k => r[0] * B[0][k] + r[1] * B[1][k] + r[2] * B[2][k]));
const mtv = (M, v) => [0, 1, 2].map(k => M[0][k] * v[0] + M[1][k] * v[1] + M[2][k] * v[2]);
const ID = { M: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], b: [0, 0, 0] };
/* The child in slot (i, j, k) of an entry of level l, turned by e about
   its own centre: v ↦ corner + h + G·(v − h), h half the child's side,
   then the parent's map. */
function childMap({ M, b }, l, slot, e){
  const s = sideOf(l - 1), h = s / 2, G = matOf(e), corner = [slot & 3, slot >> 2 & 3, slot >> 4].map(c => c * s + h);
  const MG = mm(M, G), off = mv(M, corner), back = mv(MG, [h, h, h]);
  return { M: MG, b: b.map((v, a) => v + off[a] - back[a]) };
}
const colourAt = ({ M, b }, c, p) => {
  const u = mtv(M, p.map((v, a) => v - b[a])), k = GAMUT_SPAN / sideOf(c);
  return rgb8(GAMUT_LIFT + k * u[0], GAMUT_LIFT + k * u[1], GAMUT_LIFT + k * u[2]);
};

/* The dense stamp: every part voxel's centre carried to the world, and
   its colour read from the map of the level-c entry it lies in. */
function stamp(desc){
  const plan = kitPlan(desc), parts = partsOf(desc), side = 2 ** desc.D, occ = new Uint8Array(side ** 3), col = new Uint32Array(side ** 3);
  const go = (l, j, map, cmap) => {
    if (l === desc.colourLevel) cmap = map;
    if (l === 0){
      const o = parts[j];
      for (let z = 0, i = 0; z < PART; z++) for (let y = 0; y < PART; y++) for (let x = 0; x < PART; x++, i++){
        if (!o[i]) continue;
        const p = mv(map.M, [x + 0.5, y + 0.5, z + 0.5]).map((v, a) => v + map.b[a]), at = Math.floor(p[0]) + side * (Math.floor(p[1]) + side * Math.floor(p[2]));
        occ[at] = 1; col[at] = colourAt(cmap, desc.colourLevel, p);
      }
      return;
    }
    const lv = plan.levels[l];
    for (let s = 0; s < 64; s++){
      const c = lv.child[64 * j + s];
      if (c >= 0) go(l - 1, c, childMap(map, l, s, lv.turn[64 * j + s]), cmap);
    }
  };
  go(plan.L, 0, ID, null);
  return { occ, col };
}
/* The inverse: which part voxel a point is, if any, and its colour. */
function pointOracle(desc){
  const plan = kitPlan(desc), parts = partsOf(desc);
  return p => {
    let map = ID, cmap = null, j = 0;
    for (let l = plan.L; ; l--){
      if (l === desc.colourLevel) cmap = map;
      const v = mtv(map.M, p.map((x, a) => x - map.b[a]));
      if (l === 0){
        const [x, y, z] = v.map(Math.floor);
        return parts[j][x + PART * (y + PART * z)] ? { solid: 1, colour: colourAt(cmap, desc.colourLevel, p) } : { solid: 0 };
      }
      const s = sideOf(l - 1), slot = Math.floor(v[0] / s) + 4 * Math.floor(v[1] / s) + 16 * Math.floor(v[2] / s), at = 64 * j + slot;
      const c = plan.levels[l].child[at];
      if (c < 0) return { solid: 0 };
      map = childMap(map, l, slot, plan.levels[l].turn[at]); j = c;
    }
  };
}
function childrenFirst(s){
  for (let id = FIRST_NODE; id <= s.maxId; id++)
    for (let o = 0; o < 8; o++) if (s.child(id, o) >= id) return `node ${id}, child ${o} is ${s.child(id, o)}`;
  return null;
}

test('the world equals a dense stamp of its plan, ground on and off (D = 8)', { timeout: 120000 }, () => {
  for (const over of [{ D: 8, ground: false, libs: [5], ornaments: 2, seed: 3, colourLevel: 1 },
                      { D: 8, ground: true, libs: [6], ornaments: 1, seed: 7, colourLevel: 0 },
                      { D: 8, ground: true, libs: [7], ornaments: 5, share: 60, seed: 5, colourLevel: 1 },
                      { D: 8, ground: true, colourLevel: 2 },
                      // D = 6, one level: the world is the grounded top over parts, or a frame of them.
                      { D: 6 }, { D: 6, ground: false, ornaments: 3, seed: 4, colourLevel: 0 }, { D: 6, seed: 11, share: 50 }]){
    const desc = kitDesc(over), k = buildKit(desc), side = 2 ** desc.D, { occ, col } = stamp(desc);
    const got = k.store.expand(k.root, desc.D);
    let diff = 0, solid = 0;
    for (let i = 0; i < occ.length; i++){ if (got[i] !== occ[i]) diff++; solid += occ[i]; }
    assert.equal(diff, 0, `${JSON.stringify(over)}: ${diff} voxels differ`);
    assert.ok(solid > 1000, `${JSON.stringify(over)}: only ${solid} voxels`);
    assert.equal(k.root, k.store.fromDense(occ, side).root, `${JSON.stringify(over)}: not the canonical id`);
    // The colour field on every solid voxel's centre.
    const f = kitColour(desc, rgb8);
    let bad = 0, first = null;
    for (let z = 0, i = 0; z < side; z++) for (let y = 0; y < side; y++) for (let x = 0; x < side; x++, i++){
      if (!occ[i]) continue;
      const c = f(x + 0.5, y + 0.5, z + 0.5);
      if (c !== col[i]){ bad++; first ||= [x, y, z, c, col[i]]; }
    }
    assert.equal(bad, 0, `${JSON.stringify(over)}: ${bad} colours differ, first ${first}`);
  }
});

test('deeper worlds agree with the inverse walk at sampled points (D = 10, 12)', { timeout: 120000 }, () => {
  for (const over of [{ D: 10, ground: false, seed: 2, colourLevel: 2 }, { D: 10, ground: true, colourLevel: 3 }, { D: 12, ground: true, colourLevel: 1, ornaments: 6 }]){
    const desc = kitDesc(over), k = buildKit(desc), side = 2 ** desc.D, at = pointOracle(desc), f = kitColour(desc, rgb8);
    let h = 12345, solid = 0;
    const rnd = () => (h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0, (h >>> 0) / 4294967296);
    for (let n = 0; n < 200000; n++){
      // Half uniform, half in the bottom sixteenth, where the ground is.
      const x = Math.floor(rnd() * side), z = Math.floor(rnd() * side), y = Math.floor(rnd() * (n & 1 ? side : side / 16));
      const want = at([x + 0.5, y + 0.5, z + 0.5]), got = k.store.query(k.root, desc.D, x, y, z);
      assert.equal(got, want.solid, `${JSON.stringify(over)}: voxel ${[x, y, z]}`);
      if (want.solid){ solid++; assert.equal(f(x + 0.5, y + 0.5, z + 0.5), want.colour, `${JSON.stringify(over)}: colour at ${[x, y, z]}`); }
    }
    assert.ok(solid > 2000, `${JSON.stringify(over)}: only ${solid} solid samples`);
  }
});

test('the plan: floors, upright top levels, turns everywhere else', () => {
  for (const D of [6, 8, 10, 12, 14, 16]){
    const on = kitPlan(kitDesc({ D })), off = kitPlan(kitDesc({ D, ground: false })), L = on.L;
    assert.ok(FAMILIES.groundedTop.includes(on.levels[L].mask[0]), `D ${D}: top mask ${on.levels[L].mask[0]}`);
    assert.ok(on.levels[L].grounded[0]);
    for (let l = 1; l <= L; l++){
      const lv = on.levels[l];
      for (let j = 0; j < lv.n; j++){
        if (lv.grounded[j]) assert.ok(GROUNDED.includes(lv.mask[j]), `D ${D} level ${l} entry ${j}: ${lv.mask[j]}`);
        for (let s = 0; s < 64; s++){
          const c = lv.child[64 * j + s], e = lv.turn[64 * j + s], floor = lv.grounded[j] && (s >> 2 & 3) === 0;
          if (floor){
            assert.ok(c >= 0, `D ${D} level ${l} entry ${j}: floor slot ${s} empty`);
            assert.ok(on.floors[l - 1].includes(c), `D ${D} level ${l} entry ${j}: floor slot ${s} holds ${c}, not a floor`);
          }
          if (c >= 0 && (floor || l >= L - 1)) assert.ok(Y_TURNS.includes(e), `D ${D} level ${l} entry ${j} slot ${s}: turn ${e} isn't about y`);
          if (c < 0) assert.equal(e, 0);
        }
      }
    }
    // Without the ground nothing is grounded, and below the top the turns are any of the 24.
    const turns = new Set();
    for (let l = 1; l <= off.L; l++){
      assert.ok(off.levels[l].grounded.every(g => !g));
      for (let i = 0; i < off.levels[l].child.length; i++) if (off.levels[l].child[i] >= 0) turns.add(off.levels[l].turn[i]);
    }
    assert.ok(turns.size > 16, `D ${D}: only ${turns.size} turns without the ground`);
  }
  assert.deepEqual(GROUND_PARTS.map(i => PART_NAMES[i]), ['block', 'slab', 'step']);
  // Every grounded mask has its bottom layer full (the skyline is drawn per entry, so sample its plans).
  const p = kitPlan(kitDesc({ D: 16, libs: [64, 64, 64, 64, 64] }));
  for (let l = 1; l <= p.L; l++) for (let j = 0; j < p.levels[l].n; j++) if (p.levels[l].grounded[j])
    for (let s = 0; s < 16; s++){
      const at = s % 4 + 16 * Math.floor(s / 4);
      assert.ok(p.levels[l].child[64 * j + at] >= 0, `level ${l} entry ${j} (${p.levels[l].mask[j]}): bottom slot ${at} empty`);
    }
  assert.ok(p.levels.slice(1).some(lv => lv.mask.includes('skyline')), 'no skyline drawn');
});

test('a grounded world is solid for y < 4, edge to edge', { timeout: 60000 }, () => {
  for (const over of [{ D: 6 }, { D: 8 }, { D: 12, seed: 9 }, { D: 16 }]){
    const desc = kitDesc(over), k = buildKit(desc), side = 2 ** desc.D, step = Math.max(1, side / 256);
    for (let x = 0; x < side; x += step) for (let z = 0; z < side; z += step) for (let y = 0; y < 4; y++){
      const xx = x + (z * 7 % step), zz = z + (x * 3 % step);
      assert.equal(k.store.query(k.root, desc.D, xx, y, zz), 1, `${JSON.stringify(over)}: hole in the ground at ${[xx, y, zz]}`);
    }
  }
  // Without it, the bottom is mostly air.
  const k = buildKit(kitDesc({ D: 12, ground: false })), side = 4096;
  let solid = 0;
  for (let x = 0; x < side; x += 16) for (let z = 0; z < side; z += 16) solid += k.store.query(k.root, 12, x, 0, z);
  assert.ok(solid < 0.5 * (side / 16) ** 2, `ungrounded bottom ${solid} of ${(side / 16) ** 2} solid`);
});

test('ids are children-first, and the prune keeps exactly what the root reaches', () => {
  for (const over of [{ D: 10, ground: false }, { D: 14 }, { D: 12, libs: [40, 30, 20], ornaments: 16 }]){
    const k = buildKit(kitDesc(over));
    assert.equal(childrenFirst(k.store), null, JSON.stringify(over));
    const seen = new Set(), walk = id => {
      if (id < FIRST_NODE || seen.has(id)) return;
      seen.add(id);
      for (let o = 0; o < 8; o++) walk(k.store.child(id, o));
    };
    walk(k.root);
    assert.equal(seen.size, k.store.size, `${JSON.stringify(over)}: ${k.store.size} nodes kept, ${seen.size} reachable`);
    assert.equal(k.nodes + k.dropped, k.raw);
    assert.ok(k.root !== EMPTY);
  }
  // With large libraries some entries go unpicked: the prune has work.
  assert.ok(buildKit(kitDesc({ D: 10, libs: [64, 64] })).dropped > 0);
});

test('the plan is its descriptor: the same twice, another seed another world', () => {
  const a = buildKit(kitDesc({ D: 12 })), b = buildKit(kitDesc({ D: 12 })), c = buildKit(kitDesc({ D: 12, seed: 2 }));
  assert.deepEqual(a.store.snapshot().keys, b.store.snapshot().keys);
  assert.equal(a.root, b.root);
  assert.notDeepEqual(kitPlan(kitDesc({ D: 12 })).levels[1].child, kitPlan(kitDesc({ D: 12, seed: 2 })).levels[1].child);
  assert.ok(c.nodes !== a.nodes || c.root !== a.root);
});

test('kitDesc: checks, libraries fitted to D, and the permalink round trip', () => {
  const d = kitDesc();
  assert.equal(d.D, 14); assert.equal(d.L, 5); assert.deepEqual(d.libs, [8, 6, 4, 3]);
  assert.equal(d.ground, true); assert.equal(d.colourLevel, KIT_DEFAULTS.colourLevel);
  assert.deepEqual(kitDesc({ D: 16, libs: [9, 7] }).libs, [9, 7, 4, 3, 2]);
  assert.deepEqual(kitDesc({ D: 10, libs: [9, 7, 5, 3] }).libs, [9, 7]);
  // The colour level not given is the default's or the world's, whichever is lower.
  assert.equal(kitDesc({ D: 6 }).colourLevel, 1); assert.equal(kitDesc({ D: 8 }).colourLevel, 2);
  assert.deepEqual(kitDesc({ D: 6, libs: [8, 6] }).libs, []);
  for (const bad of [{ D: 13 }, { D: 4 }, { D: 5 }, { D: 18 }, { D: 6, colourLevel: 2 }, { libs: [0] }, { libs: [8, 1025] }, { ornaments: 257 }, { share: 101 }, { share: -1 }, { share: 2.5 }, { colourLevel: 6 }, { D: 8, colourLevel: 3 }, { seed: 0 }])
    assert.throws(() => kitDesc(bad), /kit:/, JSON.stringify(bad));
  for (const over of [{}, { D: 6 }, { D: 6, ornaments: 9, colourLevel: 0 }, { D: 12, ground: false, ornaments: 0, colourLevel: 0 }, { D: 16, libs: [20, 10, 5, 2, 1], seed: 4, colourLevel: 6 },
                      { ornaments: 200, share: 25 }, { ornaments: 256, share: 0 }]){
    const a = kitDesc(over), b = kitFromParam(kitParam(a), a.seed);
    assert.deepEqual(b, a, kitParam(a));
  }
  assert.equal(kitParam(kitDesc()), '14,8.6.4.3,4,1,2');
  // No share, no sixth field: older links (and the pinned kits) read as they did.
  assert.equal(kitParam(kitDesc({ share: 25 })), '14,8.6.4.3,4,1,2,25');
  assert.equal(kitFromParam('14,8.6.4.3,4,1,2').share, null);
  // A link with no colour level takes the default's, capped at the world's.
  assert.equal(kitFromParam('6,,4,1').colourLevel, 1); assert.equal(kitFromParam('14,8.6.4.3,4,1').colourLevel, 2);
});

/* ---- the ornament share and the library (kit-findings §5) ------------------- */
test('the default kits are unchanged by the share and the library', () => {
  // The share's null path is pick itself, and the library is seed 1's
  // ornaments: seed 1's kits are the ones stream.test.js has always pinned.
  const k = buildKit(kitDesc({ D: 10 }));
  assert.equal(k.nodes, 3092);
  assert.equal(createCounts(k.store).of(k.root), 76250785);
});

test('the ornament share: one draw, so only level 1\'s children move, and its promise', () => {
  const P = PART_NAMES.length, base = { D: 12, libs: [256, 6, 4], ornaments: 64, seed: 3 };
  const plain = kitPlan(kitDesc(base));
  for (const share of [0, 25, 100]){
    const desc = kitDesc({ ...base, share }), plan = kitPlan(desc);
    for (let l = 1; l <= desc.L; l++){
      const a = plain.levels[l], b = plan.levels[l];
      assert.deepEqual(b.mask, a.mask, `share ${share}, level ${l}: masks`);
      assert.deepEqual(b.turn, a.turn, `share ${share}, level ${l}: turns (a draw was added or lost)`);
      if (l > 1) assert.deepEqual(b.child, a.child, `share ${share}, level ${l}: children`);
    }
    const l1 = plan.levels[1];
    let slots = 0, orn = 0;
    for (let j = 0; j < l1.n; j++) for (let s = 0; s < 64; s++){
      const c = l1.child[64 * j + s];
      if (c < 0) continue;
      const floor = l1.grounded[j] && (s >> 2 & 3) === 0;
      if (floor){ assert.ok(GROUND_PARTS.includes(c), `share ${share}: floor slot holds ${c}`); continue; }
      assert.ok(c >= 0 && c < P + desc.ornaments, `share ${share}: child ${c} out of range`);
      slots++; if (c >= P) orn++;
    }
    const f = orn / slots;
    if (share === 0) assert.equal(orn, 0, 'share 0 placed ornaments');
    else if (share === 100) assert.equal(orn, slots, 'share 100 placed structure');
    else assert.ok(Math.abs(f - share / 100) < 0.03, `share ${share}: ${(100 * f).toFixed(1)}% of ${slots} slots`);
  }
  // Every structural part and every ornament is reachable at 50%.
  const l1 = kitPlan(kitDesc({ ...base, ornaments: 16, share: 50 })).levels[1], seen = new Set(l1.child);
  for (let c = 0; c < P + 16; c++) assert.ok(seen.has(c), `part ${c} never drawn at 50%`);
});

test('the ornament library: one for every seed, and ranges assemble to the plain build', () => {
  const a = ornamentOcc(5), b = ornamentOcc(5);
  assert.deepEqual(a, b);
  // A seed-9 kit and a seed-1 kit draw on the same ornaments: the ranges
  // (built with no descriptor at all) assemble to buildKit's world for both.
  assert.deepEqual(ornamentRanges(70), [[0, 32], [32, 64], [64, 70]]);
  const ranges = ornamentRanges(70).map(([n0, n1]) => buildOrnamentRange(n0, n1));
  for (const over of [{ D: 12, ornaments: 70, share: 40, seed: 9 }, { D: 10, ornaments: 70 }]){
    const desc = kitDesc(over), plain = buildKit(desc), built = assembleKit(desc, ranges);
    assert.equal(built.nodes, plain.nodes, `${JSON.stringify(over)}: nodes`);
    assert.equal(createCounts(built.store).of(built.root), createCounts(plain.store).of(plain.root), `${JSON.stringify(over)}: voxels`);
    assert.equal(childrenFirst(built.store), null);
    // Same voxels, both canonical: interned into one store they are one id.
    const R = 2 ** desc.D;
    if (desc.D <= 10) assert.equal(built.store.fromDense(plain.store.expand(plain.root, desc.D), R).root, built.root);
  }
  assert.throws(() => assembleKit(kitDesc({ D: 10, ornaments: 70 }), [ranges[1], ranges[0], ranges[2]]), /out of order/);
  assert.throws(() => assembleKit(kitDesc({ D: 10, ornaments: 70 }), ranges.slice(0, 2)), /ornaments for/);
});
