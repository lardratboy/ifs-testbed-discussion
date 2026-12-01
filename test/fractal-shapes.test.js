/* The fractals of the depth study (experiments/fractal-shapes.mjs;
   docs/fractal-plan.md, fractal-findings.md).

   The sketch's numbers rest on three things about each shape, and this
   holds each one against arithmetic written here:
   - the voxels are the shape: every voxel's centre against an oracle of
     its own (the bulb in trig form, the octahedra as six copies tried
     recursively, the sponge's digits in integers, the Julia set as full
     quaternion products, the ball and the Mandelbox written out plainly);
   - the shortcuts change nothing: built top down with each shape's empty
     (and, for the ball and the sponge, full) cells, the DAG is the
     brute-force one, the same root id in one store;
   - the symmetry is the one claimed: the root's stabilizer under the 48 Oh
     labels is the group order the shape's comment works out.
   Plus the cells that made the Mandelbulb's estimate count its φ stretch:
   at D = 9 they hold a voxel, so the estimate must leave them open.

   Then mutants of fractal-shapes.mjs's text (the math-core way: each
   written beside it as experiments/mutant-fractal-<k>.js, gitignored,
   removed after), each of which the suite must catch. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createStore, createClasses, OH48, FIRST_NODE } from '../dag-core.js';
import * as REAL from '../experiments/fractal-shapes.mjs';

const SQRT3 = Math.sqrt(3);
const centres = (b, D) => { const R = 2 ** D; return Float64Array.from({ length: R }, (_, i) => (2 * i + 1 - R) * (b / R)); };

/* The sketch's build rule, written again: a cell is decided by box() where
   the shape has one, else empty when de at the middle of its centres beats
   κ = 1 times their half-diagonal; voxels by inside(). */
function build(store, shape, D, brute){
  const f = shape.make(D), R = 2 ** D, u = shape.b / R, C = centres(shape.b, D);
  return store.fromField(D, (k, x, y, z) => {
    if (k === 0) return f.inside(C[x], C[y], C[z]);
    if (brute) return -1;
    const s = 2 ** k, x0 = x * s, y0 = y * s, z0 = z * s;
    if (f.box) return f.box(C[x0], C[y0], C[z0], C[x0 + s - 1], C[y0 + s - 1], C[z0 + s - 1]);
    const m = v => (2 * v + s - R) * u;
    return f.de(m(x0), m(y0), m(z0)) > (s - 1) * u * SQRT3 ? 0 : -1;
  }).root;
}

/* ---- oracles, written here ------------------------------------------------- */
function bulbTrig(n){
  return (cx, cy, cz) => {
    let x = cx, y = cy, z = cz;
    for (let i = 0; i < 10; i++){
      const r = Math.sqrt(x * x + y * y + z * z);
      if (r > 2) return 0;
      const th = n * Math.acos(r > 0 ? z / r : 1), ph = n * Math.atan2(y, x), rn = r ** n;
      x = rn * Math.sin(th) * Math.cos(ph) + cx; y = rn * Math.sin(th) * Math.sin(ph) + cy; z = rn * Math.cos(th) + cz;
    }
    return 1;
  };
}
// Six half-size copies at ±½ on each axis, tried one by one.
function octahedra(levels){
  const inOct = (x, y, z, l) => {
    if (Math.abs(x) + Math.abs(y) + Math.abs(z) > 1) return false;
    if (l === levels) return true;
    for (let a = 0; a < 3; a++) for (const s of [-1, 1]){
      const p = [2 * x, 2 * y, 2 * z]; p[a] -= s;
      if (inOct(p[0], p[1], p[2], l + 1)) return true;
    }
    return false;
  };
  return (x, y, z) => inOct(x, y, z, 0) ? 1 : 0;
}
// Voxel i's base-3 digits in integers: digit j of (2i+1)/(2R) is ⌊3^j·(2i+1)/(2R)⌋ mod 3.
function spongeVoxel(D, levels){
  const R = 2 ** D;
  return (i, j, k) => {
    for (let l = 1; l <= levels; l++){
      const d = v => Math.floor(3 ** l * (2 * v + 1) / (2 * R)) % 3;
      if ((d(i) === 1) + (d(j) === 1) + (d(k) === 1) >= 2) return 0;
    }
    return 1;
  };
}
// q ← q·q + c with the full quaternion product, the fourth part kept.
function juliaQ(ca, cb){
  return (x, y, z) => {
    let q = [x, y, z, 0];
    for (let i = 0; i < 12; i++){
      const [a, b, c, d] = q;
      q = [a * a - b * b - c * c - d * d + ca, a * b + b * a + cb, a * c + c * a, a * d + d * a];
      if (q[0] ** 2 + q[1] ** 2 + q[2] ** 2 + q[3] ** 2 > 16) return 0;
    }
    return 1;
  };
}
// The estimate as Lowe's DE is usually written, |p| by Math.hypot.
function boxDE(eps){
  const fold = v => v > 1 ? 2 - v : v < -1 ? -2 - v : v;
  return (cx, cy, cz) => {
    let p = [cx, cy, cz], dr = 1;
    for (let i = 0; i < 30 && Math.hypot(...p) <= 100; i++){
      p = p.map(fold);
      const r = Math.hypot(...p), m = r < 0.5 ? 4 : r < 1 ? 1 / (r * r) : 1;
      p = p.map((v, a) => 2 * m * v + [cx, cy, cz][a]);
      dr = 2 * m * dr + 1;
    }
    return Math.hypot(...p) / dr <= eps ? 1 : 0;
  };
}

/* The cells of 2³ that the radial-only estimate called empty at D = 9 with
   a voxel in them (findings §4): [power, x, y, z] at level 1. Four of the 72
   (power 8) and of the 40 (power 9), spread through the list a top-down
   walk finds them in; all 112 stay open under the estimate as it is. */
const POLE_CELLS = [
  [8, 123, 114, 37], [8, 142, 128, 37], [8, 162, 81, 209], [8, 116, 142, 214],
  [9, 92, 90, 45], [9, 90, 163, 45], [9, 92, 90, 210], [9, 90, 163, 210],
];

/* The suite, on a module: everything quick enough for a mutant. */
function suite(M, { quick = false } = {}){
  const by = M.fractalByName, D = quick ? 6 : 7;
  // The voxels, against the oracles.
  const oracle = {
    sphere: () => (x, y, z) => Math.hypot(x, y, z) <= 0.9 ? 1 : 0,
    octahedral: D => octahedra(D - 2),
    mandelbulb8: () => bulbTrig(8),
    mandelbulb9: () => bulbTrig(9),
    julia: () => juliaQ(-1, 0.2),
    mandelbox: D => boxDE(6 / 2 ** D),
  };
  for (const name of Object.keys(oracle)){
    // At D = 6 the Mandelbox is one solid cube (its ε, half a voxel, is
    // coarser than all its detail), so a wrong ε shows only from D = 7.
    const DD = name === 'mandelbox' ? Math.max(D, 7) : D;
    const s = by(name), f = s.make(DD).inside, g = oracle[name](DD), C = centres(s.b, DD);
    let differ = 0, first = null;
    for (const x of C) for (const y of C) for (const z of C)
      if (f(x, y, z) !== g(x, y, z)){ differ++; first ??= [x, y, z]; }
    // The ball and the Mandelbox round differently here (hypot against a
    // sum of squares): a voxel a centre on the boundary may differ. None
    // has, at these D; the slack is for a platform's hypot.
    const slack = name === 'sphere' || name === 'mandelbox' ? 2 : 0;
    assert.ok(differ <= slack, `${name} at D = ${DD}: ${differ} voxels differ from the oracle, first at ${first}`);
  }
  {
    const s = by('menger'), lv = Math.floor((D - 1) * Math.log(2) / Math.log(3)), f = s.make(D).inside, g = spongeVoxel(D, lv), C = centres(1, D);
    for (let i = 0; i < C.length; i++) for (let j = 0; j < C.length; j++) for (let k = 0; k < C.length; k++)
      assert.equal(f(C[i], C[j], C[k]), g(i, j, k), `menger at D = ${D}: voxel ${[i, j, k]}`);
  }
  // The shortcuts, and the symmetry.
  for (const s of M.FRACTALS){
    const st = createStore(), a = build(st, s, D, false), b = build(st, s, D, true);
    assert.equal(a, b, `${s.name} at D = ${D}: the shortcuts' DAG isn't brute force's`);
    if (a >= FIRST_NODE) assert.equal(createClasses(st, OH48).stabOfNode(a), s.sym, `${s.name}: the root's stabilizer isn't |G| = ${s.sym}`);
  }
  // The pole cells stay open, and each holds a voxel.
  for (const [n, x, y, z] of POLE_CELLS){
    const s = by(`mandelbulb${n}`), f = s.make(9), R = 512, u = s.b / R, C = centres(s.b, 9), m = v => (4 * v + 2 - R) * u;
    assert.ok(!(f.de(m(x), m(y), m(z)) > u * SQRT3), `mandelbulb${n}: the pole cell ${[x, y, z]} is called empty`);
    let any = 0;
    for (let o = 0; o < 8; o++) any |= f.inside(C[2 * x + (o & 1)], C[2 * y + (o >> 1 & 1)], C[2 * z + (o >> 2)]);
    assert.ok(any, `mandelbulb${n}: the pole cell ${[x, y, z]} holds no voxel any more`);
  }
}

test('the fractals: voxels, shortcuts and symmetry at D = 7', () => suite(REAL));

/* Each mutant: [name, the text, what replaces it]. */
const MUTANTS = [
  ['radial stretch only', 'Math.max(1, Math.abs(U1)) * dr + 1;', 'dr + 1;'],
  ['sin nθ off by one', 'const s = (r > 0 ? rho / r : 0) * U1 * rn;', 'const s = (r > 0 ? rho / r : 0) * U0 * rn;'],
  ['bulb escape at 4', 'if (r2 > 4) return wantDe', 'if (r2 > 16) return wantDe'],
  ['one swap short', 'if (b < c){ t = b; b = c; c = t; }', ''],
  ['octahedra not halved', 'x = 2 * a - 1; y = 2 * b; z = 2 * c; s *= 0.5;', 'x = 2 * a - 1; y = 2 * b; z = 2 * c;'],
  ['sponge keeps one-one', 'if ((dx === 1) + (dy === 1) + (dz === 1) >= 2) return 0;', 'if ((dx === 1) + (dy === 1) + (dz === 1) >= 3) return 0;'],
  ['sponge box too sure', 'if (dx !== Math.floor(bx) || dy !== Math.floor(by) || dz !== Math.floor(bz)) return -1;', 'if (dx !== Math.floor(bx) && dy !== Math.floor(by) && dz !== Math.floor(bz)) return -1;'],
  ['ball all in by the near corner', 'return fx * fx + fy * fy + fz * fz <= r2 ? 1 : -1;', 'return 1;'],
  ['julia without its j part', 'b = t * b + cb; c = t * c; a = na;', 'b = t * b + cb; c = t * c + cb; a = na;'],
  ['box fold one-sided', 'y = y > 1 ? 2 - y : y < -1 ? -2 - y : y;', 'y = y > 1 ? 2 - y : y;'],
  ['box estimate a voxel wide', "make: D => mandelbox(2, 30, 6 / 2 ** D) },", "make: D => mandelbox(2, 30, 12 / 2 ** D) },"],
];
test('every mutant of the fractals is caught', async t => {
  const src = readFileSync(new URL('../experiments/fractal-shapes.mjs', import.meta.url), 'utf8');
  const file = k => fileURLToPath(new URL(`../experiments/mutant-fractal-${k}.js`, import.meta.url));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in fractal-shapes.mjs`);
      writeFileSync(file(k), src.replace(from, to));
      const M = await import(new URL(`../experiments/mutant-fractal-${k}.js`, import.meta.url).href);
      let caught = null;
      try { suite(M, { quick: true }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally {
    for (let k = 0; k < MUTANTS.length; k++) rmSync(file(k), { force: true });
  }
});
