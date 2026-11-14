/* The dungeon (dungeon-core.js) held to what it promises, by checks that
   don't share its arithmetic:

   - **The collapse is a tiling.** Every pair of cells agrees on the face it
     shares (equal sockets, or a stair's mouth on a narrow face), the world's
     edge and the dungeon's top and bottom are closed, and every seed is kept
     (a seeded room's inside faces wide, its edge faces closed or a door; a
     stair cell its stair).
   - **Connecting only opens.** The connect pass turns closed faces into
     narrow ones and rock into corridors, nothing else, and leaves a tiling.
   - **The tiles are what their sockets say.** A closed face has no air in its
     layer of voxels, an open one has some.
   - **The DAG is the voxels.** The world built as a DAG, walked back into a
     dense grid, equals dungeonVoxel at every voxel.
   - **Connected, on foot.** The strongest claim, and the one asked for ("the
     rooms should be all connected"): a walker four voxels tall, stepping one
     voxel up or down at most, standing on floor, cobbles, steps, a gallery, a
     basin's rim or its water, reaches every one of those from any other, and
     every cell that isn't rock has somewhere to stand on that one walk. A
     corridor that ends in a wall, a door too low, a stair too steep or a
     gallery that isn't there each break it. And the dungeon is closed: no air
     in its outer walls or its floor.
   - **The same everywhere.** Golden hashes of the tile table for two worlds:
     a change to the weights, the order or the seeds moves them.
   - **Pruning only closes dead ends** (the second round, dungeon-log §10):
     a pruned cell was a corridor with one arm, the face it opened onto is
     closed, and nothing else changes; what's left ends in a room, a stair,
     a junction or a stub its hash keeps.
   - **The second round's tiles do what they say**, each by a check of its
     own: a tall room's cap is air over the room and rock above; a pit is air
     from the floor it cuts down to a room's floor below; a bridge is a walk
     across its hall; a channel is liquid under air down every arm; a secret
     door is solid, the whole 4 × 8 × 4 doorway its own stone on both sides,
     and secretDoors lists exactly its voxels; the walk holds with secret
     doors open and with them shut (they are never the only way). Spirals
     are held by the walk: a ramp too steep strands its middle.

   Then **mutants of dungeon-core.js's text** (the actor-core way): one string
   replaced in a numbered copy, imported, and run through the suite, which
   must fail. A mutant's text must occur exactly once, so change it with the
   code. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as REAL from '../dungeon-core.js';
import { FULL, EMPTY } from '../dag-core.js';
import { colourOf } from '../colours.js';
import { rgb8, r8, b8 } from '../attr-core.js';

const HERE = dirname(fileURLToPath(import.meta.url));
// The order of the sides, by hand: −x, +x, −z, +z.
const STEP = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const fnv = a => { let h = 0x811c9dc5; for (const v of a){ h ^= v & 0xff; h = Math.imul(h, 16777619); h ^= (v >>> 8) & 0xff; h = Math.imul(h, 16777619); h ^= (v >>> 16) & 0xff; h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };

// The faces of the table's cells: [kind, s0..s3, down, up] from the tile list.
const tileAtCode = (M, code) => code >> M.CODE_SHIFT;
function facesOf(M, N, F, tileAt){
  const C = N * N * F, f = new Int32Array(7 * C);
  for (let c = 0; c < C; c++){ const q = M.TILES[tileAt(c)]; f.set([q.kind, ...q.s, q.down, q.up], 7 * c); }
  return f;
}
const fits = (a, b) => a === b ? a !== 3 : (a === 3 && b === 1) || (a === 1 && b === 3);
function checkTiling(M, N, F, faces, what){
  const at = (x, z, f) => x + N * (z + N * f);
  for (let f = 0; f < F; f++) for (let z = 0; z < N; z++) for (let x = 0; x < N; x++){
    const c = at(x, z, f), s = faces.subarray(7 * c, 7 * c + 7);
    for (let d = 0; d < 4; d++){
      const nx = x + STEP[d][0], nz = z + STEP[d][1];
      if (nx < 0 || nz < 0 || nx >= N || nz >= N){ if (s[1 + d]) throw new Error(`${what}: cell (${x}, ${z}) floor ${f} is open at the world's edge on side ${d}`); continue; }
      const o = faces[7 * at(nx, nz, f) + 1 + (d ^ 1)];
      if (!fits(s[1 + d], o)) throw new Error(`${what}: cells (${x}, ${z}) and (${nx}, ${nz}) on floor ${f} disagree: ${s[1 + d]} against ${o}`);
    }
    const below = f ? faces[7 * at(x, z, f - 1) + 6] : 0, above = f + 1 < F ? faces[7 * at(x, z, f + 1) + 5] : 0;
    if (s[5] !== below || s[6] !== above) throw new Error(`${what}: cell (${x}, ${z}) floor ${f} disagrees with the floor above or below`);
  }
}

/* The dense world, from the DAG alone: a walk that knows only Morton octants. */
function denseOf(store, root, D, H){
  const S = 2 ** D, g = new Uint8Array(S * S * H);
  const keys = store.snapshot().keys;
  const walk = (id, k, x, y, z) => {
    if (id === EMPTY || y >= H) return;
    if (k === 0){ if (id === FULL) g[x + S * (y + H * z)] = 1; else throw new Error('a level-0 node that isn\'t FULL'); return; }
    if (id === FULL) throw new Error('FULL above level 0');
    const o = (id - 2) * 9;
    if (keys[o] !== k) throw new Error(`node ${id} is level ${keys[o]}, not ${k}`);
    const h = 2 ** (k - 1);
    for (let q = 0; q < 8; q++) walk(keys[o + 1 + q], k - 1, x + (q & 1) * h, y + (q >> 1 & 1) * h, z + (q >> 2) * h);
  };
  walk(root, D, 0, 0, 0);
  return g;
}

/* The walk. Material names come from the module; the rest is here. */
const STAND_ON = ['floor', 'cobble', 'step', 'ledge', 'rim', 'liquid', 'bridge'];
function walkCheck(M, plan, what, { secretsOpen = true } = {}){
  const { N, F } = plan, S = N * 16, H = 16 * F + 8;
  const mat = new Uint8Array(S * S * H);
  for (let z = 0; z < S; z++) for (let y = 0; y < H; y++) for (let x = 0; x < S; x++) mat[x + S * (y + H * z)] = M.dungeonVoxel(plan, x, y, z);
  const AIRM = M.MATERIALS.indexOf('air'), on = new Uint8Array(M.MATERIALS.length);
  for (const n of STAND_ON) on[M.MATERIALS.indexOf(n)] = 1;
  // A secret door is walked through when they're open: air to the walker, still wall to the closed test below.
  const SECRET = M.MATERIALS.indexOf('secret'), pass = new Uint8Array(mat.length);
  for (let i = 0; i < mat.length; i++) pass[i] = mat[i] === AIRM || (secretsOpen && mat[i] === SECRET) ? 1 : 0;
  const I = (x, y, z) => x + S * (y + H * z);
  // Closed: no air in the outer walls (inside the dungeon's height) or the bottom layer.
  for (let y = 0; y < 16 * F; y++) for (let t = 0; t < S; t++)
    for (const [x, z] of [[0, t], [S - 1, t], [t, 0], [t, S - 1]]) if (mat[I(x, y, z)] === AIRM) throw new Error(`${what}: air in the outer wall at (${x}, ${y}, ${z})`);
  for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) if (mat[I(x, 0, z)] === AIRM) throw new Error(`${what}: air in the bottom layer at (${x}, 0, ${z})`);
  const stand = (x, y, z) => x >= 0 && z >= 0 && x < S && z < S && y >= 1 && y + 3 < H && on[mat[I(x, y - 1, z)]] &&
    pass[I(x, y, z)] && pass[I(x, y + 1, z)] && pass[I(x, y + 2, z)] && pass[I(x, y + 3, z)];
  const seen = new Int32Array(S * S * H).fill(-1), q = new Int32Array(S * S * H);
  let comps = 0, start = -1;
  for (let i = 0; i < seen.length && start < 0; i++){ const x = i % S, y = (i / S | 0) % H, z = i / (S * H) | 0; if (stand(x, y, z)) start = i; }
  if (start < 0) throw new Error(`${what}: nowhere to stand`);
  let h = 0, t = 0; q[t++] = start; seen[start] = 0;
  while (h < t){
    const i = q[h++], x = i % S, y = (i / S | 0) % H, z = i / (S * H) | 0;
    for (const [dx, dz] of STEP) for (const dy of [0, 1, -1]){
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (!stand(nx, ny, nz)) continue;
      const j = I(nx, ny, nz);
      if (seen[j] < 0){ seen[j] = 0; q[t++] = j; }
    }
  }
  // Every place to stand is on the one walk, and every cell that isn't rock has one
  // (but the middle of a hall's upper floor, which is the hall's air).
  const has = new Uint8Array(N * N * F);
  for (let z = 0; z < S; z++) for (let y = 1; y < H - 3; y++) for (let x = 0; x < S; x++){
    if (!stand(x, y, z)) continue;
    if (seen[I(x, y, z)] < 0) throw new Error(`${what}: (${x}, ${y}, ${z}) can be stood on but not walked to`);
    const f = Math.min(F - 1, (y - 1) >> 4);
    has[(x >> 4) + N * ((z >> 4) + N * f)] = 1;
  }
  for (let c = 0; c < N * N * F; c++){
    const q2 = M.TILES[tileAtCode(M, plan.codes[c])];
    // A hall's upper cell in the middle of the hall is open air: its gallery runs along walls only.
    // A cap is a tall room's top half: there's nothing on it to stand on.
    const open = q2.kind === M.ROOM && q2.down === 1 && q2.s.every(v => v === 2);
    if (q2.kind !== M.ROCK && q2.kind !== M.CAP && !open && !has[c]) throw new Error(`${what}: cell ${c % N}, ${(c / N | 0) % N} on floor ${c / (N * N) | 0} (${M.KIND_NAMES[q2.kind]}) has nowhere to stand on the walk`);
  }
  return { reached: t, mat, S, H };
}

/* The second round's tiles, each against what it says, from the voxels
   (dungeonVoxel) and the table, read by hand. Returns how many of each it saw. */
function featureCheck(M, plan, mat, S, H, what){
  const { N, F, codes } = plan, I = (x, y, z) => x + S * (y + H * z), name = i => M.MATERIALS[mat[i]];
  const seen = { tall: 0, pits: 0, bridges: 0, channels: 0, secrets: 0, spirals: 0 };
  const box = new Uint8Array(S * S * H);
  for (const [x0, y0, z0, x1, y1, z1] of M.secretDoors(plan))
    for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) box[I(x, y, z)] = 1;
  for (let i = 0; i < mat.length; i++) if ((name(i) === 'secret') !== !!box[i]) throw new Error(`${what}: secretDoors and the secret stone disagree at voxel ${i}`);
  for (let c = 0; c < N * N * F; c++){
    const q = M.TILES[tileAtCode(M, codes[c])], v = codes[c] & 255, cx = (c % N) * 16, cz = ((c / N | 0) % N) * 16, f = c / (N * N) | 0, y0 = 16 * f;
    if (q.kind === M.CAP){
      // Air from over the room's dressing (a brazier's flame is at 4) to the cap's y = 7, rock at 8, at the cell's centre.
      for (let y = 16 * (f - 1) + 5; y < y0 + 16; y++) if ((name(I(cx + 7, y, cz + 7)) === 'air') !== (y < y0 + 8)) throw new Error(`${what}: the tall room under cap ${c} isn't a floor and a half at y ${y}`);
      seen.tall++;
    }
    if (q.kind === M.SPIRAL_LO) seen.spirals++;
    if (q.kind === M.ROOM && !q.down && (v & M.V_PIT)){
      // Air from the pit's floor down into the room below, landing on its floor (or a basin's water).
      let y = y0 + 15;
      while (y > y0 - 16 && name(I(cx + 7, y, cz + 7)) === 'air') y--;
      if (y > y0 - 14 || !STAND_ON.includes(name(I(cx + 7, y, cz + 7)))) throw new Error(`${what}: pit ${c} is shut, or lands on ${name(I(cx + 7, y, cz + 7))}, at y ${y}`);
      seen.pits++;
    }
    if (q.kind === M.ROOM && q.down && (v & 3)){
      // A bridge's deck: bridge stone at y 1 with 4 of air over it, across the middle of the cell.
      // (Not within two of a closed side along it: that's the hall's end wall.)
      const alongX = (v & 3) === M.V_BRIDGE_X, lo = q.s[alongX ? 0 : 2] === 2 ? 0 : 2, hi = q.s[alongX ? 1 : 3] === 2 ? 15 : 13;
      for (let a = lo; a <= hi; a++){
        const x = cx + (alongX ? a : 7), z = cz + (alongX ? 7 : a);
        if (!['bridge', 'ledge'].includes(name(I(x, y0 + 1, z))) || [2, 3, 4, 5].some(k => name(I(x, y0 + k, z)) !== 'air')) throw new Error(`${what}: the bridge in cell ${c} has a gap at ${a}`);
      }
      seen.bridges++;
    }
    if (q.kind === M.CORR && (v & M.V_CHANNEL)){
      for (let d = 0; d < 4; d++){
        if (!q.s[d]) continue;
        for (const m of [7, 8]){
          const x = cx + (d === 0 ? 0 : d === 1 ? 15 : m), z = cz + (d === 2 ? 0 : d === 3 ? 15 : m);
          if (name(I(x, y0, z)) !== 'liquid' || name(I(x, y0 + 1, z)) !== 'air') throw new Error(`${what}: corridor ${c}'s channel is dry on side ${d}`);
        }
      }
      seen.channels++;
    }
    if (q.kind === M.ROOM && !q.down) for (let d = 0; d < 4; d++){
      if (!(v >> 4 & 1 << d)) continue;
      // Both halves of the wall carry it, and the whole doorway is secret stone, solid.
      const n = c + [-1, 1, -N, N][d], vn = codes[n] & 255;
      if (!(vn >> 4 & 1 << (d ^ 1))) throw new Error(`${what}: the secret door on side ${d} of cell ${c} is only on one side`);
      for (let t = -2; t < 2; t++) for (let a = 6; a <= 9; a++) for (let y = 2; y <= 9; y++){
        const x = d < 2 ? (d === 0 ? cx + t : cx + 16 + t) : cx + a, z = d < 2 ? cz + a : (d === 2 ? cz + t : cz + 16 + t);
        if (name(I(x, y0 + y, z)) !== 'secret') throw new Error(`${what}: the secret door on side ${d} of cell ${c} isn't solid secret stone at (${x}, ${y0 + y}, ${z})`);
      }
      seen.secrets++;
    }
  }
  return seen;
}

// FNV-1a of the tables' low three bytes a cell, from this file's own fnv.
const GOLDEN = { '8,3,1': 'ca12160b', '10,4,1': 'e254438b' };   // the second round's tiles (2026-11-14); dec14be5 and c1d0336d before

/* The suite: run on the core, and on every mutant. Small worlds, so the
   mutants run in seconds. */
async function suite(M, { quick = false } = {}){
  // The descriptor and its link.
  assert.throws(() => M.dungeonDesc({ D: 8, floors: 17 }));
  assert.deepEqual(M.dungeonFromParam(M.dungeonParam(M.dungeonDesc({ D: 9, floors: 5, seed: 7 })), 7), M.dungeonDesc({ D: 9, floors: 5, seed: 7 }));
  // The tiles' faces against their sockets: closed has no air in its layer, open some.
  // Every tile undressed, and every code the worlds below use, dressing and all.
  const faces = (code, top) => {
    const q = M.TILES[tileAtCode(M, code)];
    if ((q.kind === M.STAIR_LO || q.kind === M.SPIRAL_LO) && top) return;   // never on the top floor: its up isn't closed
    const t = tileAtCode(M, code), m = M.tileKinds(code, top);
    for (let d = 0; d < 4; d++){
      let air = 0;
      for (let a = 0; a < 16; a++) for (let y = 0; y < 16; y++){
        const x = d === 0 ? 0 : d === 1 ? 15 : a, z = d === 2 ? 0 : d === 3 ? 15 : a;
        if (!m[x + 16 * (y + 16 * z)]) air++;
      }
      if (!q.s[d] && air) throw new Error(`tile ${t} (${M.KIND_NAMES[q.kind]} ${q.s}) has air on its closed side ${d}`);
      if (q.s[d] && !air) throw new Error(`tile ${t} (${M.KIND_NAMES[q.kind]} ${q.s}) is shut on its open side ${d}`);
    }
  };
  for (let t = 0; t < M.NT; t++) for (const top of [false, true]) faces(t << M.CODE_SHIFT, top);
  /* The prune by hand: a dead end at a stair's mouth stays (the mouth needs its
     narrow face), and a chain of two dead-end cells off a room goes. No plan
     has the first (the join always gives a stair's mouth cell a second arm),
     so it's built here: one row of N = 4, a stair, then corridors, a room. */
  { const seed = [1, 2, 3, 4, 5, 6, 7, 8].find(s => [0, 1, 2, 3].every(c => M.mix(s, c, 0xdead) % 8));
    const kind = Uint8Array.from([M.STAIR_LO, M.CORR, M.ROCK, M.ROCK, M.ROOM, M.CORR, M.CORR, M.ROCK, ...new Array(8).fill(M.ROCK)]);
    const sock = new Uint8Array(4 * 16);
    sock[4 * 0 + 1] = 3; sock[4 * 1 + 0] = 1;                          // the stair's mouth, and the dead end in it
    sock[4 * 4 + 1] = 1; sock[4 * 5 + 0] = 1; sock[4 * 5 + 1] = 1; sock[4 * 6 + 0] = 1;   // a room's door, two cells of corridor
    M.pruneDeadEnds(4, 1, seed, kind, sock, {});
    assert.deepEqual([...kind.subarray(0, 8)], [M.STAIR_LO, M.CORR, M.ROCK, M.ROCK, M.ROOM, M.ROCK, M.ROCK, M.ROCK], 'the prune by hand');
    assert.equal(sock[4 * 1 + 0], 1, 'the dead end at the stair\'s mouth keeps its arm');
    assert.equal(sock[4 * 4 + 1], 0, 'the room\'s door onto the pruned corridor is closed'); }
  const worlds = quick ? [[8, 4, 1]] : [[8, 3, 1], [8, 4, 1], [8, 4, 2], [8, 2, 5], [8, 4, 11], [9, 3, 3]];   // 8, 4, 1: every second-round tile and both kinds of stair; 8, 4, 11: 3 spirals
  const seen = { tall: 0, pits: 0, bridges: 0, channels: 0, secrets: 0, spirals: 0 };
  for (const [D, F, seed] of worlds){
    const what = `D=${D}, ${F} floors, seed ${seed}`, N = 2 ** (D - 4), desc = M.dungeonDesc({ D, floors: F, seed });
    // The collapse alone, then connected.
    const seeds = M.placeSeeds(N, F, seed), tiles = M.collapse(N, F, seed, seeds), C = N * N * F;
    const before = facesOf(M, N, F, c => tiles[c]);
    checkTiling(M, N, F, before, `${what}, collapsed`);
    const STAIR_KINDS = [M.STAIR_LO, M.STAIR_HI, M.SPIRAL_LO, M.SPIRAL_HI];
    for (let c = 0; c < C; c++){
      const s = before.subarray(7 * c, 7 * c + 7);
      if (seeds.stair[c] >= 0 && s[0] !== STAIR_KINDS[seeds.stair[c] >> 2]) throw new Error(`${what}: a stair seed at cell ${c} isn't its stair`);
      if (seeds.cap[c] && s[0] !== M.CAP) throw new Error(`${what}: a cap seed at cell ${c} isn't a cap`);
      if (seeds.room[c] >= 0){
        const r = seeds.rooms[seeds.room[c]], x = c % N, z = (c / N | 0) % N, inside = [x > r.x, x < r.x + r.w - 1, z > r.z, z < r.z + r.h - 1];
        if (s[0] !== M.ROOM || inside.some((v, d) => v !== (s[1 + d] === 2))) throw new Error(`${what}: room seed ${seeds.room[c]} isn't kept at cell ${c}`);
        if (s[5] !== (seeds.vert[c] & 15) || s[6] !== seeds.vert[c] >> 4) throw new Error(`${what}: a hall or tall seed isn't kept at cell ${c}`);
      }
    }
    // The join, by the module's own pass on arrays made here, then the prune.
    const kind = new Uint8Array(C), sock = new Uint8Array(4 * C), down = new Uint8Array(C), up = new Uint8Array(C);
    for (let c = 0; c < C; c++){ kind[c] = before[7 * c]; for (let d = 0; d < 4; d++) sock[4 * c + d] = before[7 * c + 1 + d]; down[c] = before[7 * c + 5]; up[c] = before[7 * c + 6]; }
    M.connect(N, F, seed, kind, sock, down, up, {});
    const joined = new Int32Array(7 * C);
    for (let c = 0; c < C; c++) joined.set([kind[c], sock[4 * c], sock[4 * c + 1], sock[4 * c + 2], sock[4 * c + 3], down[c], up[c]], 7 * c);
    checkTiling(M, N, F, joined, `${what}, connected`);
    for (let c = 0; c < C; c++){
      const a = before.subarray(7 * c, 7 * c + 7), b = joined.subarray(7 * c, 7 * c + 7);
      const kindOk = a[0] === b[0] || (a[0] === M.ROCK && b[0] === M.CORR);
      if (!kindOk || [1, 2, 3, 4].some(i => a[i] !== b[i] && !(a[i] === 0 && b[i] === 1)) || a[5] !== b[5] || a[6] !== b[6])
        throw new Error(`${what}: connecting changed cell ${c} other than by opening it`);
    }
    const plan = M.dungeonPlan(desc);
    const after = facesOf(M, N, F, c => tileAtCode(M, plan.codes[c]));
    checkTiling(M, N, F, after, `${what}, pruned`);
    // Pruning: a pruned cell was a corridor with one arm and is rock; a face changes only
    // to close onto a pruned cell; no dead end is left but at a stair or by its hash.
    const pruned = c => joined[7 * c] === M.CORR && after[7 * c] === M.ROCK;
    for (let c = 0; c < C; c++){
      const a = joined.subarray(7 * c, 7 * c + 7), b = after.subarray(7 * c, 7 * c + 7), x = c % N, z = (c / N | 0) % N;
      if (a[0] !== b[0] && !pruned(c)) throw new Error(`${what}: pruning changed cell ${c}'s kind from ${a[0]} to ${b[0]}`);
      for (let d = 0; d < 4; d++){
        if (a[1 + d] === b[1 + d]) continue;
        const n = c + STEP[d][0] + N * STEP[d][1];
        if (b[1 + d] !== 0 || !(pruned(c) || pruned(n))) throw new Error(`${what}: pruning changed side ${d} of cell ${c} without a dead end there`);
      }
      if (b[0] === M.CORR && b.subarray(1, 5).reduce((p, v) => p + (v ? 1 : 0), 0) === 1){
        const d = [1, 2, 3, 4].find(i => b[i]) - 1, n = (x + STEP[d][0]) + N * (z + STEP[d][1]) + N * N * (c / (N * N) | 0);
        if (!STAIR_KINDS.includes(after[7 * n]) && M.mix(seed, c, 0xdead) % 8 !== 0) throw new Error(`${what}: a dead end is left at cell ${c}`);
      }
    }
    // Every code the world uses, its dressing included, against its sockets.
    for (const code of new Set(plan.codes)) for (const top of [false, true]) faces(code, top);
    // The DAG, walked back, against the voxels.
    const { store, root } = M.buildDungeon(desc), H = 16 * F + 16, g = denseOf(store, root, D, H), S = 2 ** D;
    for (let z = 0; z < S; z++) for (let y = 0; y < H; y++) for (let x = 0; x < S; x++)
      if (g[x + S * (y + H * z)] !== (M.dungeonVoxel(plan, x, y, z) ? 1 : 0)) throw new Error(`${what}: the DAG and the voxels disagree at (${x}, ${y}, ${z})`);
    const { mat, S: WS, H: WH } = walkCheck(M, plan, what);
    walkCheck(M, plan, `${what}, secret doors shut`, { secretsOpen: false });
    const got = featureCheck(M, plan, mat, WS, WH, what);
    for (const k in seen) seen[k] += got[k];
    const key = `${D},${F},${seed}`;
    if (key in GOLDEN && fnv(plan.codes) !== GOLDEN[key]) throw new Error(`${what}: the table's hash is ${fnv(plan.codes)}, not ${GOLDEN[key]}`);
  }
  // The colour, from the table alone, and refused without a whole one.
  const desc = M.dungeonDesc(quick ? { D: 8, floors: 4, seed: 1 } : { D: 8, floors: 3, seed: 1 }), plan = M.dungeonPlan(desc), field = M.dungeonColour({ ...desc, table: plan.codes }, rgb8);
  assert.throws(() => M.dungeonColour({ ...desc, table: plan.codes.subarray(1) }, rgb8));
  { const bad = plan.codes.slice(); bad[5] = M.NT << M.CODE_SHIFT; assert.throws(() => M.dungeonColour({ ...desc, table: bad }, rgb8)); }
  // Lava only on the bottom floor: a basin's or a channel's liquid on floor 0 is red, elsewhere blue.
  let red = 0, blue = 0;
  const liquid = (c, x, y, z) => {
    const f = c / (plan.N * plan.N) | 0, w = field(x + 0.5, y + 0.5, z + 0.5), r = r8(w), b = b8(w);
    if (f === 0 ? r > b : b > r) f === 0 ? red++ : blue++;
    else throw new Error(`floor ${f}'s liquid at cell ${c} is the wrong one`);
  };
  for (let c = 0; c < plan.codes.length; c++){
    const q = M.TILES[tileAtCode(M, plan.codes[c])], v = plan.codes[c] & 255, x = (c % plan.N) * 16, z = ((c / plan.N | 0) % plan.N) * 16, y = 16 * (c / (plan.N * plan.N) | 0);
    if (q.kind === M.ROOM && !q.down && (v & 3) === M.V_BASIN) liquid(c, x + 7, y + 2, z + 7);
    if (q.kind === M.CORR && (v & M.V_CHANNEL)) liquid(c, x + 7, y, z + 7);
  }
  // Every second-round tile is in the worlds above (so the checks saw something).
  for (const k in seen) if (!seen[k]) throw new Error(`no ${k} in the test worlds`);
  return { red, blue, seen };
}

test('the dungeon keeps its promises (tiling, seeds, opening only, pruning, faces, DAG, the walk, the new tiles)', async t => {
  const r = await suite(REAL);
  assert.ok(r.red > 0 && r.blue > 0, 'no lava and water to check the liquid on');
  t.diagnostic(`second-round tiles seen: ${JSON.stringify(r.seen)}`);
});

test('the collapse never contradicts and every floor joins, over many seeds and sizes', () => {
  for (const D of [8, 9]) for (let F = 1; F <= 6; F++) for (let seed = 1; seed <= (D === 8 ? 24 : 6); seed++){
    const p = REAL.dungeonPlan(REAL.dungeonDesc({ D, floors: F, seed }));
    assert.equal(p.codes.length, (2 ** (D - 4)) ** 2 * F);
  }
  for (const seed of [1, 2, 3]) REAL.dungeonPlan(REAL.dungeonDesc({ D: 10, floors: 6, seed }));
});

test('the same dungeon every run, and in every engine (golden tables)', () => {
  const got = {};
  for (const key of Object.keys(GOLDEN)){
    const [D, F, seed] = key.split(',').map(Number);
    got[key] = fnv(REAL.dungeonPlan(REAL.dungeonDesc({ D, floors: F, seed })).codes);
  }
  assert.deepEqual(got, GOLDEN);
});

test('the colour is the descriptor and its table (colours.js)', () => {
  // Every voxel of every material, the second round's included (a field with no colour for one threw).
  { const desc = REAL.dungeonDesc({ D: 8, floors: 4, seed: 1 }), plan = REAL.dungeonPlan(desc), f = colourOf({ ...desc, table: plan.codes }), seen = new Set();
    for (let z = 0; z < 256; z++) for (let y = 0; y < 64; y++) for (let x = 0; x < 256; x++){
      const m = REAL.dungeonVoxel(plan, x, y, z);
      if (!m) continue;
      seen.add(m);
      const w = f(x + 0.5, y + 0.5, z + 0.5);
      if (!(Number.isInteger(w) && w >= 0 && w < 2 ** 24)) throw new Error(`no colour for ${REAL.MATERIALS[m]} at ${x}, ${y}, ${z}`);
    }
    assert.equal(seen.size, REAL.MATERIALS.length - 1, `materials never seen: ${REAL.MATERIALS.filter((_, i) => i && !seen.has(i))}`); }
  const desc = REAL.dungeonDesc({ D: 8, floors: 2, seed: 3 }), plan = REAL.dungeonPlan(desc);
  const f = colourOf({ ...desc, table: plan.codes });
  for (let i = 0; i < 2000; i++){
    const x = (i * 37) % 256, y = (i * 11) % 40, z = (i * 101) % 256, w = f(x + 0.5, y + 0.5, z + 0.5);
    assert.ok(Number.isInteger(w) && w >= 0 && w < 2 ** 24);
  }
});

/* Each mutant: [name, the text, what replaces it]. */
const MUTANTS = [
  ['one side opened', 'for (const [u, e] of [[c, d], [n, d ^ 1]])', 'for (const [u, e] of [[c, d]])'],
  ['no tunnel', 'if (ra !== rb){ parent[ra] = rb; carve(e); tunnels++; }', 'if (ra !== rb){ parent[ra] = rb; tunnels++; }'],
  ['open edge', 'const edge = [x === 0, x === N - 1,', 'const edge = [x === 0, x === N,'],
  ['steep stair', 'if (g <= 2 + t){', 'if (g <= 3 + t){'],
  ['no gallery', 's[d] !== 2 && ds[d] <= 5', 's[d] !== 2 && ds[d] <= 1'],
  ['low door', 'door && y >= 2 && y <= 9 ? AIR', 'door && y >= 2 && y <= 4 ? AIR'],
  ['low corridor', 'const h = top ? 15 : 9;', 'const h = top ? 15 : 4;'],
  ['last tile', 'if ((r -= Wt[t]) < 0) break;', 'r -= Wt[t];'],
  ['no top floor', 'return y < F ? nodeOf(', 'return y < F - 1 ? nodeOf('],
  ['lava above', 'const lava = f === 0 && F >= 3', 'const lava = f === 1 && F >= 3'],
  ['loose table', '(table[c] >> CODE_SHIFT) < NT', '(table[c] >> CODE_SHIFT) <= NT'],
  ['loose seed', 'inside[d] ? v === 2 : v < 2', 'inside[d] ? v === 2 : v <= 2'],
  ['no stair headroom', 'else if (g <= 10 + t ||', 'else if (g <= 4 + t ||'],
  ['basin wall', "put(x, 2, z, x === 4 || x === 11 || z === 4 || z === 11 ? M_RIM : M_LIQUID);", "{ put(x, 2, z, x === 4 || x === 11 || z === 4 || z === 11 ? M_RIM : M_LIQUID); put(x, 3, z, x === 4 || x === 11 || z === 4 || z === 11 ? M_RIM : AIR); }"],
  // The second round's (dungeon-log §10).
  ['no prune', 'pruneDeadEnds(N, F, seed, kind, sock, stats);', ''],
  ['prune a stair\'s mouth', 'if (isStairKind(kind[n])) continue;', ''],
  ['one-sided prune', 'sock[4 * c + d] = 0; sock[4 * n + (d ^ 1)] = 0; pruned++;', 'sock[4 * c + d] = 0; pruned++;'],
  ['open cap', 'put(x, y, z, wall ? M_WALL : AIR);', 'put(x, y, z, AIR);'],
  ['low cap', 'for (let y = 0; y < 8; y++) put(', 'for (let y = 0; y < 2; y++) put('],
  ['steep spiral', '2 + Math.floor(17 * (a - SPIRAL_A0)', '2 + Math.floor(68 * (a - SPIRAL_A0)'],
  ['spiral shut', 'if (ds === 0 && mid(al)) for', 'if (ds === 0 && al < 0) for'],
  ['shut pit', 'if (!edge) put(x, 0, z, AIR);', ''],
  ['open secret', 'put(x, y, z, y >= 2 && y <= 9 ? M_SECRET :', 'put(x, y, z, y >= 2 && y <= 9 ? AIR :'],
  ['half a secret', 'v[c] |= V_SECRET << d; v[n] |= V_SECRET << (d ^ 1);', 'v[c] |= V_SECRET << d;'],
  ['dry channel', 'if (ch){ put(x, 0, z, M_LIQUID); put(x, 1, z, AIR); }', 'if (ch){ put(x, 0, z, M_LIQUID); }'],
  ['no bridge', 'onBridge = b && across >= 5 && across <= 10', 'onBridge = b && across >= 5 && across <= 4'],
];
test('every mutant of the core is caught', async t => {
  const src = readFileSync(join(HERE, '..', 'dungeon-core.js'), 'utf8');
  const dag = pathToFileURL(join(HERE, '..', 'dag-core.js')).href;
  const dir = mkdtempSync(join(tmpdir(), 'dungeon-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in dungeon-core.js`);
      const file = join(dir, `dungeon-mutant-${k}.mjs`);
      writeFileSync(file, src.replace(from, to).replace("from './dag-core.js'", `from '${dag}'`));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { await suite(M, { quick: true }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
