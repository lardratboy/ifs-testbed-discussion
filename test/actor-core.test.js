/* The actors' pure core (actor-core.js) against plain answers. The oracle of
   experiments/actor-sketch.mjs §a, promoted with the core.

   - Every move against a dense grid of prefix sums, with its own box
     arithmetic (division and ceil, not the core's >> and − 1): the swept box
     was clear, a move cut short would have hit with 1/256 more, the box at
     rest is clear, and every cached room is an aligned, empty cube holding the
     actor's box. On four worlds at D = 8, with boxes of 3 to 11 voxels on
     each axis (the specimens' R, actors.md §10 Q3) and the leash pulling them
     past the world's ceiling, so they press on its edge too.
   - The same bytes five ways: in order, shuffled every tick, rooms off, the
     dense grid as the probe, and the brute force's pushes for the grid's.
   - The grid's pushes against the brute force, crowded, with dead slots, at
     D = 8 and past D = 17, where the cells have to grow.
   - Edits between ticks: blocks placed in the actors' way, a new world each
     time, and the dense twin updated by hand. A room from the old world must
     never be trusted in the new one.
   - Spawning, the leash, the fast forward.
   - Personal space (asked for 2026-11-07): fliers round a still eye never
     come inside it, an eye charging the nearest flier faster than they fly
     never overlaps one (and does without the space, so the test can tell),
     a flier dead ahead backs straight off, and spawns keep out of it unless
     there's nowhere else.
   - Trapped actors (asked for 2026-11-07): the sealed test against a flood
     of its own on the dense twin, shells built at every distance round a
     box with and without a hole, the edit's changed box against a dense
     diff, and rescue moving exactly the trapped ones out. The edit suite
     now places blocks over actors too, and rescues them.
   - **The mutants.** The sketch broke itself through a global switch; the core
     has none, so this file breaks the core's text instead: each mutant is one
     replaced string, written beside a copy, imported, and run through the
     suite above, which must throw. An anchor that no longer matches exactly
     once fails here, so a refactor can't quietly retire a mutant. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as core from '../actor-core.js';
import { createStore, EMPTY, FULL } from '../dag-core.js';
import { kitDesc, buildKit } from '../kit-core.js';
import { caveDesc, buildCaves } from '../cave-core.js';
import { clayDesc, buildClay } from '../clay-core.js';
import { place } from '../edit-core.js';
import { SHAPES, fieldOf } from '../experiments/shapes.mjs';

const ONE = 256;
function mulberry(seed){ let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ---- the dense twin ----------------------------------------------------------- */
function denseOf(store, root, D){
  const n = 2 ** D, occ = new Uint8Array(n ** 3);
  const walk = (id, k, x, y, z) => {
    if (id === EMPTY) return;
    const s = 2 ** k;
    if (id === FULL){
      for (let zz = z; zz < z + s; zz++) for (let yy = y; yy < y + s; yy++) occ.fill(1, x + n * (yy + n * zz), x + s + n * (yy + n * zz));
      return;
    }
    const h = s / 2;
    for (let o = 0; o < 8; o++) walk(store.child(id, o), k - 1, x + (o & 1) * h, y + (o >> 1 & 1) * h, z + (o >> 2) * h);
  };
  walk(root, D, 0, 0, 0);
  return occ;
}
function denseWorld(occ, D){
  // Prefix sums one axis at a time (three adds a voxel, not seven): the edit
  // test rebuilds this forty times.
  const n = 2 ** D, n1 = n + 1, S = new Int32Array(n1 ** 3), at = (x, y, z) => (z * n1 + y) * n1 + x;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++){
    const o = at(1, y + 1, z + 1), q = n * (y + n * z);
    for (let x = 0; x < n; x++) S[o + x] = S[o + x - 1] + occ[q + x];
  }
  for (let z = 1; z <= n; z++) for (let y = 2; y <= n; y++){ const o = at(0, y, z); for (let x = 1; x <= n; x++) S[o + x] += S[o + x - n1]; }
  for (let z = 2; z <= n; z++) for (let y = 1; y <= n; y++){ const o = at(0, y, z); for (let x = 1; x <= n; x++) S[o + x] += S[o + x - n1 * n1]; }
  const sum = (lo, hi) => S[at(hi[0], hi[1], hi[2])] - S[at(lo[0], hi[1], hi[2])] - S[at(hi[0], lo[1], hi[2])] - S[at(hi[0], hi[1], lo[2])]
    + S[at(lo[0], lo[1], hi[2])] + S[at(lo[0], hi[1], lo[2])] + S[at(hi[0], lo[1], lo[2])] - S[at(lo[0], lo[1], lo[2])];
  return {
    D, side: n,
    solid(lo, hi){
      for (let a = 0; a < 3; a++) if (lo[a] < 0 || hi[a] > n) return true;
      for (let a = 0; a < 3; a++) if (lo[a] >= hi[a]) return false;
      return sum(lo, hi) > 0;
    },
  };
}

/* The voxels a move covers, stated plainly: the box's interval in 1/256,
   stretched along the move, then floor and ceil. */
function moveBox(pos, size, i, a, m){
  const lo = [], hi = [];
  for (let b = 0; b < 3; b++){
    const p = pos[3 * i + b], s = size[3 * i + b] * ONE;
    lo.push(Math.floor((p + (b === a ? Math.min(0, m) : 0)) / ONE));
    hi.push(Math.ceil((p + s + (b === a ? Math.max(0, m) : 0)) / ONE));
  }
  return [lo, hi];
}

/* Replays one tick's log on the dense twin. */
function checkTick(Wd, A, before, log, what, rooms){
  const cur = Int32Array.from(before);
  for (let r = 0; r < log.length; r += 5){
    const i = log[r], a = log[r + 1], from = log[r + 2], m = log[r + 3], want = log[r + 4];
    if (cur[3 * i + a] !== from) throw new Error(`${what}: actor ${i}'s log doesn't add up`);
    if (Wd.solid(...moveBox(cur, A.size, i, a, m))) throw new Error(`${what}: actor ${i} moved through rock`);
    if (m !== want){
      if (Math.sign(m) * Math.sign(want) < 0 || Math.abs(m) >= Math.abs(want)) throw new Error(`${what}: actor ${i} moved the wrong way`);
      if (!Wd.solid(...moveBox(cur, A.size, i, a, m + Math.sign(want)))) throw new Error(`${what}: actor ${i} stopped short`);
    }
    cur[3 * i + a] = from + m;
  }
  for (let i = 0; i < A.N; i++){
    if (!A.alive[i]) continue;
    for (let b = 0; b < 3; b++) if (cur[3 * i + b] !== A.pos[3 * i + b]) throw new Error(`${what}: actor ${i}'s log doesn't add up`);
    const [lo, hi] = moveBox(A.pos, A.size, i, 0, 0);
    if (Wd.solid(lo, hi)) throw new Error(`${what}: actor ${i} at rest in rock`);
    if (!rooms) continue;
    const r = A.room.subarray(6 * i, 6 * i + 6);
    if (r[0] > r[3]) continue;                          // none
    const s = r[3] - r[0];
    for (let b = 0; b < 3; b++){
      if (r[3 + b] - r[b] !== s || (s & (s - 1)) || r[b] % s) throw new Error(`${what}: actor ${i}'s room isn't an aligned cube`);
      if (lo[b] < r[b] || hi[b] > r[3 + b]) throw new Error(`${what}: actor ${i}'s room doesn't hold it`);
    }
    if (Wd.solid([r[0], r[1], r[2]], [r[3], r[4], r[5]])) throw new Error(`${what}: actor ${i}'s room isn't empty`);
  }
}
function stateHash(M, A){
  let h = M.mix(A.t, A.N);
  for (const arr of [A.alive, A.size, A.pos, A.vel, A.epoch, A.until]) for (let i = 0; i < arr.length; i++) h = M.mix(h, arr[i]);
  // The kinds' state (step 4): all at their spawn values in a population of fliers.
  for (const arr of [A.kind, A.hold, A.heading, A.down, A.goal, A.speed, A.calm]) for (let i = 0; i < arr.length; i++) h = M.mix(h, arr[i]);
  return h;
}

/* ---- worlds -------------------------------------------------------------------- */
let WORLDS = null;
function worlds(){
  if (WORLDS) return WORLDS;
  const hills = SHAPES.find(s => s.name === 'hills'), hs = createStore();
  const list = [
    ['kit', () => { const k = buildKit(kitDesc({ D: 8 })); return [k.store, k.root]; }],
    ['caves', () => { const c = buildCaves(caveDesc({ D: 8, G: 48 })); return [c.store, c.root]; }],
    ['hills', () => [hs, hs.fromField(8, fieldOf(hills, 8)).root]],
    ['clay+ground', () => { const c = buildClay(clayDesc({ D: 8, lump: 64, ground: true })); return [c.store, c.root]; }],
  ];
  WORLDS = list.map(([name, build]) => {
    const [store, root] = build(), occ = denseOf(store, root, 8);
    return { name, store, root, occ, dense: denseWorld(occ, 8) };
  });
  return WORLDS;
}

/* A flight: N fliers, half in a crowd and half anywhere, boxes of 3 to 11 per
   axis, the leash on a loop that runs past the ceiling and the sides. */
const sizeOf = (seed, i) => [0, 1, 2].map(a => 3 + core.mix(seed, i, 77, a) % 9);
function leashAt(side, t){
  const u = t / 50;
  return [side / 2 + side * 0.6 * Math.cos(u), side * 0.85 + side * 0.25 * Math.sin(1.7 * u), side / 2 + side * 0.6 * Math.sin(u)].map(v => Math.round(v * ONE));
}
function flight(M, world, { N = 80, T = 200, seed = 5, order = 'ident', rooms = true, grid = true, check = null, between = null, fast = false, kinds = false } = {}){
  const A = M.createActors(N), side = world.side;
  for (let i = 0; i < N; i++){
    const crowd = i % 2 === 0;
    M.spawnNear(world, A, i, sizeOf(seed, i), seed, crowd ? [side / 2, side * 0.85, side / 2] : [side / 2, side / 2, side / 2], crowd ? 10 : side);
    // Mixed (step 4): fliers, explorers and vehicles in one crowd, pushing each other.
    if (kinds) A.kind[i] = i % 3;
  }
  const alive = A.alive.reduce((s, v) => s + v, 0);
  if (alive < N / 2) throw new Error(`only ${alive} of ${N} spawned`);
  if (check) check(A, null, []);
  // With a personal space, so the dense replay and the shuffles go through it too.
  const params = { ...M.FLIER, seed, leash: { at: [0, 0, 0], radius: 12, shift: 6, max: 96, inner: 6, innerShift: 2, innerMax: 96 } };
  // Fast: up to 16 voxels a tick, past every box's side. Slower than its box,
  // a move's swept box is just the union of where it starts and ends, so a
  // sweep that tested only the end would pass (the 'dest' mutant did).
  if (fast) Object.assign(params, { vmax: 16 * ONE, wander: 8 * ONE, ease: 2, leash: { ...params.leash, max: 8 * ONE } });
  for (let t = 0; t < T; t++){
    if (between) world = between(A, t, world);
    params.leash.at = leashAt(side, t);
    let ord = null;
    if (order === 'shuffled'){
      ord = Array.from({ length: N }, (_, i) => i);
      const r = mulberry(1000 + t);
      for (let i = N - 1; i > 0; i--){ const j = Math.floor(r() * (i + 1)); [ord[i], ord[j]] = [ord[j], ord[i]]; }
    }
    const before = A.pos.slice(), log = check ? [] : null;
    M.tickFliers(world, A, params, { order: ord, log, rooms, grid });
    if (check) check(A, before, log, t);
  }
  return { A, hash: stateHash(M, A) };
}

/* ---- the suite, run on the core and on every mutant ------------------------------- */
function movesSuite(M){
  for (const W of worlds()){
    const world = M.dagWorld(W.store, W.root, 8);
    // The probe itself first, on random boxes in and out of the world.
    const r = mulberry(3);
    for (let k = 0; k < 3000; k++){
      const lo = [0, 1, 2].map(() => Math.floor(r() * 270) - 7), hi = lo.map(v => v + 1 + Math.floor(r() * 12));
      if (world.solid(lo, hi) !== W.dense.solid(lo, hi)) throw new Error(`${W.name}: solid(${lo}, ${hi}) disagrees with the dense grid`);
    }
    const check = (A, before, log, t) => before && checkTick(W.dense, A, before, log, `${W.name} t=${t}`, true);
    const checked = flight(M, world, { check });
    flight(M, world, { check, fast: true, T: 120 });
    // Spawns too: clear on the dense grid.
    flight(M, world, { T: 0, check: A => checkTick(W.dense, A, A.pos, [], `${W.name} spawn`, false) });
    const variants = {
      shuffled: flight(M, world, { order: 'shuffled' }),
      'rooms off': flight(M, world, { rooms: false }),
      'dense probe': flight(M, W.dense, {}),
      'brute-force pushes': flight(M, world, { grid: false }),
    };
    for (const [k, v] of Object.entries(variants)) if (v.hash !== checked.hash) throw new Error(`${W.name}: ${k} changed the bytes`);
  }
}

function gridSuite(M){
  const cases = [
    { D: 8, N: 1500, spread: 48, at: 100 },               // crowded, cells of 16
    { D: 8, N: 1500, spread: 40, at: 100, big: 4 },       // small boxes, cells of 8
    { D: 20, N: 800, spread: 40, at: 2 ** 19 - 20 },        // across the world's middle planes
    { D: 22, N: 800, spread: 40, at: 2 ** 21 - 20 },        // cells forced up to 32: base³ < 2⁵³
    { D: 22, N: 400, spread: 40, at: 2 ** 22 - 60 },        // at the far edge, where 2·centre passes 2³¹
  ];
  for (const { D, N, spread, at, big = 9 } of cases){
    const A = M.createActors(N), r = mulberry(D * 31 + N);
    let pushed = 0;
    for (let i = 0; i < N; i++){
      A.alive[i] = i % 7 === 3 ? 0 : 1;
      for (let a = 0; a < 3; a++){ A.size[3 * i + a] = 3 + Math.floor(r() * big); A.old[3 * i + a] = Math.floor((at + r() * spread) * ONE); }
    }
    const g = M.buildGrid(A, D, 2), x = [0, 0, 0], y = [0, 0, 0];
    for (let i = 0; i < N; i++){
      M.pushOf(A, g, i, 2, 6, x); M.pushOf(A, null, i, 2, 6, y);
      if (x.join() !== y.join()) throw new Error(`D = ${D}: grid push ≠ brute force at ${i} (${x} vs ${y})`);
      if (x[0] || x[1] || x[2]) pushed++;
    }
    if (pushed < N / 4) throw new Error(`D = ${D}: only ${pushed} pushed, the case proves little`);
  }
}

/* Edits between ticks, on clay and ground: every 4 ticks, a few blocks of side
   2 or 4 put where actors are heading, never over one. The DAG gets them by
   place, the dense twin by hand, and each batch is a new world. */
function editSuite(M, rooms = true){
  const desc = clayDesc({ D: 8, lump: 64, ground: true }), c = buildClay(desc), D = 8, n = 256;
  const store = c.store, occ = denseOf(store, c.root, D);
  let root = c.root, dense = denseWorld(occ, D), placed = 0, over = 0, rescued = 0;
  const r = mulberry(9), params = { ...M.FLIER, seed: 5, trap: 8 };
  /* Every fourth block lands on an actor (actor-core's rescue, asked for
     2026-11-07); the rest go where actors are heading. After each batch the
     new world rescues whoever is trapped, told only what the edit changed,
     and the replay holds every box at rest clear of the twin's rock. */
  const between = (A, t, world) => {
    if (t === 0 || t % 4) return world;
    const from = root;
    for (let k = 0; k < 6; k++){
      const i = Math.floor(r() * A.N);
      if (!A.alive[i]) continue;
      const onIt = k % 4 === 3, level = 1 + Math.floor(r() * 2), s = 2 ** level, ahead = onIt ? 0 : 4 + Math.floor(r() * 16);
      const p = [0, 1, 2].map(a => Math.floor((A.pos[3 * i + a] + A.size[3 * i + a] * ONE / 2 + A.vel[3 * i + a] * ahead) / ONE / s));
      if (p.some(v => v < 0 || v >= n / s)) continue;
      const lo = p.map(v => v * s), hi = lo.map(v => v + s);
      let hits = false;
      for (let j = 0; j < A.N && !hits; j++){
        if (!A.alive[j]) continue;
        const [l, h] = moveBox(A.pos, A.size, j, 0, 0);
        hits = [0, 1, 2].every(a => l[a] < hi[a] && lo[a] < h[a]);
      }
      if (hits && !onIt) continue;
      root = place(store, root, D, level, p[0], p[1], p[2], store.solid(level));
      for (let z = lo[2]; z < hi[2]; z++) for (let y = lo[1]; y < hi[1]; y++) occ.fill(1, lo[0] + n * (y + n * z), hi[0] + n * (y + n * z));
      placed++; over += hits;
    }
    dense = denseWorld(occ, D);
    const next = M.dagWorld(store, root, D);
    for (const q of M.rescue(next, A, params, { changed: M.diffBox(store, from, root, D) })){
      rescued++;
      if (q.alive && denseSealed(dense, ...moveBox(A.pos, A.size, q.i, 0, 0), params.trap)) throw new Error(`edits t=${t}: actor ${q.i} rescued into a sealed pocket`);
    }
    return next;
  };
  const out = flight(M, M.dagWorld(store, root, D), { T: 160, rooms, between,
    check: (A, before, log, t) => before && checkTick(dense, A, before, log, `edits t=${t}`, rooms) });
  if (placed < 100) throw new Error(`only ${placed} blocks placed`);
  if (over < 10 || rescued < over) throw new Error(`${over} blocks placed over actors, ${rescued} rescued`);
  return out;
}

/* ---- trapped ------------------------------------------------------------------------
   The sealed rule stated plainly: a flood of air from the box's voxels,
   through shared faces, asking the dense twin one voxel at a time, that
   reaches the grown box's outer layer or doesn't. */
function denseSealed(Wd, lo, hi, reach){
  const RL = lo.map(v => v - reach), RH = hi.map(v => v + reach), n = RH.map((v, a) => v - RL[a]);
  const key = v => (v[0] - RL[0]) + n[0] * ((v[1] - RL[1]) + n[1] * (v[2] - RL[2]));
  const seen = new Uint8Array(n[0] * n[1] * n[2]), stack = [];
  const air = v => !Wd.solid(v, v.map(c => c + 1));
  for (let z = lo[2]; z < hi[2]; z++) for (let y = lo[1]; y < hi[1]; y++) for (let x = lo[0]; x < hi[0]; x++)
    if (air([x, y, z])){ seen[key([x, y, z])] = 1; stack.push([x, y, z]); }
  while (stack.length){
    const v = stack.pop();
    if (v.some((c, a) => c === RL[a] || c === RH[a] - 1)) return false;
    for (let a = 0; a < 3; a++) for (const d of [-1, 1]){
      const w = v.slice(); w[a] += d;
      if (seen[key(w)] || !air(w)) continue;
      seen[key(w)] = 1; stack.push(w);
    }
  }
  return true;
}
/* A 64³ world holding a hollow cube: its air is the box [lo, hi) grown by
   `gap`, its wall one voxel thick, and `hole` (an axis and a side) a voxel
   missing from one face, off the face's middle so no straight slab sees it. */
function shellWorld(lo, hi, gap, hole = null){
  const n = 64, occ = new Uint8Array(n ** 3), a = lo.map(v => v - gap - 1), b = hi.map(v => v + gap + 1);
  for (let z = a[2]; z < b[2]; z++) for (let y = a[1]; y < b[1]; y++) for (let x = a[0]; x < b[0]; x++){
    const v = [x, y, z], wall = v.some((c, k) => c === a[k] || c === b[k] - 1);
    if (wall) occ[x + n * (y + n * z)] = 1;
  }
  let at = null;
  if (hole){
    const [ax, up] = hole;
    at = [0, 1, 2].map(k => k === ax ? (up ? b[k] - 1 : a[k]) : a[k] + 1);
    occ[at[0] + n * (at[1] + n * at[2])] = 0;
  }
  const store = createStore(), { root } = store.fromDense(occ, n);
  return { store, root, occ, at, dense: denseWorld(occ, 6) };
}
function trapSuite(M){
  // The sealed test against the plain flood, on the four worlds, in air boxes.
  for (const W of worlds()){
    const world = M.dagWorld(W.store, W.root, 8), r = mulberry(11);
    let asked = 0, sealed = 0;
    for (let k = 0; k < 4000 && asked < 160; k++){
      const s = [0, 1, 2].map(() => 3 + Math.floor(r() * 9)), lo = s.map(v => Math.floor(r() * (256 - v))), hi = lo.map((v, a) => v + s[a]);
      if (W.dense.solid(lo, hi)) continue;
      const reach = [2, 4, 8][asked % 3];
      const got = M.sealedAt(world, lo, hi, reach), want = denseSealed(W.dense, lo, hi, reach);
      if (got !== want) throw new Error(`${W.name}: sealedAt(${lo}, ${hi}, ${reach}) is ${got}, the flood says ${want}`);
      if (M.sealedAt(W.dense, lo, hi, reach) !== want) throw new Error(`${W.name}: sealedAt on the dense twin disagrees`);
      asked++; sealed += want;
    }
    if (asked < 160) throw new Error(`${W.name}: only ${asked} air boxes`);
  }
  // Shells at every gap round a box: sealed while the wall is inside the grown
  // box, open from gap = reach on, open with a hole in any face.
  const lo = [28, 30, 29], hi = [32, 35, 33], reach = 6;
  for (let gap = 0; gap <= reach + 1; gap++){
    const S = shellWorld(lo, hi, gap), world = M.dagWorld(S.store, S.root, 6);
    const want = gap < reach;
    if (denseSealed(S.dense, lo, hi, reach) !== want) throw new Error(`the oracle is wrong about a shell at gap ${gap}`);
    if (M.sealedAt(world, lo, hi, reach) !== want) throw new Error(`a shell at gap ${gap}: sealedAt says ${!want}`);
    if (gap === 3) for (let ax = 0; ax < 3; ax++) for (const up of [0, 1]){
      const H = shellWorld(lo, hi, gap, [ax, up]);
      if (M.sealedAt(M.dagWorld(H.store, H.root, 6), lo, hi, reach)) throw new Error(`a shell with a hole on ${'xyz'[ax]}${up ? '+' : '−'} counts as sealed`);
    }
  }
  // Rescue: a flier in a shell whose last hole an edit closes, away from its
  // box; one under a block; one in the open. Only the first two move, and the
  // changed box alone must be enough to find the sealed one.
  const H = shellWorld(lo, hi, 3, [0, 1]), store = H.store, A = M.createActors(3), params = { ...M.FLIER, seed: 3, trap: reach };
  const open = M.dagWorld(store, H.root, 6);
  for (let a = 0; a < 3; a++){ A.size[a] = hi[a] - lo[a]; A.pos[a] = lo[a] * ONE; }
  for (let a = 0; a < 3; a++){ A.size[3 + a] = 3; A.pos[3 + a] = [6, 50, 50][a] * ONE; A.size[6 + a] = 3; A.pos[6 + a] = [50, 6, 50][a] * ONE; }
  A.alive.fill(1); A.old.set(A.pos);
  if (M.trapped(open, A, 0, reach) || M.trapped(open, A, 1, reach) || M.trapped(open, A, 2, reach)) throw new Error('trapped before the edits');
  // Two edits, a rescue after each, each told only what its own edit changed.
  const r1 = place(store, H.root, 6, 0, ...H.at, store.solid(0)), r2 = place(store, r1, 6, 1, 3, 25, 25, store.solid(1));
  const both = M.dagWorld(store, r2, 6), root = r2;
  if (M.trapped(both, A, 0, reach) !== 'sealed' || M.trapped(both, A, 1, reach) !== 'rock' || M.trapped(both, A, 2, reach)) throw new Error('trapped() is wrong after the edits');
  const held = A.pos.slice(6, 9);
  const got = [...M.rescue(M.dagWorld(store, r1, 6), A, params, { changed: M.diffBox(store, H.root, r1, 6) }),
               ...M.rescue(both, A, params, { changed: M.diffBox(store, r1, r2, 6) })];
  if (got.map(q => `${q.i}:${q.why}`).join() !== '0:sealed,1:rock') throw new Error(`rescue moved ${got.map(q => `${q.i}:${q.why}`)}`);
  const Wd = denseWorld(denseOf(store, root, 6), 6);
  for (const i of [0, 1]){
    if (!A.alive[i]) throw new Error(`actor ${i} wasn't rescued`);
    const [l, h] = moveBox(A.pos, A.size, i, 0, 0);
    if (Wd.solid(l, h) || denseSealed(Wd, l, h, reach)) throw new Error(`actor ${i} was rescued into a trap`);
  }
  if (A.pos.slice(6, 9).some((v, k) => v !== held[k])) throw new Error('rescue moved the one in the open');
  // A changed box that doesn't come within reach of an actor leaves it alone,
  // even a trapped one: nothing it could be trapped by changed.
  const B = M.createActors(1);
  for (let a = 0; a < 3; a++){ B.size[a] = 3; B.pos[a] = 10 * ONE; }
  B.alive[0] = 1;
  if (M.rescue(M.dagWorld(createStore(), EMPTY, 6), B, params, { changed: { lo: [40, 40, 40], hi: [41, 41, 41] } }).length) throw new Error('rescue moved an actor the edit was nowhere near');
  // Spawns never land in a sealed pocket. With a reach of 12 the whole inside
  // of a shell at gap 3 is sealed, so spawns asked for there all fail, and
  // spawns from a wider radius land outside it.
  const T = shellWorld(lo, hi, 3), tw = M.dagWorld(T.store, T.root, 6), C = M.createActors(40);
  for (let i = 0; i < 40; i++){
    if (!M.spawnNear(tw, C, i, [3, 3, 3], 9, [30, 32, 31], i < 20 ? 3 : 14, 64, 12)) continue;
    const [l, h] = moveBox(C.pos, C.size, i, 0, 0);
    if (denseSealed(T.dense, l, h, 12)) throw new Error(`actor ${i} spawned in a sealed pocket`);
  }
  if (C.alive.subarray(20).reduce((s, v) => s + v, 0) < 10) throw new Error('too few spawned round the shell');
  // diffBox against a dense diff, after breaks and places of every size, on hills at D = 6.
  const hs = createStore(), r = mulberry(13);
  let a0 = hs.fromField(6, fieldOf(SHAPES.find(q => q.name === 'hills'), 6)).root;
  for (let k = 0; k < 80; k++){
    const level = Math.floor(r() * 4), m = 64 >> level, X = Math.floor(r() * m), Y = Math.floor(r() * m), Z = Math.floor(r() * m);
    const a1 = place(hs, a0, 6, level, X, Y, Z, r() < 0.5 ? EMPTY : hs.solid(level));
    const d0 = denseOf(hs, a0, 6), d1 = denseOf(hs, a1, 6), want = { lo: [64, 64, 64], hi: [-1, -1, -1] };
    for (let i = 0; i < d0.length; i++) if (d0[i] !== d1[i]){
      const v = [i & 63, i >> 6 & 63, i >> 12];
      for (let c = 0; c < 3; c++){ want.lo[c] = Math.min(want.lo[c], v[c]); want.hi[c] = Math.max(want.hi[c], v[c] + 1); }
    }
    const got = M.diffBox(hs, a0, a1, 6);
    const same = want.hi[0] < 0 ? got === null : got && got.lo.join() === want.lo.join() && got.hi.join() === want.hi.join();
    if (!same) throw new Error(`diffBox ${JSON.stringify(got)}, the dense diff ${JSON.stringify(want)}`);
    a0 = r() < 0.5 ? a1 : a0;
  }
}

function spawnSuite(M){
  const W = worlds()[3], world = M.dagWorld(W.store, W.root, 8);
  const A = M.createActors(200);
  for (let i = 0; i < 200; i++){
    const centre = [40 + (i % 5) * 40, 60 + (i % 3) * 70, 128], radius = 3 + (i % 4) * 9;
    const ok = M.spawnNear(world, A, i, sizeOf(1, i), 3, centre, radius);
    if (ok !== !!A.alive[i]) throw new Error('spawnNear and alive disagree');
    if (!ok) continue;
    const [lo, hi] = moveBox(A.pos, A.size, i, 0, 0);
    if (W.dense.solid(lo, hi)) throw new Error(`actor ${i} spawned in rock`);
    for (let a = 0; a < 3; a++) if (lo[a] < centre[a] - radius || lo[a] > centre[a] + radius) throw new Error(`actor ${i} spawned out of reach`);
  }
  // From outside the world: at the edge facing the centre, within reach of the
  // world's nearest voxel to it. And a regather from there leaves them be.
  const C = M.createActors(40), out = [-500, 400, 128];
  for (let i = 0; i < 40; i++){
    if (!M.spawnNear(world, C, i, sizeOf(5, i), 5, out, 16)) throw new Error(`actor ${i} didn't spawn from outside`);
    const [lo, hi] = moveBox(C.pos, C.size, i, 0, 0);
    if (W.dense.solid(lo, hi)) throw new Error(`actor ${i} spawned in rock from outside`);
    if (lo[0] > 16 || lo[1] < 255 - 16 - 11 || Math.abs(lo[2] - 128) > 16) throw new Error(`actor ${i} spawned away from the near edge (${lo})`);
  }
  const held = C.pos.slice();
  if (M.regather(world, C, 5, out, 16, 64) || C.pos.some((v, k) => v !== held[k])) throw new Error('a regather from outside moved actors at the edge');
  // Deep in the ground there's nowhere to go: the slot stays dead. (The ground
  // is the slab 64 ≤ y < 128 since 2026-11-13, clay-log §7: y = 30 is air now.)
  const B = M.createActors(1);
  if (M.spawnNear(world, B, 0, [4, 4, 4], 3, [30, 96, 30], 4) || B.alive[0]) throw new Error('spawned inside the ground');
}

/* Q8: a hundred fliers spawned around one corner, leashed to a point across
   the world, come to it and stay; unleashed, they wander off. */
function leashSuite(M){
  const store = createStore(), world = M.dagWorld(store, EMPTY, 10), at = [700, 600, 650];
  const run = leash => {
    const A = M.createActors(100);
    for (let i = 0; i < 100; i++) M.spawnNear(world, A, i, sizeOf(2, i), 2, [200, 200, 200], 60);
    M.advanceFliers(world, A, 900, { ...M.FLIER, leash: leash && { at: at.map(v => v * ONE), radius: 64, shift: 4, max: 256 } });
    let near = 0;
    for (let i = 0; i < 100; i++) if ([0, 1, 2].every(a => Math.abs(A.pos[3 * i + a] / ONE + A.size[3 * i + a] / 2 - at[a]) < 64 + 24)) near++;
    return near;
  };
  const on = run(true), off = run(false);
  if (on < 95) throw new Error(`leash: only ${on} of 100 came within reach`);
  if (off > 5) throw new Error(`no leash: ${off} of 100 went there anyway`);
}

/* Personal space. The gap is the test's own: floats from the centre, not the
   core's doubled integers. */
const gapOf = (A, i, e) => Math.max(...[0, 1, 2].map(a => Math.abs(A.pos[3 * i + a] / ONE + A.size[3 * i + a] / 2 - e[a]) - A.size[3 * i + a] / 2));
function spaceSuite(M){
  const world = M.dagWorld(createStore(), EMPTY, 10), N = 100;
  const leash = (e, inner) => ({ at: e.map(v => Math.round(v * ONE)), radius: 48, shift: 4, max: 256, inner, innerShift: 2, innerMax: 192 });
  const spawn = (e, inner) => {
    const A = M.createActors(N);
    for (let i = 0; i < N; i++) M.spawnNear(world, A, i, sizeOf(8, i), 8, e, 48, 32, 0, leash(e, inner));
    return A;
  };
  // A still eye: born outside it, never inside it, still near.
  {
    const e = [512, 512, 512], A = spawn(e, 16), P = { ...M.FLIER, leash: leash(e, 16) };
    for (let i = 0; i < N; i++) if (!A.alive[i] || gapOf(A, i, e) < 16) throw new Error(`space: actor ${i} spawned inside it (gap ${gapOf(A, i, e)})`);
    let least = Infinity;
    for (let t = 0; t < 600; t++){ M.tickFliers(world, A, P); for (let i = 0; i < N; i++) least = Math.min(least, gapOf(A, i, e)); }
    if (least < 8) throw new Error(`space: a flier came within ${least} of a still eye`);
    let near = 0;
    for (let i = 0; i < N; i++) if ([0, 1, 2].every(a => Math.abs(A.pos[3 * i + a] / ONE + A.size[3 * i + a] / 2 - e[a]) < 48 + 24)) near++;
    if (near < 95) throw new Error(`space: only ${near} of ${N} stayed near`);
  }
  // An eye charging the nearest flier at 2 voxels a tick (they fly 1.5).
  const charge = inner => {
    const e = [512, 512, 512], A = spawn(e, inner), P = { ...M.FLIER, leash: leash(e, inner) };
    let over = 0, dir = [1, 0, 0];
    for (let t = 0; t < 900; t++){
      if (t % 30 === 0){
        let best = Infinity;
        for (let i = 0; i < N; i++){
          const c = [0, 1, 2].map(a => A.pos[3 * i + a] / ONE + A.size[3 * i + a] / 2 - e[a]), d = Math.hypot(...c);
          if (d > 0 && d < best){ best = d; dir = c.map(v => v / d); }
        }
      }
      for (let a = 0; a < 3; a++) e[a] += 2 * dir[a];
      P.leash.at = e.map(v => Math.round(v * ONE));
      M.tickFliers(world, A, P);
      for (let i = 0; i < N; i++) if (gapOf(A, i, e) <= 0) over++;
    }
    return over;
  };
  const without = charge(0), with_ = charge(16);
  if (without < 20) throw new Error(`space: the charge overlapped only ${without} times without a space: the test can't tell`);
  if (with_ > 0) throw new Error(`space: the charge overlapped ${with_} times`);
  // Dead ahead on x, off centre on y and z by less than a voxel: straight back.
  {
    const A = M.createActors(1), out = [0, 0, 0];
    A.size.set([4, 4, 4]); A.pos.set([108 * ONE, 98 * ONE + 40, 98 * ONE - 30]);
    M.spaceOf(leash([100, 100, 100], 16), A, 0, out);
    if (!(out[0] > 0) || Math.abs(out[1]) > out[0] / 8 || Math.abs(out[2]) > out[0] / 8) throw new Error(`space: dead ahead pushed ${out}`);
    A.pos.set([98 * ONE, 98 * ONE, 98 * ONE]);
    M.spaceOf(leash([100, 100, 100], 16), A, 0, out);
    if (out[0] || out[2] || !(out[1] > 0)) throw new Error(`space: on the centre pushed ${out}, not up`);
    A.pos.set([200 * ONE, 98 * ONE, 98 * ONE]);
    M.spaceOf(leash([100, 100, 100], 16), A, 0, out);
    if (out.some(v => v)) throw new Error(`space: pushed from ${98} voxels away`);
  }
  // Nowhere outside it (every place within 4 of the eye): spawn anyway.
  {
    const A = M.createActors(10);
    for (let i = 0; i < 10; i++) if (!M.spawnNear(world, A, i, [3, 3, 3], 8, [512, 512, 512], 4, 16, 0, leash([512, 512, 512], 16))) throw new Error('space: a spawn with nowhere outside it failed');
  }
}

function forwardSuite(M){
  const W = worlds()[0], world = M.dagWorld(W.store, W.root, 8);
  const make = () => { const A = M.createActors(40); for (let i = 0; i < 40; i++) M.spawnNear(world, A, i, sizeOf(4, i), 4, [128, 128, 128], 128); return A; };
  const a = make(), b = make();
  M.advanceFliers(world, a, 150);
  for (let t = 0; t < 150; t++) M.tickFliers(world, b, M.FLIER);
  if (a.t !== 150 || stateHash(M, a) !== stateHash(M, b)) throw new Error('fast forward ≠ ticks watched');
}

/* Regathering: the far ones come back within reach, the near ones are left
   exactly as they were, and a dead slot gets another try. */
function regatherSuite(M){
  const W = worlds()[3], world = M.dagWorld(W.store, W.root, 8), A = M.createActors(60);
  for (let i = 0; i < 60; i++) M.spawnNear(world, A, i, sizeOf(6, i), 6, [i % 2 ? 40 : 200, 200, 128], 24);
  A.alive[59] = 0;
  const before = { pos: A.pos.slice(), vel: A.vel.slice(), alive: A.alive.slice() }, eye = [200, 200, 128];
  const n = M.regather(world, A, 6, eye, 10, 60);
  let moved = 0;
  for (let i = 0; i < 60; i++){
    const c = [0, 1, 2].map(a => before.pos[3 * i + a] / ONE + A.size[3 * i + a] / 2 - eye[a]);
    const far = !before.alive[i] || c.some(v => Math.abs(v) > 60);
    const same = [0, 1, 2].every(a => A.pos[3 * i + a] === before.pos[3 * i + a] && A.vel[3 * i + a] === before.vel[3 * i + a]);
    if (!far && !same) throw new Error(`regather moved actor ${i}, which was near`);
    if (far){
      moved++;
      if (!A.alive[i]) continue;
      const [lo, hi] = moveBox(A.pos, A.size, i, 0, 0);
      if (W.dense.solid(lo, hi)) throw new Error(`regather put actor ${i} in rock`);
      if (lo.some((v, a) => Math.abs(v - eye[a]) > 10)) throw new Error(`regather put actor ${i} out of reach`);
    }
  }
  if (moved < 25 || n < 25) throw new Error(`regather brought only ${n} of ${moved} back`);
  if (!A.alive[59]) throw new Error('the dead slot wasn\'t tried');
}

/* ---- kinds (step 4, asked for 2026-11-19) -------------------------------------------
   Explorers that crawl along surfaces and vehicles that drive on the ground, held
   to promises stated without the core's rules:
   - every move the longest clear one on the dense twin, as a flier's, in a mixed
     crowd on the four worlds, and the same bytes shuffled, rooms off, on the dense
     probe and with the brute force's pushes;
   - contact, exactly: an explorer that HOLDs touches its face (its box 1/256 that
     way is in rock), and crawls along it, never into it; a vehicle on the ground
     touches the ground. A vehicle turns one heading at a time, on its own beat;
   - an explorer climbs a pillar to a point on top (walls, an edge rounded), and a
     vehicle drives up a step of one and never up a wall of two;
   - leashed, both come to a point far across flat ground, and unleashed don't;
   - a population shifted with its world (the rolling origin) ticks to the bytes
     it would have, shifted. */
function contactCheck(Wd, A, prev, t, what){
  for (let i = 0; i < A.N; i++){
    if (!A.alive[i]) continue;
    const k = A.kind[i];
    if (k === 1 && A.hold[i] === 2){
      const d = A.down[i], ax = d >> 1, s = d & 1 ? -1 : 1;
      if ((A.heading[i] >> 1) === ax) throw new Error(`${what}: explorer ${i} crawls into its face (heading ${A.heading[i]}, down ${d})`);
      if (!Wd.solid(...moveBox(A.pos, A.size, i, ax, s))) throw new Error(`${what}: explorer ${i} holds face ${d} and doesn't touch it`);
    }
    if (k === 2){
      if (A.hold[i] && !Wd.solid(...moveBox(A.pos, A.size, i, 1, -1))) throw new Error(`${what}: vehicle ${i} is on the ground and doesn't touch it`);
      const turn = ((A.heading[i] - prev[i] + 8) & 15) - 8;
      if (Math.abs(turn) > 1) throw new Error(`${what}: vehicle ${i} turned ${turn} headings in a tick`);
      if (turn && (t + i) % 4) throw new Error(`${what}: vehicle ${i} turned off its beat`);
    }
  }
}
function kindsSuite(M){
  for (const W of worlds()){
    const world = M.dagWorld(W.store, W.root, 8);
    let prev = null, held = 0, grounded = 0;
    const check = (A, before, log, t) => {
      if (before){
        checkTick(W.dense, A, before, log, `${W.name} kinds t=${t}`, true);
        contactCheck(W.dense, A, prev, t, `${W.name} kinds t=${t}`);
        for (let i = 0; i < A.N; i++) if (A.alive[i]){ held += A.kind[i] === 1 && A.hold[i] === 2; grounded += A.kind[i] === 2 && A.hold[i] === 1; }
      }
      prev = A.heading.slice();
    };
    const checked = flight(M, world, { check, kinds: true });
    // Most of the time on something: the crowd is leashed past the ceiling, so not all.
    if (held < 1500 || grounded < 1500) throw new Error(`${W.name}: explorers held a face ${held} times, vehicles were on the ground ${grounded} times, of about 5,000 each`);
    const variants = {
      shuffled: flight(M, world, { order: 'shuffled', kinds: true }),
      'rooms off': flight(M, world, { rooms: false, kinds: true }),
      'dense probe': flight(M, W.dense, { kinds: true }),
      'brute-force pushes': flight(M, world, { grid: false, kinds: true }),
    };
    for (const [k, v] of Object.entries(variants)) if (v.hash !== checked.hash) throw new Error(`${W.name}: kinds, ${k} changed the bytes`);
  }
}
// A D = 6 world from a voxel rule.
function ruleWorld(rule){
  const n = 64, occ = new Uint8Array(n ** 3);
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) occ[x + n * (y + n * z)] = rule(x, y, z) ? 1 : 0;
  const store = createStore(), { root } = store.fromDense(occ, n);
  return { store, root, dense: denseWorld(occ, 6) };
}
const one = (M, kind, size, at) => {
  const A = M.createActors(1);
  for (let a = 0; a < 3; a++){ A.size[a] = size; A.pos[a] = at[a] * ONE; }
  A.alive[0] = 1; A.kind[0] = kind; A.old.set(A.pos); A.down[0] = 3;
  return A;
};
function climbSuite(M){
  // A floor (y < 8) and a pillar 8 across and 16 tall: an explorer on the floor, the
  // leash on the pillar's top. It must climb a wall and round the edge onto the top.
  const P = ruleWorld((x, y, z) => y < 8 || (x >= 30 && x < 38 && z >= 28 && z < 36 && y < 24)), world = M.dagWorld(P.store, P.root, 6);
  const A = one(M, 1, 3, [8, 9, 30]), params = { ...M.FLIER, seed: 7, leash: { at: [34 * ONE, 26 * ONE, 32 * ONE], radius: 1, shift: 4, max: 256 } };
  let walls = 0, top = -1, prev = A.heading.slice();
  for (let t = 0; t < 900 && top < 0; t++){
    const before = A.pos.slice(), log = [];
    M.tickActors(world, A, params, { log });
    checkTick(P.dense, A, before, log, `climb t=${t}`, true);
    contactCheck(P.dense, A, prev, t, `climb t=${t}`); prev = A.heading.slice();
    if (A.hold[0] === 2 && (A.down[0] >> 1) !== 1) walls++;
    const lo = A.pos.map(v => Math.floor(v / ONE));
    if (A.hold[0] === 2 && A.down[0] === 3 && lo[1] === 24 && lo[0] + 3 > 30 && lo[0] < 38 && lo[2] + 3 > 28 && lo[2] < 36) top = t;
  }
  if (top < 0) throw new Error(`climb: the explorer never stood on the pillar (at ${[...A.pos].map(v => v / ONE)}, down ${A.down[0]}, hold ${A.hold[0]})`);
  if (walls < 20) throw new Error(`climb: only ${walls} ticks on a wall`);
  // Under a roof: a floor, a roof 6 above it and a wall closing them at x ≥ 56, the
  // leash past the wall at the explorer's height. It crawls to the wall, climbs into
  // the corner under the roof, and holds the roof's underside (down = +y) there.
  const O = ruleWorld((x, y, z) => y < 8 || (y >= 14 && y < 16) || x >= 56);
  const B = one(M, 1, 3, [20, 10, 30]), wo = M.dagWorld(O.store, O.root, 6), pb = { ...M.FLIER, seed: 2, leash: { at: [70 * ONE, 15 * ONE, 31 * ONE], radius: 1, shift: 4, max: 256 } };
  let ceiling = 0; prev = B.heading.slice();
  for (let t = 0; t < 900; t++){
    const before = B.pos.slice(), log = [];
    M.tickActors(wo, B, pb, { log });
    checkTick(O.dense, B, before, log, `overhang t=${t}`, true);
    contactCheck(O.dense, B, prev, t, `overhang t=${t}`); prev = B.heading.slice();
    ceiling += B.hold[0] === 2 && B.down[0] === 2;
  }
  if (!ceiling) throw new Error('overhang: the explorer never held the roof\'s underside');
  // Down a cliff: a plateau (x < 32, y < 24) above a floor, the leash out on the floor.
  // It rounds the cliff's edge and crawls down its face (holding −x, heading −y) to the
  // floor, rather than falling off: falling would get there too, and never hold the face.
  const C = ruleWorld((x, y) => y < 8 || (x < 32 && y < 24)), wc = M.dagWorld(C.store, C.root, 6);
  const E = one(M, 1, 3, [12, 25, 30]), pc = { ...M.FLIER, seed: 5, leash: { at: [52 * ONE, 9 * ONE, 31 * ONE], radius: 2, shift: 4, max: 256 } };
  let face = 0, floor = -1; prev = E.heading.slice();
  for (let t = 0; t < 900 && floor < 0; t++){
    const before = E.pos.slice(), log = [];
    M.tickActors(wc, E, pc, { log });
    checkTick(C.dense, E, before, log, `cliff t=${t}`, true);
    contactCheck(C.dense, E, prev, t, `cliff t=${t}`); prev = E.heading.slice();
    face += E.hold[0] === 2 && E.down[0] === 1 && E.heading[0] === 3;
    if (E.hold[0] === 2 && E.down[0] === 3 && Math.floor(E.pos[1] / ONE) === 8) floor = t;
  }
  if (floor < 0) throw new Error('cliff: the explorer never reached the floor');
  if (face < 20) throw new Error(`cliff: the explorer held the cliff's face going down only ${face} ticks`);
}
function stepSuite(M){
  // A floor (y < 8), a step of one at x ≥ 24 and a wall two above that at x ≥ 44.
  const S = ruleWorld((x, y) => y < 8 || (x >= 24 && y < 9) || (x >= 44 && y < 11)), world = M.dagWorld(S.store, S.root, 6);
  const A = one(M, 2, 3, [6, 12, 30]), params = { ...M.FLIER, seed: 4, leash: { at: [60 * ONE, 10 * ONE, 31 * ONE], radius: 2, shift: 4, max: 256 } };
  let onStep = 0, onWall = 0, blocked = 0, firstBlock = -1, backed = 0, prev = A.heading.slice();
  for (let t = 0; t < 1200; t++){
    const before = A.pos.slice(), log = [];
    M.tickActors(world, A, params, { log });
    checkTick(S.dense, A, before, log, `step t=${t}`, true);
    contactCheck(S.dense, A, prev, t, `step t=${t}`); prev = A.heading.slice();
    const lo = A.pos.map(v => Math.floor(v / ONE));
    if (A.hold[0] && lo[1] === 9 && lo[0] >= 24) onStep++;
    if (lo[0] + 3 > 44 && lo[1] >= 11) onWall++;           // over the wall, on top of it
    if (A.calm[0] === t + M.VEHICLE.backoff){ blocked++; if (blocked === 1) firstBlock = t; }
    // After the first block, it backs off and turns away before the leash brings it back.
    if (firstBlock >= 0 && t < firstBlock + M.VEHICLE.backoff) backed = Math.max(backed, 44 - (lo[0] + 3));
  }
  if (backed < 8) throw new Error(`step: blocked, the vehicle only backed ${backed} voxels off the wall`);
  if (onStep < 60) throw new Error(`step: the vehicle was on the step only ${onStep} ticks`);
  if (onWall) throw new Error(`step: the vehicle drove up the wall of two (${onWall} ticks)`);
  if (!blocked) throw new Error('step: the vehicle was never stopped by the wall');
}
/* Ground kinds spawn over something: a shelf (y < 100, x < 128) in a D = 8 world, the
   spawns centred over its edge. Every explorer and vehicle lands within SPAWN_DROP of
   where it's put, so over the shelf; fliers spawn over the void too. */
function groundSpawnSuite(M){
  const S = createStore(), occ = new Uint8Array(256 ** 3);
  for (let z = 0; z < 256; z++) for (let y = 0; y < 100; y++) occ.fill(1, 256 * (y + 256 * z), 128 + 256 * (y + 256 * z));
  const { root } = S.fromDense(occ, 256), world = M.dagWorld(S, root, 8), Wd = denseWorld(occ, 8);
  const A = M.createActors(90);
  let over = [0, 0, 0], spawned = [0, 0, 0];
  for (let i = 0; i < 90; i++){
    A.kind[i] = i % 3;
    if (!M.spawnNear(world, A, i, [4, 4, 4], 6, [128, 130, 128], 48, 32)) continue;
    spawned[i % 3]++;
    const [lo, hi] = moveBox(A.pos, A.size, i, 0, 0);
    if (Wd.solid([lo[0], lo[1] - M.SPAWN_DROP, lo[2]], [hi[0], lo[1], hi[2]])) over[i % 3]++;
  }
  if (spawned.some(v => v < 28)) throw new Error(`ground spawns: only ${spawned} spawned`);
  if (over[1] !== spawned[1] || over[2] !== spawned[2]) throw new Error(`ground spawns: ${over[1]} of ${spawned[1]} explorers and ${over[2]} of ${spawned[2]} vehicles over the shelf`);
  if (over[0] > spawned[0] - 5) throw new Error(`ground spawns: ${over[0]} of ${spawned[0]} fliers over the shelf: the case can't tell`);
}
function kindLeashSuite(M){
  const c = buildClay(clayDesc({ D: 10, lump: 0, ground: true })), world = M.dagWorld(c.store, c.root, 10), top = 512;
  const at = [700, top + 6, 650];
  for (const [kind, T] of [[1, 2400], [2, 1500]]){
    const run = leash => {
      const A = M.createActors(60);
      for (let i = 0; i < 60; i++){ M.spawnNear(world, A, i, sizeOf(2, i), 2, [400, top + 10, 400], 40); A.kind[i] = kind; }
      M.advanceFliers(world, A, T, { ...M.FLIER, leash: leash && { at: at.map(v => v * ONE), radius: 48, shift: 4, max: 256, inner: 16, innerShift: 2, innerMax: 192 } });
      let near = 0;
      for (let i = 0; i < 60; i++) if (A.alive[i] && [0, 2].every(a => Math.abs(A.pos[3 * i + a] / ONE + A.size[3 * i + a] / 2 - at[a]) < 48 + 24)) near++;
      return near;
    };
    const on = run(true), off = run(false), what = M.KINDS[kind];
    if (on < 54) throw new Error(`leash: only ${on} of 60 ${what}s came within reach`);
    if (off > 3) throw new Error(`no leash: ${off} of 60 ${what}s went there anyway`);
  }
}
function shiftSuite(M){
  // The world a translation d of the four's clay: the same voxels at x + d.
  const W = worlds()[3], base = M.dagWorld(W.store, W.root, 8), d = [96, 32, 160];
  const moved = { D: 9, side: 512, solid: (lo, hi) => base.solid(lo.map((v, a) => v - d[a]), hi.map((v, a) => v - d[a])) };
  const leash = t => ({ at: leashAt(256, t).map((v, a) => Math.round(v * 0.4 + 256 * 0.3 * ONE)), radius: 24, shift: 4, max: 256, inner: 8, innerShift: 2, innerMax: 96 });
  const A = M.createActors(60);
  for (let i = 0; i < 60; i++){ M.spawnNear(base, A, i, sizeOf(9, i), 9, [128, 140, 128], 60); A.kind[i] = i % 3; }
  for (let t = 0; t < 60; t++) M.tickActors(base, A, { ...M.FLIER, seed: 9, leash: leash(t) });
  const B = M.createActors(60);
  for (const k of Object.keys(A)) if (ArrayBuffer.isView(A[k])) B[k].set(A[k]); else if (k !== 'roomWorld') B[k] = A[k];
  M.shiftActors(B, d);
  for (let i = 0; i < 60; i++) for (let a = 0; a < 3; a++){
    if (B.pos[3 * i + a] !== A.pos[3 * i + a] + d[a] * ONE || B.old[3 * i + a] !== A.old[3 * i + a] + d[a] * ONE) throw new Error(`shift: actor ${i} isn't where it was, moved`);
    if (A.room[6 * i] <= A.room[6 * i + 3] && (B.room[6 * i + a] !== A.room[6 * i + a] + d[a] || B.room[6 * i + 3 + a] !== A.room[6 * i + 3 + a] + d[a])) throw new Error(`shift: actor ${i}'s room didn't move with it`);
  }
  for (let t = 60; t < 260; t++){
    const L = leash(t);
    M.tickActors(base, A, { ...M.FLIER, seed: 9, leash: L });
    M.tickActors(moved, B, { ...M.FLIER, seed: 9, leash: { ...L, at: L.at.map((v, a) => v + d[a] * ONE) } });
  }
  for (const k of ['alive', 'vel', 'epoch', 'until', 'hold', 'heading', 'down', 'goal', 'speed', 'calm'])
    if (A[k].some((v, j) => B[k][j] !== v)) throw new Error(`shift: ${k} isn't the same after the shifted ticks`);
  for (let j = 0; j < A.pos.length; j++) if (B.pos[j] !== A.pos[j] + d[j % 3] * ONE) throw new Error('shift: the shifted population didn\'t tick to the shifted bytes');
}

/* ---- the tests ------------------------------------------------------------------- */
test('every move is the longest clear one, the same bytes five ways, on four worlds', () => movesSuite(core));
test('the grid pushes as the brute force does, crowded and past D = 17', () => gridSuite(core));
test('edits between ticks: rooms from the old world are dropped', () => {
  const on = editSuite(core, true), off = editSuite(core, false);
  assert.equal(on.hash, off.hash, 'rooms changed the bytes across edits');
});
test('spawning is clear and in reach, or the slot stays dead', () => spawnSuite(core));
test('the leash brings a hundred fliers to the eye and keeps them', () => leashSuite(core));
test('regathering brings the far ones back and leaves the near ones be', () => regatherSuite(core));
test('a fast forward gives the bytes of the ticks watched', () => forwardSuite(core));
test('personal space: near the eye but never on it, spawns outside it', () => spaceSuite(core));
test('trapped actors: sealed against a flood, shells, rescue, the changed box', () => trapSuite(core));
test('kinds: explorers and vehicles, every move the longest clear one, in contact, the same bytes five ways', () => kindsSuite(core));
test('kinds: an explorer climbs a pillar and holds a roof\'s underside; a vehicle drives up a step of one, never two', () => { climbSuite(core); stepSuite(core); });
test('kinds: leashed, explorers and vehicles come across flat ground, and unleashed don\'t', () => kindLeashSuite(core));
test('kinds: a population shifted with its world ticks to the shifted bytes', () => shiftSuite(core));
test('kinds: explorers and vehicles spawn with something under them, fliers anywhere', () => groundSpawnSuite(core));

/* Each mutant: [name, the text, what replaces it]. */
const MUTANTS = [
  ['hi: cover one voxel too many', 'hi[b] = ((q + A.size[3 * i + b] * ONE - 1) >> FR) + 1;', 'hi[b] = ((q + A.size[3 * i + b] * ONE) >> FR) + 1;'],
  ['top: the bisection keeps the hit', 'm = sg * got;', 'm = sg * top;'],
  ['contact: assume two clear', 'top = 1; else got = 1;', 'top = 1; else got = 2;'],
  ['dest: test only where it ends', 'if (b === a){ if (m < 0) p += m; else q += m; }', 'if (b === a){ p += m; q += m; }'],
  ['order: read this tick\'s positions', 'A.old.set(A.pos);', 'A.old = A.pos;'],
  ['room: ignore z', 'for (let b = 0; b < 3; b++) if (lo[b] < r[o + b]', 'for (let b = 0; b < 2; b++) if (lo[b] < r[o + b]'],
  ['straddle: never on x', 'const o0 = lo[0] >= c0 ? 1 : hi[0] <= c0 ? 0 : -1;', 'const o0 = lo[0] >= c0 ? 1 : 0;'],
  ['stale: keep the first world\'s rooms', 'if (useRooms && A.roomWorld !== world){', 'if (useRooms && A.roomWorld === null){'],
  ['edge: one voxel past the world', 'if (lo[a] < 0 || hi[a] > side) return true;', 'if (lo[a] < 0 || hi[a] > side + 1) return true;'],
  ['grid: own cell only', 'const { cells, shift, base } = grid, r = 1;', 'const { cells, shift, base } = grid, r = 0;'],
  ['cells: smaller than the reach', 'while (2 ** shift < reach) shift++;', 'while (2 ** shift < reach - 4) shift++;'],
  ['spawn: in rock', 'if (restHits(world, A, i)) continue;', 'if (false) continue;'],
  ['inside: spawn from the raw centre', 'const c = inside(world, centre);', 'const c = centre.map(Math.floor);'],
  ['regather: far from the raw centre', '  centre = inside(world, centre);\n', ''],
  ['regather: the near ones too', 'if (!out) continue;', 'if (false) continue;'],
  ['leash: pushes away', 'if (over > 0) goal += Math.sign(d)', 'if (over > 0) goal -= Math.sign(d)'],
  ['slab: stops a voxel short', 'if (up){ a[ax] = hi[ax]; b[ax] = RH[ax]; } else { a[ax] = RL[ax]; b[ax] = lo[ax]; }', 'if (up){ a[ax] = hi[ax]; b[ax] = RH[ax] - 1; } else { a[ax] = RL[ax] + 1; b[ax] = lo[ax]; }'],
  ['flood: never along z', 'const step = [1, -1, n0, -n0, n0 * n1, -n0 * n1];', 'const step = [1, -1, n0, -n0, n0, -n0];'],
  ['sealed: rock only', "return reach > 0 && sealedAt(world, lo, hi, reach) ? 'sealed' : null;", 'return null;'],
  ['diff: air to rock is no change', 'if (p === q) return;\n    const s = 2 ** k;\n    if (x >= lo[0]', 'if (p === q || p === EMPTY) return;\n    const s = 2 ** k;\n    if (x >= lo[0]'],
  ['changed: forgets the reach', 'if (lo[a] - reach >= changed.hi[a] || hi[a] + reach <= changed.lo[a]) touches = false;', 'if (lo[a] >= changed.hi[a] || hi[a] <= changed.lo[a]) touches = false;'],
  ['space: pulls in', 'for (let a = 0; a < 3; a++) out[a] = Math.trunc(out[a] * s / far);', 'for (let a = 0; a < 3; a++) out[a] = -Math.trunc(out[a] * s / far);'],
  ['space: a sign per axis', 'for (let a = 0; a < 3; a++) out[a] = Math.trunc(out[a] * s / far);', 'for (let a = 0; a < 3; a++) out[a] = Math.sign(out[a]) * s;'],
  ['space: spawn inside it', 'if (away && away.inner > 0 && 2 * k < tries && gapTo', 'if (false && gapTo'],
  ['space: never spawn in a tunnel', 'if (away && away.inner > 0 && 2 * k < tries && gapTo', 'if (away && away.inner > 0 && gapTo'],
  ['spawn: into a sealed pocket', 'if (trap > 0){ const [lo, hi] = restBox(A, i); if (sealedAt(world, lo, hi, trap)) continue; }', ''],
  // The kinds (step 4).
  ['explorer: never climbs', 'if (mix(P.seed, i, t, 11) & 3){ const was = down;', 'if (false){ const was = down;'],
  ['explorer: no edge rounded', 'else if (s === HOLD && m === want){ const was = down; down = head ^ 1; head = was; A.hold[i] = ROUND; }', ''],
  ['explorer: presses away', 'const pw = sgn6(down) * X.press', 'const pw = -sgn6(down) * X.press'],
  ['explorer: lands facing anywhere', 'A.down[i] = DOWN; A.heading[i] = along(DOWN, mix(P.seed, i, A.epoch[i], 7) & 3); }', 'A.down[i] = DOWN; }'],
  ['explorer: away past the leash', 'if (over > best){ best = over; dir = 2 * a + (d < 0 ? 1 : 0); }', 'if (over > best){ best = over; dir = 2 * a + (d < 0 ? 0 : 1); }'],
  ['explorer: never lands', 'if (m !== -X.fall) A.hold[i] = HOLD;', ''],
  ['vehicle: steps two', 'const h = A.heading[i], sp = A.speed[i], up = V.step * ONE;', 'const h = A.heading[i], sp = A.speed[i], up = 2 * V.step * ONE;'],
  ['vehicle: never steps', 'if (ground && !sweptHits(world, A, i, 1, up, rooms, stats)){', 'if (false){'],
  ['vehicle: a step unlogged', 'moveAxis(world, A, i, 1, up, rooms, log, stats);\n        moveAxis', 'A.pos[p3 + 1] += up;\n        moveAxis'],
  ['vehicle: no snap down', 'if (ground && drove){', 'if (false){'],
  ['vehicle: turns every tick', 'if (off && (t + i) % V.turnEvery === 0)', 'if (off)'],
  ['vehicle: the long way round', 'A.heading[i] = (A.heading[i] + Math.sign(off)) & 15;', 'A.heading[i] = (A.heading[i] - Math.sign(off)) & 15;'],
  ['vehicle: no gravity', 'let vy = Math.max(-V.fall, A.vel[p3 + 1] - V.gravity), ground = 0;', 'let vy = 0, ground = 0;'],
  ['vehicle: no back-off', 'if (t >= A.calm[i]){ const g', 'if (true){ const g'],
  ['vehicle: away past the leash', '> L.radius * ONE ? headingTo(dx, dz) : -1;', '> L.radius * ONE ? headingTo(-dx, -dz) : -1;'],
  ['shift: last tick stays', 'A.old[3 * i + a] += d[a] * ONE;', ''],
  ['shift: the rooms stay', 'if (A.room[o] <= A.room[o + 3]) for', 'if (false) for'],
  ['spawn: ground kinds anywhere', 'if (A.kind[i] && drop > 0 && 4 * k < 3 * tries', 'if (false && drop > 0 && 4 * k < 3 * tries'],
];
test('every mutant of the core is caught', async t => {
  const src = readFileSync(new URL('../actor-core.js', import.meta.url), 'utf8');
  const dag = pathToFileURL(new URL('../dag-core.js', import.meta.url).pathname).href;
  const dir = mkdtempSync(join(tmpdir(), 'actor-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in actor-core.js`);
      // Numbered: two mutants named alike once shared a file, and the import
      // cache handed the second the first one's module.
      const file = join(dir, `${k}-${name.split(':')[0]}.mjs`);
      writeFileSync(file, src.replace(from, to).replace("from './dag-core.js'", `from '${dag}'`));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      for (const suite of [movesSuite, gridSuite, spawnSuite, leashSuite, spaceSuite, regatherSuite, forwardSuite, trapSuite, () => editSuite(M), kindsSuite, climbSuite, stepSuite, kindLeashSuite, shiftSuite, groundSpawnSuite]){
        try { suite(M); } catch (e) { caught = e; break; }
      }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
