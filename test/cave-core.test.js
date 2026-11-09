/* cave-core.js against its own rules, evaluated the slow way
   (docs/caves-plan.md, decision 6). The oracle is voxelKind: one voxel
   from the column's top, the cave field over the voxel's full grid-cell
   list and the pools' boxes, with no pyramid, no inheritance and no
   candidate lists. So every shortcut the builder takes is held to it:
   - the world, voxel for voxel, against a dense stamp at D = 8 (a small
     grid, G = 48, so 256³ holds two dozen chambers, pools, mouths and
     worms);
   - THE CAP: the cave field from a point's grid-cell list equals the
     field from every primitive in the world, at random points and on
     the walls;
   - the shortcuts change nothing: the fast build and the plain one give
     the same root in one store, and so does the parts build (64 columns,
     grafted), so the workers' world is buildCaves';
   - deeper worlds at sampled points, weighted to the walls;
   - POOLS: every pool voxel's four sides and its bottom are solid, so
     water and lava meet air only at their flat tops;
   - the colour field names what the oracle names: water or lava in a
     pool, the sea's blue in the sea;
   - the descriptor's checks, and a plan is its descriptor;
   - the labels (docs/multidag-attributes.md §8 E1): caveLabelCell's every
     claim, stamped densely at D = 8, against voxelLabel voxel for voxel,
     fast and plain, and its masked form on every occupied voxel. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createCounts, prune } from '../dag-core.js';
import { rgb8 } from '../attr-core.js';
import { caveDesc, cavePlan, caveInfo, caveFieldAt, voxelKind, buildCaves, cavePartsOf, buildCavePart, mergeCavePart,
         assembleCaves, buildCavesInParts, caveColour, caveLabelCell, voxelLabel, heightsOf, AIR, CAVE_LABELS } from '../cave-core.js';

const rng = seed => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

test('the world against a dense stamp of the rules (D = 8, G = 48)', () => {
  const desc = caveDesc({ D: 8, G: 48, seed: 7 }), w = buildCaves(desc), S = 256, plan = w.plan;
  const info = caveInfo(plan);
  assert.ok(info.chambers >= 15 && info.pools >= 1 && info.mouths >= 1 && info.worms >= 5, `a thin world: ${JSON.stringify(info)}`);
  const occ = w.store.expand(w.root, desc.D);
  let bad = 0, solid = 0;
  const kinds = { rock: 0, sea: 0, pool: 0, air: 0 };
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++){
    const k = voxelKind(plan, x, y, z);
    kinds[k]++;
    const want = k === 'air' ? 0 : 1;
    if (occ[x + S * (y + S * z)] !== want && bad++ < 5) console.log('mismatch', x, y, z, k);
    solid += want;
  }
  assert.equal(bad, 0);
  assert.equal(createCounts(w.store).of(w.root), solid);
  assert.ok(kinds.pool > 0 && kinds.sea > 0 && kinds.rock > 0, JSON.stringify(kinds));
});

test('THE CAP: a grid cell\'s list gives the field every primitive gives', () => {
  for (const desc of [caveDesc({ D: 8, G: 48, seed: 7 }), caveDesc({ D: 10, seed: 1 })]){
    const plan = cavePlan(desc), r = rng(7), S = plan.S, pts = [];
    for (let i = 0; i < 4000; i++) pts.push([r() * S, r() * S, r() * S]);
    // on and near the primitives, where a missing one would show
    for (let o = 0; o < plan.prim.length; o += 10) for (let i = 0; i < 4; i++){
      const t = r(), p = plan.prim[o] === 0 ? [1, 2, 3].map(a => plan.prim[o + a] + plan.prim[o + 3 + a] * (2 * r() - 1))
                                             : [1, 2, 3].map(a => plan.prim[o + a] + (plan.prim[o + 3 + a] - plan.prim[o + a]) * t + 12 * (2 * r() - 1));
      pts.push(p);
    }
    let bad = 0;
    for (const [x, y, z] of pts) if (caveFieldAt(plan, x, y, z) !== caveFieldAt(plan, x, y, z, { all: true })) bad++;
    assert.equal(bad, 0, `D = ${desc.D}: ${bad} of ${pts.length} points`);
  }
});

test('the shortcuts change nothing: fast, plain and parts builds give one root', () => {
  const desc = caveDesc({ D: 9, G: 64, seed: 1 }), store = createStore();
  const fast = buildCaves(desc, { store }).root, plain = buildCaves(desc, { store, fast: false }).root;
  assert.equal(fast, plain);
  const blocks = [];
  for (const job of cavePartsOf(desc).jobs){
    const part = buildCavePart(desc, job);
    mergeCavePart(store, blocks, { keys: part.store.snapshot().keys, blocks: part.blocks });
  }
  assert.equal(cavePartsOf(desc).jobs.length, 64);
  assert.equal(assembleCaves(store, desc, blocks), fast);
  // and pruned, as the assembler sends it, the count Node pins for the page
  const p = buildCavesInParts(desc), q = prune(store.snapshot().keys, [fast]);
  assert.equal(p.keys.length, q.keys.length);
});

test('ids children-first in the parts build', () => {
  const { keys } = buildCavesInParts(caveDesc({ D: 9, G: 64, seed: 3 }));
  for (let i = 0; i < keys.length / 9; i++) for (let o = 1; o <= 8; o++) assert.ok(keys[9 * i + o] < i + 2, `node ${i}`);
});

test('the default grid at D = 10, sampled on the walls', () => {
  const desc = caveDesc({ D: 10, seed: 1 }), w = buildCaves(desc), plan = w.plan, S = plan.S, r = rng(11), pts = [];
  for (let i = 0; i < 20000; i++) pts.push([r() * S, r() * S, r() * S].map(Math.floor));
  for (const ch of plan.chambers) for (let i = 0; i < 300; i++){
    const b = ch.blobs[i & 1], u = 2 * r() - 1, th = 2 * Math.PI * r(), s = Math.sqrt(1 - u * u), f = 0.85 + 0.3 * r();
    pts.push([b[0] + f * b[3] * s * Math.cos(th), b[1] + f * b[4] * u, b[2] + f * b[5] * s * Math.sin(th)].map(Math.floor));
  }
  for (const e of plan.edges) for (let i = 0; i < 100; i++){
    const s = Math.floor(r() * (e.pts.length - 1)), t = r(), p = e.pts[s], q = e.pts[s + 1];
    pts.push([0, 1, 2].map(d => Math.floor(p[d] + (q[d] - p[d]) * t + (e.rad + 6) * (2 * r() - 1))));
  }
  for (const wm of plan.worms) for (const [p, q, rad] of wm.segs){
    const t = r();
    pts.push([0, 1, 2].map(d => Math.floor(p[d] + (q[d] - p[d]) * t + (rad + 6) * (2 * r() - 1))));
  }
  let bad = 0, n = 0;
  for (const [x, y, z] of pts){
    if (x < 0 || y < 0 || z < 0 || x >= S || y >= S || z >= S) continue;
    n++;
    if (w.store.query(w.root, desc.D, x, y, z) !== (voxelKind(plan, x, y, z) === 'air' ? 0 : 1)) bad++;
  }
  assert.equal(bad, 0, `${bad} of ${n}`);
  // and the start view is in a chamber, in the open
  const v = caveInfo(plan).view;
  assert.ok(v, 'no start chamber');
  assert.equal(voxelKind(plan, ...v.eye.map(Math.floor)), 'air');
});

test('POOLS: water and lava meet air only at their flat tops', () => {
  for (const desc of [caveDesc({ D: 9, G: 64, seed: 15 }), caveDesc({ D: 10, seed: 2 })]){
    const plan = cavePlan(desc), w = buildCaves(desc), S = plan.S, pools = plan.chambers.filter(c => c.pool);
    assert.ok(pools.length > 0, 'no pools');
    let voxels = 0, lava = 0, open = 0;
    const solid = (x, y, z) => x < 0 || z < 0 || x >= S || z >= S || y < 0 || w.store.query(w.root, desc.D, x, y, z) === 1;
    for (const ch of pools){
      const [lo, hi] = ch.box;
      for (let z = Math.max(0, lo[2]); z <= Math.min(S - 1, hi[2]); z++) for (let y = Math.max(0, lo[1]); y <= ch.pool.level; y++)
        for (let x = Math.max(0, lo[0]); x <= Math.min(S - 1, hi[0]); x++){
          if (voxelKind(plan, x, y, z) !== 'pool') continue;
          voxels++; if (ch.pool.lava) lava++;
          for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]]) if (!solid(x + dx, y + dy, z + dz)) open++;
        }
    }
    assert.ok(voxels > 0, 'no pool voxels');
    assert.equal(open, 0, `D = ${desc.D}: ${open} pool faces open to air (${voxels} pool voxels)`);
    if (desc.D === 9) assert.ok(lava > 0, 'no lava at D = 9');
  }
});

test('the colour field names what the rules name', () => {
  const desc = caveDesc({ D: 9, G: 64, seed: 15 }), plan = cavePlan(desc), colour = caveColour(desc, rgb8), S = plan.S;
  const SEA = rgb8(36, 84, 140), r = rng(5);
  const isLava = c => (c & 255) === 235, isWater = c => (c & 255) === 40 && (c >> 16 & 255) === 170;
  let pools = 0;
  for (const ch of plan.chambers.filter(c => c.pool)){
    const [lo] = ch.box;
    for (let i = 0; i < 4000; i++){
      const x = Math.floor(lo[0] + r() * (ch.box[1][0] - lo[0])), y = Math.floor(lo[1] + r() * (ch.pool.level - lo[1] + 1)), z = Math.floor(lo[2] + r() * (ch.box[1][2] - lo[2]));
      if (x < 0 || z < 0 || x >= S || z >= S) continue;
      const k = voxelKind(plan, x, y, z), c = colour(x + 0.5, y + 0.5, z + 0.5);
      if (k === 'pool'){ pools++; assert.ok(ch.pool.lava ? isLava(c) : isWater(c), `pool voxel ${x},${y},${z}`); }
      if (k === 'rock') assert.ok(!isLava(c) && !isWater(c), `rock coloured as a pool at ${x},${y},${z}`);
    }
  }
  assert.ok(pools > 0);
  for (let i = 0; i < 4000; i++){
    const x = Math.floor(r() * S), y = Math.floor(r() * (plan.seaY + 1)), z = Math.floor(r() * S);
    if (voxelKind(plan, x, y, z) === 'sea') assert.equal(colour(x + 0.5, y + 0.5, z + 0.5), SEA);
  }
});

test('the descriptor', () => {
  assert.deepEqual(caveDesc(), { kind: 'caves', D: 12, seed: 1, G: 192 });
  assert.throws(() => caveDesc({ D: 13 }), /D must be 8 to 12/);
  assert.throws(() => caveDesc({ seed: 0 }), /seed/);
  assert.throws(() => caveDesc({ G: 8 }), /G must be/);
  // a plan is its descriptor: two seeds differ, one seed twice agrees
  const a = caveInfo(cavePlan(caveDesc({ D: 10, seed: 1 }))), b = caveInfo(cavePlan(caveDesc({ D: 10, seed: 2 })));
  const a2 = caveInfo(cavePlan(caveDesc({ D: 10, seed: 1 })));
  delete a.planMs; delete b.planMs; delete a2.planMs;
  assert.notDeepEqual(a, b);
  assert.deepEqual(a, a2);
});

/* Every answer a classifier gives, stamped over its cell's voxels inside
   the window [lo, hi) (the world, by default): a uniform claim at level k
   is held to every voxel of it the window holds, so a term that says
   "all" too early shows as a wrong voxel. Cells outside the window aren't
   asked, which costs their children inheritance and nothing else. */
function stampLabels(D, cell, lo = [0, 0, 0], hi = [2 ** D, 2 ** D, 2 ** D]){
  const n = hi.map((v, a) => v - lo[a]), out = new Uint8Array(n[0] * n[1] * n[2]);
  const rec = (k, X, Y, Z) => {
    const s = 2 ** k, a = [X * s, Y * s, Z * s];
    if (a.some((v, i) => v + s <= lo[i] || v >= hi[i])) return;
    const v = cell(k, X, Y, Z);
    if (v === -1){
      if (k === 0) throw new Error(`undecided voxel ${X} ${Y} ${Z}`);
      for (let o = 0; o < 8; o++) rec(k - 1, 2 * X + (o & 1), 2 * Y + (o >> 1 & 1), 2 * Z + (o >> 2));
      return;
    }
    const b = a.map((v, i) => Math.max(v, lo[i]) - lo[i]), e = a.map((v, i) => Math.min(v + s, hi[i]) - lo[i]);
    for (let z = b[2]; z < e[2]; z++) for (let y = b[1]; y < e[1]; y++) out.fill(v, b[0] + n[0] * (y + n[1] * z), e[0] + n[0] * (y + n[1] * z));
  };
  rec(D, 0, 0, 0);
  return out;
}
const labelsIn = (plan, lo, hi) => {
  const n = hi.map((v, a) => v - lo[a]), out = new Uint8Array(n[0] * n[1] * n[2]);
  for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++)
    out[x + n[0] * (y + n[1] * z)] = voxelLabel(plan, lo[0] + x, lo[1] + y, lo[2] + z);
  return out;
};
const wrong = (got, want, onlyOccupied = false) => {
  let bad = 0;
  for (let i = 0; i < got.length; i++) if ((!onlyOccupied || want[i] !== AIR) && got[i] !== want[i]) bad++;
  return bad;
};

test('the labels against voxelLabel: D = 8 whole, and every pool of a D = 10 world with lava', () => {
  // D = 8 has no lava in any seed tried (40 of them): lava wants a chamber
  // below lavaY, and at S = 256 that's a band 20 voxels deep.
  const desc = caveDesc({ D: 8, G: 48, seed: 7 }), plan = cavePlan(desc), S = 256, hts = heightsOf(plan, 0, 0, S);
  const want = labelsIn(plan, [0, 0, 0], [S, S, S]), seen = new Array(CAVE_LABELS.length).fill(0);
  for (const L of want) seen[L]++;
  assert.ok(seen.slice(0, 4).every(n => n > 0), `air, rock, sea and water occur: ${seen}`);
  for (const fast of [true, false]) assert.equal(wrong(stampLabels(desc.D, caveLabelCell(plan, hts, { fast })), want), 0, `fast: ${fast}`);
  assert.equal(wrong(stampLabels(desc.D, caveLabelCell(plan, hts, { masked: true })), want, true), 0, 'masked, on occupied voxels');

  // D = 10, seed 9: six pools, one of them lava. Each pool's box, grown by 4.
  const d10 = caveDesc({ D: 10, seed: 9 }), p10 = cavePlan(d10), h10 = heightsOf(p10, 0, 0, p10.S), kinds = new Set();
  const pools = p10.chambers.filter(c => c.pool);
  assert.ok(pools.some(c => c.pool.lava) && pools.some(c => !c.pool.lava), 'water and lava pools');
  for (const ch of pools){
    const lo = ch.box[0].map(v => Math.max(0, v - 4)), hi = ch.box[1].map(v => Math.min(p10.S, v + 5)), w = labelsIn(p10, lo, hi);
    for (const L of w) kinds.add(L);
    for (const masked of [false, true])
      assert.equal(wrong(stampLabels(d10.D, caveLabelCell(p10, h10, { masked }), lo, hi), w, masked), 0, `pool at ${ch.c}, masked: ${masked}`);
  }
  assert.ok(kinds.has(4) && kinds.has(3), `lava and water voxels in the windows: ${[...kinds]}`);
});
