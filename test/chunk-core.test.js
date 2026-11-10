/* chunk-core.js against block-showroom's own instance record
   (docs/expand-plan.md, "What gets built" 2).

   The oracle is block-showroom's instanceArrays() and expandInstances(),
   run on dense occupancy: they decide face occlusion by a raster walk over
   `occ` and share nothing with the DAG walk, the Morton index or the apron.
   ifsandwhats.md §8.5's golden test is the first one below: the same
   occupancy, both ways, must expand to byte-identical vertex buffers.

   Content: block-showroom specimens of every group (porous), the simple
   shapes (smooth), and one sol-v4 row per axis built straight from its
   automaton (so the chain classifyCPU → dense → instanceArrays is checked
   against automaton → DAG → records). Everything that needs
   ../block-showroom skips with a message without it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createStore, createClasses, createCounts, applyG, INV, OH48, FIRST_NODE } from '../dag-core.js';
import { expandChunk, expandWorld, mortonOf, mortonXYZ, packRecord, cellOf, maskOf, poseOf,
         cellBox, CELL_MASK, LOD_RULES, shownMask, quadsShown } from '../chunk-core.js';
import { showroomAvailable, loadShowroom, STACKS, sampleRecipe } from '../experiments/showroom-corpus.mjs';
import { SHAPES, denseShape } from '../experiments/shapes.mjs';
import { loadTestbed, rowsOf, automatonOf, denseOf } from '../experiments/testbed-corpus.mjs';

const why = showroomAvailable() ? false : '../block-showroom not found (set BLOCK_SHOWROOM)';
const rep = (radix, n) => Array.from({ length: n }, () => ({ radix, gap: 0 }));
const popcount = m => { let n = 0; while (m){ n += m & 1; m >>>= 1; } return n; };

/* ---- helpers ------------------------------------------------------------ */

// Our records, from any set of chunks, as block-showroom's (raster cell,
// mask) pairs on the lod's grid of side N, sorted by cell.
function ourPairs(chunks, N){
  const out = [];
  for (const c of chunks) for (const r of c.records){
    const [x, y, z] = mortonXYZ(cellOf(r));
    const X = c.origin[0] / c.cellSize + x, Y = c.origin[1] / c.cellSize + y, Z = c.origin[2] / c.cellSize + z;
    out.push([X + N * (Y + N * Z), maskOf(r)]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}
// Theirs: every cell instanceArrays emits that shows a face.
function theirPairs(rec){
  const out = [];
  for (let c = 0; c < rec.count; c++) if (rec.masks[c]) out.push([rec.cells[c], rec.masks[c]]);
  return out.sort((a, b) => a[0] - b[0]);
}
// Our pairs dressed as a block-showroom record, so its own expandInstances
// can expand them; the axis table and bounds are borrowed from theirs.
function asShowroomRecord(pairs, theirs){
  return { cells: Uint32Array.from(pairs, p => p[0]), masks: Uint8Array.from(pairs, p => p[1]),
           orbitIdx: null, orbitOrder: 0, count: pairs.length, N: theirs.N,
           centers: theirs.centers, cellSize: theirs.cellSize,
           quads: pairs.reduce((a, p) => a + popcount(p[1]), 0), bounds: theirs.bounds };
}
/* Pair lists can hold a million entries; assert.deepEqual would format a
   diff of all of them on failure, which took minutes in the mutation run.
   This names the first difference instead. */
function samePairs(got, want, label){
  const n = Math.min(got.length, want.length);
  for (let i = 0; i < n; i++)
    if (got[i][0] !== want[i][0] || got[i][1] !== want[i][1])
      assert.fail(`${label}: pair ${i} is [${got[i]}], want [${want[i]}]`);
  assert.equal(got.length, want.length, `${label}: pair count`);
}
const bytesOf = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const filledOf = occ => occ.reduce((a, v) => a + v, 0);

// Dense "any" downsample by 2^l: a coarse cell is set if any voxel under it is.
function anyDownsample(occ, R, l){
  const s = 1 << l, N = R >> l, out = new Uint8Array(N ** 3);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
    if (occ[x + R * (y + R * z)]) out[(x >> l) + N * ((y >> l) + N * (z >> l))] = 1;
  return out;
}
// Dense g·block about its own centre, out[g·p] = in[p] (as in dag-core.test.js).
function transformDense(blk, s, e){
  const out = new Uint8Array(s ** 3), h = s - 1;
  for (let z = 0; z < s; z++) for (let y = 0; y < s; y++) for (let x = 0; x < s; x++){
    const w = applyG([2 * x - h, 2 * y - h, 2 * z - h], e);
    out[(w[0] + h) / 2 + s * ((w[1] + h) / 2 + s * ((w[2] + h) / 2))] = blk[x + s * (y + s * z)];
  }
  return out;
}

/* The R ≤ 64 corpus: everything fits one chunk at lod 0. Specimens of
   every group on both binary stacks at 64, plus 16 (smaller than a chunk,
   so the walk starts at the root and the index has high bits zero). */
async function smallCorpus(){
  const core = await loadShowroom(), out = [];
  for (let sym = 0; sym < core.GROUPS.length; sym++)
    for (const stack of ['bin6', 'quad3', 'tower4']){
      const { P, levels } = sampleRecipe(core, 700 + sym, STACKS[stack], { sym });
      const { occ, R } = core.buildBlock(P, levels);
      out.push({ label: `${stack} sym=${P.sym} arch=${P.arch} field=${P.field}`, occ, R, levels });
    }
  for (const sh of SHAPES) out.push({ label: `shape ${sh.name}`, occ: denseShape(sh, 64).occ, R: 64, levels: rep(2, 6) });
  const tb = loadTestbed(), seen = new Set();
  for (const row of rowsOf(tb)){
    if (seen.has(row.axis)) continue;
    seen.add(row.axis);
    const cfg = row.cfgFor(3), a = automatonOf(tb, cfg);
    out.push({ label: `row ${row.label} ${row.depth}`, occ: denseOf(tb, cfg, 3), R: 64, levels: rep(2, 6), auto: a });
  }
  return { core, out };
}

/* ---- the tests ---------------------------------------------------------- */

test('records: Morton is a bijection on 64³, and the fields round-trip', () => {
  const seen = new Uint8Array(1 << 18);
  for (let z = 0; z < 64; z++) for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++){
    const i = mortonOf(x, y, z);
    assert.ok(i <= CELL_MASK && !seen[i], `index ${i} for ${x},${y},${z}`);
    seen[i] = 1;
    assert.deepEqual(mortonXYZ(i), [x, y, z]);
  }
  // Octant-major: the top 3 bits are the 32³ octant, bx | by<<1 | bz<<2.
  assert.equal(mortonOf(32, 0, 0) >> 15, 1);
  assert.equal(mortonOf(0, 32, 0) >> 15, 2);
  assert.equal(mortonOf(0, 0, 32) >> 15, 4);
  for (const [c, m, p] of [[0, 1, 0], [CELL_MASK, 63, 47], [12345, 42, 31]]){
    const r = packRecord(c, m, p);
    assert.ok(r < 2 ** 30, 'bits 30-31 stay spare');
    assert.deepEqual([cellOf(r), maskOf(r), poseOf(r)], [c, m, p]);
  }
});

test('golden: block-showroom expands our records to the same bytes as its own record (R <= 64)', { skip: why }, async () => {
  const { core, out } = await smallCorpus();
  let meshes = 0, quads = 0;
  for (const { label, occ, R, levels, auto } of out){
    const s = createStore();
    const { root, D } = auto ? s.fromRadix4(3, auto.start, auto.step, auto.accept, auto.keyOf) : s.fromDense(occ, R);
    if (auto) assert.equal(root, s.fromDense(occ, R).root, `${label}: automaton DAG = dense DAG`);
    const chunk = expandChunk(s, root, D, { lod: 0 });

    // Records are sorted, carry a face each, and leave the spare bits clear.
    for (let i = 0; i < chunk.count; i++){
      const r = chunk.records[i];
      assert.ok(maskOf(r) !== 0 && r < 2 ** 30, `${label}: record ${i}`);
      if (i) assert.ok(cellOf(r) > cellOf(chunk.records[i - 1]), `${label}: walk order is Morton order`);
    }
    const theirs = core.instanceArrays(occ, 0, filledOf(occ), levels, R);
    const want = theirPairs(theirs), got = ourPairs([chunk], R);
    samePairs(got, want, `${label}: (cell, mask) pairs`);
    assert.equal(chunk.occupied, theirs.count, `${label}: occupied cells, buried included`);
    assert.equal(chunk.quads, theirs.quads, `${label}: quads`);

    const a = core.expandInstances(theirs), b = core.expandInstances(asShowroomRecord(got, theirs));
    for (const k of ['pos', 'col', 'nrm', 'idx'])
      assert.ok(bytesOf(a[k]).equals(bytesOf(b[k])), `${label}: ${k} buffers differ`);
    meshes++; quads += a.quads;
  }
  assert.ok(meshes >= 44, `only ${meshes} meshes compared`);
  assert.ok(quads > 1e5, 'the corpus drew almost nothing');
});

test('chunk borders: an R=128 world in 2³ chunks draws exactly the whole world\'s faces', { skip: why }, async () => {
  const core = await loadShowroom(), worlds = [];
  for (const sym of [0, 3, 9]){
    const { P, levels } = sampleRecipe(core, 800 + sym, STACKS.bin7, { sym });
    worlds.push({ label: `bin7 sym=${sym}`, occ: core.buildBlock(P, levels).occ });
  }
  for (const name of ['sphere', 'gyroid', 'half-space'])
    worlds.push({ label: `shape ${name}`, occ: denseShape(SHAPES.find(x => x.name === name), 128).occ });

  for (const { label, occ } of worlds){
    const s = createStore(), { root, D } = s.fromDense(occ, 128);
    const theirs = core.instanceArrays(occ, 0, filledOf(occ), rep(2, 7), 128);
    const want = theirPairs(theirs);
    const apron = expandWorld(s, root, D, 0);
    assert.ok(apron.length > 1, `${label}: the world should span several chunks`);
    samePairs(ourPairs(apron, 128), want, `${label}: apron chunks = whole world`);

    // Closed borders: the same cells, every mask a superset, and the only
    // extra faces are ones that lie on a chunk border.
    const closed = ourPairs(expandWorld(s, root, D, 0, { border: 'closed' }), 128);
    const byCell = new Map(want);
    for (const [cell, m] of closed){
      const x = cell % 128, y = (cell >> 7) % 128, z = cell >> 14;
      const onBorder = [x, y, z].some(v => v === 63 || v === 64);
      const w = byCell.get(cell);
      if (w === undefined){ assert.ok(onBorder, `${label}: closed drew interior cell ${cell}`); continue; }
      assert.equal(m & w, w, `${label}: closed lost a face at ${cell}`);
      if (m !== w) assert.ok(onBorder, `${label}: closed added a face off the border at ${cell}`);
    }
  }
});

test('LOD: lod l equals instanceArrays on a dense "any" downsample (R=128, l = 1, 2)', { skip: why }, async () => {
  const core = await loadShowroom();
  const { P, levels } = sampleRecipe(core, 901, STACKS.bin7, { sym: 2 });
  const cases = [{ label: 'bin7 sym=2', occ: core.buildBlock(P, levels).occ },
                 { label: 'shape torus', occ: denseShape(SHAPES.find(x => x.name === 'torus'), 128).occ }];
  for (const { label, occ } of cases){
    const s = createStore(), { root, D } = s.fromDense(occ, 128);
    for (const l of [1, 2]){
      const N = 128 >> l, down = anyDownsample(occ, 128, l);
      const theirs = core.instanceArrays(down, 0, filledOf(down), rep(2, 7 - l), N);
      const chunks = expandWorld(s, root, D, l);
      assert.equal(chunks.length, 1, `${label} lod ${l}: one chunk`);
      assert.equal(chunks[0].cellSize, 1 << l);
      samePairs(ourPairs(chunks, N), theirPairs(theirs), `${label} lod ${l}`);
      assert.equal(chunks[0].occupied, filledOf(down), `${label} lod ${l}: occupied`);
    }
  }
  /* Several chunks at lod > 0: a 256³ sphere at lod 1 is 2³ chunks of
     2-voxel cells, so chunk origins (64 cells = 128 voxels apart) and the
     apron both run at a coarse level. The mutation run had both
     surviving until this case was added (docs/expand-log.md). */
  const occ = denseShape(SHAPES.find(x => x.name === 'sphere'), 256).occ;
  const s = createStore(), { root, D } = s.fromDense(occ, 256);
  const down = anyDownsample(occ, 256, 1);
  const chunks = expandWorld(s, root, D, 1);
  assert.equal(chunks.length, 8);
  assert.deepEqual(chunks[7].origin, [128, 128, 128]);
  samePairs(ourPairs(chunks, 128), theirPairs(core.instanceArrays(down, 0, filledOf(down), rep(2, 7), 128)), 'sphere 256 lod 1');
});

test('poses: one per 8³ brick, and undoing it gives one block per class', { skip: why }, async () => {
  const core = await loadShowroom();
  let movedBricks = 0, sharedClasses = 0;
  for (const sym of [1, 4, 6, 8]){
    const { P, levels } = sampleRecipe(core, 950 + sym, STACKS.bin6, { sym });
    const { occ, R } = core.buildBlock(P, levels);
    const s = createStore(), { root, D } = s.fromDense(occ, R), classes = createClasses(s, OH48);
    const chunk = expandChunk(s, root, D, { lod: 0 }, { classes });
    const poseOfBrick = new Map(), blockOfClass = new Map(), posesOfClass = new Map();
    for (const r of chunk.records){
      const brick = cellOf(r) >> 9;
      if (!poseOfBrick.has(brick)) poseOfBrick.set(brick, poseOf(r));
      assert.equal(poseOf(r), poseOfBrick.get(brick), `sym=${sym}: brick ${brick} has two poses`);
    }
    for (const [brick, pose] of poseOfBrick){
      const [bx, by, bz] = mortonXYZ(brick << 9).map(v => v >> 3);
      let id = root;   // the brick's node: three octants down from the 64³ root
      for (let k = 2; k >= 0; k--) id = s.child(id, (bx >> k & 1) | (by >> k & 1) << 1 | (bz >> k & 1) << 2);
      assert.ok(id >= FIRST_NODE, 'a brick with records is a real node');
      const blk = new Uint8Array(512);
      for (let z = 0; z < 8; z++) for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++)
        blk[x + 8 * (y + 8 * z)] = occ[(8 * bx + x) + R * ((8 * by + y) + R * (8 * bz + z))];
      const canon = transformDense(blk, 8, INV[pose]).join('');
      const c = classes.cls(id);
      if (!blockOfClass.has(c)){ blockOfClass.set(c, canon); posesOfClass.set(c, new Set()); }
      assert.equal(canon, blockOfClass.get(c), `sym=${sym}: brick ${brick} undone by pose ${pose}`);
      posesOfClass.get(c).add(pose);
      if (pose) movedBricks++;
    }
    for (const ps of posesOfClass.values()) if (ps.size > 1) sharedClasses++;
  }
  // Not vacuous: symmetric specimens really do reuse bricks in new orientations.
  assert.ok(movedBricks > 100, `only ${movedBricks} bricks carry a non-identity pose`);
  assert.ok(sharedClasses > 20, `only ${sharedClasses} classes appear in more than one pose`);
});

test('cellBox and empty chunks', () => {
  const s = createStore(), occ = new Uint8Array(128 ** 3);
  occ[5 + 128 * (70 + 128 * 127)] = 1;          // one voxel, in chunk (0,1,1)
  const { root, D } = s.fromDense(occ, 128);
  assert.equal(expandWorld(s, root, D, 0).length, 1);
  const c = expandChunk(s, root, D, { lod: 0, cx: 0, cy: 1, cz: 1 });
  assert.equal(c.count, 1);
  assert.equal(maskOf(c.records[0]), 63);
  assert.deepEqual(cellBox(c, c.records[0]), [5, 70, 127, 1]);
  const up = expandChunk(s, root, D, { lod: 2 });
  assert.deepEqual(cellBox(up, up.records[0]), [4, 68, 124, 4]);
  assert.equal(expandChunk(s, root, D, { lod: 0, cx: 1 }).count, 0);
  assert.equal(expandChunk(s, root, D, { lod: 0, cx: -1 }).count, 0);
  // A world smaller than a chunk (side 32 at lod 2) lives in chunk 0 only.
  assert.equal(expandChunk(s, root, D, { lod: 2, cx: 1 }).count, 0);
  assert.equal(expandChunk(s, root, D, { lod: 2, cz: 1 }).count, 0);
});

/* ---- coverage-preserving LOD (docs/coverage-plan.md) --------------------
   The oracle downsamples dense occupancy with plain loops: it counts each
   coarse cell's voxels, finds a cell's brick by dividing its coordinates
   by 8, and applies each rule as the plan states it. It shares nothing
   with the DAG walk, the counts or the brick buffer; what it does share is
   the specification: the two formulas for k, and the tie-break shuffle,
   which is written out again here from its definition. */
const TIE = (() => {
  const h = i => { let x = Math.imul(i + 0x9e37, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return (x ^ x >>> 16) >>> 0; };
  const order = [...Array(512).keys()].sort((a, b) => h(a) - h(b) || a - b), rank = new Array(512);
  order.forEach((i, r) => { rank[i] = r; });
  return rank;
})();
// Morton index of a cell inside its brick, interleaved by hand: x bit b
// goes to bit 3b, y to 3b+1, z to 3b+2.
const localMorton = (x, y, z) => { let m = 0; for (let b = 0; b < 3; b++) m |= (x >> b & 1) << 3 * b | (y >> b & 1) << 3 * b + 1 | (z >> b & 1) << 3 * b + 2; return m; };

function ruleDownsample(occ, R, l, rule, depth = 2 ** l){
  const N = R >> l, v = 8 ** l, cnt = new Float64Array(N ** 3), out = new Uint8Array(N ** 3);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
    if (occ[x + R * (y + R * z)]) cnt[(x >> l) + N * ((y >> l) + N * (z >> l))]++;
  if (rule === 'any' || rule === 'majority'){
    for (let i = 0; i < cnt.length; i++) out[i] = rule === 'any' ? +(cnt[i] > 0) : +(2 * cnt[i] >= v);
    return out;
  }
  const B = Math.min(8, N), nb = N / B, n = B ** 3;
  for (let bz = 0; bz < nb; bz++) for (let by = 0; by < nb; by++) for (let bx = 0; bx < nb; bx++){
    const list = [];
    let C = 0;
    for (let z = 0; z < B; z++) for (let y = 0; y < B; y++) for (let x = 0; x < B; x++){
      const i = (bx * B + x) + N * ((by * B + y) + N * (bz * B + z));
      if (cnt[i]){ list.push({ i, c: cnt[i], t: TIE[localMorton(x, y, z)] }); C += cnt[i]; }
    }
    if (!list.length) continue;
    // adaptive: s independent samples per cell explain the occupied share
    // q = list.length / n at density p, and a ray crosses s^(1/3) of them.
    const p = C / (n * v), q = list.length / n;
    if (rule === 'adaptive' || rule === 'shadow')
      depth = q >= 1 || p >= 1 ? 2 ** l : Math.min(2 ** l, Math.max(1, Math.cbrt(Math.log(1 - q) / Math.log(1 - p))));
    let k = rule === 'volume' ? Math.round(C / v) : Math.round(n * (1 - (1 - p) ** depth));
    k = Math.min(k, list.length);
    list.sort((a, b) => b.c - a.c || a.t - b.t);
    for (let j = 0; j < k; j++) list[j].kept = true;
    // shadow: also the best cell (most voxels, then the lowest tie rank) of
    // every column of the brick, along x, y or z, in which adaptive kept
    // nothing. Columns by their two other coordinates, in dense cells.
    if (rule === 'shadow') for (let a = 0; a < 3; a++){
      const cols = new Map();
      for (const e of list){
        const c = [e.i % N, Math.floor(e.i / N) % N, Math.floor(e.i / (N * N))];
        const key = c.filter((_, b) => b !== a).join(',');
        const col = cols.get(key) || { kept: false, best: null };
        if (e.kept) col.kept = true;
        if (!col.best || e.c > col.best.c || (e.c === col.best.c && e.t < col.best.t)) col.best = e;
        cols.set(key, col);
      }
      for (const col of cols.values()) if (!col.kept) out[col.best.i] = 1;
    }
    for (const e of list) if (e.kept) out[e.i] = 1;
  }
  return out;
}
// Every kept cell of a world, from opts.cells, as a dense grid of side N.
function keptGrid(chunks, N){
  const out = new Uint8Array(N ** 3);
  for (const c of chunks){
    const [ox, oy, oz] = c.origin.map(o => o / c.cellSize);
    for (const p of c.cells) out[(ox + (p & 255)) + N * ((oy + (p >> 8 & 255)) + N * (oz + (p >> 16)))] = 1;
  }
  return out;
}
// A plane through the cube, one voxel thick along z, leaning in x and y.
function tiltedSheet(R){
  const occ = new Uint8Array(R ** 3);
  for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
    const z = Math.floor(R / 4 + 0.31 * x + 0.17 * y);
    if (z < R) occ[x + R * (y + R * z)] = 1;
  }
  return occ;
}
// The voxels of a ball that touch the outside: a closed one-voxel shell,
// what mesh-vdag's --hollow writes.
function sphereSkin(R){
  const occ = new Uint8Array(R ** 3), c = (R - 1) / 2, r2 = (0.42 * R) ** 2;
  const inside = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < R && y < R && z < R && (x - c) ** 2 + (y - c) ** 2 + (z - c) ** 2 <= r2;
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
    if (inside(x, y, z) && !(inside(x + 1, y, z) && inside(x - 1, y, z) && inside(x, y + 1, z) && inside(x, y - 1, z) && inside(x, y, z + 1) && inside(x, y, z - 1)))
      occ[x + R * (y + R * z)] = 1;
  return occ;
}
function firstDiff(a, b){ for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return i; return -1; }

const ruleCases = () => {
  const cases = [
    { label: 'random p=0.3 R=64', occ: (() => { let s = 7; const o = new Uint8Array(64 ** 3); for (let i = 0; i < o.length; i++){ s ^= s << 13; s ^= s >>> 17; s ^= s << 5; o[i] = (s >>> 0) / 4294967296 < 0.3 ? 1 : 0; } return o; })(), R: 64 },
    { label: 'shape shell R=128', occ: denseShape(SHAPES.find(x => x.name === 'shell'), 128).occ, R: 128 },
    { label: 'shape gyroid R=128', occ: denseShape(SHAPES.find(x => x.name === 'gyroid'), 128).occ, R: 128 },
    // One voxel thick, where adaptive drops cells with nothing behind them
    // (docs/lodacne.md): the sparse cases a per-brick rule needs, since
    // dense content caps every rule at "keep all".
    { label: 'tilted sheet R=64', occ: tiltedSheet(64), R: 64 },
    { label: 'sphere skin R=64', occ: sphereSkin(64), R: 64 },
  ];
  const tb = loadTestbed(), seen = new Set();
  for (const row of rowsOf(tb)){
    if (seen.has(row.axis) || seen.size >= 3) continue;
    seen.add(row.axis);
    cases.push({ label: `row ${row.label} ${row.depth}`, occ: denseOf(tb, row.cfgFor(3), 3), R: 64 });
  }
  return cases;
};

/* Lod 4 at R = 64 makes the whole world a 4³-cell brick, smaller than 8³,
   so n is 64, not 512: the mutation run had n fixed at 512 surviving until
   it was added (docs/coverage-log.md). */
test('LOD rules: the kept cells equal a dense rule downsample (lod 1–3, and 4 below a full brick)', () => {
  for (const { label, occ, R } of ruleCases()){
    const s = createStore(), { root, D } = s.fromDense(occ, R), counts = createCounts(s);
    let voxels = 0;
    for (const v of occ) voxels += v;
    for (const rule of LOD_RULES) for (const l of R === 64 ? [1, 2, 3, 4] : [1, 2, 3]){
      const N = R >> l, want = ruleDownsample(occ, R, l, rule);
      const chunks = expandWorld(s, root, D, l, { lodRule: rule, counts, cells: true });
      const got = keptGrid(chunks, N), i = firstDiff(got, want);
      assert.equal(i, -1, `${label} ${rule} lod ${l}: cell ${i} is ${got[i]}, want ${want[i]}`);
      // keptVoxels: the true voxels under the kept cells, summed densely.
      let under = 0;
      for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
        if (occ[x + R * (y + R * z)] && want[(x >> l) + N * ((y >> l) + N * (z >> l))]) under++;
      assert.equal(chunks.reduce((a, c) => a + c.keptVoxels, 0), under, `${label} ${rule} lod ${l}: keptVoxels`);
      if (rule === 'any') assert.equal(under, voxels);
    }
    // The experiment's knob: opacity with m = 2 instead of 2^l.
    for (const l of [2, 3]){
      const got = keptGrid(expandWorld(s, root, D, l, { lodRule: 'opacity', counts, cells: true, rayDepth: 2 }), R >> l);
      const i = firstDiff(got, ruleDownsample(occ, R, l, 'opacity', 2));
      assert.equal(i, -1, `${label} opacity m=2 lod ${l}: cell ${i}`);
    }
  }
});

test('LOD rules: records equal instanceArrays on the downsample, across chunk borders', { skip: why }, async () => {
  const core = await loadShowroom();
  const { P, levels } = sampleRecipe(core, 901, STACKS.bin7, { sym: 2 });
  const cases = [{ label: 'bin7 sym=2', occ: core.buildBlock(P, levels).occ, R: 128 },
                 { label: 'shape shell R=128', occ: denseShape(SHAPES.find(x => x.name === 'shell'), 128).occ, R: 128 },
                 // 2³ chunks at lod 1: the apron runs through per-brick choices.
                 { label: 'shape shell R=256', occ: denseShape(SHAPES.find(x => x.name === 'shell'), 256).occ, R: 256, lods: [1] },
                 { label: 'shape gyroid R=256', occ: denseShape(SHAPES.find(x => x.name === 'gyroid'), 256).occ, R: 256, lods: [1] }];
  for (const { label, occ, R, lods = [1, 2] } of cases){
    const s = createStore(), { root, D } = s.fromDense(occ, R), counts = createCounts(s), classes = createClasses(s, OH48);
    for (const rule of LOD_RULES) for (const l of lods){
      const N = R >> l, down = ruleDownsample(occ, R, l, rule);
      const theirs = core.instanceArrays(down, 0, filledOf(down), rep(2, D - l), N);
      const chunks = expandWorld(s, root, D, l, { lodRule: rule, counts, classes });
      if (R === 256) assert.equal(chunks.length, 8, `${label}: 2³ chunks`);
      samePairs(ourPairs(chunks, N), theirPairs(theirs), `${label} ${rule} lod ${l}`);
    }
  }
});

test('LOD rules: at lod 0 every rule is "any", and volume holds each brick within half a cell', () => {
  const occ = denseShape(SHAPES.find(x => x.name === 'gyroid'), 128).occ;
  const s = createStore(), { root, D } = s.fromDense(occ, 128), counts = createCounts(s);
  const any0 = expandWorld(s, root, D, 0);
  for (const rule of LOD_RULES){
    const r0 = expandWorld(s, root, D, 0, { lodRule: rule, counts });
    assert.equal(r0.length, any0.length);
    r0.forEach((c, i) => assert.ok(bytesOf(c.records).equals(bytesOf(any0[i].records)), `${rule} lod 0 chunk ${i}`));
  }
  for (const l of [1, 2]){
    const v = 8 ** l, N = 128 >> l, B = 8, nb = N / B;
    const got = keptGrid(expandWorld(s, root, D, l, { lodRule: 'volume', counts, cells: true }), N);
    const kept = new Float64Array(nb ** 3), truth = new Float64Array(nb ** 3);
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++)
      if (got[x + N * (y + N * z)]) kept[(x >> 3) + nb * ((y >> 3) + nb * (z >> 3))] += v;
    for (let z = 0; z < 128; z++) for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++)
      if (occ[x + 128 * (y + 128 * z)]) truth[(x >> (l + 3)) + nb * ((y >> (l + 3)) + nb * (z >> (l + 3)))]++;
    for (let b = 0; b < kept.length; b++)
      assert.ok(Math.abs(kept[b] - truth[b]) <= v / 2, `lod ${l} brick ${b}: kept ${kept[b]}, true ${truth[b]}`);
  }
});

/* The plan's worked example (decision 6), by hand: a flat 1-voxel sheet,
   seen at lod 2. Each brick it crosses is 32³ voxels holding 32² of them,
   spread over 64 coarse cells of 16 voxels each. majority keeps none
   (16 < 32), volume keeps 1024 / 64 = 16, and opacity keeps
   round(512·(1 − (31/32)^4)) = 61 of the 64 cells.
   At lod 4 the whole 64³ world is one brick of 4³ cells (n = 64, not
   512), and the sheet crosses 16 of them with 256 voxels each: majority
   keeps 0, volume 4096 / 4096 = 1, opacity round(64·(1 − (63/64)^16)) = 14.
   This case is what catches n fixed at 512, which gives 16.
   adaptive is the one that does badly here, by design: it reads the
   sheet's occupied share (q = 1/8 at lod 2) as s = log(7/8) / log(31/32)
   ≈ 4.2 independent samples per cell and so m ≈ 1.61, keeping 26 cells,
   because it assumes correlation is the same along every axis and a
   sheet is perfectly correlated in two of them. At lod 4, q = 1/4 gives
   m ≈ 2.63 and 3 of 16 (docs/coverage-findings.md). shadow gives every
   cell back: each is the only cell of its column along y (docs/lodacne.md). */
test('LOD rules: a flat sheet keeps 0, 16, 61, 26, 64, 64 cells per brick at lod 2, and 0, 1, 14, 3, 16, 16 at lod 4', () => {
  const R = 64, occ = new Uint8Array(R ** 3);
  for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) occ[x + R * (y + R * 37)] = 1;
  const s = createStore(), { root, D } = s.fromDense(occ, R), counts = createCounts(s);
  const want = { majority: 0, volume: 16, opacity: 61, adaptive: 26, any: 64, shadow: 64 };
  const want4 = { majority: 0, volume: 1, opacity: 14, adaptive: 3, any: 16, shadow: 16 };
  for (const rule of LOD_RULES){
    const [c] = expandWorld(s, root, D, 2, { lodRule: rule, counts, cells: true }).concat([{ occupied: 0 }]);
    assert.equal(c.occupied, 4 * want[rule], `${rule}: 4 bricks × ${want[rule]}`);
    const [c4] = expandWorld(s, root, D, 4, { lodRule: rule, counts, cells: true }).concat([{ occupied: 0 }]);
    assert.equal(c4.occupied, want4[rule], `${rule} lod 4: one brick of 4³`);
  }
});

/* What shadow promises (docs/lodacne.md §6 A), checked on the job's own
   cells rather than through the oracle: it keeps every cell adaptive keeps;
   each 8³ brick's projection along x, y and z is its occupied cells'; so the
   whole world's projection along each axis is any's, and no axis-aligned
   hole opens at any lod. The worlds where that matters are the one-voxel
   ones, and adaptive must open holes in them or the case proves nothing. */
test('LOD rules: shadow keeps adaptive\'s cells and every brick\'s shadow, so no axis-aligned hole opens', () => {
  const proj = (grid, N, B) => {
    // Per axis, per brick, which columns hold a cell: keyed (axis, brick, u, v).
    const out = new Set();
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++){
      if (!grid[x + N * (y + N * z)]) continue;
      const b = `${Math.floor(x / B)},${Math.floor(y / B)},${Math.floor(z / B)}`;
      out.add(`x ${b} ${y % B},${z % B}`); out.add(`y ${b} ${x % B},${z % B}`); out.add(`z ${b} ${x % B},${y % B}`);
    }
    return out;
  };
  const world = (grid, N) => {
    const out = [new Uint8Array(N * N), new Uint8Array(N * N), new Uint8Array(N * N)];
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++)
      if (grid[x + N * (y + N * z)]){ out[0][y + N * z] = 1; out[1][x + N * z] = 1; out[2][x + N * y] = 1; }
    return out;
  };
  let adaptiveHoles = 0;
  for (const { label, occ, R } of ruleCases()){
    const s = createStore(), { root, D } = s.fromDense(occ, R), counts = createCounts(s);
    for (const l of [1, 2, 3]){
      const N = R >> l, B = Math.min(8, N);
      const grid = rule => keptGrid(expandWorld(s, root, D, l, { lodRule: rule, counts, cells: true }), N);
      const any = grid('any'), adaptive = grid('adaptive'), shadow = grid('shadow');
      for (let i = 0; i < N ** 3; i++) if (adaptive[i]) assert.equal(shadow[i], 1, `${label} lod ${l}: shadow dropped adaptive's cell ${i}`);
      const want = proj(any, N, B), got = proj(shadow, N, B);
      assert.equal(got.size, want.size, `${label} lod ${l}: a brick's shadow changed`);
      for (const k of want) assert.ok(got.has(k), `${label} lod ${l}: column ${k} lost its cell`);
      const wa = world(any, N), ws = world(shadow, N), wd = world(adaptive, N);
      for (let a = 0; a < 3; a++) for (let i = 0; i < N * N; i++){
        assert.equal(ws[a][i], wa[a][i], `${label} lod ${l}: a hole along axis ${a} at ${i}`);
        if (wa[a][i] && !wd[a][i]) adaptiveHoles++;
      }
    }
  }
  assert.ok(adaptiveHoles > 0, 'adaptive opened no hole in any case: the test would pass without shadow');
});

/* Mutants of chunk-core.js's shadow rule, the job-core way: each is one
   string replaced in the module's text, written to a numbered temp file,
   imported, and held to the dense oracle on the cases where shadow acts.
   The oracle states the rule as "the best cell of each column in which
   adaptive keeps nothing", the code as "the best cell of each column":
   the run found them equal (addShadow's comment says why), so refilling
   every column isn't a mutant any more, it's the code.
   Each must be caught, and its text must occur exactly once, so change a
   mutant along with the code. */
const SHADOW_MUTANTS = [
  ['ties to the higher rank', 'TIE_RANK[local[i]] < TIE_RANK[local[b]]', 'TIE_RANK[local[i]] > TIE_RANK[local[b]]'],
  ['the emptier cell wins', 'count[i] > count[b] ||', 'count[i] < count[b] ||'],
  ['an axis forgotten', 'shadowColumn(128 + (x | y << 3), i, local, count);', ';'],
  ['columns shared by two axes', 'shadowColumn(64 + (x | z << 3), i, local, count);', 'shadowColumn(x | z << 3, i, local, count);'],
  ['x decoded wrong', 'const x = (l & 1) | (l >> 2 & 2) | (l >> 4 & 4)', 'const x = (l & 1) | (l >> 3 & 2) | (l >> 4 & 4)'],
  ['the last cell never a best', 'for (let i = 0; i < m; i++){\n    // The local Morton', 'for (let i = 0; i < m - 1; i++){\n    // The local Morton'],
  ['z decoded wrong', 'z = (l >> 2 & 1) | (l >> 4 & 2) | (l >> 6 & 4)', 'z = (l >> 2 & 1) | (l >> 4 & 2) | (l >> 5 & 4)'],
  ['never called', "if (ctx.rule === 'shadow') addShadow(", 'if (false) addShadow('],
  ['k as opacity', "if (rule === 'adaptive' || rule === 'shadow') depth", "if (rule === 'adaptive') depth"],
];
test('LOD rules: every mutant of the shadow rule is caught', async t => {
  const src = readFileSync(new URL('../chunk-core.js', import.meta.url), 'utf8');
  // Every relative import made absolute, since the copy lives in a temp folder.
  const abs = text => text.replace(/from '\.\/([\w-]+\.js)'/g, (_, f) => `from '${pathToFileURL(new URL(`../${f}`, import.meta.url).pathname).href}'`);
  const cases = ruleCases().filter(c => /sheet|skin|random/.test(c.label)).map(({ label, occ, R }) => {
    const s = createStore(), { root, D } = s.fromDense(occ, R);
    return { label, s, root, D, R, want: [1, 2, 3].map(l => ruleDownsample(occ, R, l, 'shadow')) };
  });
  const run = M => {
    for (const { label, s, root, D, R, want } of cases){
      const counts = createCounts(s);
      for (const l of [1, 2, 3]){
        const got = keptGrid(M.expandWorld(s, root, D, l, { lodRule: 'shadow', counts, cells: true }), R >> l);
        const i = firstDiff(got, want[l - 1]);
        if (i >= 0) throw new Error(`${label} lod ${l}: cell ${i} is ${got[i]}, want ${want[l - 1][i]}`);
      }
    }
  };
  run({ expandWorld });                                   // the real one passes
  const dir = mkdtempSync(join(tmpdir(), 'shadow-mutants-'));
  try {
    for (const [k, [name, from, to]] of SHADOW_MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in chunk-core.js`);
      const file = join(dir, `${k}.mjs`);
      writeFileSync(file, abs(src.replace(from, to)));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { run(M); } catch (e) { caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('LOD rules: an unknown rule, or a rule without counts, is refused', () => {
  const s = createStore(), { root, D } = s.fromDense(new Uint8Array(512).fill(1), 8);
  assert.throws(() => expandChunk(s, root, D, { lod: 1 }, { lodRule: 'mode' }), /unknown lodRule/);
  assert.throws(() => expandChunk(s, root, D, { lod: 1 }, { lodRule: 'volume' }), /needs opts.counts/);
  assert.throws(() => expandChunk(s, root, D, { lod: 1 }, { seams: true }), /seams need opts.counts/);
});

/* ---- seams between lods (docs/stream-plan.md, decision 11) ---------------
   The oracle works on dense grids only: ruleDownsample gives the kept
   cells at lod l, a face is hidden when the kept neighbour across it
   exists anywhere in the world (the apron, without chunks), and a coarse
   cell is full when plain loops count 8^(l+1) voxels under it. From those
   it names every main record (cell, mask) and every tail cell of every
   chunk. shownMask with all six sides open must then be the 'closed'
   expansion's mask, cell for cell, except for the buried boundary cells
   the full test drops; and the main records must not move at all. */
function seamOracle(occ, R, l, rule){
  const N = R >> l, M = N >> 1, G = ruleDownsample(occ, R, l, rule), full = new Float64Array(M ** 3);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
    if (occ[x + R * (y + R * z)]) full[(x >> (l + 1)) + M * ((y >> (l + 1)) + M * (z >> (l + 1)))]++;
  const inside = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < N && y < N && z < N;
  const at = (x, y, z) => inside(x, y, z) && G[x + N * (y + N * z)] === 1;
  const fullAt = (x, y, z) => inside(x, y, z) && full[(x >> 1) + M * ((y >> 1) + M * (z >> 1))] === 8 ** (l + 1);
  const D6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const main = new Map(), tail = new Set(), closed = new Map();     // keyed by absolute cell index
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++){
    if (!at(x, y, z)) continue;
    const lx = x & 63, ly = y & 63, lz = z & 63, key = x + N * (y + N * z);
    const onSide = [lx === 63, lx === 0, ly === 63, ly === 0, lz === 63, lz === 0];
    let m = 0, b = 0, cracks = false;
    D6.forEach(([dx, dy, dz], f) => {
      if (!at(x + dx, y + dy, z + dz)) m |= 1 << f;
      if (onSide[f]){ b |= 1 << f; if (!fullAt(x + dx, y + dy, z + dz)) cracks = true; }
    });
    if (m) main.set(key, m);
    else if (b && cracks) tail.add(key);
    if (m | b) closed.set(key, m | b);
  }
  return { N, main, tail, closed };
}
const absKey = (c, r, N) => {
  const [x, y, z] = mortonXYZ(cellOf(r)), o = c.origin.map(v => v / c.cellSize);
  return (o[0] + x) + N * ((o[1] + y) + N * (o[2] + z));
};

test('seams: main records are unchanged, the tail is exactly the oracle\'s, and all-open equals closed', () => {
  const tb = loadTestbed(), row = rowsOf(tb).find(r => r.axis === 5);
  const cases = [
    ...['sphere', 'terrain', 'gyroid'].map(n => ({ label: `${n} R=128 lod 0`, occ: denseShape(SHAPES.find(x => x.name === n), 128).occ, R: 128, l: 0 })),
    ...['sphere', 'terrain'].map(n => ({ label: `${n} R=256 lod 1`, occ: denseShape(SHAPES.find(x => x.name === n), 256).occ, R: 256, l: 1 })),
    { label: `row ${row.label} R=256 lod 1`, occ: denseOf(tb, row.cfgFor(4), 4), R: 256, l: 1 },
  ];
  let tails = 0, dropped = 0;
  for (const { label, occ, R, l } of cases){
    const rule = l ? 'adaptive' : 'any';
    const s = createStore(), { root, D } = s.fromDense(occ, R), counts = createCounts(s);
    const plain = expandWorld(s, root, D, l, { lodRule: rule, counts });
    const seamed = expandWorld(s, root, D, l, { lodRule: rule, counts, seams: true });
    const closedX = expandWorld(s, root, D, l, { lodRule: rule, counts, border: 'closed' });
    assert.equal(seamed.length, 8, `${label}: 2³ chunks`);
    const { N, main, tail, closed } = seamOracle(occ, R, l, rule);
    const gotMain = new Map(), gotTail = new Set(), gotClosed = new Map();
    seamed.forEach((c, i) => {
      // The viewer's triangle count, against the mask the shader shows, on every set of open sides.
      for (let open = 0; open < 64; open++){
        let want = 0;
        const n = open ? c.records.length : c.count;
        for (let j = 0; j < n; j++){ const m = shownMask(c.records[j], open); for (let s = 0; s < 6; s++) want += m >> s & 1; }
        assert.equal(quadsShown(c.quads, c.openQuads, open), want, `${label} chunk ${c.chunk}: faces shown under open sides ${open}`);
      }
      assert.ok(bytesOf(c.records.subarray(0, c.borderStart)).equals(bytesOf(plain[i].records)), `${label} chunk ${c.chunk}: main records moved`);
      assert.equal(c.records.length, c.borderStart + c.borderCount);
      c.records.forEach((r, j) => {
        const k = absKey(c, r, N);
        if (j < c.borderStart) gotMain.set(k, maskOf(r));
        else { assert.equal(maskOf(r), 0, `${label}: a tail record has a mask`); gotTail.add(k); }
        gotClosed.set(k, shownMask(r, 63));
      });
    });
    for (const c of closedX) for (const r of c.records){
      const k = absKey(c, r, N);
      if (!gotClosed.has(k)){ assert.ok(!tail.has(k)); dropped++; }
      else assert.equal(gotClosed.get(k), maskOf(r), `${label}: all-open mask differs from closed at cell ${k}`);
    }
    assert.deepEqual([...gotMain].sort((a, b) => a[0] - b[0]), [...main].sort((a, b) => a[0] - b[0]), `${label}: main`);
    assert.deepEqual([...gotTail].sort((a, b) => a - b), [...tail].sort((a, b) => a - b), `${label}: tail`);
    assert.equal(gotClosed.size + [...closed.keys()].filter(k => !gotClosed.has(k)).length, closed.size);
    tails += tail.size;
  }
  // Both halves must have happened, or the test proves nothing.
  assert.ok(tails > 1000, `only ${tails} tail cells`);
  assert.ok(dropped > 1000, `only ${dropped} cells dropped by the full test`);
});

/* The lemma the tail test rests on (stream-plan.md): a coarse cell whose
   voxels are all present is kept by every rule, at every lod. *any* and
   *majority* keep it by definition; the per-brick rules keep at least
   round(n·p) ≥ (full cells) and sort full cells first. Checked on the
   dense oracle, so it holds for the specification, not just the code
   (the LOD rule tests hold the code to the oracle). */
test('seams: a completely full coarse cell is kept by every rule at every lod', () => {
  const tb = loadTestbed(), row = rowsOf(tb).find(r => r.axis === 0);
  const cases = [
    { label: 'sphere', occ: denseShape(SHAPES.find(x => x.name === 'sphere'), 128).occ, R: 128 },
    { label: 'gyroid', occ: denseShape(SHAPES.find(x => x.name === 'gyroid'), 128).occ, R: 128 },
    { label: 'terrain', occ: denseShape(SHAPES.find(x => x.name === 'terrain'), 128).occ, R: 128 },
    { label: `row ${row.label}`, occ: denseOf(tb, row.cfgFor(3), 3), R: 64 },
  ];
  let fullCells = 0;
  for (const { label, occ, R } of cases) for (const rule of LOD_RULES) for (const l of [1, 2, 3]){
    const N = R >> l, cnt = new Float64Array(N ** 3), kept = ruleDownsample(occ, R, l, rule);
    for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
      if (occ[x + R * (y + R * z)]) cnt[(x >> l) + N * ((y >> l) + N * (z >> l))]++;
    for (let i = 0; i < cnt.length; i++) if (cnt[i] === 8 ** l){
      fullCells++;
      assert.equal(kept[i], 1, `${label} ${rule} lod ${l}: full cell ${i} dropped`);
    }
  }
  assert.ok(fullCells > 10000);
});
