/* Worlds placed in a world (scene-core.js) against plain answers. The oracle
   of experiments/scene-sketch.mjs §a, promoted with the core
   (docs/scene-plan.md step 1).

   - **Every bake is a dense stamp, by root id.** The stamp is this file's own
     arithmetic and shares nothing with the bake but scatter-core's rotateOcc:
     expand the child with a solid test of its own, turn it, scale it (repeat
     each voxel, or OR blocks for the *any* rule), OR it in at `at`, clipped.
     fromDense in the bake's store must give the bake's root id. 27 scenes at
     D = 8 in the kit: a specimen standing in for the knight at scales ¼, ½
     and 1 off the grid; ornaments and two specimens (one nearly centred in
     its cube, one well off centre) in all 24 turns at scales −2 to +2, some
     hanging off the world's edges, each with one aligned copy; and one
     scene of 40 overlapping children.
   - **The composite answers as the bake does**: solid on random boxes round
     each child's bounds (some off the world), fill, and rooms (each must be
     empty in the bake and hold its box).
   - **Fliers on the composite move byte for byte as on the bake**, shuffled
     and with rooms off.
   - A storeView child (as a shelf world is) bakes to the same id as the same
     child in a real store; two children in one store import separately.
   - The kit's pruned keys import into a fresh store as the identity
     (scene-plan §1.1: the viewer swaps the kit's view for a real store and
     keeps the workers' snapshot).
   - Repeats: a second import and a second preparation intern nothing, and an
     aligned copy costs only the levels above its alignment.
   - What can't be baked is refused.
   - **Mirrors** (docs/gizmo-plan.md §6): the 24 turns above are the proper
     ones, and the viewer is about to offer the other 24. Six scenes hold
     them, four mirrored children each, by the same suite. No line of the
     core is special to a mirror, so there's no new mutant: the dense stamp
     is the check.
   - **The scatter world is a scene** (docs/vdagplacement.md §3, where it was
     a hand check in experiments/placement-sketch.mjs): hills from fromField
     plus one bakeScene placement a specimen, read from the scatter's own
     table, is the scatter's root id. D = 9, 16 specimens, ~1 s. It's a
     second oracle for the bake, with nothing of the dense stamp's in it
     (rotateOcc, splitBlocks and graft on one side; transform, the window
     walk and union on the other), and the first check of the scatter's graft that
     isn't its own stamp.
   - **The mutants.** The sketch broke itself through a global switch; the
     core has none, so this file breaks the core's text, as
     actor-core.test.js does: each mutant is one replaced string, written to a
     numbered temp file, imported, and run through the suite, which must
     throw. A mutant whose text no longer occurs exactly once fails here, so
     a refactor can't quietly retire one; change it along with the code.
     27 of them: the sketch's, those new with the core, the place memo's
     limits (step 5), and since 2026-11-24 the window walk's and the steps'.
     One of the core's (a turn's flipped bounds keeping their low corner)
     lived until the off-centre specimen came in: bounds that are too wide
     are only a looser filter, so a nearly centred child can't tell.
   - **A bake in steps is the bake** (2026-11-24): every stage yields between
     subtrees of level STEPS.level, and runSteps is bakeScene. The children
     here are D ≤ 6, at or under the shipped level, so the suite bakes each
     scene again with the level at 1 and an import slice of 5 nodes, every
     level above 1 walked in steps (the steps' mutants need it). Progress
     never runs back and ends at its total, and two bakes taking turns on one
     store, with a third run straight through between their steps, are each
     the dense stamp.

   Without ../block-showroom: nothing here needs it. buildRecipe is
   specimen-core's port, and the knight's file (gitignored) isn't read. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as core from '../scene-core.js';
import { createStore, prune, storeView, EMPTY, FULL, FIRST_NODE } from '../dag-core.js';
import { kitDesc, buildKit, ornamentOcc, PART } from '../kit-core.js';
import { buildRecipe } from '../lattice-core.js';
import { rotateOcc, PROPER, scatterDesc, buildScatter, groundOf, TABLE_WORDS } from '../scatter-core.js';
import { createSpecimenCore, sampleRecipe, binaryLevels } from '../specimen-core.js';
import { dagWorld, createActors, spawnNear, tickFliers, FLIER, mix } from '../actor-core.js';

const D = 8, N = 256;
const rng = seed => () => (seed = mix(seed, 0x51ce)) / 2 ** 32;

/* ---- the oracle's own arithmetic ------------------------------------------------ */
// Solid, by eight equal children down to FULL: no store.solid, no core.
function solidTest(store){
  const m = new Map();
  const of = id => {
    if (id === FULL) return true;
    if (id === EMPTY) return false;
    let r = m.get(id);
    if (r !== undefined) return r;
    const c = store.child(id, 0);
    r = true;
    for (let o = 1; o < 8 && r; o++) if (store.child(id, o) !== c) r = false;
    r = r && of(c);
    m.set(id, r);
    return r;
  };
  return of;
}
function expandOf(store, root, Dw){
  const R = 2 ** Dw, occ = new Uint8Array(R * R * R), solid = solidTest(store);
  const walk = (id, k, x, y, z) => {
    if (id === EMPTY) return;
    const s = 2 ** k;
    if (solid(id)){
      for (let c = z; c < z + s; c++) for (let b = y; b < y + s; b++) occ.fill(1, x + R * (b + R * c), x + s + R * (b + R * c));
      return;
    }
    const h = s / 2;
    for (let o = 0; o < 8; o++) walk(store.child(id, o), k - 1, x + (o & 1) * h, y + (o >> 1 & 1) * h, z + (o >> 2) * h);
  };
  walk(root, Dw, 0, 0, 0);
  return occ;
}
function stampDense(occ, p){
  const { store, root, D: Dc } = p.world, s = p.scale ?? 0;
  let R = 2 ** Dc, c = rotateOcc(expandOf(store, root, Dc), R, p.turn ?? 0);
  if (s !== 0){
    const R2 = s > 0 ? R << s : R >> -s, c2 = new Uint8Array(R2 * R2 * R2);
    if (s > 0){ for (let z = 0; z < R2; z++) for (let y = 0; y < R2; y++) for (let x = 0; x < R2; x++) c2[x + R2 * (y + R2 * z)] = c[(x >> s) + R * ((y >> s) + R * (z >> s))]; }
    else { const t = -s; for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) if (c[x + R * (y + R * z)]) c2[(x >> t) + R2 * ((y >> t) + R2 * (z >> t))] = 1; }
    c = c2; R = R2;
  }
  for (let z = 0; z < R; z++){
    const Z = z + p.at[2]; if (Z < 0 || Z >= N) continue;
    for (let y = 0; y < R; y++){
      const Y = y + p.at[1]; if (Y < 0 || Y >= N) continue;
      for (let x = 0; x < R; x++){
        const X = x + p.at[0];
        if (X >= 0 && X < N && c[x + R * (y + R * z)]) occ[X + N * (Y + N * Z)] = 1;
      }
    }
  }
}
const nodesOf = (store, root) => prune(store.snapshot().keys, [root]).keys.length / 9;

/* ---- fliers --------------------------------------------------------------------- */
const sizeOf = i => [2 + i % 5, 2 + (i >> 2) % 5, 2 + (i >> 4) % 5];
function flight(world, centres, { N: n = 60, T = 120, shuffle = 0, rooms = true } = {}){
  const A = createActors(n), params = { ...FLIER, seed: 7 };
  for (let i = 0; i < n; i++) spawnNear(world, A, i, sizeOf(i), mix(3, i), centres[i % centres.length], 48, 64, 0);
  let h = 0;
  const order = Int32Array.from({ length: n }, (_, i) => i);
  for (let t = 0; t < T; t++){
    if (shuffle) for (let i = n - 1; i > 0; i--){ const j = mix(shuffle, t, i) % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    tickFliers(world, A, params, { order: shuffle ? order : null, rooms });
    for (const arr of [A.pos, A.vel, A.epoch, A.until, A.alive]) for (let i = 0; i < arr.length; i++) h = mix(h, arr[i]);
  }
  return h;
}

/* ---- the worlds ----------------------------------------------------------------- */
/* R padded into n at an offset, so the cube has a margin: the clip and the
   bounds differ. The R = 24 one sits off the cube's centre on every axis, so
   a turn's flipped bounds that kept their low corner would miss it (the
   R = 48 one, nearly centred, let that mutant live). */
function padded(occ, R, n, [ox, oy, oz] = [5, 3, 7]){
  const out = new Uint8Array(n * n * n);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) out[(x + ox) + n * ((y + oy) + n * (z + oz))] = occ[x + R * (y + R * z)];
  return out;
}
let WORLDS = null;
function worlds(){
  if (WORLDS) return WORLDS;
  const kit = buildKit(kitDesc({ D }));
  // Two children in one store, so the import memo has to tell roots apart.
  const shared = createStore();
  const spec = { name: 'specimen R = 48', store: shared, root: shared.fromDense(padded(buildRecipe({ R: 48, seed: 1, axes: 'random' }, 2), 48, 64), 64).root, D: 6 };
  const orn = { name: 'ornament 16³', store: shared, root: shared.fromDense(ornamentOcc(3), PART).root, D: 4 };
  const off = { name: 'specimen R = 24 off centre', store: shared, root: shared.fromDense(padded(buildRecipe({ R: 24, seed: 3, axes: 'random' }, 1), 24, 64, [36, 2, 31]), 64).root, D: 6 };
  // The knight's stand-in, as a shelf world is held: a storeView of pruned keys.
  const own = createStore(), r0 = own.fromDense(buildRecipe({ R: 64, seed: 1, axes: 'random' }, 0), 64).root;
  const { keys, map } = prune(own.snapshot().keys, [r0]);
  const knight = { name: 'specimen R = 64 (a storeView)', store: storeView({ keys }), root: map[r0], D: 6, real: { store: own, root: r0, D: 6 } };
  const r = rng(11);
  const randAt = (side, margin) => [0, 1, 2].map(() => Math.floor(r() * (N + 2 * margin - side)) - margin);
  const scenes = [];
  // The stand-in at every scale that fits, turned and off the grid.
  for (const scale of [-2, -1, 0]) scenes.push([{ world: knight, at: scale === 0 ? [0, -6, 0] : randAt(2 ** (knight.D + scale), 8), turn: PROPER[(scale + 7) * 3 % 24], scale }]);
  // Every turn, specimens and ornaments at random scales and offsets, some off the world's edges.
  for (let k = 0; k < 24; k++){
    const list = [];
    for (let j = 0; j < 3; j++){
      const w = [orn, spec, off][(k + j) % 3], scale = Math.floor(r() * 5) - 2, scaled = 2 ** (w.D + scale);
      if (scaled > N) continue;
      list.push({ world: w, at: randAt(scaled, scaled / 2), turn: PROPER[(k + 7 * j) % 24], scale });
    }
    // One aligned copy each time: the shared case.
    list.push({ world: orn, at: [64 * (k % 4), 128, 16 * (k % 16)], turn: PROPER[k], scale: 0 });
    scenes.push(list);
  }
  return WORLDS = { kit, spec, orn, off, knight, scenes, all: scenes.flat().slice(0, 40) };
}
// A fresh copy of the kit, in a store of its own: every scene starts from it.
function freshKit(kit){
  const store = createStore();
  return { store, root: store.importKeys(prune(kit.store.snapshot().keys, [kit.root]).keys)[kit.root] };
}

/* ---- the suite, run on the core and on every mutant ------------------------------ */
function checkScene(M, placements, label, { deep = false, boxes = 1500 } = {}){
  const { kit } = worlds(), { store, root: base } = freshKit(kit);
  const baked = M.bakeScene(store, base, D, placements);
  const occ = expandOf(store, base, D);
  for (const p of placements) stampDense(occ, p);
  if (store.fromDense(occ, N).root !== baked) throw new Error(`${label}: the bake isn't the dense stamp`);
  const B = dagWorld(store, baked, D), C = M.compositeWorld({ store, root: base, D }, placements);
  const q = rng(mix(5, placements.length, placements[0].at[0] & 0xffff)), lo = [0, 0, 0], hi = [0, 0, 0], out = new Int32Array(6);
  for (let n = 0; n < boxes; n++){
    const c = C.kids[n % C.kids.length], big = q() < 0.5 ? 2 : 24;
    for (let a = 0; a < 3; a++){
      lo[a] = Math.floor(c.lo[a] - 8 + q() * (c.hi[a] - c.lo[a] + 16)) - (q() < 0.02 ? 300 : 0);
      hi[a] = lo[a] + 1 + Math.floor(q() * big);
    }
    if (C.solid(lo, hi) !== B.solid(lo, hi)) throw new Error(`${label}: solid(${lo}, ${hi}) differs from the bake`);
    // Fills before the rooms' `continue`: the sketch had them after it, so
    // only clear boxes were filled, and the fill-unturned mutant lived.
    if (n % 10 === 0 && lo.every(v => v >= -4) && hi.every(v => v <= N + 4)){
      const f1 = C.fill(lo, hi), f2 = B.fill(lo, hi);
      for (let i = 0; i < f1.length; i++) if (f1[i] !== f2[i]) throw new Error(`${label}: fill(${lo}, ${hi}) differs from the bake`);
    }
    // Rooms are asked for clear boxes inside the world, as a tick asks them.
    if (lo.some(v => v < 0) || hi.some(v => v > N) || B.solid(lo, hi)) continue;
    C.room(lo, hi, out, 0);
    if (out[0] <= out[3]){
      const rl = [out[0], out[1], out[2]], rh = [out[3], out[4], out[5]];
      if (B.solid(rl, rh) || lo.some((v, a) => v < rl[a] || hi[a] > rh[a])) throw new Error(`${label}: a room isn't empty in the bake, or doesn't hold its box (${lo}, ${hi} in ${rl}, ${rh})`);
    }
  }
  if (!deep) return;
  const centres = C.kids.map(c => c.lo.map((v, a) => (v + c.hi[a]) >> 1));
  const ref = flight(B, centres);
  for (const [name, o] of [['shuffled', { shuffle: 9 }], ['no rooms', { rooms: false }], ['shuffled, no rooms', { shuffle: 4, rooms: false }]])
    if (flight(C, centres, o) !== ref) throw new Error(`${label}: fliers on the composite (${name}) differ from the bake`);
}
/* The place memo's limits change nothing but its size (scene-log §5.3). One
   store: equal voxels are equal ids, so every setting must give the first
   bake's root. No memo at all (a floor above every level), a memo of 8
   entries that empties over and over, mid-bake, and the limits as they
   ship. Then the sizes: never over max, nothing below the floor (an
   unaligned child with the floor at 0 holds over four times what it holds
   at 2: its level-1 windows), and a floor above the world holds nothing. */
function memoSuite(M){
  const { kit, spec, off } = worlds(), saved = { ...M.PLACE_MEMO };
  const ps = [{ world: spec, at: [37, 3, 101], turn: PROPER[0], scale: 0 }, { world: spec, at: [39, 3, 133], turn: PROPER[0], scale: 0 },
              { world: off, at: [100, 41, 7], turn: PROPER[9], scale: 1 }, { world: spec, at: [150, 9, 60], turn: PROPER[4], scale: -1 }];
  try {
    const sizes = {};
    let want = null;
    for (const [name, floor, max] of [['shipped', saved.floor, saved.max], ['floor 0', 0, 2 ** 22], ['no memo', D + 1, 2 ** 22], ['max 8', 0, 8], ['floor 2, max 8', 2, 8]]){
      M.PLACE_MEMO.floor = floor; M.PLACE_MEMO.max = max;
      const { store, root } = freshKit(kit), r = M.bakeScene(store, root, D, ps);
      // Stores built the same way in the same order: equal ids for equal voxels.
      want ??= r;
      if (r !== want) throw new Error(`place memo (${name}): root ${r}, and ${want} as shipped`);
      // And again in the same store, over whatever memo the first bake left.
      if (M.bakeScene(store, root, D, ps) !== r) throw new Error(`place memo (${name}): a second bake differs`);
      sizes[name] = M.placeMemoSize(store);
      if (sizes[name] > max) throw new Error(`place memo (${name}): ${sizes[name]} entries, over max ${max}`);
    }
    if (sizes['no memo'] !== 0) throw new Error(`place memo: ${sizes['no memo']} entries with the floor above every level`);
    // A level-1 window is most of what the floor keeps out (level 0 is never
    // split, so never asked): 1.9× here, 2.2× for the D = 12 scatter.
    if (!(sizes['floor 0'] > 1.5 * sizes.shipped && sizes.shipped > 0)) throw new Error(`place memo: ${sizes['floor 0']} entries with no floor, ${sizes.shipped} as shipped`);
  } finally { Object.assign(M.PLACE_MEMO, saved); }
}
/* The bake in small steps: every level above 1 walked by the steps, imports
   five nodes a slice. Only the bake against the stamp: the composite doesn't
   take steps. */
function stepSuite(M, scenes){
  const { kit } = worlds(), saved = { ...M.STEPS };
  try {
    M.STEPS.level = 1; M.STEPS.slice = 5;
    scenes.forEach((placements, i) => {
      const { store, root: base } = freshKit(kit), baked = M.bakeScene(store, base, D, placements);
      const occ = expandOf(store, base, D);
      for (const p of placements) stampDense(occ, p);
      if (store.fromDense(occ, N).root !== baked) throw new Error(`scene ${i} in steps of level 1: the bake isn't the dense stamp`);
    });
  } finally { Object.assign(M.STEPS, saved); }
}
// The first scenes, deep on two of them: what each mutant must fail.
function quickSuite(M){
  memoSuite(M);
  const { scenes } = worlds();
  scenes.slice(0, 8).forEach((s, i) => checkScene(M, s, `scene ${i}`, { deep: i === 0 || i === 4 }));
  checkScene(M, worlds().all, 'all at once');
  stepSuite(M, scenes.slice(0, 8));
}

test('every bake is the dense stamp, and the composite answers as the bake does', () => {
  const { scenes, all } = worlds();
  scenes.forEach((s, i) => checkScene(core, s, `scene ${i}`, { deep: i < 7, boxes: i < 7 ? 4000 : 1500 }));
  checkScene(core, all, 'all at once', { deep: true, boxes: 4000 });
});

test('the place memo\'s floor and cap change its size and nothing else', () => memoSuite(core));

test('a bake in steps is the bake: progress, and two bakes taking turns on one store', () => {
  const { scenes, kit, knight, spec, off } = worlds();
  stepSuite(core, scenes);
  const saved = { ...core.STEPS };
  try {
    core.STEPS.level = 2; core.STEPS.slice = 64;
    // Progress: every phase's `done` only grows, never past its total, and the place reaches it.
    const { store, root: base } = freshKit(kit), p = { world: knight, at: [41, -3, 77], turn: PROPER[5], scale: 1 };
    const seen = new Map();
    let steps = 0, r;
    for (const g = core.bakeSteps(store, base, D, [p]); !(r = g.next()).done; steps++){
      const { phase, done, total } = r.value, last = seen.get(phase) ?? { done: -1, total };
      assert.ok(done >= last.done && done <= total && total === last.total, `${phase}: ${done} of ${total} after ${last.done} of ${last.total}`);
      seen.set(phase, { done, total });
    }
    assert.deepEqual([...seen.keys()], ['import', 'scale', 'turn', 'place', 'join']);
    assert.equal(seen.get('place').done, seen.get('place').total, 'the place ends at its total');
    assert.ok(steps > 100, `${steps} steps`);
    const occ = expandOf(store, base, D);
    stampDense(occ, p);
    assert.equal(r.value, store.fromDense(occ, N).root, 'the stepped bake is the dense stamp');
    // Two bakes taking turns on one store (one import, one place memo), and
    // a third run straight through between two of their steps.
    const k2 = freshKit(kit), a = [{ world: spec, at: [13, 2, 99], turn: PROPER[3], scale: 0 }, { world: off, at: [140, 7, 21], turn: PROPER[17], scale: -1 }];
    const b = [{ world: spec, at: [77, 30, 5], turn: PROPER[3], scale: 0 }, { world: knight, at: [-9, 100, 150], turn: PROPER[11], scale: 0 }];
    const c = [{ world: off, at: [200, 1, 180], turn: PROPER[17], scale: -1 }];
    const ga = core.bakeSteps(k2.store, k2.root, D, a), gb = core.bakeSteps(k2.store, k2.root, D, b);
    let ra, rb, rc = null, n = 0;
    for (;;){
      const x = ra ? null : ga.next(), y = rb ? null : gb.next();
      if (x?.done) ra = x.value;
      if (y?.done) rb = y.value;
      if (++n === 40) rc = core.bakeScene(k2.store, k2.root, D, c);
      if (ra !== undefined && rb !== undefined) break;
    }
    assert.ok(rc !== null, 'the third bake ran between their steps');
    for (const [name, list, got] of [['a', a, ra], ['b', b, rb], ['c', c, rc]]){
      const o = expandOf(k2.store, k2.root, D);
      for (const q of list) stampDense(o, q);
      assert.equal(got, k2.store.fromDense(o, N).root, `bake ${name}, taking turns, is the dense stamp`);
    }
  } finally { Object.assign(core.STEPS, saved); }
});

/* The other 24 elements: a knight with his sword in the other hand. Every one
   of them once, on the three children, at scales -2 to 1 and offsets off the
   grid, some over the world's edge. rotateOcc takes any of the 48, so the
   stamp needs nothing new. */
test('mirrored children bake as the dense stamp, and the composite answers as the bake does', () => {
  const { orn, spec, off } = worlds(), proper = new Set(PROPER);
  const mirrors = Array.from({ length: 48 }, (_, e) => e).filter(e => !proper.has(e));
  assert.equal(mirrors.length, 24);
  const r = rng(29);
  for (let i = 0; i < 6; i++){
    const list = [];
    for (let j = 0; j < 4; j++){
      const k = 4 * i + j, w = [orn, spec, off][k % 3], scale = Math.floor(r() * 4) - 2, side = 2 ** (w.D + scale), margin = side / 2;
      list.push({ world: w, at: [0, 1, 2].map(() => Math.floor(r() * (N + 2 * margin - side)) - margin), turn: mirrors[k], scale });
    }
    checkScene(core, list, `mirrors ${i}`, { deep: i === 0, boxes: 3000 });
  }
});

test('the scatter world is hills plus one placement a specimen, by root id', () => {
  const Ds = 9, desc = scatterDesc({ D: Ds }), w = buildScatter(desc), cells = w.layout.cells.length;
  assert.equal(cells, 16);
  // The children as a shelf holds them: a store each, the specimen unturned in its 64 cube.
  const sc = createSpecimenCore(), levels = binaryLevels(6), placements = [], turns = new Set();
  for (let c = 0; c < cells; c++){
    const o = TABLE_WORDS * c, rec = sampleRecipe(sc, w.table[o], levels), child = createStore();
    placements.push({ world: { store: child, root: child.fromDense(sc.buildBlock(rec.P, rec.levels).occ, 64).root, D: 6 },
                      at: [w.table[o + 2], w.table[o + 3], w.table[o + 4]], turn: w.table[o + 1], scale: 0 });
    turns.add(w.table[o + 1]);
  }
  // Or it would hold only the identity, and say nothing of the turn.
  assert.ok(turns.size >= 8, `the table has ${turns.size} different turns`);
  const S = createStore(), ground = S.fromField(Ds, groundOf(desc).field).root;
  const baked = core.bakeScene(S, ground, Ds, placements);
  assert.notEqual(baked, ground);
  // The scatter's own root in this store: equal voxels are the equal id.
  assert.equal(S.importKeys(w.store.snapshot().keys)[w.root], baked, 'the baked scene isn\'t the scatter world');
});

test('a storeView child bakes as the same child in a real store, and two roots of one store stay apart', () => {
  const { kit, knight, spec, orn } = worlds();
  const p = { at: [37, -6, 101], turn: PROPER[5], scale: 0 };
  const a = freshKit(kit), b = freshKit(kit);
  const viaView = core.bakeScene(a.store, a.root, D, [{ ...p, world: knight }]);
  const viaReal = core.bakeScene(b.store, b.root, D, [{ ...p, world: knight.real }]);
  // Two stores built the same way in the same order: equal ids for equal voxels.
  assert.equal(viaView, viaReal);
  assert.ok(viaView !== a.root, 'the knight added nothing');
  const s = freshKit(kit), is = core.importWorld(s.store, spec), io = core.importWorld(s.store, orn), iz = core.importWorld(s.store, worlds().off);
  assert.notEqual(is.root, io.root);
  assert.notEqual(is.root, iz.root);
  assert.equal(s.store.levelOf(is.root), 6);
  assert.equal(s.store.levelOf(io.root), 4);
});

test('the kit\'s pruned keys import into a fresh store as the identity', () => {
  for (const over of [{ D: 8 }, { D: 10, ornaments: 32 }, { D: 14 }]){
    const kit = buildKit(kitDesc(over)), { keys, map } = prune(kit.store.snapshot().keys, [kit.root]);
    const store = createStore(), ids = store.importKeys(keys), n = keys.length / 9;
    for (let i = FIRST_NODE; i < n + FIRST_NODE; i++) if (ids[i] !== i) assert.fail(`D = ${over.D}: node ${i} imported as ${ids[i]}`);
    assert.equal(store.size, n);
    assert.equal(map[kit.root], n + FIRST_NODE - 1, 'the root is the last id');
  }
});

test('repeats: a second import and preparation intern nothing, an aligned copy costs only the levels above it', () => {
  const { knight } = worlds(), Dp = 10, store = createStore();
  const { root: empty } = store.fromField(Dp, () => 0);
  const first = core.importWorld(store, knight), size = store.size;
  assert.equal(core.importWorld(store, { ...knight }), first, 'a second import of the same world');
  assert.equal(store.size, size);
  const prep = core.prepared(store, { world: knight, at: [0, 0, 0], turn: PROPER[7], scale: 1 }), size2 = store.size;
  assert.equal(core.prepared(store, { world: knight, at: [5, 5, 5], turn: PROPER[7], scale: 1 }), prep);
  assert.equal(store.size, size2);
  // One knight, then a second 256 over: sharing is relative (§11.1). Both
  // land on the same level-8 node, so nothing reachable is added (the path
  // above replaces the old one) and only that path is interned. One voxel
  // over, it costs most of a copy, which is how the test can tell.
  const at = [37, 3, 211], second = d => {
    const s = createStore(), { root: e } = s.fromField(Dp, () => 0), one = core.bakeScene(s, e, Dp, [{ world: knight, at }]);
    const n1 = nodesOf(s, one), size1 = s.size;
    const two = core.bakeScene(s, one, Dp, [{ world: knight, at: [at[0] + d, at[1], at[2]] }]);
    return { n1, added: nodesOf(s, two) - n1, interned: s.size - size1 };
  };
  const far = second(256), near = second(257);
  assert.equal(far.added, 0, 'a copy 256 over adds nothing reachable');
  assert.ok(far.interned <= 2 * (Dp - 8) + 4, `a copy 256 over interned ${far.interned} nodes`);
  assert.ok(near.added > 0.5 * near.n1, `a copy 257 over added ${near.added} of ${near.n1}`);
  // Inside solid rock it adds nothing at all.
  const { root: rock } = store.fromField(Dp, () => 1);
  assert.equal(core.bakeScene(store, rock, Dp, [{ world: knight, at }]), rock);
  assert.ok(empty !== rock);
});

test('what can\'t be baked is refused', () => {
  const { kit, knight } = worlds(), k = freshKit(kit);
  const view = storeView({ keys: prune(kit.store.snapshot().keys, [kit.root]).keys });
  assert.throws(() => core.bakeScene(view, k.root, D, [{ world: knight, at: [0, 0, 0] }]), /must intern/);
  assert.throws(() => core.bakeScene(k.store, k.root, D, [{ world: knight, at: [0, 0, 0], scale: 3 }]), /larger than its parent/);
  assert.throws(() => core.bakeScene(k.store, k.root, D, [{ world: knight, at: [0, 0, 0], scale: -7 }]), /scale/);
  assert.throws(() => core.bakeScene(k.store, k.root, D, [{ world: knight, at: [0, 0, 0], turn: 48 }]), /turn/);
  assert.throws(() => core.bakeScene(k.store, k.root, D, [{ world: knight, at: [0, 0.5, 0] }]), /whole voxels/);
});

/* Each mutant: [name, the text, what replaces it]. The first seven are the
   sketch's switches, as text; the rest are new with the core. */
const MUTANTS = [
  ['lift: a voxel a level too small', 'if (id === FULL) return store.solid(s);', 'if (id === FULL) return store.solid(s - 1);'],
  ['scale-floor: floor a scaled box\'s high corner', 'Math.ceil(b / 2 ** c.s) : b * 2 ** -c.s;', 'Math.floor(b / 2 ** c.s) : b * 2 ** -c.s;'],
  ['untransposed: the box through the turn the wrong way', 'const j = c.P[i], k = i;', 'const j = i, k = c.P[i];'],
  ['outside-solid: a child\'s outside counts as solid', 'const hitsChild = (c, lo, hi) => toChild(', 'const hitsChild = (c, lo, hi) => lo.some((v, i) => v < c.cube[i][0]) || hi.some((v, i) => v > c.cube[i][1]) || toChild('],
  ['room-unclipped: the parent\'s room kept across a child', '    base.room(lo, hi, out, o);\n    if (out[o] > out[o + 3]) return;', '    base.room(lo, hi, out, o);\n    return;'],
  ['fill-unturned: a child\'s nodes filled without their turn', 'const src = v0[c.P[i]];', 'const src = v0[i];'],
  ['coarsen: the all rule, not any', 'if (l === t) return FULL;', 'if (l === t) return isSolidId(store, id) ? FULL : EMPTY;'],
  ['bounds: a flipped axis keeps its low corner', 'const a = fl[i] ? R - box.hi[P[i]] : box.lo[P[i]]', 'const a = fl[i] ? box.lo[P[i]] : box.lo[P[i]]'],
  ['import: one import a store, whatever the root', 'const hit = m.get(key);', 'const hit = m.values().next().value;'],
  ['prepared: the memo forgets the turn', 'const key = `${root}|${s}|${e}`', 'const key = `${root}|${s}`'],
  // The window walk (2026-11-24).
  ['misaligned: a window aligned on x and y taken as its first node', 'if (!((r0 & m) | (r1 & m) | (r2 & m))) return w[0];', 'if (!((r0 & m) | (r1 & m))) return w[0];'],
  ['solid: a window of nothing empty taken as solid', 'if (w[i] !== sk) full = false;', 'if (w[i] === EMPTY) full = false;'],
  ['offset: r as at mod the side, not −at', 'at.map(a => ((-a % side) + side) % side)', 'at.map(a => ((a % side) + side) % side)'],
  ['start: a sub-window\'s start without r\'s bit on z', '(o >> 2) + ((r2 & h) ? 1 : 0)', '(o >> 2)'],
  ['far half: a sub-window\'s far half on z never read', '(sy && !fy) || (sz && !fz)', '(sy && !fy) || sz'],
  ['octant: a grandchild read without its z', 'store.child(id, (jx & 1) | (jy & 1) << 1 | (jz & 1) << 2)', 'store.child(id, (jx & 1) | (jy & 1) << 1)'],
  ['corner: T in the window by x and y only', 'q1 + (i >> 1 & 1) === 0 && q2 + (i >> 2) === 0 ? T', 'q1 + (i >> 1 & 1) === 0 ? T'],
  ['memo: the key forgets z\'s offset', 'key[3] = r2 & m;', 'key[3] = 0;'],
  ['memo-floor: every level memoized', 'const remember = (k, w, m, id) => { if (k >= PLACE_MEMO.floor) memoOf', 'const remember = (k, w, m, id) => { if (true) memoOf'],
  ['memo-max: the memo never emptied', 'if (!memo || memo.size >= PLACE_MEMO.max) placeMemo.set', 'if (!memo) placeMemo.set'],
  ['memo-grow: the answers lost when the memo grows', 'k2.set(keys); v2.set(vals);', 'k2.set(keys);'],
  // The steps (2026-11-24).
  ['import: FULL read as EMPTY', 'ids[FULL] = FULL;', ''],
  ['turn-steps: an octant above the step level not turned', 'ch[OCT[e * 8 + o]] = yield* turnSteps', 'ch[o] = yield* turnSteps'],
  ['scale-steps: a node above the step level not moved a level', 'r = store.intern(l + s, ch);', 'r = store.intern(l, ch);'],
  ['coarsen-steps: past the any rule\'s level', 'l <= Math.max(STEPS.level, -s)', 'l <= STEPS.level'],
  ['union-steps: one side\'s child for both', 'yield* unionSteps(store, store.child(a, o), store.child(b, o)', 'yield* unionSteps(store, store.child(a, o), store.child(a, o)'],
  ['room: a child\'s room not scaled', 'if (c.s >= 0){ a *= 2 ** c.s; b *= 2 ** c.s; }', 'if (c.s >= 0){ }'],
];
test('every mutant of the core is caught', async t => {
  const src = readFileSync(new URL('../scene-core.js', import.meta.url), 'utf8');
  const href = f => pathToFileURL(new URL(`../${f}`, import.meta.url).pathname).href;
  const dir = mkdtempSync(join(tmpdir(), 'scene-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in scene-core.js`);
      // Numbered: two mutants named alike would share a file, and the import cache's module.
      const file = join(dir, `${k}-${name.split(':')[0]}.mjs`);
      // Every relative import made absolute (attr-core's came with the scene field).
      writeFileSync(file, src.replace(from, to).replace(/from '\.\/([a-z-]+\.js)'/g, (_, f) => `from '${href(f)}'`));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { quickSuite(M); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
