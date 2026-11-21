/* explore/explore-core.js, the numbers the DAG explorer shows (docs/explore.md),
   held to oracles that share nothing with its sweeps:

   - a depth-first walk of every path from the root in octant order: each
     node's places (how often the walk meets it), its first place (where the
     walk first meets it: a walk in octant order meets places in Morton
     order), the cells at each level, and the reached nodes; refs, parents
     and the distinct (parent, child) pairs by scanning the reached nodes'
     children; voxels by createCounts; Morton order by a BigInt key with the
     bits interleaved by hand;
   - a dense grid for the world's cells and their surface (a cell is
     occupied if a voxel of its block is, and on the surface if one of its six
     neighbours isn't or is outside), a ray's first cell by the slab test
     against every occupied cell, the chunks by the walk to their level and
     chunk-core's chunkNode, and the stamp by chunkNode at the six
     neighbours;
   - relatives by reachability over the walk's edges, both ways.

   On random blobs at D = 5 to 7, a world of one tile repeated (every node
   shared to the hilt) and the D = 8 kit (turned copies). Then **mutants of
   explore-core.js's text** (explore/mutant-explore-<k>.js, gitignored,
   removed after), each of which the quick suite must catch; a mutant's text
   must occur exactly once in the core, so change it with the code. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createStore, createCounts, createClasses, storeView, OH48, EMPTY, FIRST_NODE } from '../dag-core.js';
import { chunkNode, nodeAt, CHUNK_LEVELS } from '../chunk-core.js';
import { kitDesc, buildKit } from '../kit-core.js';
import { mulberry } from './baked-worlds.js';
import * as realCore from '../explore/explore-core.js';

const CORE = fileURLToPath(new URL('../explore/explore-core.js', import.meta.url));

/* ---- worlds ------------------------------------------------------------------------- */
function dense(D, inside){
  const R = 2 ** D, occ = new Uint8Array(R ** 3);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) if (inside(x, y, z)) occ[x + R * (y + R * z)] = 1;
  const store = createStore(), root = store.fromDense(occ, R).root;
  return { D, R, occ, store, root, keys: store.snapshot().keys };
}
// Balls, a slab one voxel thick on the floor, a pillar at the edge.
function blobs(D, seed){
  const R = 2 ** D, rand = mulberry(seed);
  const balls = Array.from({ length: 6 }, () => [rand() * R, rand() * R, rand() * R, R * (0.08 + rand() * 0.2)]);
  return dense(D, (x, y, z) => balls.some(([a, b, c, r]) => (x + 0.5 - a) ** 2 + (y + 0.5 - b) ** 2 + (z + 0.5 - c) ** 2 <= r * r)
                            || (y === 0 && x < R / 2) || (x === R - 1 && z === 3));
}
// One 8³ tile everywhere but one corner: most nodes shared many times over, and
// a tile that names one child in several octants.
const tiles = D => dense(D, (x, y, z) => (x < 2 ** D / 2 || y < 2 ** D / 2 || z < 2 ** D / 2) && ((x & 7) < 3 || (y & 7) === 0 && (z & 7) < 5));
let T7 = null;
const tiles7 = () => T7 ??= tiles(7);
function kit(){
  const k = buildKit(kitDesc({ D: 8 })), keys = k.store.snapshot().keys;
  return { D: 8, store: k.store, root: k.root, keys };
}

/* ---- the oracle ----------------------------------------------------------------------- */
const mortonKey = (x, y, z, D) => {
  let k = 0n;
  for (let b = D - 1; b >= 0; b--) k = k << 3n | BigInt((z >> b & 1) << 2 | (y >> b & 1) << 1 | (x >> b & 1));
  return k;
};
function walk(w){
  const { keys, root, D } = w, store = storeView({ keys });
  const places = new Map(), first = new Map(), cells = Array.from({ length: D + 1 }, () => []);
  const go = (id, k, x, y, z) => {
    places.set(id, (places.get(id) ?? 0) + 1);
    if (!first.has(id)) first.set(id, [x, y, z]);
    cells[k].push([x >> k, y >> k, z >> k, id]);
    if (k === 0) return;
    const h = 2 ** (k - 1);
    for (let o = 0; o < 8; o++){ const c = store.child(id, o); if (c !== EMPTY) go(c, k - 1, x + (o & 1) * h, y + (o >> 1 & 1) * h, z + (o >> 2) * h); }
  };
  go(root, D, 0, 0, 0);
  const refs = new Map(), parents = new Map(), pairs = new Map();
  for (const id of places.keys()){
    if (id < FIRST_NODE) continue;
    for (let o = 0; o < 8; o++){
      const c = store.child(id, o);
      if (c === EMPTY) continue;
      refs.set(c, (refs.get(c) ?? 0) + 1);
      if (!parents.has(c)) parents.set(c, new Set());
      parents.get(c).add(id);
      const key = `${id},${c}`;
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
  }
  const level = id => id < FIRST_NODE ? 0 : keys[(id - FIRST_NODE) * 9];
  return { store, places, first, cells, refs, parents, pairs, level };
}

/* ---- the suite ------------------------------------------------------------------------ */
function checkWorld(core, w, what, { quick = false } = {}){
  const { D, keys, root } = w, O = walk(w), A = core.analyse(keys, root, D);
  const counts = createCounts(storeView({ keys }));
  // 1. Per node.
  assert.equal(A.nodes, O.places.size, `${what}: nodes reached`);
  for (const [id, n] of O.places){
    assert.equal(A.places[id], n, `${what}: node ${id}'s places`);
    assert.deepEqual([A.px[id], A.py[id], A.pz[id]], O.first.get(id), `${what}: node ${id}'s first place`);
    assert.equal(A.refs[id], O.refs.get(id) ?? 0, `${what}: node ${id}'s refs`);
    assert.equal(A.parents[id], O.parents.get(id)?.size ?? 0, `${what}: node ${id}'s parents`);
    assert.equal(A.voxels[id], counts.of(id), `${what}: node ${id}'s voxels`);
    assert.equal(A.level[id], O.level(id), `${what}: node ${id}'s level`);
  }
  // 2. Per level, and the order: by level, then Morton by first place.
  for (let k = 0; k <= D; k++){
    const ids = [...O.places.keys()].filter(id => O.level(id) === k);
    assert.equal(A.levelNodes[k], ids.length, `${what}: level ${k}'s nodes`);
    assert.equal(A.levelCells[k], O.cells[k].length, `${what}: level ${k}'s cells`);
    assert.equal(A.levelRefs[k], ids.reduce((s, id) => s + (O.refs.get(id) ?? 0), 0), `${what}: level ${k}'s refs`);
    assert.equal(A.levelEdges[k], [...O.pairs.keys()].filter(p => O.level(+p.split(',')[0]) === k).length, `${what}: level ${k}'s edges`);
    const key = id => mortonKey(...O.first.get(id), D);
    ids.sort((a, b) => key(a) < key(b) ? -1 : 1);
    assert.deepEqual([...A.order.subarray(A.levelStart[k], A.levelStart[k + 1])], ids, `${what}: level ${k}'s order`);
  }
  // 3. Classes, as createClasses gives them.
  const C = createClasses(storeView({ keys }), OH48);
  for (let k = 0; k <= D; k++){
    const ids = [...O.places.keys()].filter(id => O.level(id) === k);
    for (const id of ids) assert.equal(A.cls[id], C.cls(id), `${what}: node ${id}'s class`);
    assert.equal(A.levelClasses[k], new Set(ids.map(id => C.cls(id))).size, `${what}: level ${k}'s classes`);
  }
  // 4. The range a budget allows: the lowest level whose range fits, every level above it in.
  for (const budget of [{ nodes: 1, edges: 0 }, { nodes: 40, edges: 1e9 }, { nodes: 1e9, edges: 60 }, { nodes: 300, edges: 900 }, { nodes: 1e9, edges: 1e9 }]){
    const fits = lo => { let n = 0, e = 0; for (let k = lo; k <= D; k++){ n += A.levelNodes[k]; if (k > lo) e += A.levelEdges[k]; } return n <= budget.nodes && e <= budget.edges; };
    let lo = D;
    while (lo > 0 && fits(lo - 1)) lo--;
    assert.equal(core.graphRange(A, budget).lo, lo, `${what}: the range for ${JSON.stringify(budget)}`);
  }
  // 5. Layouts.
  const S = 2 ** D;
  for (const [lo, hi] of [[0, D], [2, D], [D - 1, D]]){
    const place = core.layoutOf(A, { mode: 'place', lo, hi }), grid = core.layoutOf(A, { mode: 'grid', lo, hi });
    for (const id of O.places.keys()){
      const k = O.level(id), p = 4 * id, on = k >= lo && k <= hi;
      assert.equal(place[p + 3], on ? 1 : 0, `${what}: node ${id} laid out in [${lo}, ${hi}]`);
      if (!on) continue;
      const half = k === 0 ? 0.5 : 2 ** (k - 1), [x, , z] = O.first.get(id);
      assert.ok(Math.abs(place[p] - (2 * (x + half) / S - 1)) < 1e-6 && Math.abs(place[p + 2] - (2 * (z + half) / S - 1)) < 1e-6, `${what}: node ${id} over its first place`);
      assert.ok(Math.abs(place[p + 1] - core.graphY(k, lo, hi)) < 1e-6 && grid[p + 1] === place[p + 1], `${what}: node ${id}'s height`);
    }
    for (let k = lo; k <= hi; k++){
      const m = A.levelNodes[k], s = Math.ceil(Math.sqrt(m)), seen = new Set();
      for (let i = 0; i < m; i++){
        const id = A.order[A.levelStart[k] + i], gx = grid[4 * id], gz = grid[4 * id + 2];
        assert.ok(Math.abs(gx) < 1 && Math.abs(gz) < 1, `${what}: level ${k}'s grid inside`);
        const cell = `${gx.toFixed(5)},${gz.toFixed(5)}`;
        assert.ok(!seen.has(cell), `${what}: level ${k}'s grid has two nodes in one place`);
        seen.add(cell);
        if (i){
          // Back and forth: the next node in order is the next cell over.
          const prev = A.order[A.levelStart[k] + i - 1], d = Math.abs(grid[4 * prev] - gx) + Math.abs(grid[4 * prev + 2] - gz);
          assert.ok(Math.abs(d - 2 / s) < 1e-6, `${what}: level ${k}'s grid steps one cell at a time`);
        }
      }
    }
  }
  // 6. Edges, every range.
  for (const [lo, hi] of [[0, D], [1, D], [Math.max(0, D - 3), D - 1]]){
    const E = core.edgesOf(A, keys, lo, hi);
    const want = [...O.pairs].filter(([p]) => { const k = O.level(+p.split(',')[0]); return k > lo && k <= hi; });
    assert.equal(E.count, want.length, `${what}: edges in [${lo}, ${hi}]`);
    const got = new Map();
    for (let e = 0; e < E.count; e++) got.set(`${E.pairs[2 * e]},${E.pairs[2 * e + 1]}`, E.slots[e]);
    assert.deepEqual(new Map(want), got, `${what}: the edges and their slots in [${lo}, ${hi}]`);
    if (E.count) assert.ok(core.edgesOf(A, keys, lo, hi, E.count - 1).over === E.count, `${what}: over the limit says so`);
  }
  // 7. Relatives and places, for a sample of nodes.
  const ids = [...O.places.keys()], rand = mulberry(D * 31 + ids.length);
  const sample = [root, ...Array.from({ length: quick ? 8 : 30 }, () => ids[Math.floor(rand() * ids.length)])];
  const down = new Map(), up = new Map();
  for (const [p] of O.pairs){ const [a, b] = p.split(',').map(Number); (down.get(a) ?? down.set(a, []).get(a)).push(b); (up.get(b) ?? up.set(b, []).get(b)).push(a); }
  const reach = (from, next) => { const out = new Set(), stack = [from]; while (stack.length) for (const n of next.get(stack.pop()) ?? []) if (!out.has(n)){ out.add(n); stack.push(n); } return out; };
  for (const t of sample){
    const R = core.relativesOf(A, keys, t), desc = reach(t, down), anc = reach(t, up);
    for (const id of O.places.keys()){
      const f = R.flags[id];
      assert.equal(!!(f & 1), id === t, `${what}: node ${t}: ${id} is it`);
      assert.equal(!!(f & 16), desc.has(id), `${what}: node ${t}: ${id} a descendant`);
      assert.equal(!!(f & 8), anc.has(id), `${what}: node ${t}: ${id} an ancestor`);
      assert.equal(!!(f & 2), (O.parents.get(t) ?? new Set()).has(id), `${what}: node ${t}: ${id} a parent`);
      assert.equal(!!(f & 4), (down.get(t) ?? []).includes(id), `${what}: node ${t}: ${id} a child`);
    }
    assert.deepEqual(R.parents.slice().sort((a, b) => a - b), [...(O.parents.get(t) ?? [])].sort((a, b) => a - b), `${what}: node ${t}'s parents`);
    if (t >= FIRST_NODE){
      const kids = [];
      for (let o = 0; o < 8; o++){ const c = O.store.child(t, o); if (c === EMPTY) continue; const k = kids.find(x => x.id === c); if (k) k.octants.push(o); else kids.push({ id: c, octants: [o] }); }
      assert.deepEqual(R.children, kids, `${what}: node ${t}'s children`);
    }
    const all = O.cells[O.level(t)].filter(c => c[3] === t).map(c => c.slice(0, 3).map(v => v * 2 ** O.level(t)));
    for (const max of [1, 5, 1e9]){
      const P = core.placesOf(A, keys, t, max);
      assert.equal(P.total, all.length, `${what}: node ${t}'s places`);
      assert.deepEqual([...P.list], all.slice(0, max).flat(), `${what}: node ${t}'s first ${max} places in Morton order`);
    }
  }
  // 8. The path to a cell, against nodeAt at every level.
  for (let i = 0; i < 20; i++){
    const lev = Math.floor(rand() * (D + 1)), s = 2 ** (D - lev), X = Math.floor(rand() * s), Y = Math.floor(rand() * s), Z = Math.floor(rand() * s);
    const path = core.pathTo(keys, root, D, lev, X, Y, Z), want = [];
    for (let k = D; k >= lev; k--){ const id = nodeAt(O.store, root, D, k, X >> (k - lev), Y >> (k - lev), Z >> (k - lev)); want.push(id); if (id < FIRST_NODE) break; }
    assert.deepEqual(path, want, `${what}: the path to level ${lev}'s (${X}, ${Y}, ${Z})`);
  }
  // 9. The world's cells and their surface, against the dense grid (or the walk's cells).
  for (let lod = Math.max(0, D - 9); lod <= Math.min(D, quick ? 2 : D); lod++){
    const s = 2 ** (D - lod), occ = new Map();
    if (w.occ){
      for (let z = 0; z < w.R; z++) for (let y = 0; y < w.R; y++) for (let x = 0; x < w.R; x++)
        if (w.occ[x + w.R * (y + w.R * z)]) occ.set(`${x >> lod},${y >> lod},${z >> lod}`, 1);
    } else for (const c of O.cells[lod]) occ.set(`${c[0]},${c[1]},${c[2]}`, 1);
    const c = core.cellsAt(A, keys, lod);
    assert.equal(c.total, occ.size, `${what}: lod ${lod}'s cells`);
    const want = [...O.cells[lod]].filter(([x, y, z]) => [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(([a, b, e]) => !occ.has(`${x + a},${y + b},${z + e}`)));
    assert.deepEqual([...c.xyz], want.map(([x, y, z]) => x | y << 10 | z << 20), `${what}: lod ${lod}'s surface cells, in Morton order`);
    assert.deepEqual([...c.ids], want.map(v => v[3]), `${what}: lod ${lod}'s surface cells' nodes`);
    assert.deepEqual([...c.morton], O.cells[lod].map(([x, y, z]) => x | y << 10 | z << 20), `${what}: lod ${lod}'s cells in Morton order`);
    // 10. A ray's first cell, against the slab test on every occupied cell.
    // (on worlds of at most 300,000 cells at the lod: the brute force is every cell a ray)
    const list = O.cells[lod];
    if (lod > (quick ? 1 : 2) || list.length > 300000) continue;
    for (let r = 0; r < (quick ? 40 : 120); r++){
      const inside = rand() < 0.3, o = [0, 1, 2].map(() => inside ? rand() * s : (rand() * 3 - 1) * s);
      const d = [0, 1, 2].map(() => rand() * 2 - 1);
      if (r % 7 === 0) d[r % 3] = 0;
      let best = null, bt = Infinity;
      for (const [x, y, z, id] of list){
        let t0 = 0, t1 = Infinity, ok = true;
        for (const [a, lo] of [[0, x], [1, y], [2, z]]){
          if (d[a] === 0){ if (o[a] < lo || o[a] >= lo + 1) ok = false; continue; }
          let ta = (lo - o[a]) / d[a], tb = (lo + 1 - o[a]) / d[a];
          if (ta > tb) [ta, tb] = [tb, ta];
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        }
        if (ok && t0 < t1 && t0 < bt){ bt = t0; best = [x, y, z, id]; }
      }
      const hit = core.rayCell(O.store, root, D, lod, o, d);
      assert.deepEqual(hit && [hit.x, hit.y, hit.z, hit.id], best, `${what}: lod ${lod}'s ray ${r} from ${o} along ${d}`);
      if (hit) assert.ok(Math.abs(hit.t - bt) < 1e-9 * (1 + bt), `${what}: the ray's t`);
    }
  }
  // 11. Chunks and their copies, and the stamp.
  for (let lod = 0; lod <= D; lod++){
    const L = Math.min(D, lod + CHUNK_LEVELS), ch = core.chunksAt(A, keys, lod);
    assert.equal(ch.level, L, `${what}: lod ${lod}'s chunk level`);
    assert.deepEqual([...ch.list], O.cells[L].flat(), `${what}: lod ${lod}'s chunks`);
    const firstOf = new Map();
    O.cells[L].forEach((c, i) => { if (!firstOf.has(c[3])) firstOf.set(c[3], i); });
    assert.deepEqual([...ch.first], O.cells[L].map(c => firstOf.get(c[3])), `${what}: lod ${lod}'s copies`);
    assert.equal(ch.distinct, firstOf.size, `${what}: lod ${lod}'s distinct chunks`);
    for (let i = 0; i < ch.total; i += Math.max(1, ch.total >> 3)){
      const [cx, cy, cz, id] = ch.list.subarray(4 * i, 4 * i + 4);
      assert.equal(chunkNode(O.store, root, D, lod, cx, cy, cz).id, id, `${what}: lod ${lod}'s chunk ${i} by chunkNode`);
      const st = core.stampWith(O.store, root, D, lod, cx, cy, cz);
      const want = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(([a, b, c]) => ({ id: chunkNode(O.store, root, D, lod, cx + a, cy + b, cz + c).id, at: [cx + a, cy + b, cz + c] }));
      assert.deepEqual(st, want, `${what}: lod ${lod}'s chunk ${i}'s stamp`);
    }
    if (ch.total > 1) assert.ok(core.chunksAt(A, keys, lod, ch.total - 1).over, `${what}: lod ${lod}: over the limit says so`);
  }
}
function suite(core, quick = false){
  // Morton order on corners, against interleaved bits.
  const rand = mulberry(7);
  for (let i = 0; i < 4000; i++){
    const D = 1 + Math.floor(rand() * 29), m = 2 ** D, c = () => Math.floor(rand() * m), a = [c(), c(), c()];
    const b = i % 5 === 0 ? a.slice() : i % 3 === 0 ? a.map(v => v ^ (1 << Math.floor(rand() * D))) : [c(), c(), c()];
    assert.equal(core.mortonLess(...a, ...b), mortonKey(...a, D) < mortonKey(...b, D), `mortonLess(${a}, ${b})`);
  }
  // Copies among chunks: the D = 7 tiles' eight lod-0 chunks, seven of them one node, by the root's children.
  const t = tiles7(), T = core.analyse(t.keys, t.root, 7), ch = core.chunksAt(T, t.keys, 0), kids = [];
  for (let o = 0; o < 8; o++){ const c = t.store.child(t.root, o); if (c !== EMPTY) kids.push([o & 1, o >> 1 & 1, o >> 2, c]); }
  kids.sort((a, b) => mortonKey(a[0], a[1], a[2], 1) < mortonKey(b[0], b[1], b[2], 1) ? -1 : 1);
  assert.deepEqual([...ch.list], kids.flat(), 'the tiles\' chunks');
  assert.deepEqual([...ch.first], kids.map(k => kids.findIndex(j => j[3] === k[3])), 'the tiles\' copies');
  assert.ok(ch.distinct < ch.total, 'the tiles\' chunks repeat');
  for (const [w, what] of quick ? [[blobs(5, 3), 'blobs D = 5'], [tiles(6), 'tiles D = 6']]
                                : [[blobs(5, 3), 'blobs D = 5'], [blobs(6, 9), 'blobs D = 6'], [blobs(7, 4), 'blobs D = 7'], [tiles(6), 'tiles D = 6'], [tiles(7), 'tiles D = 7'], [kit(), 'the D = 8 kit']])
    checkWorld(core, w, what, { quick });
}

test('the explorer\'s numbers against their oracles', () => suite(realCore));

test('an empty world, a full one, and the edges of the limits', () => {
  const none = dense(4, () => false), A = realCore.analyse(none.keys, none.root, 4);
  assert.equal(A.nodes, 0);
  assert.equal(realCore.cellsAt(A, none.keys, 0).total, 0);
  assert.equal(realCore.chunksAt(A, none.keys, 0).total, 0);
  assert.equal(realCore.rayCell(storeView({ keys: none.keys }), none.root, 4, 0, [-1, 2, 2], [1, 0, 0]), null);
  const full = dense(5, () => true), F = realCore.analyse(full.keys, full.root, 5);
  assert.deepEqual([...F.levelNodes], [1, 1, 1, 1, 1, 1], 'a solid world: one node a level');
  assert.equal(F.places[1], 2 ** 15, 'FULL is every voxel');
  assert.equal(realCore.cellsAt(F, full.keys, 0).shown, 32 ** 3 - 30 ** 3, 'a solid cube shows its shell');
  // The viewer's lod: the finest whose cells fit.
  assert.equal(realCore.viewLod(F), 0);
  assert.throws(() => realCore.cellsAt({ ...F, D: 10, levelCells: new Float64Array(11) }, full.keys, 0), /1024 cells across/);
});

/* ---- mutants: each must fail the quick suite ------------------------------------------ */
const MUTANTS = [
  ['z doesn\'t outrank y at one bit', 'if (hz >= hy && hz >= hx) return', 'if (hz > hy && hz >= hx) return'],
  ['y doesn\'t outrank x at one bit', 'if (hy >= hx) return ay < by;', 'if (hy > hx) return ay < by;'],
  ['the slot\'s z from y\'s bit', 'z = pz[id] + (o >> 2) * h;', 'z = pz[id] + (o >> 1 & 1) * h;'],
  ['places by parents, not paths', 'places[c] += places[id];', 'places[c] += 1;'],
  ['the last place, not the first', 'if (!places[c] || mortonLess(', 'if (!places[c] || true || mortonLess('],
  ['a parent counted per slot', 'if (!again){ parents[c]++; levelEdges[keys[at]]++; }', 'parents[c]++; levelEdges[keys[at]]++;'],
  ['refs only once a parent', '      refs[c]++;\n', '      if (!places[c]) refs[c]++;\n'],
  ['a voxel count misses the last octant', 'for (let o = 1; o <= 8; o++) v += voxels[keys[at + o]];', 'for (let o = 1; o < 8; o++) v += voxels[keys[at + o]];'],
  ['a level in id order', '.sort(byPlace);', ';'],
  ['a level\'s cells are its nodes', 'levelCells[k] += places[id];', 'levelCells[k] += 1;'],
  ['the range forgets the edges', 'if (n2 > budget.nodes || e2 > budget.edges) break;', 'if (n2 > budget.nodes) break;'],
  ['the range counts the wrong level\'s edges', 'e2 = edges + A.levelEdges[lo];', 'e2 = edges + A.levelEdges[lo - 1];'],
  ['a node over its corner', 'const half = k === 0 ? 0.5 : 2 ** (k - 1)', 'const half = k === 0 ? 0.5 : 0'],
  ['the grid doesn\'t turn back', 'col = row & 1 ? s - 1 - c : c;', 'col = c;'],
  ['an edge a slot', 'if (first >= 0) continue;', ''],
  ['the slots miss the last octant', 'for (let j = o + 1; j < 8; j++) if (keys[at + j] === c) s++;', 'for (let j = o + 1; j < 7; j++) if (keys[at + j] === c) s++;'],
  ['descendants only half way', 'for (let o = 0; o < 8; o++){ const c = keys[a + o]; if (c !== EMPTY) flags[c] |= 16; }', 'for (let o = 0; o < 4; o++){ const c = keys[a + o]; if (c !== EMPTY) flags[c] |= 16; }'],
  ['ancestors only the parents', 'else if (c !== EMPTY && flags[c] & 8) anc = true;', 'else if (false) anc = true;'],
  ['places only under the parents', 'if (c === target || anc[c]){ anc[id] = 1; break; }', 'if (c === target){ anc[id] = 1; break; }'],
  ['places backwards', 'for (let o = 0; o < 8 && n < max; o++){', 'for (let o = 7; o >= 0 && n < max; o--){'],
  ['the surface misses −z', 'has(x, y, z + 1) && has(x, y, z - 1)) continue;', 'has(x, y, z + 1)) continue;'],
  ['outside the world is solid', 'if (x < 0 || y < 0 || z < 0 || x >= s || y >= s || z >= s) return false;', 'if (x < 0 || y < 0 || z < 0 || x >= s || y >= s || z >= s) return true;'],
  ['the path\'s y and z swapped', 'id = childAt(keys, id, (X >> b & 1) | (Y >> b & 1) << 1 | (Z >> b & 1) << 2);', 'id = childAt(keys, id, (X >> b & 1) | (Z >> b & 1) << 1 | (Y >> b & 1) << 2);'],
  ['the ray never steps in z first', 'const a = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : (next[1] < next[2] ? 1 : 2);', 'const a = next[0] < next[1] ? 0 : (next[1] < next[2] ? 1 : 2);'],
  ['the ray starts at its origin', 'const c = [0, 1, 2].map(a => Math.min(s - 1, Math.max(0, Math.floor(o[a] + d[a] * t0))));', 'const c = [0, 1, 2].map(a => Math.min(s - 1, Math.max(0, Math.floor(o[a]))));'],
  ['every chunk its own', 'else first[i] = f;', 'else first[i] = i;'],
  ['chunks a level low', 'L = Math.min(D, lod + CHUNK_LEVELS)', 'L = Math.min(D, lod + CHUNK_LEVELS - 1)'],
];
test('mutants of explore-core.js are caught', async () => {
  const src = readFileSync(CORE, 'utf8'), escaped = [];
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      const n = src.split(from).length - 1;
      assert.equal(n, 1, `mutant "${name}": its text occurs ${n} times in explore-core.js, not once`);
      const path = fileURLToPath(new URL(`../explore/mutant-explore-${k}.js`, import.meta.url));
      writeFileSync(path, src.replace(from, to));
      let caught = false;
      try { suite(await import(`${path}?k=${k}`), true); } catch { caught = true; }
      if (!caught) escaped.push(name);
    }
  } finally {
    for (let k = 0; k < MUTANTS.length; k++) rmSync(fileURLToPath(new URL(`../explore/mutant-explore-${k}.js`, import.meta.url)), { force: true });
  }
  assert.deepEqual(escaped, [], `mutants not caught: ${escaped.join('; ')}`);
});
