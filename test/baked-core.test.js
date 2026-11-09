/* The baked field (baked-core.js, docs/glb-colour-plan.md step 2) against
   plain answers.

   The oracle shares nothing with the walk:
     - ranks come from a Morton decode of every index in turn (bit 3l + a of
       i is axis a's bit l), so a voxel's word is the k-th skin voxel met;
     - a cell's sum and count come from a dense pyramid built with shifts
       over raster arrays;
     - the fallback climbs that pyramid, cell by cell.
   Every sum is of integers, exact in a double, so means must be equal, not
   close: the test compares with ===.

   The oracle and the worlds are in ./baked-worlds.js, shared with
   job-core.test.js.

   Then the two places the field meets the job:
     - on a hollow world (the skin is the shape), cellAttr's walk with
       meanDepth ≥ lod is exact, so it must give the words the exact mean
       gives. The walk is asked of the field without its `mean`, since
       cellAttr asks `mean` when it's there (step 3);
     - expandChunk with the field as its colour (step 3: cellAttr asks
       `mean`), on a solid shape whose skin is what can show plus some
       inside: every record's word, main and seam tail, at every lod and
       under every lod rule, is the oracle's mean quantized once. At lod 0 a
       main record is a voxel of the skin, with its own word. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createStore, createCounts, storeView, EMPTY } from '../dag-core.js';
import { expandChunk, nodeAt, cellAttr, mortonXYZ, cellOf, LOD_RULES } from '../chunk-core.js';
import { attrOf8 } from '../attr-core.js';
import { createBaked, BLOCK } from '../baked-core.js';
import { worldSnapshot, createJobRunner } from '../stream-core.js';
import { colourOf } from '../colours.js';
import { mulberry, mortonDecode, bakeDense, pyramid, oracleMean, solidBaked } from './baked-worlds.js';

/* A shell with specks: a sphere's shell (corner blocks of side R/4 stay
   empty, so a level-0 climb of 6 at D = 8 reaches the world mean), a solid
   ball inside one octant (coarse cells full of skin), random specks inside
   the sphere. */
function shellWorld(D, seed){
  const R = 2 ** D, rand = mulberry(seed), occ = new Uint8Array(R ** 3), c = R / 2, r0 = 0.39 * R, r1 = r0 - 2.5;
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c, z + 0.5 - c), b = Math.hypot(x + 0.5 - 0.6 * R, y + 0.5 - 0.35 * R, z + 0.5 - 0.62 * R);
    if ((d <= r0 && d >= r1) || b < 0.08 * R || (d < r0 && rand() < 0.002)) occ[x + R * (y + R * z)] = 1;
  }
  return occ;
}

const near = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

function checkEveryCell(B, occ, D, seed, climb){
  const R = 2 ** D, store = createStore(), skin = store.fromDense(occ, R).root;
  const { words, at } = bakeDense(occ, D, seed), pyr = pyramid(occ, at, D);
  const field = B(store, skin, D, words, climb === undefined ? {} : { climb });
  const cl = climb ?? 6, out = new Float64Array(3), how = { own: 0, climbed: 0, world: 0 }, how0 = { own: 0, climbed: 0, world: 0 };
  let bad = 0;
  for (let l = 0; l <= D; l++){
    const n = 2 ** (D - l);
    for (let Z = 0; Z < n; Z++) for (let Y = 0; Y < n; Y++) for (let X = 0; X < n; X++){
      const want = oracleMean(occ, at, pyr, D, cl, l, X, Y, Z);
      how[want[3]]++; if (l === 0) how0[want[3]]++;
      // Any point of the cell names it; try a corner and an inner point.
      const s = 2 ** l, px = X * s + (l ? (X * 7 + 3) % s : 0.5);
      field.mean(l, px, Y * s, Z * s + s - 0.25, out);
      if (!near(out, want) && bad++ < 5) assert.fail(`D = ${D}, level ${l}, cell ${X},${Y},${Z}: ${[...out]} against ${want}`);
      if (l === 0){
        const v = X + R * (Y + R * Z), w = field(X + 0.5, Y + 0.5, Z + 0.5);
        const exp = occ[v] ? at[v] & 0xffffff : Math.round(want[0]) | Math.round(want[1]) << 8 | Math.round(want[2]) << 16;
        if (w !== exp && bad++ < 5) assert.fail(`D = ${D}, voxel ${X},${Y},${Z}: field ${w.toString(16)} against ${exp.toString(16)}`);
        const rk = field.rank(X, Y, Z);
        if (occ[v] ? words[rk] !== at[v] : rk !== -1) assert.fail(`D = ${D}, voxel ${X},${Y},${Z}: rank ${rk}`);
      }
    }
  }
  assert.equal(bad, 0);
  return { field, how, how0, store, skin, words };
}

test('every voxel and every cell at D = 8 against the dense oracle (climb 6)', () => {
  const { field, how, how0 } = checkEveryCell(createBaked, shellWorld(8, 1), 8, 2);
  // Every kind of answer happened, and no mean read more than 126 words.
  assert.ok(how.own > 0 && how.climbed > 0 && how.world > 0, JSON.stringify(how));
  assert.ok(field.stats.maxScan <= 2 * (BLOCK - 1), `a mean scanned ${field.stats.maxScan} words`);
  // field() at a voxel with no skin falls back too, so the level-0 cells
  // count twice: once for the mean, once for the lookup.
  assert.equal(field.stats.climbed, how.climbed + how0.climbed);
  assert.equal(field.stats.world, how.world + how0.world);
});

function smallWorlds(B){
  const D = 5, R = 32, rand = mulberry(9);
  const noise = Uint8Array.from({ length: R ** 3 }, () => rand() < 0.3 ? 1 : 0);
  const one = new Uint8Array(R ** 3); one[5 + R * (17 + R * 30)] = 1;
  const full = new Uint8Array(R ** 3).fill(1), empty = new Uint8Array(R ** 3);
  for (const [name, occ] of [['noise', noise], ['one', one], ['full', full], ['empty', empty]])
    for (const climb of [undefined, 0, 2]){
      const { how } = checkEveryCell(B, occ, D, 3, climb);
      if (name === 'one' && climb === 0) assert.ok(how.world > 0);
    }
}
test('smaller worlds: noise, a single voxel, full, empty, and climb 0 and 2', () => smallWorlds(createBaked));

function ranges(B){
  const D = 6, R = 64, rand = mulberry(4), occ = Uint8Array.from({ length: R ** 3 }, () => rand() < 0.5 ? 1 : 0);
  const store = createStore(), skin = store.fromDense(occ, R).root, { words } = bakeDense(occ, D, 5);
  const field = B(store, skin, D, words), N = words.length, out = new Float64Array(3);
  const edges = [0, 1, 63, 64, 65, 127, 128, 129, N - 65, N - 64, N - 1, N];
  const pairs = [];
  for (const a of edges) for (const b of edges) if (a <= b) pairs.push([a, b]);
  for (let i = 0; i < 3000; i++){ const a = rand() * N | 0, b = a + (rand() * (rand() < 0.5 ? 200 : N - a) | 0); pairs.push([a, Math.min(b, N)]); }
  for (const [a, b] of pairs){
    out.fill(0); field.sumRange(a, b, out);
    let r = 0, g = 0, bl = 0;
    for (let i = a; i < b; i++){ r += words[i] & 255; g += words[i] >> 8 & 255; bl += words[i] >> 16 & 255; }
    assert.deepEqual([...out], [r, g, bl], `[${a}, ${b})`);
  }
  // A cell's range: it starts at the number of skin voxels before the
  // cell's first Morton index, and holds the cell's skin voxels, which are
  // the next 8^l Morton indices (a cell is a run of them).
  const before = new Uint32Array(R ** 3 + 1);
  for (let i = 0; i < R ** 3; i++){ const [x, y, z] = mortonDecode(i, D); before[i + 1] = before[i] + occ[x + R * (y + R * z)]; }
  for (let l = 0; l <= D; l++){
    const n = 2 ** (D - l);
    for (let t = 0; t < 40; t++){
      const X = rand() * n | 0, Y = rand() * n | 0, Z = rand() * n | 0, rg = field.range(l, X, Y, Z);
      let i0 = 0;
      for (let k = 0; k < D - l; k++) i0 |= ((X >> k & 1) | (Y >> k & 1) << 1 | (Z >> k & 1) << 2) << 3 * (k + l);
      const n0 = before[i0 + 8 ** l] - before[i0];
      if (!n0) assert.equal(rg, null, `level ${l} cell ${X},${Y},${Z}`);
      else assert.deepEqual(rg, [before[i0], n0], `level ${l} cell ${X},${Y},${Z}`);
    }
  }
}
test('rank ranges: sumRange against a brute force on random ranges, block edges included', () => ranges(createBaked));

function views(B){
  const D = 6, occ = shellWorld(D, 7), store = createStore(), skin = store.fromDense(occ, 2 ** D).root, { words } = bakeDense(occ, D, 8);
  const a = B(store, skin, D, words), b = B(storeView(store.snapshot()), skin, D, words);
  const oa = new Float64Array(3), ob = new Float64Array(3);
  for (let l = 0; l <= D; l++){
    const n = 2 ** (D - l), s = 2 ** l;
    for (let Z = 0; Z < n; Z++) for (let Y = 0; Y < n; Y++) for (let X = 0; X < n; X++){
      a.mean(l, X * s, Y * s, Z * s, oa); b.mean(l, X * s, Y * s, Z * s, ob);
      if (!near(oa, ob)) assert.fail(`level ${l}, ${X},${Y},${Z}`);
    }
  }
}
test('a storeView of the snapshot answers as the store does (the workers\' view)', () => views(createBaked));

function hollow(B){
  // The skin is the shape, so the walk's count-weighted mean of lod-0
  // lookups is the mean of the cell's skin, as `mean` computes it.
  const D = 7, occ = shellWorld(D, 11), store = createStore(), root = store.fromDense(occ, 2 ** D).root, { words } = bakeDense(occ, D, 12);
  const counts = createCounts(store), field = B(store, root, D, words, { counts }), out = new Float64Array(3);
  // The field without its `mean`, so cellAttr walks it.
  const plain = (x, y, z) => field(x, y, z);
  let cells = 0;
  for (let lod = 0; lod <= 3; lod++){
    const n = 2 ** (D - lod), s = 2 ** lod;
    for (let Z = 0; Z < n; Z++) for (let Y = 0; Y < n; Y++) for (let X = 0; X < n; X++){
      const id = nodeAt(store, root, D, lod, X, Y, Z);
      if (id === EMPTY) continue;
      cells++;
      for (const md of new Set([lod, 3])){
        const walk = cellAttr(store, counts, plain, id, lod, md, X * s, Y * s, Z * s);
        const m = field.mean(lod, X * s, Y * s, Z * s, out), exact = attrOf8(m[0], m[1], m[2]);
        if (walk !== exact) assert.fail(`lod ${lod}, meanDepth ${md}, cell ${X},${Y},${Z}: walk ${walk.toString(16)}, mean ${exact.toString(16)}`);
      }
    }
  }
  assert.ok(cells > 1000);
  assert.equal(field.stats.climbed + field.stats.world, 0, 'a cell of the shape is a cell of the skin');
}
test('hollow: cellAttr\'s walk with meanDepth ≥ lod gives the exact mean\'s words', () => hollow(createBaked));

/* The path memo (descend keeps the last walk's path). The sweeps above ask in
   raster order, a level at a time; a job asks in its own order. Here the
   order is everything a memo can trip on: queries in a random order at random
   levels; short random walks between neighbouring cells, so the shared prefix
   is deep and changes level by level; a voxel then the coarse cells holding
   it, and back down; and every skin voxel in Morton order, which is what the
   memo is for. Every answer is held to the oracle, with ===.

   The Morton sweep also holds the memo's point: a skin voxel's walk reads D
   children without it, and about 8/7 of one with it (a voxel shares all but
   the last level with the one before, seven times in eight; 1.22–1.30
   measured, the shell's gaps costing the rest). Each voxel is asked twice,
   mean then rank, and the second reads nothing. The bound is 2 a voxel,
   which a memo that's off (correct, only slow: 2·D) fails at any D ≥ 2.

   Bits at D and above: the walk never read them, so a point a world's side
   away is its own wrap, as before the memo. cellAttr never asks there. */
function memo(B, D = 6){
  const R = 2 ** D, rand = mulberry(17), occ = shellWorld(D, 5), store = createStore(), skin = store.fromDense(occ, R).root;
  const { words, at } = bakeDense(occ, D, 6), pyr = pyramid(occ, at, D), field = B(store, skin, D, words), out = new Float64Array(3);
  const ask = (l, X, Y, Z, what) => {
    const s = 2 ** l, want = oracleMean(occ, at, pyr, D, 6, l, X, Y, Z);
    field.mean(l, X * s + rand() * s, Y * s + rand() * s, Z * s + rand() * s, out);
    if (!near(out, want)) assert.fail(`${what}: D = ${D}, level ${l}, cell ${X},${Y},${Z}: ${[...out]} against ${want}`);
    if (l === 0){
      const v = X + R * (Y + R * Z), rk = field.rank(X, Y, Z);
      if (occ[v] ? words[rk] !== at[v] : rk !== -1) assert.fail(`${what}: D = ${D}, voxel ${X},${Y},${Z}: rank ${rk}`);
    }
  };
  const cell = l => { const n = 2 ** (D - l); return [rand() * n | 0, rand() * n | 0, rand() * n | 0]; };
  for (let i = 0; i < 20000; i++){ const l = rand() * (D + 1) | 0; ask(l, ...cell(l), 'random'); }
  for (let w = 0; w < 400; w++){
    let [x, y, z] = cell(0);
    for (let i = 0; i < 40; i++){
      const a = rand() * 3 | 0, d = rand() < 0.5 ? -1 : 1, p = [x, y, z];
      p[a] = Math.min(R - 1, Math.max(0, p[a] + d)); [x, y, z] = p;
      const l = rand() < 0.7 ? 0 : rand() * (D + 1) | 0;
      ask(l, x >> l, y >> l, z >> l, 'walk');
    }
  }
  for (let i = 0; i < 300; i++){
    const [x, y, z] = cell(0);
    for (let l = 0; l <= D; l++) ask(l, x >> l, y >> l, z >> l, 'up');
    for (let l = D; l >= 0; l--) ask(l, x >> l, y >> l, z >> l, 'down');
  }
  for (let i = 0; i < 2000; i++){
    const [x, y, z] = cell(0), k = 1 + (rand() * 3 | 0);
    assert.equal(field.rank(x + k * R, y, z + R), field.rank(x, y, z), `wrap at ${x},${y},${z}`);
  }
  const before = field.stats.steps;
  let n = 0;
  for (let i = 0; i < R ** 3; i++){
    const [x, y, z] = mortonDecode(i, D);
    if (!occ[x + R * (y + R * z)]) continue;
    n++; ask(0, x, y, z, 'morton');
  }
  // ask() reads twice a voxel, mean then rank, and the second is free.
  const per = (field.stats.steps - before) / n;
  assert.ok(per <= 2, `D = ${D}: a skin voxel in Morton order read ${per.toFixed(2)} children (${2 * D} without the memo, for the mean and the rank)`);
  return per;
}
test('the path memo: random order, walks, up and down, the wrap, and Morton order\'s cost', t => {
  for (const D of [4, 6, 8]) t.diagnostic(`D = ${D}: ${memo(createBaked, D).toFixed(3)} children a skin voxel in Morton order`);
});

/* expandChunk with the baked field as its colour, every chunk at lods
   0..maxLod, against the oracle: each record's word is attrOf8 of the
   oracle's mean of its cell (own skin, a climb within the chunk, or the
   world's), quantized once. `rules` are tried at coarse lods ('adaptive',
   the streamer's, always). Returns how each kind of answer fell, main and
   tail, per lod. */
function solidLods(B, w, maxLod, rules = ['adaptive']){
  const { D, R, skinOcc, store, root, skin, words, at } = w;
  assert.equal(store.union(root, skin), root, 'the skin lies inside the shape');
  const pyr = pyramid(skinOcc, at, D), counts = createCounts(store), field = B(store, skin, D, words, { counts });
  const tally = [];
  for (let lod = 0; lod <= maxLod; lod++){
    const n = 2 ** Math.max(0, D - lod - 6), cs = 2 ** lod;
    for (const lodRule of lod ? rules : ['any']){
      const t = { lod, lodRule, main: { own: 0, climbed: 0, world: 0 }, tail: { own: 0, climbed: 0, world: 0 } };
      for (let cz = 0; cz < n; cz++) for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++){
        const c = expandChunk(store, root, D, { lod, cx, cy, cz }, { counts, lodRule, seams: true, colour: field });
        for (let i = 0; i < c.records.length; i++){
          const [x0, y0, z0] = mortonXYZ(cellOf(c.records[i])), X = 64 * cx + x0, Y = 64 * cy + y0, Z = 64 * cz + z0;
          // A shown voxel always has its own word.
          if (lod === 0 && i < c.count && !skinOcc[X + R * (Y + R * Z)]) assert.fail(`shown voxel ${X},${Y},${Z} isn't in the skin`);
          const m = oracleMean(skinOcc, at, pyr, D, 6, lod, X, Y, Z), exp = attrOf8(m[0], m[1], m[2]);
          t[i < c.count ? 'main' : 'tail'][m[3]]++;
          if (c.attrs[i] !== exp) assert.fail(`lod ${lod} ${lodRule}, chunk ${cx},${cy},${cz} record ${i} (cell ${X},${Y},${Z}, ${m[3]}): ${c.attrs[i].toString(16)} against ${exp.toString(16)}`);
        }
      }
      if (lod === 0) assert.equal(t.main.climbed + t.main.world, 0, 'a shown voxel fell back');
      tally.push(t);
    }
  }
  return { tally, field };
}
function solidTail(B){
  // D = 7, lods 0 and 1: what the mutants run.
  const { tally, field } = solidLods(B, solidBaked(7, 21), 1);
  const [t0] = tally;
  assert.ok(t0.main.own > 10000 && t0.tail.own + t0.tail.climbed > 100, JSON.stringify(t0));
  assert.ok(t0.tail.climbed > 0 && field.stats.climbed > 0, 'the tail\'s inside voxels climbed');
}
test('solid shape, skin = what can show plus some inside: expandChunk\'s words at lods 0 and 1, seam tail included', () => solidTail(createBaked));

test('expandChunk\'s words at every lod of a D = 8 solid world, under every lod rule, against the oracle', t => {
  const { tally } = solidLods(createBaked, solidBaked(8, 31), 2, LOD_RULES);
  for (const r of tally) t.diagnostic(`lod ${r.lod} ${r.lodRule}: main ${JSON.stringify(r.main)}, tail ${JSON.stringify(r.tail)}`);
  const sum = (k, h) => tally.reduce((a, r) => a + r[k][h], 0);
  // Every kind of answer happened somewhere: coarse cells of their own skin,
  // a tail that climbed, and coarse main records with no skin of their own
  // (thick insides a rule exposes).
  assert.ok(tally.filter(r => r.lod > 0).every(r => r.main.own > 0), 'coarse cells with skin');
  assert.ok(sum('tail', 'climbed') > 0 && sum('main', 'climbed') > 0, `climbs: main ${sum('main', 'climbed')}, tail ${sum('tail', 'climbed')}`);
});

/* Step 5: the baked field as a worker gets it. The snapshot carries
   { kind: 'baked', skin, words }, structuredClone does to it what postMessage
   does (the pool posts it to every worker, and again to a restarted one), and
   the runner asks colourOf(desc, { store, counts, D }) to build the field over
   its own storeView. Records jobs, buried shortcut and fastChunk included, are
   held to the dense oracle, as solidLods holds expandChunk; page jobs (the ray
   path's attribute block) to a runner handed the field built on the original
   store, byte for byte. The uncloned snapshot is the pool's main-thread runner. */
test('a baked snapshot, cloned as a worker gets it, through createJobRunner and colourOf', () => {
  const { D, store, root, skin, words, skinOcc, at } = solidBaked(7, 41), counts = createCounts(store);
  const desc = { kind: 'baked', skin, words, bits: 8 }, snap = worldSnapshot(store, root, D, { counts, colour: desc });
  const clone = structuredClone(snap);
  assert.notEqual(clone.colour.words, words, 'the clone holds words of its own');
  const runs = { worker: createJobRunner(clone, colourOf), main: createJobRunner(snap, colourOf),
                 direct: createJobRunner({ ...snap, colour: { kind: 'test' } }, () => createBaked(store, skin, D, words, { counts })) };
  const pyr = pyramid(skinOcc, at, D);
  let records = 0, pages = 0, attrWords = 0;
  for (let lod = 0; lod <= 1; lod++){
    const n = 2 ** Math.max(0, D - lod - 6), lodRule = lod ? 'adaptive' : 'any';
    for (let cz = 0; cz < n; cz++) for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++){
      const job = { lod, cx, cy, cz, lodRule };
      const r = Object.fromEntries(Object.entries(runs).map(([k, run]) => [k, run(job)]));
      for (const k of ['main', 'direct']){
        assert.deepEqual(r[k].records, r.worker.records, `${k}: lod ${lod} chunk ${cx},${cy},${cz} records`);
        assert.deepEqual(r[k].attrs, r.worker.attrs, `${k}: lod ${lod} chunk ${cx},${cy},${cz} words`);
      }
      const c = r.worker;
      for (let i = 0; i < c.records.length; i++, records++){
        const [x0, y0, z0] = mortonXYZ(cellOf(c.records[i])), m = oracleMean(skinOcc, at, pyr, D, 6, lod, 64 * cx + x0, 64 * cy + y0, 64 * cz + z0);
        if (c.attrs[i] !== attrOf8(m[0], m[1], m[2])) assert.fail(`lod ${lod} chunk ${cx},${cy},${cz} record ${i}: ${c.attrs[i].toString(16)}`);
      }
      const p = Object.fromEntries(Object.entries(runs).map(([k, run]) => [k, run({ ...job, kind: 'page' })]));
      if (p.worker.attr?.length) attrWords += p.worker.attr.length;
      for (const k of ['main', 'direct']){
        for (const f of ['grid', 'ids', 'bits', 'attr', 'attrAt']) assert.deepEqual(p[k][f], p.worker[f], `${k}: lod ${lod} page ${cx},${cy},${cz} ${f}`);
      }
      pages++;
    }
  }
  assert.ok(records > 20000 && pages === 9 && attrWords > 20000, `${records} records, ${pages} pages, ${attrWords} words in their attribute blocks`);
  // Nothing else can make a baked field: it has no name to rebuild from.
  assert.throws(() => colourOf(desc), /needs the world it was baked for/);
});

test('what createBaked refuses, and an empty skin', () => {
  const store = createStore(), D = 4, occ = new Uint8Array(16 ** 3); occ[100] = occ[200] = 1;
  const skin = store.fromDense(occ, 16).root;
  assert.throws(() => createBaked(store, skin, D, new Uint32Array(3)), /3 words for 2 skin voxels/);
  assert.throws(() => createBaked(store, skin, D, [1, 2]), /Uint32Array/);
  assert.throws(() => createBaked(store, skin, 5, new Uint32Array(2)), /level 4, not 5/);
  assert.throws(() => createBaked(store, skin, 31, new Uint32Array(2)), /0 to 30/);
  const none = createBaked(store, EMPTY, D, new Uint32Array(0));
  assert.deepEqual([...none.mean(2, 4, 4, 4)], [0, 0, 0]);
  assert.equal(none(1.5, 2.5, 3.5), 0);
  assert.equal(none.rank(1, 2, 3), -1);
});

/* ---- the mutants ---------------------------------------------------------------
   As in job-core's and actor-core's tests: each is one string of baked-core.js
   replaced, written to a numbered temp file, imported, and run through the
   checks above (the D = 8 sweep left out for time; a D = 6 shell stands in for
   it). Every mutant must be caught. A mutant whose text no longer occurs exactly
   once fails the test, so change the mutant along with the code.

   Not here, because they're equivalent: BLOCK changed (any size gives the same
   sums, only the scan bound moves), and the `A >= B` test as `A > B` (a range
   inside one block, or ending on the boundary after its start's, then takes
   the block path with an empty middle, S[B] − S[A] = 0). */
const MUTANTS = [
  ['rank: an octant too many', 'for (let j = 0; j < o; j++) start', 'for (let j = 0; j <= o; j++) start'],
  ['rank: an empty child walked into', 'if (c === EMPTY) break;', ''],
  ['mean: the cell not shifted', 'descend(level, Math.floor(x) >> level,', 'descend(level, Math.floor(x),'],
  ['climb: a level further', 'at.level > level + climb)', 'at.level > level + climb + 1)'],
  ['climb: never', 'if (at.level > level) stats.climbed++;', 'if (at.level > level) return out;'],
  ['sums: the last block left out', 'for (let k = 0, i = 0; k <= nb; k++){', 'for (let k = 0, i = 0; k < nb; k++){'],
  ['sums: a block off', 'out[0] += S[3 * B] - S[3 * A];', 'out[0] += S[3 * B] - S[3 * A - 3];'],
  ['scan: the far end left out', 'scan(a, A * BLOCK); scan(B * BLOCK, b);', 'scan(a, A * BLOCK);'],
  ['scan: floor for ceil', 'const A = Math.ceil(a / BLOCK)', 'const A = Math.floor(a / BLOCK)'],
  ['material: the high byte kept', 'return words[at.start] & 0xffffff;', 'return words[at.start];'],
  ['material: the high byte in blue', 'out[2] += w >> 16 & 255; s++;', 'out[2] += w >>> 16; s++;'],
  ['fallback: rounded down', 'Math.round(c[0]) |', 'Math.floor(c[0]) |'],
  ['world: one word too many', 'whole[0] /= N;', 'whole[0] /= N + 1;'],
  // The path memo: each of these is a walk started below what it shares.
  ['memo: a level deeper than shared', 'let k = 32 - Math.clz32(', 'let k = 31 - Math.clz32('],
  ['memo: past where the last walk stopped', 'if (k < lastK) k = lastK;', ''],
  ['memo: below the asked level', 'if (k < level) k = level;', ''],
  ['memo: the path\'s ranks not kept', 'pathStart[s] = start;', ''],
  ['memo: the last point\'s z not kept', 'lx = x; ly = y; lz = z;', 'lx = x; ly = y;'],
  ['memo: bits past D read', 'if (k > D) k = D;', ''],
  // Correct and slow: only the Morton sweep's count catches it.
  ['memo: off', 'let id = pathId[k], start = pathStart[k];', 'k = Math.max(D, level); let id = pathId[k], start = pathStart[k];'],
];
function corpus(B){
  smallWorlds(B); ranges(B); views(B); hollow(B); solidTail(B); memo(B);
  checkEveryCell(B, shellWorld(6, 1), 6, 2);
}
test('every mutant of baked-core is caught', async t => {
  const src = readFileSync(new URL('../baked-core.js', import.meta.url), 'utf8');
  const here = name => pathToFileURL(new URL(`../${name}`, import.meta.url).pathname).href;
  corpus(createBaked);                                        // the corpus passes on the real one
  const dir = mkdtempSync(join(tmpdir(), 'baked-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in baked-core.js`);
      const file = join(dir, `${k}-${name.split(':')[0]}.mjs`);
      writeFileSync(file, src.replace(from, to).replace("from './dag-core.js'", `from '${here('dag-core.js')}'`).replace("from './chunk-core.js'", `from '${here('chunk-core.js')}'`));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { corpus(M.createBaked); } catch (e) { caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
