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

   Then the two places the field meets the job today:
     - on a hollow world (the skin is the shape), cellAttr's walk with
       meanDepth ≥ lod is exact, so it must give the words the exact mean
       gives;
     - expandChunk at lod 0 with the field as its colour gives every main
       record its own word (the skin holds every voxel that can show), and
       the seam tail, inside voxels, the fallback. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createStore, createCounts, storeView, EMPTY } from '../dag-core.js';
import { expandChunk, nodeAt, cellAttr, mortonXYZ, cellOf } from '../chunk-core.js';
import { attrOf8 } from '../attr-core.js';
import { createBaked, BLOCK } from '../baked-core.js';

function mulberry(seed){ let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const mortonDecode = (i, D) => {
  let x = 0, y = 0, z = 0;
  for (let l = 0; l < D; l++){ x |= (i >> 3 * l & 1) << l; y |= (i >> 3 * l + 1 & 1) << l; z |= (i >> 3 * l + 2 & 1) << l; }
  return [x, y, z];
};

/* Words in rank order, and each skin voxel's word on the dense grid, by the
   Morton decode. The high byte is random: a material, which the field must
   ignore. */
function bakeDense(occ, D, seed){
  const R = 2 ** D, rand = mulberry(seed), at = new Uint32Array(R ** 3), list = [];
  for (let i = 0; i < R ** 3; i++){
    const [x, y, z] = mortonDecode(i, D), v = x + R * (y + R * z);
    if (!occ[v]) continue;
    // Clustered colours, so means aren't all near grey, plus noise.
    const w = (((x * 7 + (rand() * 9 | 0)) & 255) | ((y * 5 + (rand() * 9 | 0)) & 255) << 8 | ((z * 3 + (rand() * 9 | 0)) & 255) << 16 | (rand() * 256 | 0) << 24) >>> 0;
    at[v] = w; list.push(w);
  }
  return { words: Uint32Array.from(list), at };
}

/* pyr[l] for l ≥ 1: per level-l cell, [count, r, g, b] sums, raster order.
   Level 0 is the dense grid itself. */
function pyramid(occ, at, D){
  const pyr = [null];
  for (let l = 1; l <= D; l++){
    const n = 2 ** (D - l), P = new Float64Array(4 * n ** 3);
    if (l === 1){
      const R = 2 ** D;
      for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
        const v = x + R * (y + R * z);
        if (!occ[v]) continue;
        const w = at[v], c = 4 * ((x >> 1) + n * ((y >> 1) + n * (z >> 1)));
        P[c]++; P[c + 1] += w & 255; P[c + 2] += w >> 8 & 255; P[c + 3] += w >> 16 & 255;
      }
    } else {
      const Q = pyr[l - 1], m = 2 * n;
      for (let z = 0; z < m; z++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++){
        const q = 4 * (x + m * (y + m * z)), c = 4 * ((x >> 1) + n * ((y >> 1) + n * (z >> 1)));
        for (let j = 0; j < 4; j++) P[c + j] += Q[q + j];
      }
    }
    pyr.push(P);
  }
  return pyr;
}

/* The oracle's mean of the level-l cell (X, Y, Z): its own skin, else the
   nearest ancestor's within `climb`, else the whole skin's. Returns
   [r, g, b, how] with how = 'own' | 'climbed' | 'world'. */
function oracleMean(occ, at, pyr, D, climb, l, X, Y, Z){
  const R = 2 ** D;
  if (l === 0 && occ[X + R * (Y + R * Z)]){ const w = at[X + R * (Y + R * Z)]; return [w & 255, w >> 8 & 255, w >> 16 & 255, 'own']; }
  for (let k = Math.max(l, 1); k <= Math.min(D, l + climb); k++){
    const n = 2 ** (D - k), s = k - l, c = 4 * ((X >> s) + n * ((Y >> s) + n * (Z >> s))), P = pyr[k];
    if (P[c]) return [P[c + 1] / P[c], P[c + 2] / P[c], P[c + 3] / P[c], k === l ? 'own' : 'climbed'];
  }
  const T = pyr[D];
  return T[0] ? [T[1] / T[0], T[2] / T[0], T[3] / T[0], 'world'] : [0, 0, 0, 'world'];
}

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
  let cells = 0;
  for (let lod = 0; lod <= 3; lod++){
    const n = 2 ** (D - lod), s = 2 ** lod;
    for (let Z = 0; Z < n; Z++) for (let Y = 0; Y < n; Y++) for (let X = 0; X < n; X++){
      const id = nodeAt(store, root, D, lod, X, Y, Z);
      if (id === EMPTY) continue;
      cells++;
      for (const md of new Set([lod, 3])){
        const walk = cellAttr(store, counts, field, id, lod, md, X * s, Y * s, Z * s);
        const m = field.mean(lod, X * s, Y * s, Z * s, out), exact = attrOf8(m[0], m[1], m[2]);
        if (walk !== exact) assert.fail(`lod ${lod}, meanDepth ${md}, cell ${X},${Y},${Z}: walk ${walk.toString(16)}, mean ${exact.toString(16)}`);
      }
    }
  }
  assert.ok(cells > 1000);
  assert.equal(field.stats.climbed + field.stats.world, 0, 'a cell of the shape is a cell of the skin');
}
test('hollow: cellAttr\'s walk with meanDepth ≥ lod gives the exact mean\'s words', () => hollow(createBaked));

function solidTail(B){
  // The skin as the plan defines it: every shape voxel with an empty face
  // neighbour (outside the world counts as empty), plus a few inside ones.
  const D = 7, R = 128, rand = mulberry(21), shape = new Uint8Array(R ** 3);
  const balls = Array.from({ length: 6 }, () => [rand() * R, rand() * R, rand() * R, R * (0.12 + rand() * 0.2)]);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
    for (const [a, b, c, r] of balls) if ((x + 0.5 - a) ** 2 + (y + 0.5 - b) ** 2 + (z + 0.5 - c) ** 2 <= r * r){ shape[x + R * (y + R * z)] = 1; break; }
  const filled = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < R && y < R && z < R && shape[x + R * (y + R * z)];
  const skinOcc = new Uint8Array(R ** 3);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
    const v = x + R * (y + R * z);
    if (!shape[v]) continue;
    if (!filled(x + 1, y, z) || !filled(x - 1, y, z) || !filled(x, y + 1, z) || !filled(x, y - 1, z) || !filled(x, y, z + 1) || !filled(x, y, z - 1) || rand() < 0.01) skinOcc[v] = 1;
  }
  const store = createStore(), root = store.fromDense(shape, R).root, skin = store.fromDense(skinOcc, R).root;
  assert.equal(store.union(root, skin), root, 'the skin lies inside the shape');
  const { words, at } = bakeDense(skinOcc, D, 22), pyr = pyramid(skinOcc, at, D);
  const counts = createCounts(store), field = B(store, skin, D, words, { counts });
  let main = 0, tail = 0;
  for (let cz = 0; cz < 2; cz++) for (let cy = 0; cy < 2; cy++) for (let cx = 0; cx < 2; cx++){
    const c = expandChunk(store, root, D, { lod: 0, cx, cy, cz }, { counts, seams: true, colour: field });
    for (let i = 0; i < c.records.length; i++){
      const [x0, y0, z0] = mortonXYZ(cellOf(c.records[i])), x = 64 * cx + x0, y = 64 * cy + y0, z = 64 * cz + z0, v = x + R * (y + R * z);
      let want;
      if (i < c.count){
        // A shown voxel always has its own word.
        if (!skinOcc[v]) assert.fail(`shown voxel ${x},${y},${z} isn't in the skin`);
        want = at[v]; main++;
      } else {
        const m = oracleMean(skinOcc, at, pyr, D, 6, 0, x, y, z);
        want = Math.round(m[0]) | Math.round(m[1]) << 8 | Math.round(m[2]) << 16; tail++;
      }
      const exp = attrOf8(want & 255, want >> 8 & 255, want >> 16 & 255);
      if (c.attrs[i] !== exp) assert.fail(`chunk ${cx},${cy},${cz} record ${i} (${x},${y},${z}): ${c.attrs[i].toString(16)} against ${exp.toString(16)}`);
    }
  }
  assert.ok(main > 10000 && tail > 100, `main ${main}, tail ${tail}`);
  assert.ok(field.stats.climbed > 0, 'the tail\'s inside voxels climbed');
}
test('solid shape, skin = what can show plus some inside: expandChunk\'s lod-0 words, seam tail included', () => solidTail(createBaked));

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
];
function corpus(B){
  smallWorlds(B); ranges(B); views(B); hollow(B); solidTail(B);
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
