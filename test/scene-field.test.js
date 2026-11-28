/* The scene field (scene-core.js's sceneField, docs/scene-plan.md step 2)
   against a dense oracle: every word expandChunk emits on a baked scene,
   and fastChunk's bytes against expandChunk's.

   The scene: the D = 8 kit with eight children placed in it, baked
   (bakeScene) and coloured by sceneField:
     - a baked child (solidBaked, D = 5: skin words, and inside voxels with
       none) at scales −3, −1, 0 and +1, turned, off the grid, one aligned to
       64, one hanging off the world's low edge with a mirror turn (the core
       takes all 48; the viewer offers the 24 proper ones);
     - a named child whose field reads the level it's asked at, so a level
       that doesn't arrive shows (one hangs off the high edge at scale +1);
     - a child with no colour, over two of the others, which must draw the
       kit's colours there and hide what's under it.
   The base is the kit's own field with the level folded into blue, for the
   same reason as the named child.

   The oracle shares nothing with the field but rgb8 and attrOf8 (the word's
   contract) and scatter-core's rotateOcc:
     - each placement is stamped on its own grid from the child's dense
       voxels (rotateOcc, then repeat or OR blocks for the scale), and a
       cell's owner is the latest placement with a stamped voxel in the cell,
       by brute force over the cell's voxels;
     - the turn's map on cells is read off rotateOcc by probes (one voxel at
       the origin and one along each axis), and inverted by listing every
       source cell, where the field reads PERM and the flip bits;
     - the child's cell is found with integer arithmetic on doubled
       coordinates;
     - a baked child's mean is baked-worlds.js's oracleMean (a pyramid over
       the dense skin, climbing 6), never createBaked's walk;
     - a word is a sum over the dense union's sub-cells in raster order,
       weighted by a count pyramid, as attrs.test.js's oracle is.
   Sums are of integers (counts times 8-bit channels), so the two sides
   agree word for word. The union itself is held to the bake by root id.

   **A baked parent** (docs/edit-saved-plan.md §8, option A, 2026-11-27: a
   saved world edited again). Over a base with `mean` the scene field keeps
   one, asked at every lod, and three things hold it, on random baked
   parents (solidBaked, D = 5 and 6) with random blocks and drops (a baked
   child, a named one and a colourless one, at scales −1 to +1, any of the
   48 turns, off the edges) numbered in one log, breaks leaving gaps:
     1. §3's rule, `===`: every cell at every lod that no op touches has the
        base's own mean, the bytes a chunk cached before the first op holds;
     2. every cell at every lod, lod 0 included, against a dense oracle of
        the owner rule at the cell (a block or a drop with a voxel anywhere
        in it, the later of the two: A″, edit-saved-log §5): a block's colour, a
        baked child's oracleMean unrounded, a named child at its cell's
        centre, else the base's oracleMean;
     3. every word expandChunk emits is attrOf8 of that oracle, and
        fastChunk's bytes are expandChunk's.

   Then the mutants: one replaced string of scene-core.js (or chunk-core.js)
   each, written to a numbered temp file and imported, run through a smaller
   suite that must throw. A mutant whose text no longer occurs exactly once
   fails here, so change it with the code. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as scene from '../scene-core.js';
import * as chunk from '../chunk-core.js';
import { createStore, createCounts, createClasses, OH48, prune, EMPTY } from '../dag-core.js';
import { fastChunk, createJobCache } from '../job-core.js';
import { rgb8, attrOf8 } from '../attr-core.js';
import { createBaked } from '../baked-core.js';
import { kitDesc, buildKit } from '../kit-core.js';
import { rotateOcc, PROPER } from '../scatter-core.js';
import { colourOf } from '../colours.js';
import { editedField, createBlockTable } from '../edit-core.js';
import { solidBaked, pyramid, oracleMean, mulberry } from './baked-worlds.js';

const D = 8, N = 256;
const bytesOf = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

/* ---- the scene ------------------------------------------------------------------ */
// Colour fields that fold the level they're asked at into a channel: a field
// asked without it would answer as level 0 and differ.
const levelled = f => (x, y, z, l = 0) => { const c = f(x, y, z); return (c & 0xffff) | (((c >> 16) + 9 * l) & 255) << 16; };
const gradient = (x, y, z, l = 0) => rgb8(x * 7.9, y * 7.9, 255 - z * 7.9 + 23 * l);

let SCENE = null;
function theScene(){
  if (SCENE) return SCENE;
  const desc = kitDesc({ D }), kit = buildKit(desc);
  const store = createStore(), kitRoot = store.importKeys(prune(kit.store.snapshot().keys, [kit.root]).keys)[kit.root];
  const baked = solidBaked(5, 3), named = solidBaked(5, 17), plain = solidBaked(4, 29);
  const kids = {
    baked: { world: { store: baked.store, root: baked.root, D: 5, skin: baked.skin }, occ: baked.shape, D: 5, kind: 'baked', src: baked, pyr: pyramid(baked.skinOcc, baked.at, 5) },
    named: { world: { store: named.store, root: named.root, D: 5 }, occ: named.shape, D: 5, kind: 'named' },
    plain: { world: { store: plain.store, root: plain.root, D: 4 }, occ: plain.shape, D: 4, kind: 'none' },
  };
  const placements = [
    { kid: 'baked', at: [40, 60, 33], turn: PROPER[5], scale: 0 },
    { kid: 'baked', at: [100, 21, 119], turn: PROPER[17], scale: 1 },
    { kid: 'baked', at: [13, 141, 9], turn: PROPER[0], scale: -1 },
    { kid: 'baked', at: [77, 150, 201], turn: PROPER[9], scale: -3 },
    { kid: 'named', at: [50, 71, 41], turn: PROPER[11], scale: 0 },          // over the first
    { kid: 'named', at: [203, 229, 210], turn: PROPER[3], scale: 1 },        // off the high edge
    { kid: 'plain', at: [45, 63, 37], turn: PROPER[20], scale: 0 },          // over the first and the fifth
    { kid: 'baked', at: [128, 64, 192], turn: PROPER[0], scale: 0 },         // aligned to 64
    { kid: 'baked', at: [-7, 10, 230], turn: 1, scale: 0 },                  // a mirror, off the low edge
  ].map(p => ({ ...p, world: kids[p.kid].world }));
  const root = scene.bakeScene(store, kitRoot, D, placements), counts = createCounts(store);
  const base = levelled(colourOf(desc));
  const fieldOf = k => k.kind === 'baked' ? createBaked(store, scene.importWorld(store, k.world).skin, k.D, k.src.words, { counts })
                     : k.kind === 'named' ? gradient : null;
  // Fresh fields every time: a baked field keeps its last walk (the path
  // memo), and a mutant that asks it outside its cube leaves that walk wrong
  // for the next suite. Shared fields made four mutants look caught by the
  // one before them (they failed at the same cell with word 0).
  const list = () => placements.map(p => ({ T: scene.prepared(store, p).id, D: kids[p.kid].D, at: p.at, turn: p.turn, scale: p.scale, colour: fieldOf(kids[p.kid]) }));
  return SCENE = { store, root, kitRoot, counts, base, kids, placements, list, classes: createClasses(store, OH48) };
}

/* ---- the oracle ------------------------------------------------------------------ */
function stampLocal(k, p){
  const s = p.scale;
  let R = 2 ** k.D, c = rotateOcc(k.occ, R, p.turn);
  if (s > 0){
    const R2 = R << s, c2 = new Uint8Array(R2 ** 3);
    for (let z = 0; z < R2; z++) for (let y = 0; y < R2; y++) for (let x = 0; x < R2; x++) c2[x + R2 * (y + R2 * z)] = c[(x >> s) + R * ((y >> s) + R * (z >> s))];
    c = c2; R = R2;
  } else if (s < 0){
    const t = -s, R2 = R >> t, c2 = new Uint8Array(R2 ** 3);
    for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) if (c[x + R * (y + R * z)]) c2[(x >> t) + R2 * ((y >> t) + R2 * (z >> t))] = 1;
    c = c2; R = R2;
  }
  return { occ: c, R };
}
// placed cell index → source cell index, on an n³ grid, read off rotateOcc.
const turnMemo = new Map();
function inverseTurn(n, e){
  const key = `${n}|${e}`;
  if (turnMemo.has(key)) return turnMemo.get(key);
  const xyz = i => [i % n, Math.floor(i / n) % n, Math.floor(i / (n * n))];
  const probe = v => { const g = new Uint8Array(n ** 3); g[v] = 1; return xyz(rotateOcc(g, n, e).indexOf(1)); };
  const b = probe(0), cols = n > 1 ? [1, n, n * n].map(v => probe(v).map((c, i) => c - b[i])) : [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const inv = new Int32Array(n ** 3);
  for (let i = 0; i < n ** 3; i++){
    const v = xyz(i), q = [0, 1, 2].map(a => b[a] + v[0] * cols[0][a] + v[1] * cols[1][a] + v[2] * cols[2][a]);
    inv[q[0] + n * (q[1] + n * q[2])] = i;
  }
  turnMemo.set(key, inv);
  return inv;
}
let ORACLE = null;
function oracle(){
  if (ORACLE) return ORACLE;
  const S = theScene();
  // The union, dense: the kit's voxels by a walk of its own, then every stamp.
  const occ = new Uint8Array(N ** 3);
  const walk = (id, k, x, y, z) => {
    if (id === EMPTY) return;
    const s = 2 ** k;
    if (k === 0){ occ[x + N * (y + N * z)] = 1; return; }
    const h = s / 2;
    for (let o = 0; o < 8; o++) walk(S.store.child(id, o), k - 1, x + (o & 1) * h, y + (o >> 1 & 1) * h, z + (o >> 2) * h);
  };
  walk(S.kitRoot, D, 0, 0, 0);
  const stamps = S.placements.map(p => {
    const k = S.kids[p.kid], st = stampLocal(k, p);
    for (let z = 0; z < st.R; z++) for (let y = 0; y < st.R; y++) for (let x = 0; x < st.R; x++){
      const X = x + p.at[0], Y = y + p.at[1], Z = z + p.at[2];
      if (st.occ[x + st.R * (y + st.R * z)] && X >= 0 && Y >= 0 && Z >= 0 && X < N && Y < N && Z < N) occ[X + N * (Y + N * Z)] = 1;
    }
    return { ...st, p, k };
  });
  if (S.store.fromDense(occ, N).root !== S.root) throw new Error('the oracle\'s union isn\'t the bake');
  const cnt = [occ];
  for (let l = 1; l <= 3; l++){
    const n = N >> l, m = 2 * n, Q = cnt[l - 1], P = new Uint32Array(n ** 3);
    for (let z = 0; z < m; z++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) P[(x >> 1) + n * ((y >> 1) + n * (z >> 1))] += Q[x + m * (y + m * z)];
    cnt.push(P);
  }
  // The colour of the level-l cell with corner C.
  function field(C, l){
    const side = 2 ** l, ctr = C.map(v => v + side / 2);
    for (let i = stamps.length - 1; i >= 0; i--){
      const { occ: so, R, p, k } = stamps[i];
      let hit = false;
      const a = C.map((v, j) => Math.max(v, p.at[j])), b = C.map((v, j) => Math.min(v + side, p.at[j] + R));
      for (let z = a[2]; z < b[2] && !hit; z++) for (let y = a[1]; y < b[1] && !hit; y++) for (let x = a[0]; x < b[0] && !hit; x++)
        if (so[(x - p.at[0]) + R * ((y - p.at[1]) + R * (z - p.at[2]))]) hit = true;
      if (!hit) continue;
      if (k.kind === 'none') return S.base(...ctr, l);
      const lc = Math.min(k.D, Math.max(0, l - p.scale)), n = 2 ** (k.D - lc);
      // Doubled: 2·(centre − at) in parent voxels, over 2^(scale + 1 + lc) per child cell.
      const K = C.map((v, j) => Math.min(n - 1, Math.max(0, Math.floor((2 * (v - p.at[j]) + side) / 2 ** (p.scale + 1 + lc)))));
      const si = inverseTurn(n, p.turn)[K[0] + n * (K[1] + n * K[2])], X = si % n, Y = Math.floor(si / n) % n, Z = Math.floor(si / (n * n));
      if (k.kind === 'named') return gradient((X + 0.5) * 2 ** lc, (Y + 0.5) * 2 ** lc, (Z + 0.5) * 2 ** lc, lc);
      const [r, g, bl] = oracleMean(k.src.skinOcc, k.src.at, k.pyr, k.D, 6, lc, X, Y, Z);
      return rgb8(r, g, bl);
    }
    return S.base(...ctr, l);
  }
  // The word of the lod-L cell at cell coordinates (X, Y, Z).
  function word(L, m, X, Y, Z){
    if (L === 0){ const c = field([X, Y, Z], 0); return attrOf8(c & 255, c >> 8 & 255, c >> 16 & 255); }
    const f = Math.max(0, L - m), q = 2 ** (L - f), nf = N >> f;
    let r = 0, g = 0, b = 0, n = 0;
    for (let z = Z * q; z < (Z + 1) * q; z++) for (let y = Y * q; y < (Y + 1) * q; y++) for (let x = X * q; x < (X + 1) * q; x++){
      const w = cnt[f][x + nf * (y + nf * z)];
      if (!w) continue;
      const c = field([x << f, y << f, z << f], f);
      r += w * (c & 255); g += w * (c >> 8 & 255); b += w * (c >> 16 & 255); n += w;
    }
    return attrOf8(r / n, g / n, b / n);
  }
  return ORACLE = { word, field };
}

/* ---- the suite ------------------------------------------------------------------- */
function checkWords(M, C, cases, label){
  const S = theScene(), { word } = oracle(), colour = M.sceneField(S.store, S.base, S.list());
  let words = 0, owned = 0;
  for (const [L, m, rule] of cases){
    const chunks = C.expandWorld(S.store, S.root, D, L, { lodRule: rule, counts: S.counts, seams: true, colour, meanDepth: m });
    for (const c of chunks){
      if (c.attrs.length !== c.records.length) throw new Error(`${label}: lod ${L}: ${c.attrs.length} words for ${c.records.length} records`);
      const o = c.origin.map(v => v / c.cellSize);
      for (let j = 0; j < c.records.length; j++){
        const [x, y, z] = C.mortonXYZ(C.cellOf(c.records[j])), want = word(L, m, o[0] + x, o[1] + y, o[2] + z);
        if (c.attrs[j] !== want) throw new Error(`${label}: lod ${L} meanDepth ${m} ${rule}: cell ${o[0] + x},${o[1] + y},${o[2] + z} has ${c.attrs[j].toString(16)}, the oracle ${want.toString(16)}`);
        words++;
      }
    }
  }
  return words;
}
const FULL_CASES = [[0, 1, 'any'], [1, 1, 'any'], [1, 0, 'shadow'], [2, 1, 'shadow'], [2, 2, 'any'], [3, 1, 'adaptive'], [3, 0, 'any'], [3, 3, 'shadow']];
const QUICK_CASES = [[0, 1, 'any'], [1, 1, 'any'], [2, 1, 'shadow'], [3, 0, 'any']];

test('every word of a baked scene equals the dense oracle (lods 0–3, meanDepth 0–3, three rules)', () => {
  const words = checkWords(scene, chunk, FULL_CASES, 'scene');
  assert.ok(words > 300000, `${words} words`);
});

// Every placement's own cells, at every level 0–8: where the walk alone
// would never ask (inside cells, levels above the lods drawn, cells larger
// than a 64 block, which take the whole list).
function checkPoints(M){
  const S = theScene(), { field } = oracle(), f = M.sceneField(S.store, S.base, S.list());
  let n = 0;
  const kinds = new Set();
  S.placements.forEach((p, i) => {
    const R = 2 ** (S.kids[p.kid].D + p.scale);
    for (let l = 0; l <= 8; l++) for (let t = 0; t < 60; t++){
      const side = 2 ** l, C = p.at.map((v, a) => Math.floor((v + ((t * 37 + 11 * a + 5 * i) % (R + 8)) - 4) / side) * side);
      if (C.some(v => v < 0 || v + side > N)) continue;
      const ctr = C.map(v => v + side / 2), got = f(...ctr, l), want = field(C, l);
      if (got !== want) throw new Error(`placement ${i} level ${l} at ${C}: ${got.toString(16)}, the oracle ${want.toString(16)}`);
      kinds.add(got === S.base(...ctr, l) ? 'base' : 'child');
      n++;
    }
  });
  return { n, kinds };
}
test('the field answers as the oracle at sampled points, owners and levels included', () => {
  const { n, kinds } = checkPoints(scene);
  assert.ok(n > 2000 && kinds.size === 2, `${n} points, ${[...kinds]}`);
});

test('fastChunk gives expandChunk\'s bytes on the scene, at every lod and rule', () => {
  const S = theScene(), colour = scene.sceneField(S.store, S.base, S.list()), cache = createJobCache();
  let n = 0;
  for (const [L, m, rule] of [...FULL_CASES, [0, 1, 'shadow'], [2, 1, 'adaptive']]){
    const opts = { lodRule: rule, counts: S.counts, classes: S.classes, seams: true, colour, meanDepth: m };
    for (const c of chunk.expandWorld(S.store, S.root, D, L, opts)){
      const side = 64 * c.cellSize, at = { lod: L, cx: c.origin[0] / side, cy: c.origin[1] / side, cz: c.origin[2] / side };
      const ref = chunk.expandChunk(S.store, S.root, D, at, opts), got = fastChunk(S.store, S.root, D, at, { ...opts, cache });
      for (const k of ['records', 'attrs'])
        if (!bytesOf(got[k]).equals(bytesOf(ref[k]))) assert.fail(`lod ${L} ${rule} chunk ${at.cx},${at.cy},${at.cz}: ${k} differ`);
      assert.equal(got.borderStart, ref.borderStart);
      n++;
    }
  }
  assert.ok(n > 50, `${n} chunks`);
});

test('a placed baked child at scale 0 draws its own words at lod 0', () => {
  // The aligned copy: every lod-0 record in its cube that the child alone
  // also shows has the child's own word, through createBaked's mean, the
  // way a baked world draws itself.
  const S = theScene(), colour = scene.sceneField(S.store, S.base, S.list()), k = S.kids.baked, at = [128, 64, 192];
  const own = chunk.expandChunk(k.src.store, k.src.root, 5, { lod: 0 }, { counts: createCounts(k.src.store), colour: createBaked(k.src.store, k.src.skin, 5, k.src.words), seams: true });
  const ownWord = new Map();
  own.records.forEach((r, j) => ownWord.set(chunk.cellOf(r), own.attrs[j]));
  const c = chunk.expandChunk(S.store, S.root, D, { lod: 0, cx: 2, cy: 1, cz: 3 }, { counts: S.counts, colour, seams: true });
  let same = 0;
  c.records.forEach((r, j) => {
    const [x, y, z] = chunk.mortonXYZ(chunk.cellOf(r)), v = [x, y, z].map((q, a) => q + c.origin[a] - at[a]);
    if (v.some(q => q < 0 || q >= 32)) return;
    const w = ownWord.get(chunk.mortonOf(v[0], v[1], v[2]));
    if (w === undefined) return;
    assert.equal(c.attrs[j], w, `voxel ${v}`);
    same++;
  });
  assert.ok(same > 300, `${same} voxels compared`);
});

test('the level reaches every field, and an empty scene is its base', () => {
  const S = theScene(), seen = [];
  const rec = (x, y, z, l) => { seen.push(l); return 0x404040; };
  chunk.expandChunk(S.store, S.root, D, { lod: 2 }, { counts: S.counts, colour: rec, meanDepth: 1 });
  chunk.expandChunk(S.store, S.root, D, { lod: 0 }, { counts: S.counts, colour: rec });
  assert.deepEqual([...new Set(seen)].sort(), [0, 1]);
  const table = { lookup: () => -1 }, levels = [];
  editedField((x, y, z, l) => { levels.push(l); return 0; }, table)(1.5, 1.5, 1.5, 3);
  assert.deepEqual(levels, [3], 'editedField passes the level to its base');
  assert.equal(scene.sceneField(S.store, S.base, []), S.base);
  // A baked parent's scene has a mean (option A); a named one's has none, as before.
  const b = solidBaked(4, 1);
  assert.equal(typeof scene.sceneField(S.store, createBaked(b.store, b.skin, 4, b.words), S.list()).mean, 'function');
  assert.equal(scene.sceneField(S.store, S.base, S.list()).mean, undefined);
  assert.throws(() => scene.sceneField(S.store, null, S.list()), /parent's field/);
  assert.throws(() => scene.sceneField(S.store, S.base, [{ ...S.list()[0], D: 6 }]), /not D \+ scale/);
});

/* ---- a baked parent (docs/edit-saved-plan.md §8, option A) ---------------------- */
const BAKED_PARENTS = new Map();
function bakedParent(D, seed){
  const key = `${D}|${seed}`;
  if (BAKED_PARENTS.has(key)) return BAKED_PARENTS.get(key);
  const N = 2 ** D, rand = mulberry(seed), par = solidBaked(D, seed), store = par.store;
  const kb = solidBaked(4, seed + 1), kn = solidBaked(4, seed + 2), kp = solidBaked(3, seed + 3);
  const kids = [
    { kind: 'baked', D: 4, world: { store: kb.store, root: kb.root, D: 4, skin: kb.skin }, occ: kb.shape, src: kb, pyr: pyramid(kb.skinOcc, kb.at, 4) },
    { kind: 'named', D: 4, world: { store: kn.store, root: kn.root, D: 4 }, occ: kn.shape },
    { kind: 'none', D: 3, world: { store: kp.store, root: kp.root, D: 3 }, occ: kp.shape },
  ];
  // Ops in one log's order: blocks and drops, a break now and then (a number
  // in the log that colours nothing).
  const drops = [], blocks = [];
  for (let seq = 0; seq < 18; seq++){
    const r = rand();
    if (r < 0.1) continue;
    if (r < 0.55){
      const level = [0, 0, 1, 2][Math.floor(rand() * 4)], side = N >> level;
      blocks.push({ seq, level, X: Math.floor(rand() * side), Y: Math.floor(rand() * side), Z: Math.floor(rand() * side), colour: Math.floor(rand() * 0x1000000) });
    } else {
      const k = kids[Math.floor(rand() * 3)], scale = [-1, 0, 0, 1][Math.floor(rand() * 4)], R = 2 ** (k.D + scale);
      drops.push({ seq, k, at: [0, 1, 2].map(() => Math.floor(rand() * (N + R / 2)) - R / 2), turn: Math.floor(rand() * 48), scale });
    }
  }
  const placements = drops.map(o => ({ world: o.k.world, at: o.at, turn: o.turn, scale: o.scale }));
  const T = placements.map(p => scene.prepared(store, p).id), root = scene.bakeScene(store, par.root, D, placements);
  const skinOf = scene.importWorld(store, kids[0].world).skin, counts = createCounts(store);

  // The oracle. Each drop stamped on the parent's grid, with an "any" pyramid
  // over it; each voxel's latest block by stamping the blocks in order.
  const stamps = drops.map(o => {
    const st = stampLocal(o.k, o), g = new Uint8Array(N ** 3);
    for (let z = 0; z < st.R; z++) for (let y = 0; y < st.R; y++) for (let x = 0; x < st.R; x++){
      const X = x + o.at[0], Y = y + o.at[1], Z = z + o.at[2];
      if (st.occ[x + st.R * (y + st.R * z)] && X >= 0 && Y >= 0 && Z >= 0 && X < N && Y < N && Z < N) g[X + N * (Y + N * Z)] = 1;
    }
    const pyr = [g];
    for (let l = 1; l <= D; l++){
      const n = N >> l, m = 2 * n, Q = pyr[l - 1], P = new Uint8Array(n ** 3);
      for (let z = 0; z < m; z++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) if (Q[x + m * (y + m * z)]) P[(x >> 1) + n * ((y >> 1) + n * (z >> 1))] = 1;
      pyr.push(P);
    }
    return pyr;
  });
  const bSeq = new Int32Array(N ** 3).fill(-1), bCol = new Int32Array(N ** 3);
  for (const b of blocks){
    const s = 2 ** b.level;
    for (let z = b.Z * s; z < (b.Z + 1) * s; z++) for (let y = b.Y * s; y < (b.Y + 1) * s; y++) for (let x = b.X * s; x < (b.X + 1) * s; x++){ bSeq[x + N * (y + N * z)] = b.seq; bCol[x + N * (y + N * z)] = b.colour; }
  }
  // A″: a coarse cell's block is the latest with a voxel in it, a pyramid of the latest.
  const bPyr = [{ seq: bSeq, col: bCol }];
  for (let l = 1; l <= D; l++){
    const n = N >> l, m = 2 * n, Q = bPyr[l - 1], seq = new Int32Array(n ** 3).fill(-1), col = new Int32Array(n ** 3);
    for (let z = 0; z < m; z++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++){
      const i = x + m * (y + m * z), j = (x >> 1) + n * ((y >> 1) + n * (z >> 1));
      if (Q.seq[i] > seq[j]){ seq[j] = Q.seq[i]; col[j] = Q.col[i]; }
    }
    bPyr.push({ seq, col });
  }
  const basePyr = pyramid(par.skinOcc, par.at, D);
  // The level-l cell (X, Y, Z): who owns it, and its mean as three floats.
  function oracle(l, X, Y, Z){
    const side = 2 ** l, C = [X * side, Y * side, Z * side], n = N >> l, v = X + n * (Y + n * Z), bs = bPyr[l].seq[v];
    for (let i = drops.length - 1; i >= 0; i--){
      const p = drops[i], k = p.k;
      if (p.seq < bs) break;
      if (!stamps[i][l][X + n * (Y + n * Z)]) continue;
      if (k.kind === 'none') break;
      const lc = Math.min(k.D, Math.max(0, l - p.scale)), m = 2 ** (k.D - lc);
      const K = C.map((c, j) => Math.min(m - 1, Math.max(0, Math.floor((2 * (c - p.at[j]) + side) / 2 ** (p.scale + 1 + lc)))));
      const si = inverseTurn(m, p.turn)[K[0] + m * (K[1] + m * K[2])], sx = si % m, sy = Math.floor(si / m) % m, sz = Math.floor(si / (m * m));
      if (k.kind === 'named'){ const w = gradient((sx + 0.5) * 2 ** lc, (sy + 0.5) * 2 ** lc, (sz + 0.5) * 2 ** lc, lc); return { owner: 'named', rgb: [w & 255, w >> 8 & 255, w >> 16 & 255] }; }
      return { owner: 'baked', rgb: oracleMean(k.src.skinOcc, k.src.at, k.pyr, k.D, 6, lc, sx, sy, sz).slice(0, 3) };
    }
    // A colourless drop owns the cell and draws the base under it: touched all the same.
    const touched = drops.some((p, i) => p.seq > bs && stamps[i][l][X + n * (Y + n * Z)]);
    if (bs >= 0 && !touched){ const w = bPyr[l].col[v]; return { owner: 'block', rgb: [w & 255, w >> 8 & 255, w >> 16 & 255] }; }
    return { owner: touched ? 'none' : 'base', rgb: oracleMean(par.skinOcc, par.at, basePyr, D, 6, l, X, Y, Z).slice(0, 3) };
  }
  const P = { D, N, store, root, par, kids, drops, blocks, T, skinOf, counts, oracle, classes: createClasses(store, OH48) };
  BAKED_PARENTS.set(key, P);
  return P;
}
// Fresh fields every run, as theScene's (a baked field keeps its last walk).
function bakedFields(P, M){
  const counts = P.counts, base = createBaked(P.store, P.par.skin, P.D, P.par.words, { counts }), table = createBlockTable();
  for (const b of P.blocks) table.add(b.level, b.X, b.Y, b.Z, b.colour, b.seq);
  const fieldOf = k => k.kind === 'baked' ? createBaked(P.store, P.skinOf, k.D, k.src.words, { counts }) : k.kind === 'named' ? gradient : null;
  const list = P.drops.map((o, i) => ({ T: P.T[i], D: o.k.D, at: o.at, turn: o.turn, scale: o.scale, colour: fieldOf(o.k), seq: o.seq }));
  return { base, field: M.sceneField(P.store, base, list, table) };
}
const BAKED_PARENT_CASES = [[6, 7], [6, 1009], [5, 2026]];
// 1 and 2: every cell at every level, against the base (untouched) and the oracle (all).
function bakedCells(M, P, levels){
  const { base, field } = bakedFields(P, M), got = new Float64Array(3), own = new Float64Array(3), kinds = {};
  if (typeof field.mean !== 'function') throw new Error(`D = ${P.D}: the scene over a baked parent has no mean`);
  for (const l of levels){
    const n = P.N >> l, side = 2 ** l;
    for (let Z = 0; Z < n; Z++) for (let Y = 0; Y < n; Y++) for (let X = 0; X < n; X++){
      field.mean(l, X * side, Y * side, Z * side, got);
      const o = P.oracle(l, X, Y, Z), at = `D = ${P.D} level ${l} cell ${X},${Y},${Z} (${o.owner})`;
      if (o.owner === 'base'){
        base.mean(l, X * side, Y * side, Z * side, own);
        if (got[0] !== own[0] || got[1] !== own[1] || got[2] !== own[2]) throw new Error(`${at}: no op touches it, and its mean ${[...got]} isn't the base's ${[...own]}`);
      }
      if (got[0] !== o.rgb[0] || got[1] !== o.rgb[1] || got[2] !== o.rgb[2]) throw new Error(`${at}: mean ${[...got]}, the oracle ${o.rgb}`);
      const k = `${l ? 'coarse' : 'lod 0'} ${o.owner}`;
      kinds[k] = (kinds[k] ?? 0) + 1;
    }
  }
  return kinds;
}
// 3: the words a job makes, and fastChunk's bytes.
function bakedWords(M, C, P, cases){
  const { field } = bakedFields(P, M), cache = createJobCache();
  let words = 0;
  for (const [L, rule] of cases){
    const opts = { lodRule: rule, counts: P.counts, classes: P.classes, seams: true, colour: field };
    for (const c of C.expandWorld(P.store, P.root, P.D, L, opts)){
      const o = c.origin.map(v => v / c.cellSize);
      for (let j = 0; j < c.records.length; j++){
        const [x, y, z] = C.mortonXYZ(C.cellOf(c.records[j])), { rgb, owner } = P.oracle(L, o[0] + x, o[1] + y, o[2] + z), want = attrOf8(rgb[0], rgb[1], rgb[2]);
        if (c.attrs[j] !== want) throw new Error(`D = ${P.D} lod ${L} ${rule}: cell ${o[0] + x},${o[1] + y},${o[2] + z} (${owner}) has ${c.attrs[j].toString(16)}, the oracle ${want.toString(16)}`);
        words++;
      }
      const side = 64 * c.cellSize, at = { lod: L, cx: c.origin[0] / side, cy: c.origin[1] / side, cz: c.origin[2] / side };
      const got = fastChunk(P.store, P.root, P.D, at, { ...opts, cache });
      for (const k of ['records', 'attrs'])
        if (!bytesOf(got[k]).equals(bytesOf(c[k]))) throw new Error(`D = ${P.D} lod ${L} ${rule} chunk ${at.cx},${at.cy},${at.cz}: fastChunk's ${k} differ`);
    }
  }
  return words;
}
function bakedSuite(M, C, quick = false){
  const P = bakedParent(...BAKED_PARENT_CASES[quick ? 2 : 0]);
  bakedWords(M, C, P, quick ? [[0, 'any'], [2, 'shadow']] : [[0, 'any'], [1, 'any'], [2, 'shadow'], [3, 'adaptive']]);
  bakedCells(M, P, quick ? [0, 1, 2, 3] : Array.from({ length: P.D + 1 }, (_, l) => l));
}

test('a baked parent: every cell no op touches keeps the base\'s mean, and every cell is the owner rule\'s, at every lod', () => {
  const all = {};
  for (const [D, seed] of BAKED_PARENT_CASES){
    const kinds = bakedCells(scene, bakedParent(D, seed), Array.from({ length: D + 1 }, (_, l) => l));
    for (const [k, v] of Object.entries(kinds)) all[k] = (all[k] ?? 0) + v;
  }
  // Every owner at lod 0 and coarser, so no branch of the mean goes unasked.
  for (const k of ['base', 'block', 'baked', 'named', 'none']) for (const at of ['lod 0', 'coarse'])
    assert.ok(all[`${at} ${k}`] > 20, `only ${all[`${at} ${k}`] ?? 0} ${at} cells owned by ${k}: ${JSON.stringify(all)}`);
});

test('a baked parent: every word expandChunk emits is the oracle\'s, and fastChunk\'s bytes are expandChunk\'s', () => {
  let words = 0;
  for (const [D, seed] of BAKED_PARENT_CASES) words += bakedWords(scene, chunk, bakedParent(D, seed), [[0, 'any'], [1, 'any'], [2, 'shadow'], [3, 'adaptive'], [1, 'shadow']]);
  assert.ok(words > 30000, `${words} words`);
});

/* ---- the mutants ----------------------------------------------------------------- */
const MUTANTS = [
  ['scene', 'earliest: the first placement wins', 'const all = kids.slice().reverse()', 'const all = kids.slice()'],
  ['scene', 'block: a stale list kept for a new block', 'if (X === bx && Y === by && Z === bz) return near;', 'if (near.length) return near;'],
  ['scene', 'block: a coarse cell given its corner\'s block', 'if (l > 6) return all;', 'if (l > 9) return all;'],
  ['scene', 'bounds: owned by the content box alone', 'if (!boxHits(store, c.T, c.Dt, c.at[0], c.at[1], c.at[2], lo, hi)) continue;', ''],
  ['scene', 'cell: the owner by its centre voxel', 'const side = 2 ** l, h = side / 2;', 'const side = 1, h = l ? 0 : 0.5;'],
  ['scene', 'scale: the child\'s level the wrong way', 'Math.max(0, l - c.s))', 'Math.max(0, l + c.s))'],
  ['scene', 'lc: not clamped to the child', 'const lc = Math.min(c.D, Math.max(0, l - c.s))', 'const lc = Math.max(0, l - c.s)'],
  ['scene', 'K: the centre not clamped into the cube', 'const K = Math.min(n - 1, Math.max(0, Math.floor((pt[i] - c.at[i]) / 2 ** c.s / cs)));', 'const K = Math.floor((pt[i] - c.at[i]) / 2 ** c.s / cs);'],
  ['scene', 'flip: dropped', 'src[c.P[i]] = c.fl[i] ? n - 1 - K : K;', 'src[c.P[i]] = K;'],
  ['scene', 'flip: read on the source axis', 'src[c.P[i]] = c.fl[i] ? n - 1 - K : K;', 'src[c.P[i]] = c.fl[c.P[i]] ? n - 1 - K : K;'],
  ['scene', 'perm: ignored', 'src[c.P[i]] = c.fl[i]', 'src[i] = c.fl[i]'],
  ['scene', 'colourless: the placement under it owns', '      return c;\n    }\n    return block >= 0', '      if (c.colour) return c;\n    }\n    return block >= 0'],
  ['scene', 'named: asked at the cell\'s corner', 'const w = c.colour((src[0] + 0.5) * cs, (src[1] + 0.5) * cs, (src[2] + 0.5) * cs, lc);', 'const w = c.colour(src[0] * cs, src[1] * cs, src[2] * cs, lc);'],
  ['scene', 'named: no level', '(src[2] + 0.5) * cs, lc);', '(src[2] + 0.5) * cs);'],
  ['scene', 'baked: the cell index as its corner', 'c.colour.mean(lc, src[0] * cs, src[1] * cs, src[2] * cs, out ?? mean);', 'c.colour.mean(lc, src[0], src[1], src[2], out ?? mean);'],
  ['scene', 'baked: asked at the parent\'s level', 'c.colour.mean(lc, src[0]', 'c.colour.mean(Math.min(c.D, l), src[0]'],
  ['scene', 'base: no level', 'if (c === OWN_BASE) return base(x, y, z, l);', 'if (c === OWN_BASE) return base(x, y, z);'],
  // Both corners: bounds only too wide are a looser filter (boxHits decides),
  // so moving back the low corner alone lived, as scene-core.test's did.
  ['scene', 'bounds: not moved to `at`', 'lo: box ? box.lo.map((v, i) => v + e.at[i]) : null, hi: box ? box.hi.map((v, i) => v + e.at[i]) : null', 'lo: box ? box.lo : null, hi: box ? box.hi : null'],
  // A baked parent (option A): caught by bakedSuite.
  ['scene', 'mean: left off', 'if (base.mean) scene.mean =', 'if (false) scene.mean ='],
  ['scene', 'mean: the base sampled at the centre', 'if (c === OWN_BASE || !c.colour) return base.mean(l, x, y, z, out);',
   'if (c === OWN_BASE || !c.colour){ const w = base(x + h, y + h, z + h, l); out[0] = w & 255; out[1] = w >> 8 & 255; out[2] = w >> 16 & 255; return out; }'],
  ['scene', 'mean: no owner asked', 'const h = 2 ** l / 2, c = ownerOf(x + h, y + h, z + h, l, true);', 'const h = 2 ** l / 2, c = OWN_BASE;'],
  // A″ (edit-saved-log §5): a coarse cell's block by any voxel in it.
  ['scene', 'A″: a coarse cell\'s block over its centre (option A)', 'ownerOf(x + h, y + h, z + h, l, true)', 'ownerOf(x + h, y + h, z + h, l)'],
  ['scene', 'A″: the neighbouring cell asked', 'blocks.latestIn(l, lo[0] / side, lo[1] / side, lo[2] / side)', 'blocks.latestIn(l, Math.floor(pt[0] / side), Math.floor(pt[1] / side), Math.floor(pt[2] / side) + 1)'],
  ['scene', 'A″: one level too fine', 'blocks.latestIn(l, lo[0] / side', 'blocks.latestIn(l - 1, 2 * lo[0] / side'],
  ['scene', 'mean: the owner asked at the corner', 'const h = 2 ** l / 2, c = ownerOf(', 'const h = 0, c = ownerOf('],
  ['scene', 'mean: blocks ignored', 'if (c === OWN_BLOCK){ out[0]', 'if (false){ out[0]'],
  ['scene', 'mean: a child\'s mean rounded', 'childColour(c, l, out);\n    return out;', '{ const w = childColour(c, l); out[0] = w & 255; out[1] = w >> 8 & 255; out[2] = w >> 16 & 255; }\n    return out;'],
  ['scene', 'mean: a named child\'s channels swapped', 'if (out){ out[0] = w & 255; out[1] = w >> 8 & 255; out[2] = w >> 16 & 255; }', 'if (out){ out[0] = w >> 16 & 255; out[1] = w >> 8 & 255; out[2] = w & 255; }'],
  ['chunk', 'meanUnder: no level', 'c = colour(x + h, y + h, z + h, level);', 'c = colour(x + h, y + h, z + h);'],
];
test('every mutant of the scene field is caught', async t => {
  const href = f => pathToFileURL(new URL(`../${f}`, import.meta.url).pathname).href;
  const files = { scene: 'scene-core.js', chunk: 'chunk-core.js' };
  const src = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')]));
  const dir = mkdtempSync(join(tmpdir(), 'scene-field-mutants-'));
  const absolute = text => text.replace(/from '\.\/([a-z-]+\.js)'/g, (_, f) => `from '${href(f)}'`);
  try {
    for (const [k, [which, name, from, to]] of MUTANTS.entries()){
      assert.equal(src[which].split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${files[which]}`);
      const file = join(dir, `${k}-${which}.mjs`);
      writeFileSync(file, absolute(src[which].replace(from, to)));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try {
        const S = which === 'scene' ? M : scene, C = which === 'chunk' ? M : chunk;
        checkPoints(S);
        checkWords(S, C, QUICK_CASES, 'mutant');
        bakedSuite(S, C, true);
      } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.slice(0, 160)}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
