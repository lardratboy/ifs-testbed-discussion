/* ray-core.js against dense computations (docs/ray-plan.md, decision 8).

   Three layers, each checked by something that shares nothing with it:
   - pages: a page's bricks, read back cell by cell, must be exactly the
     kept cells expandChunk reports (which chunk-core.test.js holds to a
     dense rule oracle), and equal (node, lod) must mean equal bricks;
   - classifyPagesCPU: against a dense grid of everything the ray should
     see, with an "any occupied" pyramid to check that each empty block it
     names really is empty;
   - traceCPU: against a plain voxel DDA (Amanatides–Woo) over the same
     dense grid: the same first voxel, ray for ray. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createCounts, EMPTY } from '../dag-core.js';
import { expandChunk, mortonXYZ } from '../chunk-core.js';
import { createWorld, selectChunks, coverOf, childrenOf, worldSnapshot, createJobRunner, MEAN_DEPTH } from '../stream-core.js';
import { PAGE_WORDS, BRICK_WORDS, KIND_RAY, KIND_RASTER, TREE_WORDS, createBrickPool, installPage, releasePage,
         buildCoverTree, classifyPagesCPU, traceCPU, pageCell, attrAtCPU, hitAttrCPU, createHeap, ATTR_NONE,
         RUN_HEAD } from '../ray-core.js';
import { cellOf } from '../chunk-core.js';
import { colourOf } from '../colours.js';
import { mortonOf } from '../chunk-core.js';
import { SHAPES, fieldOf } from '../experiments/shapes.mjs';
import { loadTestbed, rowsOf, automatonOf } from '../experiments/testbed-corpus.mjs';

const tb = loadTestbed(), ROWS = rowsOf(tb);
function rowWorld(row, L){
  const s = createStore(), a = automatonOf(tb, row.cfgFor(L));
  const { root, D } = s.fromRadix4(L, a.start, a.step, a.accept, a.keyOf);
  return { label: `row ${row.label} ${row.depth}`, store: s, root, D, colour: { kind: 'row', D } };
}
function shapeWorld(name, D){
  const s = createStore(), { root } = s.fromField(D, fieldOf(SHAPES.find(x => x.name === name), D));
  return { label: `${name} D=${D}`, store: s, root, D, colour: { kind: 'shape', name, D } };
}
const holedWorld = () => {
  const s = createStore(), H = [100, 77, 140];
  const { root } = s.fromField(8, (k, x, y, z) => {
    const S = 2 ** k, inside = [x, y, z].every((v, a) => H[a] >= v * S && H[a] < (v + 1) * S);
    return !inside ? 1 : k === 0 ? 0 : -1;
  });
  return { label: 'solid with one hole', store: s, root, D: 8, colour: { kind: 'row', D: 8 } };
};
const WORLDS = () => [shapeWorld('sphere', 8), shapeWorld('terrain', 8), rowWorld(ROWS.find(r => r.axis === 5), 4),
                      rowWorld(ROWS.find(r => r.axis === 3), 4), holedWorld()];
// Every world has a colour (step 6; the holed solid borrows the rows'),
// so its pages carry attribute blocks.
const prep = w => {
  const counts = createCounts(w.store), colour = w.colour || null;
  return { ...w, counts, colourField: colourOf(colour), world: createWorld(w.store, w.root, w.D),
           run: createJobRunner(worldSnapshot(w.store, w.root, w.D, { counts, colour }), colourOf) };
};
// A page's cells, read back from its bricks, packed x | y<<8 | z<<16.
function pageCells(page){
  const bitsOf = new Map();
  page.ids.forEach((id, i) => bitsOf.set(id, page.bits.subarray(16 * i, 16 * i + 16)));
  const out = [];
  for (let b = 0; b < PAGE_WORDS; b++){
    if (!page.grid[b]) continue;
    const bits = bitsOf.get(page.grid[b]), [bx, by, bz] = mortonXYZ(b);
    for (let l = 0; l < 512; l++) if (bits[l >> 5] >>> (l & 31) & 1){
      const [x, y, z] = mortonXYZ(l);
      out.push((8 * bx + x) | (8 * by + y) << 8 | (8 * bz + z) << 16);
    }
  }
  return out.sort((a, b) => a - b);
}

test('pages: every page holds exactly its chunk\'s kept cells, and equal (node, lod) means equal bricks', () => {
  let pages = 0, fulls = 0, shared = 0;
  const brickOf = new Map();
  for (const w of WORLDS().map(prep)){
    for (const lod of [0, 1, 2]){
      const g = 2 ** (w.D - lod - 6), rule = lod ? 'adaptive' : 'any';
      for (let z = 0; z < g; z++) for (let y = 0; y < g; y++) for (let x = 0; x < g; x++){
        const chunk = { lod, cx: x, cy: y, cz: z };
        const page = w.run({ ...chunk, lodRule: rule, kind: 'page' });
        const want = Array.from(expandChunk(w.store, w.root, w.D, chunk, { counts: w.counts, lodRule: rule, cells: true }).cells).sort((a, b) => a - b);
        assert.deepEqual(pageCells(page), want, `${w.label} lod ${lod} chunk ${x},${y},${z}`);
        pages++; if (page.fullChunk) fulls++;
        page.ids.forEach((id, i) => {
          const key = `${w.label}/${id}/${lod}`, bits = Array.from(page.bits.subarray(16 * i, 16 * i + 16)).join();
          if (brickOf.has(key)){ shared++; assert.equal(brickOf.get(key), bits, `${key}: two bricks for one node`); }
          else brickOf.set(key, bits);
        });
      }
    }
  }
  assert.ok(fulls > 0, 'the full-chunk shortcut never ran');
  assert.ok(shared > 50, `only ${shared} bricks were shared`);
  assert.ok(pages > 100);
});

test('the brick pool: one slot per (node, lod), counted by its pages, reused when free', () => {
  const pool = createBrickPool(3);
  assert.deepEqual(pool.acquire(7, 0), { slot: 1, fresh: true });
  assert.deepEqual(pool.acquire(7, 0), { slot: 1, fresh: false });
  assert.deepEqual(pool.acquire(7, 1), { slot: 2, fresh: true }, 'another lod is another brick');
  pool.release(7, 0);
  assert.equal(pool.refs(7, 0), 1);
  pool.release(7, 0);
  assert.equal(pool.refs(7, 0), 0);
  assert.deepEqual(pool.acquire(9, 0), { slot: 1, fresh: true }, 'a freed slot is reused');
  pool.acquire(10, 0);
  assert.throws(() => pool.acquire(11, 0), /pool full/);
  assert.throws(() => pool.release(12, 0), /never acquired/);
  // installPage and releasePage mirror each other.
  const w = prep(rowWorld(ROWS.find(r => r.axis === 5), 4)), big = createBrickPool(1 << 12);
  const pages = [0, 1, 2, 3].map(i => w.run({ lod: 0, cx: i & 1, cy: i >> 1, cz: 0, lodRule: 'any', kind: 'page' }));
  let fresh = 0;
  const slotsOf = pages.map(p => installPage(big, 0, p, () => { fresh++; }));
  assert.equal(fresh, big.size, 'each distinct brick uploaded once');
  slotsOf.forEach((slots, i) => { for (let b = 0; b < PAGE_WORDS; b++) assert.equal(!!slots[b], !!pages[i].grid[b]); });
  pages.forEach(p => releasePage(big, 0, p));
  assert.equal(big.size, 0);
});

/* Inside a brick, an empty cell reports the largest empty aligned block
   around it: in Morton order an aligned 2³ is one byte of the brick and
   an aligned 4³ two whole words (docs/ray-log.md §8). One occupied cell
   at (0,0,0) of a lod-1 page, by hand. */
test('pageCell: the largest empty aligned block inside a brick (cell, 2³, 4³, brick)', () => {
  const tree = new Uint32Array(12); tree[0] = KIND_RAY; tree[1] = 1; tree[2] = 1;    // a top chunk that is one ray page, lod 1
  const pages = new Uint32Array(2 * PAGE_WORDS), bricks = new Uint32Array(2 * BRICK_WORDS);
  pages[PAGE_WORDS + 0] = 1;                       // brick 0 of page 1 is slot 1
  bricks[BRICK_WORDS + 0] = 1;                     // its cell (0,0,0)
  const R = { tree, pages, bricks, top: 0, D: 7 }, at = (x, y, z) => pageCell(R, 0, 0, 0, 0, 2 * x, 2 * y, 2 * z);
  assert.equal(at(0, 0, 0), 0);
  assert.equal(at(1, 1, 1), 2, 'same 2³ as the occupied cell: one cell (2 voxels at lod 1)');
  assert.equal(at(2, 0, 0), 4, 'another 2³ of the same 4³: a 2³ block');
  assert.equal(at(5, 6, 1), 8, 'another 4³ of the brick: a 4³ block');
  assert.equal(at(8, 0, 0), 16, 'an empty brick');
  assert.equal(classifyPagesCPU(R, 10, 12, 2), 8);
  bricks[BRICK_WORDS + 1] = 1 << 31;               // cell 63, the far corner of the first 4³
  assert.equal(at(2, 0, 0), 4, 'a 4³ with a cell elsewhere still skips the empty 2³');
  assert.equal(mortonOf(3, 3, 3), 63);
});

/* ---- classify and trace against the dense world the ray should see ----------
   A scene: a cut, its cover with some residency, and a ray/raster split
   by lod. Its pages go through the pool into flat arrays laid out as the
   textures are. The dense grid marks every voxel inside a kept cell of a
   ray chunk; nothing else is visible to the ray. */
function scene(w, eye, { detail = 2, rayLod = 1, keep = 1, seed = 1 } = {}){
  const sel = selectChunks(w.world, eye, { detail });
  let rnd = seed;
  const r = () => (rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296;
  const pool = [...sel.nodes.values()];
  for (const l of sel.leaves) pool.push(...childrenOf(w.world, l));
  const res = new Set(pool.filter(() => r() < keep).map(c => c.key));
  const fr = coverOf(sel, k => res.has(k));
  const bp = createBrickPool(1 << 14), cap = fr.draw.length + 1;
  const pages = new Uint32Array(PAGE_WORDS * cap), bricks = new Uint32Array(BRICK_WORDS * (bp.capacity + 1));
  // Attributes as the viewer lays them out: run heap indices per grid entry.
  const heap = createHeap(1 << 22), heapWords = new Uint32Array(1 << 22), pageAttr = new Uint32Array(PAGE_WORDS * cap).fill(ATTR_NONE);
  const S = 2 ** w.D, dense = new Uint8Array(S ** 3);
  let next = 1;
  const slotOf = new Map();
  for (const d of fr.draw){
    if (d.lod < rayLod) continue;
    const rule = d.lod ? 'adaptive' : 'any';
    const page = w.run({ lod: d.lod, cx: d.x, cy: d.y, cz: d.z, lodRule: rule, kind: 'page' });
    const slot = next++;
    pages.set(installPage(bp, d.lod, page, (s, bits) => bricks.set(bits, BRICK_WORDS * s)), PAGE_WORDS * slot);
    slotOf.set(d.key, slot);
    if (page.attr){
      const base = heap.alloc(page.attr.length);
      heapWords.set(page.attr, base);
      for (let b = 0; b < PAGE_WORDS; b++) if (page.attrAt[b] !== ATTR_NONE) pageAttr[PAGE_WORDS * slot + b] = base + page.attrAt[b];
    }
    const cells = expandChunk(w.store, w.root, w.D, { lod: d.lod, cx: d.x, cy: d.y, cz: d.z }, { counts: w.counts, lodRule: rule, cells: true }).cells;
    const s = 2 ** d.lod;
    for (const p of cells){
      const X = d.lo[0] + (p & 255) * s, Y = d.lo[1] + (p >> 8 & 255) * s, Z = d.lo[2] + (p >> 16) * s;
      for (let z = Z; z < Z + s; z++) for (let y = Y; y < Y + s; y++) dense.fill(1, X + S * (y + S * z), X + s + S * (y + S * z));
    }
  }
  const tree = buildCoverTree(w.world.top, fr.draw, d => d.lod >= rayLod ? { kind: KIND_RAY, page: slotOf.get(d.key) } : { kind: KIND_RASTER });
  // "Any occupied" pyramid: level k has side S >> k.
  const any = [dense];
  for (let k = 1; (S >> k) >= 1; k++){
    const n = S >> k, prev = any[k - 1], m = S >> (k - 1), out = new Uint8Array(n ** 3);
    for (let z = 0; z < m; z++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++)
      if (prev[x + m * (y + m * z)]) out[(x >> 1) + n * ((y >> 1) + n * (z >> 1))] = 1;
    any.push(out);
  }
  return { R: { tree, pages, bricks, top: w.world.top, D: w.D, pageAttr, heap: heapWords }, dense, any, S, fr,
           rays: fr.draw.filter(d => d.lod >= rayLod).length };
}
// The plain voxel DDA: first voxel the ray enters that the dense grid
// marks, and the distance at which it enters it.
function ddaDense(dense, S, o, d){
  let t0 = 0, t1 = Infinity;
  for (let a = 0; a < 3; a++){
    const ta = -o[a] / d[a], tb = (S - o[a]) / d[a];
    t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
  }
  if (t0 >= t1) return null;
  const c = [0, 1, 2].map(a => { const g = o[a] + t0 * d[a]; let v = Math.floor(g); if (d[a] < 0 && g === v) v--; return Math.max(0, Math.min(S - 1, v)); });
  const step = d.map(v => v > 0 ? 1 : -1), tMax = [0, 1, 2].map(a => (c[a] + (d[a] > 0 ? 1 : 0) - o[a]) / d[a]), tD = d.map(v => Math.abs(1 / v));
  let t = t0;
  for (let i = 0; i < 4 * S; i++){
    if (dense[c[0] + S * (c[1] + S * c[2])]) return { cell: c, t };
    const a = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : (tMax[1] < tMax[2] ? 1 : 2);
    c[a] += step[a];
    if (c[a] < 0 || c[a] >= S) return null;
    t = tMax[a];
    tMax[a] += tD[a];
  }
  throw new Error('dda ran away');
}

test('classifyPagesCPU: 0 exactly on what the ray should see, and every block it skips is empty', () => {
  let rnd = 77;
  const r = () => (rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296;
  let blocks = 0, hits = 0;
  for (const w of WORLDS().slice(0, 4).map(prep)){
    const S = 2 ** w.D;
    for (const [eye, opts] of [[[0.4 * S, 0.55 * S, 0.3 * S], { rayLod: 0 }], [[0.1 * S, 0.9 * S, 0.7 * S], { rayLod: 1, keep: 0.8 }],
                               [[0.5 * S, 0.5 * S, -0.3 * S], { rayLod: 2, keep: 0.6, seed: 9 }]]){
      const sc = scene(w, eye, opts), label = `${w.label} rayLod ${opts.rayLod}`;
      assert.ok(sc.rays > 0, `${label}: no ray chunks`);
      for (let i = 0; i < 60000; i++){
        const x = r() * S | 0, y = r() * S | 0, z = r() * S | 0;
        const size = classifyPagesCPU(sc.R, x, y, z), occ = sc.dense[x + S * (y + S * z)];
        if (size === 0){ assert.equal(occ, 1, `${label}: (${x},${y},${z}) classified occupied, isn't`); hits++; continue; }
        assert.equal(occ, 0, `${label}: (${x},${y},${z}) occupied, classified as a ${size} block`);
        const k = Math.log2(size), n = S >> k;
        assert.ok(Number.isInteger(k) && k <= w.D, `${label}: block size ${size}`);
        assert.equal(sc.any[k][(x >> k) + n * ((y >> k) + n * (z >> k))], 0, `${label}: the ${size} block at (${x},${y},${z}) isn't empty`);
        blocks++;
      }
    }
  }
  assert.ok(hits > 1000 && blocks > 1000, `${hits} hits, ${blocks} blocks`);
});

test('traceCPU: the same first voxel as a plain DDA over the dense world, ray for ray', () => {
  let rnd = 4242;
  const r = () => (rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296;
  let hits = 0, misses = 0, maxSteps = 0;
  for (const w of WORLDS().map(prep)){
    const S = 2 ** w.D;
    for (const [eye, opts] of [[[0.45 * S, 0.62 * S, 0.37 * S], { rayLod: 0 }], [[-0.4 * S, 1.3 * S, 0.2 * S], { rayLod: 1, keep: 0.7 }]]){
      const sc = scene(w, eye, opts), label = `${w.label} rayLod ${opts.rayLod}`;
      for (let i = 0; i < 1500; i++){
        // From the eye, or from random points (inside solids too).
        const o = i % 3 ? eye : [r() * S, r() * S, r() * S];
        const d = [r() - 0.5, r() - 0.5, r() - 0.5], n = Math.hypot(...d), dir = d.map(v => v / n);
        const want = ddaDense(sc.dense, S, o, dir), got = traceCPU(sc.R, o, dir);
        maxSteps = Math.max(maxSteps, got.steps);
        assert.ok(!got.truncated, `${label}: truncated`);
        if (!want){ assert.equal(got.hit, false, `${label}: ray ${i} hit ${got.cell}, the DDA missed`); misses++; continue; }
        assert.ok(got.hit, `${label}: ray ${i} missed, the DDA hit ${want.cell}`);
        assert.deepEqual(got.cell, want.cell, `${label}: ray ${i}`);
        hits++;
      }
    }
  }
  assert.ok(hits > 2000 && misses > 200, `${hits} hits, ${misses} misses`);
});

/* The depth bound (docs/ray-depth-plan.md, decision 1). With tMax, the
   march must hit exactly what the DDA hits before tMax and nothing after
   it, and never take more steps than the unbounded march. tMax is drawn
   around the DDA's own hit distance, so about half the hits fall behind
   it; a ray whose hit is within 1e-6 of the bound is skipped, since the
   two compute t in different orders. */
test('traceCPU with tMax: what the DDA hits before the bound, nothing behind it, and fewer steps', () => {
  let rnd = 31337;
  const r = () => (rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296;
  let kept = 0, cut = 0, misses = 0, saved = 0;
  for (const w of WORLDS().map(prep)){
    const S = 2 ** w.D;
    for (const [eye, opts] of [[[0.45 * S, 0.62 * S, 0.37 * S], { rayLod: 0 }], [[-0.4 * S, 1.3 * S, 0.2 * S], { rayLod: 1, keep: 0.7 }]]){
      const sc = scene(w, eye, opts), label = `${w.label} rayLod ${opts.rayLod}`;
      for (let i = 0; i < 1000; i++){
        const o = i % 3 ? eye : [r() * S, r() * S, r() * S];
        const d = [r() - 0.5, r() - 0.5, r() - 0.5], n = Math.hypot(...d), dir = d.map(v => v / n);
        const want = ddaDense(sc.dense, S, o, dir), full = traceCPU(sc.R, o, dir);
        const tMax = want ? want.t * (0.5 + r()) : r() * 2 * S;
        if (want && Math.abs(want.t - tMax) < 1e-6 * S) continue;
        const got = traceCPU(sc.R, o, dir, 4096, 0, tMax);
        assert.ok(got.steps <= full.steps, `${label}: ray ${i}: ${got.steps} steps bounded, ${full.steps} without`);
        saved += full.steps - got.steps;
        if (!want){ assert.equal(got.hit, false, `${label}: ray ${i} hit ${got.cell}, the DDA missed`); misses++; continue; }
        if (want.t >= tMax){ assert.equal(got.hit, false, `${label}: ray ${i} hit ${got.cell} at ${got.t}, behind tMax ${tMax}`); cut++; continue; }
        assert.ok(got.hit, `${label}: ray ${i} missed, the DDA hit ${want.cell} at ${want.t} < ${tMax}`);
        assert.deepEqual(got.cell, want.cell, `${label}: ray ${i}`);
        assert.equal(got.steps, full.steps, `${label}: ray ${i}: a hit before the bound takes the same march`);
        kept++;
      }
    }
  }
  assert.ok(kept > 500 && cut > 500 && misses > 100 && saved > 0, `${kept} kept, ${cut} cut, ${misses} misses, ${saved} steps saved`);
});

/* ---- attributes (step 6, docs/attrs-plan.md decisions 7–9) -------------------- */

/* Every page's block, read back through attrAtCPU on a one-page tree:
   each shown cell (a record, seam tail included) gives exactly its
   record's word, and every other kept cell gives ATTR_NONE. The block
   sits at a non-zero heap base, as it would in the viewer. */
test('attributes: a page gives each shown cell its record\'s word, and every other cell none', () => {
  let shown = 0, hidden = 0, buriedFull = 0;
  for (const w of WORLDS().map(prep)){
    for (const lod of [0, 1, 2]){
      const g = 2 ** (w.D - lod - 6), rule = lod ? 'adaptive' : 'any';
      for (let z = 0; z < g; z++) for (let y = 0; y < g; y++) for (let x = 0; x < g; x++){
        const chunk = { lod, cx: x, cy: y, cz: z }, label = `${w.label} lod ${lod} chunk ${x},${y},${z}`;
        const page = w.run({ ...chunk, lodRule: rule, kind: 'page' });
        const ex = expandChunk(w.store, w.root, w.D, chunk, { counts: w.counts, lodRule: rule, cells: true, seams: true,
                                                             colour: w.colourField, meanDepth: MEAN_DEPTH });
        assert.ok(page.attr && page.attrAt, `${label}: no attribute block`);
        if (page.fullChunk && !ex.records.length){ buriedFull++; assert.equal(page.attr.length, 0, `${label}: a buried chunk with words`); }
        assert.equal(page.shown, ex.records.length, `${label}: shown cells`);
        const base = 1000, heap = new Uint32Array(base + page.attr.length);
        heap.set(page.attr, base);
        const pageAttr = page.attrAt.map(v => v === ATTR_NONE ? ATTR_NONE : base + v);
        const tree = new Uint32Array(TREE_WORDS); tree[0] = KIND_RAY; tree[1] = lod; tree[2] = 0;
        const R = { tree, pageAttr, heap }, s = 2 ** lod, wordOf = new Map();
        ex.records.forEach((r, j) => wordOf.set(cellOf(r), ex.attrs[j]));
        for (const p of ex.cells){
          const cx = p & 255, cy = p >> 8 & 255, cz = p >> 16, c = mortonOf(cx, cy, cz);
          const got = attrAtCPU(R, 0, 0, 0, 0, cx * s, cy * s, cz * s);
          if (wordOf.has(c)){ if (got !== wordOf.get(c)) assert.fail(`${label}: cell ${c} reads ${got}, its record says ${wordOf.get(c)}`); shown++; }
          else { if (got !== ATTR_NONE) assert.fail(`${label}: unshown cell ${c} reads ${got}`); hidden++; }
        }
        // The block is runs only: 16 mask words a brick, one word a shown cell.
        const runs = page.attrAt.reduce((a, v) => a + (v !== ATTR_NONE), 0);
        assert.equal(page.attr.length, RUN_HEAD * runs + ex.records.length, `${label}: block size`);
      }
    }
  }
  assert.ok(shown > 50000 && hidden > 50000 && buriedFull > 0, `${shown} shown, ${hidden} hidden, ${buriedFull} buried full chunks`);
});

/* A traced hit, from an eye in empty space through a complete all-ray
   cover, enters its cell through a face the records show (or the seam
   tail covers), so it must read that cell's word: the word expandChunk
   gave the record of the cell, in the chunk the cover drew. */
test('attributes: a traced hit reads the word of the cell it hit', () => {
  let rnd = 99;
  const r = () => (rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296;
  let hits = 0;
  for (const w of WORLDS().slice(0, 4).map(prep)){
    const S = 2 ** w.D;
    for (const eye of [[0.45 * S, 0.62 * S, 0.37 * S], [-0.4 * S, 1.3 * S, 0.2 * S]]){
      const sc = scene(w, eye, { rayLod: 0 }), label = w.label;
      if (sc.dense[Math.floor(eye[0]) + S * (Math.floor(eye[1]) + S * Math.floor(eye[2]))]) continue;
      const words = new Map();      // per drawn chunk: cell index → word
      for (let i = 0; i < 1500; i++){
        const d = [r() - 0.5, r() - 0.5, r() - 0.5], n = Math.hypot(...d), dir = d.map(v => v / n);
        const got = traceCPU(sc.R, eye, dir);
        if (!got.hit || got.axis < 0) continue;
        const ch = sc.fr.draw.find(q => [0, 1, 2].every(a => got.cell[a] >= q.lo[a] && got.cell[a] < q.lo[a] + q.size));
        if (!words.has(ch.key)){
          const ex = expandChunk(w.store, w.root, w.D, { lod: ch.lod, cx: ch.x, cy: ch.y, cz: ch.z },
                                 { counts: w.counts, lodRule: ch.lod ? 'adaptive' : 'any', seams: true, colour: w.colourField, meanDepth: MEAN_DEPTH });
          words.set(ch.key, new Map(Array.from(ex.records, (rec, j) => [cellOf(rec), ex.attrs[j]])));
        }
        const c = got.cell.map((v, a) => (v - ch.lo[a]) >> ch.lod), want = words.get(ch.key).get(mortonOf(c[0], c[1], c[2]));
        assert.notEqual(want, undefined, `${label}: ray ${i} hit unshown cell ${c} of ${ch.key}`);
        assert.equal(hitAttrCPU(sc.R, got.cell), want, `${label}: ray ${i} at ${got.cell}`);
        hits++;
      }
    }
  }
  assert.ok(hits > 1500, `${hits} hits`);
});

test('the attribute heap: first fit, no overlaps, coalescing, and index 0 never handed out', () => {
  const h = createHeap(1000), live = new Map();
  let rnd = 5;
  const r = () => (rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296;
  const owner = new Int32Array(1000).fill(-1);
  for (let step = 0; step < 4000; step++){
    if (live.size && r() < 0.45){
      const keys = [...live.keys()], k = keys[r() * keys.length | 0], n = live.get(k);
      h.free(k); live.delete(k); owner.fill(-1, k, k + n);
    } else {
      const n = 1 + (r() * 60 | 0), at = h.alloc(n);
      if (at < 0){ assert.ok(h.capacity - 1 - h.used < n || h.runs > 1, 'refused with room in one run'); continue; }
      assert.ok(at >= 1 && at + n <= 1000, `run ${at}+${n} outside the heap`);
      for (let i = at; i < at + n; i++){ assert.equal(owner[i], -1, `word ${i} handed out twice`); owner[i] = at; }
      live.set(at, n);
    }
  }
  for (const k of [...live.keys()]) h.free(k);
  assert.equal(h.used, 0); assert.equal(h.runs, 1, 'everything freed coalesces back to one run');
  assert.equal(h.alloc(999), 1); assert.equal(h.alloc(1), -1);
  assert.throws(() => h.free(7), /never allocated/);
});
