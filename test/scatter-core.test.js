/* scatter-core.js against independent computations (docs/scatter-plan.md,
   "What gets built", 8). Nothing here reuses scatter-core's own rotation,
   resting or cutting:
   - the world, voxel for voxel, against a dense grid: the ground from the
     shape's `inside` at every voxel (denseShape), each specimen rebuilt,
     turned by dag-core's applyG on centred coordinates, and stamped at the
     table's corner;
   - the placement's promises, on a world of 64 specimens: no specimen
     voxel inside the ground, one at least standing on it, no two boxes
     meeting, every turn a proper rotation (by the determinant of its
     matrix), every specimen a different shape however turned (dag-core's
     classes);
   - the fingerprint against dag-core's classes, on the known duplicate
     pairs and the two pairs the first fingerprint merged;
   - the merge: a world placed in 3 stores and merged by importKeys equals
     the one placed in 1 (import one into the other's store: equal
     content must come out as the equal id);
   - the crust closed: no step between neighbouring columns deeper than
     CRUST (2 since 2026-11-20), hills and terrain, D = 9 to 12;
   - the ground in column parts (docs/math-world.md §8 question 5): every
     part built in a store of its own, merged and grafted, against the
     dense crust by root id at D = 6, 7 and 8 (and the whole build's root
     at 9 and 10), on the hills and on terrain; then mutants of its text
     (mutant-scatter-<k>.js beside the core, gitignored, removed after),
     each of which that check must catch. */
import { test } from 'node:test';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createStore, createClasses, OH48, applyG } from '../dag-core.js';
import { createSpecimenCore, sampleRecipe, binaryLevels } from '../specimen-core.js';
import { SHAPES, denseShape, crustOf, CRUST } from '../experiments/shapes.mjs';
import * as CORE from '../scatter-core.js';
import { buildScatter, scatterDesc, groundOf, scatterLayout, fingerprint, rotateOcc, PROPER, TABLE_WORDS, pickUnique } from '../scatter-core.js';

const core = createSpecimenCore(), R = 64, levels = binaryLevels(6);
const specimen = n => { const r = sampleRecipe(core, n, levels); return core.buildBlock(r.P, r.levels).occ; };
// The turned specimen's voxels, by applyG on doubled centred coordinates.
function turnedVoxels(occ, e){
  const out = [];
  for (let z = 0, i = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, i++){
    if (!occ[i]) continue;
    const w = applyG([2 * x - R + 1, 2 * y - R + 1, 2 * z - R + 1], e);
    out.push([(w[0] + R - 1) / 2, (w[1] + R - 1) / 2, (w[2] + R - 1) / 2]);
  }
  return out;
}
// The determinant of e's matrix, its columns the images of the axes.
const det = e => {
  const [a, b, c] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(v => applyG(v, e));
  return a[0] * (b[1] * c[2] - b[2] * c[1]) - b[0] * (a[1] * c[2] - a[2] * c[1]) + c[0] * (a[1] * b[2] - a[2] * b[1]);
};

test('PROPER is the 24 rotations of the cube', () => {
  assert.equal(PROPER.length, 24);
  for (let e = 0; e < 48; e++) assert.equal(PROPER.includes(e), det(e) === 1, `element ${e}`);
});

test('rotateOcc turns as applyG does', () => {
  const occ = specimen(3);
  for (const e of [0, 5, 13, 22, 31, 47]){
    const want = new Uint8Array(R ** 3);
    for (const [x, y, z] of turnedVoxels(occ, e)) want[x + R * (y + R * z)] = 1;
    assert.ok(Buffer.from(rotateOcc(occ, R, e)).equals(Buffer.from(want)), `element ${e}`);
  }
});

test('the world equals the dense ground with every specimen stamped in', { timeout: 300000 }, () => {
  for (const over of [{ D: 8, pitch: 128, seed: 3 }, { D: 8, pitch: 80, seed: 11 }]){
    const desc = scatterDesc(over), w = buildScatter(desc), side = 2 ** desc.D;
    const want = denseShape(crustOf(SHAPES.find(s => s.name === desc.ground), desc.D, CRUST), side).occ;
    for (let c = 0; c < w.layout.cells.length; c++){
      const [n, rot, x0, y0, z0] = w.table.subarray(TABLE_WORDS * c, TABLE_WORDS * c + 5);
      for (const [x, y, z] of turnedVoxels(specimen(n), rot)) want[(x0 + x) + side * ((y0 + y) + side * (z0 + z))] = 1;
    }
    const got = w.store.expand(w.root, desc.D);
    let diff = 0;
    for (let i = 0; i < want.length; i++) if (got[i] !== want[i]) diff++;
    assert.equal(diff, 0, `${JSON.stringify(over)}: ${diff} voxels differ`);
    assert.equal(w.root, w.store.fromDense(want, side).root, 'not the canonical id');
    assert.ok(w.layout.cells.length === (over.pitch === 80 ? 9 : 4));
    // The ground is a crust (2026-11-13), counted here by its own arithmetic: a column
    // no specimen's box covers holds the CRUST voxels under its top, and none below.
    const top = groundOf(desc).top, boxes = [...Array(w.layout.cells.length).keys()].map(c => w.table.subarray(TABLE_WORDS * c + 2, TABLE_WORDS * c + 5));
    let columns = 0;
    for (let z = 0; z < side; z += 3) for (let x = 0; x < side; x += 3){
      if (boxes.some(([x0, , z0]) => x >= x0 && x < x0 + R && z >= z0 && z < z0 + R)) continue;
      const T = top(x, z);
      for (let y = 0; y < side; y++) assert.equal(got[x + side * (y + side * z)], y <= T && y > T - CRUST ? 1 : 0, `column (${x}, ${z}) at y = ${y}, top ${T}`);
      columns++;
    }
    assert.ok(columns > 1000, `only ${columns} bare columns`);
  }
});

/* The crust is closed (CRUST = 2 since 2026-11-20): no column stands more than
   CRUST above a face neighbour, so the side of every step is solid and no slit
   opens into the hollow under the crust. Read off groundOf's top at every column,
   the hills and the terrain, D = 9 to 12 (steps of 1 and 2 at most: the slope in
   voxels is the shape's, the same at every depth). */
test('the crust is closed: no step between neighbouring columns deeper than CRUST', { timeout: 300000 }, t => {
  for (const ground of ['hills', 'terrain']) for (const D of [9, 10, 11, 12]){
    const g = groundOf(scatterDesc({ D, ground })), side = 2 ** D;
    let prev = new Int32Array(side), cur = new Int32Array(side), step = 0;
    for (let z = 0; z < side; z++){
      for (let x = 0; x < side; x++){
        cur[x] = g.top(x, z);
        if (x) step = Math.max(step, Math.abs(cur[x] - cur[x - 1]));
        if (z) step = Math.max(step, Math.abs(cur[x] - prev[x]));
      }
      [prev, cur] = [cur, prev];
    }
    assert.ok(step <= CRUST, `${ground} D = ${D}: a step of ${step}, deeper than the crust's ${CRUST}`);
    t.diagnostic(`${ground} D = ${D}: steps of ${step} at most`);
  }
});
test('placement: nothing buried, every specimen standing, no boxes meeting, proper turns, all unique', { timeout: 300000 }, () => {
  const desc = scatterDesc({ D: 10, seed: 5 }), w = buildScatter(desc), side = 2 ** desc.D, N = w.layout.cells.length;
  const ground = SHAPES.find(s => s.name === desc.ground), p = i => (2 * i + 1) / side - 1;
  const inGround = (X, Y, Z) => Y < 0 || ground.inside(p(X), p(Y), p(Z));
  assert.equal(N, 64);
  const boxes = [], s = createStore(), roots = [];
  for (let c = 0; c < N; c++){
    const [n, rot, x0, y0, z0, count] = w.table.subarray(TABLE_WORDS * c, TABLE_WORDS * (c + 1));
    assert.equal(det(rot), 1, `cell ${c}: turn ${rot} isn't a rotation`);
    const occ = specimen(n), vox = turnedVoxels(occ, rot);
    assert.equal(vox.length, count, `cell ${c}: count`);
    let buried = 0, standing = 0;
    for (const [x, y, z] of vox){
      if (inGround(x0 + x, y0 + y, z0 + z)) buried++;
      if (inGround(x0 + x, y0 + y - 1, z0 + z)) standing++;
    }
    assert.equal(buried, 0, `cell ${c}: ${buried} voxels in the ground`);
    assert.ok(standing > 0, `cell ${c}: floating`);
    assert.ok(x0 >= 0 && z0 >= 0 && y0 >= 0 && x0 + R <= side && y0 + R <= side && z0 + R <= side, `cell ${c}: outside the world`);
    boxes.push([x0, y0, z0]);
    roots.push(s.fromDense(occ, R).root);
  }
  for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++){
    const meet = [0, 1, 2].every(k => boxes[a][k] < boxes[b][k] + R && boxes[b][k] < boxes[a][k] + R);
    assert.ok(!meet, `boxes ${a} and ${b} meet`);
  }
  const cls = createClasses(s, OH48);
  assert.equal(new Set(roots.map(r => cls.cls(r))).size, N, 'two specimens are the same shape');
});

test('the fingerprint is Oh-invariant and tells shapes apart as dag-core\'s classes do', { timeout: 300000 }, () => {
  // The four duplicate pairs among the first 1,024 recipes, and the two
  // pairs the first (orbit-histogram) fingerprint merged, among others.
  const ns = [49, 654, 418, 682, 488, 831, 895, 942, 59, 226, 331, 388, ...Array.from({ length: 60 }, (_, k) => 2000 + k)];
  const s = createStore(), occs = ns.map(specimen), roots = occs.map(o => s.fromDense(o, R).root), cls = createClasses(s, OH48);
  const prints = occs.map(o => fingerprint(o, R));
  for (let a = 0; a < ns.length; a++) for (let b = a + 1; b < ns.length; b++)
    assert.equal(prints[a] === prints[b], cls.cls(roots[a]) === cls.cls(roots[b]), `recipes ${ns[a]} and ${ns[b]}`);
  for (const e of [1, 8, 21, 47]) assert.equal(fingerprint(rotateOcc(occs[8], R, e), R), prints[8], `turned by ${e}`);
  assert.deepEqual(pickUnique(['a', 'b', 'a', 'c', 'b', 'd'], 3), [0, 1, 3]);
});

test('placed in 3 stores and merged, the world is the one placed in 1', { timeout: 300000 }, () => {
  const desc = scatterDesc({ D: 9, seed: 2 }), one = buildScatter(desc), three = buildScatter(desc, { parts: 3 });
  assert.deepEqual(Array.from(three.table), Array.from(one.table));
  const map = one.store.importKeys(three.store.snapshot().keys);
  assert.equal(map[three.root], one.root);
  assert.equal(scatterLayout(desc).cells.length, 16);
});

/* ---- the ground in column parts ----------------------------------------------- */
const denseCrust = new Map();
function groundSuite(M, depths = [6, 7, 8]){
  for (const ground of ['hills', 'terrain']) for (const D of depths){
    const desc = scatterDesc({ D, ground }), side = 2 ** D, key = ground + D;
    if (!denseCrust.has(key)) denseCrust.set(key, denseShape(crustOf(SHAPES.find(s => s.name === ground), D, CRUST), side).occ);
    const { store, root } = M.groundInParts(desc), want = store.fromDense(denseCrust.get(key), side).root;
    if (root !== want) throw new Error(`${ground} D = ${D}: the parts' root ${root}, the dense crust's ${want}`);
    for (const job of M.groundParts(desc).jobs) if (job.px >= 8 || job.pz >= 8) throw new Error('a part off the grid');
  }
}
test('the ground in column parts is the dense crust, and the whole build', () => {
  groundSuite(CORE);
  for (const D of [9, 10]){
    const desc = scatterDesc({ D }), { store, root } = CORE.groundInParts(desc);
    assert.equal(root, store.fromField(D, groundOf(desc).field).root, `D = ${D}`);
    assert.equal(CORE.groundParts(desc).jobs.length, 64);
  }
});
const GROUND_MUTANTS = [
  ['part off its corner', 'x + (job.px << (L - k))', 'x + (job.pz << (L - k))'],
  ['one layer a column', 'for (let py = 0; py < 2 ** (desc.D - L); py++){\n    const { root } = store.fromField(L, (k, x, y, z) => field(', 'for (let py = 0; py < 1; py++){\n    const { root } = store.fromField(L, (k, x, y, z) => field('],
  ['grafted a level up', 'store.graft(EMPTY, desc.D, groundPartLevel(desc), blocks)', 'store.graft(EMPTY, desc.D, groundPartLevel(desc) + 1, blocks)'],
  ['a part a column short', 'for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) jobs.push({ px: x, pz: z });', 'for (let z = 0; z < n; z++) for (let x = 1; x < n; x++) jobs.push({ px: x, pz: z });'],
  ['ids unmapped', 'node: map[b.node] });\n}\nexport const assembleGround', 'node: b.node });\n}\nexport const assembleGround'],
];
test('every mutant of the ground in parts is caught', async t => {
  const src = readFileSync(new URL('../scatter-core.js', import.meta.url), 'utf8');
  const file = k => fileURLToPath(new URL(`../mutant-scatter-${k}.js`, import.meta.url));
  try {
    for (const [k, [name, from, to]] of GROUND_MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in scatter-core.js`);
      writeFileSync(file(k), src.replace(from, to));
      const M = await import(new URL(`../mutant-scatter-${k}.js`, import.meta.url).href);
      let caught = null;
      try { groundSuite(M); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally {
    for (let k = 0; k < GROUND_MUTANTS.length; k++) rmSync(file(k), { force: true });
  }
});
