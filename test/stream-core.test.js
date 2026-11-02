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
   cache with no holes. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createCounts, createClasses, OH48, EMPTY, FIRST_NODE } from '../dag-core.js';
import { expandChunk } from '../chunk-core.js';
import { createWorld, selectChunks, coverOf, childrenOf, keyOf, createStreamer, worldSnapshot,
         createJobRunner, clearance, SIDES, DEFAULTS, MEAN_DEPTH, chooseKinds, chunkFootprint } from '../stream-core.js';
import { colourOf } from '../colours.js';
import { createSim, line, still, after as waitThen, TEST_COST } from '../experiments/stream-sim.mjs';
import { SHAPES, fieldOf } from '../experiments/shapes.mjs';
import { loadTestbed, rowsOf, automatonOf } from '../experiments/testbed-corpus.mjs';
import { buildScatter, scatterDesc, groundOf } from '../scatter-core.js';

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
function bruteLeaves(store, root, D, eye, K, minLod){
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
/* One checker for every simulated frame. `evicted` is everything disposed
   during the frame; the cut's leaves are the same in update() and in
   service(), so a wanted leaf must never be among them. */
function frameChecker(label, { uploadBytes = Infinity, cacheBytes = Infinity, noHolesAfterTop = false, coloured = true } = {}){
  let topSeen = false, frames = 0, replaced = 0, switches0 = null;
  return (row, { st }) => {
    frames++;
    // A streamer flown again (the path test) starts with switches counted.
    switches0 ??= st.S.stats.switches - row.replaced.length;
    const S = st.S, fr = st.frame, sel = st.sel, at = `${label} frame ${frames}`;
    checkCover(sel, new Set(S.cache.keys()), fr, at);
    if (row.installs > 1) assert.ok(row.upload <= uploadBytes, `${at}: uploaded ${row.upload} > ${uploadBytes}`);
    assert.ok(row.pending <= S.cfg.resultLimit, `${at}: ${row.pending} jobs out, limit ${S.cfg.resultLimit}`);
    // resultBytes reserves each in-flight job's estimate; one job always goes.
    assert.ok(row.inFlight <= Math.max(1, Math.floor(S.cfg.resultBytes / S.cfg.estimate)), `${at}: ${row.inFlight} in flight`);
    for (const k of row.evicted){
      assert.ok(!sel.leafKeys.has(k), `${at}: evicted wanted ${k}`);
      assert.notEqual(k, S.pinned, `${at}: evicted the pinned top chunk`);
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
    assert.equal(replaced, S.stats.switches - switches0, `${at}: ${S.stats.switches - switches0} switches, ${replaced} disposed`);
    // The path: every chunk of the cut wants the kind the rule gives it,
    // and every resident entry is one of the two kinds.
    if (sel){
      for (const [k, kind] of expectedKinds(sel, S.cache, S.cfg))
        if (st.kindOf(k) !== kind) assert.fail(`${at}: ${k} wants ${st.kindOf(k)}, the rule says ${kind}`);
      for (const e of S.cache.values()) assert.ok(e.kind === 'page' || e.kind === 'records', `${at}: ${e.key} is a ${e.kind}`);
    }
    topSeen ||= S.cache.has(S.pinned);
    if (noHolesAfterTop && topSeen) assert.equal(fr.holes.length, 0, `${at}: a hole after the top chunk arrived`);
  };
}
// Converged: the whole cut resident, each chunk in the kind it wants.
const converged = log => log.findIndex(r => r.missingAll === 0 && r.holes === 0 && r.up === 0 && r.down === 0 && r.pending === 0 && r.stale === 0);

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
