/* Simple shapes: the smooth-content corpus for Q16 (docs/hashcons-findings.md,
   open question 1).

   block-showroom's specimens are porous: 54% of their voxels at R=256 are
   surface voxels. A brick-size decision also needs the other extreme,
   smooth solids whose surface is a thin sheet, where §10.3 predicted that a
   16³ brick sees only ~6% of its voxels. These are the cheapest fields
   that cover that range: two closed solids, a thin shell, a planar cut, a
   heightfield, a periodic porous sheet, a rotated box and an asymmetric
   blob. Each is a predicate on the voxel centre p ∈ (−1, 1)³,
   p = (2i + 1)/R − 1, so it is exact at any R and symmetric where the
   shape is.

   Each also has a bound for building big worlds top-down (fieldOf below,
   docs/stream-plan.md decision 13): a function f with f ≤ 0 exactly where
   `inside` holds, and a Lipschitz constant `lip`, |f(p) − f(q)| ≤ lip·|p − q|.
   Most are distances (lip 1). The two that aren't:
   - terrain: value noise with a smoothstep has slope ≤ 1.5 per unit, so
     the 5-octave fbm has ≤ Σ 0.5^(o+1)·2^o·1.5 = 3.75; times 1.5 (the
     input scale) and 0.6 (the height) that's 3.375 along x and along z,
     and |∇f| ≤ √(1 + 2·3.375²) = 4.88;
   - gyroid: each partial is 2π·(cos a cos b − sin a sin c), at most 2π√2
     in size by Cauchy–Schwarz, so |∇f| ≤ 2π√6 = 15.39.
   A bound that is too small builds a wrong DAG, and dag-core.test.js
   compares every shape against fromDense voxel for voxel. */

const len = (x, y, z) => Math.sqrt(x*x + y*y + z*z);

// Value noise on an integer lattice, smoothstepped, a few octaves: just
// enough for an asymmetric heightfield with no repeating structure.
function hash3(i, j, k){
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(k, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h ^= h >>> 13;
  return ((h >>> 0) / 4294967296);
}
function noise2(x, y){
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash3(i, j, 7), b = hash3(i + 1, j, 7), c = hash3(i, j + 1, 7), d = hash3(i + 1, j + 1, 7);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
const fbm = (x, y) => { let v = 0, amp = 0.5, f = 1; for (let o = 0; o < 5; o++){ v += amp * noise2(x * f, y * f); amp *= 0.5; f *= 2; } return v; };

// A fixed rotation (about the axis (1,2,3), 0.6 rad), for the box.
const ROT = (() => {
  const n = len(1, 2, 3), [x, y, z] = [1 / n, 2 / n, 3 / n], c = Math.cos(0.6), s = Math.sin(0.6), t = 1 - c;
  return [[t*x*x + c, t*x*y - s*z, t*x*z + s*y], [t*x*y + s*z, t*y*y + c, t*y*z - s*x], [t*x*z - s*y, t*y*z + s*x, t*z*z + c]];
})();

export const SHAPES = [
  { name: 'sphere',    note: 'solid ball, r = 0.8',
    inside: (x, y, z) => len(x, y, z) <= 0.8,
    f: (x, y, z) => len(x, y, z) - 0.8, lip: 1 },
  { name: 'shell',     note: 'hollow ball, wall 0.8 → 0.7',
    inside: (x, y, z) => { const r = len(x, y, z); return r <= 0.8 && r >= 0.7; },
    f: (x, y, z) => { const r = len(x, y, z); return Math.max(r - 0.8, 0.7 - r); }, lip: 1 },
  { name: 'torus',     note: 'R = 0.55, r = 0.2, about y',
    inside: (x, y, z) => (Math.hypot(x, z) - 0.55) ** 2 + y * y <= 0.04,
    f: (x, y, z) => Math.hypot(Math.hypot(x, z) - 0.55, y) - 0.2, lip: 1 },
  { name: 'half-space', note: 'x + 2y + 3z ≤ 0.3·√14, a tilted planar cut',
    inside: (x, y, z) => x + 2*y + 3*z <= 0.3 * Math.sqrt(14),
    f: (x, y, z) => (x + 2*y + 3*z) / Math.sqrt(14) - 0.3, lip: 1 },
  { name: 'terrain',   note: 'y ≤ heightfield, 5-octave value noise',
    inside: (x, y, z) => y <= 0.6 * fbm(1.5 * x + 4, 1.5 * z + 4) - 0.3,
    f: (x, y, z) => y - (0.6 * fbm(1.5 * x + 4, 1.5 * z + 4) - 0.3), lip: 4.9 },
  { name: 'gyroid',    note: '|gyroid| ≤ 0.25, 2 periods: porous, smooth',
    inside: (x, y, z) => { const k = 2 * Math.PI; const [a, b, c] = [k*x, k*y, k*z];
      return Math.abs(Math.sin(a)*Math.cos(b) + Math.sin(b)*Math.cos(c) + Math.sin(c)*Math.cos(a)) <= 0.25; },
    f: (x, y, z) => { const k = 2 * Math.PI; const [a, b, c] = [k*x, k*y, k*z];
      return Math.abs(Math.sin(a)*Math.cos(b) + Math.sin(b)*Math.cos(c) + Math.sin(c)*Math.cos(a)) - 0.25; }, lip: 15.4 },
  { name: 'box',       note: 'cube of half-side 0.5, rotated 0.6 rad about (1,2,3)',
    inside: (x, y, z) => { const p = ROT.map(r => r[0]*x + r[1]*y + r[2]*z);
      return Math.max(Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2])) <= 0.5; },
    f: (x, y, z) => { const p = ROT.map(r => r[0]*x + r[1]*y + r[2]*z);
      return Math.max(Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2])) - 0.5; }, lip: 1 },
  { name: 'blob',      note: 'union of 4 off-centre balls',
    inside: (x, y, z) => len(x - 0.3, y - 0.1, z + 0.2) <= 0.45 || len(x + 0.35, y + 0.25, z - 0.1) <= 0.35
                      || len(x + 0.1, y - 0.45, z - 0.3) <= 0.3 || len(x - 0.05, y + 0.5, z + 0.45) <= 0.25,
    f: (x, y, z) => Math.min(len(x - 0.3, y - 0.1, z + 0.2) - 0.45, len(x + 0.35, y + 0.25, z - 0.1) - 0.35,
                             len(x + 0.1, y - 0.45, z - 0.3) - 0.3, len(x - 0.05, y + 0.5, z + 0.45) - 0.25), lip: 1 },
];

export function denseShape(shape, R){
  const occ = new Uint8Array(R ** 3);
  let filled = 0;
  for (let k = 0; k < R; k++){
    const z = (2 * k + 1) / R - 1;
    for (let j = 0; j < R; j++){
      const y = (2 * j + 1) / R - 1;
      for (let i = 0; i < R; i++){
        if (shape.inside((2 * i + 1) / R - 1, y, z)){ occ[i + R * (j + R * k)] = 1; filled++; }
      }
    }
  }
  return { occ, filled };
}

/* A shape as a dag-core fromField classifier for a world of side 2^D.
   A level-k node's voxel centres span a box of half-side (2^k − 1)/R
   around its centre, so if |f(centre)| is more than lip times that box's
   half-diagonal, every voxel in it agrees with the centre. A voxel itself
   is decided by `inside`, the same expression denseShape uses, so the two
   builders agree bit for bit (the margin of 1e-12 absorbs rounding between
   f and inside at the box corners). */
export function fieldOf(shape, D){
  const R = 2 ** D, root3 = Math.sqrt(3);
  return (k, x, y, z) => {
    if (k === 0) return shape.inside((2 * x + 1) / R - 1, (2 * y + 1) / R - 1, (2 * z + 1) / R - 1) ? 1 : 0;
    const s = 2 ** k, r = shape.lip * root3 * (s - 1) / R + 1e-12;
    const v = shape.f((2 * x + 1) * s / R - 1, (2 * y + 1) * s / R - 1, (2 * z + 1) * s / R - 1);
    return v > r ? 0 : v < -r ? 1 : -1;
  };
}
