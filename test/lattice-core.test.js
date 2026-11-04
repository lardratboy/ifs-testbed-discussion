/* lattice-core.js against independent computations (docs/lattice3d-plan.md,
   "Tests"). Nothing here reuses lattice-core's placement or cutting:
   - the stack: R's factors, multiplied back, every one prime;
   - the world, voxel for voxel, against a dense grid: each cell's
     specimen rebuilt, turned by dag-core's applyG on centred coordinates
     and stamped at the corner the lattice's arithmetic gives (gap +
     index·pitch), written again here. R = 5, 7, 12 and 33 (blocks of 8,
     8, 16 and 64), with gap 0 and with turns;
   - the placement's promises on a bigger lattice: boxes inside the world
     and never meeting, upright unless turned, every turn proper, every
     specimen a different shape however turned (dag-core's classes);
   - traits: each cell's group, density and field from its indices;
   - align: the pitch a power of two, the gap the least that makes it,
     and every specimen in one block;
   - pickCells' cap and repeats, on made-up fingerprints, and the cap's
     ceiling at 128³;
   - the merge: 3 stores equal 1;
   - the budget's promise: the estimate is above the real node count;
   - the permalink round trip. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createClasses, OH48, applyG, EMPTY } from '../dag-core.js';
import { createSpecimenCore } from '../specimen-core.js';
import { buildLattice, latticeDesc, latticeLayout, stackOf, recipeOf, pickCells, recipeCap, budgetOf, maxCube, pickStats,
         estimateNodes, latticeParam, latticeFromParam, TABLE_WORDS, LATTICE_LIMITS, RECIPE_CAP,
         NODES_SHARED, nodesPerSpecimen, specimensOf, oneBlock, distinctOf, upperTree, cellJobs, placeRange, pruneWorld } from '../lattice-core.js';

const core = createSpecimenCore();
const specimen = (desc, n) => { const r = recipeOf(core, desc, n); return core.buildBlock(r.P, r.levels).occ; };
function turnedVoxels(occ, R, e){
  const out = [];
  for (let z = 0, i = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, i++){
    if (!occ[i]) continue;
    const w = applyG([2 * x - R + 1, 2 * y - R + 1, 2 * z - R + 1], e);
    out.push([(w[0] + R - 1) / 2, (w[1] + R - 1) / 2, (w[2] + R - 1) / 2]);
  }
  return out;
}
const det = e => {
  const [a, b, c] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(v => applyG(v, e));
  return a[0] * (b[1] * c[2] - b[2] * c[1]) - b[0] * (a[1] * c[2] - a[2] * c[1]) + c[0] * (a[1] * b[2] - a[2] * b[1]);
};
const isPrime = p => { for (let d = 2; d * d <= p; d++) if (p % d === 0) return false; return p > 1; };

test('stackOf: prime radices, largest first, multiplying to R', () => {
  for (let R = LATTICE_LIMITS.R[0]; R <= LATTICE_LIMITS.R[1]; R++){
    const r = stackOf(R).map(l => l.radix);
    assert.equal(r.reduce((a, b) => a * b, 1), R, `R = ${R}`);
    assert.ok(r.every(isPrime), `R = ${R}: ${r}`);
    assert.deepEqual(r, r.slice().sort((a, b) => b - a), `R = ${R}: order`);
  }
  assert.deepEqual(stackOf(12).map(l => l.radix), [3, 2, 2]);
  assert.deepEqual(stackOf(37).map(l => l.radix), [37]);
});

test('latticeDesc: the world holds the lattice, and bad sizes are refused', () => {
  for (const [R, n, gap] of [[5, 1, 0], [5, 40, 2], [33, 3, 9], [64, 10, 16], [17, 1, 64]]){
    const d = latticeDesc({ R, n, gap }), extent = n * (R + gap) + gap;
    assert.ok(2 ** d.D >= extent && (d.D === 6 || 2 ** (d.D - 1) < extent), `R ${R} n ${n}: D ${d.D} for ${extent}`);
    assert.ok(d.B >= R && d.B < 2 * R && (d.B & (d.B - 1)) === 0, `B ${d.B} for R ${R}`);
  }
  assert.equal(latticeDesc({ R: 9 }).gap, 2);
  assert.equal(latticeDesc({ R: 64 }).gap, 16);
  for (const bad of [{ R: 4 }, { R: 65 }, { R: 5.5 }, { n: 0 }, { n: [2, 2, 129] }, { gap: 129 }, { R: 60, gap: 100, align: true }, { gap: -1 }, { axes: 'diagonal' }])
    assert.throws(() => latticeDesc(bad), /lattice:/, JSON.stringify(bad));
});

test('the world equals every specimen stamped at its lattice corner', { timeout: 300000 }, () => {
  const cases = [
    { R: 5, n: [3, 2, 4], rotate: true },
    { R: 7, n: [2, 3, 2], gap: 0 },
    { R: 12, n: 2, axes: 'traits', rotate: true, seed: 3 },
    { R: 33, n: [2, 1, 2], gap: 9 },
  ];
  for (const over of cases){
    const desc = latticeDesc(over), w = buildLattice(desc), side = 2 ** desc.D, { R } = desc, [nx, ny] = desc.n;
    const want = new Uint8Array(side ** 3), pitch = R + desc.gap;
    for (let c = 0; c < w.layout.cells.length; c++){
      const [n, rot, x0, y0, z0, count] = w.table.subarray(TABLE_WORDS * c, TABLE_WORDS * (c + 1));
      const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / (nx * ny));
      assert.deepEqual([x0, y0, z0], [desc.gap + i * pitch, desc.gap + j * pitch, desc.gap + k * pitch], `cell ${c}: corner`);
      if (!over.rotate) assert.equal(rot, 0, `cell ${c}: turned`);
      const vox = turnedVoxels(specimen(desc, n), R, rot);
      assert.equal(vox.length, count, `cell ${c}: count`);
      for (const [x, y, z] of vox) want[(x0 + x) + side * ((y0 + y) + side * (z0 + z))] = 1;
    }
    const got = w.store.expand(w.root, desc.D);
    let diff = 0;
    for (let i = 0; i < want.length; i++) if (got[i] !== want[i]) diff++;
    assert.equal(diff, 0, `${JSON.stringify(over)}: ${diff} voxels differ`);
    assert.equal(w.root, w.store.fromDense(want, side).root, `${JSON.stringify(over)}: not the canonical id`);
  }
});

test('placement: inside the world, no boxes meeting, proper turns, all unique', { timeout: 300000 }, () => {
  // R = 12 and 16: centred in a box of 16, so Oh about the box's centre is
  // Oh about the specimen's, and dag-core's classes can judge "the same
  // shape however turned" (a pad at one corner would break the symmetry).
  for (const over of [{ R: 12, n: [5, 4, 3], rotate: true, seed: 2 }, { R: 16, n: 3 }]){
    const desc = latticeDesc(over), w = buildLattice(desc), side = 2 ** desc.D, { R } = desc, N = w.layout.cells.length;
    const boxes = [];
    for (let c = 0; c < N; c++){
      const [, rot, x0, y0, z0] = w.table.subarray(TABLE_WORDS * c, TABLE_WORDS * (c + 1));
      assert.equal(det(rot), 1, `cell ${c}: turn ${rot} isn't a rotation`);
      if (!over.rotate) assert.equal(rot, 0, `cell ${c}: turned`);
      assert.ok([x0, y0, z0].every(v => v >= 0 && v + R <= side), `cell ${c}: outside the world`);
      boxes.push([x0, y0, z0]);
    }
    if (over.rotate) assert.ok(new Set(boxes.map((_, c) => w.table[TABLE_WORDS * c + 1])).size > 10, 'hardly any turns');
    for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++){
      const meet = [0, 1, 2].every(k => boxes[a][k] < boxes[b][k] + R && boxes[b][k] < boxes[a][k] + R);
      assert.ok(!meet, `boxes ${a} and ${b} meet`);
    }
    const B = 16, o = (B - R) / 2, s = createStore(), pad = occ => {
      const p = new Uint8Array(B ** 3);
      for (let z = 0, i = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, i++) p[(x + o) + B * ((y + o) + B * (z + o))] = occ[i];
      return p;
    };
    const ids = w.picked.map(n => s.fromDense(pad(specimen(desc, n)), B).root), cls = createClasses(s, OH48);
    assert.equal(w.repeats, 0);
    assert.equal(new Set(ids.map(r => cls.cls(r))).size, N, 'two specimens are the same shape');
  }
});

test('traits: group along x, density up y, field along z', () => {
  const desc = latticeDesc({ R: 8, n: [12, 13, 17], axes: 'traits' }), [nx, ny] = desc.n;
  for (let c = 0; c < nx * ny * desc.n[2]; c += 7){
    const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / (nx * ny)), { P, levels } = recipeOf(core, desc, c);
    assert.equal(P.sym, i % 10, `cell ${c}: group`);
    assert.equal(P.density, 0.10 + (j % 12) * 0.055, `cell ${c}: density`);
    assert.equal(P.field, k % 16, `cell ${c}: field`);
    assert.deepEqual(levels.map(l => l.radix), [2, 2, 2]);
  }
  const w = buildLattice(latticeDesc({ R: 8, n: 3, axes: 'traits' }));
  assert.deepEqual(w.picked, Array.from({ length: 27 }, (_, c) => c));
});

test('pickCells: the first N unique, then the cap, then repeats in order', () => {
  const N = 5, prints = ['a', 'b', 'a', 'c', 'b', 'd', 'e', 'f'];
  assert.deepEqual(pickCells(prints, N), [0, 1, 3, 5, 6]);
  const poor = Array.from({ length: recipeCap(N) - 1 }, (_, n) => 'xyz'[n % 3]);
  assert.deepEqual(pickCells(poor, N), [0, 1, 2], 'below the cap: more recipes wanted');
  poor.push('x');
  assert.deepEqual(pickCells(poor, N), [0, 1, 2, 0, 1], 'at the cap: the unique ones repeated');
  // The cap: 4N + 64 up to 40³, then RECIPE_CAP, so 128³ isn't 8M recipes.
  assert.equal(recipeCap(32768), 4 * 32768 + 64);
  assert.equal(recipeCap(40 ** 3), 4 * 40 ** 3 + 64);
  assert.equal(recipeCap(128 ** 3), RECIPE_CAP);
  // 128³ picks: no spread over them (it was Math.max(...picked), past the
  // engine's argument limit at 262K).
  const many = Array.from({ length: 128 ** 3 }, (_, c) => c % 1000);
  assert.deepEqual(pickStats(many), { unique: 1000, repeats: 128 ** 3 - 1000, skipped: 0 });
});

test('align: the pitch a power of two, the least gap that makes it, one block a specimen', { timeout: 120000 }, () => {
  for (const [R, gap, n] of [[5, 2, 6], [6, 0, 4], [12, 3, 3], [33, 8, 2], [64, 16, 1], [16, 0, 3]]){
    const d = latticeDesc({ R, gap, n, align: true }), p = d.pitch;
    assert.ok((p & (p - 1)) === 0, `R ${R} gap ${gap}: pitch ${p}`);
    assert.equal(d.gap, p - R);
    assert.ok(d.gap >= gap && (p === R || p / 2 < R + gap), `R ${R} gap ${gap}: gap ${d.gap} is not the least`);
    assert.deepEqual(latticeDesc({ R, gap: d.gap, n, align: true }), d, 'aligning an aligned gap changes nothing');
    const w = buildLattice(d);
    assert.equal(w.blocks, n ** 3, `R ${R}: ${w.blocks} blocks for ${n ** 3} specimens`);
  }
  assert.deepEqual({ ...latticeDesc({ R: 13, align: true }), align: false }, latticeDesc({ R: 13 }), 'R 13 with gap 3 is aligned already');
});

test('placed in 3 stores and merged, the world is the one placed in 1', { timeout: 300000 }, () => {
  for (const over of [{ R: 11, n: [4, 3, 2], rotate: true }, { R: 20, n: 2, axes: 'traits' }]){
    const desc = latticeDesc(over), one = buildLattice(desc), three = buildLattice(desc, { parts: 3 });
    assert.deepEqual(Array.from(three.table), Array.from(one.table));
    const map = one.store.importKeys(three.store.snapshot().keys);
    assert.equal(map[three.root], one.root, JSON.stringify(over));
  }
});

test('the budget: the estimate is above the nodes built, and maxCube is the edge', { timeout: 300000 }, () => {
  // The worst ratios measured pruned (docs/lattice3d-log.md §7) are at the
  // smallest n: R = 5 turned at 4³ (0.236·R²), R = 28 at 4³ (0.274), R = 63
  // turned at 3³ (0.375), against the ramp's 0.265, 0.334 and 0.4.
  for (const over of [{ R: 5, n: 10 }, { R: 5, n: 8, gap: 0 }, { R: 5, n: 12, gap: 0, rotate: true }, { R: 6, n: 8, gap: 0 },
                      { R: 5, n: 4, rotate: true }, { R: 28, n: 4 }, { R: 63, n: 3, rotate: true }, { R: 6, n: 12 },
                      { R: 13, n: 6, rotate: true }, { R: 31, n: 4 }, { R: 63, n: 3 }, { R: 64, n: 3, axes: 'traits' }, { R: 12, n: 3, align: true }]){
    const desc = latticeDesc(over), w = buildLattice(desc);
    assert.ok(estimateNodes(desc) >= w.nodes, `${JSON.stringify(over)}: estimate ${estimateNodes(desc)} < ${w.nodes} nodes`);
  }
  for (const [R, over] of [[5], [16], [37], [64], [16, { gap: 64 }], [33, { align: true }]]){
    const m = maxCube(R, over);
    assert.ok(budgetOf(latticeDesc({ R, n: m, ...over })).ok, `R ${R}: ${m}³ refused`);
    if (m < LATTICE_LIMITS.n[1]) assert.ok(!budgetOf(latticeDesc({ R, n: m + 1, ...over })).ok, `R ${R}: ${m + 1}³ allowed`);
  }
  assert.equal(maxCube(5), 128, 'R = 5 reaches 128³');
  assert.match(budgetOf(latticeDesc({ R: 64, n: 25 })).reason, /nodes/);
  assert.match(budgetOf(latticeDesc({ R: 5, n: 128, gap: 64 })).reason, /voxels across/);
});

test('the per-R estimate never gives a lattice less room than the flat 0.4·R² did', () => {
  for (let R = LATTICE_LIMITS.R[0]; R <= LATTICE_LIMITS.R[1]; R++)
    for (const over of [{}, { gap: 0 }, { align: true }, { rotate: true }, { axes: 'traits' }, { align: true, rotate: true }])
      for (const n of [1, 7, 24, 64, 128]){
        const d = latticeDesc({ R, n, ...over }), flat = Math.ceil(specimensOf(d) * 0.4 * R * R) + NODES_SHARED;
        assert.ok(estimateNodes(d) <= flat, `R = ${R} ${JSON.stringify(over)} n = ${n}: ${estimateNodes(d)} > ${flat}`);
      }
  // And it reaches what it was made for: R = 6 … 8 at 128³ when aligned.
  for (const R of [6, 7, 8]) assert.equal(maxCube(R, { align: true }), 128, `R = ${R} aligned`);
  assert.equal(maxCube(13), 128, 'R = 13: its default pitch is 16');
});

/* Bound 2's premise, on worlds with repeats built by hand (pass B with
   picks of our own, U recipes over thousands of cells, since a real
   lattice only repeats past 2^18 recipes): with B dividing the pitch,
   every placement is one block, two cells with the same recipe and turn
   get the same node, and the pruned world is within distinct·per +
   upperTree, without NODES_SHARED (at these sizes that alone would cover
   everything). With a pitch that B doesn't divide, a specimen straddles
   blocks and bound 2 is off. */
test('the estimate by repeats: one block a specimen, the same node for the same recipe and turn', { timeout: 120000 }, () => {
  for (const [over, U] of [[{ R: 6, n: 24 }, 1000], [{ R: 6, n: 24, rotate: true }, 100], [{ R: 12, n: 12, align: true, rotate: true }, 20]]){
    const desc = latticeDesc(over), layout = latticeLayout(desc), N = layout.cells.length, what = JSON.stringify(over);
    assert.ok(oneBlock(desc), what);
    const picked = Array.from({ length: N }, (_, c) => (c * 7) % U), store = createStore();
    const { blocks } = placeRange(desc, cellJobs(layout, picked, layout.cells.map((_, c) => c)), store);
    assert.equal(blocks.length, N, `${what}: one block a specimen`);
    const seen = new Map();
    blocks.forEach((b, c) => {
      const key = `${picked[c]}:${layout.cells[c].rot}`;
      if (seen.has(key)) assert.equal(b.node, seen.get(key), `${what}: cell ${c}`); else seen.set(key, b.node);
    });
    assert.ok(seen.size < N / 2, `${what}: ${seen.size} different of ${N}, too few repeats to test`);
    const world = pruneWorld(store, store.graft(EMPTY, desc.D, Math.log2(desc.B), blocks));
    const bound = seen.size * nodesPerSpecimen(desc.R) + upperTree(desc);
    assert.ok(world.store.size <= bound, `${what}: ${world.store.size} nodes, bound ${bound}`);
  }
  assert.equal(distinctOf(latticeDesc({ R: 6, n: 128 })), RECIPE_CAP);
  assert.equal(distinctOf(latticeDesc({ R: 6, n: 128, rotate: true })), 128 ** 3, 'turned: the cap times 24 is past N');
  assert.equal(distinctOf(latticeDesc({ R: 6, n: 128, axes: 'traits' })), 128 ** 3);
  const unaligned = latticeDesc({ R: 6, n: 4, gap: 3 }), layout = latticeLayout(unaligned);
  assert.ok(!oneBlock(unaligned));
  const { blocks } = placeRange(unaligned, cellJobs(layout, layout.cells.map(() => 0), layout.cells.map((_, c) => c)), createStore());
  assert.ok(blocks.length > layout.cells.length, 'pitch 9 against blocks of 8: specimens straddle');
  assert.equal(estimateNodes(latticeDesc({ R: 6, n: 128, gap: 3 })), Math.ceil(128 ** 3 * nodesPerSpecimen(6)) + NODES_SHARED, 'bound 1 alone');
});

test('the permalink round trip', () => {
  for (const over of [{}, { R: 7, n: [3, 9, 2], gap: 0, rotate: true, axes: 'traits' }, { R: 64, n: 1 }, { R: 60, gap: 15, n: 2, align: true }, { R: 5, n: [128, 1, 2] }]){
    const d = latticeDesc({ ...over, seed: 5 }), back = latticeFromParam(latticeParam(d), 5);
    assert.deepEqual(back, d);
    assert.deepEqual(latticeLayout(back), latticeLayout(d));
  }
  assert.equal(latticeFromParam('9,2,2,2').gap, 2, 'a missing gap is the default');
  assert.equal(latticeFromParam('11,6,5,4,3,1,random').align, false, 'a link from before align');
  assert.equal(latticeFromParam('60,2,2,2,15,0,random,1').gap, 68, 'an aligned gap past 64 reads back');
});
