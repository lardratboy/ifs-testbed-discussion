/* The math world (math-core.js, math-shapes.js; docs/math-world.md).

   Every promise against an oracle written here, sharing with the core only
   the shapes' own formulas (inside, f, at, paths: what an object IS) and the
   ground's predicate:
   - the frame: every shape at R = 32 and 128 and three yaws, in a box
     padded by four voxels, puts nothing in the pad and clips nothing, so a
     turn never carries an object out of its box;
   - solids: every voxel against inside() at its centre turned back by the
     yaw, written out here (and without the cylinder skip, so the skip is
     held to the cylinder promise too);
   - sheets: against |f| ≤ τ|∇f| with ∇f by a fine central difference at
     the point, disagreeing only on voxels within 6% of the threshold (5%
     until the Clebsch cubic: 16 of its 3,782 voxels at R = 32 are up to
     5.6% off, its coefficients near 200 and a voxel a sixteenth of the
     frame, where the grid's difference misses the third derivative), and
     under 6% of them (the gyroid at R = 32 is a period of 12.8 voxels, where
     the grid's central difference is ~4% off the gradient: 3.6% of voxels);
   - surfaces and curves: against a dense sampling of the fitted points made
     here (0.2 voxel or finer, every patch, no quad with an undrawn corner),
     from a fit held to the raw formula turned and scaled (no mirror; an
     undrawn point, NaN, stays one), and no sample farther than a half-voxel cell from a
     cell the core put a ball on: every voxel within the ball's radius plus
     0.65 of a sample (tight), every voxel within the radius less 0.8 of a
     sample kept (covered); the fit inside the cylinder or the cube, less
     the margin;
   - quarter turns: a quarter turn's voxels are the unturned voxels moved by
     an index map written here, voxel for voxel, for every solid and sheet,
     and for a half cube (x ≥ 0) at an odd R, which an inexact turn breaks;
   - dust: the oracles drop pieces under 1% of the largest by a labelling
     of their own; then every shape is one 26-connected piece at R = 32, 64
     and 128, or its own `pieces` (the Borromean rings three); the count
     voxelize hands back is the voxels it holds;
   - the Hilbert curve: n³ distinct points, each a unit step from the last;
   - the layout: boxes inside their cells by the margin, R in the world's
     range and in the shape's own within it (or the world's nearer end), axial
     yaws quarter turns, every shape ⌊N/S⌋ or ⌈N/S⌉ times;
   - the world: two D = 8 worlds (16 objects each) against a dense stamp of
     the hills crust and each object's voxels at its table row, by root id,
     with the resting rule checked here (no voxel at or under its column's
     ground top, one just over it, and y0 the lowest such); a three-part
     build the one-part build's root; the colour field against a formula
     written here at repeats 1, 2 and 4; a .vdag round trip;
   - pins: the page's D = 9 world's voxels and nodes;
   then mutants of math-core.js's text (the export-core way: each written
   beside the core as mutant-math-<k>.js, gitignored, removed after), each
   of which the quick suite must catch. A mutant's text must occur exactly
   once, so change it with the code. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MATH_SHAPES, hilbertPoint } from '../math-shapes.js';
import { createCounts } from '../dag-core.js';
import { groundOf } from '../scatter-core.js';
import { rgb8 } from '../attr-core.js';
import { colourOf } from '../colours.js';
import { writeVdag, readVdag } from '../vdag-core.js';
import * as CORE from '../math-core.js';

const TAU = 2 * Math.PI;
const byName = n => MATH_SHAPES.find(s => s.name === n);
// The yaw as cos, sin, snapped where a quarter turn makes them 0 or ±1.
const snap = v => Math.abs(v) < 1e-12 ? 0 : Math.abs(Math.abs(v) - 1) < 1e-12 ? Math.sign(v) : v;
const turn = a => [snap(Math.cos(TAU * a / 4096)), snap(Math.sin(TAU * a / 4096))];
// The box's frame from the object's: b = M o, M the turn by θ about y (z toward x).
const toObject = (c, s, bx, bz) => [c * bx - s * bz, s * bx + c * bz];
const toBox = (c, s, ox, oz) => [c * ox + s * oz, -s * ox + c * oz];
const centre = (i, R) => (2 * i + 1) / R - 1;
const shell = R => Math.max(1.1, R / 44);

/* The oracle's own dust rule: pieces (26-connected) under 1% of the
   largest go. Written here by labels and a size table, apart from the core's. */
function undust(occ, R){
  const lab = new Int32Array(occ.length).fill(-1), size = [];
  for (let s = 0; s < occ.length; s++){
    if (!occ[s] || lab[s] >= 0) continue;
    const id = size.length, q = [s];
    lab[s] = id;
    for (let h = 0; h < q.length; h++){
      const v = q[h], x = v % R, y = Math.floor(v / R) % R, z = Math.floor(v / (R * R));
      for (const [dx, dy, dz] of NB26){
        const X = x + dx, Y = y + dy, Z = z + dz;
        if (X < 0 || Y < 0 || Z < 0 || X >= R || Y >= R || Z >= R) continue;
        const w = X + R * (Y + R * Z);
        if (occ[w] && lab[w] < 0){ lab[w] = id; q.push(w); }
      }
    }
    size.push(q.length);
  }
  const big = Math.max(0, ...size);
  for (let v = 0; v < occ.length; v++) if (occ[v] && size[lab[v]] < 0.01 * big) occ[v] = 0;
  return occ;
}
const NB26 = [];
for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy || dz) NB26.push([dx, dy, dz]);
function solidOracle(M, shape, R, yaw){
  const [c, s] = turn(yaw), d = shape.detail ? shape.detail(R) : 0, occ = new Uint8Array(R ** 3);
  for (let k = 0, n = 0; k < R; k++) for (let j = 0; j < R; j++) for (let i = 0; i < R; i++, n++){
    const [ox, oz] = toObject(c, s, centre(i, R), centre(k, R));
    if (shape.inside(ox, centre(j, R), oz, d)) occ[n] = 1;
  }
  return undust(occ, R);
}
function checkSolid(M, shape, R, yaw){
  const got = M.voxelize(shape, R, yaw).occ, want = solidOracle(M, shape, R, yaw);
  for (let n = 0; n < want.length; n++) if (got[n] !== want[n]) throw new Error(`${shape.name} R=${R} yaw=${yaw}: voxel ${n} is ${got[n]}, inside() says ${want[n]}`);
}
function checkSheet(M, shape, R, yaw){
  const got = M.voxelize(shape, R, yaw).occ, [c, s] = turn(yaw), tau = shell(R) * 2 / R, h = 1e-5;
  const want = new Uint8Array(R ** 3), ratio = new Float64Array(R ** 3);
  for (let k = 0, n = 0; k < R; k++) for (let j = 0; j < R; j++) for (let i = 0; i < R; i++, n++){
    const [ox, oz] = toObject(c, s, centre(i, R), centre(k, R)), oy = centre(j, R);
    // The gradient of f at the point, by the object's axes (the box's has the same length).
    const f = shape.f(ox, oy, oz), g = Math.hypot((shape.f(ox + h, oy, oz) - shape.f(ox - h, oy, oz)) / (2 * h),
      (shape.f(ox, oy + h, oz) - shape.f(ox, oy - h, oz)) / (2 * h), (shape.f(ox, oy, oz + h) - shape.f(ox, oy, oz - h)) / (2 * h));
    ratio[n] = Math.abs(f) / g / tau;
    if (Math.abs(f) <= tau * g && shape.clip(ox, oy, oz)) want[n] = 1;
  }
  undust(want, R);
  let off = 0, kept = 0;
  for (let n = 0; n < want.length; n++){
    kept += want[n];
    if (got[n] === want[n]) continue;
    off++;
    if (Math.abs(ratio[n] - 1) > 0.06) throw new Error(`${shape.name} R=${R} yaw=${yaw}: voxel ${n} is ${got[n]}, ${ratio[n].toFixed(3)} of the shell away`);
  }
  if (!kept || off > 0.06 * kept) throw new Error(`${shape.name} R=${R}: ${off} of ${kept} voxels off the fine gradient's`);
}
/* Surfaces and curves: a dense sampling of the fitted points in the box's
   voxels, hashed by voxel, then tight and covered. */
const SPLAT_RATIO = [0.9, 1.3];
function checkSplat(M, shape, R, yaw){
  const d = shape.detail ? shape.detail(R) : 0, { paths, dims, tube } = M.fitted(shape, d), [c, s] = turn(yaw);
  const rho = shape.kind === 'curve' ? Math.max(1.2, tube * R / 2) : shell(R), occ = M.voxelize(shape, R, yaw).occ;
  /* The fit is the raw formula turned (a proper turn: up 2 is (x, z, −y)),
     scaled and moved, nothing else: every fitted point less the first is s
     times the raw point less the first, turned, for one s > 0. */
  // A surface's raw grid, a patch at a time (the Calabi–Yau's 25); a point it doesn't draw is NaN.
  const raw = dims ? (() => { const [nu, nv] = shape.grid, out = [], o = [0, 0, 0];
    for (let q = 0; q < (shape.patches ?? 1); q++){ const g = [];
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++){ shape.at(i / nu, j / nv, o, q); g.push(...o); } out.push(g); }
    return out; })() : shape.paths(d);
  assert.equal(paths.length, raw.length, `${shape.name}: a fitted path a raw one`);
  const Q = v => (shape.up ?? 1) === 2 ? [v[0], v[2], -v[1]] : v;
  const k0 = raw[0].findIndex(v => v === v), r0 = Q(raw[0].slice(k0, k0 + 3)), f0 = paths[0].subarray(k0, k0 + 3);
  let scale = null;
  raw.forEach((rp, w) => { for (let k = 0; k < rp.length; k += 3){
    // Undrawn (NaN) in the raw grid if and only if undrawn in the fit.
    if ((rp[k] !== rp[k]) !== (paths[w][k] !== paths[w][k])) throw new Error(`${shape.name}: point ${k / 3} of path ${w} is ${rp[k] !== rp[k] ? 'undrawn but fitted' : 'drawn but not fitted'}`);
    if (rp[k] !== rp[k]) continue;
    const r = Q([rp[k], rp[k + 1], rp[k + 2]]).map((v, a) => v - r0[a]), f = [0, 1, 2].map(a => paths[w][k + a] - f0[a]);
    if (scale === null && Math.hypot(...r) > 1e-6) scale = Math.hypot(...f) / Math.hypot(...r);
    if (scale !== null && f.some((v, a) => Math.abs(v - scale * r[a]) > 1e-9)) throw new Error(`${shape.name}: the fit isn't the raw shape turned and scaled (point ${k / 3} of path ${w})`);
  } });
  // The fit: inside the cylinder (or the cube) less the shell's reach at R = 32.
  const reach = 1 - (shape.kind === 'curve' ? Math.max(tube, 2.4 / 32) : 2.2 / 32);
  for (const p of paths) for (let k = 0; k < p.length; k += 3){
    if (p[k] !== p[k]) continue;
    const out = shape.axial ? Math.max(Math.abs(p[k]), Math.abs(p[k + 2])) : Math.hypot(p[k], p[k + 2]);
    if (out > reach + 1e-9 || Math.abs(p[k + 1]) > reach + 1e-9) throw new Error(`${shape.name}: a fitted point at ${out.toFixed(3)}, ${p[k + 1].toFixed(3)}, past ${reach.toFixed(3)}`);
  }
  const vox = (x, y, z) => { const [bx, bz] = toBox(c, s, x, z); return [(bx + 1) * R / 2, (y + 1) * R / 2, (bz + 1) * R / 2]; };
  const pts = [], add = q => pts.push(q);
  const lerp = (a, b, t) => a.map((v, i) => v + t * (b[i] - v));
  if (dims) for (const P of paths){
    const [nu, nv] = dims, at = (i, j) => vox(P[3 * (i + nu * j)], P[3 * (i + nu * j) + 1], P[3 * (i + nu * j) + 2]);
    for (let j = 0; j + 1 < nv; j++) for (let i = 0; i + 1 < nu; i++){
      const A = at(i, j), B = at(i + 1, j), C = at(i, j + 1), E = at(i + 1, j + 1);
      // A quad with an undrawn corner isn't drawn.
      if ([A, B, C, E].some(v => v[0] !== v[0])) continue;
      const n = Math.max(1, Math.ceil(Math.max(...[[A, B], [C, E], [A, C], [B, E]].map(([u, v]) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]))) / 0.2));
      for (let b = 0; b <= n; b++) for (let a = 0; a <= n; a++) add(lerp(lerp(A, B, a / n), lerp(C, E, a / n), b / n));
    }
  } else for (const P of paths) for (let k = 0; k + 3 < P.length; k += 3){
    const A = vox(P[k], P[k + 1], P[k + 2]), B = vox(P[k + 3], P[k + 4], P[k + 5]), n = Math.max(1, Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]) / 0.2));
    for (let a = 0; a <= n; a++) add(lerp(A, B, a / n));
  }
  /* No gap in the sampling: every dense sample's half-voxel cell is a cell
     the core put a ball on, or beside one (steps under half a voxel can't
     skip a cell). Steps of 2.5 voxels thinned shells by 4–35%, which the
     coverage check below can't see at a thin shell, nor the count (the
     balls' half-cell centres scatter it from 0.96 to 1.25 of the voxels
     within rho of the dense samples, so that's only held to 0.9–1.3). */
  const cells = M.voxelize(shape, R, yaw, { cells: true }).cells, S2 = 2 * R;
  const has = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < S2 && y < S2 && z < S2 && (cells[(x + S2 * (y + S2 * z)) >>> 5] >>> ((x + S2 * (y + S2 * z)) & 31)) & 1;
  for (const p of pts){
    const x = Math.floor(2 * p[0]), y = Math.floor(2 * p[1]), z = Math.floor(2 * p[2]);
    let ok = false;
    for (let dz = -1; dz <= 1 && !ok; dz++) for (let dy = -1; dy <= 1 && !ok; dy++) for (let dx = -1; dx <= 1 && !ok; dx++) ok = has(x + dx, y + dy, z + dz);
    if (!ok) throw new Error(`${shape.name} R=${R}: no ball within a half-voxel cell of the surface at ${p.map(v => v.toFixed(2)).join(', ')}`);
  }
  const ideal = new Uint8Array(R ** 3), m0 = Math.ceil(rho) + 1;
  let nIdeal = 0, nGot = 0;
  for (const p of pts){
    const fx = Math.floor(p[0]), fy = Math.floor(p[1]), fz = Math.floor(p[2]);
    for (let z = fz - m0; z <= fz + m0; z++) for (let y = fy - m0; y <= fy + m0; y++) for (let x = fx - m0; x <= fx + m0; x++){
      if (x < 0 || y < 0 || z < 0 || x >= R || y >= R || z >= R) continue;
      const n = x + R * (y + R * z);
      if (!ideal[n] && (x + 0.5 - p[0]) ** 2 + (y + 0.5 - p[1]) ** 2 + (z + 0.5 - p[2]) ** 2 <= rho * rho){ ideal[n] = 1; nIdeal++; }
    }
  }
  for (let n = 0; n < occ.length; n++) nGot += occ[n];
  if (!nIdeal) throw new Error(`${shape.name} R=${R}: no surface to draw`);
  const ratio = nGot / nIdeal;
  if (ratio < SPLAT_RATIO[0] || ratio > SPLAT_RATIO[1]) throw new Error(`${shape.name} R=${R}: ${nGot} voxels, ${(100 * ratio).toFixed(1)}% of the ${nIdeal} within ${rho.toFixed(2)} of the surface`);
  const grid = new Map(), key = (x, y, z) => x + 1024 * (y + 1024 * z);
  for (const p of pts){ const k = key(Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2])); (grid.get(k) || grid.set(k, []).get(k)).push(p); }
  const near = (x, y, z, r) => {
    const q = [x + 0.5, y + 0.5, z + 0.5], m = Math.ceil(r) + 1;
    for (let dz = -m; dz <= m; dz++) for (let dy = -m; dy <= m; dy++) for (let dx = -m; dx <= m; dx++){
      const l = grid.get(key(x + dx, y + dy, z + dz));
      if (l) for (const p of l) if ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 <= r * r) return true;
    }
    return false;
  };
  for (let z = 0, n = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, n++)
    if (occ[n] && !near(x, y, z, rho + 0.65)) throw new Error(`${shape.name} R=${R}: voxel ${x},${y},${z} is more than ${(rho + 0.65).toFixed(2)} from the surface`);
  const inner = rho - 0.8;
  if (inner > 0) for (let k = 0; k < pts.length; k += 7){
    const p = pts[k], m = Math.ceil(inner);
    for (let z = Math.floor(p[2]) - m; z <= Math.floor(p[2]) + m; z++) for (let y = Math.floor(p[1]) - m; y <= Math.floor(p[1]) + m; y++) for (let x = Math.floor(p[0]) - m; x <= Math.floor(p[0]) + m; x++){
      if (x < 0 || y < 0 || z < 0 || x >= R || y >= R || z >= R || (x + 0.5 - p[0]) ** 2 + (y + 0.5 - p[1]) ** 2 + (z + 0.5 - p[2]) ** 2 > inner * inner) continue;
      if (!occ[x + R * (y + R * z)]) throw new Error(`${shape.name} R=${R}: voxel ${x},${y},${z} is within ${inner.toFixed(2)} of the surface and empty`);
    }
  }
}
// Box voxel (I, J, K) of a quarter turn holds the unturned voxel (i, j, k) with I = k, K = R − 1 − i.
function quarter(occ, R){
  const out = new Uint8Array(R ** 3);
  for (let k = 0, n = 0; k < R; k++) for (let j = 0; j < R; j++) for (let i = 0; i < R; i++, n++) if (occ[n]) out[k + R * (j + R * (R - 1 - i))] = 1;
  return out;
}
// The count voxelize hands back is its voxels (a NaN point drawn counts a voxel it never sets).
function checkCount(M, shape, R, yaw){
  const v = M.voxelize(shape, R, yaw);
  let n = 0;
  for (let k = 0; k < v.occ.length; k++) n += v.occ[k];
  if (n !== v.voxels) throw new Error(`${shape.name} R=${R}: voxelize says ${v.voxels} voxels, holds ${n}`);
}
function checkQuarter(M, shape, R){
  let want = M.voxelize(shape, R, 0).occ;
  for (let q = 1; q < 4; q++){
    want = quarter(want, R);
    const got = M.voxelize(shape, R, 1024 * q).occ;
    for (let n = 0; n < got.length; n++) if (got[n] !== want[n]) throw new Error(`${shape.name} R=${R}: ${q} quarter turns aren't the voxels turned (voxel ${n})`);
  }
}
function pieces(occ, R){
  const seen = new Uint8Array(occ.length), stack = [];
  let n = 0;
  for (let s = 0; s < occ.length; s++){
    if (!occ[s] || seen[s]) continue;
    n++; seen[s] = 1; stack.push(s);
    while (stack.length){
      const v = stack.pop(), x = v % R, y = (v / R | 0) % R, z = v / (R * R) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++){
        const X = x + dx, Y = y + dy, Z = z + dz;
        if (X < 0 || Y < 0 || Z < 0 || X >= R || Y >= R || Z >= R) continue;
        const w = X + R * (Y + R * Z);
        if (occ[w] && !seen[w]){ seen[w] = 1; stack.push(w); }
      }
    }
  }
  return n;
}

/* ---- the world -------------------------------------------------------------- */
const SMALL = { D: 8, pitch: 64, rMin: 32, rMax: 56, margin: 4 };
let denseGround = null;
function groundDense(desc){
  if (denseGround) return denseGround;
  const side = 2 ** desc.D, g = groundOf(desc), occ = new Uint8Array(side ** 3), top = new Int32Array(side * side).fill(-1), p = i => (2 * i + 1) / side - 1;
  for (let z = 0; z < side; z++) for (let x = 0; x < side; x++) for (let y = 0; y < side; y++)
    if (g.crust.inside(p(x), p(y), p(z))){ occ[x + side * (y + side * z)] = 1; top[x + side * z] = y; }
  return denseGround = { occ, top };
}
function checkWorld(M, over){
  const desc = M.mathDesc({ ...SMALL, ...over }), w = M.buildMath(desc), side = 2 ** desc.D, layout = M.mathLayout(desc);
  const { occ: g, top } = groundDense(desc), dense = g.slice();
  for (let c = 0; c < layout.cells.length; c++){
    const L = layout.cells[c], T = Array.from(w.table.subarray(M.TABLE_WORDS * c, M.TABLE_WORDS * (c + 1)));
    const [shape, R, yaw, x0, y0, z0, count] = T;
    assert.deepEqual([shape, R, yaw, x0, z0], [L.shape, L.R, L.yaw, L.x0, L.z0], `cell ${c}'s row`);
    const { occ } = M.voxelize(MATH_SHAPES[shape], R, yaw);
    let n = 0, gap = Infinity;
    for (let z = 0; z < R; z++) for (let x = 0; x < R; x++){
      let low = -1;
      for (let y = 0; y < R; y++) if (occ[x + R * (y + R * z)]){ if (low < 0) low = y; n++; dense[(x0 + x) + side * ((y0 + y) + side * (z0 + z))] = 1; }
      if (low >= 0) gap = Math.min(gap, y0 + low - top[(x0 + x) + side * (z0 + z)]);
    }
    if (n !== count) throw new Error(`cell ${c}: the table says ${count} voxels, the object has ${n}`);
    // Resting: nothing at or under the ground's top, something just over it (so y0 − 1 would bury it).
    if (n && gap !== 1) throw new Error(`cell ${c} (${MATH_SHAPES[shape].name}) rests ${gap - 1} over the ground`);
  }
  const want = w.store.fromDense(dense, side).root;
  if (want !== w.root) throw new Error(`the world isn't the dense stamp (root ${w.root}, the stamp's ${want})`);
  return { desc, w };
}
function checkColour(M, desc, w){
  const side = 2 ** desc.D, gc = groundOf(desc), hills = colourOf({ kind: 'shape', name: 'hills', D: desc.D }), s = 2 / side;
  for (const repeat of [1, 2, 4]){
    const field = M.mathColour({ ...desc, repeat, table: w.table }, rgb8), saw = v => { const t = repeat * Math.min(Math.max(v, 0), 0.9999999); return 40 + 215 * (t - Math.floor(t)); };
    for (let c = 0; c < w.table.length / M.TABLE_WORDS; c++){
      const [, R, yaw, x0, y0, z0] = w.table.subarray(M.TABLE_WORDS * c), [co, si] = turn(yaw);
      for (let k = 0; k < 40; k++){
        const x = x0 + ((k * 7919) % (8 * R)) / 8 + 0.0625, y = y0 + ((k * 104729) % (8 * R)) / 8 + 0.0625, z = z0 + ((k * 1299709) % (8 * R)) / 8 + 0.0625;
        const [ox, oz] = toObject(co, si, 2 * (x - x0) / R - 1, 2 * (z - z0) / R - 1);
        const want = gc.shape.inside(x * s - 1, y * s - 1, z * s - 1) ? hills(x, y, z) : rgb8(saw((ox + 1) / 2), saw((y - y0) / R), saw((oz + 1) / 2));
        if (field(x, y, z) !== want) throw new Error(`colour at ${x}, ${y}, ${z} (repeat ${repeat}): ${field(x, y, z)}, not ${want}`);
      }
    }
    // Between the boxes, the hills'.
    for (const [x, y, z] of [[1.5, 100.5, 1.5], [side - 0.5, 3.5, side - 0.5], [2.5, 200.5, 130.5]]) if (field(x, y, z) !== hills(x, y, z)) throw new Error(`colour off the boxes at ${x}, ${y}, ${z}`);
  }
}

/* The suite, on a core: everything quick enough for a mutant. */
const QUICK_SHAPES = ['dodecahedron', 'menger sponge', 'sierpinski tetrahedron', 'heart', 'gyroid', 'schwarz p', 'klein bottle', 'möbius strip', 'trefoil knot', 'hilbert curve', 'lorenz attractor', 'costa surface', 'calabi-yau'];
function checkLayout(M){
  for (const s of MATH_SHAPES) assert.ok(s.size && s.size[0] >= 32 && s.size[0] <= s.size[1] && s.size[1] <= 128, `${s.name}: a size range in 32…128`);
  for (const over of [{}, { seed: 7, D: 12 }, { D: 10, rMin: 32, rMax: 64 }, { D: 10, rMin: 100, rMax: 128 }, SMALL]){
    const d = M.mathDesc(over), L = M.mathLayout(d), S = MATH_SHAPES.length, N = L.cells.length, count = new Array(S).fill(0);
    assert.equal(N, Math.floor(2 ** d.D / d.pitch) ** 2);
    for (const c of L.cells){
      count[c.shape]++;
      assert.ok(c.R >= d.rMin && c.R <= d.rMax, 'R in range');
      // Its own size range within the world's, or the world's nearer end (written here, apart from sizeRange).
      const [a, b] = MATH_SHAPES[c.shape].size, want = b < d.rMin ? [d.rMin, d.rMin] : a > d.rMax ? [d.rMax, d.rMax] : [Math.max(a, d.rMin), Math.min(b, d.rMax)];
      assert.ok(c.R >= want[0] && c.R <= want[1], `${MATH_SHAPES[c.shape].name}: R ${c.R} outside ${want}`);
      for (const [v, i] of [[c.x0, c.i], [c.z0, c.j]]) assert.ok(v >= i * d.pitch + d.margin && v + c.R <= (i + 1) * d.pitch - d.margin, 'inside the cell by the margin');
      if (MATH_SHAPES[c.shape].axial) assert.equal(c.yaw % 1024, 0, 'an axial shape turns by quarters');
      assert.ok(c.yaw >= 0 && c.yaw < 4096);
    }
    for (const n of count) assert.ok(n === Math.floor(N / S) || n === Math.ceil(N / S), `a shape ${n} times in ${N}`);
  }
  assert.notDeepEqual(M.mathLayout(M.mathDesc({ seed: 1 })).cells, M.mathLayout(M.mathDesc({ seed: 2 })).cells);
  assert.throws(() => M.mathDesc({ rMin: 16 }), /smallest R/);
  assert.throws(() => M.mathDesc({ pitch: 100 }), /no room/);
}
const HALF_CUBE = { name: 'half cube (the test\'s)', kind: 'solid', axial: true, inside: x => x >= 0 };
/* No shape in the catalogue has undrawn points and reads its fit off them
   (Costa's brings its own fit), so a disc of the test's own does: a plane
   whose points past a radius are NaN, its fit read off the rest. */
const NAN_DISC = { name: 'undrawn disc (the test\'s)', kind: 'surface', up: 1, grid: [48, 48],
  at: (s, t, o) => { const x = 2 * s - 1, z = 2 * t - 1;
    if (x * x + z * z > 0.6){ o[0] = o[1] = o[2] = NaN; return; }
    o[0] = x; o[1] = 0.3 * x * z + 0.2; o[2] = z; } };
function suite(M, { quick = false } = {}){
  checkLayout(M);
  const shapes = quick ? QUICK_SHAPES.map(byName) : MATH_SHAPES;
  for (const s of shapes){
    // An axial shape is turned by quarters only; at any other yaw its corners leave the box.
    for (const [R, yaw0] of quick ? [[40, 700]] : [[32, 0], [48, 700], [64, 2900], [128, 1500]]){
      const yaw = s.axial ? 1024 * (yaw0 % 4) : yaw0;
      if (s.kind === 'solid') checkSolid(M, s, R, yaw);
      else if (s.kind === 'sheet') checkSheet(M, s, R, yaw);
      else if (R <= 64) checkSplat(M, s, R, yaw);
      checkCount(M, s, R, yaw);
    }
    if (s.kind === 'solid' || s.kind === 'sheet') checkQuarter(M, s, quick ? 24 : 37);
  }
  /* No shape in the catalogue cuts itself on a plane through the middle
     column, so none sees an inexact quarter turn (cos 90° is 6e-17, which
     moves a centre at x = 0 off it): the sphericon's halves agree on their
     cut. A half cube does, at an odd R, so it holds the exact turns. */
  checkQuarter(M, HALF_CUBE, 25);
  // A thick shell: at R = 40 a surface is 1.1 voxels a side, too thin for the
  // coverage check to see a sampling with gaps (steps of 2.5 voxels passed).
  if (quick) checkSplat(M, byName('möbius strip'), 96, 1900);
  checkSplat(M, NAN_DISC, 40, 700);
  for (const seed of quick ? [1] : [1, 2]){
    const { desc, w } = checkWorld(M, { seed });
    checkColour(M, desc, w);
  }
}

test('every shape stays in its box, at every size and turn', () => {
  for (const s of MATH_SHAPES) for (const R of [32, 128]) for (const yaw of s.axial ? [0, 1024, 3072] : [0, 517, 2900]){
    const pad = 4, S = R + 2 * pad, v = CORE.voxelize(s, R, yaw, { pad, skip: false });
    assert.equal(v.clipped, 0, `${s.name} R=${R} yaw=${yaw} clipped`);
    assert.ok(v.voxels > 0, `${s.name} R=${R} is empty`);
    for (let z = 0, n = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++, n++)
      if (v.occ[n] && (x < pad || y < pad || z < pad || x >= R + pad || y >= R + pad || z >= R + pad)) assert.fail(`${s.name} R=${R} yaw=${yaw}: a voxel at ${x - pad},${y - pad},${z - pad}, outside its box`);
  }
});
test('every shape is one piece, or its own count (the borromean rings three)', () => {
  const many = [];
  for (const s of MATH_SHAPES) for (const R of [32, 64, 128]){
    const n = pieces(CORE.voxelize(s, R, s.axial ? 1024 : 900).occ, R);
    if (n !== (s.pieces ?? 1)) many.push(`${s.name} R=${R}: ${n}`);
  }
  assert.deepEqual(many, []);
});
test('the hilbert curve visits every point once, a unit step at a time', () => {
  for (let b = 1; b <= 4; b++){
    const n = 2 ** b, seen = new Set();
    let last = null;
    for (let i = 0; i < n ** 3; i++){
      const p = hilbertPoint(i, b);
      assert.ok(p.every(v => v >= 0 && v < n), `order ${b}: point ${i} outside`);
      seen.add(p.join());
      if (last) assert.equal(Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) + Math.abs(p[2] - last[2]), 1, `order ${b}: step ${i}`);
      last = p;
    }
    assert.equal(seen.size, n ** 3);
  }
});
test('the layout: boxes in their cells, sizes, turns, an even deck', () => {
  checkLayout(CORE);
  assert.equal(CORE.mathParam(CORE.mathFromParam('4,48,96', 3, 10)), '4,48,96');
});
test('the full suite: every shape against its oracle, two worlds against their stamps, colour', () => suite(CORE));
test('a world built in three parts is the world built in one', () => {
  const desc = CORE.mathDesc({ ...SMALL, seed: 3 }), one = CORE.buildMath(desc), three = CORE.buildMath(desc, { parts: 3 });
  const map = one.store.importKeys(three.store.snapshot().keys);
  assert.equal(map[three.root], one.root);
  assert.deepEqual(three.table, one.table);
});
test('a math world goes through a world file and keeps its colour', async () => {
  const desc = CORE.mathDesc({ ...SMALL, seed: 1 }), w = CORE.buildMath(desc), colour = { ...desc, table: w.table };
  const bytes = await writeVdag([{ keys: w.store.snapshot().keys, root: w.root, D: desc.D, name: 'math', colour }], { colourOf });
  const { worlds: [r] } = await readVdag(bytes, { colourOf });
  assert.equal(r.colourStatus, 'same');
  assert.deepEqual(r.colour.table, w.table);
  const a = colourOf(colour), b = colourOf(r.colour);
  for (let k = 0; k < 2000; k++){ const x = (k * 37) % 256 + 0.5, y = (k * 53) % 256 + 0.5, z = (k * 71) % 256 + 0.5; assert.equal(b(x, y, z), a(x, y, z)); }
});
/* The page's D = 9 world (stream.test.js pins its workers' build to these). */
test('the D = 9 world is pinned', () => {
  const w = CORE.buildMath(CORE.mathDesc({ D: 9 })), c = createCounts(w.store);
  assert.deepEqual([c.of(w.root), w.nodes], PIN_D9);
});
export const PIN_D9 = [1284573, 17252];

/* Each mutant: [name, the text, what replaces it]. */
const MUTANTS = [
  ['no exact quarter', 'if (a % (YAW_STEPS / 4) === 0) return QUARTER[a / (YAW_STEPS / 4)];', ''],
  ['turned the other way', 'if (shape.inside(c * bx - s * bz, by, s * bx + c * bz, d)){', 'if (shape.inside(c * bx + s * bz, by, -s * bx + c * bz, d)){'],
  ['voxel corners', 'const P = i => (2 * (i - pad) + 1) / R - 1,', 'const P = i => (2 * (i - pad)) / R - 1,'],
  ['thin sheet', 'const G = S + 2, F = new Float64Array(G * G * G), tau = SHELL(R) * 2 / R, h2 = 4 / R;', 'const G = S + 2, F = new Float64Array(G * G * G), tau = SHELL(R) / R, h2 = 4 / R;'],
  ['one-sided gradient', 'gx = (F[m + 1] - F[m - 1]) / h2', 'gx = (F[m + 1] - F[m]) / h2'],
  ['no clip', 'if (shape.clip(ox, by, oz)){ occ[n] = 1; voxels++; }', '{ occ[n] = 1; voxels++; }'],
  ['coarse steps', 'export const YAW_STEPS = 4096, STEP = 0.45, TABLE_WORDS = 7;', 'export const YAW_STEPS = 4096, STEP = 2.5, TABLE_WORDS = 7;'],
  ['ball off centre', "const f = [p & 1, p >> 1 & 1, p >> 2 & 1].map(b => b ? 0.75 : 0.25), list = [];", "const f = [p & 1, p >> 1 & 1, p >> 2 & 1].map(b => b ? 0.25 : 0.75), list = [];"],
  ['splat turned the other way', 'V[k] = snapV((c * x + s * z + 1) * half + pad);', 'V[k] = snapV((c * x - s * z + 1) * half + pad);'],
  ['no margin', 'const s = (1 - margin) / ext;', 'const s = 1 / ext;'],
  ['mirrored up', 'if (up === 2){ p[k + 1] = z; p[k + 2] = -y; }', 'if (up === 2){ p[k + 1] = z; p[k + 2] = y; }'],
  ['sinks a voxel', 'const { occ, voxels } = voxelize(MATH_SHAPES[shape], R, yaw), y0 = restingY(occ, R, x0, z0, ground.top);', 'const { occ, voxels } = voxelize(MATH_SHAPES[shape], R, yaw), y0 = restingY(occ, R, x0, z0, ground.top) - 1;'],
  ['row off by one', 'table.set([c.shape, c.R, c.yaw, c.x0, y0, c.z0, voxels], TABLE_WORDS * cell);', 'table.set([c.shape, c.R, c.yaw, c.x0 + 1, y0, c.z0, voxels], TABLE_WORDS * cell);'],
  ['uneven deck', 'if (c % S === 0) deck = deckOf(S, hash32(seed, 0x6d617468 + c / S));', 'deck = deckOf(S, hash32(seed, 0x6d617468 + c));'],
  ['margin ignored', 'cells.push({ i, j, shape, R, yaw, x0: i * pitch + margin + hash32(h, 3) % span,', 'cells.push({ i, j, shape, R, yaw, x0: i * pitch + hash32(h, 3) % span,'],
  ['plain gamut always', 'const g = v => { const t = k * (v < 0 ? 0 : v >= 1 ? 0.9999999 : v);', 'const g = v => { const t = (v < 0 ? 0 : v >= 1 ? 0.9999999 : v);'],
  ['colour unturned', 'return rgb8(g((c * bx - sn * bz + 1) / 2), g((by + 1) / 2), g((sn * bx + c * bz + 1) / 2));', 'return rgb8(g((bx + 1) / 2), g((by + 1) / 2), g((bz + 1) / 2));'],
  ['ground colour lost', '&& !ground.inside(x * s - 1, y * s - 1, z * s - 1)){', '){'],
  ['size ignored', '[lo, hi] = sizeRange(MATH_SHAPES[shape], rMin, rMax),', '[lo, hi] = [rMin, rMax],'],
  ['no nearer end', 'return b < rMin ? [rMin, rMin] : [rMax, rMax];', 'return [rMin, rMax];'],
  ['one patch', 'for (let q = 0; q < (shape.patches ?? 1); q++){', 'for (let q = 0; q < 1; q++){'],
  ['undrawn points in the fit', 'if (p[k] === p[k]) for (let a = 0; a < 3; a++){ lo[a]', 'for (let a = 0; a < 3; a++){ lo[a]'],
];
test('every mutant of the math world is caught', async t => {
  const src = readFileSync(new URL('../math-core.js', import.meta.url), 'utf8');
  const file = k => fileURLToPath(new URL(`../mutant-math-${k}.js`, import.meta.url));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in math-core.js`);
      writeFileSync(file(k), src.replace(from, to));
      const M = await import(new URL(`../mutant-math-${k}.js`, import.meta.url).href);
      denseGround = null;
      let caught = null;
      try { suite(M, { quick: true }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally {
    for (let k = 0; k < MUTANTS.length; k++) rmSync(file(k), { force: true });
  }
});
