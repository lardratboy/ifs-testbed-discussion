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
import { createStore, createClasses, applyG, INV, OH48, FIRST_NODE } from '../dag-core.js';
import { expandChunk, expandWorld, mortonOf, mortonXYZ, packRecord, cellOf, maskOf, poseOf,
         cellBox, CELL_MASK } from '../chunk-core.js';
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
