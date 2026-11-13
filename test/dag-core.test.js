/* dag-core.js against independent dense computations (docs/hashcons-plan.md,
   "Verification"). Every count the experiment reports is checked here by
   code that shares nothing with the DAG: plain loops over `occ`, Sets of
   block bit-strings, and block-showroom's own autOrder().

   The class tests use block-showroom specimens of every group on purpose.
   Random occupancy almost never contains two blocks that are rotations of
   each other, so pose bugs don't show in it: in the mutation run
   (docs/hashcons-log.md), storing g* instead of g*⁻¹ as the pose passed
   every random test and was caught only here. The specimens are skipped, with a message, if
   ../block-showroom isn't checked out; the random tests still run. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createClasses, createCounts, census, applyG, MUL, INV,
         IDENTITY, MIRROR8, OH48, EMPTY, FIRST_NODE, storeView, prune, importSame } from '../dag-core.js';
import { SHAPES, denseShape, fieldOf, crustOf } from '../experiments/shapes.mjs';
import { showroomAvailable, loadShowroom, STACKS, sampleRecipe } from '../experiments/showroom-corpus.mjs';

/* ---- independent dense helpers ---------------------------------------- */
function rng(seed){
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}
function randomOcc(R, p, seed){
  const r = rng(seed), occ = new Uint8Array(R ** 3);
  for (let i = 0; i < occ.length; i++) occ[i] = r() < p ? 1 : 0;
  return occ;
}
// Structured but asymmetric: a tilted half-space with a hole, so blocks repeat.
function slabOcc(R){
  const occ = new Uint8Array(R ** 3);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
    occ[x + R * (y + R * z)] = (x + 2 * y + 3 * z < 2.5 * R && (x - R / 2) ** 2 + (y - R / 3) ** 2 > R) ? 1 : 0;
  return occ;
}
// The block of side s at block coordinates (bx,by,bz), as a string, x fastest.
function blockString(occ, R, s, bx, by, bz){
  let out = '';
  for (let z = 0; z < s; z++) for (let y = 0; y < s; y++) for (let x = 0; x < s; x++)
    out += occ[(bx * s + x) + R * ((by * s + y) + R * (bz * s + z))];
  return out;
}
// Dense g·block about its own centre: out[g·p] = in[p].
function transformDense(occ, s, e){
  const out = new Uint8Array(s ** 3), h = s - 1;
  for (let z = 0; z < s; z++) for (let y = 0; y < s; y++) for (let x = 0; x < s; x++){
    const w = applyG([2 * x - h, 2 * y - h, 2 * z - h], e);
    out[(w[0] + h) / 2 + s * ((w[1] + h) / 2 + s * ((w[2] + h) / 2))] = occ[x + s * (y + s * z)];
  }
  return out;
}
const blockArray = (str) => Uint8Array.from(str, ch => +ch);

/* Non-empty sub-blocks of side t inside a block string of side s. */
function nonEmptySub(str, s, t){
  if (t < 1) return 0;
  const n = s / t, seen = new Set();
  for (let z = 0; z < s; z++) for (let y = 0; y < s; y++) for (let x = 0; x < s; x++)
    if (str[x + s * (y + s * z)] === '1') seen.add(((x / t) | 0) + n * (((y / t) | 0) + n * ((z / t) | 0)));
  return seen.size;
}

/* Per level k: non-empty blocks, distinct blocks, distinct H-classes, and
   the child counts the byte models use, summed over distinct blocks
   (kids, grandkids) and over distinct classes (classKids). Level-1
   grandchildren are voxels, which census() doesn't count, hence s >= 4. */
function denseCensus(occ, R, H){
  const D = Math.log2(R), out = [];
  for (let k = 1; k <= D; k++){
    const s = 1 << k, n = R / s, all = new Set(), canon = new Set();
    let nonEmpty = 0, kids = 0, grandkids = 0, classKids = 0;
    for (let bz = 0; bz < n; bz++) for (let by = 0; by < n; by++) for (let bx = 0; bx < n; bx++){
      const str = blockString(occ, R, s, bx, by, bz);
      if (!str.includes('1')) continue;
      nonEmpty++;
      if (!all.has(str)){
        all.add(str);
        kids += nonEmptySub(str, s, s / 2);
        if (s >= 4) grandkids += nonEmptySub(str, s, s / 4);
      }
      if (H){
        const a = blockArray(str);
        let best = null;
        for (const e of H){ const t = transformDense(a, s, e).join(''); if (best === null || t < best) best = t; }
        if (!canon.has(best)){ canon.add(best); classKids += nonEmptySub(best, s, s / 2); }
      }
    }
    out.push({ k, nonEmpty, unique: all.size, classes: canon.size, kids, grandkids, classKids });
  }
  return out;
}

/* ---- group tables ------------------------------------------------------ */
test('MUL and INV make Oh a group, and OCT agrees with applyG', () => {
  for (let a = 0; a < 48; a++){
    assert.equal(MUL[a * 48 + INV[a]], 0);
    assert.equal(MUL[INV[a] * 48 + a], 0);
    for (let b = 0; b < 48; b++){
      const v = [1, 2, 3], ab = applyG(applyG(v, b), a);
      assert.deepEqual(applyG(v, MUL[a * 48 + b]), ab);
    }
  }
});

/* ---- round trip, SVO and unique counts (random + structured) ----------- */
const RANDOM_CASES = [
  ['random R=8 p=0.5', () => randomOcc(8, 0.5, 1), 8],
  ['random R=16 p=0.1', () => randomOcc(16, 0.1, 2), 16],
  ['random R=16 p=0.9', () => randomOcc(16, 0.9, 3), 16],
  ['slab R=32', () => slabOcc(32), 32],
  ['empty R=8', () => new Uint8Array(512), 8],
  ['full R=8', () => new Uint8Array(512).fill(1), 8],
];

for (const [name, make, R] of RANDOM_CASES){
  test(`${name}: expand, query, SVO and DAG counts match dense scans`, () => {
    const occ = make(), s = createStore(), { root, D } = s.fromDense(occ, R);
    assert.deepEqual(s.expand(root, D), occ);
    for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
      assert.equal(s.query(root, D, x, y, z), occ[x + R * (y + R * z)]);
    const c = census(s, [root]);
    assert.equal(c.svo[0] || 0, occ.reduce((a, b) => a + b, 0));
    if (root === EMPTY) return;
    for (const { k, nonEmpty, unique, kids, grandkids } of denseCensus(occ, R, null)){
      assert.equal(c.svo[k], nonEmpty, `SVO level ${k}`);
      assert.equal(c.dag[k], unique, `DAG level ${k}`);
      assert.equal(c.kids[k], kids, `kids level ${k}`);
      assert.equal(c.grandkids[k], grandkids, `grandkids level ${k}`);
    }
  });
}

test('transform matches the dense transform for all 48 elements (random R=8, slab R=16)', () => {
  for (const [occ, R] of [[randomOcc(8, 0.4, 7), 8], [slabOcc(16), 16]]){
    const s = createStore(), { root, D } = s.fromDense(occ, R);
    for (let e = 0; e < 48; e++)
      assert.deepEqual(s.expand(s.transform(root, e), D), transformDense(occ, R, e), `e=${e}`);
  }
});

test('class counts match a dense brute force (random R=8, slab R=16)', () => {
  for (const [occ, R] of [[randomOcc(8, 0.3, 11), 8], [slabOcc(16), 16]]){
    for (const H of [IDENTITY, MIRROR8, OH48]){
      const s = createStore(), { root } = s.fromDense(occ, R), v = createClasses(s, H);
      const c = census(s, [root], [v]);
      for (const { k, classes, classKids } of denseCensus(occ, R, H)){
        assert.equal(c.classes[0][k], classes, `|H|=${H.length} level ${k}`);
        assert.equal(c.classKids[0][k], classKids, `|H|=${H.length} classKids level ${k}`);
      }
    }
  }
});

/* ---- voxel counts (docs/coverage-plan.md) -----------------------------
   Every node at every level against a popcount of its block by plain
   loops. The node is found by walking the DAG to the block's position, so
   a count stored on the wrong id fails here. */
function checkCounts(occ, R, label){
  const s = createStore(), { root, D } = s.fromDense(occ, R), counts = createCounts(s);
  for (let k = 0; k <= D; k++){
    const side = 1 << k, n = R >> k;
    for (let bz = 0; bz < n; bz++) for (let by = 0; by < n; by++) for (let bx = 0; bx < n; bx++){
      let want = 0;
      for (let z = 0; z < side; z++) for (let y = 0; y < side; y++) for (let x = 0; x < side; x++)
        want += occ[(bx * side + x) + R * ((by * side + y) + R * (bz * side + z))];
      let id = root;
      for (let j = D - 1; j >= k && id >= FIRST_NODE; j--){
        const b = j - k;
        id = s.child(id, (bx >> b & 1) | (by >> b & 1) << 1 | (bz >> b & 1) << 2);
      }
      assert.equal(counts.of(id), want, `${label}: level ${k} block (${bx},${by},${bz})`);
    }
  }
}

test('voxel counts match a dense popcount of every block (random, slab, empty, full)', () => {
  for (const [name, make, R] of RANDOM_CASES) checkCounts(make(), R, name);
});

test('voxel counts are incremental: a new root is counted only after update()', () => {
  const s = createStore();
  s.fromDense(randomOcc(8, 0.5, 21), 8);
  const counts = createCounts(s);
  const { root } = s.fromDense(new Uint8Array(512).fill(1), 8);
  assert.throws(() => counts.of(root), /not counted/);
  counts.update();
  assert.equal(counts.of(root), 512);
});

/* ---- step 4: top-down construction and the worker's view ---------------
   (docs/stream-plan.md, decisions 9 and 13). fromField and fromDense
   intern into one store, so the same voxels must give the same root id:
   hash-consing makes set equality id equality. That holds every shape's
   Lipschitz bound to account voxel for voxel. */
test('fromField equals fromDense for every shape (R = 32, 64, 128), and a full world is solid(D)', () => {
  for (const sh of SHAPES){
    const s = createStore();
    for (const R of [32, 64, 128]){
      const D = Math.log2(R), dense = s.fromDense(denseShape(sh, R).occ, R).root;
      assert.equal(s.fromField(D, fieldOf(sh, D)).root, dense, `${sh.name} R=${R}`);
    }
  }
  // The viewer's terrain and hills are crusts (shapes.mjs's crustOf): the same
  // bound must hold for them, with the crust's floor inside the world.
  for (const sh of SHAPES.filter(x => x.height)){
    const s = createStore();
    for (const R of [64, 128]) for (const depth of [5, 16, 64]){
      const D = Math.log2(R), crust = crustOf(sh, D, depth), dense = denseShape(crust, R);
      assert.equal(s.fromField(D, fieldOf(crust, D)).root, s.fromDense(dense.occ, R).root, `${sh.name} crust ${depth} R=${R}`);
      // Every column is the `depth` voxels under the uncut shape's surface (its
      // topmost voxel), found here without crustOf's arithmetic, or down to the
      // floor where that's nearer. (Rounding in h could move one voxel; it
      // moves none in these worlds.)
      const full = denseShape(sh, R).occ;
      for (let z = 0; z < R; z++) for (let x = 0; x < R; x++){
        let top = -1;
        for (let y = 0; y < R; y++) if (full[x + R * (y + R * z)]) top = y;
        for (let y = 0; y < R; y++)
          assert.equal(dense.occ[x + R * (y + R * z)], y <= top && y > top - depth ? 1 : 0, `${sh.name} crust ${depth} R=${R} at (${x}, ${y}, ${z})`);
      }
    }
  }
  const s = createStore();
  assert.equal(s.fromField(5, () => 1).root, s.solid(5));
  assert.equal(s.fromField(5, () => 1).root, s.fromDense(new Uint8Array(32 ** 3).fill(1), 32).root);
  assert.equal(s.fromField(5, () => 0).root, EMPTY);
  // A checkerboard can't be decided above level 0, and level 0 must decide.
  const checker = (k, x, y, z) => k ? -1 : (x + y + z) & 1;
  const occ = new Uint8Array(512).map((_, i) => ((i & 7) + (i >> 3 & 7) + (i >> 6)) & 1);
  assert.equal(s.fromField(3, checker).root, s.fromDense(occ, 8).root);
  assert.throws(() => s.fromField(2, () => -1), /undecided voxel/);
});

test('a storeView walks, counts and classes exactly like its store', () => {
  const s = createStore();
  const roots = [s.fromDense(randomOcc(16, 0.4, 5), 16).root, s.fromDense(slabOcc(16), 16).root,
                 s.fromField(7, fieldOf(SHAPES.find(x => x.name === 'torus'), 7)).root];
  const snap = s.snapshot(), v = storeView(snap);
  assert.equal(v.size, s.size);
  assert.equal(v.maxId, s.maxId);
  for (let id = FIRST_NODE; id <= s.maxId; id++){
    assert.equal(v.levelOf(id), s.levelOf(id));
    for (let o = 0; o < 8; o++) assert.equal(v.child(id, o), s.child(id, o));
  }
  const r = rng(9);
  for (let i = 0; i < 2000; i++){
    const x = r() * 128 | 0, y = r() * 128 | 0, z = r() * 128 | 0;
    assert.equal(v.query(roots[2], 7, x, y, z), s.query(roots[2], 7, x, y, z));
  }
  const cs = createCounts(s), cv = createCounts(v), ks = createClasses(s, OH48), kv = createClasses(v, OH48);
  for (let id = FIRST_NODE; id <= s.maxId; id++){
    assert.equal(cv.of(id), cs.of(id));
    assert.equal(kv.pose(id), ks.pose(id));
    assert.equal(kv.cls(id), ks.cls(id));
  }
  // The snapshot is a copy: the store can keep growing under it.
  s.fromDense(randomOcc(8, 0.5, 77), 8);
  assert.equal(snap.keys.length, v.size * 9);
});

test('createClasses rejects a set that is not a group', () => {
  // {0, 8} would be a group (8 swaps y and z, an involution); adding the
  // x flip breaks closure, since 1∘8 is not in the set.
  assert.throws(() => createClasses(createStore(), [0, 1, 8]), /not closed/);
});

/* ---- block-showroom specimens: the symmetric cases -------------------- */
const why = showroomAvailable() ? false : '../block-showroom not found (set BLOCK_SHOWROOM)';

test('specimens of every group: classes, poses and stabilizers', { skip: why }, async () => {
  const core = await loadShowroom();
  const cases = [];
  for (let sym = 0; sym < core.GROUPS.length; sym++)
    for (const stack of ['tower4', 'n4']) cases.push(sampleRecipe(core, 100 + sym, STACKS[stack], { sym }));
  for (let n = 0; n < 6; n++) cases.push(sampleRecipe(core, 200 + n, STACKS.tower4, { tierSymmetry: true }));
  for (let n = 0; n < 4; n++) cases.push(sampleRecipe(core, 300 + n, STACKS.n4, { tierSymmetry: true }));

  for (const { P, levels } of cases){
    const label = `sym=${P.sym}${P.tierSymmetry ? ' tiers=' + levels.map(l => l.sym).join(',') : ''} arch=${P.arch} field=${P.field}`;
    const { occ, R } = core.buildBlock(P, levels);
    const s = createStore(), { root, D } = s.fromDense(occ, R);
    assert.deepEqual(s.expand(root, D), occ, label);
    if (R <= 32) checkCounts(occ, R, label);
    const views = [createClasses(s, MIRROR8), createClasses(s, OH48)];
    const classified = s.maxId;    // transform() below interns more nodes; those have no class
    const c = census(s, [root], views);
    const dense = [denseCensus(occ, R, MIRROR8), denseCensus(occ, R, OH48)];
    for (let i = 0; i < 2; i++) for (const { k, classes, classKids, unique, nonEmpty } of dense[i]){
      assert.equal(c.classes[i][k], classes, `${label} |H|=${i ? 48 : 8} level ${k}`);
      assert.equal(c.classKids[i][k], classKids, `${label} |H|=${i ? 48 : 8} classKids level ${k}`);
      assert.equal(c.dag[k], unique, `${label} level ${k}`);
      assert.equal(c.svo[k], nonEmpty, `${label} level ${k}`);
    }
    // Stabilizer of the whole specimen, three ways: block-showroom's
    // autOrder, the materialized transform, and the class pass.
    const aut = core.autOrder(occ, R);
    let fixed = 0;
    for (let e = 0; e < 48; e++) if (s.transform(root, e) === root) fixed++;
    assert.equal(fixed, aut, `${label}: transform fixes ${fixed}, autOrder ${aut}`);
    assert.equal(views[1].stabOfNode(root), aut, `${label}: class stabilizer`);
    // Poses: n1 = p1·rep and n2 = p2·rep, so n2 = (p2∘p1⁻¹)·n1.
    for (const v of views){
      const first = new Map();
      for (let id = 2; id <= classified; id++){
        if (s.levelOf(id) === 0) continue;
        const k = v.cls(id);
        if (!first.has(k)){ first.set(k, id); continue; }
        const n1 = first.get(k), g = MUL[v.pose(id) * 48 + INV[v.pose(n1)]];
        assert.equal(s.transform(n1, g), id, `${label}: pose of node ${id}`);
      }
    }
  }
});

/* ---- sol-v4's rows: a DAG straight from the automaton ------------------
   ifsandwhats.md §8.5 step 1's oracle test, done the strong way: build
   the DAG from the row's rules with fromRadix4, build another from
   classifyCPU's dense occupancy with fromDense, in the SAME store. Hash-
   consing makes equal voxel sets equal ids, so one root comparison checks
   every cell. Past dense range, the census's voxel count must equal the
   core's own counters (popcount products, transfer matrices, polyhedron
   z-intervals), none of which go through classifyCPU or a DAG. */
import { loadTestbed, rowsOf, automatonOf, denseOf, independentCount } from '../experiments/testbed-corpus.mjs';

test('testbed rows: fromRadix4 equals fromDense(classifyCPU) at L <= 2, and at L = 3 for one row per axis', () => {
  const core = loadTestbed(), rows = rowsOf(core), firstOfAxis = new Set();
  assert.equal(rows.length, 194);
  for (const row of rows){
    const Ls = [1, 2];
    if (!firstOfAxis.has(row.axis)){ firstOfAxis.add(row.axis); Ls.push(3); }
    for (const L of Ls){
      const cfg = row.cfgFor(L), s = createStore(), a = automatonOf(core, cfg);
      const A = s.fromRadix4(L, a.start, a.step, a.accept, a.keyOf);
      const B = s.fromDense(denseOf(core, cfg, L), 4 ** L);
      assert.equal(A.root, B.root, `${row.label} ${row.depth} L=${L}`);
    }
  }
});

test('testbed rows: voxel counts from the census equal the core counters up to L = 8', () => {
  const core = loadTestbed();
  let checked = 0;
  for (const row of rowsOf(core)) for (const L of [4, 5, 8]){
    const cfg = row.cfgFor(L), ind = independentCount(core, row, cfg, L);
    if (ind === null) continue;
    const s = createStore(), a = automatonOf(core, cfg);
    const { root, D } = s.fromRadix4(L, a.start, a.step, a.accept, a.keyOf);
    assert.equal(census(s, [root], [], D).svo[0], ind, `${row.label} ${row.depth} L=${L}`);
    // The root's count is the same number by a different route: summed
    // children-first over ids, never by path multiplicity. At L = 8 it
    // passes 2^32 for the dense rows, which a Uint32 count would wrap.
    assert.equal(createCounts(s).of(root), ind, `${row.label} ${row.depth} L=${L}: root count`);
    checked++;
  }
  assert.ok(checked > 500);
});

/* ---- union, graft, importKeys (docs/scatter-plan.md, decision 7) --------
   Each against plain loops over dense occupancy: OR for union, stamping
   for graft, and the same voxels for import. And the store's promise the
   class and count passes rest on: every node's children have lower ids. */
function childrenFirst(s){
  for (let id = FIRST_NODE; id <= s.maxId; id++)
    for (let o = 0; o < 8; o++) if (s.child(id, o) >= id) return `node ${id}, child ${o} is ${s.child(id, o)}`;
  return null;
}
const sameOcc = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
// A solid cube of side h at (x0, y0, z0), in an R³ grid.
function cubeOcc(R, x0, y0, z0, h){
  const occ = new Uint8Array(R ** 3);
  for (let z = z0; z < z0 + h; z++) for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + h; x++) occ[x + R * (y + R * z)] = 1;
  return occ;
}

test('union equals the dense OR, and is hash-consed', () => {
  for (const R of [8, 16, 32]){
    const s = createStore();
    const occs = [randomOcc(R, 0.3, R), randomOcc(R, 0.05, R + 1), slabOcc(R), cubeOcc(R, 0, 0, 0, R), cubeOcc(R, R / 4, 0, R / 2, R / 2),
                  cubeOcc(R, 1, 3, 2, R / 2 - 1), new Uint8Array(R ** 3)];
    const ids = occs.map(o => s.fromDense(o, R).root);
    for (let i = 0; i < occs.length; i++) for (let j = 0; j < occs.length; j++){
      const u = s.union(ids[i], ids[j]), want = occs[i].map((v, k) => v | occs[j][k]);
      assert.ok(sameOcc(s.expand(u, Math.log2(R)), want), `R=${R} ${i} ∪ ${j}`);
      assert.equal(u, s.fromDense(want, R).root, `R=${R} ${i} ∪ ${j}: not the canonical id`);
      assert.equal(u, s.union(ids[j], ids[i]), `R=${R}: not commutative`);
    }
    assert.equal(childrenFirst(s), null);
  }
});

test('graft equals stamping blocks into the dense grid', () => {
  const R = 64, D = 6, r = rng(7);
  for (const [k, base] of [[3, slabOcc(R)], [2, randomOcc(R, 0.1, 3)], [4, new Uint8Array(R ** 3)], [3, cubeOcc(R, 0, 0, 0, R)]]){
    const s = createStore(), side = 1 << k, want = base.slice(), blocks = [];
    for (let b = 0; b < 40; b++){
      // Some positions twice, so two blocks meet in one node.
      const x = Math.floor(r() * (R >> k)), y = Math.floor(r() * (R >> k)), z = b % 7 ? Math.floor(r() * (R >> k)) : 0;
      const occ = randomOcc(side, 0.4, 100 + b);
      blocks.push({ x, y, z, node: s.fromDense(occ, side).root });
      for (let w = 0; w < side; w++) for (let v = 0; v < side; v++) for (let u = 0; u < side; u++)
        if (occ[u + side * (v + side * w)]) want[(x * side + u) + R * ((y * side + v) + R * (z * side + w))] = 1;
    }
    const root = s.graft(s.fromDense(base, R).root, D, k, blocks);
    assert.ok(sameOcc(s.expand(root, D), want), `k=${k}`);
    assert.equal(root, s.fromDense(want, R).root, `k=${k}: not the canonical id`);
    assert.equal(childrenFirst(s), null, `k=${k}`);
  }
});

test('importKeys brings another store\'s nodes over, children first and merged', () => {
  const R = 32, a = createStore(), b = createStore();
  const occA = slabOcc(R), occB = randomOcc(R, 0.2, 9);
  const rootA = a.fromDense(occA, R).root, rootB = b.fromDense(occB, R).root;
  b.fromDense(occA, R);                       // b already holds A's content: the import must find it
  const before = b.size, map = b.importKeys(a.snapshot().keys);
  assert.ok(sameOcc(b.expand(map[rootA], 5), occA));
  assert.equal(map[rootA], b.fromDense(occA, R).root, 'an imported node must hash-cons with the same content');
  assert.equal(b.size, before, 'nothing new: b already had every node');
  assert.ok(sameOcc(b.expand(rootB, 5), occB));
  const c = createStore(), m2 = c.importKeys(a.snapshot().keys);
  assert.ok(sameOcc(c.expand(m2[rootA], 5), occA));
  assert.equal(childrenFirst(c), null);
});

/* prune (docs/lattice3d-log.md §6) against a plain depth-first walk from
   the roots, which shares nothing with prune's sweep down the ids: the
   same nodes kept, in the same order, the same voxels under each root,
   and the keys a store takes as they are. The store is a graft with
   blocks meeting at one position, the garbage prune is for, plus a whole
   unrelated specimen no root reaches. */
test('prune keeps what the roots reach, in order, and the same voxels', () => {
  const R = 64, D = 6, k = 3, side = 8, r = rng(11), s = createStore(), want = new Uint8Array(R ** 3), blocks = [];
  s.fromDense(randomOcc(32, 0.3, 5), 32);                 // unreachable from every root below
  for (let b = 0; b < 30; b++){
    const x = b % 5, y = Math.floor(r() * 8), z = b % 3, occ = randomOcc(side, 0.3, 200 + b);
    blocks.push({ x, y, z, node: s.fromDense(occ, side).root });
    for (let w = 0; w < side; w++) for (let v = 0; v < side; v++) for (let u = 0; u < side; u++)
      if (occ[u + side * (v + side * w)]) want[(x * side + u) + R * ((y * side + v) + R * (z * side + w))] = 1;
  }
  const root = s.graft(EMPTY, D, k, blocks), other = s.fromDense(slabOcc(16), 16).root, keys = s.snapshot().keys;
  for (const roots of [[root], [root, other], [other], []]){
    const seen = new Set(), stack = roots.filter(id => id >= FIRST_NODE);
    for (const id of stack) seen.add(id);
    while (stack.length){
      const id = stack.pop();
      for (let o = 0; o < 8; o++){ const c = s.child(id, o); if (c >= FIRST_NODE && !seen.has(c)){ seen.add(c); stack.push(c); } }
    }
    const { keys: kept, map } = prune(keys, roots), order = [...seen].sort((a, b) => a - b);
    assert.equal(kept.length / 9, seen.size, `${roots}: kept ${kept.length / 9}, reachable ${seen.size}`);
    order.forEach((id, i) => assert.equal(map[id], FIRST_NODE + i, `${roots}: node ${id} renumbered out of order`));
    for (let id = FIRST_NODE; id <= s.maxId; id++) if (!seen.has(id)) assert.equal(map[id], 0, `node ${id} dropped but mapped`);
    const t = createStore(), m2 = t.importKeys(kept);
    assert.equal(t.size, seen.size, 'the pruned keys interned as they are');
    for (let i = FIRST_NODE; i < FIRST_NODE + seen.size; i++) assert.equal(m2[i], i, 'a fresh store gives the pruned ids back');
    assert.equal(childrenFirst(t), null);
    if (roots.includes(root)) assert.ok(sameOcc(t.expand(map[root], D), want), 'the grafted world');
    if (roots.includes(other)) assert.ok(sameOcc(t.expand(map[other], 4), slabOcc(16)), 'the slab');
  }
  assert.ok(prune(keys, [root]).keys.length < keys.length, 'the graft left garbage to prune');
});

/* importSame (gizmo-plan §7 step 5): pruned keys imported a slice at a time, at
   random slice sizes, give the store importKeys gives, id for id; keys that hold a
   node twice say where; and a slice that doesn't start where the store stops is
   refused, since it would intern children by ids the store doesn't hold yet. */
test('importSame imports a snapshot in slices as itself, and finds a node held twice', () => {
  const R = 64, s = createStore(), rand = (seed => () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296)(23);
  const roots = [s.fromDense(randomOcc(R, 0.25, 3), R).root, s.fromDense(slabOcc(R), R).root];
  const { keys, map } = prune(s.snapshot().keys, roots), n = keys.length / 9;
  for (const max of [1, 7, 100, n]){
    const t = createStore();
    for (let from = 0; from < n;){
      const to = Math.min(n, from + 1 + Math.floor(rand() * max));
      assert.equal(importSame(t, keys, from, to), -1, `slices of up to ${max}: nodes ${from} to ${to}`);
      from = to;
    }
    assert.equal(t.size, n);
    assert.deepEqual(t.snapshot().keys, keys, `slices of up to ${max}: the keys`);
    for (const r of roots) assert.ok(sameOcc(t.expand(map[r], 6), s.expand(r, 6)));
  }
  // A node written again (a copy of node k at the end): the import finds it there.
  const k = 17, twice = new Uint32Array(keys.length + 9);
  twice.set(keys); twice.set(keys.subarray(9 * k, 9 * k + 9), keys.length);
  const t = createStore();
  assert.equal(importSame(t, twice, 0, n), -1);
  assert.equal(importSame(t, twice, n, n + 1), n, 'the copy should be found');
  assert.throws(() => importSame(createStore(), keys, 1, 2), /starts at 1/);
  assert.throws(() => importSame(createStore(), keys, 0, n + 1), /aren't in/);
});

/* An edit's nodes reach a worker as a tail (stream-core §4b): the view must read as
   the store does after any number of them, past its first capacity, and refuse one
   that doesn't start where it stopped. */
test('storeView.grow follows a store through tails, and refuses a gap', () => {
  const store = createStore(), rand = (seed => () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296)(7);
  const D = 6, R = 2 ** D, occ = new Uint8Array(R ** 3).map(() => rand() < 0.3 ? 1 : 0);
  let { root } = store.fromDense(occ, R);
  const view = storeView(store.snapshot());
  let next = store.maxId + 1, keysBefore = view.snapshot().keys.length;
  assert.equal(view.maxId, store.maxId);
  for (let round = 0; round < 40; round++){
    for (let i = 0; i < 400; i++) occ[Math.floor(rand() * occ.length)] ^= 1;
    root = store.fromDense(occ, R).root;
    if (round === 20) assert.throws(() => view.grow(next + 1, store.keysFrom(next + 1)), /tail starts at/);
    view.grow(next, store.keysFrom(next));
    next = store.maxId + 1;
    assert.equal(view.maxId, store.maxId);
    assert.equal(view.size, store.size);
    for (let id = FIRST_NODE; id <= store.maxId; id += 97){
      assert.equal(view.levelOf(id), store.levelOf(id));
      for (let o = 0; o < 8; o++) assert.equal(view.child(id, o), store.child(id, o), `id ${id} octant ${o}`);
    }
    // What's read through it is what's there.
    const at = Math.floor(rand() * occ.length), x = at % R, y = (at >> D) % R, z = at >> 2 * D;
    assert.equal(view.query(root, D, x, y, z), occ[at]);
  }
  assert.ok(view.snapshot().keys.length > keysBefore);
  assert.deepEqual(Array.from(view.snapshot().keys), Array.from(store.snapshot().keys), 'its snapshot holds no slack');
  assert.deepEqual(Array.from(view.keysFrom(FIRST_NODE + 3)), Array.from(store.keysFrom(FIRST_NODE + 3)));
  // Counts over a grown view: createCounts reads maxId, so it must see the growth.
  const counts = createCounts(view);
  assert.equal(counts.of(root), occ.reduce((a, v) => a + v, 0));
  const first = store.maxId + 1;
  occ[0] ^= 1; root = store.fromDense(occ, R).root;
  view.grow(first, store.keysFrom(first));
  counts.update();
  assert.equal(counts.of(root), occ.reduce((a, v) => a + v, 0), 'incremental across a grow');
});
