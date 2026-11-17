/* The city (city-core.js) held to what it promises, by checks that don't
   share its arithmetic:

   - **The DAG is the voxels.** The city built as a DAG (with the build's
     periodic memo and its empty skip), walked back into a dense grid by
     Morton octants alone, equals cityVoxel at every voxel.
   - **Every room can be entered** (what was asked for). A walker two voxels
     square and five tall (stricter than walk-core's 1.5 × 4.5), standing on
     floor, steps, paving, grass, roof and the like, stepping a voxel up or
     down at most, starts on the street round each building and must reach
     every place to stand inside or on top of it: every room on every storey,
     the core's landings, the terraces and the roof. A door too low, a stair
     too steep, a slab with no hole over the flight, a landing with no door
     or a room no door reaches each break it.
   - **The streets join everything.** The same walker on the ground and the
     first storeys of the whole world reaches every place to stand from a
     road: sidewalks, parks, ponds, plazas, courtyards and every building's
     ground floor. Every outdoor tile has somewhere to stand, and no pond's
     water touches a road.
   - **No window can be stepped through.** Above the ground storey, every
     opening in an outside wall that isn't a door has a sill two voxels high
     and is four tall at most; a wall against another building has none.
   - **The districts are there.** Every district and every kind of building
     at D = 11, every tower shape at D = 12; downtown's towers are the tallest.
   - **The same everywhere.** Golden hashes of the plan (the buildings and
     their measures) for three worlds.

   Then **mutants of city-core.js's text** (the dungeon-core way): one string
   replaced in a numbered copy, imported, and run through the quick suite,
   which must fail. A mutant's text must occur exactly once, so change it
   with the code. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as REAL from '../city-core.js';
import { FULL, EMPTY, createCounts } from '../dag-core.js';
import { colourOf } from '../colours.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const fnv = a => { let h = 0x811c9dc5; for (const v of a){ for (let s = 0; s < 32; s += 8){ h ^= (v >>> s) & 0xff; h = Math.imul(h, 16777619); } } return (h >>> 0).toString(16); };

/* The dense world, from the DAG alone: a walk that knows only Morton octants. */
function denseOf(store, root, D, H){
  const S = 2 ** D, g = new Uint8Array(S * S * H), keys = store.snapshot().keys;
  const walk = (id, k, x, y, z) => {
    if (id === EMPTY || y >= H) return;
    if (k === 0){ if (id !== FULL) throw new Error('a level-0 node that isn\'t FULL'); g[x + S * (y + H * z)] = 1; return; }
    if (id === FULL) throw new Error('FULL above level 0');
    const o = (id - 2) * 9;
    if (keys[o] !== k) throw new Error(`node ${id} is level ${keys[o]}, not ${k}`);
    const h = 2 ** (k - 1);
    for (let q = 0; q < 8; q++) walk(keys[o + 1 + q], k - 1, x + (q & 1) * h, y + (q >> 1 & 1) * h, z + (q >> 2) * h);
  };
  walk(root, D, 0, 0, 0);
  return g;
}

/* The walk. Materials by name from the module; the walker and its rules are here. */
const STAND_ON = ['floor', 'step', 'pave', 'grass', 'path', 'plaza', 'yard', 'asphalt', 'line', 'zebra', 'roof', 'water', 'stone', 'fabric'];
const STEPS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
function walkBox(M, plan, x0, y0, z0, sx, sy, sz, isSeed){
  const mat = new Uint8Array(sx * sy * sz), I = (x, y, z) => x + sx * (y + sy * z);
  for (let z = 0; z < sz; z++) for (let y = 0; y < sy; y++) for (let x = 0; x < sx; x++) mat[I(x, y, z)] = M.cityVoxel(plan, x0 + x, y0 + y, z0 + z);
  const on = new Uint8Array(M.MATERIALS.length);
  for (const n of STAND_ON){ const i = M.MATERIALS.indexOf(n); if (i < 0) throw new Error(`no material ${n}`); on[i] = 1; }
  // Two voxels square, five tall: the box's air, and something to stand on under any of its four columns.
  const stand = (x, y, z) => {
    if (x < 0 || z < 0 || x + 1 >= sx || z + 1 >= sz || y < 1 || y + 4 >= sy) return false;
    let held = false;
    for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++){
      if (on[mat[I(x + a, y - 1, z + b)]]) held = true;
      for (let k = 0; k < 5; k++) if (mat[I(x + a, y + k, z + b)]) return false;
    }
    return held;
  };
  const seen = new Uint8Array(sx * sy * sz), q = new Int32Array(sx * sy * sz);
  let t = 0;
  for (let z = 0; z < sz; z++) for (let y = 0; y < sy; y++) for (let x = 0; x < sx; x++)
    if (isSeed(x0 + x, y0 + y, z0 + z) && stand(x, y, z)){ seen[I(x, y, z)] = 1; q[t++] = I(x, y, z); }
  for (let h = 0; h < t; h++){
    const i = q[h], x = i % sx, y = (i / sx | 0) % sy, z = i / (sx * sy) | 0;
    for (const [dx, dz] of STEPS) for (const dy of [0, 1, -1]){
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (!stand(nx, ny, nz)) continue;
      const j = I(nx, ny, nz);
      if (!seen[j]){ seen[j] = 1; q[t++] = j; }
    }
  }
  return { mat, seen, stand, I, reached: t };
}

/* One building, from the street round it: every place to stand over its
   footprint reached, and every room, core landing and roof tile with one.
   Returns how many of each it saw. */
function buildingWalk(M, plan, B, what){
  const NT = plan.NT, x0 = Math.max(0, B.x0 - 1) * 8, z0 = Math.max(0, B.z0 - 1) * 8, x1 = Math.min(NT, B.x0 + B.W + 1) * 8, z1 = Math.min(NT, B.z0 + B.L + 1) * 8;
  let topTy = 0;
  for (let j = 0; j < B.L; j++) for (let i = 0; i < B.W; i++) topTy = Math.max(topTy, plan.top[B.x0 + i + NT * (B.z0 + j)]);
  const y0 = 0, sy = 8 * topTy + 8, sx = x1 - x0, sz = z1 - z0;
  const mine = (x, z) => plan.colB[(x >> 3) + NT * (z >> 3)] === B.id;
  const w = walkBox(M, plan, x0, y0, z0, sx, sy, sz, (x, y, z) => !mine(x, z) && y <= 9);
  const tileHas = new Map();
  for (let z = 0; z < sz; z++) for (let y = 0; y < sy; y++) for (let x = 0; x < sx; x++){
    const wx = x0 + x, wz = z0 + z;
    if (!mine(wx, wz) || y < 9 || !w.stand(x, y, z)) continue;
    if (!w.seen[w.I(x, y, z)]) throw new Error(`${what}: building ${B.id} (${M.TYPE_NAMES[B.type]}): (${wx}, ${y}, ${wz}) can be stood on but not walked to from the street`);
    const key = `${wx >> 3},${(y - 1) >> 3},${wz >> 3}`;
    tileHas.set(key, Math.min(tileHas.get(key) ?? 99, (y - 1) & 7));
  }
  // Every room on every storey, the core's landings, the roof (with a stair house): somewhere to stand at its floor.
  const seen = { rooms: 0, cores: 0, roofs: 0 };
  for (let j = 0; j < B.L; j++) for (let i = 0; i < B.W; i++){
    const tx = B.x0 + i, tz = B.z0 + j;
    // Closed above: over a column's highest room or core tile, a roof, a gable or the stair house's roof
    // (a building with its roofs cut off still walks, so the walk alone can't tell).
    let high = 0;
    for (let ty = 1; ty < topTy + 2; ty++){ const k = M.kindOfCode(M.codeAt(plan, tx, ty, tz)); if (k === M.K_ROOM || k === M.K_CORE) high = ty; }
    if (high){
      const k = M.kindOfCode(M.codeAt(plan, tx, high + 1, tz));
      if (![M.K_ROOF, M.K_GABLE, M.K_CAP].includes(k)) throw new Error(`${what}: building ${B.id} (${M.TYPE_NAMES[B.type]}): tile (${tx}, ${tz}) is open above storey ${high - 1} (${M.KIND_NAMES[k]})`);
    }
    for (let ty = 1; ty < topTy; ty++){
      const code = M.codeAt(plan, tx, ty, tz), k = M.kindOfCode(code);
      const want = (k === M.K_ROOM && !(code >> 23 & 1)) || k === M.K_CORE || (k === M.K_ROOF && B.crown !== M.C_GABLE && ty - 1 === B.F);
      if (!want) continue;
      const f = tileHas.get(`${tx},${ty},${tz}`);
      // A core's landing is at its floor; a flight's steps are above it.
      if (f === undefined || (k !== M.K_CORE && f !== 0)) throw new Error(`${what}: building ${B.id} (${M.TYPE_NAMES[B.type]}): tile (${tx}, ${tz}) on storey ${ty - 1} (${M.KIND_NAMES[k]}) has nowhere to stand on the walk`);
      if (k === M.K_ROOM) seen.rooms++; else if (k === M.K_CORE) seen.cores++; else seen.roofs++;
    }
  }
  return seen;
}

/* The world's ground and first storeys, from a road: everything reached,
   and every outdoor tile with somewhere to stand. */
function groundWalk(M, plan, what){
  const NT = plan.NT, S = NT * 8, H = 24;
  const w = walkBox(M, plan, 0, 0, 0, S, H, S, (x, y, z) => x < 16 && z < 16 && y === 8);
  if (!w.reached) throw new Error(`${what}: nowhere to stand on the road in the corner`);
  const has = new Uint8Array(NT * NT);
  for (let z = 0; z < S; z++) for (let y = 1; y < H; y++) for (let x = 0; x < S; x++){
    if (!w.stand(x, y, z)) continue;
    if (!w.seen[w.I(x, y, z)]) throw new Error(`${what}: (${x}, ${y}, ${z}) can be stood on but not walked to from the road`);
    if (y <= 9) has[(x >> 3) + NT * (z >> 3)] = 1;
  }
  for (let c = 0; c < NT * NT; c++) if (plan.colB[c] < 0 && !has[c]) throw new Error(`${what}: outdoor tile (${c % NT}, ${c / NT | 0}) has nowhere to stand on the walk`);
  // Ponds are in parks: no water tile touches the road (a signed shift once put a pond on it,
  // and the walk didn't mind: water is stood on at the asphalt's height).
  const WATER = M.MATERIALS.indexOf('water'), ROADS = ['asphalt', 'line', 'zebra'].map(n => M.MATERIALS.indexOf(n));
  const top = (tx, tz) => M.cityVoxel(plan, 8 * tx + 3, 7, 8 * tz + 3);
  for (let tz = 0; tz < NT; tz++) for (let tx = 0; tx < NT; tx++){
    if (top(tx, tz) !== WATER) continue;
    for (const [dx, dz] of STEPS){
      const nx = tx + dx, nz = tz + dz;
      if (nx >= 0 && nz >= 0 && nx < NT && nz < NT && ROADS.includes(top(nx, nz))) throw new Error(`${what}: water at tile (${tx}, ${tz}) beside the road`);
    }
  }
  return w.reached;
}

/* The window rule, from the codes' documented fields (ext 4–7, door 8–11)
   and the voxels: above the ground storey, an outside wall's openings have
   a sill of two and are four tall at most; against another building, none. */
function windowCheck(M, plan, B, what){
  const NT = plan.NT;
  for (let s = 1; s < B.F; s++) for (let j = 0; j < B.L; j++) for (let i = 0; i < B.W; i++){
    const tx = B.x0 + i, tz = B.z0 + j, code = M.codeAt(plan, tx, s + 1, tz);
    if (M.kindOfCode(code) !== M.K_ROOM) continue;
    const ext = code >> 4 & 15, door = code >> 8 & 15;
    for (let d = 0; d < 4; d++){
      if (!(ext >> d & 1) || door >> d & 1) continue;
      const ox = tx + M.DX[d], oz = tz + M.DZ[d], other = ox >= 0 && oz >= 0 && ox < NT && oz < NT ? plan.colB[ox + NT * oz] : -1;
      const party = other >= 0 && other !== B.id;
      for (let a = 0; a < 8; a++){
        const lx = d === 0 ? 0 : d === 1 ? 7 : a, lz = d === 2 ? 0 : d === 3 ? 7 : a;
        let run = 0, worst = 0;
        for (let y = 0; y < 8; y++){
          const m = M.cityVoxel(plan, 8 * tx + lx, 8 * (s + 1) + y, 8 * tz + lz);
          if (m) { run = 0; continue; }
          if (party) throw new Error(`${what}: building ${B.id}'s wall against building ${other} is open at storey ${s}, tile (${tx}, ${tz})`);
          if (y <= 2) throw new Error(`${what}: building ${B.id}'s window at storey ${s}, tile (${tx}, ${tz}) side ${d} has a sill under two`);
          worst = Math.max(worst, ++run);
        }
        if (worst > 4) throw new Error(`${what}: building ${B.id}'s window at storey ${s}, tile (${tx}, ${tz}) side ${d} is ${worst} tall`);
      }
    }
  }
}

// FNV-1a of each world's buildings: type, place, size, storeys, shape, crown, spire.
const planPrint = plan => fnv(plan.buildings.flatMap(B => [B.type, B.x0, B.z0, B.W, B.L, B.F, B.shape + 1, B.crown, B.spire]));
const GOLDEN = { '9,1': 'c9cc7407', '10,1': 'b349e344', '11,1': '24022a6' };   // 2026-11-17

/* The suite: run on the core, and on every mutant (quick). */
async function suite(M, { quick = false } = {}){
  assert.throws(() => M.cityDesc({ D: 8 }));
  assert.throws(() => M.cityDesc({ D: 14 }));
  assert.throws(() => M.cityDesc({ seed: 0 }));
  const seen = { rooms: 0, cores: 0, roofs: 0, buildings: 0 }, types = new Set();
  const walkAll = (plan, what, pickB = () => true) => {
    for (const B of plan.buildings){
      if (!pickB(B)) continue;
      const s = buildingWalk(M, plan, B, what);
      windowCheck(M, plan, B, what);
      for (const k in s) seen[k] += s[k];
      seen.buildings++; types.add(B.type);
    }
  };
  // D = 9: the DAG against the voxels, the ground, the buildings.
  { const desc = M.cityDesc({ D: 9, seed: 1 }), plan = M.cityPlan(desc), what = 'D=9, seed 1';
    const { store, root } = M.buildCity(desc, { plan }), S = 512;
    let H = 0;
    for (let c = 0; c < plan.NT * plan.NT; c++) H = Math.max(H, 8 * plan.top[c]);
    if (quick) H = Math.min(H, 96);
    const g = denseOf(store, root, 9, H);
    for (let z = 0; z < S; z++) for (let y = 0; y < H; y++) for (let x = 0; x < S; x++)
      if (g[x + S * (y + H * z)] !== (M.cityVoxel(plan, x, y, z) ? 1 : 0)) throw new Error(`${what}: the DAG and the voxels disagree at (${x}, ${y}, ${z})`);
    groundWalk(M, plan, what);
    const firstOf = new Set();
    walkAll(plan, what, B => !quick || (!firstOf.has(B.type) && firstOf.add(B.type)));
    if (!quick && planPrint(plan) !== GOLDEN['9,1']) throw new Error(`${what}: the plan's print is ${planPrint(plan)}, not ${GOLDEN['9,1']}`); }
  // D = 10: houses and warehouses (the outskirts), the parks, the ground (which walks every
  // building's two lowest storeys: quick needs it, since a mutant's trap may sit in any of them),
  // and in full every building.
  { const desc = M.cityDesc({ D: 10, seed: 1 }), plan = M.cityPlan(desc), what = 'D=10, seed 1';
    const firstOf = new Set();
    walkAll(plan, what, B => !quick || (!firstOf.has(B.type) && firstOf.add(B.type)));
    groundWalk(M, plan, what); }
  for (const t of [M.TOWER, M.OFFICE, M.APARTMENT, M.HOUSE, M.WAREHOUSE]) if (!types.has(t)) throw new Error(`no ${M.TYPE_NAMES[t]} walked`);
  return seen;
}

test('every room can be entered, the DAG is the voxels, the streets join everything', async t => {
  const seen = await suite(REAL);
  t.diagnostic(`walked: ${JSON.stringify(seen)}`);
  assert.ok(seen.rooms > 1000 && seen.roofs > 50, 'too little walked to mean anything');
});

test('the districts and the kinds of building are there', () => {
  const p11 = REAL.cityPlan(REAL.cityDesc({ D: 11, seed: 1 })), i = p11.info;
  REAL.DISTRICT_NAMES.forEach((n, k) => assert.ok(i.byDistrict[k] > 0, `no ${n} at D = 11`));
  REAL.TYPE_NAMES.forEach((n, k) => assert.ok(i.byType[k] > 0, `no ${n} at D = 11`));
  const i12 = REAL.cityPlan(REAL.cityDesc({ D: 12, seed: 1 })).info;
  REAL.TOWER_NAMES.forEach((n, k) => assert.ok(i12.towers[k] > 0, `no ${n} tower at D = 12`));
  // Downtown's towers are taller than anything else, on average and at the top.
  const mean = bs => bs.reduce((a, B) => a + B.F, 0) / bs.length;
  const towers = p11.buildings.filter(B => B.type === REAL.TOWER), rest = p11.buildings.filter(B => B.type !== REAL.TOWER);
  assert.ok(mean(towers) > 2 * mean(rest), `towers average ${mean(towers)} storeys, the rest ${mean(rest)}`);
  assert.equal(i.tallest.storeys, Math.max(...towers.map(B => B.F)));
  // Every building stands in its own columns, inside the world, under its top.
  for (const p of [p11]) for (const B of p.buildings) for (let j = 0; j < B.L; j++) for (let k = 0; k < B.W; k++){
    if (B.topTier[k + B.W * j] < 0) continue;
    assert.equal(p.colB[B.x0 + k + p.NT * (B.z0 + j)], B.id);
    assert.ok(8 * p.top[B.x0 + k + p.NT * (B.z0 + j)] <= 2 ** p.D, 'a building taller than the world');
  }
});

test('the same city every run, and in every engine (golden prints)', () => {
  const got = {};
  for (const key of Object.keys(GOLDEN)){ const [D, seed] = key.split(',').map(Number); got[key] = planPrint(REAL.cityPlan(REAL.cityDesc({ D, seed }))); }
  assert.deepEqual(got, GOLDEN);
  // And the D = 9 world's DAG: its nodes and voxels (stream.test.js pins the page's to these).
  const b = REAL.buildCity(REAL.cityDesc({ D: 9, seed: 1 }));
  assert.deepEqual([b.store.size, createCounts(b.store).of(b.root)], [3525, 5423681]);
});

test('the colour is the descriptor alone (colours.js)', () => {
  const desc = REAL.cityDesc({ D: 10, seed: 1 }), plan = REAL.cityPlan(desc), f = colourOf(desc), seen = new Set();
  const NT = plan.NT;
  for (let tz = 0; tz < NT; tz++) for (let tx = 0; tx < NT; tx++) for (let ty = 0; ty < plan.top[tx + NT * tz]; ty++){
    const code = REAL.codeAt(plan, tx, ty, tz);
    if (!code) continue;
    const m = REAL.tileMats(code);
    for (let i = 0; i < 512; i++){
      if (!m[i] || seen.has(m[i])) continue;
      seen.add(m[i]);
      const w = f(8 * tx + (i & 7) + 0.5, 8 * ty + (i >> 3 & 7) + 0.5, 8 * tz + (i >> 6) + 0.5);
      if (!(Number.isInteger(w) && w >= 0 && w < 2 ** 24)) throw new Error(`no colour for ${REAL.MATERIALS[m[i]]}`);
    }
  }
  assert.equal(seen.size, REAL.MATERIALS.length - 1, `materials never seen: ${REAL.MATERIALS.filter((_, i) => i && !seen.has(i))}`);
  // Air in a coarse cell still gets a colour, and the field is the same twice.
  for (let i = 0; i < 4000; i++){
    const x = (i * 37) % 1024 + 0.5, y = (i * 11) % 400 + 0.5, z = (i * 101) % 1024 + 0.5, w = f(x, y, z);
    assert.ok(Number.isInteger(w) && w >= 0 && w < 2 ** 24);
    assert.equal(w, colourOf(desc)(x, y, z));
  }
});

/* Each mutant: [name, the text, what replaces it]. */
const MUTANTS = [
  ['steep stair', 'm = y <= 1 + i ? M_STEP : AIR;', 'm = y <= 2 + i ? M_STEP : AIR;'],
  ['no headroom', '(below === 0 ? Z >= 4 && Z <= 10 : Z >= 5 && Z <= 11)', '(below === 0 ? Z >= 4 && Z <= 5 : Z >= 10 && Z <= 11)'],
  ['one door in the core', 'const doorway = qx === 0 && X === 0', 'const doorway = qx === 0 && qz === 0 && X === 0'],
  ['one door onto the core', 'door[ci - 1 + W * cj] |= 2; door[ci - 1 + W * (cj + 1)] |= 2;', 'door[ci - 1 + W * cj] |= 2;'],
  ['a door on one side', 'door[k] |= 1 << d; door[i + DX[d] + W * (j + DZ[d])] |= 1 << (d ^ 1);', 'door[k] |= 1 << d;'],
  ['no tree of doors', 'openDoor(e.edges[pick(mix(h, e.key, 0xd00), e.edges.length)]);', ''],
  ['low door', 'o = y >= 1 && y <= 6 ? 1 : 0;', 'o = y >= 1 && y <= 4 ? 1 : 0;'],
  ['tall window', 'case S_PAIR: return (a === 1 || a === 2 || a === 5 || a === 6) && y >= 3 && y <= 6', 'case S_PAIR: return (a === 1 || a === 2 || a === 5 || a === 6) && y >= 2 && y <= 6'],
  ['no street door', 'door[sideTile(T, B.front)] |= 1 << B.front;', ''],
  ['no terrace door', 'if (back[d]) door[sideTile(T, d)] |= 1 << d;', 'if (back[d] && false) door[sideTile(T, d)] |= 1 << d;'],
  ['no stair house', 'if (ts === last && isCoreCol(B, wx, wz)){ out[k] = coreCode(', 'if (false){ out[k] = coreCode('],
  ['no floor', '} else m = y === 0 && !vd ? M_FLOOR : AIR;', '} else m = y === 0 && vd ? M_FLOOR : AIR;'],
  // (A low crown can't be a mutant: crowns are drawn in the layers over the street level only, so none reaches a head.)
  ['a trunk filling its tile', 'else if (f === F_TRUNK_BIG) put(3, 4, 3, 4, 1, 7, M_BARK);', 'else if (f === F_TRUNK_BIG) put(1, 6, 1, 6, 1, 7, M_BARK);'],
  ['deep pond', 'out[I8(x, 6, z)] = M_WATER; out[I8(x, 7, z)] = M_WATER;', 'out[I8(x, 6, z)] = M_WATER;'],
  ['windows on a party wall', 'if (o >= 0 && o !== B.id) blank |= 1 << d;', 'if (o >= 0 && o === B.id) blank |= 1 << d;'],
  ['shop fronts upstairs', 'const style = ground ? B.groundStyle : B.styles[t];', 'const style = B.groundStyle;'],
  ['band from the first storey', 'lo0[c] = 1 + T.s0 + 1;', 'lo0[c] = 1 + T.s0;'],
  ['band past the top', 'y1 <= hiP[m][c];', 'y1 <= hiP[m][c] + 1;'],
  ['roof cut off', 'top[c] = columnTop(B, i, j) + 1;', 'top[c] = columnTop(B, i, j);'],
  ['divider across the landing', '(X === 7 || X === 8) && Z >= 4 && Z <= 11', '(X === 7 || X === 8) && Z >= 4 && Z <= 13'],
  ['no road', '      out[I8(x, 7, z)] = m;', '      out[I8(x, 7, z)] = AIR;'],
  ['furniture against the wall', 'else put(3, 4, 3, 4, 1, 2, M_FURN);', 'else put(1, 6, 3, 4, 1, 2, M_FURN);'],
  ['a signed shift', 'qz = pick(h >>> 1, 2)', 'qz = (h >> 1) % 2'],
  ['no mezzanine', 'vd: voidHall && !nearCore ? 1 : 0', 'vd: voidHall ? 1 : 0'],
  ['a wide bed', 'put(3, 4, 2, 5, 1, 1, M_FABRIC); put(3, 4, 2, 2, 2, 2, M_FABRIC);', 'put(2, 5, 2, 4, 1, 1, M_FABRIC); put(2, 5, 2, 2, 2, 2, M_FABRIC);'],
];
test('every mutant of the core is caught', async t => {
  const src = readFileSync(join(HERE, '..', 'city-core.js'), 'utf8');
  const dag = pathToFileURL(join(HERE, '..', 'dag-core.js')).href;
  const dir = mkdtempSync(join(tmpdir(), 'city-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in city-core.js`);
      const file = join(dir, `city-mutant-${k}.mjs`);
      writeFileSync(file, src.replace(from, to).replace("from './dag-core.js'", `from '${dag}'`));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { await suite(M, { quick: true }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
