/* The one log for blocks and drops and its follower (log-core.js's
   createOneLog, createOneTable and replayLog; docs/onelog-plan.md step 1).

   Held to things that compute it their own way:

   - **Blocks only is the block log**, op for op: edit-core's createEditLog
     fed the same places, breaks, undos and redos in the same store gives the
     same nulls, paint, roots, counts and epochs, and the follower's colours
     equal editedField over a block table synced from the old log's deltas.
   - **Drops only is the scene log**: createSceneLog's nulls, paint, roots and
     placements, and the follower's colours equal createSceneTable's field.
   - **Mixed histories against a dense twin** (D = 7): the twin applies each
     op to a byte grid (fill a block, clear a block, stamp a turned and scaled
     child made by scatter-core's rotateOcc) and keeps, for every voxel, the
     op that last made it solid. It predicts which ops are ops (a block that
     changes a voxel, a drop with a voxel in the world), every root is the
     twin's grid by id (fromDense), and every voxel an op coloured has the
     twin's colour at lod 0, through undo and redo. Coarse cells (levels 1–3)
     against the plan's stated rule, written here as a loop over the live ops,
     latest first: a place whose block holds the cell's centre, or a drop
     whose stamp has a voxel in the cell. A child's colour is found as
     scene-field.test.js's oracle finds it (the turn inverted by probing
     rotateOcc, doubled-integer arithmetic for the cell, baked means by
     baked-worlds.js's pyramid), with nothing of sceneField's.
   - **The follower** is fed structuredClone'd deltas at random moments, as a
     tailer sends them; the epoch's mixed trap (undo a drop, then place a
     block: the same count) must rebuild it. Gaps throw.
   - **replayLog** gives the log's root in its store, and the twin's shape in
     a fresh one.
   - **Refusals**: a storeView, a second store (either kind first), a bad
     colour, a lying skin.
   - **A drop in steps** (2026-11-24): `dropSteps` run by hand, scene-core's
     steps at level 1, is `drop` (root, paint, the log after it), and a drop
     with no voxel in the world is null either way; an op, an undo, or an
     undo and a redo between its steps make its last step throw, and leave
     the log as those ops left it.

   Then mutants of log-core.js's text, and of the two lines scene-core.js
   and edit-core.js gained for it (the scene-core.test.js way: one replaced
   string each, written to a numbered temp file with its imports rewritten,
   run through the suites, cheapest first, which must throw). A mutant whose
   text no longer occurs exactly once fails here, so change it with the code. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as core from '../log-core.js';
import { createStore, createCounts, storeView, EMPTY } from '../dag-core.js';
import { createEditLog, createBlockTable, editedField, BREAK, PALETTE } from '../edit-core.js';
import { createSceneLog, createSceneTable, prepared, importWorld, STEPS } from '../scene-core.js';
import { rotateOcc, PROPER } from '../scatter-core.js';
import { rgb8 } from '../attr-core.js';
import { colourOf } from '../colours.js';
import { SHAPES, fieldOf as shapeField } from '../experiments/shapes.mjs';
import { solidBaked, pyramid, oracleMean, mulberry } from './baked-worlds.js';

const D = 7, N = 2 ** D;
// The parent's colour, of this file's own, with the level folded in so a
// field asked at the wrong level shows.
const base = (x, y, z, l = 0) => rgb8(x * 1.9, y * 1.9, 200 - z * 1.5 + 13 * l);

/* Three children (their stores are never written to): baked, named, none. */
let KIDS = null;
function kids(){
  if (KIDS) return KIDS;
  const b = solidBaked(5, 3), n = solidBaked(5, 17), p = solidBaked(4, 29);
  const named = { kind: 'shape', name: 'torus', D: 5 };
  return KIDS = [
    { store: b.store, root: b.root, D: 5, skin: b.skin, colour: { kind: 'baked', skin: b.skin, words: b.words }, occ: b.shape, src: b, pyr: pyramid(b.skinOcc, b.at, 5) },
    { store: n.store, root: n.root, D: 5, colour: named, occ: n.shape, field: colourOf(named) },
    { store: p.store, root: p.root, D: 4, colour: null, occ: p.shape },
  ];
}
const ball = () => {
  const store = createStore();
  return { store, root: store.fromField(D, shapeField(SHAPES.find(s => s.name === 'sphere'), D)).root };
};
const fieldOf = store => (desc, Dc) => colourOf(desc, { store, counts: createCounts(store), D: Dc });

/* A random drop, as scene-log.test.js's at D = 7: mostly inside, some hanging
   off an edge, a few missing the world. */
function randomDrop(rand){
  const K = kids(), r = rand(), world = r < 0.45 ? K[0] : r < 0.75 ? K[1] : K[2];
  const scale = [-1, 0, 0, 1][Math.floor(rand() * 4)], side = 2 ** (world.D + scale);
  const turn = rand() < 0.9 ? PROPER[Math.floor(rand() * 24)] : Math.floor(rand() * 48);
  const how = rand(), at = [0, 0, 0];
  for (let i = 0; i < 3; i++){
    at[i] = how < 0.6 ? Math.floor(rand() * (N - side + 1))
          : how < 0.93 ? Math.floor(rand() * (N + side - 1)) - side + 1
          : (i === 0 ? (rand() < 0.5 ? -side - Math.floor(rand() * 9) : N + Math.floor(rand() * 9)) : Math.floor(rand() * N));
  }
  return { world, at, turn, scale };
}
/* A random block: levels 0–3, often inside a live drop's box (so blocks and
   drops overlap, which is the point), else anywhere. Places take a palette
   colour; a third are breaks. */
function randomBlock(rand, live){
  const level = Math.floor(rand() * 4), s = 2 ** level, drops = live.filter(o => o.kind === 'drop');
  let p;
  if (drops.length && rand() < 0.75){
    const d = drops[Math.floor(rand() * drops.length)], side = 2 ** (d.world.D + d.scale);
    p = d.at.map(v => Math.min(N - 1, Math.max(0, v + Math.floor(rand() * side))));
  } else p = [0, 1, 2].map(() => Math.floor(rand() * N));
  const target = { level, X: p[0] >> level, Y: p[1] >> level, Z: p[2] >> level };
  return { kind: 'block', ...target, colour: rand() < 0.33 ? BREAK : PALETTE[Math.floor(rand() * PALETTE.length)] };
}
const placementOf = d => ({ world: d.world, at: d.at, turn: d.turn, scale: d.scale });
// Apply op `o` to a log; null or { paint }.
const apply = (log, store, o) => o.kind === 'drop' ? log.drop(store, D, placementOf(o))
  : o.colour === BREAK ? log.erase(store, D, o) : log.place(store, D, o, o.colour);

/* A list kept by this file: ops pushed, undone and redone on stacks of its own. */
function ownList(){
  const live = [], redo = [];
  return { live, push(o){ live.push(o); redo.length = 0; }, undo(){ redo.push(live.pop()); }, redo(){ live.push(redo.pop()); } };
}
// A follower that takes deltas as stream-core's tailer does: by epoch, count and worlds.
function follower(M, store){
  let e = 0, s = 0, w = 0, deltas = 0;
  const table = M.createOneTable(store, fieldOf(store));
  return {
    table,
    take(log){
      if (log.epoch === e && log.count === s && log.worldCount === w) return;
      const d = log.delta(e, s, w);
      e = d.epoch; s = d.count; w += d.worlds.length; deltas++;
      table.sync(structuredClone(d));
    },
    get deltas(){ return deltas; },
  };
}
const sameOp = (got, o, what) => {
  if (o.kind === 'drop'){
    assert.equal(got.kind, 'drop', what);
    assert.ok(got.world === o.world, `${what}: the world`);
    assert.deepEqual([got.at, got.turn, got.scale], [o.at, o.turn, o.scale], what);
  } else assert.deepEqual(got, { kind: 'block', level: o.level, X: o.X, Y: o.Y, Z: o.Z, colour: o.colour }, what);
};

/* ---- the dense twin -------------------------------------------------------------- */
const stampMemo = new Map();
function stampOf(o){
  const k = o.world, key = `${kids().indexOf(k)}|${o.turn}|${o.scale}`;
  if (stampMemo.has(key)) return stampMemo.get(key);
  const s = o.scale;
  let R = 2 ** k.D, c = rotateOcc(k.occ, R, o.turn);
  if (s > 0){
    const R2 = R << s, c2 = new Uint8Array(R2 ** 3);
    for (let z = 0; z < R2; z++) for (let y = 0; y < R2; y++) for (let x = 0; x < R2; x++) c2[x + R2 * (y + R2 * z)] = c[(x >> s) + R * ((y >> s) + R * (z >> s))];
    c = c2; R = R2;
  } else if (s < 0){
    const t = -s, R2 = R >> t, c2 = new Uint8Array(R2 ** 3);
    for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) if (c[x + R * (y + R * z)]) c2[(x >> t) + R2 * ((y >> t) + R2 * (z >> t))] = 1;
    c = c2; R = R2;
  }
  // The bounds [lo, hi) of its solid voxels, null if it has none.
  let lo = null, hi = null;
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
    if (!c[x + R * (y + R * z)]) continue;
    if (!lo){ lo = [x, y, z]; hi = [x + 1, y + 1, z + 1]; continue; }
    lo = [Math.min(lo[0], x), Math.min(lo[1], y), Math.min(lo[2], z)];
    hi = [Math.max(hi[0], x + 1), Math.max(hi[1], y + 1), Math.max(hi[2], z + 1)];
  }
  const out = { occ: c, R, lo, hi };
  stampMemo.set(key, out);
  return out;
}
// placed cell index → source cell index on an n³ grid, read off rotateOcc by probes.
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
// A drop's colour for the level-l parent cell with corner C.
function dropColour(o, C, l){
  const k = o.world, side = 2 ** l, ctr = C.map(v => v + side / 2);
  if (!k.colour) return base(...ctr, l);
  const lc = Math.min(k.D, Math.max(0, l - o.scale)), n = 2 ** (k.D - lc);
  const K = C.map((v, j) => Math.min(n - 1, Math.max(0, Math.floor((2 * (v - o.at[j]) + side) / 2 ** (o.scale + 1 + lc)))));
  const si = inverseTurn(n, o.turn)[K[0] + n * (K[1] + n * K[2])], X = si % n, Y = Math.floor(si / n) % n, Z = Math.floor(si / (n * n));
  if (k.field) return k.field((X + 0.5) * 2 ** lc, (Y + 0.5) * 2 ** lc, (Z + 0.5) * 2 ** lc, lc);
  const [r, g, b] = oracleMean(k.src.skinOcc, k.src.at, k.pyr, k.D, 6, lc, X, Y, Z);
  return rgb8(r, g, b);
}
let BALL = null;
function ballOcc(store, root){
  if (BALL) return BALL;
  const occ = new Uint8Array(N ** 3);
  const walk = (id, k, x, y, z) => {
    if (id === EMPTY) return;
    if (k === 0){ occ[x + N * (y + N * z)] = 1; return; }
    const h = 2 ** (k - 1);
    for (let o = 0; o < 8; o++) walk(store.child(id, o), k - 1, x + (o & 1) * h, y + (o >> 1 & 1) * h, z + (o >> 2) * h);
  };
  walk(root, D, 0, 0, 0);
  return BALL = occ;
}
function twin(store, root){
  const occ = ballOcc(store, root).slice(), owner = new Int32Array(N ** 3).fill(-1);
  /* Apply op o as op number seq. Returns whether it is an op; the grid is
     touched only if it is. */
  function step(o, seq){
    if (o.kind === 'block'){
      const s = 2 ** o.level, lo = [o.X * s, o.Y * s, o.Z * s], fill = o.colour !== BREAK;
      let changes = false;
      for (let z = lo[2]; z < lo[2] + s && !changes; z++) for (let y = lo[1]; y < lo[1] + s && !changes; y++) for (let x = lo[0]; x < lo[0] + s; x++)
        if (occ[x + N * (y + N * z)] !== (fill ? 1 : 0)){ changes = true; break; }
      if (!changes) return false;
      for (let z = lo[2]; z < lo[2] + s; z++) for (let y = lo[1]; y < lo[1] + s; y++) for (let x = lo[0]; x < lo[0] + s; x++){
        const v = x + N * (y + N * z);
        occ[v] = fill ? 1 : 0;
        if (fill) owner[v] = seq;
      }
      return true;
    }
    /* A drop is an op if its stamp's bounds meet the world: the scene log's
       rule, which is bounds (its paint), not voxels, so a ball hanging off
       an edge with only an empty corner of its box inside is still an op.
       It stamps nothing then, harmlessly. */
    const st = stampOf(o), R = st.R;
    if (!st.lo || st.lo.some((v, i) => v + o.at[i] >= N) || st.hi.some((v, i) => v + o.at[i] <= 0)) return false;
    for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
      if (!st.occ[x + R * (y + R * z)]) continue;
      const X = x + o.at[0], Y = y + o.at[1], Z = z + o.at[2];
      if (X < 0 || Y < 0 || Z < 0 || X >= N || Y >= N || Z >= N) continue;
      const v = X + N * (Y + N * Z);
      occ[v] = 1; owner[v] = seq;
    }
    return true;
  }
  // The lod-0 colour of voxel v, from its owner.
  function voxel(live, x, y, z){
    const s = owner[x + N * (y + N * z)];
    if (s < 0) return base(x + 0.5, y + 0.5, z + 0.5, 0);
    const o = live[s];
    return o.kind === 'block' ? o.colour : dropColour(o, [x, y, z], 0);
  }
  // The plan's coarse rule, written as a loop over the live ops, latest first.
  function coarse(live, C, l){
    const side = 2 ** l, ctr = C.map(v => v + side / 2);
    for (let s = live.length - 1; s >= 0; s--){
      const o = live[s];
      if (o.kind === 'block'){
        if (o.colour === BREAK) continue;
        const b = 2 ** o.level;
        if (ctr[0] >= o.X * b && ctr[0] < (o.X + 1) * b && ctr[1] >= o.Y * b && ctr[1] < (o.Y + 1) * b && ctr[2] >= o.Z * b && ctr[2] < (o.Z + 1) * b) return o.colour;
        continue;
      }
      const st = stampOf(o), R = st.R;
      const a = C.map((v, j) => Math.max(v, o.at[j])), e = C.map((v, j) => Math.min(v + side, o.at[j] + R));
      let hit = false;
      for (let z = a[2]; z < e[2] && !hit; z++) for (let y = a[1]; y < e[1] && !hit; y++) for (let x = a[0]; x < e[0] && !hit; x++)
        if (st.occ[(x - o.at[0]) + R * ((y - o.at[1]) + R * (z - o.at[2]))]) hit = true;
      if (hit) return dropColour(o, C, l);
    }
    return base(...ctr, l);
  }
  function rebuild(live){
    occ.set(ballOcc(store, root)); owner.fill(-1);
    live.forEach((o, s) => { if (!step(o, s)) throw new Error(`the twin: live op ${s} changes nothing on replay`); });
  }
  return { occ, owner, step, voxel, coarse, rebuild };
}
const opBox = o => {
  if (o.kind === 'block'){ const s = 2 ** o.level; return { lo: [o.X * s, o.Y * s, o.Z * s], side: s }; }
  return { lo: o.at, side: 2 ** (o.world.D + o.scale) };
};
/* Every voxel some live op coloured, at lod 0, and coarse cells sampled in
   live ops' boxes at levels 1–3, against the twin. */
function checkColours(field, T, live, rand, label){
  let n = 0, owned = 0;
  for (let v = 0; v < N ** 3; v++){
    if (!T.occ[v] || T.owner[v] < 0) continue;
    const x = v % N, y = (v / N | 0) % N, z = v / (N * N) | 0;
    const want = T.voxel(live, x, y, z), got = field(x + 0.5, y + 0.5, z + 0.5, 0);
    if (got !== want) throw new Error(`${label}: voxel ${x},${y},${z} (op ${T.owner[v]}, a ${live[T.owner[v]].kind}) is ${got.toString(16)}, the twin's ${want.toString(16)}`);
    n++; owned++;
  }
  for (let i = 0; i < 2000; i++){
    const x = Math.floor(rand() * N), y = Math.floor(rand() * N), z = Math.floor(rand() * N), v = x + N * (y + N * z);
    if (!T.occ[v]) continue;
    const want = T.voxel(live, x, y, z), got = field(x + 0.5, y + 0.5, z + 0.5, 0);
    if (got !== want) throw new Error(`${label}: voxel ${x},${y},${z} is ${got.toString(16)}, the twin's ${want.toString(16)}`);
    n++;
  }
  let cells = 0;
  if (live.length) for (let i = 0; i < 1500; i++){
    const o = live[Math.floor(rand() * live.length)], b = opBox(o), l = 1 + Math.floor(rand() * 3), side = 2 ** l;
    const C = b.lo.map(v => Math.floor((v + Math.floor(rand() * (b.side + 2)) - 1) / side) * side);
    if (C.some(v => v < 0 || v + side > N)) continue;
    const ctr = C.map(v => v + side / 2), want = T.coarse(live, C, l), got = field(...ctr, l);
    if (got !== want) throw new Error(`${label}: level ${l} cell at ${C} is ${got.toString(16)}, the rule's ${want.toString(16)}`);
    cells++;
  }
  return { n, owned, cells };
}

/* ---- the suites, run on the core and on every mutant ------------------------------ */
function suiteBlocks(M){
  const { store, root } = ball(), one = M.createOneLog(root), old = createEditLog(root), rand = mulberry(5);
  const f = follower(M, store), table = createBlockTable();
  let te = -1, ts = 0, ops = 0, nulls = 0, undos = 0;
  for (let step = 0; step < 220; step++){
    const r = rand();
    if (r < 0.12){
      const a = one.undo(), b = old.undo();
      assert.equal(!!a, !!b, `step ${step}: undo`);
      if (a){ assert.deepEqual(a.paint, b.paint, `step ${step}: undo's paint`); assert.equal(a.op.kind, 'block'); undos++; }
    } else if (r < 0.2){
      const a = one.redo(), b = old.redo();
      assert.equal(!!a, !!b, `step ${step}: redo`);
      if (a) assert.deepEqual(a.paint, b.paint, `step ${step}: redo's paint`);
    } else {
      const o = randomBlock(rand, []), a = apply(one, store, o);
      const b = o.colour === BREAK ? old.erase(store, D, o) : old.place(store, D, o, o.colour);
      assert.equal(!!a, !!b, `step ${step}: ${o.colour === BREAK ? 'break' : 'place'} at level ${o.level}`);
      if (a){ assert.deepEqual(a.paint, b.paint, `step ${step}: paint`); ops++; } else nulls++;
    }
    assert.equal(one.root, old.root, `step ${step}: root`);
    assert.deepEqual([one.count, one.epoch, one.canUndo, one.canRedo], [old.count, old.epoch, old.canUndo, old.canRedo], `step ${step}: count, epoch, stacks`);
    if (rand() < 0.3){
      f.take(one);
      const d = old.delta(te, ts); te = d.epoch; ts = d.count; table.sync(d);
      const mine = f.table.field(base), theirs = editedField(base, table);
      for (let i = 0; i < 300; i++){
        const l = Math.floor(rand() * 4), s = 2 ** l, c = [0, 1, 2].map(() => (Math.floor(rand() * N / s) + 0.5) * s);
        assert.equal(mine(...c, l), theirs(...c, l), `step ${step}: the colour at ${c}, level ${l}`);
      }
    }
  }
  assert.equal(one.placements().length, 0);
  assert.ok(ops > 80 && nulls > 10 && undos > 10, `${ops} ops, ${nulls} null, ${undos} undone`);
}

function suiteDrops(M){
  const { store, root } = ball(), one = M.createOneLog(root), old = createSceneLog(root), rand = mulberry(9);
  const f = follower(M, store), table = createSceneTable(store, fieldOf(store));
  let te = -1, ts = 0, tw = 0, ops = 0, nulls = 0;
  for (let step = 0; step < 60; step++){
    const r = rand();
    if (r < 0.15){
      const a = one.undo(), b = old.undo();
      assert.equal(!!a, !!b, `step ${step}: undo`);
      if (a) assert.deepEqual(a.paint, b.paint, `step ${step}: undo's paint`);
    } else if (r < 0.23){
      const a = one.redo(), b = old.redo();
      assert.equal(!!a, !!b, `step ${step}: redo`);
      if (a) assert.deepEqual(a.paint, b.paint, `step ${step}: redo's paint`);
    } else {
      const p = placementOf(randomDrop(rand)), a = one.drop(store, D, p), b = old.drop(store, D, p);
      assert.equal(!!a, !!b, `step ${step}: drop`);
      if (a){ assert.deepEqual(a.paint, b.paint, `step ${step}: paint`); ops++; } else nulls++;
    }
    assert.equal(one.root, old.root, `step ${step}: root`);
    assert.deepEqual([one.count, one.epoch, one.canUndo, one.canRedo, one.worldCount], [old.count, old.epoch, old.canUndo, old.canRedo, old.worldCount], `step ${step}: count, epoch, stacks, worlds`);
    const a = one.placements(), b = old.placements();
    assert.equal(a.length, b.length);
    a.forEach((p, i) => { assert.ok(p.world === b[i].world); assert.deepEqual([p.at, p.turn, p.scale], [b[i].at, b[i].turn, b[i].scale], `step ${step}: drop ${i}`); });
    if (rand() < 0.35){
      f.take(one);
      const d = old.delta(te, ts, tw); te = d.epoch; ts = d.count; tw += d.worlds.length; table.sync(structuredClone(d));
      const mine = f.table.field(base), theirs = table.field(base);
      for (const p of b){
        const side = 2 ** (p.world.D + p.scale);
        for (let i = 0; i < 25; i++){
          const l = Math.floor(rand() * 4), s = 2 ** l, c = p.at.map(v => (Math.floor((v + rand() * side) / s) + 0.5) * s);
          if (c.some(v => v < 0 || v >= N)) continue;
          assert.equal(mine(...c, l), theirs(...c, l), `step ${step}: the colour at ${c}, level ${l}`);
        }
      }
    }
  }
  assert.ok(ops > 25 && nulls > 0, `${ops} ops, ${nulls} null`);
}

function suiteMixed(M, { steps = 70, seed = 13 } = {}){
  const { store, root } = ball(), log = M.createOneLog(root), own = ownList(), rand = mulberry(seed);
  const T = twin(store, root), f = follower(M, store);
  let blocks = 0, drops = 0, nulls = 0, undos = 0, checks = 0, voxels = 0, cells = 0;
  const kinds = new Set();
  const check = label => {
    f.take(log);
    const c = checkColours(f.table.field(base), T, own.live, rand, label);
    checks++; voxels += c.n; cells += c.cells;
  };
  for (let step = 0; step < steps; step++){
    const r = rand();
    if (r < 0.13){
      const want = own.live[own.live.length - 1], u = log.undo();
      assert.equal(!!u, !!want, `step ${step}: undo`);
      if (u){ sameOp(u.op, want, `step ${step}: the op undo took back`); own.undo(); T.rebuild(own.live); undos++; }
    } else if (r < 0.2){
      const can = log.canRedo, u = log.redo();
      assert.equal(!!u, can, `step ${step}: redo`);
      if (u){ own.redo(); sameOp(u.op, own.live[own.live.length - 1], `step ${step}: the op redo put back`); T.rebuild(own.live); }
    } else {
      const o = rand() < 0.4 ? { kind: 'drop', ...randomDrop(rand) } : randomBlock(rand, own.live);
      const count = log.count, canRedo = log.canRedo, out = apply(log, store, o), is = T.step(o, own.live.length);
      assert.equal(!!out, is, `step ${step}: a ${o.kind}${o.kind === 'block' ? (o.colour === BREAK ? ' break' : ' place') : ''} ${is ? 'is' : 'isn\'t'} an op`);
      if (out){ own.push(o); o.kind === 'drop' ? drops++ : blocks++; kinds.add(o.kind === 'drop' ? 'drop' : o.colour === BREAK ? 'break' : 'place'); }
      else { nulls++; assert.deepEqual([log.count, log.canRedo], [count, canRedo], `step ${step}: a null op moved the stack`); }
    }
    assert.equal(log.count, own.live.length, `step ${step}: count`);
    assert.equal(log.root, store.fromDense(T.occ, N).root, `step ${step}: the root isn't the twin's grid`);
    if (own.live.length) sameOp(log.last(), own.live[own.live.length - 1], `step ${step}: last()`);
    else assert.equal(log.last(), null);
    if (rand() < 0.25) f.take(log);
    if (step % 10 === 9) check(`step ${step}`);
  }
  check('the end');
  // Replay, in the log's store and in a fresh one.
  assert.equal(M.replayLog(store, D, root, log.ops(), log.worlds()), log.root, 'replayLog in the log\'s store');
  const fresh = ball();
  assert.equal(M.replayLog(fresh.store, D, fresh.root, log.ops(), log.worlds()), fresh.store.fromDense(T.occ, N).root, 'replayLog in a fresh store');
  return { blocks, drops, nulls, undos, checks, voxels, cells, kinds, deltas: f.deltas };
}

function suiteRules(M){
  const { store, root } = ball(), log = M.createOneLog(root), K = kids();
  const fresh = () => M.createOneTable(store, fieldOf(store));
  assert.ok(log.drop(store, D, { world: K[0], at: [40, 40, 40], turn: PROPER[3], scale: 0 }));
  assert.ok(log.place(store, D, { level: 2, X: 2, Y: 2, Z: 2 }, PALETTE[1]));     // in the air at the corner
  assert.ok(log.drop(store, D, { world: K[1], at: [60, 30, 20], turn: PROPER[4], scale: 0 }));
  const t = fresh(), a = log.delta(0, 0, 0);
  t.sync(a);
  assert.deepEqual([t.seen, t.worldCount, t.list.length, t.places], [3, 2, 2, 1]);
  assert.deepEqual(t.list.map(e => e.seq), [0, 2], 'drops numbered by op');
  assert.ok(log.erase(store, D, { level: 1, X: 25, Y: 25, Z: 25 }) || log.place(store, D, { level: 1, X: 25, Y: 25, Z: 25 }, PALETTE[2]));
  const b = log.delta(0, 3, 2);
  assert.deepEqual([b.from, b.count, b.worlds.length], [3, 4, 0]);
  assert.ok(log.drop(store, D, { world: K[2], at: [90, 10, 70], turn: 0, scale: 0 }));
  const c = log.delta(0, 4, 2);
  assert.equal(c.worlds.length, 1);
  assert.throws(() => fresh().sync(c), /worlds, the delta starts at 2/, 'a world list with a gap');
  assert.throws(() => t.sync(c), /this table has 3 ops, the delta starts at 4/, 'a lost delta');
  t.sync(b); t.sync(c);
  assert.equal(t.seen, 5);
  // The mixed trap: undo a drop, place a block. The same count, a new op on the end.
  const want = log.last(), u = log.undo();
  sameOp(u.op, { kind: 'drop', world: want.world, at: want.at, turn: want.turn, scale: want.scale }, 'undo hands back the drop');
  assert.ok(log.place(store, D, { level: 0, X: 1, Y: 1, Z: 1 }, PALETTE[5]));
  assert.equal(log.count, 5);
  const d = log.delta(0, 5, 3);
  assert.deepEqual([d.epoch, d.from, d.count, d.worldsFrom, d.worlds.length], [1, 0, 5, 3, 0]);
  assert.throws(() => t.sync({ ...d, from: 1, ops: d.ops.slice(8) }), /a new epoch has to start at op 0/);
  t.sync(d);
  assert.deepEqual([t.list.length, t.places, t.epoch], [2, 2 + (b.ops[5] !== BREAK ? 1 : 0), 1], 'the follower rebuilt');
  assert.equal(t.field(base)(1.5, 1.5, 1.5, 0), PALETTE[5], 'the new block\'s colour');
  // A drop naming a world nobody sent, and an op of no kind.
  const bad = log.delta(-1, 0, 3);
  bad.ops = bad.ops.slice(); bad.ops[1] = 9;
  assert.throws(() => fresh().sync({ ...bad, worldsFrom: 0, worlds: log.delta(-1, 0, 0).worlds }), /drops world 9/);
  bad.ops[0] = 7;
  assert.throws(() => fresh().sync({ ...bad, worldsFrom: 0, worlds: log.delta(-1, 0, 0).worlds }), /kind 7/);
  assert.throws(() => M.replayLog(store, D, root, bad.ops, log.worlds()), /kind 7/);
  /* Numbered by the log, not the delta: three blocks in one delta, then a
     colourless drop over the last in a delta of its own. Its voxels inside
     the block are the base's colour (the drop is later), whatever number
     the drop's place in its delta would give it. */
  {
    const g = M.createOneLog(root), t2 = fresh();
    assert.ok(g.place(store, D, { level: 0, X: 0, Y: 0, Z: 127 }, PALETTE[0]));
    assert.ok(g.place(store, D, { level: 0, X: 127, Y: 0, Z: 0 }, PALETTE[0]));
    assert.ok(g.place(store, D, { level: 4, X: 0, Y: 0, Z: 0 }, PALETTE[3]));
    t2.sync(g.delta(0, 0, 0));
    assert.ok(g.drop(store, D, { world: K[2], at: [0, 0, 0], turn: 0, scale: 0 }));
    t2.sync(g.delta(0, 3, 0));
    const i = K[2].occ.indexOf(1), v = [i % 16, (i >> 4) % 16, i >> 8].map(q => q + 0.5), out = [0.5, 0.5, 15.5];
    assert.notEqual(base(...v, 0), PALETTE[3]);
    assert.equal(t2.field(base)(...v, 0), base(...v, 0), 'a drop in a later delta over an earlier block');
    if (!K[2].occ[15 * 256]) assert.equal(t2.field(base)(...out, 0), PALETTE[3], 'the block where the drop is empty');
  }
  // And the other way: a drop, then a block over part of it in a later delta.
  {
    const h = M.createOneLog(root), t3 = fresh();
    assert.ok(h.drop(store, D, { world: K[2], at: [0, 0, 0], turn: 0, scale: 0 }));
    t3.sync(h.delta(0, 0, 0));
    assert.ok(h.place(store, D, { level: 3, X: 0, Y: 0, Z: 0 }, PALETTE[6]), 'the block fills some of [0, 8)³');
    t3.sync(h.delta(0, 1, 1));
    let i = -1;
    for (let j = 0; j < 4096 && i < 0; j++) if (K[2].occ[j] && j % 16 < 8 && (j >> 4) % 16 < 8 && j >> 8 < 8) i = j;
    assert.ok(i >= 0, 'the drop has a voxel in [0, 8)³');
    assert.equal(t3.field(base)(i % 16 + 0.5, (i >> 4) % 16 + 0.5, (i >> 8) + 0.5, 0), PALETTE[6], 'a block in a later delta over an earlier drop');
  }
  // Every op undone: the follower's field is the base itself.
  while (log.undo());
  const e = fresh();
  e.sync(log.delta(-1, 0, 0));
  assert.equal(e.field(base), base);
}

function suiteRefusals(M){
  const { store, root } = ball(), K = kids(), view = storeView(store.snapshot());
  assert.throws(() => M.createOneLog(root).drop(view, D, { world: K[0], at: [0, 0, 0] }), /must intern/);
  assert.throws(() => M.createOneLog(root).place(view, D, { level: 0, X: 0, Y: 0, Z: 0 }, 0), /must intern/);
  const other = ball();
  const a = M.createOneLog(root);
  assert.ok(a.drop(store, D, { world: K[1], at: [30, 30, 30], turn: 0, scale: 0 }));
  assert.throws(() => a.place(other.store, D, { level: 0, X: 0, Y: 0, Z: 0 }, 0), /one parent store a log/);
  const b = M.createOneLog(root);
  assert.ok(b.place(store, D, { level: 0, X: 0, Y: 0, Z: 0 }, 0));
  assert.throws(() => b.drop(other.store, D, { world: K[1], at: [30, 30, 30] }), /one parent store a log/);
  assert.throws(() => b.place(store, D, { level: 0, X: 1, Y: 0, Z: 0 }, -1), /colour/);
  assert.throws(() => b.place(store, D, { level: 0, X: 1, Y: 0, Z: 0 }, 0x1000000), /colour/);
  const liar = { ...K[0], colour: { ...K[0].colour, skin: K[0].root } };
  assert.throws(() => b.drop(store, D, { world: liar, at: [0, 0, 0] }), /skin/);
  assert.throws(() => b.drop(store, D, { world: K[0], at: [0, 0, 0], scale: 3 }), /larger than its parent/);
  assert.deepEqual([a.count, b.count], [1, 1], 'a refused op left something in a log');
  assert.throws(() => b.opAt(1), /no op 1/);
}

function suiteSteps(M){
  const K = kids(), saved = { ...STEPS }, ps = [{ world: K[0], at: [40, 9, 51], turn: PROPER[6], scale: 1 }, { world: K[1], at: [3, 70, 20], turn: PROPER[13], scale: 0 }];
  const run = g => { let r, n = 0; while (!(r = g.next()).done) n++; return { value: r.value, n }; };
  try {
    STEPS.level = 1; STEPS.slice = 5;
    const one = ball(), two = ball(), a = M.createOneLog(one.root), b = M.createOneLog(two.root);
    for (const p of ps){
      const want = a.drop(one.store, D, p), got = run(b.dropSteps(two.store, D, p));
      assert.ok(got.n > 20, `a drop in ${got.n} steps`);
      assert.deepEqual(got.value, want, 'a drop in steps paints as a drop');
      assert.equal(b.root, a.root, 'a drop in steps is the drop');
    }
    assert.equal(run(b.dropSteps(two.store, D, { world: K[2], at: [N + 40, 0, 0], turn: 0, scale: 0 })).value, null, 'off the world is null in steps too');
    assert.equal(b.count, 2);
    // The log moving between the steps: an op, an undo, an undo and a redo.
    const moves = [['a block', l => l.place(two.store, D, { level: 1, X: 3, Y: 3, Z: 3 }, 0x203040), 3], ['an undo', l => l.undo(), 1], ['an undo and a redo', l => { l.undo(); l.redo(); }, 2]];
    for (const [name, move, count] of moves){
      const l = M.createOneLog(two.root);
      l.drop(two.store, D, ps[1]); l.drop(two.store, D, ps[0]);
      const g = l.dropSteps(two.store, D, { world: K[0], at: [70, 30, 2], turn: PROPER[2], scale: 0 });
      for (let i = 0; i < 5; i++) assert.equal(g.next().done, false);
      move(l);
      assert.throws(() => run(g), /log moved/, `${name} between a drop's steps`);
      assert.equal(l.count, count, `${name}: the log as it left it`);
    }
  } finally { Object.assign(STEPS, saved); }
}

// Cheapest first, so a mutant is caught as soon as it can be.
const SUITES = { steps: suiteSteps, rules: suiteRules, refusals: suiteRefusals, blocks: suiteBlocks, drops: suiteDrops, mixed: M => suiteMixed(M, { steps: 40 }) };
test('blocks only: the block log\'s nulls, paint, roots, epochs and colours, op for op', () => suiteBlocks(core));
test('drops only: the scene log\'s nulls, paint, roots, placements and colours', () => suiteDrops(core));
test('mixed histories against a dense twin: ops, roots, colours at lod 0 and the coarse rule, replay', t => {
  for (const seed of [13, 31]){
    const s = suiteMixed(core, { seed });
    t.diagnostic(`seed ${seed}: ${s.blocks} blocks, ${s.drops} drops, ${s.nulls} null, ${s.undos} undone; ${s.checks} checks, ${s.voxels} voxels, ${s.cells} coarse cells; ${s.deltas} deltas`);
    assert.ok(s.blocks > 15 && s.drops > 10 && s.nulls > 3 && s.undos > 3 && s.kinds.size === 3, JSON.stringify({ ...s, kinds: [...s.kinds] }));
    assert.ok(s.voxels > 50000 && s.cells > 3000, `${s.voxels} voxels, ${s.cells} cells`);
  }
});
test('the follower\'s rules: gaps throw, the mixed epoch trap rebuilds, worlds never start over', () => suiteRules(core));
test('refusals: a storeView, a second store either way, a bad colour, a lying skin', () => suiteRefusals(core));
test('a drop in steps is the drop, and refuses a log that moved between its steps', () => suiteSteps(core));

/* Each mutant: [file, name, the text, what replaces it]. */
const MUTANTS = [
  ['log', 'undo: no new epoch', 'undo(){ if (!n) return null; n--; epoch++;', 'undo(){ if (!n) return null; n--;'],
  ['log', 'undo: the wrong paint', 'return { paint: paints[n], op: opAt(n) }', 'return { paint: paints[n + 1] ?? [], op: opAt(n) }'],
  ['log', 'redo: the wrong paint', 'n++; return { paint: paints[n - 1],', 'n++; return { paint: paints[n] ?? [],'],
  ['log', 'block: a no-op is an op', 'if (out === root) return null;', ''],
  ['log', 'block: a break paints its block', 'const paint = colour === BREAK ? [] : [{ level, X, Y, Z }];', 'const paint = [{ level, X, Y, Z }];'],
  ['log', 'drop: off the world is an op', 'if (!paint.length) return null;', ''],
  ['log', 'drop: on the first root', 'bakeSteps(store, roots[n], D, [p])', 'bakeSteps(store, roots[0], D, [p])'],
  ['log', 'steps: the log moving unnoticed', 'if (n !== was[0] || top !== was[1] || epoch !== was[2]) throw', 'if (false) throw'],
  ['log', 'steps: an undo and a redo unnoticed', 'top !== was[1] || epoch !== was[2]) throw', 'top !== was[1]) throw'],
  ['log', 'guard: a second store let in', 'if (parent && store !== parent) throw', 'if (false) throw'],
  ['log', 'delta: by count alone', 'const from = seenEpoch === epoch ? seen : 0;', 'const from = seen;'],
  ['log', 'delta: every world every time', 'worlds: worlds.slice(seenWorlds).map(', 'worlds: worlds.slice(0).map('],
  ['log', 'register: a world a drop', 'if (i !== undefined) return i;', 'if (false) return i;'],
  ['log', 'register: the skin left in the child\'s ids', 'colour = { ...colour, skin: importWorld(store, world).skin };', 'colour = { ...colour };'],
  ['log', 'last: the first op', 'last: () => n ? opAt(n - 1) : null,', 'last: () => n ? opAt(0) : null,'],
  ['log', 'placements: blocks among them', 'if (ops[i * LOG_WORDS] === DROP){', 'if (true){'],
  ['log', 'replay: blocks always placed', 'ops[j + 4], ops[j + 5] === BREAK ? EMPTY : store.solid(l));', 'ops[j + 4], store.solid(l));'],
  ['log', 'table: a new epoch keeps its blocks', 'list = []; blocks = createBlockTable(); places = 0; epoch = e;', 'list = []; places = 0; epoch = e;'],
  ['log', 'table: a new epoch keeps its drops', 'list = []; blocks = createBlockTable();', 'blocks = createBlockTable();'],
  ['log', 'table: a gap let through', '} else if (from !== seen) throw new Error(`one table:', '} else if (false) throw new Error(`one table:'],
  ['log', 'table: breaks in the table', 'if (ops[j + 5] !== BREAK){ blocks.add(', 'if (true){ blocks.add('],
  ['log', 'table: drops numbered from the delta', 'colour: w.colour, seq: s });', 'colour: w.colour, seq: s - from });'],
  ['log', 'table: places numbered from the delta', 'ops[j + 5], s); places++;', 'ops[j + 5], s - from); places++;'],
  ['log', 'table: no blocks in the field', 'field: base => sceneField(store, base, list, places ? blocks : null),', 'field: base => sceneField(store, base, list, null),'],
  ['scene', 'field: the block always wins', 'if (c.seq < after) break;', 'if (after >= 0) break;'],
  ['scene', 'field: drops always win', 'if (c.seq < after) break;', ''],
  ['scene', 'field: a block no drop covers ignored', 'return block >= 0 ? OWN_BLOCK : OWN_BASE;', 'return OWN_BASE;'],
  ['edit', 'lookup: the seq of no block', 'hit = best;\n      return colour;\n    },\n    /* The colour of the latest', 'hit = 0;\n      return colour;\n    },\n    /* The colour of the latest'],
];
test('every mutant of the one log, its follower and their field is caught', async t => {
  const FILES = { log: 'log-core.js', scene: 'scene-core.js', edit: 'edit-core.js' };
  const src = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')]));
  const href = f => pathToFileURL(new URL(`../${f}`, import.meta.url).pathname).href;
  const dir = mkdtempSync(join(tmpdir(), 'one-log-mutants-'));
  try {
    for (const [k, [which, name, from, to]] of MUTANTS.entries()){
      assert.equal(src[which].split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${FILES[which]}`);
      // The mutated file, and (for scene-core or edit-core) a log-core that imports it.
      const mutant = join(dir, `${k}-${which}.mjs`);
      writeFileSync(mutant, src[which].replace(from, to).replace(/from '\.\/([a-z-]+\.js)'/g, (_, f) => `from '${href(f)}'`));
      let entry = mutant;
      if (which !== 'log'){
        entry = join(dir, `${k}-log.mjs`);
        writeFileSync(entry, src.log.replace(/from '\.\/([a-z-]+\.js)'/g, (_, f) => `from '${f === FILES[which] ? pathToFileURL(mutant).href : href(f)}'`));
      }
      const M = await import(pathToFileURL(entry).href);
      let caught = null;
      for (const [suite, run] of Object.entries(SUITES)){
        try { run(M); } catch (e){ caught = `${suite}: ${e.message.split('\n')[0]}`; break; }
      }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
