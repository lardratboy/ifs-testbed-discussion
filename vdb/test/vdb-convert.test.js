/* vdb/vdb-convert.js against a dense oracle. For each case (a grid of the
   fixtures, a rule, a sampling, a depth or native, the up axis) every voxel
   of the world is sampled the plain way, by the reader's probe (held to
   OpenVDB in vdb-core.test.js) and arithmetic written here: the solid's box
   by scanning the grid, the fit, the point each voxel asks, nearest or
   trilinear. That dense world, built by fromDense in the converter's own
   store, must be the converter's root by id: so every cell fromField
   declared full or empty from a box query or the multilinear hull was.
   The skin the same way (a solid voxel with a face on air or the world's
   edge), and every word, in a Morton order made here bit by bit, against a
   colour worked out here: Cd through 1/2.2, Blender's channels divided by
   density, a heat ramp over another grid's voxels (through world space).

   With gamma off (README question 5) the linear colour is the word as it
   stands.

   Point grids (OpenVDB 14's, held to OpenVDB in vdb-core.test.js): the
   world each conversion writes, read back from its file into a store of
   its own (importSame, id for id), must be the dense world made here from
   the points: each point's world position by the grid's matrix written
   out, turned for z-up, the fit as convert/'s clouds' (restated), the
   kernel stamped round each kept voxel, points under the opacity dropped;
   native puts a point's own voxel one for one. Every word (eight bits, so
   the file keeps it) is the mean colour of the points in the smallest
   cube round the voxel holding any, through 1/2.2 or not.

   Then the whole conversion: files read back, the CLI's files the same
   bytes, the defaults each fixture gets, refusals, and mutants of
   vdb-convert.js's text (each caught, its text once in the file). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync, mkdtempSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { createStore, importSame } from '../../dag-core.js';
import { readVdag } from '../../vdag-core.js';
import { rgb8 } from '../../attr-core.js';
import { inspectVdb, readGrid, readPoints, bytesSource } from '../vdb-core.js';
import { writeVdb } from './vdb-fixture.js';

const HERE = dirname(fileURLToPath(import.meta.url)), CONV = join(HERE, '..', 'vdb-convert.js'), FIX = join(HERE, 'fixtures');
const V0 = await import(process.env.VDB_CONVERT ?? CONV);
/* A block of solid tiles (64³, fog at 1) round one leaf (at 40, 40, 40)
   whose voxels are 1 too but for a 2³ hole of inactive zeros: the hole is
   only seen if a leaf's range counts its inactive voxels, since natively a
   level-5 cell (grid x and z 32–63, y 27–58) holds the leaf and nothing
   but solid round it. (In a 32³ block no cell inside held the whole leaf.) */
const SYNTH = {
  'holes.vdb': () => {
    const voxels = new Map(), tiles = [];
    for (let i = 0; i < 512; i++){
      const x = 40 + (i >> 6), y = 40 + (i >> 3 & 7), z = 40 + (i & 7), hole = x >= 43 && x <= 44 && y >= 43 && y <= 44 && z >= 43 && z <= 44;
      voxels.set(`${x},${y},${z}`, { v: hole ? 0 : 1, on: !hole });
    }
    for (let x = 0; x < 64; x += 8) for (let y = 0; y < 64; y += 8) for (let z = 0; z < 64; z += 8) if (x !== 40 || y !== 40 || z !== 40) tiles.push({ level: 2, origin: [x, y, z], v: 1, on: true });
    return writeVdb([{ name: 'holes', value: 'float', class: 'fog volume', compression: 6, voxels, tiles }]);
  },
};
const load = async f => { const src = bytesSource(SYNTH[f] ? SYNTH[f]() : new Uint8Array(readFileSync(join(FIX, f)))); return { src, file: await inspectVdb(src) }; };

/* ---- the oracle ------------------------------------------------------------------------ */
// g at a grid voxel, as the rule says, from the probe.
function gOf(tree, mode, thr){
  const out = new Float64Array(tree.comps);
  return (x, y, z) => {
    const act = tree.probe(x, y, z, out), v = tree.comps === 3 ? Math.hypot(out[0], out[1], out[2]) : out[0];
    return mode === 'active' ? (act ? 1 : -1) : mode === 'inside' ? thr - v : v - thr;
  };
}
// The solid's box: every voxel of every leaf, every tile, scanned.
function solidBoxOf(tree, g){
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], L = 1 << tree.leafLog2;
  const see = (x, y, z) => { if (g(x, y, z) > 0){ const p = [x, y, z]; for (let k = 0; k < 3; k++){ lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } } };
  for (let j = 0; j < tree.leafCount; j++){ const [ox, oy, oz] = tree.leafOrigin.subarray(3 * j, 3 * j + 3); for (let x = 0; x < L; x++) for (let y = 0; y < L; y++) for (let z = 0; z < L; z++) see(ox + x, oy + y, oz + z); }
  for (const node of tree.nodes){
    const below = 2 ** tree.total[node.level + 1], n = node.log2, M = (1 << n) - 1;
    for (let i = 0; i < node.child.length; i++) if (node.child[i] < 0){
      const o = [node.origin[0] + (i >> 2 * n) * below, node.origin[1] + ((i >> n) & M) * below, node.origin[2] + (i & M) * below];
      if (g(...o) > 0) for (let k = 0; k < 3; k++){ lo[k] = Math.min(lo[k], o[k]); hi[k] = Math.max(hi[k], o[k] + below - 1); }
    }
  }
  return { lo, hi };
}
// The fit, written out: per world axis the grid axis it reads, its sign, its offset; then p.
function frame(box, D, native, up){
  const n = [0, 1, 2].map(a => box.hi[a] - box.lo[a] + 1), side = 2 ** D;
  const axes = up === 'z' ? [[0, 1], [2, 1], [1, -1]] : [[0, 1], [1, 1], [2, 1]];
  const m = axes.map(([s]) => n[s]);
  let s, off;
  if (native){ s = 1; off = [Math.floor((side - m[0]) / 2), Math.max(1, Math.round(0.04 * side)), Math.floor((side - m[2]) / 2)]; }
  else { s = 0.92 * side / Math.max(...m); off = [(side - m[0] * s) / 2, 0.04 * side, (side - m[2] * s) / 2]; }
  const inv = 1 / s;
  return (v, P) => {
    for (let a = 0; a < 3; a++){
      const [src, sign] = axes[a], q = (v[a] + 0.5 - off[a]) * inv;
      P[src] = sign > 0 ? box.lo[src] - 0.5 + q : box.hi[src] + 0.5 - q;
    }
    return P;
  };
}
function sampleSolid(g, P, near){
  if (near) return g(Math.floor(P[0] + 0.5), Math.floor(P[1] + 0.5), Math.floor(P[2] + 0.5)) > 0;
  const I = P.map(Math.floor), T = P.map((p, a) => p - I[a]);
  let sum = 0;
  for (let c = 0; c < 8; c++){
    let w = 1;
    for (let a = 0; a < 3; a++) w *= c >> a & 1 ? T[a] : 1 - T[a];
    if (w === 0) continue;
    sum += w * g(I[0] + (c & 1), I[1] + (c >> 1 & 1), I[2] + (c >> 2 & 1));
  }
  return sum > 0;
}
const morton = (x, y, z) => { let k = 0; for (let b = 0; b < 11; b++) k += ((x >> b & 1) + 2 * (y >> b & 1) + 4 * (z >> b & 1)) * 8 ** b; return k; };
// A colour sampler written out: the grid's index from the shape's through both maps (scale and translate only here), active voxels weighted.
function colourSampler(tree, info, shapeInfo, near){
  const a = shapeInfo.transform.matrix, b = info.transform.matrix, out = new Float64Array(tree.comps);
  const same = a.every((v, k) => v === b[k]);
  return P => {
    const q = same ? P : [0, 1, 2].map(k => ((P[k] * a[5 * k] + a[12 + k]) - b[12 + k]) / b[5 * k]);
    if (!near){
      const I = q.map(Math.floor), T = q.map((p, k) => p - I[k]), acc = new Float64Array(tree.comps);
      let sw = 0;
      for (let c = 0; c < 8; c++){
        const w = (c & 1 ? T[0] : 1 - T[0]) * (c & 2 ? T[1] : 1 - T[1]) * (c & 4 ? T[2] : 1 - T[2]);
        if (w === 0 || !tree.probe(I[0] + (c & 1), I[1] + (c >> 1 & 1), I[2] + (c >> 2 & 1), out)) continue;
        sw += w; for (let k = 0; k < tree.comps; k++) acc[k] += w * out[k];
      }
      if (sw > 0) return [...acc].map(v => v / sw);
    }
    tree.probe(...q.map(v => Math.floor(v + 0.5)), out);
    return [...out];
  };
}
const HEAT = [[0, 0, 0, 0], [0.25, 0.45, 0.02, 0.02], [0.5, 0.9, 0.25, 0.02], [0.75, 1, 0.72, 0.1], [1, 1, 1, 0.92]];
const c8 = v => Math.min(255, Math.max(0, Math.round(v)));
const srgbOn = v => c8(255 * Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2)), linear = v => c8(255 * Math.min(1, Math.max(0, v)));

/* One case, checked whole. Returns what it built, for the totals. */
async function caseCheck(V, { f, grid, mode, thr, sampling = 'trilinear', D, native = false, up = 'y', colour = null, gamma = true }){
  const srgb = gamma ? srgbOn : linear;
  const { src, file } = await load(f), info = file.grids.find(g => g.uniqueName === grid), tree = await readGrid(src, file, info);
  const near = sampling === 'nearest' || mode === 'active', g = gOf(tree, mode, thr), box = solidBoxOf(tree, g);
  const field = V.fieldOf(tree, mode, thr), what = `${f} ${grid} ${mode} ${sampling} ${native ? 'native' : `D = ${D}`}${up === 'z' ? ' z-up' : ''}`;
  assert.deepEqual(field.solidBox(), box, `${what}: the solid's box`);
  if (native) D = V.nativeDepth(box, up);
  const fr = V.frameOf(box, D, { native, up }), store = createStore();
  const b = V.buildDepth(field, fr, { sampling, store });
  const side = 2 ** D, occ = new Uint8Array(side ** 3), P = [0, 0, 0], at = frame(box, D, native, up);
  let solid = 0;
  for (let z = 0; z < side; z++) for (let y = 0; y < side; y++) for (let x = 0; x < side; x++)
    if (sampleSolid(g, at([x, y, z], P), near)){ occ[x + side * (y + side * z)] = 1; solid++; }
  assert.ok(solid > 0, `${what}: something solid`);
  assert.equal(b.root, store.fromDense(occ, side).root, `${what}: the world isn't the dense world`);
  const skin = new Uint8Array(side ** 3), keys = [];
  const on = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < side && y < side && z < side && occ[x + side * (y + side * z)];
  for (let z = 0; z < side; z++) for (let y = 0; y < side; y++) for (let x = 0; x < side; x++)
    if (on(x, y, z) && !(on(x - 1, y, z) && on(x + 1, y, z) && on(x, y - 1, z) && on(x, y + 1, z) && on(x, y, z - 1) && on(x, y, z + 1))){ skin[x + side * (y + side * z)] = 1; keys.push([morton(x, y, z), x, y, z]); }
  assert.equal(b.skin, store.fromDense(skin, side).root, `${what}: the skin isn't the dense skin`);
  if (native){
    // One world voxel a grid voxel: as many solid as the grid has.
    let n = 0;
    for (let x = box.lo[0]; x <= box.hi[0]; x++) for (let y = box.lo[1]; y <= box.hi[1]; y++) for (let z = box.lo[2]; z <= box.hi[2]; z++) n += g(x, y, z) > 0;
    assert.equal(solid, n, `${what}: native holds the grid's solid voxels one for one`);
  }
  if (colour){
    const C = V.parseColour(colour, file), trees = [];
    for (const cg of [...C.grids, ...(C.divide ? [C.divide] : [])]) trees.push(cg === info ? tree : await readGrid(src, file, cg));
    const count = keys.length, words = V.wordsOf(store, b.skin, D, count, b.pointOf, C, trees, info, { sampling, gamma });
    keys.sort((p, q) => p[0] - q[0]);
    const S = C.grids.map((cg, k) => colourSampler(trees[k], cg, info, sampling === 'nearest')), div = C.divide ? colourSampler(trees[3], C.divide, info, sampling === 'nearest') : null;
    let range = null;
    if (C.kind === 'heat' || C.kind === 'grey'){
      let lo = Infinity, hi = -Infinity; const out = new Float64Array(1), t = trees[0], LS = 512;
      for (let j = 0; j < t.leafCount; j++) for (let i = 0; i < LS; i++){
        const [ox, oy, oz] = t.leafOrigin.subarray(3 * j, 3 * j + 3);
        if (t.probe(ox + (i >> 6), oy + (i >> 3 & 7), oz + (i & 7), out)){ lo = Math.min(lo, out[0]); hi = Math.max(hi, out[0]); }
      }
      // Active tiles count too (a fog's constant block is tiles): asked at each tile's corner.
      for (const node of t.nodes){
        const below = 2 ** t.total[node.level + 1], n = node.log2, M = (1 << n) - 1;
        for (let i = 0; i < node.child.length; i++) if (node.child[i] < 0 && t.probe(node.origin[0] + (i >> 2 * n) * below, node.origin[1] + ((i >> n) & M) * below, node.origin[2] + (i & M) * below, out)){ lo = Math.min(lo, out[0]); hi = Math.max(hi, out[0]); }
      }
      range = [lo, hi];
    }
    const sameMap = C.grids.every(cg => cg.transform.matrix.every((v, k) => v === info.transform.matrix[k]));
    let off = 0;
    for (const [k, [, x, y, z]] of keys.entries()){
      const Q = at([x, y, z], [0, 0, 0]);
      let rgb;
      if (C.kind === 'vec3') rgb = S[0](Q).map(srgb);
      else if (C.kind === 'rgb'){ const d = div ? div(Q)[0] : 1; rgb = S.map(s => s(Q)[0]).map(c => srgb(div && d > 1e-6 ? c / d : c)); }
      else {
        let t = (S[0](Q)[0] - range[0]) / (range[1] - range[0]); t = Math.min(1, Math.max(0, t));
        let c = HEAT.at(-1).slice(1);
        if (C.kind === 'grey') c = [t, t, t];
        else for (let i = 1; i < HEAT.length; i++) if (t <= HEAT[i][0]){ const u = (t - HEAT[i - 1][0]) / (HEAT[i][0] - HEAT[i - 1][0]); c = [1, 2, 3].map(q => HEAT[i - 1][q] + (HEAT[i][q] - HEAT[i - 1][q]) * u); break; }
        rgb = c.map(v => c8(255 * v));
      }
      const w = words[k], got = [w & 255, w >> 8 & 255, w >> 16 & 255];
      // Through another grid's map the two inverses round differently: a step at most, and rarely.
      const d = Math.max(...got.map((v, i) => Math.abs(v - rgb[i])));
      if (sameMap ? d !== 0 : d > 1) assert.fail(`${what}: skin voxel ${k} (${x}, ${y}, ${z}) is ${got}, not ${rgb}`);
      if (d) off++;
    }
    if (!sameMap) assert.ok(off <= count / 100, `${what}: ${off} of ${count} words a step off`);
    return { solid, skin: count };
  }
  return { solid, skin: keys.length };
}
export const CASES = [
  { f: 'pyvdb-grids.vdb', grid: 'sphere', mode: 'inside', thr: 0, D: 6 },
  { f: 'pyvdb-grids.vdb', grid: 'sphere_half', mode: 'inside', thr: 0.25, D: 6, sampling: 'nearest' },
  { f: 'pyvdb-grids.vdb', grid: 'sphere', mode: 'inside', thr: 0, native: true },
  { f: 'pyvdb-grids.vdb', grid: 'sphere', mode: 'active', thr: 0, D: 5 },
  { f: 'pyvdb-grids.vdb', grid: 'density', mode: 'above', thr: 0.05, D: 6, colour: 'grid:Cd' },
  { f: 'pyvdb-grids.vdb', grid: 'density', mode: 'above', thr: 0.5, D: 7, colour: 'heat:temperature' },
  { f: 'pyvdb-grids.vdb', grid: 'density', mode: 'above', thr: 0.05, native: true, sampling: 'nearest', colour: 'grey:density' },
  { f: 'pyvdb-grids.vdb', grid: 'vel', mode: 'above', thr: 1.5, D: 5 },
  // Any density at all: an edge leaf's active voxels are all over it and its inactive zeros aren't.
  { f: 'pyvdb-grids.vdb', grid: 'density', mode: 'above', thr: 1e-4, D: 6 },
  { f: 'pyvdb-grids.vdb', grid: 'density', mode: 'above', thr: 1e-4, native: true, sampling: 'nearest' },
  { f: 'pyvdb-grids.vdb', grid: 'mask', mode: 'active', thr: 0, D: 6 },
  { f: 'holes.vdb', grid: 'holes', mode: 'above', thr: 0.5, native: true },
  { f: 'holes.vdb', grid: 'holes', mode: 'above', thr: 0.5, native: true, sampling: 'nearest' },
  // Integers −3 to 3 over 0: whole voxels at g = 0 exactly, which are air, beside solid ones.
  { f: 'pyvdb-grids.vdb', grid: 'ids', mode: 'above', thr: 0, native: true },
  { f: 'pyvdb-grids.vdb', grid: 'ids', mode: 'above', thr: 0, D: 6 },
  { f: 'blender-smoke-blosc.vdb', grid: 'density', mode: 'above', thr: 0.05, D: 6, up: 'z', colour: 'rgb:color_r,color_g,color_b/density' },
  { f: 'blender-smoke-zip.vdb', grid: 'density', mode: 'above', thr: 0.2, native: true, up: 'z', colour: 'rgb:color_r,color_g,color_b' },
  { f: 'blender-smoke-none.vdb', grid: 'flame', mode: 'above', thr: 0.01, D: 5, up: 'z', sampling: 'nearest', colour: 'heat:temperature' },
  // Gamma off: linear colour as it stands (a ramp never had any).
  { f: 'pyvdb-grids.vdb', grid: 'density', mode: 'above', thr: 0.05, D: 6, colour: 'grid:Cd', gamma: false },
  { f: 'blender-smoke-blosc.vdb', grid: 'density', mode: 'above', thr: 0.05, D: 6, up: 'z', colour: 'rgb:color_r,color_g,color_b/density', gamma: false },
  // OpenVDB 14's half grid (file format 225) and its level set.
  { f: 'ovdb14-grids.vdb', grid: 'halfgrid', mode: 'above', thr: 0.5, D: 6 },
  { f: 'ovdb14-grids.vdb', grid: 'sphere', mode: 'inside', thr: 0, native: true },
];

/* ---- point grids ------------------------------------------------------------------------ */
export const POINT_CASES = [
  { grid: 'cloud', D: 6 },
  { grid: 'cloud', D: 7, point: { shape: 'ball', r: 1 }, opacity: 0.4, gamma: false },
  { grid: 'cloud', D: 6, point: { shape: 'cube', r: 2 }, colour: 'none' },
  { grid: 'plain', native: true },
  { grid: 'plain', D: 6, point: { shape: 'cube', r: 1 }, up: 'z' },
  { grid: 'byte', D: 6 },
  { grid: 'byte', native: true, up: 'z' },
  { grid: 'half', D: 6, point: { shape: 'ball', r: 2 } },
  { grid: 'few', native: true },
  { grid: 'big', native: true },
];
async function pointCase(V, { f = 'ovdb-points.vdb', grid, D = null, native = false, up = 'y', colour = 'auto', point = { shape: 'cube', r: 0 }, opacity = 0, gamma = true }){
  const what = `${f} ${grid} ${native ? 'native' : `D = ${D}`}${up === 'z' ? ' z-up' : ''}${point.r ? ` ${point.shape} ${point.r}` : ''}${opacity ? ` opacity ${opacity}` : ''}${gamma ? '' : ' linear'}`;
  const { src, file } = await load(f), info = file.grids.find(g => g.name === grid), t = await readPoints(src, file, info);
  // The points: index = voxel + its position, then the grid's matrix (row vectors); y-up as is, z-up (x, z, −y).
  const m = info.transform.matrix, n = t.count, xyz = new Float64Array(3 * n);
  for (let k = 0; k < n; k++){
    const q = [0, 1, 2].map(a => native ? t.voxel[3 * k + a] : t.voxel[3 * k + a] + t.position[3 * k + a]);
    const w = native ? q : [0, 1, 2].map(a => q[0] * m[a] + q[1] * m[4 + a] + q[2] * m[8 + a] + m[12 + a]);
    xyz.set(up === 'z' ? [w[0], w[2], -w[1]] : w, 3 * k);
  }
  const attr = name => t.attributes.find(a => a.name === name);
  const cd = colour === 'none' ? null : colour === 'auto' ? attr('Cd') ?? null : attr(colour.slice(5)), al = opacity > 0 ? attr('Alpha') : null;
  const keep = k => !al || al.values[k] >= opacity;
  // The box of the kept points, and the fit: 92% of the side across the longest, centred in x and z, 4% off the floor, nudged.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < n; k++) if (keep(k)) for (let a = 0; a < 3; a++){ lo[a] = Math.min(lo[a], xyz[3 * k + a]); hi[a] = Math.max(hi[a], xyz[3 * k + a]); }
  let side, voxelOf;
  if (native){
    const dims = [0, 1, 2].map(a => hi[a] - lo[a] + 1);
    D = 1; while (!(dims[0] + 2 <= 2 ** D && dims[2] + 2 <= 2 ** D && Math.max(1, Math.round(0.04 * 2 ** D)) + dims[1] + 1 <= 2 ** D)) D++;
    side = 2 ** D;
    const off = [Math.floor((side - dims[0]) / 2), Math.max(1, Math.round(0.04 * side)), Math.floor((side - dims[2]) / 2)];
    voxelOf = (k, a) => xyz[3 * k + a] - lo[a] + off[a];
  } else {
    side = 2 ** D;
    const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), sc = ext > 0 ? 0.92 * side / ext : 1;
    const off = [0, 1, 2].map(a => (a === 1 ? 0.04 * side : (side - (hi[a] - lo[a]) * sc) / 2) - lo[a] * sc + 0.0137 * Math.SQRT2 * (a + 1));
    voxelOf = (k, a) => Math.min(side - 1, Math.max(0, Math.floor(xyz[3 * k + a] * sc + off[a])));
  }
  const S3 = side ** 3, idx = (x, y, z) => x + side * (y + side * z), cnt = new Uint32Array(S3), sum = cd ? new Float64Array(3 * S3) : null;
  const tone = gamma ? v => 255 * Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2) : v => 255 * Math.min(1, Math.max(0, v));
  for (let k = 0; k < n; k++){
    if (!keep(k)) continue;
    const i = idx(voxelOf(k, 0), voxelOf(k, 1), voxelOf(k, 2));
    cnt[i]++;
    if (cd) for (let c = 0; c < 3; c++) sum[3 * i + c] += tone(cd.values[3 * k + c]);
  }
  // The kernel round every voxel with points: a cube of side 2r + 1, or the ball |d|² ≤ r(r + 1).
  const occ = new Uint8Array(S3), r = point.r;
  for (let z = 0; z < side; z++) for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) if (cnt[idx(x, y, z)])
    for (let dz = -r; dz <= r; dz++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++){
      if (point.shape === 'ball' && dx * dx + dy * dy + dz * dz > r * (r + 1)) continue;
      const X = x + dx, Y = y + dy, Z = z + dz;
      if (X >= 0 && Y >= 0 && Z >= 0 && X < side && Y < side && Z < side) occ[idx(X, Y, Z)] = 1;
    }
  const worlds = [], told = [];
  await V.convertVdb(src, { depths: [native ? 'native' : D], grid, up, colour, point, opacity, gamma, bits: 8, thumbs: false, onWorld: w => worlds.push(w), onAsset: a => told.push(a) });
  const { worlds: [back] } = await readVdag(worlds[0].bytes);
  assert.equal(back.D, D, `${what}: D`);
  const store = createStore();
  importSame(store, back.keys, store.size, back.keys.length / 9);
  assert.equal(back.root, store.fromDense(occ, side).root, `${what}: the world isn't the points'`);
  assert.equal(told.at(-1).mode, 'points');
  if (!cd){ assert.equal(back.colour, null, `${what}: no colour`); return; }
  // The skin, and each skin voxel's word in Morton order: the mean of the smallest cube round it holding points.
  const on = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < side && y < side && z < side && occ[idx(x, y, z)];
  const sk = new Uint8Array(S3), keys = [];
  for (let z = 0; z < side; z++) for (let y = 0; y < side; y++) for (let x = 0; x < side; x++)
    if (on(x, y, z) && !(on(x - 1, y, z) && on(x + 1, y, z) && on(x, y - 1, z) && on(x, y + 1, z) && on(x, y, z - 1) && on(x, y, z + 1))){ sk[idx(x, y, z)] = 1; keys.push([morton(x, y, z), x, y, z]); }
  assert.equal(back.colour.skin, store.fromDense(sk, side).root, `${what}: the skin`);
  keys.sort((a, b) => a[0] - b[0]);
  assert.equal(back.colour.words.length, keys.length, `${what}: a word a skin voxel`);
  keys.forEach(([, x, y, z], i) => {
    for (let q = 0; q <= side; q++){
      let c = 0, R = 0, G = 0, B = 0;
      for (let Z = Math.max(0, z - q); Z <= Math.min(side - 1, z + q); Z++) for (let Y = Math.max(0, y - q); Y <= Math.min(side - 1, y + q); Y++) for (let X = Math.max(0, x - q); X <= Math.min(side - 1, x + q); X++){
        const j = idx(X, Y, Z); c += cnt[j]; R += sum[3 * j]; G += sum[3 * j + 1]; B += sum[3 * j + 2];
      }
      if (!c) continue;
      const want = rgb8(R / c, G / c, B / c) & 0xffffff, got = back.colour.words[i] & 0xffffff;
      if (want !== got) assert.fail(`${what}: skin voxel ${i} (${x}, ${y}, ${z}) is ${got.toString(16)}, not ${want.toString(16)}`);
      break;
    }
  });
}
async function pointCaseChecks(V){
  for (const c of POINT_CASES) await pointCase(V, c);
  // The zlib and plain files hold the same points: the same worlds, byte for byte.
  for (const f of ['ovdb-points-zip.vdb', 'ovdb-points-none.vdb']){
    const a = [], b = [];
    await V.convertVdb((await load(f)).src, { depths: [6], grid: 'cloud', onWorld: w => a.push(w.bytes) });
    await V.convertVdb((await load('ovdb-points.vdb')).src, { depths: [6], grid: 'cloud', onWorld: w => b.push(w.bytes) });
    assert.deepEqual(a[0], b[0], `${f}: cloud's world as the Blosc file's`);
  }
}
test('convert: point grids\' worlds and words are the points\'', () => pointCaseChecks(V0));
async function oracleChecks(V){
  for (const c of CASES) await caseCheck(V, c);
}
test('convert: every case\'s world, skin and words are the dense oracle\'s', () => oracleChecks(V0));

/* ---- the whole conversion, the CLI, the defaults, refusals ----------------------------- */
async function wholeChecks(V){
  const { src, file } = await load('pyvdb-grids.vdb');
  assert.equal(V.defaultShape(file), 'sphere');
  assert.equal(V.modeOf(file.grids.find(g => g.name === 'sphere')), 'inside');
  assert.equal(V.modeOf(file.grids.find(g => g.name === 'density')), 'above');
  assert.equal(V.modeOf(file.grids.find(g => g.name === 'mask')), 'active');
  assert.equal(V.defaultColour(file, 'sphere'), 'none', 'Cd is elsewhere: the sphere takes none');
  assert.equal(V.defaultColour(file, 'density'), 'grid:Cd');
  const bl = (await load('blender-smoke-blosc.vdb')).file;
  assert.ok(V.isBlender(bl));
  assert.equal(V.defaultColour(bl, 'density'), 'rgb:color_r,color_g,color_b/density');
  assert.ok(!V.isBlender(file));
  // A whole conversion: the asset told twice, the files read back as the worlds.
  const told = [], r = await V.convertVdb(src, { name: 'grids', depths: [6, 'native'], onAsset: a => told.push(a) });
  assert.equal(told.length, 2);
  assert.equal(told[0].box, undefined); assert.ok(told[1].box);
  assert.deepEqual(r.worlds.map(w => w.file), ['grids-d6.vdag', `grids-native-d${told[1].native}.vdag`]);
  for (const w of r.worlds){
    const { worlds: [back] } = await readVdag(w.bytes);
    assert.equal(back.voxels, w.voxels);
    assert.equal(back.D, w.D);
  }
  const again = await V.convertVdb(bytesSource(new Uint8Array(readFileSync(join(FIX, 'pyvdb-grids.vdb')))), { name: 'grids', depths: [6, 'native'] });
  r.worlds.forEach((w, k) => assert.deepEqual(again.worlds[k].bytes, w.bytes, 'the same file twice'));
  // The CLI writes the same bytes.
  const out = mkdtempSync(join(tmpdir(), 'vdb-cli-'));
  try {
    execFileSync(process.execPath, [join(HERE, '..', 'vdb-vdag.mjs'), join(FIX, 'blender-smoke-blosc.vdb'), '--D=6,7', `--out=${out}`, '--bits=8'], { stdio: 'pipe' });
    const core = await V.convertVdb(bytesSource(new Uint8Array(readFileSync(join(FIX, 'blender-smoke-blosc.vdb')))), { name: 'blender-smoke-blosc', depths: [6, 7], bits: 8 });
    assert.deepEqual(readdirSync(out).sort(), ['blender-smoke-blosc-d6.vdag', 'blender-smoke-blosc-d7.vdag']);
    for (const w of core.worlds) assert.deepEqual(new Uint8Array(readFileSync(join(out, w.file))), w.bytes, `the CLI's ${w.file}`);
    const list = execFileSync(process.execPath, [join(HERE, '..', 'vdb-vdag.mjs'), join(FIX, 'pyvdb-grids.vdb'), '--list'], { encoding: 'utf8' });
    assert.match(list, /would take sphere \(inside 0\), colour none/);
  } finally { rmSync(out, { recursive: true, force: true }); }
  // Refusals.
  await assert.rejects(V.convertVdb(src, { depths: [6], grid: 'nope' }), /no grid named nope/);
  await assert.rejects(V.convertVdb(src, { depths: [11] }), /D = 11/);
  await assert.rejects(V.convertVdb(src, { depths: [6], grid: 'density', threshold: 5 }), /nothing in density is solid/);
  await assert.rejects(V.convertVdb(src, { depths: [6], grid: 'density', threshold: -1 }), /background itself is solid/);
  await assert.rejects(V.convertVdb(src, { depths: [6], colour: 'grid:density' }), /isn't a vec3 grid/);
  await assert.rejects(V.convertVdb(src, { depths: [6], colour: 'paint:x' }), /colour: paint:x\?/);
  // The turned grid says it's drawn in its index space.
  const tw = []; await V.convertVdb(src, { depths: [6], grid: 'turned', onAsset: a => tw.push(a) });
  assert.match(tw[0].notes.join(' '), /turned in the world/);
  await assert.rejects(V.convertVdb(src, { depths: [6], gamma: 'yes' }), /gamma is on or off/);
  await assert.rejects(V.convertVdb(src, { depths: [6], grid: 'density', mode: 'points' }), /is a volume/);
  // A point grid: its defaults, told twice (the attributes are in its leaves), and its refusals.
  const P = await load('ovdb-points.vdb');
  assert.equal(V.defaultShape(P.file), 'cloud', 'a file of points takes its first');
  assert.equal(V.modeOf(P.file.grids[0]), 'points');
  const pt = []; await V.convertVdb(P.src, { depths: [6], onAsset: a => pt.push(a) });
  assert.equal(pt[0].colour, 'auto'); assert.equal(pt[1].colour, 'attr:Cd');
  assert.deepEqual(pt[1].colours.map(c => c.value), ['none', 'attr:Cd', 'attr:N'], 'the vec3 attributes are the colours');
  assert.deepEqual(pt[1].shapes.map(x => x.mode), pt[1].shapes.map(() => 'points'));
  const op = []; await V.convertVdb(P.src, { depths: [6], grid: 'plain', opacity: 0.5, onAsset: a => op.push(a) });
  assert.match(op[1].notes.join(' '), /no Alpha or opacity attribute/);
  await assert.rejects(V.convertVdb(P.src, { depths: [6], grid: 'cloud', colour: 'attr:pscale' }), /isn't a vec3 attribute/);
  await assert.rejects(V.convertVdb(P.src, { depths: [6], grid: 'cloud', colour: 'grid:Cd' }), /a point grid's colour/);
  await assert.rejects(V.convertVdb(P.src, { depths: [6], grid: 'cloud', mode: 'inside' }), /its rule is "points"/);
  await assert.rejects(V.convertVdb(P.src, { depths: [6], grid: 'cloud', opacity: 1.5 }), /opacity is 0 to 1/);
  await assert.rejects(V.convertVdb(P.src, { depths: [6], grid: 'cloud', point: { shape: 'star', r: 1 } }), /a cube or a ball/);
  await assert.rejects(V.convertVdb(P.src, { depths: [6], grid: 'cloud', opacity: 1 }), /fainter than the opacity/);
  // The CLI makes a point grid's bytes too, with its options.
  const out2 = mkdtempSync(join(tmpdir(), 'vdb-cli-'));
  try {
    execFileSync(process.execPath, [join(HERE, '..', 'vdb-vdag.mjs'), join(FIX, 'ovdb-points.vdb'), '--grid=cloud', '--D=6', `--out=${out2}`, '--point=ball:1', '--opacity=0.3', '--gamma=off'], { stdio: 'pipe' });
    const core = await V.convertVdb(P.src, { name: 'ovdb-points', depths: [6], grid: 'cloud', point: { shape: 'ball', r: 1 }, opacity: 0.3, gamma: false });
    assert.deepEqual(new Uint8Array(readFileSync(join(out2, 'ovdb-points-d6.vdag'))), core.worlds[0].bytes, 'the CLI\'s point world');
  } finally { rmSync(out2, { recursive: true, force: true }); }
}
test('convert: the whole conversion, the CLI\'s bytes, defaults and refusals', () => wholeChecks(V0));

/* ---- mutants ------------------------------------------------------------------------------ */
const MUTANTS = [
  // (The tolerance itself guards rounding a hair from 0, which no fixture reaches: these are what it must keep.)
  ['the hull counts g = 0 as solid', 'return mn > tol ? 1 : mx < -tol ? 0 : -1;', 'return mn >= -tol ? 1 : mx < -tol ? 0 : -1;'],
  ['the hull counts g = 0 as neither', 'return mn > tol ? 1 : mx < -tol ? 0 : -1;', 'return mn > tol ? 1 : mx < 0 ? 0 : 1;'],
  ['the hull misses the grid plane inside', 'if (Math.floor(Wd[a]) > f) cs[a][nc[a]++] = 1;', ';'],
  ['the hull on boxes three cells wide', 'if (hi[s] - lo[s] > 2) small = false;', 'if (hi[s] - lo[s] > 3) small = false;'],
  ['the stencil box one short', 'else { lo[s] = Math.floor(u); hi[s] = Math.floor(w) + 1;', 'else { lo[s] = Math.floor(u); hi[s] = Math.floor(w);'],
  ['nearest rounds down', 'if (near){ lo[s] = Math.floor(u + 0.5); hi[s] = Math.floor(w + 0.5); }', 'if (near){ lo[s] = Math.floor(u); hi[s] = Math.floor(w); }'],
  ['a range sees g = 0 as solid', 'const see = (lo, hi) => { if (hi > 0) pos = true; if (lo <= 0) neg = true; return pos && neg; };', 'const see = (lo, hi) => { if (hi >= 0) pos = true; if (lo < 0) neg = true; return pos && neg; };'],
  // (A node's or a leaf's whole range for part of it is only conservative: these miss part of the box instead.)
  ['a node\'s slots one short in x', 'const a0 = (Math.max(X0, ox) - ox) >> below, a1 = (Math.min(X1, ox + span) - ox) >> below;', 'const a0 = (Math.max(X0, ox) - ox) >> below, a1 = ((Math.min(X1, ox + span) - ox) >> below) - 1;'],
  ['a leaf\'s voxels one short in z', 'const c0 = Math.max(Z0, oz) - oz, c1 = Math.min(Z1, oz + LM) - oz;', 'const c0 = Math.max(Z0, oz) - oz, c1 = Math.min(Z1, oz + LM) - oz - 1;'],
  ['a leaf\'s min ignores inactive voxels', 'const g = gOf(leafValues, (j * LS + i) * comps, (leafMask[j * words + (i >>> 5)] >>> (i & 31)) & 1);\n      if (g < lo) lo = g; if (g > hi) hi = g;', 'const g = gOf(leafValues, (j * LS + i) * comps, (leafMask[j * words + (i >>> 5)] >>> (i & 31)) & 1);\n      if (!((leafMask[j * words + (i >>> 5)] >>> (i & 31)) & 1)) continue;\n      if (g < lo) lo = g; if (g > hi) hi = g;'],
  ['the root\'s background ignored', 'if (!e ? see(bgG, bgG) : e.node == null', 'if (!e ? false : e.node == null'],
  ['inside reads above', "(mode === 'inside' ? v => threshold - v : v => v - threshold)", "(v => v - threshold)"],
  ['z-up mirrored', "[{ src: 0, sign: 1 }, { src: 2, sign: 1 }, { src: 1, sign: -1 }]", "[{ src: 0, sign: 1 }, { src: 2, sign: 1 }, { src: 1, sign: 1 }]"],
  ['the fit fills the world', 's = 0.92 * side / E;', 's = side / E;'],
  ['native off by one', "off = [Math.floor((side - m[0]) / 2), Math.max(1, Math.round(0.04 * side)), Math.floor((side - m[2]) / 2)];", "off = [Math.floor((side - m[0]) / 2) + 0.5, Math.max(1, Math.round(0.04 * side)), Math.floor((side - m[2]) / 2)];"],
  ['the skin ignores the world\'s edge', "const kid = (id, k, o) => id === EMPTY ? EMPTY : id === store.solid(k) ? store.solid(k - 1) : store.child(id, o);", "const kid = (id, k, o) => id === EMPTY ? store.solid(k - 1) : id === store.solid(k) ? store.solid(k - 1) : store.child(id, o);"],
  ['the skin\'s +x neighbour from the wrong side', 'cn[2 * a + 1] = high ? kid(n[2 * a + 1], k, o ^ bit) : kid(id, k, o | bit);', 'cn[2 * a + 1] = high ? kid(n[2 * a], k, o ^ bit) : kid(id, k, o | bit);'],
  ['the sample cache keyed on x alone', 'if (I[0] !== cI[0] || I[1] !== cI[1] || I[2] !== cI[2]){', 'if (I[0] !== cI[0]){'],
  ['colour with no sRGB', 'const toSrgbOn = v => 255 * Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2);', 'const toSrgbOn = v => 255 * Math.min(1, Math.max(0, v));'],
  ['gamma off ignored', 'const toSrgb = gamma ? toSrgbOn : asIs;', 'const toSrgb = toSrgbOn;'],
  // Point grids.
  ['a point grid\'s gamma ignored', 'const f = gamma ? toSrgbOn : asIs;', 'const f = toSrgbOn;'],
  ['z-up points mirrored', 'xyz[3 * k] = x; xyz[3 * k + 1] = turn ? z : y; xyz[3 * k + 2] = turn ? -y : z;', 'xyz[3 * k] = x; xyz[3 * k + 1] = turn ? z : y; xyz[3 * k + 2] = turn ? y : z;'],
  ['points placed in index space', 'else { worldOf(tree, m, k, w); [x, y, z] = w; }', 'else { x = tree.voxel[3 * k] + tree.position[3 * k]; y = tree.voxel[3 * k + 1] + tree.position[3 * k + 1]; z = tree.voxel[3 * k + 2] + tree.position[3 * k + 2]; }'],
  ['native a voxel off', 'const off = [0, 1, 2].map(a => F.F[a].off - lo[a] + 0.5);', 'const off = [0, 1, 2].map(a => F.F[a].off - lo[a] + 1.5);'],
  ['opacity from no attribute', "const alphaAttr = opacity > 0 ? (tree.attributes.find(a => ALPHA_NAME.test(a.name) && a.comps === 1 && a.stride === 1 && a.values)?.name ?? null) : null;", "const alphaAttr = null;"],
  ['Cd never found', "const colourAttr = colour === 'auto' ? (vec3s.find(a => COLOUR_NAME.test(a.name))?.name ?? null)", "const colourAttr = colour === 'auto' ? null"],
  ['a point fills its voxel whatever', "const r = pointsDepth(native ? ncloud : cloud, native ? nbox : box, D, store, { bake: !!colourAttr, point, fit: native ? nf.fit : null });", "const r = pointsDepth(native ? ncloud : cloud, native ? nbox : box, D, store, { bake: !!colourAttr, point: { shape: 'cube', r: 0 }, fit: native ? nf.fit : null });"],
  ['colour from inactive voxels too', 'if (!tree.probe(ix + (c & 1), iy + (c >> 1 & 1), iz + (c >> 2 & 1), out)) continue;', 'tree.probe(ix + (c & 1), iy + (c >> 1 & 1), iz + (c >> 2 & 1), out);'],
  ['no division by density', 'for (let k = 0; k < 3; k++) c[k] = d > 1e-6 ? c[k] / d : c[k];', ';'],
  ['words in x-major order', 'for (let o = 0; o < 8; o++) rec(store.child(id, o), k - 1, x + (o & 1) * h, y + (o >> 1 & 1) * h, z + (o >> 2) * h);', 'for (let o = 0; o < 8; o++) rec(store.child(id, o), k - 1, x + (o >> 2) * h, y + (o >> 1 & 1) * h, z + (o & 1) * h);'],
  ['a ramp over everything', "for (let j = 0; j < leafCount; j++) for (let i = 0; i < LS; i++) if ((leafMask[j * words + (i >>> 5)] >>> (i & 31)) & 1) see(leafValues[(j * LS + i) * comps]);", "for (let j = 0; j < leafCount; j++) for (let i = 0; i < LS; i++) see(leafValues[(j * LS + i) * comps]);"],
  ['another grid\'s map ignored', 'const same = info.transform.matrix && shapeInfo.transform.matrix && info.transform.matrix.every((v, k) => v === shapeInfo.transform.matrix[k]);', 'const same = true;'],
  ['Cd taken from anywhere', 'const near = g => !S || overlaps(g, S);', 'const near = g => true;'],
];
test('convert: every mutant of vdb-convert.js is caught', { skip: !!process.env.VDB_CONVERT }, async t => {
  const src = readFileSync(CONV, 'utf8');
  for (const [k, [name, from, to]] of MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in vdb-convert.js`);
    const file = join(HERE, '..', `mutant-convert-${k}.js`);
    writeFileSync(file, src.replace(from, to));
    try {
      const M = await import(`${file}?${k}`);
      let caught = null;
      for (const run of [oracleChecks, pointCaseChecks, wholeChecks]){
        try { await run(M); } catch (e){ caught = e; break; }
      }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${String(caught.message).split('\n')[0].slice(0, 140)}`);
    } finally { rmSync(file, { force: true }); }
  }
});
