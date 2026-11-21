/* ================== MATH SHAPES (pure, no imports) =====================
   The catalogue of the math world (docs/math-world.md, asked for
   2026-11-20): famous surfaces and interesting solids, each written once
   in its own frame and voxelized by math-core.js at any R from 32 to 128.

   THE FRAME. Every object lives in (−1, 1)³ with y up. One that is turned
   by any yaw (most of them) must also lie inside the unit cylinder,
   x² + z² ≤ 1, so a turn about y never carries it out of its box; one
   marked `axial` is turned by quarter turns only (its faces are the
   point: the sponge, the cubic surfaces, the Hilbert curve) and may fill
   the cube. math-core.test.js holds every object inside its box at every
   size and at random yaws, with a padded box to catch what would spill.

   FOUR KINDS, by how they are voxelized (math-core.js's voxelize):
   - 'solid': `inside(x, y, z, d)`, asked at each voxel centre. `d` is what
     the object needs to know of R (`detail(R)`: the sponge's levels, the
     Sierpinski's R), so a sponge never has holes thinner than a voxel and a
     half. It must say no outside the cube (the test's padded box asks);
   - 'sheet': an implicit surface f = 0 thickened to a slab, a voxel kept
     where |f| / |∇f| (the distance to the surface, to first order) is
     within the shell's half thickness, inside `clip`. f is sampled once a
     voxel and the gradient read off the grid, so it costs one evaluation
     a voxel, not seven;
   - 'surface': a parametric surface `at(u, v, out)` on [0, 1]², sampled
     on a grid (`grid`), each grid quad then cut finely enough in the
     box's voxels to leave no gap, every sample a small ball;
   - 'curve': `paths(d)`, polylines, each segment cut the same way, every
     sample a ball of the tube's radius (`tube`, in the fitted frame).
   A surface's or a curve's raw coordinates are fitted into the frame by
   math-core (centred, scaled into the cylinder or the cube, `up` naming
   the raw axis that becomes y), so their formulas are the textbook ones.

   Everything here is a pure function of its arguments: workers and the
   main thread build the same voxels. No randomness; the Lorenz attractor
   is a fixed RK4 run. */

const PHI = (1 + Math.sqrt(5)) / 2, TAU = 2 * Math.PI;
const len = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
const clamp01 = v => v < 0 ? 0 : v >= 1 ? 0.9999999999 : v;

/* ---- helpers for the polyhedra ------------------------------------------ */
// Unit normals and a support distance: inside when |n·p| ≤ d for every n.
const unit = v => { const l = len(...v); return v.map(c => c / l); };
const cyclic = vs => vs.flatMap(([a, b, c]) => [[a, b, c], [c, a, b], [b, c, a]]);
const DODECA = cyclic([[0, 1, PHI], [0, 1, -PHI]]).map(unit);                    // 6 face pairs
const ICOSA = [[1, 1, 1], [1, 1, -1], [1, -1, 1], [-1, 1, 1], ...cyclic([[0, 1 / PHI, PHI], [0, 1 / PHI, -PHI]])].map(unit); // 10 face pairs
// Circumradius over inradius, √3·√(3 − φ)/φ = 1.2584, the same for the dodecahedron and the icosahedron.
const PLATO = Math.sqrt(3) * Math.sqrt(3 - PHI) / PHI;
const slabs = (N, d) => (x, y, z) => { for (const n of N) if (Math.abs(n[0] * x + n[1] * y + n[2] * z) > d) return false; return true; };

// A rotation matrix (row-major) by `a` about the unit axis `n`.
function axisAngle(n, a){
  const [x, y, z] = n, c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [t*x*x + c, t*x*y - s*z, t*x*z + s*y, t*x*y + s*z, t*y*y + c, t*y*z - s*x, t*x*z - s*y, t*y*z + s*x, t*z*z + c];
}
const mul3 = (A, B) => Array.from({ length: 9 }, (_, k) => { const i = k / 3 | 0, j = k % 3; return A[3*i] * B[j] + A[3*i + 1] * B[3 + j] + A[3*i + 2] * B[6 + j]; });

/* The compound of five cubes: the cube (±h)³ and its four turns by 72° about
   a five-fold axis of the dodecahedron round it, (0, 1, φ)/|·| here (each
   cube's eight corners are eight of the dodecahedron's twenty). The whole
   is turned first so that axis is y: the compound stands on its five-fold
   axis, and any yaw suits it. */
const FIVE = (() => {
  const a = unit([0, 1, PHI]), up = [0, 1, 0];
  // Turn y onto a: about y × a by the angle between them.
  const ax = unit([up[1] * a[2] - up[2] * a[1], up[2] * a[0] - up[0] * a[2], up[0] * a[1] - up[1] * a[0]]);
  const M = axisAngle(ax, Math.acos(a[1]));
  return [0, 1, 2, 3, 4].map(k => mul3(axisAngle(a, -TAU * k / 5), M));
})();

/* The regular tetrahedron for the Sierpinski fractal: base down, apex up,
   the base's corners on a circle of 0.95 (an edge of 0.95√3, a height of
   0.95√2), centred in y, scaled by R for the slack below (which carried the
   corners out of the cylinder at R = 32 and 48). Barycentric coordinates by
   a precomputed inverse. */
const TETRA_R = 0.95;
const TETRA = (() => {
  const r = TETRA_R, h = r * Math.SQRT2 / 2, V = [[0, h, 0]];
  for (const t of [90, 210, 330]) V.push([r * Math.cos(t * Math.PI / 180), -h, r * Math.sin(t * Math.PI / 180)]);
  // λ1..3 from p − V0 = Σ λi (Vi − V0); λ0 = 1 − Σ.
  const E = [1, 2, 3].map(i => V[i].map((c, k) => c - V[0][k]));
  const m = [[E[0][0], E[1][0], E[2][0]], [E[0][1], E[1][1], E[2][1]], [E[0][2], E[1][2], E[2][2]]];
  const det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const inv = [
    [(m[1][1] * m[2][2] - m[1][2] * m[2][1]) / det, (m[0][2] * m[2][1] - m[0][1] * m[2][2]) / det, (m[0][1] * m[1][2] - m[0][2] * m[1][1]) / det],
    [(m[1][2] * m[2][0] - m[1][0] * m[2][2]) / det, (m[0][0] * m[2][2] - m[0][2] * m[2][0]) / det, (m[0][2] * m[1][0] - m[0][0] * m[1][2]) / det],
    [(m[1][0] * m[2][1] - m[1][1] * m[2][0]) / det, (m[0][1] * m[2][0] - m[0][0] * m[2][1]) / det, (m[0][0] * m[1][1] - m[0][1] * m[1][0]) / det]];
  return { V, inv };
})();
// The Reuleaux tetrahedron's corners: a tetrahedron of circumradius 0.95, apex up.
const REULEAUX = (() => {
  const r = 0.95, V = [[0, r, 0]];
  for (const t of [90, 210, 330]) V.push([r * 2 * Math.SQRT2 / 3 * Math.cos(t * Math.PI / 180), -r / 3, r * 2 * Math.SQRT2 / 3 * Math.sin(t * Math.PI / 180)]);
  return { V, a: r * 4 / Math.sqrt(6) };
})();

/* ---- the catalogue ---------------------------------------------------------
   Families, for the panel: polyhedra and solids, fractals, algebraic,
   minimal and periodic surfaces, parametric surfaces, knots and curves. */
export const MATH_FAMILIES = ['polyhedra and solids', 'fractals', 'algebraic', 'minimal and periodic', 'parametric surfaces', 'knots and curves'];

export const MATH_SHAPES = [
  /* ---- polyhedra and solids ---- */
  { name: 'dodecahedron', family: 0, kind: 'solid', note: 'the Platonic solid of twelve pentagons',
    inside: slabs(DODECA, 0.97 / PLATO) },
  { name: 'icosahedron', family: 0, kind: 'solid', note: 'the Platonic solid of twenty triangles',
    inside: slabs(ICOSA, 0.97 / PLATO) },
  { name: 'five cubes', family: 0, kind: 'solid', note: 'the compound of five cubes, on its five-fold axis',
    inside: (x, y, z) => {
      const h = 0.97 / Math.sqrt(3);
      for (const M of FIVE){
        if (Math.abs(M[0] * x + M[1] * y + M[2] * z) <= h && Math.abs(M[3] * x + M[4] * y + M[5] * z) <= h && Math.abs(M[6] * x + M[7] * y + M[8] * z) <= h) return true;
      }
      return false;
    } },
  { name: 'stella octangula', family: 0, kind: 'solid', axial: true, note: 'two tetrahedra through each other, Kepler\'s star',
    inside: (x, y, z) => {
      const s = 0.97, a = x / s, b = y / s, c = z / s;
      return (-a - b - c <= 1 && -a + b + c <= 1 && a - b + c <= 1 && a + b - c <= 1) || (a + b + c <= 1 && a - b - c <= 1 && -a + b - c <= 1 && -a - b + c <= 1);
    } },
  { name: 'steinmetz', family: 0, kind: 'solid', note: 'the tricylinder: three cylinders\' common part',
    inside: (x, y, z) => { const r = 0.96 * 0.96; return x * x + y * y <= r && y * y + z * z <= r && x * x + z * z <= r; } },
  { name: 'reuleaux tetrahedron', family: 0, kind: 'solid', note: 'four balls, each centred on a corner of a tetrahedron',
    inside: (x, y, z) => { const { V, a } = REULEAUX; for (const v of V) if (len(x - v[0], y - v[1], z - v[2]) > a) return false; return true; } },
  { name: 'sphericon', family: 0, kind: 'solid', note: 'a double cone cut on its axis, one half turned a quarter: it rolls with one face',
    inside: (x, y, z) => { const s = 1 / 0.97, a = x * s, b = y * s, c = z * s;
      return c >= 0 ? Math.abs(a) + Math.hypot(b, c) <= 1 : Math.abs(b) + Math.hypot(a, c) <= 1; } },

  /* ---- fractals ---- */
  /* The Menger sponge: base-3 digits of the cube's coordinates, a point gone
     where two of a level's three digits are 1. Levels so the smallest hole is
     at least a voxel and a half: 2 below R = 41, 3 to 121, 4 from there. */
  { name: 'menger sponge', family: 1, kind: 'solid', axial: true, note: 'the cube with every middle third bored out, levels by size',
    detail: R => Math.max(2, Math.min(4, Math.floor(Math.log(R / 1.5) / Math.log(3)))),
    inside: (x, y, z, d) => {
      if (Math.abs(x) > 1 || Math.abs(y) > 1 || Math.abs(z) > 1) return false;
      let a = clamp01((x + 1) / 2), b = clamp01((y + 1) / 2), c = clamp01((z + 1) / 2);
      for (let k = 0; k < d; k++){
        a *= 3; b *= 3; c *= 3;
        const i = Math.floor(a), j = Math.floor(b), m = Math.floor(c);
        a -= i; b -= j; c -= m;
        if ((i === 1) + (j === 1) + (m === 1) >= 2) return false;
      }
      return true;
    } },
  /* The Sierpinski tetrahedron by barycentric coordinates: a point is in corner
     i's half-size copy when λi ≥ ½, and λ' = 2λ − e_i is where it is in it.
     Levels so the smallest copy is at least eight voxels across: at five levels
     the fractal is 1/32 of the tetrahedron's volume, a copy 2.6 voxels on an
     edge at R = 96, and voxel centres caught it as dust (0.2% of the box).
     The copies touch only at their corners, which voxel centres miss: at R = 64
     it fell into 39 pieces. So each test has a slack of three quarters of a
     voxel (δ in λ, which grows by two a level as λ does), and the copies join.
     `detail` is R itself: the levels and the slack both follow from it. */
  { name: 'sierpinski tetrahedron', family: 1, kind: 'solid', note: 'four half-size copies of itself, levels by size',
    detail: R => R,
    inside: (x, y, z, R) => {
      // The slack grows the tetrahedron about its centre by 1 + 4δ, its corners
      // 6/(R√2) = 4.24/R further out, so it's drawn at a base radius of
      // 0.985 − 4.25/R: TETRA scaled by k.
      const k = TETRA_R / (0.985 - 4.25 / R), { V, inv } = TETRA, levels = Math.max(2, Math.min(4, Math.floor(Math.log2(R / 8))));
      const p = [x * k - V[0][0], y * k - V[0][1], z * k - V[0][2]];
      const l = [0, inv[0][0] * p[0] + inv[0][1] * p[1] + inv[0][2] * p[2], inv[1][0] * p[0] + inv[1][1] * p[1] + inv[1][2] * p[2], inv[2][0] * p[0] + inv[2][1] * p[1] + inv[2][2] * p[2]];
      l[0] = 1 - l[1] - l[2] - l[3];
      // λ changes by 1/height a unit, the height 0.95√2; a voxel is 2k/R units.
      let slack = 0.75 * 2 * k / R / (TETRA_R * Math.SQRT2);
      if (l[0] < -slack || l[1] < -slack || l[2] < -slack || l[3] < -slack) return false;
      for (let k = 0; k < levels; k++){
        let i = 0;
        for (let j = 1; j < 4; j++) if (l[j] > l[i]) i = j;
        if (l[i] < 0.5 - slack) return false;
        for (let j = 0; j < 4; j++) l[j] = j === i ? 2 * l[j] - 1 : 2 * l[j];
        slack *= 2;
      }
      return true;
    } },
  /* The power-8 Mandelbulb (White and Nylander), its z axis up. Ten
     iterations, escape at 2; a ball of 1.2 holds it. */
  { name: 'mandelbulb', family: 1, kind: 'solid', note: 'the power-8 Mandelbulb, ten iterations',
    inside: (X, Y, Z) => {
      const s = 1.18, cx = X * s, cy = Z * s, cz = Y * s;
      if (cx * cx + cy * cy + cz * cz > 1.44) return false;
      let x = cx, y = cy, z = cz;
      for (let i = 0; i < 10; i++){
        const r = Math.sqrt(x * x + y * y + z * z);
        if (r > 2) return false;
        const th = 8 * Math.acos(r > 0 ? z / r : 1), ph = 8 * Math.atan2(y, x), r8 = r ** 8;
        x = r8 * Math.sin(th) * Math.cos(ph) + cx; y = r8 * Math.sin(th) * Math.sin(ph) + cy; z = r8 * Math.cos(th) + cz;
      }
      return true;
    } },

  /* ---- algebraic ---- */
  /* Taubin's heart, (x² + 9/4 y² + z² − 1)³ − x² z³ − 9/80 y² z³ ≤ 0, its z up:
     x within ±1.14, z from −1 to 1.25, so scaled by 1.16 and lifted by 0.12. */
  { name: 'heart', family: 2, kind: 'solid', note: 'Taubin\'s heart surface, a sextic',
    inside: (X, Y, Z) => {
      const s = 1.2, x = X * s, y = Z * s, z = Y * s + 0.13, q = x * x + 2.25 * y * y + z * z - 1, z3 = z * z * z;
      return q * q * q - x * x * z3 - 0.1125 * y * y * z3 <= 0;
    } },
  /* The tanglecube, x⁴ − 5x² + y⁴ − 5y² + z⁴ − 5z² + 11.8 ≤ 0: it reaches
     x² = (5 + √27.8)/2 = 5.136 at most, so |x| ≤ 2.266, scaled by 2.34. */
  { name: 'tanglecube', family: 2, kind: 'solid', axial: true, note: 'x⁴ − 5x² + y⁴ − 5y² + z⁴ − 5z² + 11.8 ≤ 0',
    inside: (X, Y, Z) => { const x = X * 2.34, y = Y * 2.34, z = Z * 2.34, a = x * x, b = y * y, c = z * z;
      return a * a - 5 * a + b * b - 5 * b + c * c - 5 * c + 11.8 <= 0; } },
  /* Barth's sextic, the surface with 65 double points (the most a sextic can
     have): 4(φ²x² − y²)(φ²y² − z²)(φ²z² − x²) − (1 + 2φ)(x² + y² + z² − 1)² = 0,
     inside a ball of radius 1.6 (in the formula's units). A sheet, not the
     solid f ≥ 0: the solid's twenty cones meet only at the nodes, points
     voxel centres miss, and at R = 64 it was five pieces; the surface
     thickened passes through every node. */
  { name: 'barth sextic', family: 2, kind: 'sheet', note: 'Barth\'s sextic: 65 double points, the surface in a ball',
    f: (X, Y, Z) => {
      const s = 1.6, x = X * s, y = Y * s, z = Z * s, a = x * x, b = y * y, c = z * z, p = PHI * PHI, r = a + b + c;
      return 4 * (p * a - b) * (p * b - c) * (p * c - a) - (1 + 2 * PHI) * (r - 1) * (r - 1);
    },
    clip: (x, y, z) => x * x + y * y + z * z <= 0.88 },

  /* ---- minimal and periodic surfaces, as sheets ---- */
  { name: 'gyroid', family: 3, kind: 'sheet', note: 'Schoen\'s gyroid, two and a half periods, in a ball',
    f: (x, y, z) => { const k = TAU * 1.25, a = k * x, b = k * y, c = k * z;
      return Math.sin(a) * Math.cos(b) + Math.sin(b) * Math.cos(c) + Math.sin(c) * Math.cos(a); },
    clip: (x, y, z) => x * x + y * y + z * z <= 0.94 },
  { name: 'schwarz p', family: 3, kind: 'sheet', axial: true, note: 'Schwarz\'s primitive surface, cos x + cos y + cos z = 0, two periods',
    f: (x, y, z) => Math.cos(TAU * x) + Math.cos(TAU * y) + Math.cos(TAU * z), clip: (x, y, z) => Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= 1 },
  { name: 'schwarz d', family: 3, kind: 'sheet', note: 'Schwarz\'s diamond surface, in a ball',
    f: (x, y, z) => { const k = TAU * 0.9, a = k * x, b = k * y, c = k * z, sa = Math.sin(a), sb = Math.sin(b), sc = Math.sin(c), ca = Math.cos(a), cb = Math.cos(b), cc = Math.cos(c);
      return sa * sb * sc + sa * cb * cc + ca * sb * cc + ca * cb * sc; },
    clip: (x, y, z) => x * x + y * y + z * z <= 0.94 },
  { name: 'monkey saddle', family: 3, kind: 'sheet', note: 'y = x³ − 3xz², a saddle with three valleys, over a disc',
    f: (x, y, z) => y - 0.7 * (x * x * x - 3 * x * z * z), clip: (x, y, z) => x * x + z * z <= 0.94 },
  { name: 'saddle', family: 3, kind: 'sheet', note: 'the hyperbolic paraboloid y = x² − z², over a disc',
    f: (x, y, z) => y - 0.8 * (x * x - z * z), clip: (x, y, z) => x * x + z * z <= 0.94 },

  /* ---- parametric surfaces ---- */
  /* The Klein bottle in its bottle shape (the parametrisation MathWorld
     gives), u ∈ [0, π], v ∈ [0, 2π]: the neck passes through the side. */
  { name: 'klein bottle', family: 4, kind: 'surface', up: 1, grid: [240, 120], note: 'the Klein bottle, its neck through its side',
    at: (s, t, o) => {
      const u = Math.PI * s, v = TAU * t, cu = Math.cos(u), su = Math.sin(u), cv = Math.cos(v), sv = Math.sin(v);
      const c2 = cu * cu, c3 = c2 * cu, c4 = c2 * c2, c5 = c4 * cu, c6 = c3 * c3, c7 = c6 * cu;
      o[0] = -2 / 15 * cu * (3 * cv - 30 * su + 90 * c4 * su - 60 * c6 * su + 5 * cu * cv * su);
      o[1] = -1 / 15 * su * (3 * cv - 3 * c2 * cv - 48 * c4 * cv + 48 * c6 * cv - 60 * su + 5 * cu * cv * su - 5 * c3 * cv * su - 80 * c5 * cv * su + 80 * c7 * cv * su);
      o[2] = 2 / 15 * (3 + 5 * cu * su) * sv;
    } },
  { name: 'möbius strip', family: 4, kind: 'surface', up: 1, grid: [240, 24], note: 'the one-sided band, standing',
    at: (s, t, o) => { const u = TAU * s, v = 0.8 * (t - 0.5), r = 1 + v * Math.cos(u / 2);
      o[0] = r * Math.cos(u); o[1] = r * Math.sin(u); o[2] = v * Math.sin(u / 2); } },
  /* Boy's surface by Bryant and Kusner's parametrisation over the unit disc
     (w = r e^{iθ}): the real projective plane immersed, three-fold about z. */
  { name: 'boy surface', family: 4, kind: 'surface', up: 2, grid: [96, 288], note: 'Boy\'s surface: the projective plane in space (Bryant–Kusner)',
    at: (s, t, o) => {
      const r = s, th = TAU * t, wr = r * Math.cos(th), wi = r * Math.sin(th);
      // w², w³, w⁴, w⁶ by complex products.
      const w2r = wr * wr - wi * wi, w2i = 2 * wr * wi, w3r = w2r * wr - w2i * wi, w3i = w2r * wi + w2i * wr;
      const w4r = w2r * w2r - w2i * w2i, w4i = 2 * w2r * w2i, w6r = w3r * w3r - w3i * w3i, w6i = 2 * w3r * w3i;
      const dr = w6r + Math.sqrt(5) * w3r - 1, di = w6i + Math.sqrt(5) * w3i, dd = dr * dr + di * di;
      const div = (ar, ai) => [(ar * dr + ai * di) / dd, (ai * dr - ar * di) / dd];
      // w(1 − w⁴), w(1 + w⁴), 1 + w⁶
      const a = div(wr * (1 - w4r) + wi * w4i, wi * (1 - w4r) - wr * w4i), b = div(wr * (1 + w4r) - wi * w4i, wi * (1 + w4r) + wr * w4i), c = div(1 + w6r, w6i);
      const g1 = -1.5 * a[1], g2 = -1.5 * b[0], g3 = c[1] - 0.5, g = g1 * g1 + g2 * g2 + g3 * g3;
      o[0] = g1 / g; o[1] = g2 / g; o[2] = g3 / g;
    } },
  { name: 'enneper surface', family: 4, kind: 'surface', up: 2, grid: [64, 256], note: 'Enneper\'s minimal surface, folding over itself',
    at: (s, t, o) => { const r = 1.45 * s, th = TAU * t, u = r * Math.cos(th), v = r * Math.sin(th);
      o[0] = u - u * u * u / 3 + u * v * v; o[1] = v - v * v * v / 3 + v * u * u; o[2] = u * u - v * v; } },
  { name: 'dini surface', family: 4, kind: 'surface', up: 2, grid: [320, 64], note: 'Dini\'s twisted pseudosphere',
    at: (s, t, o) => { const u = 4 * Math.PI * s, v = 0.25 + 1.5 * t, a = 1, b = 0.12;
      o[0] = a * Math.cos(u) * Math.sin(v); o[1] = a * Math.sin(u) * Math.sin(v); o[2] = a * (Math.cos(v) + Math.log(Math.tan(v / 2))) + b * u; } },
  { name: 'seashell', family: 4, kind: 'surface', up: 2, grid: [360, 64], note: 'a conical spiral shell (von Seggern)',
    at: (s, t, o) => { const u = 6 * Math.PI * s, v = TAU * t, e = Math.exp(u / (6 * Math.PI)), c = Math.cos(v / 2) ** 2;
      o[0] = 2 * (1 - e) * Math.cos(u) * c; o[1] = 2 * (-1 + e) * Math.sin(u) * c; o[2] = 1 - e * e - Math.sin(v) + e * Math.sin(v); } },
  /* Steiner's Roman surface: the sphere through (x, y, z) → (yz, zx, xy). */
  { name: 'roman surface', family: 4, kind: 'surface', up: 1, grid: [192, 96], note: 'Steiner\'s Roman surface: the sphere by (yz, zx, xy)',
    at: (s, t, o) => { const th = TAU * s, ph = Math.PI * t, x = Math.sin(ph) * Math.cos(th), y = Math.sin(ph) * Math.sin(th), z = Math.cos(ph);
      o[0] = y * z; o[1] = z * x; o[2] = x * y; } },
  { name: 'helicoid', family: 4, kind: 'surface', up: 1, grid: [240, 40], note: 'the helicoid, a minimal surface: a spiral ramp, two turns',
    at: (s, t, o) => { const u = 4 * Math.PI * s, v = 2 * t - 1; o[0] = v * Math.cos(u); o[1] = 0.18 * u; o[2] = v * Math.sin(u); } },
  { name: 'catenoid', family: 4, kind: 'surface', up: 1, grid: [192, 64], note: 'the catenoid: a soap film between two rings',
    at: (s, t, o) => { const u = TAU * s, v = 2.6 * (t - 0.5), c = Math.cosh(v); o[0] = c * Math.cos(u); o[1] = v; o[2] = c * Math.sin(u); } },

  /* ---- knots and curves, as tubes ---- */
  { name: 'trefoil knot', family: 5, kind: 'curve', up: 1, tube: 0.11, note: 'the simplest knot',
    paths: () => [closed(4096, t => [Math.sin(t) + 2 * Math.sin(2 * t), Math.cos(t) - 2 * Math.cos(2 * t), -Math.sin(3 * t)])] },
  { name: 'figure-eight knot', family: 5, kind: 'curve', up: 1, tube: 0.09, note: 'the knot of four crossings',
    paths: () => [closed(4096, t => [(2 + Math.cos(2 * t)) * Math.cos(3 * t), (2 + Math.cos(2 * t)) * Math.sin(3 * t), Math.sin(4 * t)])] },
  { name: 'torus knot 3,7', family: 5, kind: 'curve', up: 1, tube: 0.065, note: 'three times round, seven times through',
    paths: () => [closed(8192, t => { const r = 2 + Math.cos(7 * t); return [r * Math.cos(3 * t), r * Math.sin(3 * t), -Math.sin(7 * t)]; })] },
  { name: 'lissajous knot', family: 5, kind: 'curve', up: 1, tube: 0.06, note: 'cos 3t, cos 2t, cos 7t, phases apart',
    paths: () => [closed(8192, t => [Math.cos(3 * t + 0.7), Math.cos(2 * t + 0.2), Math.cos(7 * t)])] },
  { name: 'borromean rings', family: 5, kind: 'curve', up: 1, tube: 0.1, note: 'three rings, no two linked, all three held',
    paths: () => [closed(2048, t => [Math.cos(t), 0.5 * Math.sin(t), 0]), closed(2048, t => [0, Math.cos(t), 0.5 * Math.sin(t)]), closed(2048, t => [0.5 * Math.sin(t), 0, Math.cos(t)])] },
  /* Lorenz's attractor, σ = 10, ρ = 28, β = 8/3, from (0.1, 0, 0): RK4 at
     dt = 0.005, the first 2,000 steps dropped, the next 8,000 kept. */
  { name: 'lorenz attractor', family: 5, kind: 'curve', up: 2, tube: 0.03, note: 'one orbit of Lorenz\'s butterfly',
    paths: () => {
      const F = (p, k) => { k[0] = 10 * (p[1] - p[0]); k[1] = p[0] * (28 - p[2]) - p[1]; k[2] = p[0] * p[1] - 8 / 3 * p[2]; };
      const p = [0.1, 0, 0], q = [0, 0, 0], k1 = [0, 0, 0], k2 = [0, 0, 0], k3 = [0, 0, 0], k4 = [0, 0, 0], h = 0.005, keep = 8000, out = new Float64Array(3 * keep);
      for (let n = 0; n < 2000 + keep; n++){
        F(p, k1); for (let i = 0; i < 3; i++) q[i] = p[i] + h / 2 * k1[i];
        F(q, k2); for (let i = 0; i < 3; i++) q[i] = p[i] + h / 2 * k2[i];
        F(q, k3); for (let i = 0; i < 3; i++) q[i] = p[i] + h * k3[i];
        F(q, k4); for (let i = 0; i < 3; i++) p[i] += h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
        if (n >= 2000){ const j = 3 * (n - 2000); out[j] = p[0]; out[j + 1] = p[1]; out[j + 2] = p[2]; }
      }
      return [out];
    } },
  /* The Hilbert curve in 3D (Skilling's transpose form), order 2 below
     R = 64 and 3 from it, so a step of the curve is 8 voxels or more. */
  { name: 'hilbert curve', family: 5, kind: 'curve', axial: true, up: 1, note: 'the space-filling curve, order 2 or 3 by size',
    detail: R => R < 64 ? 2 : 3, tube: d => 0.6 / 2 ** d,
    paths: d => { const n = 2 ** d, out = new Float64Array(3 * n ** 3);
      for (let i = 0; i < n ** 3; i++){ const p = hilbertPoint(i, d); for (let a = 0; a < 3; a++) out[3 * i + a] = (2 * p[a] + 1) / n - 1; }
      return [out]; } },
  { name: 'double helix', family: 5, kind: 'curve', up: 1, tube: 0.075, note: 'two strands and their rungs',
    paths: () => {
      const turns = 2.5, T = TAU * turns, strand = ph => open(2048, s => { const t = T * s; return [0.7 * Math.cos(t + ph), 0.2 * t, 0.7 * Math.sin(t + ph)]; });
      const out = [strand(0), strand(Math.PI)];
      for (let k = 0; k <= 10 * turns; k++){ const t = T * k / (10 * turns);
        out.push(Float64Array.of(0.7 * Math.cos(t), 0.2 * t, 0.7 * Math.sin(t), -0.7 * Math.cos(t), 0.2 * t, -0.7 * Math.sin(t))); }
      return out;
    } },
  /* The hyperboloid of one sheet as its two families of straight lines:
     each rod joins the bottom circle at θ to the top circle at θ ± 108°. */
  { name: 'ruled hyperboloid', family: 5, kind: 'curve', up: 1, tube: 0.032, note: 'a curved surface made of straight rods, both families',
    paths: () => {
      const out = [], a = TAU * 0.3, n = 20;
      for (const sgn of [1, -1]) for (let k = 0; k < n; k++){ const t = TAU * k / n;
        out.push(Float64Array.of(Math.cos(t), -1, Math.sin(t), Math.cos(t + sgn * a), 1, Math.sin(t + sgn * a))); }
      out.push(closed(256, t => [Math.cos(t), -1, Math.sin(t)]), closed(256, t => [Math.cos(t), 1, Math.sin(t)]));
      return out;
    } },
];

// A closed curve as a polyline of n + 1 points (the last is the first again), t over [0, 2π].
function closed(n, P){ const out = new Float64Array(3 * (n + 1)); for (let i = 0; i <= n; i++){ const p = P(TAU * (i % n) / n); out[3 * i] = p[0]; out[3 * i + 1] = p[1]; out[3 * i + 2] = p[2]; } return out; }
// An open one, s over [0, 1].
function open(n, P){ const out = new Float64Array(3 * (n + 1)); for (let i = 0; i <= n; i++){ const p = P(i / n); out[3 * i] = p[0]; out[3 * i + 1] = p[1]; out[3 * i + 2] = p[2]; } return out; }

/* The i-th point of the order-b Hilbert curve in 3D, by Skilling's
   "Programming the Hilbert curve" (2004): the index's bits dealt into the
   transpose form, most significant first, then TransposetoAxes. Successive
   points differ by one along exactly one axis (math-core.test.js holds it). */
export function hilbertPoint(h, b){
  const n = 3, X = [0, 0, 0];
  for (let k = 0; k < n * b; k++){
    const bit = Math.floor(h / 2 ** (n * b - 1 - k)) & 1;
    X[k % n] |= bit << (b - 1 - Math.floor(k / n));
  }
  const N = 2 << (b - 1);
  let t = X[n - 1] >> 1;
  for (let i = n - 1; i > 0; i--) X[i] ^= X[i - 1];
  X[0] ^= t;
  for (let Q = 2; Q !== N; Q <<= 1){
    const P = Q - 1;
    for (let i = n - 1; i >= 0; i--){
      if (X[i] & Q) X[0] ^= P;
      else { t = (X[0] ^ X[i]) & P; X[0] ^= t; X[i] ^= t; }
    }
  }
  return X;
}

export const mathShape = name => MATH_SHAPES.find(s => s.name === name);
