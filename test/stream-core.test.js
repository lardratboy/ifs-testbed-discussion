/* stream-core.js: the cut, the cover and the streamer (docs/stream-plan.md,
   "What gets built" 10).

   The cut is checked against a brute force that shares nothing with it:
   it visits every chunk of every lod of the world, finds each chunk's node
   by its own walk, measures its own distance, and calls a chunk a leaf when
   it is non-empty, unsplit, and every ancestor is split. The cover is
   checked by its properties over random residency sets, and by hand on
   the cases the plan names. The streamer runs in experiments/stream-sim.mjs
   (real jobs, virtual clock), and every simulated frame is held to the
   invariants the plan promises: no overlap, nothing drawn that isn't
   resident, budgets kept, nothing wanted or drawn evicted, and §6's tiny
   cache with no holes.

   Edits come by three roads: a block log, a scene log, and the one log for
   both (log-core.js, docs/onelog-plan.md step 2). Each road has its flights
   against a twin rebuilt from scratch, "same stamp, same bytes" on every
   chunk, one root a frame, and mutants of its tailer and runner. A saved
   world (a flattened clay, baked) takes the one log too (docs/edit-saved-plan.md
   §8): its untouched chunks, cached from the baked base before the first op,
   must equal any chunk built after it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createStore, createCounts, createClasses, OH48, EMPTY, FIRST_NODE } from '../dag-core.js';
import { expandChunk } from '../chunk-core.js';
import { createWorld, selectChunks, coverOf, childrenOf, keyOf, createStreamer, worldSnapshot,
         createJobRunner, clearance, solidDepth, SIDES, DEFAULTS, MEAN_DEPTH, chooseKinds, chunkFootprint,
         stampOf, createPaint, createTailer, selectForest, coverForest, forestKey } from '../stream-core.js';
import { createUniverse } from '../universe-core.js';
import * as U from '../universe-core.js';
import { applyG, INV } from '../dag-core.js';
import { aimAt, boxOf, createBlockTable, editedField, BREAK, place } from '../edit-core.js';
import { buildClay, clayDesc } from '../clay-core.js';
import { attrOf8 } from '../attr-core.js';
import { colourOf } from '../colours.js';
import { createSim, line, still, after as waitThen, TEST_COST } from '../experiments/stream-sim.mjs';
import { SHAPES, fieldOf } from '../experiments/shapes.mjs';
import { loadTestbed, rowsOf, automatonOf } from '../experiments/testbed-corpus.mjs';
import { buildScatter, scatterDesc, groundOf } from '../scatter-core.js';
import { bakeScene, sceneField, prepared as preparedChild, importWorld, contentBox } from '../scene-core.js';
import { createBaked } from '../baked-core.js';
import { prune, storeView, importSame } from '../dag-core.js';
import { PROPER } from '../scatter-core.js';
import { solidBaked } from './baked-worlds.js';
import { createOneLog, createOneTable, LOG_WORDS, BLOCK } from '../log-core.js';
import { flatten } from '../flatten-core.js';
import { sixBitWords } from '../vdag-core.js';

/* ---- worlds --------------------------------------------------------------- */
const tb = loadTestbed(), ROWS = rowsOf(tb);
function rowWorld(row, L){
  const s = createStore(), a = automatonOf(tb, row.cfgFor(L));
  const { root, D } = s.fromRadix4(L, a.start, a.step, a.accept, a.keyOf);
  return { label: `row ${row.label} ${row.depth} L=${L}`, store: s, root, D, colour: { kind: 'row', D } };
}
function shapeWorld(name, D){
  const s = createStore(), { root } = s.fromField(D, fieldOf(SHAPES.find(x => x.name === name), D));
  return { label: `${name} D=${D}`, store: s, root, D, colour: { kind: 'shape', name, D } };
}
const SEED_ROW = ROWS.find(r => r.axis === 5), GRAPH_ROW = ROWS.find(r => r.axis === 3);
const prepared = new Map();
function prep(w){
  if (!prepared.has(w.label)){
    const counts = createCounts(w.store), classes = createClasses(w.store, OH48);
    // memo: every simulated job's result, shared by every test that flies
    // this world, so each chunk is expanded once per run of the file.
    prepared.set(w.label, { ...w, counts, world: createWorld(w.store, w.root, w.D), memo: new Map(),
                            snap: worldSnapshot(w.store, w.root, w.D, { counts, classes, colour: w.colour || null }) });
  }
  return prepared.get(w.label);
}

/* ---- the brute-force cut ---------------------------------------------------- */
function bruteLeaves(store, root, D, eye, K, minLod, lock = null){
  const top = Math.max(0, D - 6), out = new Set();
  const nodeOf = (lod, x, y, z) => {
    let id = root;
    for (let k = D - 1; k >= lod + 6 && id >= FIRST_NODE; k--){
      const b = k - lod - 6;
      id = store.child(id, (x >> b & 1) | (y >> b & 1) << 1 | (z >> b & 1) << 2);
    }
    return id;
  };
  const split = (lod, x, y, z) => {
    const S = 64 * 2 ** lod;
    const gap = (v, lo) => Math.max(lo - v, 0, v - (lo + S));
    // Locked: split every chunk above the lock, wherever it is (stream-core §1, LOCKED).
    if (lock != null) return lod > lock;
    return lod > minLod && Math.hypot(gap(eye[0], x * S), gap(eye[1], y * S), gap(eye[2], z * S)) < K * S;
  };
  for (let lod = top; lod >= 0; lod--){
    const g = Math.max(1, 2 ** (D - lod - 6));
    for (let z = 0; z < g; z++) for (let y = 0; y < g; y++) for (let x = 0; x < g; x++){
      if (nodeOf(lod, x, y, z) === EMPTY || split(lod, x, y, z)) continue;
      let reached = true;
      for (let j = lod + 1; j <= top && reached; j++) reached = split(j, x >> (j - lod), y >> (j - lod), z >> (j - lod));
      if (reached) out.add(keyOf(lod, x, y, z));
    }
  }
  return out;
}
// The leaf holding voxel point p, by descending the selection; null in empty space.
function leafAt(sel, p){
  let c = sel.root;
  const inBox = (c, p) => [0, 1, 2].every(a => p[a] >= c.lo[a] && p[a] < c.lo[a] + c.size);
  if (!c || !inBox(c, p)) return null;
  while (c.kids){
    const k = c.kids.find(k => inBox(k, p));
    if (!k) return null;
    c = k;
  }
  return c;
}
const EYES = D => { const s = 2 ** D; return [[s / 2, s / 2, s / 2], [s * 0.1, s * 0.93, s * 0.4], [s * 0.77, 3, s * 0.21], [-s / 3, s / 2, s * 1.2], [s * 0.5, s * 0.62, s * 0.5]]; };

test('the cut equals a brute force over every chunk of every lod, and partitions the voxels', () => {
  for (const w of [shapeWorld('sphere', 10), shapeWorld('terrain', 10), rowWorld(SEED_ROW, 5), rowWorld(GRAPH_ROW, 5)]){
    const { world, counts } = prep(w);
    for (const eye of EYES(w.D)) for (const K of [1, 1.5, 2, 3]) for (const minLod of [0, 2]){
      const sel = selectChunks(world, eye, { detail: K, maxChunks: Infinity, minLod });
      const want = bruteLeaves(w.store, w.root, w.D, eye, K, minLod);
      const got = new Set(sel.leaves.map(l => l.key));
      const label = `${w.label} eye ${eye.map(Math.round)} K=${K} minLod=${minLod}`;
      assert.equal(got.size, sel.leaves.length, `${label}: a leaf twice`);
      assert.deepEqual([...got].sort(), [...want].sort(), label);
      // Disjoint by construction (no leaf is split); covering, by counts.
      assert.equal(sel.leaves.reduce((a, l) => a + counts.of(l.id), 0), counts.of(w.root), `${label}: voxels`);
      for (let i = 1; i < sel.leaves.length; i++) assert.ok(sel.leaves[i - 1].dist <= sel.leaves[i].dist, `${label}: order`);
    }
  }
});

test('the cut: maxChunks is a hard cap, refuses the farthest splits, and changes nothing when it doesn\'t bind', () => {
  const w = rowWorld(SEED_ROW, 8), { world } = prep(w), eye = EYES(w.D)[4];
  const free = selectChunks(world, eye, { detail: 3, maxChunks: Infinity });
  const same = selectChunks(world, eye, { detail: 3, maxChunks: free.leaves.length });
  assert.equal(same.capped, 0);
  assert.deepEqual(same.leaves.map(l => l.key), free.leaves.map(l => l.key));
  for (const cap of [1, 8, 100, 300, free.leaves.length - 1]){
    const sel = selectChunks(world, eye, { detail: 3, maxChunks: cap });
    assert.ok(sel.leaves.length <= cap, `cap ${cap}: ${sel.leaves.length} leaves`);
    assert.ok(sel.capped > 0, `cap ${cap} should bind`);
    // The finest lod reached never gets finer as the cap tightens.
    const finest = Math.min(...sel.leaves.map(l => l.lod));
    assert.ok(finest >= Math.min(...free.leaves.map(l => l.lod)));
  }
  assert.equal(selectChunks(world, eye, { maxChunks: 1 }).leaves.length, 1, 'cap 1 keeps just the top chunk');
});

/* Under a binding cap the order of splits decides the cut. The reference
   is the rule as the plan states it, done the slow way: rescan the whole
   frontier for the chunk with the smallest dist / size, split it if it
   wants to and fits, else make it a leaf. Eyes avoid simple fractions, so
   no two frontier chunks tie. */
test('the cut: under a cap, splits go to the chunk that looks largest first', () => {
  const w = rowWorld(SEED_ROW, 8), { world } = prep(w), s = 2 ** w.D;
  for (const eye of [[0.4137 * s, 0.6211 * s, 0.5309 * s], [0.1173 * s, 0.9067 * s, 0.3391 * s]]) for (const cap of [40, 150, 400]){
    const gap = (v, lo, S) => Math.max(lo - v, 0, v - (lo + S));
    const dist = c => { const S = 64 * 2 ** c.lod; return Math.hypot(gap(eye[0], c.x * S, S), gap(eye[1], c.y * S, S), gap(eye[2], c.z * S, S)); };
    const rank = c => dist(c) / (64 * 2 ** c.lod);
    let frontier = [{ lod: world.top, x: 0, y: 0, z: 0, id: w.root }];
    const leaves = [];
    while (frontier.length){
      let b = 0;
      for (let i = 1; i < frontier.length; i++) if (rank(frontier[i]) < rank(frontier[b])) b = i;
      const c = frontier.splice(b, 1)[0];
      const kids = c.lod > 0 && dist(c) < 3 * 64 * 2 ** c.lod ? childrenOf(world, c) : null;
      if (kids && leaves.length + frontier.length + kids.length <= cap) frontier.push(...kids);
      else leaves.push(keyOf(c.lod, c.x, c.y, c.z));
    }
    const sel = selectChunks(world, eye, { detail: 3, maxChunks: cap });
    assert.ok(sel.capped > 0, `cap ${cap} should bind`);
    assert.deepEqual(sel.leaves.map(l => l.key).sort(), leaves.sort(), `eye ${eye.map(Math.round)} cap ${cap}`);
  }
});

test('the cut: face neighbours differ by at most one lod when detail >= 1, and not always below', () => {
  let worst1 = 0;
  for (const w of [shapeWorld('sphere', 11), rowWorld(SEED_ROW, 8)]){
    const { world } = prep(w);
    for (const K of [0.5, 0.75, 1, 1.5, 2, 3]) for (const eye of EYES(w.D)){
      const sel = selectChunks(world, eye, { detail: K, maxChunks: Infinity });
      let worst = 0;
      for (const c of sel.leaves) SIDES.forEach(([dx, dy, dz]) => {
        for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++){
          const u = (i + 0.5) / 4 * c.size, v = (j + 0.5) / 4 * c.size;
          const p = [0, 1, 2].map(a => {
            const d = [dx, dy, dz][a];
            if (d) return d > 0 ? c.lo[a] + c.size + 0.5 : c.lo[a] - 0.5;
            const free = [0, 1, 2].filter(b => ![dx, dy, dz][b]);
            return c.lo[a] + (a === free[0] ? u : v);
          });
          const n = leafAt(sel, p);
          if (n) worst = Math.max(worst, Math.abs(n.lod - c.lod));
        }
      });
      if (K >= 1) assert.ok(worst <= 1, `${w.label} K=${K} eye ${eye.map(Math.round)}: neighbours ${worst} lods apart`);
      else worst1 = Math.max(worst1, worst);
    }
  }
  assert.ok(worst1 >= 2, 'below K = 1 some eye should break 2:1 (the bound is not slack)');
});

/* ---- the cover ---------------------------------------------------------------- */
const ancestors = c => { const out = []; for (let a = c.parent; a; a = a.parent) out.push(a.key); return out; };
function checkCover(sel, resident, fr, label){
  const drawn = new Set(fr.draw.map(d => d.key));
  assert.equal(drawn.size, fr.draw.length, `${label}: drawn twice`);
  for (const d of fr.draw){
    assert.ok(resident.has(d.key), `${label}: ${d.key} drawn but not resident`);
    // Nothing drawn under something drawn: walk the cut's parents, and for
    // a child of a leaf (a merge fallback) its parent is in the cut.
    for (const a of ancestors(d)) assert.ok(!drawn.has(a), `${label}: ${d.key} drawn under ${a}`);
  }
  // Complete beats finer: a resident ancestor always stands in for an
  // incomplete region, so a leaf can only be a hole with none above it.
  for (const h of fr.holes)
    for (const a of ancestors(h)) assert.ok(!resident.has(a), `${label}: hole ${h.key} under resident ${a}`);
  let drawnLeaves = 0;
  for (const l of sel.leaves) if (drawn.has(l.key)) drawnLeaves++;
  assert.equal(drawnLeaves + fr.up + fr.down + fr.holes.length, sel.leaves.length, `${label}: leaves unaccounted`);
}
/* A forest's cover: each tree by checkCover, with the cache's keys of its world
   as its residency, and the forest's lists as the trees' put together. */
function checkForestCover(fsel, resident, fr, label){
  assert.equal(fr.trees.length, fsel.trees.length, `${label}: a cover a tree`);
  let draws = 0, holes = 0;
  for (const [i, t] of fsel.trees.entries()){
    const local = new Set();
    for (const k of resident) if (k.startsWith(t.key + '/')) local.add(k.slice(t.key.length + 1));
    checkCover(t.sel, local, fr.trees[i], `${label} tree ${i}`);
    draws += fr.trees[i].draw.length; holes += fr.trees[i].holes.length;
  }
  assert.equal(fr.draw.length, draws, `${label}: the forest draws what its trees draw`);
  assert.equal(fr.holes.length, holes, `${label}: and holes what they hole`);
  for (const d of fr.draw){
    assert.ok(resident.has(d.key), `${label}: ${d.key} drawn but not resident`);
    assert.equal(d.key, d.world + '/' + d.chunk.key, `${label}: a draw's key is its world chunk's`);
  }
}
function openBrute(world, fr){
  const nodeOf = (lod, x, y, z) => {
    let id = world.root;
    for (let k = world.D - 1; k >= lod + 6 && id >= FIRST_NODE; k--){
      const b = k - lod - 6;
      id = world.store.child(id, (x >> b & 1) | (y >> b & 1) << 1 | (z >> b & 1) << 2);
    }
    return id;
  };
  const drawn = new Set(fr.draw.map(d => d.key));
  return fr.draw.map(d => {
    const g = 2 ** (world.D - d.lod - 6);
    let open = 0;
    SIDES.forEach(([dx, dy, dz], f) => {
      const x = d.x + dx, y = d.y + dy, z = d.z + dz;
      if (Math.min(x, y, z) < 0 || Math.max(x, y, z) >= g) return;
      if (nodeOf(d.lod, x, y, z) !== EMPTY && !drawn.has(keyOf(d.lod, x, y, z))) open |= 1 << f;
    });
    return open;
  });
}

test('the cover: by hand (everything, nothing, split, merge, partial, top only)', () => {
  const w = shapeWorld('sphere', 9), { world } = prep(w), s = 2 ** 9;      // top lod 3
  const near = selectChunks(world, [s * 0.5, s * 0.9, s * 0.5], { detail: 2 });
  const far = selectChunks(world, [s * 4, s * 4, s * 4], { detail: 2 });
  assert.equal(far.leaves.length, 1);
  const set = keys => { const r = new Set(keys); return k => r.has(k); };
  const lk = sel => sel.leaves.map(l => l.key);
  // Everything resident: draw exactly the leaves.
  let fr = coverOf(near, set(lk(near)));
  assert.deepEqual(fr.draw.map(d => d.key).sort(), lk(near).sort());
  assert.equal(fr.up + fr.down + fr.holes.length, 0);
  // Nothing resident: nothing drawn, every leaf a hole.
  fr = coverOf(near, set([]));
  assert.equal(fr.draw.length, 0); assert.equal(fr.holes.length, near.leaves.length);
  // Only the top chunk: it stands in for every leaf.
  fr = coverOf(near, set([near.root.key]));
  assert.deepEqual(fr.draw.map(d => d.key), [near.root.key]);
  assert.equal(fr.up, near.leaves.length); assert.equal(fr.maxUp, 3 - Math.min(...near.leaves.map(l => l.lod)));
  // Split: the far view's leaf (the top chunk) is resident, the near view
  // wants its descendants, all but one of which have arrived.
  const nearKeys = lk(near), missing = nearKeys[0];
  fr = coverOf(near, set([near.root.key, ...nearKeys.slice(1)]));
  assert.deepEqual(fr.draw.map(d => d.key), [near.root.key], 'one missing leaf keeps the parent up');
  // Merge: the far view wants the top chunk; only the near view's leaves are resident.
  const nearLod2 = near.root.kids.map(k => k.key);
  fr = coverOf(far, set(nearLod2));
  assert.deepEqual(fr.draw.map(d => d.key).sort(), nearLod2.slice().sort());
  assert.equal(fr.down, 1);
  // Partial: one child of the top chunk missing and nothing else up there.
  fr = coverOf(far, set(nearLod2.slice(1)));
  assert.equal(fr.holes.length, 1);
  assert.deepEqual(fr.draw.map(d => d.key).sort(), nearLod2.slice(1).sort());
  checkCover(near, new Set([near.root.key, ...nearKeys.slice(1)]), coverOf(near, set([near.root.key, ...nearKeys.slice(1)])), 'split');
  assert.ok(missing);
});

test('the cover: random residency never overlaps, accounts for every leaf, and opens exactly the right sides', () => {
  let rnd = 12345;
  const r = () => (rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296;
  for (const w of [shapeWorld('sphere', 10), rowWorld(SEED_ROW, 5), shapeWorld('half-space', 10)]){
    const { world } = prep(w);
    for (const eye of EYES(w.D)) for (const K of [1.5, 2, 3]){
      const sel = selectChunks(world, eye, { detail: K });
      // The pool a residency set is drawn from: the cut, plus every leaf's children.
      const pool = [...sel.nodes.values()];
      for (const l of sel.leaves) pool.push(...childrenOf(world, l));
      for (const p of [0, 0.3, 0.7, 0.95, 1]){
        const res = new Set(pool.filter(() => r() < p).map(c => c.key));
        const fr = coverOf(sel, k => res.has(k));
        const label = `${w.label} K=${K} p=${p}`;
        checkCover(sel, res, fr, label);
        assert.deepEqual(fr.draw.map(d => d.open), openBrute(world, fr), `${label}: open sides`);
        if (sel.leaves.every(l => res.has(l.key))) assert.equal(fr.holes.length, 0);
      }
    }
  }
});

/* ---- the eye's clearance ---------------------------------------------------------
   Against a brute force over every voxel of a dense world: exact when the
   budget allows, never above the truth when it doesn't. */
test('clearance: the nearest voxel exactly, or a lower bound when the budget runs out', () => {
  let rnd = 99;
  const r = () => (rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296;
  for (const w of [shapeWorld('terrain', 6), shapeWorld('gyroid', 6), rowWorld(SEED_ROW, 3)]){
    const { world } = prep(w), R = 2 ** w.D, occ = w.store.expand(w.root, w.D), vox = [];
    for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) if (occ[x + R * (y + R * z)]) vox.push([x, y, z]);
    for (let i = 0; i < 60; i++){
      const eye = [(r() * 1.4 - 0.2) * R, (r() * 1.4 - 0.2) * R, (r() * 1.4 - 0.2) * R];
      if (i < 4) eye[0] = R / 2;                       // on the root's middle plane: the first version's 0
      let truth = Infinity;
      for (const [x, y, z] of vox){
        const g = (v, lo) => Math.max(lo - v, 0, v - lo - 1);
        truth = Math.min(truth, Math.hypot(g(eye[0], x), g(eye[1], y), g(eye[2], z)));
      }
      const full = clearance(world, eye, 1e9), cut = clearance(world, eye, 20);
      assert.ok(full.exact && Math.abs(full.d - truth) < 1e-9, `${w.label} eye ${eye}: ${full.d}, want ${truth}`);
      assert.ok(cut.d <= truth + 1e-9, `${w.label}: a budgeted answer above the truth`);
    }
  }
});

/* How deep in rock the eye is (solidDepth, the fly speed's scale inside a solid):
   against a brute force over every empty voxel of a dense world and the world's
   walls. 0 in air and outside; exact with the budget, never above it without. Half
   the eyes are put in solid voxels, since that's what it's for, and a world with a
   solid block of 24³ has whole solid nodes for it to skip. */
test('solidDepth: the nearest air or wall exactly, 0 in air, a lower bound on a budget', () => {
  let rnd = 7;
  const r = () => (rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296;
  const block = (() => {
    const D = 6, R = 64, occ = new Uint8Array(R ** 3);
    for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
      occ[x + R * (y + R * z)] = (x >= 4 && x < 60 && y < 40 && z >= 8 && z < 64) || (x % 7 === 0 && z % 5 === 0) ? 1 : 0;
    const store = createStore(), { root } = store.fromDense(occ, R);
    return { label: 'block', store, root, D };
  })();
  for (const w of [shapeWorld('terrain', 6), shapeWorld('gyroid', 6), rowWorld(SEED_ROW, 3), block]){
    const R = 2 ** w.D, occ = w.store.expand(w.root, w.D), air = [], rock = [];
    for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) (occ[x + R * (y + R * z)] ? rock : air).push([x, y, z]);
    const world = { store: w.store, root: w.root, D: w.D };
    let inRock = 0, deep = 0;
    for (let i = 0; i < 80; i++){
      const v = rock.length && i % 2 ? rock[Math.floor(r() * rock.length)] : null;
      const eye = v ? v.map(c => c + 0.05 + 0.9 * r()) : [(r() * 1.4 - 0.2) * R, (r() * 1.4 - 0.2) * R, (r() * 1.4 - 0.2) * R];
      if (i === 2) eye[0] = R / 2;
      const outside = eye.some(c => c <= 0 || c >= R);
      let truth = outside ? 0 : Math.min(...eye, ...eye.map(c => R - c));
      for (const [x, y, z] of air){
        const g = (c, lo) => Math.max(lo - c, 0, c - lo - 1);
        truth = Math.min(truth, Math.hypot(g(eye[0], x), g(eye[1], y), g(eye[2], z)));
      }
      const full = solidDepth(world, eye, 1e9), cut = solidDepth(world, eye, 3);
      assert.ok(full.exact && Math.abs(full.d - truth) < 1e-9, `${w.label} eye ${eye}: ${full.d}, want ${truth}`);
      assert.ok(cut.d <= truth + 1e-9, `${w.label}: a budgeted answer above the truth`);
      if (truth > 0) inRock++; if (truth > 2) deep++;
    }
    assert.ok(inRock >= 20, `${w.label}: only ${inRock} eyes in rock`);
    if (w === block) assert.ok(deep >= 5, `the block: only ${deep} eyes deep in it`);
  }
});

/* ---- the job ------------------------------------------------------------------ */
/* The runner is expandChunk plus the buried-chunk shortcut, so it must
   equal expandChunk on every chunk, and the shortcut must actually fire:
   a D = 9 terrain has solid chunks below the surface (y < 0.25·side)
   whose neighbours are solid too. */
test('a job on the snapshot is the same expandChunk as on the store, buried-chunk shortcut included', () => {
  let shortcuts = 0;
  // A solid world with one empty voxel inside: that chunk is 262,143/262,144
  // full, its neighbours are full, and it must still be walked, because the
  // six cells around the hole show a face each.
  const holed = (() => {
    const s = createStore(), H = [100, 77, 140];
    const { root } = s.fromField(8, (k, x, y, z) => {
      const S = 2 ** k, inside = [x, y, z].every((v, a) => H[a] >= v * S && H[a] < (v + 1) * S);
      return !inside ? 1 : k === 0 ? 0 : -1;
    });
    return { label: 'solid with one hole D=8', store: s, root, D: 8 };
  })();
  for (const w of [shapeWorld('terrain', 8), shapeWorld('terrain', 9), shapeWorld('box', 8), holed]){
    // The runner's words too (step 6): the same field, resolved from the
    // snapshot's descriptor, at the runner's meanDepth.
    const { snap, counts } = prep(w), run = createJobRunner(snap, colourOf), classes = createClasses(w.store, OH48);
    const colour = colourOf(w.colour || null);
    for (const lod of [0, 1, 2]){
      const g = 2 ** (w.D - lod - 6);
      for (let z = 0; z < g; z++) for (let y = 0; y < g; y++) for (let x = 0; x < g; x++){
        const job = { lod, cx: x, cy: y, cz: z, lodRule: lod ? 'adaptive' : 'any' };
        const a = run(job), b = expandChunk(w.store, w.root, w.D, { lod, cx: x, cy: y, cz: z },
                                           { classes, counts, lodRule: job.lodRule, seams: true, colour, meanDepth: MEAN_DEPTH });
        assert.deepEqual(Array.from(a.records), Array.from(b.records), `${w.label} lod ${lod} chunk ${x},${y},${z}`);
        assert.equal(a.borderStart, b.borderStart);
        if (colour) assert.deepEqual(Array.from(a.attrs), Array.from(b.attrs), `${w.label} lod ${lod} chunk ${x},${y},${z}: words`);
        else assert.equal(a.attrs, null);
        if (a.buriedChunk){ shortcuts++; assert.equal(b.records.length, 0); }
        // The path's inputs (§2b), the same whichever kind the job is: the
        // cubes drawn with no side open (the seam tail left out) and the
        // kept cells. An uncoloured page of a full chunk isn't walked, so
        // it can't count, and says so (null) unless the chunk is buried.
        const p = run({ ...job, kind: 'page' }), at = `${w.label} lod ${lod} chunk ${x},${y},${z}`;
        assert.equal(a.recordCount, b.count, `${at}: recordCount`);
        assert.equal(a.occupied, b.occupied, `${at}: occupied`);
        if (!(p.recordCount === null && !colour && p.fullChunk))
          assert.equal(p.recordCount, b.count, `${at}: the page's recordCount`);
        assert.equal(p.occupied, b.occupied, `${at}: the page's occupied`);
      }
    }
  }
  assert.ok(shortcuts >= 4, `the shortcut fired ${shortcuts} times`);
});

/* ---- the streamer, simulated ----------------------------------------------------
   The path rule (stream-core §2b), written again from its description so
   that frameChecker holds chooseKinds to code it doesn't share: lod ≥
   rayLod is a page; otherwise, with a density threshold, a chunk with a
   count is a page when its records per footprint pixel clear the
   threshold on the far side of the band from the kind it is resident in;
   a chunk without one keeps its entry's kind, or takes its parent's. */
function expectedKinds(sel, cache, cfg){
  const want = new Map();
  for (const c of sel.nodes.values()){
    const e = cache.get(c.key), parent = c.parent ? want.get(c.parent.key) : 'records';
    let k;
    if (cfg.kindRule) k = cfg.kindRule(c);
    else if (c.lod >= cfg.rayLod) k = 'page';
    else if (cfg.rayDensity === Infinity) k = 'records';
    else if (!e) k = parent;
    else if (e.recordCount === null) k = e.kind;
    else {
      const angle = c.size / (c.dist + c.size / 2), pixels = Math.min(cfg.screenPixels, (cfg.pxPerRadian * angle) ** 2);
      const perPixel = e.recordCount / pixels;
      // Linear in occupancy from the empty chunk's threshold to the full one's.
      const full = cfg.rayDensityFull ?? cfg.rayDensity, o = e.occupancy || 0;
      const threshold = (1 - o) * cfg.rayDensity + o * full;
      k = e.kind === 'page' ? (perPixel >= threshold / cfg.densityBand ? 'page' : 'records')
                            : (perPixel > threshold * cfg.densityBand ? 'page' : 'records');
    }
    want.set(c.key, k);
  }
  return want;
}
// A chunk's node by a walk that shares nothing with chunkNode.
function walkTo(store, root, D, lod, x, y, z){
  const levels = D - lod - 6;
  if (levels < 0) return (x | y | z) === 0 ? root : EMPTY;
  let id = root;
  for (let b = levels - 1; b >= 0 && id >= FIRST_NODE; b--) id = store.child(id, (x >> b & 1) | (y >> b & 1) << 1 | (z >> b & 1) << 2);
  return id;
}
/* One checker for every simulated frame. `evicted` is everything disposed
   during the frame; the cut's leaves are the same in update() and in
   service(), so a wanted leaf must never be among them. */
/* A locked cut (stream-core §1, LOCKED), as the page's invariants() hold it: every
   leaf of a tree at lod min(lock, its top), or coarser only where the cap refused
   a split (that tree's `capped`), never finer. */
function checkLocked(sel, lock, forest, at){
  const trees = forest ? sel.trees.map(t => ({ sel: t.sel, top: t.world.top, name: `tree ${t.index}` })) : [{ sel, top: sel.world.top, name: 'the cut' }];
  for (const t of trees){
    const want = Math.min(lock, t.top);
    for (const c of t.sel.leaves){
      assert.ok(c.lod >= want, `${at}: ${t.name}'s ${c.key} at lod ${c.lod}, finer than the lock's ${want}`);
      if (!t.sel.capped) assert.equal(c.lod, want, `${at}: ${t.name}'s ${c.key} at lod ${c.lod} with nothing capped, not the lock's ${want}`);
    }
  }
}
function frameChecker(label, { uploadBytes = Infinity, cacheBytes = Infinity, noHolesAfterTop = false, coloured = true, oneRoot = null } = {}){
  let topSeen = false, frames = 0, replaced = 0, switches0 = null, flips = null;
  const gens = new Map();
  return (row, { st }) => {
    frames++;
    // A streamer flown again (the path test) starts with switches counted.
    switches0 ??= st.S.stats.switches + st.S.stats.refreshed - row.replaced.length;
    const S = st.S, fr = st.frame, sel = st.sel, at = `${label} frame ${frames}`, fz = S.world && S.world.universe;
    // A universe (stream-core §1b): each instance's tree is a cut of its own,
    // its residency the cache's keys of its world.
    if (fz) checkForestCover(sel, new Set(S.cache.keys()), fr, at);
    else checkCover(sel, new Set(S.cache.keys()), fr, at);
    if (sel && S.cfg.lock != null) checkLocked(sel, S.cfg.lock, fz, at);
    if (row.installs > 1) assert.ok(row.upload <= uploadBytes, `${at}: uploaded ${row.upload} > ${uploadBytes}`);
    // An edit's held results don't count: see stream-core §3.
    assert.ok(row.pending - row.held <= S.cfg.resultLimit, `${at}: ${row.pending - row.held} jobs out, limit ${S.cfg.resultLimit}`);
    // resultBytes reserves each in-flight job's estimate; one job always goes.
    assert.ok(row.inFlight <= Math.max(1, Math.floor(S.cfg.resultBytes / S.cfg.estimate)), `${at}: ${row.inFlight} in flight`);
    for (const k of row.evicted){
      assert.ok(!sel.leafKeys.has(k), `${at}: evicted wanted ${k}`);
      assert.ok(!S.pins.has(k), `${at}: evicted the pinned top chunk ${k}`);
    }
    if (S.cacheBytes > cacheBytes){
      const keep = st.protectedKeys();
      for (const k of S.cache.keys()) assert.ok(keep.has(k), `${at}: over budget with ${k} unprotected`);
    }
    // Step 6: a records entry of a coloured world holds one word per record.
    if (st.S.world && sel) for (const e of S.cache.values())
      if (coloured && (e.kind === 'records' ? e.words !== e.total : e.words !== e.shown))
        assert.fail(`${at}: ${e.key} has ${e.words} words for ${e.kind === 'records' ? e.total + ' records' : e.shown + ' shown cells'}`);
    // The cache's byte count is its entries' (a replaced kind must give its
    // bytes back), and every switch of kind disposed the entry it replaced.
    let bytes = 0;
    for (const e of S.cache.values()) bytes += e.bytes;
    assert.equal(S.cacheBytes, bytes, `${at}: cacheBytes ${S.cacheBytes}, entries hold ${bytes}`);
    replaced += row.replaced.length;
    const swapped = S.stats.switches + S.stats.refreshed - switches0;
    assert.equal(replaced, swapped, `${at}: ${swapped} replaced, ${replaced} disposed`);
    /* Edits (stream-core §2c, §3). An entry is never replaced by an older build.
       Its stamp is what its root really holds, by a walk of its own. A flip
       leaves nothing drawn out of date (all of an edit's chunks land together),
       and with a still, settled eye (`oneRoot`) that holds on every frame: no
       frame ever mixes two roots. */
    for (const e of S.cache.values()){
      const g = gens.get(e.key) ?? 0;
      assert.ok(e.gen >= g, `${at}: ${e.key} went from generation ${g} back to ${e.gen}`);
      gens.set(e.key, e.gen);
      const W = fz ? S.world.worlds.get(e.world) : S.world;
      assert.equal(e.stamp[0], walkTo(W.store, e.root, W.D, e.lod, e.x, e.y, e.z), `${at}: ${e.key}'s stamp isn't its root's node`);
    }
    flips ??= S.stats.flips - (row.flipped ? 1 : 0);    // a checker can join a flown streamer
    if (S.stats.flips !== flips){
      flips = S.stats.flips;
      for (const d of fr.draw) if (!st.current(d.key) && (S.failures.get(d.key) || 0) < 2) assert.fail(`${at}: ${d.key} drawn out of date after a flip`);
    }
    if (oneRoot && oneRoot(row)) for (const d of fr.draw) if (!st.current(d.key)) assert.fail(`${at}: ${d.key} drawn out of date, the frame mixes roots`);
    // The path: every chunk of the cut wants the kind the rule gives it,
    // and every resident entry is one of the two kinds.
    if (sel){
      for (const [k, kind] of expectedKinds(sel, S.cache, S.cfg))
        if (st.kindOf(k) !== kind) assert.fail(`${at}: ${k} wants ${st.kindOf(k)}, the rule says ${kind}`);
      for (const e of S.cache.values()) assert.ok(e.kind === 'page' || e.kind === 'records', `${at}: ${e.key} is a ${e.kind}`);
    }
    topSeen ||= S.pins.size > 0 && [...S.pins].every(k => S.cache.has(k));
    if (noHolesAfterTop && topSeen) assert.equal(fr.holes.length, 0, `${at}: a hole after the top chunk arrived`);
  };
}
// Converged: the whole cut resident, each chunk in the kind it wants and up to
// date, and no edit waiting.
const converged = log => log.findIndex(r => r.missingAll === 0 && r.holes === 0 && r.up === 0 && r.down === 0 && r.pending === 0 && r.stale === 0 && !r.editing);

test('streamer: a still eye converges to exactly the cut, holes-first, without breaking an invariant', () => {
  const w = rowWorld(SEED_ROW, 8), { world, snap } = prep(w), eye = EYES(w.D)[4];
  const sim = createSim({ world, snap, memo: prep(w).memo });
  // The first job is the pinned top chunk, then holes nearest first.
  const st = createStreamer({ now: () => 0 });
  st.setWorld(world); st.update(eye);
  const first = st.nextJob();
  assert.equal(first.key, keyOf(world.top, 0, 0, 0));
  const second = st.nextJob();
  assert.equal(second.key, st.sel.leaves[0].key, 'then the nearest hole');
  const { log, st: s2 } = sim.fly({ cost: TEST_COST, path: still(eye), frames: 400, check: frameChecker('still') });
  const c = converged(log);
  assert.ok(c >= 0, 'never converged');
  const fr = s2.frame;
  assert.deepEqual(fr.draw.map(d => d.key).sort(), s2.sel.leaves.map(l => l.key).sort());
  // A short job can start, finish and be admitted inside the converging
  // frame itself, so quiet means from the next frame on.
  assert.ok(log.slice(c + 1).every(r => r.started === 0), 'jobs after convergence');
});

test('streamer: a flight keeps every invariant, never shows a hole once the top is in, and recovers', () => {
  for (const w of [rowWorld(SEED_ROW, 8), shapeWorld('sphere', 9)]){
    const { world, snap } = prep(w), s = 2 ** w.D;
    const sim = createSim({ world, snap, memo: prep(w).memo });
    const from = [s * 0.2, s * 0.62, s * 0.3], to = [s * 0.8, s * 0.55, s * 0.7];
    const speed = (w.D > 12 ? 0.25 : 1) * s;                  // a world a second at D = 10
    // Converge at `from` for 8 s, then fly, with workers 3× slower than
    // this machine so that the flight outruns them.
    const wait = 8000, stopAt = wait + Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / speed * 1000;
    const { log } = sim.fly({ cost: TEST_COST, path: waitThen(wait, from, to, speed), frames: Math.ceil(stopAt / 16.7) + 600, jobScale: 3,
                              options: { uploadBytes: 1 << 20 },
                              check: frameChecker(w.label, { uploadBytes: 1 << 20, noHolesAfterTop: true }) });
    const after = log.findIndex(r => r.t > stopAt), first = converged(log);
    assert.ok(first >= 0 && log[first].t < wait, `${w.label}: didn't converge before the flight`);
    assert.ok(converged(log.slice(after)) >= 0, `${w.label}: no recovery after stopping`);
    assert.ok(log.slice(first).some(r => r.up > 0), `${w.label}: the flight never needed a fallback`);
    // The fallback stays local: once the view has been whole, the top chunk
    // never again stands in for the whole world (docs/stream-log.md §3).
    assert.ok(log.slice(first).every(r => r.drawn > 1), `${w.label}: fell back to the top chunk alone`);
  }
});

/* §6 phase 3: "force a tiny cache on the IFS rows: the image should degrade
   gracefully, never show holes, and recover". With a 1-byte budget the
   cache holds exactly what is protected (wanted, drawn, pinned). */
test('streamer: §6\'s tiny cache: no holes, only protected chunks kept, and recovery', () => {
  const w = rowWorld(SEED_ROW, 8), { world, snap } = prep(w), s = 2 ** w.D;
  const sim = createSim({ world, snap, memo: prep(w).memo });
  const from = [s * 0.5, s * 0.9, s * 0.1], to = [s * 0.45, s * 0.3, s * 0.9], speed = 0.3 * s;
  const stopAt = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / speed * 1000;
  const { log, st } = sim.fly({ cost: TEST_COST, path: line(from, to, speed), frames: Math.ceil(stopAt / 16.7) + 400,
    options: { cacheBytes: 1, cacheMax: 1 },
    check: frameChecker('tiny cache', { cacheBytes: 1, noHolesAfterTop: true }) });
  const after = log.findIndex(r => r.t > stopAt);
  assert.ok(converged(log.slice(after)) >= 0, 'no recovery');
  const keep = st.protectedKeys();
  assert.ok([...st.S.cache.keys()].every(k => keep.has(k)));
  assert.ok(log.reduce((a, r) => a + r.evicted.length, 0) > 0, 'a tiny cache that never evicted');
  // Leaves only (the first rule): merges fall back to the children, which
  // are then drawn without being in the cut, so only "drawn" protects them.
  const lo = sim.fly({ cost: TEST_COST, path: line(from, to, speed), frames: Math.ceil(stopAt / 16.7) + 400,
    options: { cacheBytes: 1, cacheMax: 1, splitsResident: false }, check: frameChecker('tiny cache, leaves only', { cacheBytes: 1 }) });
  assert.ok(lo.log.some(r => r.down > 0), 'no merge fell back to children');
});

test('streamer: stale revisions, unwanted results and failures', () => {
  const a = rowWorld(SEED_ROW, 6), b = shapeWorld('torus', 10);
  const { world: wa, snap: sa } = prep(a), { world: wb } = prep(b), run = createJobRunner(sa);
  const st = createStreamer({ now: () => 0 });
  st.setWorld(wa); st.update(EYES(a.D)[0]);
  const job = st.nextJob();
  st.setWorld(wb); st.update(EYES(b.D)[0]);
  st.complete(job, run(job));
  st.service();
  assert.equal(st.S.cache.size, 0, 'a result from the old world was installed');
  // A result for a chunk the cut has dropped is discarded.
  st.setWorld(wa); st.update([2 ** a.D * 0.5, 2 ** a.D * 0.5, 2 ** a.D * 0.5]);
  const jobs = []; for (let j; (j = st.nextJob());) jobs.push(j);
  st.update([2 ** a.D * 40, 0, 0]);                 // far away: the cut is the top chunk
  for (const j of jobs) st.complete(j, run(j));
  st.service();
  assert.ok(st.S.stats.discarded > 0);
  assert.ok([...st.S.cache.keys()].every(k => st.sel.nodes.has(k)));
  // Two failures and a chunk is not asked for again.
  st.setWorld(wa); st.update(EYES(a.D)[4]);
  const bad = st.nextJob();
  st.fail(bad, new Error('planted'));
  const again = (() => { for (let j; (j = st.nextJob());) if (j.key === bad.key) return j; })();
  assert.ok(again, 'one failure should be retried');
  st.fail(again, new Error('planted'));
  st.S.pending.clear();
  for (let j; (j = st.nextJob());) assert.notEqual(j.key, bad.key, 'asked again after two failures');
});

/* LRU: visit A, then B, then C with room for everything, then shrink the
   budget to drop all of A's cold chunks and about half of B's. A was seen
   longest ago, so all of A's must go before any of B's (block-showroom's
   "least recently seen goes first"). Driven synchronously: every job runs
   at once, so each view converges in a few frames. */
test('streamer: eviction is least recently seen first', () => {
  const w = shapeWorld('sphere', 10), { world, snap } = prep(w), run = createJobRunner(snap), s = 2 ** w.D;
  const st = createStreamer({ now: () => 0 });
  st.setWorld(world);
  const settle = eye => {
    for (let f = 0; f < 200; f++){
      st.update(eye);
      for (let j; (j = st.nextJob());) st.complete(j, run(j));
      st.service();
      if (st.S.pending.size === 0 && [...st.sel.nodes.keys()].every(k => st.S.cache.has(k))) return new Set(st.sel.nodes.keys());
    }
    assert.fail('no convergence');
  };
  const eyeC = [0.95 * s, 0.5 * s, 0.5 * s];
  const A = settle([0.5 * s, 0.5 * s, 0.05 * s]), B = settle([0.5 * s, 0.95 * s, 0.5 * s]), C = settle(eyeC);
  const bytes = keys => keys.reduce((a, k) => a + st.S.cache.get(k).bytes, 0);
  const coldA = [...A].filter(k => !B.has(k) && !C.has(k)), coldB = [...B].filter(k => !C.has(k) && !A.has(k));
  assert.ok(bytes(coldA) > 0 && bytes(coldB) > 0, 'the views share everything');
  st.setOptions({ cacheBytes: st.S.cacheBytes - bytes(coldA) - bytes(coldB) / 2 });
  st.update(eyeC);
  const keptA = coldA.filter(k => st.S.cache.has(k)), keptB = coldB.filter(k => st.S.cache.has(k));
  assert.equal(keptA.length, 0, `${keptA.length} of A's chunks outlived B's`);
  assert.ok(keptB.length > 0 && keptB.length < coldB.length, `kept ${keptB.length} of B's ${coldB.length}: the order was never tested`);
});

test('streamer: admission keeps the per-frame upload budget, one oversize result at a time', () => {
  const w = rowWorld(SEED_ROW, 6), { world, snap } = prep(w), eye = EYES(w.D)[4];
  const sim = createSim({ world, snap, memo: prep(w).memo });
  for (const budget of [1, 64 << 10, 1 << 20]){
    const { log } = sim.fly({ cost: TEST_COST, path: still(eye), frames: budget === 1 << 20 ? 300 : 2400, workers: 8, jobMs: 1,
                              options: { uploadBytes: budget }, check: frameChecker(`budget ${budget}`, { uploadBytes: budget }) });
    // The limit binds at dispatch; the frame's service then admits one, so
    // a frame ends at most one under it.
    if (budget === 1) assert.ok(Math.max(...log.map(r => r.pending)) >= DEFAULTS.resultLimit - 1, `the result limit never bound (${Math.max(...log.map(r => r.pending))})`);
    // Empty chunks cost nothing to upload, so a 1-byte budget still admits
    // any number of them, but never two that hold records.
    if (budget === 1) assert.ok(log.every(r => r.installs <= 1 || r.upload <= 1), 'a 1-byte budget admitted two real results');
    assert.ok(converged(log) >= 0, `budget ${budget}: never converged`);
  }
  // resultBytes: room for three estimates keeps three jobs in flight, with 8 workers idle.
  const { log } = sim.fly({ cost: TEST_COST, path: still(eye), frames: 600, workers: 8, jobMs: 40,
                            options: { resultBytes: 3 * DEFAULTS.estimate }, check: frameChecker('resultBytes') });
  assert.ok(log.some(r => r.inFlight === 3), 'the byte reservation never bound');
});

/* ---- the path, per chunk (stream-core §2b, docs/ray-depth-plan.md) -------------
   chooseKinds by hand, on a real cut with made-up entries: the band's
   four sides, an unknown count, a child inheriting its parent's kind, and
   the overrides (rayLod, kindRule, the rule off). The flights below only
   rarely reach inheritance, since a parent becomes a page after its
   children have loaded; a planted bug that dropped it got through them. */
test('chooseKinds by hand: the band, unknown counts, inheritance from the parent, and the overrides', () => {
  const w = rowWorld(SEED_ROW, 5), { world } = prep(w), s = 2 ** w.D;
  const sel = selectChunks(world, [s / 2, s / 2, s / 2], { detail: 2 });
  const root = sel.root, kid = root.kids[0], grandkid = kid.kids ? kid.kids[0] : null;
  assert.ok(grandkid, 'the cut is too shallow for the test');
  const cfg = { ...DEFAULTS, rayDensity: 0.2, densityBand: 1.5 };
  // An entry of kind `kind` whose records give `density` per footprint pixel.
  const entry = (c, kind, density, occupancy = 0) => ({ kind, occupancy, recordCount: density === null ? null : density * chunkFootprint(c, cfg) });
  const kinds = entries => chooseKinds(sel, key => entries.get(key), cfg);
  const at = (c, e) => kinds(new Map([[c.key, e]])).get(c.key);
  // The band: records turn into a page only above 0.3, pages into records only below 0.133.
  assert.equal(at(kid, entry(kid, 'records', 0.29)), 'records');
  assert.equal(at(kid, entry(kid, 'records', 0.31)), 'page');
  assert.equal(at(kid, entry(kid, 'page', 0.14)), 'page');
  assert.equal(at(kid, entry(kid, 'page', 0.13)), 'records');
  assert.equal(at(kid, entry(kid, 'page', null)), 'page', 'an unknown count keeps the kind');
  // Without rayDensityFull, occupancy changes nothing.
  assert.equal(at(kid, entry(kid, 'records', 0.29, 1)), 'records');
  // With it (docs/path-occupancy.md), the threshold runs from 0.2 for an
  // empty chunk to 0.02 for a full one: 0.11 at half full, so records turn
  // into a page above 0.165 and back below 0.0733; full, above 0.03 and
  // below 0.0133. An unknown occupancy counts as empty.
  const occ = { ...cfg, rayDensityFull: 0.02 };
  const atO = (c, e) => chooseKinds(sel, key => key === c.key ? e : null, occ).get(c.key);
  assert.equal(atO(kid, entry(kid, 'records', 0.16, 0.5)), 'records');
  assert.equal(atO(kid, entry(kid, 'records', 0.17, 0.5)), 'page');
  assert.equal(atO(kid, entry(kid, 'page', 0.074, 0.5)), 'page');
  assert.equal(atO(kid, entry(kid, 'page', 0.073, 0.5)), 'records');
  assert.equal(atO(kid, entry(kid, 'records', 0.029, 1)), 'records');
  assert.equal(atO(kid, entry(kid, 'records', 0.031, 1)), 'page');
  assert.equal(atO(kid, entry(kid, 'page', 0.0134, 1)), 'page');
  assert.equal(atO(kid, entry(kid, 'page', 0.0132, 1)), 'records');
  assert.equal(atO(kid, entry(kid, 'records', 0.29, 0)), 'records', 'empty: the old threshold');
  assert.equal(atO(kid, entry(kid, 'records', 0.31, 0)), 'page');
  assert.equal(atO(kid, { ...entry(kid, 'records', 0.29), occupancy: null }), 'records', 'unknown occupancy: empty');
  assert.equal(atO(kid, { ...entry(kid, 'records', 0.31), occupancy: null }), 'page');
  // Not resident: the parent's kind, all the way down.
  const dense = kinds(new Map([[root.key, entry(root, 'page', 1)]]));
  assert.equal(dense.get(root.key), 'page');
  assert.equal(dense.get(kid.key), 'page', 'a child without a count takes its parent\'s kind');
  assert.equal(dense.get(grandkid.key), 'page', 'and so does its child');
  assert.equal(kinds(new Map()).get(kid.key), 'records', 'nothing known: records');
  // The overrides.
  const lodded = chooseKinds(sel, () => null, { ...cfg, rayDensity: Infinity, rayLod: kid.lod });
  assert.equal(lodded.get(kid.key), 'page'); assert.equal(lodded.get(grandkid.key), 'records');
  const off = chooseKinds(sel, key => key === kid.key ? entry(kid, 'records', 5) : null, { ...cfg, rayDensity: Infinity });
  assert.equal(off.get(kid.key), 'records', 'the rule off ignores density');
  const ruled = chooseKinds(sel, () => null, { ...cfg, kindRule: c => c.lod === kid.lod ? 'page' : 'records' });
  assert.equal(ruled.get(kid.key), 'page'); assert.equal(ruled.get(root.key), 'records');
});

/* With a still eye inside each row: the dense graph row should end up
   mostly traced and the sparse seed row mostly cubes, every frame held to
   the rule (frameChecker), and once converged nothing more is asked for,
   so the band holds and no chunk flips back and forth. Each chunk of the
   cut switches kind at most once on the way. */
// The viewer's default rule: 0.26 records a pixel for an empty chunk, 0.015 for a full one.
const DENSITY = { rayDensity: 0.26, rayDensityFull: 0.015, densityBand: 1.5 };
test('the path by density: the dense row is traced, the sparse row drawn, and a still eye settles', () => {
  const share = {};
  for (const [w, label] of [[rowWorld(SEED_ROW, 6), 'seed'], [rowWorld(GRAPH_ROW, 6), 'graph']]){
    const { world, snap } = prep(w), eye = EYES(w.D)[4];
    const sim = createSim({ world, snap, memo: prep(w).memo });
    const { log, st } = sim.fly({ cost: TEST_COST, path: still(eye), frames: 800, options: DENSITY, check: frameChecker(`${label} by density`) });
    const c = converged(log);
    assert.ok(c >= 0, `${label}: never converged`);
    assert.ok(log.slice(c + 1).every(r => r.started === 0), `${label}: jobs after convergence (a kind flipping back and forth)`);
    assert.ok(st.S.stats.switches <= st.sel.nodes.size, `${label}: ${st.S.stats.switches} switches for ${st.sel.nodes.size} chunks`);
    const last = log[log.length - 1];
    share[label] = last.rayDrawn / last.drawn;
  }
  // Measured at L = 6 with the constant rule (rayDensity 0.2, 2026-11-01):
  // the graph row 80% traced, the seed row 6%. A lod-3 band of the graph
  // row came as records before their parents were pages, and their
  // densities fell inside the band, so they stayed cubes. With occupancy
  // (docs/path-occupancy.md) the graph row's chunks, 97% full, need only
  // 0.02 a pixel: all 532 of 532 traced. The seed row: 7 of 400, lod-0
  // chunks near the eye.
  assert.ok(share.graph > 0.95, `the graph row: only ${(100 * share.graph).toFixed(0)}% traced`);
  assert.ok(share.seed < 0.1, `the seed row: ${(100 * share.seed).toFixed(0)}% traced`);
});

/* A kind change used to flush the whole cache (step 5), so the view went
   blank and reloaded. Now the old kind is drawn until the new one is
   admitted: no frame may show a hole, through rayLod 0 (everything
   traced), a checkerboard of kinds (raster and ray chunks side by side
   everywhere), density, and back to cubes, and each must converge to the
   kinds it asks for. */
test('the path: switching kinds mid-flight never opens a hole, and converges each time', () => {
  const w = rowWorld(SEED_ROW, 6), { world, snap } = prep(w), s = 2 ** w.D;
  const sim = createSim({ world, snap, memo: prep(w).memo });
  const checker = c => ((c.x + c.y + c.z + c.lod) & 1) ? 'page' : 'records';
  const phases = [[{}, 'cubes'], [{ rayLod: 0 }, 'all traced'], [{ rayLod: Infinity, kindRule: checker }, 'checkerboard'],
                  [{ kindRule: null, ...DENSITY }, 'density'], [{ rayDensity: Infinity }, 'cubes again']];
  const from = [s * 0.5, s * 0.62, s * 0.5], to = [s * 0.3, s * 0.4, s * 0.7];
  const st = sim.makeStreamer();
  for (const [i, [opts, name]] of phases.entries()){
    st.setOptions(opts);
    // Each phase flies a little, then waits.
    const a = i % 2 ? to : from, b = i % 2 ? from : to;
    const { log } = sim.fly({ cost: TEST_COST, streamer: st, path: t => t < 2000 ? line(a, b, 0.25 * s)(t) : b, frames: 900,
                              check: frameChecker(name, { noHolesAfterTop: true }) });
    const c = converged(log);
    assert.ok(c >= 0, `${name}: never converged`);
    const last = log[log.length - 1], kinds = st.frame.draw.map(d => st.entry(d.key).kind);
    if (name === 'all traced') assert.ok(kinds.every(k => k === 'page'), `${name}: a raster chunk left`);
    if (/cubes/.test(name)) assert.ok(kinds.every(k => k === 'records'), `${name}: a page left`);
    if (name === 'checkerboard') assert.ok(last.rayDrawn > 10 && last.drawn - last.rayDrawn > 10, `${name}: ${last.rayDrawn} of ${last.drawn} traced`);
    if (i) assert.ok(log.some(r => r.switches > 0), `${name}: no chunk switched`);
  }
  assert.equal(st.S.stats.failed, 0);
});

/* The scatter world (docs/scatter-plan.md): one DAG of ground and 64
   specimens, so the streamer takes it unchanged (decision 12). A flight
   low over the field by density, holding every frame invariant, must
   converge before and after, and end with both kinds on screen: specimens
   and ground mixed in chunks the rule splits between raster and ray. */
test('the scatter world: a flight low over the field, by density, keeps every invariant', () => {
  const desc = scatterDesc({ D: 10 }), b = buildScatter(desc), s = 2 ** desc.D, top = groundOf(desc).top;
  const w = { label: 'scatter D=10', store: b.store, root: b.root, D: desc.D, colour: { kind: 'scatter', ...desc, table: b.table } };
  const { world, snap } = prep(w), sim = createSim({ world, snap, memo: prep(w).memo });
  const at = (x, z) => [x * s, top(x * s, z * s) + 160, z * s], from = at(0.2, 0.1), to = at(0.75, 0.6);
  const wait = 8000, speed = 0.25 * s, stopAt = wait + Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / speed * 1000;
  const st = sim.makeStreamer();
  st.setOptions(DENSITY);
  const { log } = sim.fly({ cost: TEST_COST, streamer: st, path: waitThen(wait, from, to, speed), frames: Math.ceil(stopAt / 16.7) + 900,
                            check: frameChecker(w.label, { noHolesAfterTop: true }) });
  const first = converged(log), after = log.findIndex(r => r.t > stopAt);
  assert.ok(first >= 0 && log[first].t < wait, 'didn\'t converge before the flight');
  assert.ok(converged(log.slice(after)) >= 0, 'no recovery after stopping');
  const kinds = st.frame.draw.map(d => st.entry(d.key).kind);
  assert.ok(kinds.includes('page') && kinds.includes('records'), `one kind only: ${kinds.filter(k => k === 'page').length} of ${kinds.length} traced`);
  assert.equal(st.S.stats.failed, 0);
});

/* ---- edits (stream-core §2c, §3, §4b; docs/edit-stream-log.md) ------------------
   A world being edited: a real store, the one log (log-core.js), a tailer, and
   what the log's steps do to a streamer. Everything goes through the same calls
   the page makes. The blocks-only tests here ran on edit-core's block log until
   its road went (maintenance.md §7); the one log with blocks alone is that log
   op for op (one-log.test.js), so they hold what they held. */
function editWorld({ store, root, D, colour = null, classes = false }){
  const counts = createCounts(store), cl = classes ? createClasses(store, OH48) : null;
  const snap = worldSnapshot(store, root, D, { counts, classes: cl, colour });
  const log = createOneLog(root), tailer = createTailer(store, { counts, classes: cl, oneLog: log });
  const sim = createSim({ world: createWorld(store, root, D), snap });
  const publish = () => sim.tail(tailer());
  const step = (st, change) => { if (change) st.setRoot(log.root, change); return change; };
  return { store, root, D, counts, classes: cl, snap, log, tailer, sim, publish,
           place: (st, t, c) => step(st, log.place(store, D, t, c)), erase: (st, t) => step(st, log.erase(store, D, t)),
           drop: (st, p) => step(st, log.drop(store, D, p)), undo: st => step(st, log.undo()), redo: st => step(st, log.redo()) };
}
/* editedField over a block table filled from a blocks-only log's own words: the
   colour the block log's road gave, and an oracle that shares nothing with the
   runner's follower (createOneTable). */
function blockField(log, base){
  const table = createBlockTable(), ops = log.ops();
  for (let i = 0, j = 0; i < log.count; i++, j += LOG_WORDS){
    assert.equal(ops[j], BLOCK, `op ${i} isn't a block`);
    if (ops[j + 5] !== BREAK) table.add(ops[j + 1], ops[j + 2], ops[j + 3], ops[j + 4], ops[j + 5], i);
  }
  return editedField(base, table);
}
const ballWorld = (D = 8, name = 'sphere') => {
  const store = createStore(), { root } = store.fromField(D, fieldOf(SHAPES.find(x => x.name === name), D));
  return editWorld({ store, root, D, colour: { kind: 'shape', name, D } });
};
const seeded = seed => () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
const fillBox = (arr, R, t, v) => {
  const { lo, hi } = boxOf(t);
  for (let z = lo[2]; z < hi[2]; z++) for (let y = lo[1]; y < hi[1]; y++) for (let x = lo[0]; x < hi[0]; x++) arr[x + R * (y + R * z)] = v;
};

/* A dense copy of the same edits, kept with its own arithmetic. A voxel's colour
   is the last place over it, broken or not, which is the table's rule stated on a
   grid: a coarse cell's mean can sample a broken voxel's point. */
function denseTwin(w){
  const R = 2 ** w.D, field = colourOf(w.snap.colour);
  let occ = w.store.expand(w.root, w.D), col = new Int32Array(R ** 3).fill(-1);
  const undo = [], redo = [];
  const change = fn => { undo.push([occ, col]); redo.length = 0; occ = occ.slice(); col = col.slice(); fn(); };
  return {
    place: (t, c) => change(() => { fillBox(occ, R, t, 1); fillBox(col, R, t, c); }),
    erase: t => change(() => fillBox(occ, R, t, 0)),
    undo(){ redo.push([occ, col]); [occ, col] = undo.pop(); },
    redo(){ undo.push([occ, col]); [occ, col] = redo.pop(); },
    /* The twin's own world in its own store. It has no poses, which depend on
       interning order, so hold it to a world without them. */
    build(){
      const store = createStore(), { root } = store.fromDense(occ, R), counts = createCounts(store);
      const at = (x, y, z) => { const c = col[Math.floor(x) + R * (Math.floor(y) + R * Math.floor(z))]; return c >= 0 ? c : field(x, y, z); };
      const snap = worldSnapshot(store, root, w.D, { counts, colour: { kind: 'twin' } });
      return { store, root, run: createJobRunner(snap, () => at), world: createWorld(store, root, w.D) };
    },
    get occ(){ return occ; },
  };
}
/* Every chunk of the cut, byte for byte: records, words and pages. A page's node
   ids belong to a store, so only what they mean is compared: bits and words. */
function assertSameAsTwin(st, twin, eye, label){
  const sel = selectChunks(twin.world, eye, st.S.cfg);
  assert.deepEqual([...st.sel.nodes.keys()].sort(), [...sel.nodes.keys()].sort(), `${label}: the cut`);
  assert.deepEqual(st.frame.draw.map(d => d.key).sort(), sel.leaves.map(l => l.key).sort(), `${label}: what's drawn`);
  for (const c of sel.nodes.values()){
    const e = st.entry(c.key), at = `${label}: ${c.key} (${e.kind})`;
    const want = twin.run({ lod: c.lod, cx: c.x, cy: c.y, cz: c.z, lodRule: st.S.cfg.lodRuleOf(c.lod), kind: e.kind });
    if (e.kind === 'page'){
      const page = e.page;
      assert.equal(page.count, want.count, `${at}: cells`);
      assert.deepEqual(Array.from(page.bits), Array.from(want.bits), `${at}: bits`);
      assert.deepEqual(Array.from(page.attr), Array.from(want.attr), `${at}: words`);
      assert.deepEqual(Array.from(page.attrAt), Array.from(want.attrAt), `${at}: word index`);
    } else {
      assert.deepEqual(Array.from(e.records), Array.from(want.records), `${at}: records`);
      assert.deepEqual(Array.from(e.attrs), Array.from(want.attrs), `${at}: words`);
      assert.equal(e.count, want.count, `${at}: count`);
      assert.equal(e.borderStart, want.borderStart, `${at}: seam tail`);
    }
    assert.ok(st.current(c.key), `${at}: not current at rest`);
  }
}
const checkerKinds = c => ((c.x + c.y + c.z + c.lod) & 1) ? 'page' : 'records';
const KEEP = { keepRecords: true };
function settle(w, st, eye, label, frames = 600){
  const { log } = w.sim.fly({ cost: TEST_COST, streamer: st, path: still(eye), frames, check: frameChecker(label) });
  const c = converged(log);
  assert.ok(c >= 0, `${label}: never settled`);
  return log;
}

test('a view grown by tails is the store it follows, and a tail that skips a node throws', () => {
  const D = 8, w = ballWorld(D);
  const tailer = createTailer(w.store, { counts: w.counts, oneLog: w.log }), view = createJobRunner(worldSnapshot(w.store, w.root, D, { counts: w.counts }));
  w.log.place(w.store, D, { level: 2, X: 1, Y: 1, Z: 1 }, 7);
  const a = tailer();
  assert.ok(a.keys.length > 0 && a.keys.length % 9 === 0);
  view.tail(a);
  w.log.erase(w.store, D, { level: 0, X: 5, Y: 5, Z: 5 });
  w.log.place(w.store, D, { level: 0, X: 200, Y: 200, Z: 200 }, 7);
  const b = tailer();
  w.log.place(w.store, D, { level: 0, X: 201, Y: 200, Z: 200 }, 7);
  const c = tailer();
  assert.throws(() => view.tail(c), /tail starts at/, 'a lost tail must not read as wrong nodes');
  view.tail(b); view.tail(c);
  // Empty when nothing new was interned: an undo's tail, which carries ops only.
  assert.ok(w.log.undo());
  const d = tailer();
  assert.equal(d.keys.length, 0);
  assert.ok(d.ops && d.ops.from === 0 && d.ops.epoch > 0);
  view.tail(d);
  const job = { lod: 0, cx: 0, cy: 0, cz: 0, lodRule: 'any', root: w.log.root };
  const fresh = createJobRunner(worldSnapshot(w.store, w.root, D, { counts: w.counts }));
  assert.deepEqual(Array.from(view(job).records), Array.from(fresh(job).records));
});

test('a runner fed tails equals a runner given a fresh snapshot, poses and words included', () => {
  const D = 8, store = createStore(), { root } = store.fromField(D, fieldOf(SHAPES.find(x => x.name === 'torus'), D));
  const desc = { kind: 'shape', name: 'torus', D }, counts = createCounts(store), classes = createClasses(store, OH48);
  const log = createOneLog(root), tailer = createTailer(store, { counts, classes, oneLog: log });
  const fed = createJobRunner(worldSnapshot(store, root, D, { counts, classes, colour: desc }), colourOf);
  const rand = seeded(5);
  for (let i = 0; i < 40; i++){
    const level = [0, 0, 1, 2, 6][Math.floor(rand() * 5)], side = 2 ** (D - level);
    const t = { level, X: Math.floor(rand() * side), Y: Math.floor(rand() * side), Z: Math.floor(rand() * side) };
    if (rand() < 0.6) log.place(store, D, t, Math.floor(rand() * 0xffffff)); else log.erase(store, D, t);
    if (rand() < 0.15) log.undo();
  }
  fed.tail(tailer());
  const fresh = createJobRunner(worldSnapshot(store, log.root, D, { counts, classes, colour: desc }), d => blockField(log, colourOf(d)));
  for (const lod of [0, 1, 2]) for (let z = 0; z < 2 ** (2 - lod); z++) for (let y = 0; y < 2 ** (2 - lod); y++) for (let x = 0; x < 2 ** (2 - lod); x++){
    const job = { lod, cx: x, cy: y, cz: z, lodRule: lod ? 'adaptive' : 'any', root: log.root };
    const a = fed(job), b = fresh(job), at = `lod ${lod} chunk ${x},${y},${z}`;
    assert.deepEqual(Array.from(a.records), Array.from(b.records), `${at}: records, with their poses`);
    assert.deepEqual(Array.from(a.attrs), Array.from(b.attrs), `${at}: words`);
  }
});

test('createPaint: a chunk\'s revision is the latest block overlapping it, against a scan of every block', () => {
  // A world smaller than a chunk sits in chunk (0, 0, 0)'s low corner.
  const small = createPaint(4);
  small.touch({ level: 0, X: 15, Y: 15, Z: 15 }, 3);
  assert.equal(small.revOf(0, 0, 0, 0), 3);
  assert.equal(small.revOf(0, 1, 0, 0), 0);
  const D = 10, rand = seeded(77), blocks = [], paint = createPaint(D);
  for (let rev = 1; rev <= 400; rev++){
    const level = [0, 0, 1, 3, 5, 6, 7, 8][Math.floor(rand() * 8)], side = 2 ** (D - level);
    // Crowded into one corner of the world, so blocks overlap each other.
    const pick = () => Math.floor(rand() * Math.min(side, Math.ceil(side / 4)));
    const b = { level, X: pick(), Y: pick(), Z: pick() };
    blocks.push({ b, rev }); paint.touch(b, rev);
    if (rev % 40) continue;
    for (const lod of [0, 1, 2, 4]){
      const S = 64 * 2 ** lod;
      for (let i = 0; i < 300; i++){
        const g = 2 ** (D - lod - 6), x = Math.floor(rand() * g / 2), y = Math.floor(rand() * g / 2), z = Math.floor(rand() * g / 2);
        let want = 0;
        for (const { b, rev } of blocks){
          const { lo, hi } = boxOf(b);
          if (lo[0] < (x + 1) * S && hi[0] > x * S && lo[1] < (y + 1) * S && hi[1] > y * S && lo[2] < (z + 1) * S && hi[2] > z * S) want = rev;
        }
        assert.equal(paint.revOf(lod, x, y, z), want, `lod ${lod} chunk ${x},${y},${z} after ${rev} blocks`);
      }
    }
  }
});

/* The whole rule rests on this: if the stamp and the colour revision say an entry
   is still right, its job would give the same bytes. Every chunk at every lod, both
   kinds, through mixed edits, undos and redos, so a job that read outside its seven
   nodes or a word that read outside its box would fail here. The second half checks
   the test can fail: stamps must actually hold chunks back, and some must change. */
test('same stamp, same bytes: on every chunk, through edits, undo and redo', () => {
  const D = 8, w = ballWorld(D), tailer = createTailer(w.store, { counts: w.counts, oneLog: w.log }), run = createJobRunner(w.snap, colourOf);
  const paint = createPaint(D), rand = seeded(2024);
  const chunks = [];
  for (let lod = 0; lod <= 2; lod++){ const g = 2 ** (2 - lod); for (let z = 0; z < g; z++) for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) chunks.push([lod, x, y, z]); }
  const look = () => new Map(chunks.flatMap(([lod, x, y, z]) => ['records', 'page'].map(kind => {
    const r = run({ lod, cx: x, cy: y, cz: z, lodRule: lod ? 'adaptive' : 'any', kind, root: w.log.root });
    return [`${lod}:${x},${y},${z}/${kind}`, kind === 'page' ? [r.bits, r.attr, r.attrAt] : [r.records, r.attrs]];
  })));
  const stamps = () => new Map(chunks.map(([lod, x, y, z]) => [`${lod}:${x},${y},${z}`, stampOf(w.store, w.log.root, D, lod, x, y, z)]));
  let before = look(), oldStamp = stamps(), rev = 0, heldBack = 0, changed = 0;
  for (let i = 0; i < 24; i++){
    const level = [0, 0, 0, 1, 2, 3, 6, 7][Math.floor(rand() * 8)], side = 2 ** (D - level);
    const t = { level, X: Math.floor(rand() * side), Y: Math.floor(rand() * side), Z: Math.floor(rand() * side) };
    const r = rand();
    // A place often changes nothing here, so what's undone may be an older op.
    const step = r < 0.5 ? w.log.place(w.store, D, t, Math.floor(rand() * 0xffffff)) : r < 0.75 ? w.log.erase(w.store, D, t) : r < 0.9 ? w.log.undo() : w.log.redo();
    if (!step) continue;
    if (step.paint.length) rev++;
    for (const b of step.paint) paint.touch(b, rev);
    run.tail(tailer());
    const after = look(), newStamp = stamps();
    for (const [lod, x, y, z] of chunks){
      const key = `${lod}:${x},${y},${z}`, same = oldStamp.get(key).every((v, j) => v === newStamp.get(key)[j]) && (paint.revOf(lod, x, y, z) < rev || !step.paint.length);
      for (const kind of ['records', 'page']){
        const a = before.get(`${key}/${kind}`), b = after.get(`${key}/${kind}`);
        const equal = a.every((v, j) => v.length === b[j].length && v.every((u, n) => u === b[j][n]));
        if (same){ heldBack++; assert.ok(equal, `step ${i}: ${key} ${kind} has the same stamp and different bytes`); }
        else if (!equal) changed++;
      }
    }
    before = after; oldStamp = newStamp;
  }
  assert.ok(heldBack > 1000, `only ${heldBack} chunks were held back by their stamps`);
  assert.ok(changed > 100, `only ${changed} chunks changed`);
});

test('an edit shows nothing until its chunks are all in, then shows them together', () => {
  const D = 9, w = ballWorld(D), s = 2 ** D, eye = [s * 0.5, s * 0.5, s * 0.02];
  const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  settle(w, st, eye, 'before');
  const before = st.frame.draw.map(d => d.key).join(), rootBefore = st.S.world.root;
  // One voxel on a chunk corner of the ball's surface, so several chunks change.
  const hit = aimAt(w.store, w.log.root, D, eye, [0, 0, 1], 0).hit;
  const t = { level: 0, X: hit.x, Y: hit.y, Z: hit.z };
  assert.ok(w.erase(st, t));
  assert.ok(st.editing);
  assert.equal(st.frame.draw.map(d => d.key).join(), before, 'setRoot alone moved the view');
  const jobs = []; for (let j; (j = st.nextJob());) jobs.push(j);
  assert.ok(jobs.length >= 1, 'an edit that asked for nothing');
  assert.equal(jobs[0].root, w.log.root);
  // Nearest first, and only drawn chunks: nothing split, no far lods yet.
  for (let i = 1; i < jobs.length; i++) assert.ok(st.S.edit.sel.nodes.get(jobs[i - 1].key).dist <= st.S.edit.sel.nodes.get(jobs[i].key).dist);
  for (const j of jobs) assert.ok(st.S.edit.sel.leafKeys.has(j.key), `${j.key} isn't drawn, it can wait`);
  // All but the last: still the old root, whole, and no installs.
  const installs = st.S.stats.installs;
  for (const j of jobs.slice(0, -1)) st.complete(j, w.sim.run(j));
  st.service();
  assert.equal(st.S.world.root, rootBefore, 'flipped early');
  assert.equal(st.S.stats.installs, installs, 'installed early');
  // The last one: all together, and everything drawn is right.
  const last = jobs[jobs.length - 1];
  st.complete(last, w.sim.run(last));
  st.service();
  assert.equal(st.S.world.root, w.log.root);
  assert.equal(st.S.stats.lastFlipInstalls, jobs.length);
  assert.equal(st.S.stats.lastInstalls, 0, 'a flip is not an ordinary admission');
  for (const d of st.frame.draw) assert.ok(st.current(d.key), `${d.key} out of date`);
  // Then the split chunks, which were left behind on purpose.
  const after = []; for (let j; (j = st.nextJob());) after.push(j);
  assert.ok(after.length > 0 && after.every(j => !st.S.sel.leafKeys.has(j.key)), 'only split chunks should still be out of date');
});

/* §3.4's first trap. Adding to an empty chunk must not pop the region coarse: the
   sibling chunks stay drawn, the parent never comes back, and it appears at once. */
test('adding to an empty chunk: no pop to the parent, and carving one empty: its neighbours change with it', () => {
  const D = 9, store = createStore(), s = 2 ** D;
  // Ground in the bottom half, nothing above.
  const { root } = store.fromField(D, (k, x, y) => (y + 1) * 2 ** k <= 256 ? 1 : y * 2 ** k >= 256 ? 0 : -1);
  const w = editWorld({ store, root, D, colour: { kind: 'clay', ...clayDesc({ D, lump: 0, ground: 1 }) } });
  const eye = [s * 0.51, 300, s * 0.52], st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  settle(w, st, eye, 'ground');
  const lodBefore = new Map(st.frame.draw.map(d => [d.key, d.lod]));
  // In the air, in an empty chunk the cut has never held. A corner voxel, so the
  // chunk's six same-lod neighbours are all that could be stale.
  const cx = Math.floor(eye[0] / 64) * 64, cz = Math.floor(eye[2] / 64) * 64;
  const air = { level: 0, X: cx, Y: 320, Z: cz }, key = keyOf(0, cx / 64, 5, cz / 64);
  assert.ok(!st.sel.nodes.has(key), 'that chunk should be empty so far');
  assert.ok(w.place(st, air, 0xff0000));
  const { log } = w.sim.fly({ cost: TEST_COST, streamer: st, path: still(eye), frames: 60, check: frameChecker('adding',  { oneRoot: () => true }) });
  assert.ok(st.frame.drawKeys.has(key), 'the new chunk never appeared');
  for (const row of log) assert.equal(row.up, 0, 'a region fell back to its parent');
  for (const [k, lod] of lodBefore) assert.ok(st.frame.drawKeys.has(k) || lod >= 3, `${k} stopped being drawn`);
  // Carve a whole chunk of the ground out: the frame must never hide faces next
  // to something gone. Its neighbours are stale with it, and the flip takes them all.
  const pit = { level: 6, X: cx / 64, Y: 3, Z: cz / 64 }, pitKey = keyOf(0, cx / 64, 3, cz / 64);
  assert.ok(st.frame.drawKeys.has(pitKey) || st.sel.nodes.has(pitKey), 'the pit should be in the cut');
  assert.ok(w.erase(st, pit));
  w.sim.fly({ cost: TEST_COST, streamer: st, path: still(eye), frames: 200, check: frameChecker('carving', { oneRoot: () => true }) });
  assert.ok(!st.frame.drawKeys.has(pitKey), 'the carved chunk is still drawn');
  assert.ok(!st.sel.nodes.has(pitKey));
  assert.ok(!st.editing);
});

/* §5's trap as a user would hit it. Place red, wait; break, place blue; the root is
   back to red's, so ids say nothing changed. Rest must show blue. The step between
   also rests, once, so every route is taken: seen red, unseen red. */
test('break and recolour: the root comes back and the colour doesn\'t', () => {
  for (const kind of ['records', 'page']){
    const D = 8, w = ballWorld(D), s = 2 ** D, eye = [s * 0.5, s * 0.5, s * 0.02], twin = denseTwin(w);
    const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish, kindRule: () => kind });
    settle(w, st, eye, 'start');
    const { hit } = aimAt(w.store, w.log.root, D, eye, [0, 0, 1], 0);
    const t = { level: 0, X: hit.x, Y: hit.y, Z: hit.z - 1 };
    const place = c => { assert.ok(w.place(st, t, c)); twin.place(t, c); }, erase = () => { assert.ok(w.erase(st, t)); twin.erase(t); };
    place(0xff0000);
    settle(w, st, eye, 'red');
    const red = w.log.root;
    assert.equal(wordAt(st, t, D), attrOfRgb(0xff0000), `${kind}: red`);
    erase(); place(0x0000ff);            // in one frame, unseen
    assert.equal(w.log.root, red, 'the ids should say nothing changed');
    settle(w, st, eye, 'blue');
    assert.equal(wordAt(st, t, D), attrOfRgb(0x0000ff), `${kind}: blue`);
    assertSameAsTwin(st, twin.build(), eye, `${kind} blue`);
    erase(); settle(w, st, eye, 'gone');
    place(0x00ff00); settle(w, st, eye, 'green');      // seen empty
    assert.equal(wordAt(st, t, D), attrOfRgb(0x00ff00), `${kind}: green`);
    assert.ok(w.undo(st)); twin.undo(); settle(w, st, eye, 'undone');
    assert.ok(w.redo(st)); twin.redo(); settle(w, st, eye, 'redone');
    assert.equal(wordAt(st, t, D), attrOfRgb(0x00ff00), `${kind}: green again`);
    assertSameAsTwin(st, twin.build(), eye, `${kind} green`);
    // The trap in its plainest form: both ops before the view hears of either, so
    // only one setRoot, with the root it already shows. Nothing but the colour
    // revision can tell. (Above, the break's own edit rebuilt the chunk on the way.)
    const shown = st.S.world.root;
    assert.ok(w.log.erase(w.store, D, t)); twin.erase(t);
    assert.ok(w.log.place(w.store, D, t, 0x804020)); twin.place(t, 0x804020);
    assert.equal(w.log.root, shown, 'the root should be the one on screen');
    st.setRoot(w.log.root, { paint: [t] });
    assert.ok(st.editing, 'the same root with paint is still an edit');
    settle(w, st, eye, 'one step');
    assert.equal(wordAt(st, t, D), attrOfRgb(0x804020), `${kind}: recoloured in one step`);
    assertSameAsTwin(st, twin.build(), eye, `${kind} one step`);
  }
});

/* An entry that left the cut comes back to a world where its ids are right and its
   colour isn't. Nothing tells it, since there's no invalidation list: only the shown
   root's colour index, which has to outlive the edit that wrote it. */
test('a chunk off the cut while its colour changes comes back right', () => {
  const D = 8, w = ballWorld(D), s = 2 ** D, eye = [s * 0.5, s * 0.5, s * 0.02], far = [s * 0.5, s * 0.5, s * 40], twin = denseTwin(w);
  const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  settle(w, st, eye, 'near');
  const { hit } = aimAt(w.store, w.log.root, D, eye, [0, 0, 1], 0), t = { level: 0, X: hit.x, Y: hit.y, Z: hit.z - 1 };
  const key = keyOf(0, t.X >> 6, t.Y >> 6, t.Z >> 6);
  assert.ok(w.place(st, t, 0xff0000)); twin.place(t, 0xff0000);
  settle(w, st, eye, 'red');
  const entry = st.entry(key);
  settle(w, st, far, 'away');
  assert.ok(!st.sel.nodes.has(key) && st.entry(key) === entry, 'the chunk should be off the cut and still in the cache');
  assert.ok(w.erase(st, t)); twin.erase(t);
  settle(w, st, far, 'broken, from away');
  assert.ok(w.place(st, t, 0x0000ff)); twin.place(t, 0x0000ff);
  settle(w, st, far, 'blue, from away');
  assert.equal(st.entry(key), entry, 'nothing should have touched it');
  assert.deepEqual(Array.from(entry.stamp), Array.from(stampOf(w.store, w.log.root, D, 0, t.X >> 6, t.Y >> 6, t.Z >> 6)), 'its ids should be right again');
  settle(w, st, eye, 'back');
  assert.notEqual(st.entry(key), entry, 'it came back without being rebuilt');
  assert.equal(wordAt(st, t, D), attrOfRgb(0x0000ff));
  assertSameAsTwin(st, twin.build(), eye, 'back');
});

/* A block larger than a chunk swallows solid chunks whose ids don't move, so a
   step's paint is the only thing that says their words did: on the place, on its
   undo, on its redo, and when it waits behind another edit with another op. */
test('a block over solid chunks: paint alone repaints them, through undo, redo and a wait', () => {
  const D = 9, store = createStore(), side = 2 ** D;
  const { root } = store.fromField(D, (k, x, y) => (y + 1) * 2 ** k <= 200 ? 1 : y * 2 ** k >= 200 ? 0 : -1);
  const w = editWorld({ store, root, D, colour: { kind: 'shape', name: 'half-space', D } });
  const eye = [-24, 70, 5], st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  const wall = { level: 0, X: 0, Y: 70, Z: 5 }, key = keyOf(0, 0, 1, 0), big = { level: 8, X: 0, Y: 0, Z: 0 };
  settle(w, st, eye, 'ground');
  const baseWord = wordAt(st, wall, D), stampBefore = Array.from(st.entry(key).stamp);
  // Something earlier in the log, so an undo that names the wrong op names this.
  assert.ok(w.place(st, { level: 0, X: side - 1, Y: 250, Z: side - 1 }, 0x123456));
  settle(w, st, eye, 'an earlier op');
  assert.ok(w.place(st, big, 0xff0000));
  settle(w, st, eye, 'big');
  assert.deepEqual(Array.from(st.entry(key).stamp), stampBefore, 'the chunk\'s ids should not have moved');
  assert.equal(wordAt(st, wall, D), attrOfRgb(0xff0000), 'the place');
  assert.ok(w.undo(st)); settle(w, st, eye, 'undo');
  assert.equal(wordAt(st, wall, D), baseWord, 'the undo');
  assert.ok(w.redo(st)); settle(w, st, eye, 'redo');
  assert.equal(wordAt(st, wall, D), attrOfRgb(0xff0000), 'the redo');
  assert.ok(w.undo(st)); settle(w, st, eye, 'undo again');
  // Waiting: an edit is open, and two more ops queue up behind it, this one first.
  assert.ok(w.place(st, { level: 0, X: side - 1, Y: 251, Z: side - 1 }, 0x123456));
  assert.ok(st.S.edit);
  assert.ok(w.place(st, { level: 8, X: 0, Y: 0, Z: 0 }, 0x00ff00));
  assert.ok(w.place(st, { level: 0, X: side - 1, Y: 252, Z: side - 1 }, 0x123456));
  settle(w, st, eye, 'after the wait');
  assert.equal(wordAt(st, wall, D), attrOfRgb(0x00ff00), 'paint lost while it waited');
});

/* Driven by hand, as the page's service runs every frame and its update only when
   the eye moves: a flight calling update each frame would hide what's here. */
const pump = (w, st, limit = 60) => {
  for (let i = 0; i < limit && st.S.edit; i++){
    for (let j; (j = st.nextJob());) st.complete(j, w.sim.run(j));
    st.service();
  }
};
const surface = (w, D, eye) => { const { hit } = aimAt(w.store, w.log.root, D, eye, [0, 0, 1], 0); return { level: 0, X: hit.x, Y: hit.y, Z: hit.z }; };
test('edits by hand: the next edit opens at the flip, a failed job can\'t hold one up, nor can the job budgets', () => {
  const D = 9, s = 2 ** D, eye = [s * 0.5, s * 0.5, s * 0.02];
  { // With no update to open it, a waiting edit has to open at the flip.
    const w = ballWorld(D), st = w.sim.makeStreamer({ publish: w.publish });
    settle(w, st, eye, 'start');
    const t = surface(w, D, eye);
    assert.ok(w.erase(st, t));
    const first = st.S.edit;
    assert.ok(w.erase(st, { ...t, Y: t.Y + 3 }) || w.erase(st, { ...t, X: t.X + 3 }));
    assert.equal(st.S.edit, first, 'an edit in progress keeps its root');
    while (st.S.edit === first){ for (let j; (j = st.nextJob());) st.complete(j, w.sim.run(j)); st.service(); }
    assert.ok(st.S.edit && st.S.edit.root === w.log.root, 'the waiting edit should have opened at the flip');
    pump(w, st);
    assert.equal(st.S.world.root, w.log.root);
  }
  { // A chunk that failed twice is given up on, as everywhere: the flip goes ahead.
    const w = ballWorld(D), st = w.sim.makeStreamer({ publish: w.publish });
    settle(w, st, eye, 'start');
    assert.ok(w.erase(st, surface(w, D, eye)));
    const job = st.nextJob();
    st.fail(job, 'planted');
    st.service();
    const again = (() => { for (let j; (j = st.nextJob());){ if (j.key === job.key) return j; st.complete(j, w.sim.run(j)); } })();
    assert.ok(again, 'one failure should be retried');
    st.fail(again, 'planted');
    pump(w, st);
    assert.ok(!st.S.edit, 'a chunk that failed twice held the flip up');
    assert.equal(st.S.world.root, w.log.root);
    assert.ok(!st.current(job.key), 'that chunk really is out of date');
  }
  { // A group wider than the job budgets still finishes: held results don't count.
    const w = ballWorld(D), st = w.sim.makeStreamer({ publish: w.publish });
    settle(w, st, eye, 'start');
    st.setOptions({ resultLimit: 2, resultBytes: DEFAULTS.estimate });
    assert.ok(w.erase(st, surface(w, D, eye)));
    pump(w, st);
    assert.ok(!st.S.edit, 'the budgets starved the edit');
    assert.ok(st.S.stats.lastFlipInstalls > 2, `a group of ${st.S.stats.lastFlipInstalls} doesn't test the budget`);
  }
});

/* Leaves only, so a leaf waiting to merge is drawn as its children, which aren't in
   the cut. An edit must ask for the leaf: a job for a child would be thrown away as
   unwanted, and the edit would ask again for ever. */
test('an edit under a merge asks for the leaf, not its fallback children', () => {
  const D = 9, s = 2 ** D, w = ballWorld(D), st = w.sim.makeStreamer({ publish: w.publish, splitsResident: false });
  const near = [s * 0.5, s * 0.5, s * 0.02], away = [s * 0.5, s * 0.5, -s * 0.2];
  for (let i = 0; i < 200; i++){
    st.update(near);
    for (let j; (j = st.nextJob());) st.complete(j, w.sim.run(j));
    st.service();
  }
  st.update(away);
  const fallback = st.frame.draw.find(d => !st.sel.nodes.has(d.key));
  assert.ok(fallback, 'the view from away should be drawing a merge\'s children');
  // A voxel of that child.
  let id = fallback.id, x = fallback.x, y = fallback.y, z = fallback.z;
  for (let k = fallback.lod + 6; k > 0; k--){
    const o = [0, 1, 2, 3, 4, 5, 6, 7].find(o => w.store.child(id, o) !== EMPTY);
    id = w.store.child(id, o); x = 2 * x + (o & 1); y = 2 * y + (o >> 1 & 1); z = 2 * z + (o >> 2);
  }
  assert.ok(w.erase(st, { level: 0, X: x, Y: y, Z: z }));
  pump(w, st);
  assert.ok(!st.S.edit, 'the edit never flipped');
  assert.ok(st.frame.drawKeys.has(fallback.parent.key), 'the leaf should have replaced its children');
  assert.ok(st.current(fallback.parent.key));
});

/* The eye jumps while an edit is open (docs/onelog-log.md §5). The edit's chunks
   under one parent are held while another of its chunks is still out; then the eye
   moves away, so that parent is a leaf again, not resident, and the held chunks are
   drawn as its fallback children. The plan counts them and asks for nothing more.
   The flip has to install them although the cut no longer wants them: a flip that
   dropped them drew their entries from before the edit. Leaves only, as above, so
   the parent isn't resident. Found in the browser as a lod-14 chunk drawn out of
   date after a 600-voxel jump, and in Node in 6 of 10 random jump flights on flat
   ground at D = 14 (only 1 in 5 at D = 10, hence this by hand). */
test('a jump mid-edit: chunks held as leaves and merged by the jump are installed at the flip', () => {
  const D = 9, s = 2 ** D, near = [s * 0.5, s * 0.5, s * 0.02], away = [s * 0.5, s * 0.5, -s * 0.2];
  let tried = 0, caught = 0;
  const probe = () => {
    const w = ballWorld(D), st = w.sim.makeStreamer({ publish: w.publish, splitsResident: false });
    for (let i = 0; i < 200; i++){ st.update(near); for (let j; (j = st.nextJob());) st.complete(j, w.sim.run(j)); st.service(); }
    st.update(away);
    const kids = st.frame.draw.filter(d => !st.sel.nodes.has(d.key));
    st.update(near);
    return { w, st, kids };
  };
  const { kids } = probe();
  assert.ok(kids.length > 0, 'the view from away should be drawing a merge\'s children');
  for (const K of kids){
    const { w, st } = probe(), L = K.parent;
    // A voxel of K, so the edit's chunks are K and its neighbours, some outside L.
    let id = K.id, x = K.x, y = K.y, z = K.z;
    for (let k = K.lod + 6; k > 0; k--){
      const o = [0, 1, 2, 3, 4, 5, 6, 7].find(o => w.store.child(id, o) !== EMPTY);
      id = w.store.child(id, o); x = 2 * x + (o & 1); y = 2 * y + (o >> 1 & 1); z = 2 * z + (o >> 2);
    }
    assert.ok(w.erase(st, { level: 0, X: x, Y: y, Z: z }));
    st.update(near);
    // Every job the edit asks for: those under L land and are held, the rest wait.
    const under = new Set(childrenOf(st.S.edit.world, L).map(c => c.key)), out = [];
    let heldUnder = 0;
    for (let j; (j = st.nextJob());) if (under.has(j.key)){ st.complete(j, w.sim.run(j)); heldUnder++; } else out.push(j);
    st.service();
    if (!out.length || !heldUnder || !st.S.edit) continue;
    tried++;
    st.update(away);
    assert.ok(st.sel.leafKeys.has(L.key) && !st.S.cache.has(L.key), `${K.key}: ${L.key} should be an absent leaf from away`);
    for (const j of out) st.complete(j, w.sim.run(j));
    const flips = st.S.stats.flips;
    for (let i = 0; i < 60 && st.S.stats.flips === flips; i++){ for (let j; (j = st.nextJob());) st.complete(j, w.sim.run(j)); st.service(); }
    assert.equal(st.S.stats.flips, flips + 1, `${K.key}: the edit never flipped`);
    if (st.frame.draw.some(d => under.has(d.key))) caught++;
    for (const d of st.frame.draw) assert.ok(st.current(d.key), `${K.key}: ${d.key} drawn out of date after the flip`);
  }
  assert.ok(tried > 0 && caught > 0, `${tried} cases had held chunks under a parent and others out; in ${caught} the flip drew the held chunks`);
});

const attrOfRgb = c => attrOf8(c & 255, c >> 8 & 255, c >> 16 & 255);
// The word drawn for voxel t, from whichever kind holds it.
function wordAt(st, t, D){
  const key = keyOf(0, t.X >> 6, t.Y >> 6, t.Z >> 6), e = st.entry(key), cell = (t.X & 63) | (t.Y & 63) << 6 | (t.Z & 63) << 12;
  assert.ok(e, `no chunk ${key} at D = ${D}`);
  const morton = v => { let m = 0; for (let b = 0; b < 6; b++) m |= (v >> b & 1) << (3 * b); return m; };
  const index = morton(t.X & 63) | morton(t.Y & 63) << 1 | morton(t.Z & 63) << 2;
  if (e.kind === 'page'){
    const brick = index >> 9, at = e.page.attrAt[brick], cellBit = index & 511, mask = e.page.attr.subarray(at, at + 16);
    let n = 0;
    for (let i = 0; i < cellBit; i++) if (mask[i >> 5] >> (i & 31) & 1) n++;
    assert.ok(mask[cellBit >> 5] >> (cellBit & 31) & 1, `voxel ${cell} isn't shown`);
    return e.page.attr[at + 16 + n];
  }
  for (let i = 0; i < e.count; i++) if ((e.records[i] & 0x3ffff) === index) return e.attrs[i];
  assert.fail(`voxel ${cell} isn't drawn`);
}

/* Random clicks, undos and redos at 5 a second, with a flying eye and checkerboard
   kinds, against a dense twin that shares no code path. Every frame is held to the
   invariants, and at rest each chunk of the cut must be the twin's byte for byte. */
test('the twin: random edits on a moving eye rest byte for byte equal to a world built from scratch', () => {
  for (const [label, make, seed] of [['ball', () => ballWorld(8), 11], ['terrain', () => ballWorld(8, 'terrain'), 12], ['gyroid', () => ballWorld(8, 'gyroid'), 13]]){
    const w = make(), D = w.D, s = 2 ** D, twin = denseTwin(w), rand = seeded(seed), eye0 = [s * 0.2, s * 0.6, s * 0.1], eye1 = [s * 0.7, s * 0.55, s * 0.4];
    const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish, kindRule: checkerKinds });
    settle(w, st, eye0, `${label} start`);
    let ops = 0, picks = 0;
    const click = eye => {
      const r = rand();
      if (r < 0.1){ if (w.undo(st)){ twin.undo(); ops++; } return; }
      if (r < 0.17){ if (w.redo(st)){ twin.redo(); ops++; } return; }
      const level = [0, 0, 0, 0, 1, 2, 3, 6][Math.floor(rand() * 8)], colour = Math.floor(rand() * 0xffffff);
      const dir = [rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1], aim = aimAt(w.store, w.log.root, D, eye, dir, level);
      let t = null, breaking = rand() < 0.4;
      if (aim && rand() < 0.8){ picks++; t = breaking ? aim.breakAt : aim.placeAt; }
      else { const side = 2 ** (D - level); t = { level, X: Math.floor(rand() * side), Y: Math.floor(rand() * side), Z: Math.floor(rand() * side) }; }
      if (!t) return;
      if (breaking ? w.erase(st, t) : w.place(st, t, colour)){
        breaking ? twin.erase(t) : twin.place(t, colour);
        ops++;
      }
    };
    const path = waitThen(0, eye0, eye1, 0.1 * s);
    const { log } = w.sim.fly({ cost: TEST_COST, streamer: st, path, frames: 900,
                                before: (f, _, eye) => { if (f % 12 === 0) click(eye); if (f % 200 === 100){ click(eye); click(eye); } },
                                check: frameChecker(label, { noHolesAfterTop: true }) });
    assert.ok(ops > 40 && picks > 20, `${label}: only ${ops} edits, ${picks} from a pick`);
    assert.ok(log[log.length - 1].flips > 20, `${label}: ${log[log.length - 1].flips} flips`);
    const eye = path(1e9);
    settle(w, st, eye, `${label} rest`, 1200);
    assert.equal(w.log.root, st.S.world.root);
    assert.equal(createCounts(w.store).of(w.log.root), twin.occ.reduce((a, v) => a + v, 0), `${label}: voxels`);
    assertSameAsTwin(st, twin.build(), eye, label);
    assert.equal(st.S.stats.failed, 0);
  }
});

test('a still eye never sees two roots at once, through a burst of clicks, and every flip is a root the log held', () => {
  const D = 9, w = ballWorld(D), s = 2 ** D, eye = [s * 0.5, s * 0.5, s * 0.02], rand = seeded(9);
  const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  settle(w, st, eye, 'start');
  const held = new Set([w.log.root]);
  const checker = frameChecker('burst', { oneRoot: () => true });
  w.sim.fly({ cost: TEST_COST, streamer: st, path: still(eye), frames: 400, jobScale: 4,
    before: f => {
      if (f > 200) return;
      const aim = aimAt(w.store, w.log.root, D, eye, [rand() - 0.5, rand() - 0.5, 1], 0);
      if (!aim) return;
      if (rand() < 0.5 && aim.placeAt) w.place(st, aim.placeAt, Math.floor(rand() * 0xffffff)); else w.erase(st, aim.breakAt);
      held.add(w.log.root);
    },
    check: (row, ctx) => {
      checker(row, ctx);
      assert.ok(held.has(st.S.world.root), 'a flip showed a root the log never held');
    } });
  assert.equal(st.S.world.root, w.log.root);
});

/* Clicks every frame against slow jobs: requiring the latest root would never flip
   (§3.4). Flips must keep landing and the view must end exact, without a flush. */
test('clicking faster than jobs land doesn\'t starve the view, and the jobs are not lost', () => {
  const D = 9, w = ballWorld(D), s = 2 ** D, eye = [s * 0.5, s * 0.5, s * 0.02], rand = seeded(3);
  const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  settle(w, st, eye, 'start');
  const revision = st.revision;
  const flips0 = st.S.stats.flips;
  // One flight, clicks and then rest, as a flight's workers end with the flight.
  const { log } = w.sim.fly({ cost: TEST_COST, streamer: st, path: still(eye), frames: 900, jobMs: 40,
    before: f => { if (f >= 300) return; const aim = aimAt(w.store, w.log.root, D, eye, [rand() - 0.5, rand() - 0.5, 1], 0); if (aim) w.erase(st, aim.breakAt); },
    check: frameChecker('fast clicks', { noHolesAfterTop: true }) });
  assert.ok(log[299].flips - flips0 >= 10, `only ${log[299].flips - flips0} flips in 5 s of clicking`);
  assert.ok(w.log.count > 100, `only ${w.log.count} clicks took`);
  assert.equal(st.revision, revision, 'an edit flushed the cache');
  assert.ok(log.every(r => r.drawn > 1), 'fell back to the top chunk');
  assert.ok(converged(log.slice(300)) >= 0, 'never caught up');
  assert.equal(st.S.world.root, w.log.root);
});

test('the queue after a flip: holes, drawn out-of-date chunks nearest first, missing, other out-of-date, then kinds', () => {
  const D = 9, w = ballWorld(D), s = 2 ** D, eye = [s * 0.5, s * 0.5, s * 0.02];
  const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  settle(w, st, eye, 'start');
  const { hit } = aimAt(w.store, w.log.root, D, eye, [0, 0, 1], 0);
  w.erase(st, { level: 0, X: hit.x, Y: hit.y, Z: hit.z });
  for (let i = 0; i < 40 && st.S.edit; i++){
    for (let j; (j = st.nextJob());) st.complete(j, w.sim.run(j));
    st.service();
  }
  assert.ok(!st.S.edit, 'the edit never flipped');
  // Everything drawn is right, so what's left out of date is split. Force one
  // drawn chunk into the wrong kind, which must land behind those.
  const firstOld = st.S.queue.findIndex(c => !st.current(c.key));
  assert.ok(firstOld >= 0, 'nothing is out of date: the mip chain should be');
  const old = st.S.queue[firstOld].key, drawn = st.frame.draw[0].key;
  assert.ok(st.current(drawn));
  st.setOptions({ kindRule: c => c.key === drawn ? 'page' : 'records' });
  st.update(eye);
  const order = st.S.queue.map(c => c.key);
  assert.ok(order.includes(old) && order.includes(drawn) && order.indexOf(old) < order.indexOf(drawn), 'an out-of-date chunk should go before a kind switch');
  // And a chunk that's drawn and out of date goes first of all. Off the cut and
  // back would do it; so does the entry's stamp going wrong, which is what that is.
  const entry = st.entry(drawn);
  entry.stamp = entry.stamp.map(v => v ^ 1);
  st.update(eye);
  assert.equal(st.S.queue[0].key, drawn, 'the drawn out-of-date chunk should go first');
});

test('an undo while jobs are out: the view goes back with no work, and a wasted result never replaces a right entry', () => {
  const D = 9, w = ballWorld(D), s = 2 ** D, eye = [s * 0.5, s * 0.5, s * 0.02];
  const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  settle(w, st, eye, 'start');
  const { hit } = aimAt(w.store, w.log.root, D, eye, [0, 0, 1], 0);
  const t = { level: 0, X: hit.x, Y: hit.y, Z: hit.z };
  const start = w.log.root, gens = new Map([...st.S.cache].map(([k, e]) => [k, e.gen]));
  // A break, flipped, leaving its split chunks out of date with jobs for them out.
  w.erase(st, t);
  for (let i = 0; i < 40 && st.S.edit; i++){
    for (let j; (j = st.nextJob());) st.complete(j, w.sim.run(j));
    st.service();
  }
  const out = []; for (let j; (j = st.nextJob());) out.push(j);
  assert.ok(out.length && out.every(j => j.root === w.log.root && j.root !== start), 'the far jobs should name the new root');
  const untouched = out[0].key;
  w.undo(st);
  assert.equal(w.log.root, start);
  for (let i = 0; i < 40 && st.S.edit; i++){
    for (let j; (j = st.nextJob());){ if (j.key !== untouched) st.complete(j, w.sim.run(j)); }
    st.service();
  }
  assert.ok(!st.S.edit, 'the undo never flipped');
  // The split chunk was never replaced, so the undo left it right, and the far
  // job's result (for the root that's gone) must not go over it.
  assert.equal(st.entry(untouched).gen, gens.get(untouched));
  assert.ok(st.current(untouched));
  const job = out[0];
  st.complete(job, w.sim.run(job));
  st.service();
  assert.equal(st.entry(untouched).gen, gens.get(untouched), 'a wasted result replaced a right entry');
  assert.ok(st.S.stats.discarded > 0);
});

test('edit edges: setRoot before the first update, no paint and no change, emptying the world, and a new world mid-edit', () => {
  const D = 8, w = ballWorld(D), s = 2 ** D, eye = [s * 0.5, s * 0.5, s * 0.02], st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  // Before any eye: nothing happens until update() has one to cut for.
  assert.ok(w.place(st, { level: 0, X: 1, Y: 1, Z: 1 }, 5));
  assert.equal(st.S.edit, null);
  assert.ok(st.editing);
  settle(w, st, eye, 'first');
  assert.equal(st.S.world.root, w.log.root);
  // The same root with no paint is nothing at all.
  const flips = st.S.stats.flips;
  st.setRoot(w.log.root);
  assert.ok(!st.editing);
  settle(w, st, eye, 'nothing');
  assert.equal(st.S.stats.flips, flips);
  // Everything gone: the cut is empty, nothing drawn, nothing pinned. Then back.
  const full = { level: D, X: 0, Y: 0, Z: 0 };
  assert.ok(w.erase(st, full));
  w.sim.fly({ cost: TEST_COST, streamer: st, path: still(eye), frames: 30, check: frameChecker('emptied') });
  assert.equal(st.S.world.root, EMPTY);
  assert.equal(st.frame.draw.length, 0);
  assert.equal(st.S.pinned, null);
  assert.ok(w.place(st, { level: 3, X: 4, Y: 4, Z: 4 }, 9));
  settle(w, st, eye, 'from nothing');
  assert.ok(st.frame.draw.length > 0);
  assert.ok(st.S.pinned);
  // A new world in the middle of an edit forgets it.
  assert.ok(w.erase(st, { level: 3, X: 4, Y: 4, Z: 4 }));
  assert.ok(st.editing);
  const next = ballWorld(D);
  st.setWorld(createWorld(next.store, next.root, D));
  assert.ok(!st.editing);
  assert.equal(st.S.world.root, next.root);
  assert.throws(() => createStreamer({ now: () => 0 }).setRoot(1), /no world/);
});

/* Clay at the real depth: chunks up to lod 14, a held result per edit, and every
   count past where a double can feel a voxel. The twin is a world built from the log
   in a store of its own, since a dense copy is out of the question. */
test('clay at D = 20: clicks rest equal to a fresh build, with few chunks in each flip', () => {
  const desc = clayDesc(), D = desc.D, store = createStore(), built = buildClay(desc, store), s = 2 ** D;
  const w = editWorld({ store, root: built.root, D, colour: { kind: 'clay', ...desc } });
  const eye = [s / 2 + 1, s / 2 + 3, s / 2 - 200], dir = [0.01, 0.02, 1], rand = seeded(21);
  const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  settle(w, st, eye, 'clay', 2000);
  const flipSizes = [], checker = frameChecker('clay', { oneRoot: () => true });
  w.sim.fly({ cost: TEST_COST, streamer: st, path: still(eye), frames: 240,
    before: f => {
      if (f % 12) return;
      const aim = aimAt(store, w.log.root, D, eye, [dir[0] + (rand() - 0.5) * 0.2, dir[1] + (rand() - 0.5) * 0.2, 1], 0);
      assert.ok(aim, 'the lump should be in reach');
      if (rand() < 0.5 && aim.placeAt) w.place(st, aim.placeAt, Math.floor(rand() * 0xffffff)); else w.erase(st, aim.breakAt);
    },
    check: (row, ctx) => { checker(row, ctx); if (row.flipped) flipSizes.push(row.flipped); } });
  settle(w, st, eye, 'clay rest', 2000);
  assert.ok(flipSizes.length >= 10, `${flipSizes.length} flips`);
  // The cut is about 1,000 chunks: a click should move a handful of them.
  assert.ok(Math.max(...flipSizes) <= 40, `a flip of ${Math.max(...flipSizes)} chunks`);
  // A world built only from the log, in its own store, with its own table.
  const other = createStore(), base = buildClay(desc, other);
  let root = base.root;
  const ops = w.log.ops();
  for (let i = 0; i < w.log.count; i++){
    const j = i * LOG_WORDS, l = ops[j + 1];
    root = place(other, root, D, l, ops[j + 2], ops[j + 3], ops[j + 4], ops[j + 5] === BREAK ? EMPTY : other.solid(l));
  }
  const counts = createCounts(other), field = blockField(w.log, colourOf({ kind: 'clay', ...desc }));
  const twin = { world: createWorld(other, root, D), run: createJobRunner(worldSnapshot(other, root, D, { counts, colour: { kind: 'twin' } }), () => field) };
  assertSameAsTwin(st, twin, eye, 'clay');
});


/* ---- drops (through the streamer; docs/scene-plan.md step 3) ------------------------
   A world dropped into a world is an edit: the log's step gives setRoot its
   paint, the tailer carries the drops in `ops`, and the runner builds the scene
   field from them. These ran on scene-core's drop log until its road went
   (maintenance.md §7); the one log with drops alone is that log (one-log.test.js). The children are scene-log.test.js's three: a baked one, a
   named one, and one with no colour. The twin bakes the live drops from scratch in
   a store of its own and colours them with a sceneField over fields of its own;
   the bake and the field are held to dense oracles in scene-core.test.js and
   scene-field.test.js, so what this holds is the road between: the log, the
   tails, the runner's follower, paint and the flip. */
let SCENE_KIDS = null;
function sceneKids(){
  if (SCENE_KIDS) return SCENE_KIDS;
  const b = solidBaked(5, 3), n = solidBaked(5, 17), p = solidBaked(4, 29);
  return SCENE_KIDS = [
    { store: b.store, root: b.root, D: 5, skin: b.skin, colour: { kind: 'baked', skin: b.skin, words: b.words } },
    { store: n.store, root: n.root, D: 5, colour: { kind: 'shape', name: 'torus', D: 5 } },
    { store: p.store, root: p.root, D: 4, colour: null },
  ];
}
const sceneBall = (D = 8, name = 'sphere') => {
  const store = createStore(), { root } = store.fromField(D, fieldOf(SHAPES.find(x => x.name === name), D));
  return editWorld({ store, root, D, colour: { kind: 'shape', name, D } });
};
/* A random drop: a child, a turn, a scale from −1 to +1, a corner anywhere its cube
   meets the world, a fifth of them on the 16 grid (the snap's repeats). Given an
   eye, half of them are centred where a random ray from it hits. */
function randomSceneDrop(rand, w, eye = null){
  const K = sceneKids(), r = rand(), world = r < 0.5 ? K[0] : r < 0.8 ? K[1] : K[2];
  const scale = [-1, 0, 0, 1][Math.floor(rand() * 4)], side = 2 ** (world.D + scale), N = 2 ** w.D;
  const hit = eye && rand() < 0.5 ? aimAt(w.store, w.log.root, w.D, eye, [rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1], 0)?.hit : null;
  const at = [0, 1, 2].map(i => {
    let v = hit ? [hit.x, hit.y, hit.z][i] - side / 2 : Math.floor(rand() * (N + side - 1)) - side + 1;
    if (rand() < 0.2) v -= v % 16;
    return v;
  });
  return { world, at, turn: PROPER[Math.floor(rand() * 24)], scale };
}
function sceneTwin(w){
  const live = [], redo = [];
  return {
    drop(p){ live.push(p); redo.length = 0; },
    undo(){ redo.push(live.pop()); },
    redo(){ live.push(redo.pop()); },
    get live(){ return live; },
    build(){
      // A saved world's base is its baked skin, pruned and imported with the root.
      const bake = w.snap.colour?.kind === 'baked' ? w.snap.colour : null;
      const store = createStore(), { keys, map } = prune(w.store.snapshot().keys, bake ? [w.root, bake.skin] : [w.root]), ids = store.importKeys(keys), base = ids[map[w.root]];
      const root = bakeScene(store, base, w.D, live), counts = createCounts(store), fields = new Map();
      const fieldOf = k => {
        if (!fields.has(k)) fields.set(k, k.colour === null ? null : k.colour.kind === 'baked'
          ? createBaked(store, importWorld(store, k).skin, k.D, k.colour.words, { counts }) : colourOf(k.colour));
        return fields.get(k);
      };
      const field = sceneField(store, colourOf(w.snap.colour), live.map(p => ({ T: preparedChild(store, p).id, D: p.world.D, at: p.at, turn: p.turn, scale: p.scale, colour: fieldOf(p.world) })));
      const snap = worldSnapshot(store, root, w.D, { counts, colour: { kind: 'twin' } });
      return { store, root, run: createJobRunner(snap, () => field), world: createWorld(store, root, w.D) };
    },
  };
}
const everyChunk = (D, lods) => {
  const out = [];
  for (const lod of lods){ const g = 2 ** (D - 6 - lod); for (let z = 0; z < g; z++) for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) out.push([lod, x, y, z]); }
  return out;
};

/* "Same stamp, same bytes" with drops (stream-core §2c; scene-plan §1.6's argument
   for why a scene field keeps the rule): an entry whose seven ids and colour
   revision say it's still right must have the same bytes. A drop into rock moves no
   id, so paint alone has to hold it back or let it through. */
test('same stamp, same bytes: on every chunk, through drops, undos and redos', () => {
  const D = 8, w = sceneBall(D, 'terrain'), run = createJobRunner(w.snap, colourOf);
  const paint = createPaint(D), rand = seeded(2025), chunks = everyChunk(D, [0, 1, 2]);
  const look = () => new Map(chunks.flatMap(([lod, x, y, z]) => ['records', 'page'].map(kind => {
    const r = run({ lod, cx: x, cy: y, cz: z, lodRule: lod ? 'shadow' : 'any', kind, root: w.log.root });
    return [`${lod}:${x},${y},${z}/${kind}`, kind === 'page' ? [r.bits, r.attr, r.attrAt] : [r.records, r.attrs]];
  })));
  const stamps = () => new Map(chunks.map(([lod, x, y, z]) => [`${lod}:${x},${y},${z}`, stampOf(w.store, w.log.root, D, lod, x, y, z)]));
  let before = look(), oldStamp = stamps(), rev = 0, heldBack = 0, changed = 0, rootStill = 0;
  for (let i = 0; i < 24; i++){
    const r = rand(), root = w.log.root;
    const step = r < 0.7 ? w.log.drop(w.store, D, randomSceneDrop(rand, w)) : r < 0.85 ? w.log.undo() : w.log.redo();
    if (!step) continue;
    if (w.log.root === root) rootStill++;
    rev++;
    for (const b of step.paint) paint.touch(b, rev);
    run.tail(w.tailer());
    const after = look(), newStamp = stamps();
    for (const [lod, x, y, z] of chunks){
      const key = `${lod}:${x},${y},${z}`, same = oldStamp.get(key).every((v, j) => v === newStamp.get(key)[j]) && paint.revOf(lod, x, y, z) < rev;
      for (const kind of ['records', 'page']){
        const a = before.get(`${key}/${kind}`), b = after.get(`${key}/${kind}`);
        const equal = a.every((v, j) => v.length === b[j].length && v.every((u, n) => u === b[j][n]));
        if (same){ heldBack++; assert.ok(equal, `step ${i}: ${key} ${kind} has the same stamp and different bytes`); }
        else if (!equal) changed++;
      }
    }
    before = after; oldStamp = newStamp;
  }
  assert.ok(heldBack > 600, `only ${heldBack} chunks were held back by their stamps`);
  assert.ok(changed > 60, `only ${changed} chunks changed`);
  assert.ok(rootStill > 0, 'no drop left the root as it was, so paint alone was never tested');
});

/* A drop wholly inside the ground, its top on the surface: no node moves, and the
   surface under it takes the child's colours. setRoot with the same root and paint
   still opens an edit (stream-core §3), and undo puts the ground's colours back. */
test('a drop into solid ground moves no node and still recolours, through undo and redo', () => {
  const D = 8, store = createStore(), { root } = store.fromField(D, (k, x, y) => (y + 1) * 2 ** k <= 128 ? 1 : y * 2 ** k >= 128 ? 0 : -1);
  const w = editWorld({ store, root, D, colour: { kind: 'clay', ...clayDesc({ D, lump: 0, ground: 1 }) } }), twin = sceneTwin(w);
  const eye = [128, 180, 128], st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  settle(w, st, eye, 'ground');
  const words = () => new Map(st.frame.draw.map(d => [d.key, Array.from(st.entry(d.key).attrs)]));
  const ground = words();
  const p = { world: sceneKids()[0], at: [100, 0, 90], turn: PROPER[4], scale: 0 };
  const box = contentBox(store, preparedChild(store, p).id, 5);
  p.at[1] = 128 - box.hi[1];
  assert.ok(w.drop(st, p)); twin.drop(p);
  assert.equal(w.log.root, root, 'the drop moved a node');
  assert.ok(st.editing, 'the same root with paint opened no edit');
  settle(w, st, eye, 'dropped');
  assertSameAsTwin(st, twin.build(), eye, 'dropped');
  const dropped = words();
  const moved = [...dropped.keys()].filter(k => dropped.get(k).some((v, i) => v !== ground.get(k)[i]));
  assert.ok(moved.length > 0, 'no chunk changed colour');
  assert.ok(w.undo(st)); twin.undo(); settle(w, st, eye, 'undone');
  assertSameAsTwin(st, twin.build(), eye, 'undone');
  for (const [k, v] of words()) assert.deepEqual(v, ground.get(k), `${k}: undo left a child's colour`);
  assert.ok(w.redo(st)); twin.redo(); settle(w, st, eye, 'redone');
  for (const [k, v] of words()) assert.deepEqual(v, dropped.get(k), `${k}: redo isn't the drop`);
});

/* Random drops, undos and redos on a flying eye with checkerboard kinds, against a
   twin baked from scratch. Every frame keeps the invariants; at rest, every chunk of
   the cut is the twin's byte for byte. */
test('the twin: random drops on a moving eye rest byte for byte equal to a scene built from scratch', () => {
  for (const [label, make, seed] of [['ball', () => sceneBall(8), 31], ['terrain', () => sceneBall(8, 'terrain'), 32]]){
    const w = make(), D = w.D, s = 2 ** D, twin = sceneTwin(w), rand = seeded(seed), eye0 = [s * 0.2, s * 0.6, s * 0.1], eye1 = [s * 0.7, s * 0.55, s * 0.4];
    const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish, kindRule: checkerKinds });
    settle(w, st, eye0, `${label} start`);
    let ops = 0, nulls = 0;
    const click = eye => {
      const r = rand();
      if (r < 0.12){ if (w.undo(st)){ twin.undo(); ops++; } return; }
      if (r < 0.2){ if (w.redo(st)){ twin.redo(); ops++; } return; }
      const p = randomSceneDrop(rand, w, eye);
      if (w.drop(st, p)){ twin.drop(p); ops++; }
      // A drop the log refuses has no voxel in the world: the twin's own bake says so.
      else { nulls++; assert.equal(bakeScene(w.store, EMPTY, D, [p]), EMPTY, `${label}: a drop with voxels in the world was refused`); }
    };
    const path = waitThen(0, eye0, eye1, 0.1 * s);
    const { log } = w.sim.fly({ cost: TEST_COST, streamer: st, path, frames: 900,
                                before: (f, _, eye) => { if (f % 12 === 0) click(eye); if (f % 200 === 100){ click(eye); click(eye); } },
                                check: frameChecker(label, { noHolesAfterTop: true }) });
    assert.ok(ops > 40, `${label}: only ${ops} drops and undos`);
    assert.ok(log[log.length - 1].flips > 20, `${label}: ${log[log.length - 1].flips} flips`);
    const eye = path(1e9);
    settle(w, st, eye, `${label} rest`, 1200);
    assert.equal(w.log.root, st.S.world.root);
    assert.equal(w.log.count, twin.live.length);
    assertSameAsTwin(st, twin.build(), eye, label);
    assert.equal(st.S.stats.failed, 0);
  }
});

test('a still eye never sees two roots at once through a burst of drops, and every flip is a root the log held', () => {
  const D = 9, w = sceneBall(D), s = 2 ** D, eye = [s * 0.5, s * 0.5, s * 0.02], rand = seeded(19);
  const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  settle(w, st, eye, 'start');
  const held = new Set([w.log.root]), checker = frameChecker('drops', { oneRoot: () => true });
  w.sim.fly({ cost: TEST_COST, streamer: st, path: still(eye), frames: 400, jobScale: 4,
    before: f => {
      if (f > 200 || f % 3) return;
      if (rand() < 0.2) w.undo(st); else w.drop(st, randomSceneDrop(rand, w, eye));
      held.add(w.log.root);
    },
    check: (row, ctx) => {
      checker(row, ctx);
      assert.ok(held.has(st.S.world.root), 'a flip showed a root the log never held');
    } });
  settle(w, st, eye, 'rest');
  assert.equal(st.S.world.root, w.log.root);
  assert.ok(w.log.count > 20, `only ${w.log.count} drops took`);
});

/* Mutants of stream-core.js's text, each run through `suite` (the road's quick
   check), which must throw. The scene road had a set of its own until the road
   went (maintenance.md §7). */
async function roadMutants(t, suite, mutants, tag){
  suite(await import('../stream-core.js'));
  const src = readFileSync(new URL('../stream-core.js', import.meta.url), 'utf8');
  const href = f => pathToFileURL(new URL(`../${f}`, import.meta.url).pathname).href;
  const dir = mkdtempSync(join(tmpdir(), `${tag}-mutants-`));
  try {
    for (const [k, [name, from, to]] of mutants.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in stream-core.js`);
      const file = join(dir, `${k}-${name.split(':')[0]}.mjs`);
      writeFileSync(file, src.replace(from, to).replace(/from '\.\/([a-z-]+\.js)'/g, (_, f) => `from '${href(f)}'`));
      let caught = null;
      try { suite(await import(pathToFileURL(file).href)); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/* ---- one log for blocks and drops (log-core.js; docs/onelog-plan.md step 2) ------
   The road the page takes: one createOneLog, one tailer with `oneLog`, a tail's
   `ops`, and the runner's createOneTable, here with both kinds in one log. The
   twin keeps its own list of live ops (its own undo and redo) and rebuilds the
   world from scratch in a store of its own: the ops in order, a block by
   `place` and a drop by `bakeScene` of that one placement onto the root so far,
   coloured by sceneField with a block table of its own, each op numbered by its
   place in the twin's list. What the colour rule is, on a dense grid, is
   one-log.test.js's business; this holds the road between: the log, the tails,
   the runner's follower, paint and the flip. */
// Flat ground, and a lump on it: the two worlds that take both tools (plan Q1).
const clayWorld = over => { const desc = clayDesc({ D: 8, lump: 0, ground: true, ...over }), { store, root } = buildClay(desc); return editWorld({ store, root, D: 8, colour: desc }); };
function oneTwin(w){
  const live = [], redo = [];
  const push = op => { live.push(op); redo.length = 0; };
  return {
    place: (t, colour) => push({ kind: 'block', t, colour }),
    erase: t => push({ kind: 'block', t, colour: BREAK }),
    drop: p => push({ kind: 'drop', p }),
    undo(){ redo.push(live.pop()); },
    redo(){ live.push(redo.pop()); },
    get live(){ return live; },
    build(){
      // A saved world's base is its baked skin, pruned and imported with the root.
      const bake = w.snap.colour?.kind === 'baked' ? w.snap.colour : null;
      const store = createStore(), { keys, map } = prune(w.store.snapshot().keys, bake ? [w.root, bake.skin] : [w.root]), ids = store.importKeys(keys), base = ids[map[w.root]];
      let root = base;
      for (const op of live){
        if (op.kind === 'block'){ const { level, X, Y, Z } = op.t; root = place(store, root, w.D, level, X, Y, Z, op.colour === BREAK ? EMPTY : store.solid(level)); }
        else root = bakeScene(store, root, w.D, [op.p]);
      }
      const counts = createCounts(store), fields = new Map(), table = createBlockTable(), list = [];
      const fieldOf = k => {
        if (!fields.has(k)) fields.set(k, k.colour === null ? null : k.colour.kind === 'baked'
          ? createBaked(store, importWorld(store, k).skin, k.D, k.colour.words, { counts }) : colourOf(k.colour));
        return fields.get(k);
      };
      let places = 0;
      live.forEach((op, seq) => {
        if (op.kind === 'drop') list.push({ T: preparedChild(store, op.p).id, D: op.p.world.D, at: op.p.at, turn: op.p.turn, scale: op.p.scale, colour: fieldOf(op.p.world), seq });
        else if (op.colour !== BREAK){ const { level, X, Y, Z } = op.t; table.add(level, X, Y, Z, op.colour, seq); places++; }
      });
      const baseField = bake ? createBaked(store, ids[map[bake.skin]], w.D, bake.words, { counts }) : colourOf(w.snap.colour);
      const field = sceneField(store, baseField, list, places ? table : null);
      const snap = worldSnapshot(store, root, w.D, { counts, colour: { kind: 'twin' } });
      return { store, root, run: createJobRunner(snap, () => field), world: createWorld(store, root, w.D) };
    },
  };
}
/* A random op on a world with a one log: undo, redo, a block (aimed from the eye
   most of the time, so blocks land on drops and drops on blocks), or a drop. The
   twin follows what the log takes. Returns { kind, t?, paint } for an op that
   took (paint is the log's own, for setRoot), or null. */
function randomOneOp(rand, w, twin, st, eye){
  const r = rand();
  let c;
  if (r < 0.1) return (c = w.undo(st)) ? (twin.undo(), { kind: 'undo', paint: c.paint }) : null;
  if (r < 0.17) return (c = w.redo(st)) ? (twin.redo(), { kind: 'redo', paint: c.paint }) : null;
  if (r < 0.6){
    const level = [0, 0, 0, 1, 1, 2, 3][Math.floor(rand() * 7)], colour = Math.floor(rand() * 0xffffff);
    // A third aimed at a live drop's centre, so blocks cut into children and sit on them.
    const live = w.log.placements(), at = live.length && rand() < 0.35 ? live[Math.floor(rand() * live.length)] : null;
    const dir = at ? [0, 1, 2].map(i => at.at[i] + 2 ** (at.world.D + at.scale - 1) - eye[i]) : [rand() * 2 - 1, rand() * 2 - 1.4, rand() * 2 - 1];
    const aim = aimAt(w.store, w.log.root, w.D, eye, dir, level);
    const breaking = rand() < 0.45, side = 2 ** (w.D - level);
    const t = aim && rand() < 0.85 ? (breaking ? aim.breakAt : aim.placeAt)
                                   : { level, X: Math.floor(rand() * side), Y: Math.floor(rand() * side), Z: Math.floor(rand() * side) };
    if (!t) return null;
    const into = meetsDrop(w, t);
    if (!(c = breaking ? w.erase(st, t) : w.place(st, t, colour))) return null;
    breaking ? twin.erase(t) : twin.place(t, colour);
    return { kind: breaking ? 'break' : 'place', t, into, paint: c.paint };
  }
  const p = randomSceneDrop(rand, w, eye);
  return (c = w.drop(st, p)) ? (twin.drop(p), { kind: 'drop', paint: c.paint }) : null;
}
// Does block t meet a live drop's placed bounds? (a block cut into, or put on, a child)
const meetsDrop = (w, t) => {
  const { lo, hi } = boxOf(t);
  return w.log.placements().some(p => {
    const c = preparedChild(w.store, p), b = contentBox(w.store, c.id, c.D);
    return b && [0, 1, 2].every(i => lo[i] < b.hi[i] + p.at[i] && hi[i] > b.lo[i] + p.at[i]);
  });
};

test('a runner fed one-log tails equals a runner given a fresh snapshot: blocks and drops, records, pages and words', () => {
  const D = 8, w = clayWorld({ lump: 64 }), rand = seeded(61), fed = createJobRunner(w.snap, colourOf), twin = oneTwin(w);
  const st = { setRoot(){} }, eye = [70, 150, 60];
  let tails = 0;
  const kinds = { place: 0, break: 0, drop: 0, undo: 0, redo: 0 };
  for (let i = 0; i < 130; i++){
    const k = randomOneOp(rand, w, twin, st, eye);
    if (k) kinds[k.kind]++;
    if (rand() < 0.3){ fed.tail(structuredClone(w.tailer())); tails++; }
  }
  // The epoch's mixed trap: a tail, then undo a drop and place a block, then a
  // tail. The same count, a different op on the end; a follower going by count
  // alone keeps the drop.
  while (w.log.last()?.kind !== 'drop') w.drop(st, randomSceneDrop(rand, w, eye));
  fed.tail(w.tailer());
  const n = w.log.count;
  assert.equal(w.undo(st).op.kind, 'drop');
  // A block in the air near the top, at the first place nothing has reached.
  assert.ok([0, 9, 21, 33, 45, 57].some(X => w.place(st, { level: 2, X, Y: 61, Z: 61 - X }, 0x40c0ff)), 'the trap\'s block changed nothing');
  assert.equal(w.log.count, n);
  fed.tail(structuredClone(w.tailer()));
  assert.ok(tails > 15 && kinds.place > 10 && kinds.break > 8 && kinds.drop > 10 && kinds.undo > 3, `${tails} tails, ${JSON.stringify(kinds)}`);
  const desc = w.snap.colour, snap = () => worldSnapshot(w.store, w.log.root, D, { counts: w.counts, colour: desc });
  // The fresh side: the whole log's delta at once, over its own view.
  const fresh = createJobRunner(snap(), (d, v) => {
    const t = createOneTable(v.store, (cd, cD) => colourOf(cd, { ...v, D: cD }));
    t.sync(w.log.delta());
    return t.field(colourOf(d));
  });
  const plain = createJobRunner(snap(), colourOf);
  let coloured = 0;
  for (const [lod, x, y, z] of everyChunk(D, [0, 1, 2])) for (const kind of ['records', 'page']){
    const job = { lod, cx: x, cy: y, cz: z, lodRule: lod ? 'shadow' : 'any', kind, root: w.log.root }, at = `lod ${lod} chunk ${x},${y},${z} ${kind}`;
    const a = fed(job), b = fresh(job), c = plain(job);
    if (kind === 'page'){
      assert.deepEqual(Array.from(a.bits), Array.from(b.bits), `${at}: bits`);
      assert.deepEqual(Array.from(a.attr), Array.from(b.attr), `${at}: words`);
      if (a.attr.some((v, i) => v !== c.attr[i])) coloured++;
    } else {
      assert.deepEqual(Array.from(a.records), Array.from(b.records), `${at}: records`);
      assert.deepEqual(Array.from(a.attrs), Array.from(b.attrs), `${at}: words`);
      if (a.attrs.some((v, i) => v !== c.attrs[i])) coloured++;
    }
  }
  assert.ok(coloured > 20, `only ${coloured} chunks drew an op's colour`);
});

/* "Same stamp, same bytes" (stream-core §2c) with both kinds in one log: an
   entry whose seven ids and colour revision say it's still right must have the
   same bytes, through blocks, breaks, drops (into rock too), undos and redos. */
test('same stamp, same bytes: on every chunk, through blocks and drops in one log', () => {
  const D = 8, w = clayWorld({ lump: 128, shape: 'block' }), run = createJobRunner(w.snap, colourOf), twin = oneTwin(w);
  const paint = createPaint(D), rand = seeded(2026), chunks = everyChunk(D, [0, 1, 2]), st = { setRoot(){} }, eye = [128, 220, 40];
  const look = () => new Map(chunks.flatMap(([lod, x, y, z]) => ['records', 'page'].map(kind => {
    const r = run({ lod, cx: x, cy: y, cz: z, lodRule: lod ? 'shadow' : 'any', kind, root: w.log.root });
    return [`${lod}:${x},${y},${z}/${kind}`, kind === 'page' ? [r.bits, r.attr, r.attrAt] : [r.records, r.attrs]];
  })));
  const stamps = () => new Map(chunks.map(([lod, x, y, z]) => [`${lod}:${x},${y},${z}`, stampOf(w.store, w.log.root, D, lod, x, y, z)]));
  let before = look(), oldStamp = stamps(), rev = 0, heldBack = 0, changed = 0, rootStill = 0, steps = 0;
  for (let i = 0; i < 28; i++){
    const root = w.log.root, k = randomOneOp(rand, w, twin, st, eye);
    if (!k) continue;
    steps++;
    if (w.log.root === root) rootStill++;
    rev++;
    for (const b of k.paint) paint.touch(b, rev);
    run.tail(w.tailer());
    const after = look(), newStamp = stamps();
    for (const [lod, x, y, z] of chunks){
      const key = `${lod}:${x},${y},${z}`, same = oldStamp.get(key).every((v, j) => v === newStamp.get(key)[j]) && paint.revOf(lod, x, y, z) < rev;
      for (const kind of ['records', 'page']){
        const a = before.get(`${key}/${kind}`), b = after.get(`${key}/${kind}`);
        const equal = a.every((v, j) => v.length === b[j].length && v.every((u, m) => u === b[j][m]));
        if (same){ heldBack++; assert.ok(equal, `step ${i} (${k.kind}): ${key} ${kind} has the same stamp and different bytes`); }
        else if (!equal) changed++;
      }
    }
    before = after; oldStamp = newStamp;
  }
  assert.ok(steps > 16, `only ${steps} steps took`);
  assert.ok(heldBack > 600, `only ${heldBack} chunks were held back by their stamps`);
  assert.ok(changed > 80, `only ${changed} chunks changed`);
  assert.ok(rootStill > 0, 'no op left the root as it was, so paint alone was never tested');
});

/* Random blocks, breaks, drops, undos and redos on a flying eye with checkerboard
   kinds, against the twin rebuilt from scratch. Every frame keeps the invariants;
   at rest, every chunk of the cut is the twin's byte for byte. Blocks are aimed
   from the eye, so some cut into a child or sit on one, and drops land on blocks. */
test('the twin: random blocks and drops on a moving eye rest byte for byte equal to the ops replayed from scratch', () => {
  for (const [label, over, seed] of [['flat ground', {}, 71], ['a lump on the ground', { lump: 64 }, 72]]){
    const w = clayWorld(over), D = w.D, s = 2 ** D, twin = oneTwin(w), rand = seeded(seed);
    const eye0 = [s * 0.2, s * 0.62, s * 0.15], eye1 = [s * 0.65, s * 0.58, s * 0.4];
    const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish, kindRule: checkerKinds });
    settle(w, st, eye0, `${label} start`);
    const kinds = { place: 0, break: 0, drop: 0, undo: 0, redo: 0, into: 0 };
    const click = eye => { const k = randomOneOp(rand, w, twin, st, eye); if (k){ kinds[k.kind]++; if (k.into) kinds.into++; } };
    const path = waitThen(0, eye0, eye1, 0.1 * s);
    const { log } = w.sim.fly({ cost: TEST_COST, streamer: st, path, frames: 900,
                                before: (f, _, eye) => { if (f % 7 === 0) click(eye); if (f % 200 === 100){ click(eye); click(eye); } },
                                check: frameChecker(label, { noHolesAfterTop: true }) });
    const k = JSON.stringify(kinds);
    assert.ok(kinds.place > 10 && kinds.break > 8 && kinds.drop > 10 && kinds.undo > 3, `${label}: ${k}`);
    assert.ok(kinds.into > 4, `${label}: only ${kinds.into} blocks met a child (${k})`);
    assert.ok(log[log.length - 1].flips > 20, `${label}: ${log[log.length - 1].flips} flips`);
    const eye = path(1e9);
    settle(w, st, eye, `${label} rest`, 1200);
    assert.equal(w.log.root, st.S.world.root);
    assert.equal(w.log.count, twin.live.length);
    const built = twin.build();
    assert.equal(createCounts(built.store).of(built.root), w.counts.of(w.log.root), `${label}: voxels`);
    assertSameAsTwin(st, built, eye, label);
    assert.equal(st.S.stats.failed, 0);
  }
});

/* ---- a saved world takes the one log (docs/edit-saved-plan.md §8) ----------------
   Clay at D = 8 on its ground, flattened (flatten-core) with its six-bit words as
   a file gives them back: a plain baked world, as the page opens a saved one.
   The trap (plan §2.2): at the first op the runner swaps the baked base for the
   scene field, and a chunk no op painted keeps the bytes the base made. Unless
   the scene field keeps a `mean` that is the base's wherever no op touches, a
   chunk built after the first op (a lod switch, a chunk scrolling in, a
   restarted worker) is made by sampling points, and two chunks of one frame
   average their colours by different rules. */
let SAVED_FILE = null;
function savedWorld(){
  if (!SAVED_FILE){
    const desc = clayDesc({ D: 8, lump: 64, ground: true }), { store, root } = buildClay(desc);
    SAVED_FILE = flatten(store, root, 8, colourOf(desc));
  }
  const f = SAVED_FILE, store = createStore();
  store.importKeys(f.keys);
  return editWorld({ store, root: f.root, D: 8, colour: { kind: 'baked', skin: f.skin, words: sixBitWords(f.words), bits: 6 } });
}
function savedStampSuite(M){
  const D = 8, w = savedWorld(), run = M.createJobRunner(w.snap, colourOf), twin = oneTwin(w);
  const paint = createPaint(D), rand = seeded(2026), chunks = everyChunk(D, [0, 1, 2]), st = { setRoot(){} }, eye = [128, 220, 40];
  const look = () => new Map(chunks.flatMap(([lod, x, y, z]) => ['records', 'page'].map(kind => {
    const r = run({ lod, cx: x, cy: y, cz: z, lodRule: lod ? 'shadow' : 'any', kind, root: w.log.root });
    return [`${lod}:${x},${y},${z}/${kind}`, kind === 'page' ? [r.bits, r.attr, r.attrAt] : [r.records, r.attrs]];
  })));
  const stamps = () => new Map(chunks.map(([lod, x, y, z]) => [`${lod}:${x},${y},${z}`, stampOf(w.store, w.log.root, D, lod, x, y, z)]));
  let before = look(), oldStamp = stamps(), rev = 0, heldBack = 0, changed = 0, steps = 0;
  const kinds = { place: 0, break: 0, drop: 0, undo: 0, redo: 0 };
  // Every fourth step a 4³ break from the ground's top 16 voxels, which lays the
  // baked world's insides open: voxels with no word, drawn by the fallback.
  const groundBreak = () => {
    const t = { level: 2, X: Math.floor(rand() * 64), Y: 28 + Math.floor(rand() * 4), Z: Math.floor(rand() * 64) }, c = w.erase(st, t);
    return c ? (twin.erase(t), { kind: 'break', t, paint: c.paint }) : null;
  };
  for (let i = 0; i < 32; i++){
    const k = i % 4 === 3 ? groundBreak() : randomOneOp(rand, w, twin, st, eye);
    if (!k) continue;
    steps++; kinds[k.kind]++; rev++;
    for (const b of k.paint) paint.touch(b, rev);
    run.tail(w.tailer());
    const after = look(), newStamp = stamps();
    for (const [lod, x, y, z] of chunks){
      const key = `${lod}:${x},${y},${z}`, same = oldStamp.get(key).every((v, j) => v === newStamp.get(key)[j]) && paint.revOf(lod, x, y, z) < rev;
      for (const kind of ['records', 'page']){
        const a = before.get(`${key}/${kind}`), b = after.get(`${key}/${kind}`);
        const equal = a.every((v, j) => v.length === b[j].length && v.every((u, m) => u === b[j][m]));
        if (same){ heldBack++; assert.ok(equal, `step ${i} (${k.kind}): ${key} ${kind} has the same stamp and different bytes`); }
        else if (!equal) changed++;
      }
    }
    before = after; oldStamp = newStamp;
  }
  assert.ok(steps > 14 && kinds.place > 3 && kinds.break > 3 && kinds.drop > 3, `only ${steps} steps took: ${JSON.stringify(kinds)}`);
  assert.ok(heldBack > 500, `only ${heldBack} chunks were held back by their stamps`);
  assert.ok(changed > 60, `only ${changed} chunks changed`);
}
const SAVED_MUTANTS = [
  ['runner: the scene field handed over without its mean', 'colour = one.field(base);', 'colour = (f => f === base ? f : (x, y, z, l) => f(x, y, z, l))(one.field(base));'],
];
test('same stamp, same bytes on a saved world: blocks and drops over a baked base, and the mutant that drops its mean', t => roadMutants(t, savedStampSuite, SAVED_MUTANTS, 'saved'));

test('the twin on a saved world: random blocks and drops on a moving eye rest byte for byte equal to the ops replayed from scratch', () => {
  const w = savedWorld(), D = w.D, s = 2 ** D, twin = oneTwin(w), rand = seeded(73), label = 'a saved clay';
  const eye0 = [s * 0.2, s * 0.62, s * 0.15], eye1 = [s * 0.65, s * 0.58, s * 0.4];
  const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish, kindRule: checkerKinds });
  settle(w, st, eye0, `${label} start`);
  const kinds = { place: 0, break: 0, drop: 0, undo: 0, redo: 0, into: 0 };
  const click = eye => { const k = randomOneOp(rand, w, twin, st, eye); if (k){ kinds[k.kind]++; if (k.into) kinds.into++; } };
  const path = waitThen(0, eye0, eye1, 0.1 * s);
  const { log } = w.sim.fly({ cost: TEST_COST, streamer: st, path, frames: 900,
                              before: (f, _, eye) => { if (f % 7 === 0) click(eye); if (f % 200 === 100){ click(eye); click(eye); } },
                              check: frameChecker(label, { noHolesAfterTop: true }) });
  const k = JSON.stringify(kinds);
  assert.ok(kinds.place > 10 && kinds.break > 8 && kinds.drop > 10 && kinds.undo > 3, `${label}: ${k}`);
  assert.ok(log[log.length - 1].flips > 20, `${label}: ${log[log.length - 1].flips} flips`);
  const eye = path(1e9);
  settle(w, st, eye, `${label} rest`, 1200);
  assert.equal(w.log.root, st.S.world.root);
  const built = twin.build();
  assert.equal(createCounts(built.store).of(built.root), w.counts.of(w.log.root), `${label}: voxels`);
  assertSameAsTwin(st, built, eye, label);
  assert.equal(st.S.stats.failed, 0);
});

test('a still eye never sees two roots at once through a burst of blocks and drops, and every flip is a root the log held', () => {
  const D = 9, desc = clayDesc({ D, lump: 128, ground: true }), { store, root } = buildClay(desc);
  const w = editWorld({ store, root, D, colour: desc }), s = 2 ** D, eye = [s * 0.3, s * 0.6, s * 0.2], rand = seeded(29), twin = oneTwin(w);
  const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  settle(w, st, eye, 'start');
  const held = new Set([w.log.root]), checker = frameChecker('mixed', { oneRoot: () => true });
  // One flight, the burst and then rest, as a flight's workers end with the flight.
  const { log } = w.sim.fly({ cost: TEST_COST, streamer: st, path: still(eye), frames: 1400, jobScale: 4,
    before: f => {
      if (f > 200 || f % 2) return;
      randomOneOp(rand, w, twin, st, eye);
      held.add(w.log.root);
    },
    check: (row, ctx) => {
      checker(row, ctx);
      assert.ok(held.has(st.S.world.root), 'a flip showed a root the log never held');
    } });
  assert.ok(converged(log.slice(201)) >= 0, 'never caught up');
  assert.equal(st.S.world.root, w.log.root);
  const blocks = w.log.ops().filter((v, i) => i % 8 === 0 && v === 0).length;
  assert.ok(blocks > 10 && w.log.count - blocks > 10, `${blocks} blocks and ${w.log.count - blocks} drops took`);
});

/* The same at random: blocks broken and placed on flat ground and on a lump while
   the eye jumps 30 to 200 voxels, often with an edit open, every frame held to the
   invariants (a flip leaves nothing drawn out of date), then at rest byte for byte
   against the ops replayed from scratch. At D = 8 the parent a jump merges under
   is nearly always resident already, so these didn't catch the flip that dropped
   held chunks (the test by hand above does); they hold jumps with edits open in
   general, both worlds that take both tools. */
test('jumps mid-edit at random: every flip is whole, and the view rests equal to the twin', () => {
  for (const [label, over, seed] of [['flat ground', {}, 81], ['a lump on the ground', { lump: 64 }, 82]]){
    const w = clayWorld(over), D = w.D, s = 2 ** D, twin = oneTwin(w), rand = seeded(seed);
    let eye = [s * 0.5, s * 0.55, s * 0.5], jumps = 0, open = 0;
    const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish, kindRule: checkerKinds });
    settle(w, st, eye, `${label} start`);
    // One flight, the jumps and then rest, as a flight's workers end with the flight.
    const { log } = w.sim.fly({ cost: TEST_COST, streamer: st, path: () => eye, frames: 1900,
      before: f => {
        if (f >= 700) return;
        if (f % 6 === 0) randomOneOp(rand, w, twin, st, eye);
        if (f % 6 === 1 && rand() < 0.5){
          const d = 30 + rand() * 170, a = rand() * 2 * Math.PI, clamp = v => Math.min(s - 1, Math.max(0, v));
          if (st.editing) open++;
          eye = [clamp(eye[0] + d * Math.cos(a)), s * 0.52 + rand() * s * 0.15, clamp(eye[2] + d * Math.sin(a))];
          jumps++;
        }
      },
      check: frameChecker(label, { noHolesAfterTop: true }) });
    assert.ok(jumps > 40 && open > 20, `${label}: ${jumps} jumps, ${open} with an edit open`);
    assert.ok(log[699].flips > 30, `${label}: ${log[699].flips} flips`);
    assert.ok(converged(log.slice(700)) >= 0, `${label}: never settled`);
    assert.equal(w.log.root, st.S.world.root);
    assertSameAsTwin(st, twin.build(), eye, label);
    assert.equal(st.S.stats.failed, 0);
  }
});

/* Made real late (gizmo-plan §7 step 5). The scatter, the lattice and the caves
   are built as views (a worker's pruned keys), and the world tool imports them
   when B is pressed, long after the snapshot went to the workers. CLAUDE.md says a
   snapshot and its tailer are made together; what that protects is that the tailer
   starts where the snapshot ends, and an import that keeps every id starts there
   later too. So: a log and tailer on a store imported at install, and another
   pair on the same keys imported in slices later, take the same ops and give the
   same tails byte for byte. And a streamer settled on the view keeps every entry
   through setStore (no flush, no new revision), then edits with the late tailer
   rest equal to the twin. Flat ground with a lump, pruned, stands in for the
   scatter: what's under test is the late store, not the world. */
function lateWorld(){
  const D = 8, desc = clayDesc({ D, lump: 64, ground: true }), built = buildClay(desc);
  const { keys, map } = prune(built.store.snapshot().keys, [built.root]), root = map[built.root], n = keys.length / 9;
  const view = storeView({ keys }), viewCounts = createCounts(view), snap = worldSnapshot(view, root, D, { counts: viewCounts, colour: desc });
  const sim = createSim({ world: createWorld(view, root, D), snap });
  const w = { store: view, root, D, snap, sim, keys, n, log: null, tailer: null };
  // Made real: slices of 1 to 300 nodes, then the counts, the log and its tailer.
  w.makeReal = rand => {
    const real = createStore();
    for (let from = 0; from < n;){ const to = Math.min(n, from + 1 + Math.floor(rand() * 300)); assert.equal(importSame(real, keys, from, to), -1); from = to; }
    const counts = createCounts(real), log = createOneLog(root);
    return { store: real, counts, log, tailer: createTailer(real, { counts, oneLog: log }) };
  };
  const step = (st, change) => { if (change) st.setRoot(w.log.root, change); return change; };
  Object.assign(w, { publish: () => sim.tail(w.tailer()),
    place: (st, t, c) => step(st, w.log.place(w.store, D, t, c)), erase: (st, t) => step(st, w.log.erase(w.store, D, t)),
    drop: (st, p) => step(st, w.log.drop(w.store, D, p)), undo: st => step(st, w.log.undo()), redo: st => step(st, w.log.redo()) });
  return w;
}
test('made real late: a late tailer\'s tails are the install-time ones, and setStore keeps every entry', () => {
  const rand = seeded(91), w = lateWorld();
  { // The tails: install-time against late, the same ops into each.
    const A = w.makeReal(rand), B = w.makeReal(rand), st = { setRoot(){} }, eye = [70, 150, 60];
    const both = (fn) => [fn(A), fn(B)];
    let ops = 0;
    for (let i = 0; i < 80; i++){
      const r = rand();
      let took;
      if (r < 0.1) took = both(x => x.log.undo());
      else if (r < 0.17) took = both(x => x.log.redo());
      else if (r < 0.65){
        const level = [0, 0, 1, 2][Math.floor(rand() * 4)], dir = [rand() * 2 - 1, rand() * 2 - 1.4, rand() * 2 - 1];
        const aim = aimAt(A.store, A.log.root, w.D, eye, dir, level), breaking = rand() < 0.45, t = aim && (breaking ? aim.breakAt : aim.placeAt);
        if (!t) continue;
        const colour = Math.floor(rand() * 0xffffff);
        took = both(x => breaking ? x.log.erase(x.store, w.D, t) : x.log.place(x.store, w.D, t, colour));
      } else {
        const p = randomSceneDrop(rand, { store: A.store, log: A.log, D: w.D }, eye);
        took = both(x => x.log.drop(x.store, w.D, p));
      }
      assert.equal(!!took[0], !!took[1], `op ${i}: one side took it`);
      if (took[0]) ops++;
      assert.equal(A.log.root, B.log.root, `op ${i}: the roots`);
      if (rand() < 0.4){
        const a = A.tailer(), b = B.tailer();
        assert.equal(a.from, b.from, `op ${i}: where the tail starts`);
        assert.deepEqual(Array.from(a.keys), Array.from(b.keys), `op ${i}: the keys`);
        assert.deepEqual(Array.from(a.counts), Array.from(b.counts), `op ${i}: the counts`);
        assert.deepEqual(a.ops, b.ops, `op ${i}: the ops`);
      }
    }
    assert.ok(ops > 40 && A.store.size > w.n + 100, `${ops} ops, ${A.store.size - w.n} nodes`);
  }
  { // The streamer: settled on the view, made real, then edited.
    const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish, kindRule: checkerKinds }), D = w.D, s = 2 ** D;
    let eye = [s * 0.3, s * 0.62, s * 0.2];
    settle(w, st, eye, 'on the view');
    const revision = st.revision, entries = new Map(st.S.cache), drawn = [...st.frame.drawKeys].sort();
    const real = w.makeReal(rand);
    assert.throws(() => st.setStore(createStore()), /ends at id/);
    st.setStore(real.store);
    Object.assign(w, real);
    assert.equal(st.revision, revision, 'setStore flushed the cache');
    assert.equal(st.S.cache.size, entries.size);
    for (const [k, e] of entries) assert.equal(st.S.cache.get(k), e, `${k} was replaced`);
    assert.deepEqual([...st.frame.drawKeys].sort(), drawn, 'what\'s drawn moved');
    assert.ok([...st.S.cache.keys()].every(k => st.current(k)), 'an entry went out of date');
    const twin = oneTwin(w);
    const t = aimAt(w.store, w.log.root, D, eye, [0.2, -1, 0.3], 0).breakAt;
    assert.ok(w.erase(st, t));
    twin.erase(t);
    assert.throws(() => st.setStore(real.store), /an edit is open/);
    const { log } = w.sim.fly({ cost: TEST_COST, streamer: st, path: () => eye, frames: 1400,
      before: f => { if (f < 400 && f % 7 === 0) randomOneOp(rand, w, twin, st, eye); if (f === 200) eye = [s * 0.6, s * 0.58, s * 0.45]; },
      check: frameChecker('made real', { noHolesAfterTop: true }) });
    assert.ok(converged(log.slice(400)) >= 0, 'never settled');
    assert.equal(st.S.world.root, w.log.root);
    assert.equal(st.revision, revision);
    assertSameAsTwin(st, twin.build(), eye, 'made real');
    assert.equal(st.S.stats.failed, 0);
  }
});

/* A carved drop, by hand, on flat ground: what the plan's colour rule says a
   voxel shows, step by step. A child dropped half into the ground; a block broken
   into its top and another placed in the hole; the child dropped again over that
   block; then undone back. Each step at rest against the twin, and the words of
   the voxels the rule names. */
test('a carved drop: a break into a child, a block in the hole, a drop over the block, and undos', () => {
  const w = clayWorld({}), D = w.D, twin = oneTwin(w), eye = [60, 200, 50];
  const st = w.sim.makeStreamer({ ...KEEP, publish: w.publish });
  settle(w, st, eye, 'ground');
  // A solid 32³ cube with the torus's named colours, so its top is flat.
  const cs = createStore(), kid = { store: cs, root: cs.solid(5), D: 5, colour: { kind: 'shape', name: 'torus', D: 5 } };
  const p = { world: kid, at: [96, 112, 96], turn: 0, scale: 0 };      // half in the ground: y 112 to 144
  assert.ok(w.drop(st, p)); twin.drop(p);
  const rest = label => { settle(w, st, eye, label); assertSameAsTwin(st, twin.build(), eye, label); };
  rest('dropped');
  const hole = { level: 2, X: 28, Y: 35, Z: 28 };                     // voxels 112–115 × 140–143 × 112–115
  const inTop = { level: 0, X: 113, Y: 143, Z: 113 }, beside = { level: 0, X: 120, Y: 143, Z: 120 };
  const kidTop = wordAt(st, inTop, D), kidBeside = wordAt(st, beside, D);
  assert.notEqual(kidTop, wordAt(st, { level: 0, X: 60, Y: 127, Z: 60 }, D), 'the child is the ground\'s colour, so this tells nothing');
  // Break a block into its top: the voxels under the hole show, the child's inside.
  assert.ok(w.erase(st, hole)); twin.erase(hole);
  rest('carved');
  const under = { level: 0, X: 113, Y: 139, Z: 113 };
  assert.equal(wordAt(st, under, D), attrOfRgb(colourOf(kid.colour)(113 - 96 + 0.5, 139 - 112 + 0.5, 113 - 96 + 0.5)), 'the carved floor isn\'t the child\'s colour there');
  // A block in the hole: its voxels take its colour.
  assert.ok(w.place(st, hole, 0x0000ff)); twin.place(hole, 0x0000ff);
  rest('filled');
  assert.equal(wordAt(st, inTop, D), attrOfRgb(0x0000ff), 'the block in the child isn\'t its own colour');
  assert.equal(wordAt(st, beside, D), kidBeside);
  // The child dropped again over the block: the later op, so the child's colour.
  assert.ok(w.drop(st, p)); twin.drop(p);
  rest('dropped again');
  assert.equal(wordAt(st, inTop, D), kidTop, 'the later drop didn\'t colour the block');
  // Undo the second drop: the block's colour is back. Undo the block: the hole.
  assert.equal(w.undo(st).op.kind, 'drop'); twin.undo();
  rest('drop undone');
  assert.equal(wordAt(st, inTop, D), attrOfRgb(0x0000ff), 'undoing the drop lost the block\'s colour');
  assert.equal(w.undo(st).op.kind, 'block'); twin.undo();
  rest('block undone');
  assert.equal(wordAt(st, under, D), attrOfRgb(colourOf(kid.colour)(113 - 96 + 0.5, 139 - 112 + 0.5, 113 - 96 + 0.5)));
  assert.equal(w.undo(st).op.kind, 'block'); twin.undo();
  rest('break undone');
  assert.equal(wordAt(st, inTop, D), kidTop, 'the child\'s top came back another colour');
});

test('a world follows one road: the one log takes both kinds, and a tailer refuses the old roads', () => {
  const D = 8, w = clayWorld({}), run = createJobRunner(w.snap, colourOf);
  assert.ok(w.log.drop(w.store, D, { world: sceneKids()[1], at: [40, 110, 40], turn: 0, scale: 0 }));
  assert.ok(w.log.place(w.store, D, { level: 1, X: 22, Y: 72, Z: 22 }, 7));
  run.tail(w.tailer());                                       // both kinds, one follower
  // The block and scene roads went in maintenance.md §7. A caller still handing
  // a tailer a log under their names would post tails without ops, and colours
  // that never change, so it throws instead.
  for (const old of ['log', 'scene']) assert.throws(() => createTailer(w.store, { counts: w.counts, [old]: w.log }), /roads are gone/, old);
});

/* The one log's road mutants, the scene road's way: a mutant's runner fed by the
   mutant's tailer at random moments on flat ground, against this file's runner
   given the whole log at once, on every lod-0 chunk, with the mixed trap (undo a
   drop, then a block: the same count) between two tails, and no tail between. */
function oneRoadSuite(M){
  const D = 8, desc = clayDesc({ D, lump: 0, ground: true }), { store, root } = buildClay(desc), counts = createCounts(store);
  for (const old of ['log', 'scene']) assert.throws(() => M.createTailer(store, { counts, [old]: createOneLog(root) }), /roads are gone/, `a tailer took the ${old} road`);
  const log = createOneLog(root), tailer = M.createTailer(store, { counts, oneLog: log });
  const fed = M.createJobRunner(worldSnapshot(store, root, D, { counts, colour: desc }), colourOf), rand = seeded(88);
  const w = { store, D, log }, twin = oneTwin({ ...w, root, snap: { colour: desc } }), st = { setRoot(){} }, eye = [60, 170, 60];
  const me = { ...w, undo: () => log.undo(), redo: () => log.redo(), place: (_, t, c) => log.place(store, D, t, c), erase: (_, t) => log.erase(store, D, t), drop: (_, p) => log.drop(store, D, p) };
  for (let i = 0; i < 30; i++){
    randomOneOp(rand, me, twin, st, eye);
    if (rand() < 0.4) fed.tail(tailer());
  }
  while (log.last()?.kind !== 'drop') log.drop(store, D, randomSceneDrop(rand, w, eye));
  fed.tail(tailer());
  const n = log.count;
  assert.equal(log.undo().op.kind, 'drop');
  assert.ok([0, 9, 21, 33, 45, 57].some(X => log.place(store, D, { level: 2, X, Y: 61, Z: 61 - X }, 0x40c0ff)));
  assert.equal(log.count, n);
  fed.tail(tailer());
  const check = when => {
    const fresh = createJobRunner(worldSnapshot(store, log.root, D, { counts, colour: desc }), (d, v) => {
      const t = createOneTable(v.store, (cd, cD) => colourOf(cd, { ...v, D: cD }));
      t.sync(log.delta());
      return t.field(colourOf(d));
    });
    for (const [lod, x, y, z] of everyChunk(D, [0])){
      const job = { lod, cx: x, cy: y, cz: z, lodRule: 'any', root: log.root }, a = fed(job), b = fresh(job);
      assert.deepEqual(Array.from(a.attrs), Array.from(b.attrs), `${when}, chunk ${x},${y},${z}: words`);
    }
  };
  check('after the trap');
  // One more op in the same epoch: its delta has to start where the last stopped.
  assert.ok(log.place(store, D, { level: 1, X: 3, Y: 120, Z: 3 }, 0xff8000));
  fed.tail(tailer());
  check('one op later');
}
const ONE_ROAD_MUTANTS = [
  ['runner: the one log ignored', 'if (ops && base){', 'if (false){'],
  ['runner: the first one-log field kept', 'colour = one.field(base);', 'if (colour === base) colour = one.field(base);'],
  ['runner: a new follower each tail', 'one ??= createOneTable(store, fieldOf);', 'one = createOneTable(store, fieldOf);'],
  // The scene road's set held this one for both roads until it went (§7).
  ['runner: a child\'s field at the parent\'s depth', '(desc, D) => colourOf(desc, { store, counts, D })', 'desc => colourOf(desc, { store, counts, D: snap.D })'],
  ['tailer: ops not sent', 'poses: p, ops };', 'poses: p };'],
  ['tailer: an old road taken quietly', "if ('log' in old || 'scene' in old) throw", 'if (false) throw'],
  ['tailer: one-log worlds not counted', 'oSeen = ops.count; oWorlds += ops.worlds.length;', 'oSeen = ops.count;'],
  ['tailer: the one log by count alone', 'if (oneLog && (oneLog.epoch !== oEpoch || oneLog.count !== oSeen', 'if (oneLog && (oneLog.count !== oSeen'],
  ['tailer: the one log always from epoch 0', 'ops = oneLog.delta(oEpoch, oSeen, oWorlds);', 'ops = oneLog.delta(0, oSeen, oWorlds);'],
];
test('every mutant of the one log\'s road (tailer and runner) is caught', t => roadMutants(t, oneRoadSuite, ONE_ROAD_MUTANTS, 'one-road'));

/* ---- a universe: the forest's cut, cover and streamer (stream-core §1b) -----------
   docs/universe-plan.md step 1. Worlds drawn as instances, each in its own frame,
   cut in one heap. The frames are held in arithmetic of this file's own (applyG
   about the cube's centre, scaled and moved, and back through INV), never
   universe-core's toLocal:
     - one instance at the identity is selectChunks, key for key, under caps too;
     - any instances, cap not binding: each tree is selectChunks at the eye this
       file maps into its frame;
     - a world chunk two trees want carries the nearer one's distance, measured
       here in the universe from its turned box;
     - under a cap, the splits go to the chunk that looks largest across the whole
       forest, by a slow frontier in universe voxels;
     - the cover per tree over random residency, open sides included;
     - flights through a universe, every frame held by frameChecker per tree, at
       rest every tree's leaves drawn from one entry a world chunk;
     - setRoot and setStore refused;
   then mutants of the forest's text in stream-core.js. */
const halfOf = D => 2 ** (D - 1);
const uOfLocal = (inst, D, v) => { const h = halfOf(D), k = 2 ** inst.scale, r = applyG([v[0] - h, v[1] - h, v[2] - h], inst.turn);
                                   return [0, 1, 2].map(i => inst.at[i] + k * (r[i] + h)); };
const localOfU = (inst, D, u) => { const h = halfOf(D), k = 2 ** inst.scale, r = applyG([0, 1, 2].map(i => (u[i] - inst.at[i]) / k - h), INV[inst.turn]);
                                   return r.map(x => x + h + 0); };
// A local box's universe box, from its eight corners.
function uBox(inst, D, lo, size){
  const a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity];
  for (let c = 0; c < 8; c++){
    const p = uOfLocal(inst, D, [lo[0] + (c & 1) * size, lo[1] + (c >> 1 & 1) * size, lo[2] + (c >> 2) * size]);
    for (let i = 0; i < 3; i++){ a[i] = Math.min(a[i], p[i]); b[i] = Math.max(b[i], p[i]); }
  }
  return { lo: a, hi: b };
}
const uDist = (eye, box) => Math.hypot(...[0, 1, 2].map(i => Math.max(box.lo[i] - eye[i], 0, eye[i] - box.hi[i])));
function forestWorlds(){
  const sphere = shapeWorld('sphere', 8), blob = shapeWorld('blob', 7), terrain = shapeWorld('terrain', 9);
  return new Map([['sphere', sphere], ['blob', blob], ['terrain', terrain]]);
}
// Five instances of three worlds, turned, mirrored, scaled, a copy twice, none overlapping.
const FOREST = [
  { world: 'sphere', at: [0, 0, 0] }, { world: 'sphere', at: [256, 0, 0], turn: 13 }, { world: 'sphere', at: [600, -40, 33], turn: 30, scale: 1 },
  { world: 'blob', at: [-600, 20, 10], turn: 44, scale: 2 }, { world: 'terrain', at: [0, -600, 300], turn: 41, scale: -1 },
];
const FOREST_EYES = [[130.37, 61.21, 90.53], [431.9, 120.17, 300.61], [-90.71, 350.3, -150.9], [1700.13, 900.77, 1300.29]];

/* ---- the locked cut (stream-core §1, LOCKED; asked for 2026-11-20) -------------
   A lock is "split above it, wherever": the brute force with its split rule
   replaced, on the cut test's worlds and eyes, at locks from 0 to past the top;
   the cap refusing the farthest; one identity instance of a universe the plain
   cut key for key, and every tree of the forest at the lock. Then mutants. */
function lockSuite(M){
  for (const w of [shapeWorld('sphere', 10), shapeWorld('terrain', 10), rowWorld(SEED_ROW, 5)]){
    const { world, counts } = prep(w), top = Math.max(0, w.D - 6);
    for (const eye of EYES(w.D)) for (const lock of [0, 1, 3, top, top + 2]){
      const sel = M.selectChunks(world, eye, { detail: 2, maxChunks: Infinity, lock }), label = `${w.label} eye ${eye.map(Math.round)} lock ${lock}`;
      assert.deepEqual(sel.leaves.map(l => l.key).sort(), [...bruteLeaves(w.store, w.root, w.D, eye, 2, 0, lock)].sort(), label);
      assert.ok(sel.leaves.every(l => l.lod === Math.min(lock, top)), `${label}: a leaf off the lock`);
      assert.equal(sel.leaves.reduce((a, l) => a + counts.of(l.id), 0), counts.of(w.root), `${label}: voxels`);
      // The distance and the detail don't enter.
      assert.deepEqual(M.selectChunks(world, eye, { detail: 0.5, maxChunks: Infinity, lock, minLod: 3 }).leaves.map(l => l.key), sel.leaves.map(l => l.key), `${label}: detail or minLod mattered`);
    }
  }
  // The cap: never passed, the farthest splits refused, nothing finer than the lock.
  { const w = shapeWorld('sphere', 10), { world } = prep(w), eye = EYES(w.D)[1];
    const sel = M.selectChunks(world, eye, { detail: 2, maxChunks: 60, lock: 0 });
    assert.ok(sel.leaves.length <= 60 && sel.capped > 0, `capped: ${sel.leaves.length} leaves, ${sel.capped} refused`);
    assert.ok(sel.leaves.every(l => l.lod >= 0) && sel.leaves.some(l => l.lod === 0) && sel.leaves.some(l => l.lod > 0), 'a capped lock: some at it, some coarser');
    // Uncapped, the same eye's cut is all at the lock (the order splits are taken in is the plain cut's, held there).
    assert.ok(M.selectChunks(world, eye, { maxChunks: Infinity, lock: 0 }).leaves.every(l => l.lod === 0)); }
  // A universe: one identity instance is the plain cut; every tree of the forest at the lock.
  const worlds = forestWorlds();
  for (const [k, w] of worlds){
    const one = createUniverse(worlds, [{ world: k, at: [0, 0, 0] }]), world = createWorld(w.store, w.root, w.D);
    for (const lock of [0, 2]){
      const eye = EYES(w.D)[2], a = M.selectChunks(world, eye, { maxChunks: Infinity, lock }), f = M.selectForest(one, eye, { maxChunks: Infinity, lock });
      assert.deepEqual(f.trees[0].sel.leaves.map(l => l.key), a.leaves.map(l => l.key), `${k} lock ${lock}: the forest's tree`);
    }
  }
  const u = createUniverse(worlds, FOREST);
  for (const eye of FOREST_EYES) for (const lock of [0, 1]){
    const f = M.selectForest(u, eye, { maxChunks: Infinity, lock });
    checkLocked(f, lock, true, `forest eye ${eye.map(Math.round)} lock ${lock}`);
  }
}
test('the locked cut: every chunk at the lock, the brute force, the cap, a universe', () => lockSuite({ selectChunks, selectForest }));
/* A flight with the lock moved under it (the page's slider: setOptions, no flush),
   every frame held to frameChecker, the locked rule among them. */
test('a locked flight: the lock moved mid-flight, no flush, every invariant, converged at each lock', () => {
  const w = shapeWorld('sphere', 9), { world, snap } = prep(w), s = 2 ** w.D;
  const sim = createSim({ world, snap, memo: prep(w).memo });
  const locks = [[0, 2], [1500, 0], [7500, 3], [9000, 1]], seen = new Map(), check = frameChecker(`${w.label} locked`);
  let rev = null;
  const { log } = sim.fly({ cost: TEST_COST, path: waitThen(1000, [s * 0.3, s * 0.6, s * 0.2], [s * 0.7, s * 0.55, s * 0.8], 0.1 * s), frames: 660, options: { lock: 2 },
    check: (row, ctx) => {
      const t = row.t;
      rev ??= ctx.st.revision;
      assert.equal(ctx.st.revision, rev, `frame at ${t}: the lock flushed the streamer`);
      check(row, ctx);
      if (row.drawn && ctx.st.sel.leaves.every(l => ctx.st.S.cache.has(l.key))) seen.set(ctx.st.S.cfg.lock, true);
      // The slider moves between frames: the next frame's cut is the new lock's.
      const lock = locks.filter(([at]) => t >= at).pop()[1];
      if (ctx.st.S.cfg.lock !== lock) ctx.st.setOptions({ lock });
    } });
  assert.ok(log.length >= 660);
  assert.deepEqual([...seen.keys()].sort(), [0, 1, 2, 3], `converged at locks ${[...seen.keys()]}`);
});
const LOCK_MUTANTS = [
  ['lock: ignored', 'lock == null ? c.lod > minLod && c.dist < detail * c.size : c.lod > lock;', 'c.lod > minLod && c.dist < detail * c.size;'],
  ['lock: one finer', ': c.lod > lock;', ': c.lod >= lock;'],
  ['lock: still by distance', ': c.lod > lock;', ': c.lod > lock && c.dist < detail * c.size;'],
  ['lock: the forest unlocked', 'const forestRule = { detail, minLod, lock };', 'const forestRule = { detail, minLod, lock: null };'],
];
test('every mutant of the locked cut is caught', t => roadMutants(t, lockSuite, LOCK_MUTANTS, 'lock'));

function forestCutSuite(M){
  const worlds = forestWorlds(), u = createUniverse(worlds, FOREST);
  // One instance at the identity: selectChunks, key for key.
  for (const [k, w] of worlds){
    const one = createUniverse(worlds, [{ world: k, at: [0, 0, 0] }]), world = createWorld(w.store, w.root, w.D);
    for (const eye of EYES(w.D)) for (const cap of [Infinity, 40, 150]){
      const a = M.selectChunks(world, eye, { detail: 2, maxChunks: cap }), f = M.selectForest(one, eye, { detail: 2, maxChunks: cap }), b = f.trees[0].sel;
      const label = `${k} eye ${eye.map(Math.round)} cap ${cap}`;
      assert.deepEqual(b.leaves.map(l => l.key), a.leaves.map(l => l.key), `${label}: leaves`);
      assert.deepEqual([...b.nodes.keys()].sort(), [...a.nodes.keys()].sort(), `${label}: nodes`);
      assert.equal(f.capped, a.capped, `${label}: capped`);
      assert.deepEqual(f.leaves.map(l => l.key), a.leaves.map(l => forestKey(k, l.key)), `${label}: the world chunks`);
    }
  }
  for (const eye of FOREST_EYES){
    const f = M.selectForest(u, eye, { detail: 2, maxChunks: Infinity }), label = `eye ${eye.map(Math.round)}`;
    assert.equal(f.capped, 0);
    // Each tree is selectChunks at the eye mapped by this file's arithmetic.
    const best = new Map();
    for (const [i, t] of f.trees.entries()){
      const inst = FOREST[i], w = worlds.get(inst.world), local = localOfU({ turn: 0, scale: 0, ...inst }, w.D, eye);
      const a = M.selectChunks(createWorld(w.store, w.root, w.D), local, { detail: 2, maxChunks: Infinity });
      assert.deepEqual(t.sel.leaves.map(l => l.key), a.leaves.map(l => l.key), `${label} tree ${i}: leaves`);
      for (const c of a.nodes.values()){
        const d = uDist(eye, uBox({ turn: 0, scale: 0, ...inst }, w.D, c.lo, c.size)), key = forestKey(inst.world, c.key), size = c.size * 2 ** (inst.scale ?? 0);
        const had = best.get(key);
        if (!had || d / size < had.d / had.size) best.set(key, { d, size });
      }
    }
    // The world chunks: the union, each with the nearer copy's distance in universe voxels.
    assert.deepEqual([...f.nodes.keys()].sort(), [...best.keys()].sort(), `${label}: the world chunks`);
    for (const [key, { d, size }] of best){
      const c = f.nodes.get(key);
      assert.ok(Math.abs(c.dist - d) < 1e-6 * (1 + d), `${label}: ${key} at ${c.dist}, the universe says ${d}`);
      assert.equal(c.size, size, `${label}: ${key}'s size`);
    }
    const shared = [...best.keys()].filter(k => k.startsWith('sphere/')).length, sum = f.trees.filter(t => t.key === 'sphere').reduce((a, t) => a + t.sel.nodes.size, 0);
    assert.ok(shared < sum, `${label}: three copies of the sphere share chunks (${shared} of ${sum})`);
  }
  // Under a cap: the slow way, one frontier over every tree, ranked in the universe.
  for (const eye of FOREST_EYES.slice(0, 3)){
   const free = M.selectForest(u, eye, { detail: 2, maxChunks: Infinity }).trees.reduce((a, t) => a + t.sel.leaves.length, 0);
   for (const cap of [8, Math.floor(free / 3), free - 1]){
    const rank = c => c.d / c.usize;
    let frontier = FOREST.map((inst, i) => {
      const w = worlds.get(inst.world), world = createWorld(w.store, w.root, w.D), c = { lod: world.top, x: 0, y: 0, z: 0, id: w.root, lo: [0, 0, 0], size: 64 * 2 ** world.top };
      return { ...c, i, world, inst: { turn: 0, scale: 0, ...inst } };
    });
    const measure = c => { c.d = uDist(eye, uBox(c.inst, c.world.D, c.lo, c.size)); c.usize = c.size * 2 ** c.inst.scale; return c; };
    frontier.forEach(measure);
    const leaves = FOREST.map(() => []);
    while (frontier.length){
      let b = 0;
      for (let j = 1; j < frontier.length; j++) if (rank(frontier[j]) < rank(frontier[b])) b = j;
      const c = frontier.splice(b, 1)[0];
      const kids = c.lod > 0 && c.d < 2 * c.usize ? childrenOf(c.world, c).map(k => measure({ ...k, i: c.i, world: c.world, inst: c.inst })) : null;
      if (kids && leaves.flat().length + frontier.length + 1 + kids.length - 1 <= cap) frontier.push(...kids);
      else leaves[c.i].push(keyOf(c.lod, c.x, c.y, c.z));
    }
    const f = M.selectForest(u, eye, { detail: 2, maxChunks: cap });
    assert.ok(f.capped > 0, `cap ${cap} should bind`);
    assert.ok(f.trees.reduce((a, t) => a + t.sel.leaves.length, 0) <= cap, `cap ${cap}: kept`);
    for (const [i, t] of f.trees.entries())
      assert.deepEqual(t.sel.leaves.map(l => l.key).sort(), leaves[i].sort(), `eye ${eye.map(Math.round)} cap ${cap} tree ${i}`);
   }
  }
}
test('the forest cut: selectChunks at the identity and in every frame, world chunks at the nearer copy\'s distance, one cap across the forest', () => forestCutSuite({ selectChunks, selectForest }));

function forestCoverSuite(M){
  const worlds = forestWorlds(), u = createUniverse(worlds, FOREST), rand = seeded(41);
  for (const eye of FOREST_EYES) for (let n = 0; n < 6; n++){
    const f = M.selectForest(u, eye, { detail: 2 }), all = [...f.nodes.keys()];
    const resident = new Set(all.filter(() => rand() < [0.3, 0.7, 0.95, 1][n % 4]));
    if (n === 5) for (const t of f.trees) if (t.sel.root) resident.add(forestKey(t.key, t.sel.root.key));
    const fr = M.coverForest(f, k => resident.has(k)), label = `eye ${eye.map(Math.round)} residency ${n}`;
    checkForestCover(f, resident, fr, label);
    for (const [i, t] of f.trees.entries()){
      // The tree's cover is coverOf's, its open sides the brute force's.
      const local = new Set([...resident].filter(k => k.startsWith(t.key + '/')).map(k => k.slice(t.key.length + 1)));
      const want = coverOf(t.sel, k => local.has(k));
      assert.deepEqual(fr.trees[i].draw.map(d => d.key), want.draw.map(d => d.key), `${label} tree ${i}: draws`);
      assert.deepEqual(fr.trees[i].draw.map(d => d.open), openBrute(t.world, want), `${label} tree ${i}: open sides`);
    }
    for (const h of fr.holes) assert.ok(f.leafKeys.has(h.key), `${label}: hole ${h.key} isn't a world chunk the cut wants as a leaf`);
    assert.deepEqual([...fr.drawKeys].sort(), [...new Set(fr.draw.map(d => d.key))].sort(), `${label}: drawKeys`);
  }
}
test('the forest cover: each tree\'s is coverOf over its world\'s residency, open sides by brute force, holes the cut\'s leaves', () => forestCoverSuite({ selectForest, coverForest }));

/* A universe streamer flown to rest without the simulator, for the mutants: a
   fixed number of frames, every job done at once. */
function restUniverse(M, worlds, instances, eye, frames = 300){
  const u = createUniverse(worlds, instances), runners = new Map();
  for (const [k, w] of worlds) runners.set(k, createJobRunner(worldSnapshot(w.store, w.root, w.D, { counts: createCounts(w.store) })));
  const st = M.createStreamer({ now: () => 0, keepRecords: false });
  st.setUniverse(u);
  for (let i = 0; i < frames; i++){
    st.update(eye);
    for (let j; (j = st.nextJob());) st.complete(j, runners.get(j.world)(j));
    st.service();
  }
  return { st, u };
}
function forestStreamSuite(M){
  const worlds = forestWorlds(), eye = FOREST_EYES[1];
  const { st, u } = restUniverse(M, worlds, FOREST, eye), S = st.S, fr = st.frame, sel = st.sel;
  assert.equal(fr.holes.length, 0, 'at rest: no holes');
  checkForestCover(sel, new Set(S.cache.keys()), fr, 'at rest');
  // Every tree draws exactly its leaves, from one entry a world chunk.
  for (const [i, t] of sel.trees.entries())
    assert.deepEqual(fr.trees[i].draw.map(d => d.key).sort(), t.sel.leaves.map(l => l.key).sort(), `at rest: tree ${i} draws its leaves`);
  assert.deepEqual([...S.cache.keys()].sort(), [...sel.nodes.keys()].sort(), 'at rest: the cache is the forest\'s world chunks, once each');
  assert.ok(fr.draw.length > new Set(fr.draw.map(d => d.key)).size, 'some world chunk is drawn by two copies');
  // One pinned chunk a world, its top; each entry built from its own world.
  assert.deepEqual([...S.pins].sort(), [...worlds.keys()].map(k => forestKey(k, keyOf(createWorld(worlds.get(k).store, worlds.get(k).root, worlds.get(k).D).top, 0, 0, 0))).sort(), 'pins');
  for (const e of S.cache.values()){
    const w = worlds.get(e.world);
    assert.equal(e.key, forestKey(e.world, keyOf(e.lod, e.x, e.y, e.z)), `${e.key}: its world`);
    assert.equal(e.stamp[0], walkTo(w.store, w.root, w.D, e.lod, e.x, e.y, e.z), `${e.key}'s stamp isn't its world's node`);
    assert.equal(e.root, w.root, `${e.key}: its world's root`);
  }
  assert.throws(() => st.setRoot(worlds.get('sphere').root), /doesn't edit/);
  assert.throws(() => st.setStore(worlds.get('sphere').store), /no store/);
  assert.throws(() => st.setUniverse({ worlds }), /not a universe/);
  assert.ok(u.instances.length === FOREST.length);
}
test('a universe at rest: every tree draws its leaves from one entry a world chunk, a pin a world, each entry its own world\'s; no edits', () => forestStreamSuite({ createStreamer }));

test('a flight through a universe keeps every invariant, tree by tree, never shows a hole once the tops are in, and converges', () => {
  // Larger than FOREST, whose 75 world chunks are all in before a flight starts.
  const worlds = new Map([['sphere', shapeWorld('sphere', 9)], ['blob', shapeWorld('blob', 8)], ['terrain', shapeWorld('terrain', 9)]]);
  const u = createUniverse(worlds, [
    { world: 'sphere', at: [0, 0, 0] }, { world: 'sphere', at: [512, 0, 0], turn: 13 }, { world: 'blob', at: [1024, 0, 0], turn: 44, scale: 1 },
    { world: 'terrain', at: [0, 0, 512], turn: 41 }, { world: 'terrain', at: [512, 0, 512], scale: -1 },
  ]);
  const snaps = new Map([...worlds].map(([k, w]) => [k, worldSnapshot(w.store, w.root, w.D, { counts: createCounts(w.store) })]));
  const sim = createSim({ universe: u, snaps });
  const from = [200.37, 300.21, 250.53], to = [1400.13, 260.77, 300.29], wait = 9000, speed = 512;
  const stopAt = wait + Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / speed * 1000;
  const { log, st } = sim.fly({ cost: TEST_COST, path: waitThen(wait, from, to, speed), frames: Math.ceil(stopAt / 16.7) + 600, jobScale: 3,
                                options: { uploadBytes: 1 << 20 },
                                check: frameChecker('universe', { uploadBytes: 1 << 20, noHolesAfterTop: true, coloured: false }) });
  const first = converged(log), after = log.findIndex(r => r.t > stopAt);
  assert.ok(first >= 0 && log[first].t < wait, 'didn\'t converge before the flight');
  assert.ok(converged(log.slice(after)) >= 0, 'no recovery after stopping');
  assert.ok(log.slice(first).some(r => r.up > 0), 'the flight never needed a fallback');
  // At rest at the end, each tree draws exactly its leaves.
  for (const [i, t] of st.sel.trees.entries())
    assert.deepEqual(st.frame.trees[i].draw.map(d => d.key).sort(), t.sel.leaves.map(l => l.key).sort(), `tree ${i} at rest`);
  // A tiny cache too: only what's protected stays, and still no holes after the tops.
  const tiny = createSim({ universe: u, snaps, memo: sim.memo });
  tiny.fly({ cost: TEST_COST, path: waitThen(2000, from, to, speed), frames: 400, options: { cacheBytes: 1, cacheMax: 1 },
             check: frameChecker('universe, tiny cache', { cacheBytes: 1, noHolesAfterTop: true, coloured: false }) });
});

const FOREST_MUTANTS = [
  ['forest: the eye not mapped', 'local = toLocal(inst.frame, eye);', 'local = [eye[0], eye[1], eye[2]];'],
  ['forest: the cap a tree', 'let count = heap.length;', 'let count = 1;'],
  ['forest: world chunks ranked in local voxels', 'dist: c.dist * k, size: c.size * k, chunk: c };', 'dist: c.dist, size: c.size * k, chunk: c };'],
  ['forest: the first tree\'s distance kept', 'if (!had || rank(w) < rank(had)) fsel.nodes.set(w.key, w);', 'if (!had) fsel.nodes.set(w.key, w);'],
  ['forest: copies keyed apart', 'return { key: forestKey(t.key, c.key), world: t.key, tree: t.index,', 'return { key: forestKey(t.key + t.index, c.key), world: t.key, tree: t.index,'],
  ['cover: residency by the local key', 'coverOf(t.sel, (key, c) => has(forestKey(t.key, key), c));', 'coverOf(t.sel, (key, c) => has(key, c));'],
  ['cover: holes dropped', 'out.holes.push(fsel.nodes.get(key) ??', '[].push(fsel.nodes.get(key) ??'],
  ['streamer: one world pinned', 'if (w.root !== EMPTY) S.pins.add(forestKey(inst.world, keyOf(w.top, 0, 0, 0)));', 'if (w.root !== EMPTY && !S.pins.size) S.pins.add(forestKey(inst.world, keyOf(w.top, 0, 0, 0)));'],
  ['streamer: every job the first world\'s', 'const w = worlds ? worlds.get(c.world) : world;', 'const w = worlds ? worlds.get(S.world.universe.instances[0].world) : world;'],
  ['streamer: an edit allowed', "if (forest()) throw new Error('setRoot: a universe", "if (false) throw new Error('setRoot: a universe"],
];
const forestSuite = M => { forestCutSuite(M); forestCoverSuite(M); forestStreamSuite(M); };
test('every mutant of the forest (cut, cover, streamer) is caught', t => roadMutants(t, forestSuite, FOREST_MUTANTS, 'forest'));

/* ---- another universe, kept (setUniverse's `keep`, universe-plan step 5) -----------------
   The endless lattice swaps its universe whenever the window re-centres or a world
   lands, and must never flush. Held by hand:
     - a world kept (same key, store, root, D) keeps every entry, the same objects;
     - a world gone or changed under its key loses its entries at once, and its jobs
       out and its results waiting: a result for the old world never lands in the new
       one, even when the key comes back at once with another store;
     - the revision stays, the pins are the new universe's tops, and it rests to the
       new forest's leaves;
   and in flight: windows of endless:1 (universe-core's endlessWindow, radius 2) flown
   from cell 0,0 four cells over and back, worlds landing 40 frames after a window
   first wants them, the eye in each window's coordinates (the rolling origin), every
   frame held by frameChecker, every swap keeping its kept worlds' entries, never an
   entry of a world the universe hasn't got, and resting to the leaves at the end. */
const keepWorlds = () => {
  const w = forestWorlds();
  return { sphere: w.get('sphere'), blob: w.get('blob'), terrain: w.get('terrain'), ball: shapeWorld('sphere', 7), blob2: shapeWorld('blob', 7) };
};
function keepRest(st, runners, eye, frames = 300){
  for (let i = 0; i < frames; i++){
    st.update(eye);
    for (let j; (j = st.nextJob());) st.complete(j, runners(j));
    st.service();
  }
}
function keepSuite(M){
  const K = keepWorlds(), snaps = new Map(), runnerOf = new Map();
  const runOn = (w, job) => {
    if (!runnerOf.has(w)) runnerOf.set(w, createJobRunner(worldSnapshot(w.store, w.root, w.D, { counts: createCounts(w.store) })));
    return runnerOf.get(w)(job);
  };
  const u1w = new Map([['sphere', K.sphere], ['blob', K.blob], ['terrain', K.terrain]]);
  const u1 = createUniverse(u1w, [{ world: 'sphere', at: [0, 0, 0] }, { world: 'blob', at: [300, 0, 0], turn: 13 }, { world: 'terrain', at: [0, 0, 600] }]);
  const eye = [150.37, 90.21, 300.53];
  const st = M.createStreamer({ now: () => 0, keepRecords: false });
  // Not a universe yet: keep is a fresh start.
  const r0 = st.S.revision;
  st.setUniverse(u1, { keep: true });
  assert.equal(st.S.revision, r0 + 1, 'keep with no universe before: a new revision');
  let worlds = u1w;
  keepRest(st, j => runOn(worlds.get(j.world), j), eye);
  const S = st.S, rev = S.revision, before = new Map(S.cache);
  assert.ok([...before.values()].some(e => e.world === 'terrain') && [...before.values()].some(e => e.world === 'blob'), 'terrain and blob resident');
  // A job for the terrain out, and one done and waiting: leave the eye, so the cut wants more.
  const far = [600.13, 400.77, 900.29];
  st.update(far);
  const out = [];
  for (let j; (j = st.nextJob());) out.push(j);
  const tOut = out.filter(j => j.world === 'terrain');
  assert.ok(tOut.length >= 2, `only ${tOut.length} terrain jobs out`);
  const waiting = tOut[0], flying = tOut[1];
  st.complete(waiting, runOn(K.terrain, waiting));
  assert.ok(S.results.some(r => r.job === waiting), 'a terrain result waiting');
  // The swap: the sphere moved (kept), the blob another store under its key (changed),
  // the terrain gone and then back at once as another world, a ball new.
  worlds = new Map([['sphere', K.sphere], ['blob', K.blob2], ['terrain', K.ball], ['ball', K.ball]]);
  const u2 = createUniverse(worlds, [{ world: 'sphere', at: [512, 0, 0], turn: 41 }, { world: 'blob', at: [0, 0, 0] }, { world: 'terrain', at: [0, 0, 512] }, { world: 'ball', at: [512, 0, 512] }]);
  st.setUniverse(u2, { keep: true });
  assert.equal(S.revision, rev, 'keep: the revision stays');
  for (const [k, e] of before){
    if (e.world === 'sphere') assert.equal(S.cache.get(k), e, `keep: ${k} kept, the same entry`);
    else assert.ok(!S.cache.has(k), `keep: ${k} of a world gone or changed still resident`);
  }
  for (const e of S.cache.values()) assert.equal(e.world, 'sphere', 'keep: only the kept world\'s entries');
  let bytes = 0;
  for (const e of S.cache.values()) bytes += e.bytes;
  assert.equal(S.cacheBytes, bytes, 'keep: the bytes are the entries\'');
  assert.ok(!S.results.some(r => r.job.world === 'terrain') && !S.pending.has(flying.key), 'keep: the old terrain\'s jobs forgotten');
  assert.deepEqual([...S.pins].sort(), [...worlds.keys()].map(k => forestKey(k, keyOf(createWorld(worlds.get(k).store, worlds.get(k).root, worlds.get(k).D).top, 0, 0, 0))).sort(), 'keep: the new tops pinned');
  // The old terrain's job lands now, into a key that's back with another world: dropped.
  st.update(eye);
  st.complete(flying, runOn(K.terrain, flying));
  assert.ok(!S.results.some(r => r.job === flying), 'keep: a gone world\'s result taken');
  // Rest: the new forest's leaves, every entry its own world's.
  keepRest(st, j => runOn(worlds.get(j.world), j), eye);
  assert.equal(st.frame.holes.length, 0, 'keep: at rest, no holes');
  for (const [i, t] of st.sel.trees.entries())
    assert.deepEqual(st.frame.trees[i].draw.map(d => d.key).sort(), t.sel.leaves.map(l => l.key).sort(), `keep: at rest, tree ${i} draws its leaves`);
  for (const e of S.cache.values()){
    const w = worlds.get(e.world);
    assert.ok(w, `keep: ${e.key} of a world the universe hasn't got`);
    assert.equal(e.root, w.root, `keep: ${e.key} built from another world's root`);
    assert.equal(e.stamp[0], walkTo(w.store, w.root, w.D, e.lod, e.x, e.y, e.z), `keep: ${e.key}'s stamp isn't its world's node`);
  }
  // Without keep, a flush as before.
  st.setUniverse(u2);
  assert.ok(S.revision === rev + 1 && S.cache.size === 0, 'no keep: a new revision and an empty cache');
}
test('another universe kept: kept worlds keep their entries, gone and changed ones lose theirs and their jobs, one revision', () => keepSuite({ createStreamer }));

test('a flight across endless windows: re-centred, worlds landing, the eye in each window\'s coordinates, no flush, every invariant', () => {
  const L = { ...U.endlessOf(1, { grounds: { kit: 4, city: 8, dungeon: 48, scatter: 195, math: 195 } }), radius: 2 };
  // Stand-ins of each kind's depth: the planeOf layout asks D and ground only.
  const stand = { 8: shapeWorld('sphere', 8), 9: shapeWorld('terrain', 9) };
  const flat = buildClay(U.flatDesc(8));
  const built = new Map([[U.flatKey(8), { store: flat.store, root: flat.root, D: 8, ground: 128 }]]), snaps = new Map(), firstWanted = new Map();
  const snapOf = new Map();
  const snapFor = w => { if (!snapOf.has(w.store)) snapOf.set(w.store, worldSnapshot(w.store, w.root, w.D, { counts: createCounts(w.store) })); return snapOf.get(w.store); };
  snaps.set(U.flatKey(8), snapFor(built.get(U.flatKey(8))));
  let win = null, swaps = 0, recentres = 0, landings = 0, f0 = 0;
  const install = st => {
    const u = createUniverse(built, win.instances);
    const was = new Map(st.S.cache), rev = st.S.revision;
    st.setUniverse(u, { keep: swaps > 0 });
    swaps++;
    if (swaps > 1){
      assert.equal(st.S.revision, rev, `swap ${swaps}: a new revision`);
      for (const [k, e] of was) if (u.worlds.has(e.world)) assert.equal(st.S.cache.get(k), e, `swap ${swaps}: ${k} not kept`);
    }
    for (const e of st.S.cache.values()) assert.ok(u.worlds.has(e.world), `swap ${swaps}: ${e.key} of a world it hasn't got`);
  };
  const C = L.cell, Y = L.Y;
  // Absolute: from over cell 0,0 four cells along x and one along z, and back.
  const A = [C * 0.5 + 0.37, Y + 260.21, C * 0.5 + 0.53], B = [C * 4.5 + 0.13, Y + 230.77, C * 1.5 + 0.29], wait = 3000, speed = 700;
  const leg = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]) / speed * 1000;
  const outPath = waitThen(wait, A, B, speed), backPath = waitThen(wait + leg + 1500, B, A, speed);
  const path = t => t < wait + leg + 1500 ? outPath(t) : backPath(t);
  const stopAt = wait + 2 * leg + 1500;
  const sim = createSim({ universe: createUniverse(built, []), snaps });
  const rebase = (f, st, abs) => {
    if (!win){ win = U.endlessWindow(L, U.cellAt(L, abs), built); install(st); }
    let local = abs.map((v, a) => v - win.offset[a]);
    const centre = U.recentre(L, win, local);
    // Worlds land 40 frames after a window first wants them.
    let landed = false;
    for (const t of win.want){
      if (!firstWanted.has(t.world)) firstWanted.set(t.world, f);
      if (!built.has(t.world) && f - firstWanted.get(t.world) >= 40){
        const w = { ...stand[t.D], ground: L.grounds[t.kind] };
        built.set(t.world, w); snaps.set(t.world, snapFor(w)); landed = true; landings++;
      }
    }
    if (centre !== win.centre || landed){
      if (centre !== win.centre) recentres++;
      win = U.endlessWindow(L, centre, built);
      install(st);
      local = abs.map((v, a) => v - win.offset[a]);
    }
    return local;
  };
  const { log, st } = sim.fly({ cost: TEST_COST, path, rebase, frames: Math.ceil(stopAt / 16.7) + 900, jobScale: 2,
                                check: frameChecker('endless', { noHolesAfterTop: false, coloured: false }) });
  assert.ok(recentres >= 6, `only ${recentres} re-centres`);
  assert.ok(landings >= 10, `only ${landings} worlds landed`);
  const after = log.findIndex(r => r.t > stopAt + 1000);
  assert.ok(converged(log.slice(after)) >= 0, 'no rest after the flight');
  for (const [i, t] of st.sel.trees.entries())
    assert.deepEqual(st.frame.trees[i].draw.map(d => d.key).sort(), t.sel.leaves.map(l => l.key).sort(), `tree ${i} at rest`);
  // Back where it started: the window round cell 0,0 again.
  assert.deepEqual(win.centre, [0, 0], 'back at cell 0,0');
});
const KEEP_MUTANTS = [
  ['keep: a flush anyway', '    if (!old) reset();\n', '    reset();\n'],
  ['keep: every world made again', 'worlds.set(k, was && was.store === w.store && was.root === w.root && was.D === w.D ? was : createWorld(w.store, w.root, w.D));', 'worlds.set(k, createWorld(w.store, w.root, w.D));'],
  ['keep: a changed world kept', 'const gone = k => !worlds.has(k) || worlds.get(k) !== old.get(k);', 'const gone = k => !worlds.has(k);'],
  ['keep: gone worlds\' entries kept', 'if (gone(e.world)){ dispose(e);', 'if (false){ dispose(e);'],
  ['keep: gone worlds\' jobs kept', 'for (const [key, j] of S.pending) if (gone(j.world)) S.pending.delete(key);', ''],
  ['keep: gone worlds\' results kept', 'S.results = S.results.filter(r => !gone(r.job.world));', ''],
  ['keep: the old pins', '    S.pins = new Set();\n    for (const inst of u.instances){', '    if (!old) S.pins = new Set();\n    for (const inst of u.instances){'],
];
test('every mutant of the kept universe is caught', t => roadMutants(t, keepSuite, KEEP_MUTANTS, 'keep'));

