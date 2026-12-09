/* The cyclic grammar world's core (grammar-core.js; docs/cyclicworld.md,
   step 1, and docs/grammar-log.md).

   What the sketch's numbers rest on, each held against something the memo
   doesn't share:
   - the memo's build is the oracle's voxels: fromDense over oracleOf, the
     same root id in one store, for every catalogue grammar and two fixtures
     of the test's own whose bodies are chiral patterns (the flake's body is
     the symmetric 2³ core, so without them a turned pattern body would be
     untested);
   - the flake is the fractal study's octahedral IFS, built top down here
     with its distance bound (fractal-shapes.mjs), by root id;
   - the 56/64 sponge is sol-v4's shells row ·FEV (uniform) through
     fromRadix4, by root id, up to the testbed's L = 8;
   - each root's stabilizer under the 48 Oh labels is the group argued from
     the rules, the twist's argument worked here with MUL;
   - the counts: store and situations pinned at D = 12 and 16, and growth
     by a constant a level (or two, for the k = 2 grammars) up to D = 20;
   - the validator's refusals.
   Then mutants of grammar-core.js's text, each written beside it as
   mutant-grammar-<k>.js (gitignored, removed after), each of which the
   quick suite must catch. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createStore, createClasses, createCounts, applyG, MUL, INV, OH48, FIRST_NODE, EMPTY, FULL } from '../dag-core.js';
import { expandChunk, nodeAt } from '../chunk-core.js';
import { colourOf } from '../colours.js';
import * as REAL from '../grammar-core.js';
import { fractalByName } from '../experiments/fractal-shapes.mjs';
import { loadTestbed, rowsOf, automatonOf } from '../experiments/testbed-corpus.mjs';
import * as TWISTS from '../experiments/grammar-twists.mjs';
import { solidVoxel } from '../experiments/grammar-dive.mjs';

const SQRT3 = Math.sqrt(3);
const { RX, RY, RZ } = REAL;

/* Two fixtures with chiral pattern bodies and turns, improper ones too.
   `chiral`: one symbol, a 4³ body whose stabilizer in Oh is trivial, three
   overlapping half-size copies. `pair`: two symbols with bodies of
   different sizes, A at 4³ and B at 2³ (the L tromino, stabilizer 2: no 2³
   pattern has a trivial one). A makes A and B; B makes only B, since a
   2³-bodied symbol can't make a 4³-bodied one at half size. `steps`: half-
   size copies, each a quarter step off on one axis, with a cube body that
   stops at 2³, so a stopped cube sits a voxel off the grid of nodes its
   size on one axis only, half over a node and fully across it on the other
   two. That's the only way the cube shortcut is asked about a box it
   doesn't cover: the catalogue's cubes stop at 1 or 2 voxels, aligned, and
   the flake's offsets (cube-bodied, the "cross of crosses") put two axes
   off the grid, never one. */
const CHIRAL_BODY = [0x0061011f, 0];
const FIXTURES = [
  { name: 'steps', axiom: 'A', grid: 2, symbols: { A: { body: { m: 1, bits: [255, 0] }, rules: [
    [0, 0, 1], [2, 0, 0], [1, 2, 2], [0, 2, 1], [2, 1, 2]].map(off => ({ sym: 'A', e: 0, off, k: 1 })) } } },
  { name: 'chiral', axiom: 'A', grid: 2, symbols: { A: { body: { m: 2, bits: CHIRAL_BODY }, rules: [
    { sym: 'A', e: RX, off: [0, 0, 0], k: 1 }, { sym: 'A', e: 1, off: [1, 2, 1], k: 1 }, { sym: 'A', e: 29, off: [2, 1, 2], k: 1 } ] } } },
  { name: 'pair', axiom: 'A', grid: 2, symbols: {
    A: { body: { m: 2, bits: CHIRAL_BODY }, rules: [
      { sym: 'B', e: RY, off: [0, 0, 0], k: 1 }, { sym: 'A', e: RZ, off: [1, 1, 2], k: 1 }, { sym: 'A', e: 5, off: [2, 1, 0], k: 1 }, { sym: 'B', e: 27, off: [2, 2, 1], k: 1 } ] },
    B: { body: { m: 1, bits: [0b1011, 0] }, rules: [
      { sym: 'B', e: RZ, off: [0, 0, 0], k: 1 }, { sym: 'B', e: 1, off: [2, 0, 2], k: 1 }, { sym: 'B', e: 33, off: [1, 2, 1], k: 1 } ] } } },
];

/* ---- the independent builds -------------------------------------------------- */
const viaOracle = (M, store, V, D) => {
  const R = 2 ** D, occ = new Uint8Array(R ** 3), O = M.oracleOf(V, D);
  for (let z = 0, i = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, i++) occ[i] = O(x, y, z);
  return store.fromDense(occ, R).root;
};
// The fractal study's rule (fractal-sharing.mjs): empty where the octahedra's
// distance bound beats the cell's half-diagonal, voxels by their centres.
function octahedral(store, D){
  const f = fractalByName('octahedral').make(D), R = 2 ** D, u = 1 / R, c = i => (2 * i + 1 - R) * u;
  return store.fromField(D, (k, x, y, z) => {
    if (k === 0) return f.inside(c(x), c(y), c(z));
    const s = 2 ** k, m = v => (2 * v * s + s - R) * u;
    return f.de(m(x), m(y), m(z)) > (s - 1) * u * SQRT3 ? 0 : -1;
  }).root;
}
const core = loadTestbed();
const FEV = rowsOf(core).find(r => r.axis === 0 && r.label === '·FEV' && r.depth === 'uniform');
const EV = rowsOf(core).find(r => r.axis === 0 && r.label === '··EV' && r.depth === 'uniform');
function spongeRow(store, D, row = FEV){
  const a = automatonOf(core, row.cfgFor(D / 2));
  return store.fromRadix4(D / 2, a.start, a.step, a.accept, a.keyOf).root;
}
/* The colour field's oracle (grammarColour, step 2): the copy of side 2^c
   that holds the point, found by scanning the rules in order with a box
   test at every level, as the first version did (the field looks it up in
   a table of grid cells), and the gamut of the point's place in it. */
function colourScan(M, name, D, c, x, y, z){
  const V = M.validate(M.grammarByName(name));
  let q = [2 * x - 2 ** D, 2 * y - 2 ** D, 2 * z - 2 ** D], si = V.axiom, n = D;
  while (n > c && n >= V.E[si]){
    const r = V.syms[si].rules.find(r => M.childCentre(V, r, n).every((cc, a) => Math.abs(q[a] - cc) < 2 ** (n - r.k)));
    if (!r) break;
    const cc = M.childCentre(V, r, n);
    q = applyG(q.map((v, a) => v - cc[a]), INV[r.e]); si = r.sym; n -= r.k;
  }
  const g = a => Math.round(40 + 215 * (q[(a + si) % 3] + 2 ** n) / 2 ** (n + 1));
  return [g(0), g(1), g(2)];
}

/* The colour at every level's oracle (look 'levels', findings §13 and Q18 (b)):
   its own constants, the copies found by a recursive scan of the rules in order
   with a box test at every level (no table, no shared slots): the first chain
   whose copies could all hold the point down to the stop (the sample's level + 4,
   findings Q21 (b)), else the first boxes as far as they go; then each copy's
   term, faded in from 2^4 cells of the sample's level to 2^12, summed root down,
   and each channel the gamut of its sum through a triangle wave. "Could hold":
   in the box, and for the flakes (findings Q20 (b)) some voxel of the sample's
   cell within the copy's octahedron, by OUTLINE below (its own numbers, which
   the containment test holds the catalogue's to), every voxel centre tried. */
const LEVELS = { A: 0.5, FROM: 4, FULL: 12, LIFT: 40, SPAN: 215, PHASE: [0.25, 0.38, 0.51] };
const OUTLINE = { flake: -1, flakecube: 1 };
function levelsScan(M, name, D, level, x, y, z){
  const V = M.validate(M.grammarByName(name)), stop = level + LEVELS.FROM;
  const box = (q, n, r) => M.childCentre(V, r, n).every((cc, a) => Math.abs(q[a] - cc) < 2 ** (n - r.k));
  const down = (q, n, r) => { const cc = M.childCentre(V, r, n); return applyG(q.map((v, a) => v - cc[a]), INV[r.e]); };
  // Some voxel centre of the level-`level` cell centred on q lies in the octahedron:
  // the nearest one to it, axis by axis, tried by brute force over the cell's 2^level.
  const could = (n, q) => {
    if (!(name in OUTLINE)) return true;
    const S = 2 ** level, ok = [0, 1, 2].map(a => { let best = Infinity; for (let i = 0; i < S; i++) best = Math.min(best, Math.abs(q[a] - (S - 1) + 2 * i)); return best; });
    return ok[0] + ok[1] + ok[2] <= 2 ** n + OUTLINE[name];
  };
  const find = (si, n, q) => {
    if (!could(n, q)) return null;
    const here = [[si, n, q]];
    if (n < V.E[si] || n - 1 < stop) return here;
    for (const r of V.syms[si].rules){
      if (!box(q, n, r)) continue;
      const t = down(q, n, r);
      if (n - r.k < stop) return here;
      const rest = find(r.sym, n - r.k, t);
      if (rest) return here.concat(rest);
    }
    return null;
  };
  const root = [2 * x - 2 ** D, 2 * y - 2 ** D, 2 * z - 2 ** D];
  let path = D >= stop ? find(V.axiom, D, root) : [];
  if (path === null){
    path = [];
    let si = V.axiom, n = D, q = root;
    while (n >= stop){
      path.push([si, n, q]);
      if (n < V.E[si]) break;
      const r = V.syms[si].rules.find(r => box(q, n, r));
      if (!r) break;
      q = down(q, n, r); si = r.sym; n -= r.k;
    }
  }
  const acc = [0, 0, 0];
  for (const [si, n, q] of path){
    const f = Math.min(1, (n - stop) / (LEVELS.FULL - LEVELS.FROM));
    for (let c = 0; c < 3; c++) acc[c] += f * q[(c + si) % 3] / (2 * 2 ** n);
  }
  const tri = v => { const f = v - Math.floor(v); return 1 - Math.abs(2 * f - 1); };
  return acc.map((a, c) => Math.round(LEVELS.LIFT + LEVELS.SPAN * tri(LEVELS.PHASE[c] + LEVELS.A * a)));
}
function levelsSuite(M, { quick = false } = {}){
  const rgb = (r, g, b) => [Math.round(r), Math.round(g), Math.round(b)];
  assert.deepEqual(M.LEVELS, LEVELS, 'the colour at every level\'s constants');
  // The descriptor: the default look is left out (a world in it writes the bytes it
  // always did), 'levels' is kept, and anything else is refused.
  assert.deepEqual(M.grammarDesc({ name: 'flake', D: 9 }), { kind: 'grammar', name: 'flake', D: 9, c: 7 });
  assert.deepEqual(M.grammarDesc({ name: 'flake', D: 9, look: 'fixed' }), { kind: 'grammar', name: 'flake', D: 9, c: 7 });
  assert.deepEqual(M.grammarDesc({ name: 'flake', D: 9, look: 'levels' }), { kind: 'grammar', name: 'flake', D: 9, c: 7, look: 'levels' });
  for (const bad of [{ look: 'nope' }, { look: 5 }, { look: null }, { look: 'levels', frames: [[0, 0, 0, 0, 0, 9]] }])
    assert.throws(() => M.grammarDesc({ name: 'flake', D: 9, ...bad }), /look/, JSON.stringify(bad));
  // The outline (findings Q20 (b)) is a claim about the voxels: every solid voxel
  // of a world of side 2^D is within |q|₁ ≤ 2^D + b of its centre (doubled), and
  // some voxel is at exactly that, so b is the least that holds. A copy of side 2^n
  // is the world at D = n, so this holds each copy to its own. The rest declare none.
  for (const g of M.GRAMMARS){
    const V = M.validate(g);
    assert.equal(V.syms[0].outline, OUTLINE[g.name] ?? null, `${g.name}'s outline`);
    if (!(g.name in OUTLINE)) continue;
    for (let D = 2; D <= (quick ? 4 : 6); D++){
      const f = M.oracleOf(V, D), R = 2 ** D;
      let most = -Infinity;
      for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
        if (f(x, y, z)) most = Math.max(most, Math.abs(2 * x + 1 - R) + Math.abs(2 * y + 1 - R) + Math.abs(2 * z + 1 - R));
      assert.equal(most - R, OUTLINE[g.name], `${g.name} at D = ${D}: the voxels' reach past the octahedron`);
    }
  }
  // The field against the scan: overlapping boxes (both flakes), turned copies,
  // a plain grammar and the sealed sponge, at cell centres of levels 0 to 4, with
  // the fade's whole ramp inside the world (frame10 at D = 16, level 4 + 12), and the flakes
  // deep enough that the outline cuts chains the boxes alone would follow.
  for (const [name, D] of [['flake', 9], ['flake', 13], ['flakecube', 10], ['flakecube', 16], ['frame10', 10], ['frame10', 16], ['twist', 10], ['sponge56', 8]]){
    const f = M.grammarColour(M.grammarDesc({ name, D, look: 'levels' }), rgb), R = 2 ** D;
    let h = 11;
    for (let i = 0; i < (quick ? 200 : 1500); i++){
      h = Math.imul(h ^ h >>> 13, 0x5bd1e995) + i | 0;
      const l = (h >>> 27) % 5, p = [h & R - 1, (h >>> 7 ^ h >>> 19) & R - 1, (h >>> 3 ^ h >>> 23) & R - 1].map(v => l ? (v >> l << l) + 2 ** (l - 1) : v + 0.5);
      assert.deepEqual(f(...p, l), levelsScan(M, name, D, l, ...p), `${name} at D = ${D}: the colour at ${p}, level ${l}`);
    }
  }
  // And at solid cells, what the page asks for: a random point is mostly air, where
  // every chain fails and the first boxes answer. A walk down non-empty children.
  for (const [name, D] of [['flake', 13], ['flakecube', 16]]){
    const st = createStore(), b = M.buildGrammar(st, M.validate(M.grammarByName(name)), D);
    const f = M.grammarColour(M.grammarDesc({ name, D, look: 'levels' }), rgb);
    let h = 5;
    for (let i = 0; i < (quick ? 60 : 400); i++){
      h = Math.imul(h ^ h >>> 13, 0x5bd1e995) + i | 0;
      const l = (h >>> 27) % 5, v = [0, 0, 0];
      let id = b.root;
      for (let k = D - 1; k >= l; k--){
        const opts = [];
        for (let o = 0; o < 8; o++) if (id === FULL || st.child(id, o) !== EMPTY) opts.push(o);
        h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d) + 0x297a2d39 | 0;
        const o = opts[(h >>> 0) % opts.length];
        v[0] += (o & 1) * 2 ** k; v[1] += (o >> 1 & 1) * 2 ** k; v[2] += (o >> 2) * 2 ** k;
        if (id !== FULL) id = st.child(id, o);
      }
      const p = v.map(c => c + 2 ** l / 2);
      assert.deepEqual(f(...p, l), levelsScan(M, name, D, l, ...p), `${name} at D = ${D}: the colour at solid cell ${p}, level ${l}`);
    }
  }
}

/* Measured with the sketch (docs/grammar-results.md), pinned so a change to
   the memo's keys or the catalogue shows: [D, store size after the build,
   situations]. The store holds no census or skin nodes here. */
const PINS = {
  flake: [[12, 277, 501], [16, 389, 613]],
  sponge56: [[12, 54, 54], [16, 72, 72]],
  twist: [[12, 223, 235], [16, 343, 355]],
  twist0: [[12, 30, 30], [16, 40, 40]],
  frame: [[12, 54, 54], [16, 72, 72]],
  frame10: [[12, 608, 756], [16, 1040, 1188]],
  // The flake on cubes (step 4): the octahedra's nodes, without the 224 voxel-level situations.
  flakecube: [[12, 277, 277], [16, 389, 389]],
};
/* Growth: store size D → D + p is the same step for every D from 12 to 20,
   with p = 1 (the flake) or 2 (the quarter-size grammars, whose odd D end
   on 2³ cubes). */
const STEP = { flake: [1, 28], sponge56: [2, 9], twist: [2, 60], twist0: [2, 5], frame: [2, 9], frame10: [2, 216], flakecube: [1, 28] };

/* The suite, on a module: everything quick enough for a mutant. */
function suite(M, { quick = false } = {}){
  const by = M.grammarByName, V = Object.fromEntries(M.GRAMMARS.map(g => [g.name, M.validate(g)]));
  // What validate() worked out: the size each symbol expands from.
  assert.deepEqual(V.flake.E, [3], 'flake: expands from 2^3 (children 4³ at their body)');
  assert.deepEqual(V.sponge56.E, [2], 'sponge56: expands from 2^2');
  assert.deepEqual(V.twist.E, [2], 'twist: expands from 2^2');
  assert.deepEqual(V.sponge56.syms[0].rules.length, 56);
  // The memo against the oracle, every grammar and fixture.
  const Dtop = quick ? 5 : 7;
  for (const g of [...M.GRAMMARS, ...FIXTURES]){
    const W = M.validate(g), from = W.syms[W.axiom].cube ? 0 : W.syms[W.axiom].m;
    for (let D = from; D <= Dtop; D++){
      const s = createStore(), a = viaOracle(M, s, W, D), b = M.buildGrammar(s, W, D);
      assert.equal(b.root, a, `${g.name} at D = ${D}: the memo's build isn't the oracle's voxels`);
    }
  }
  // The flake is the fractal study's octahedra; the sponge is the testbed's row.
  for (let D = 2; D <= (quick ? 6 : 9); D++){
    const s = createStore();
    assert.equal(M.buildGrammar(s, V.flake, D).root, octahedral(s, D), `flake at D = ${D}: not fractal-shapes' octahedral(D − 2)`);
  }
  for (let D = 2; D <= (quick ? 8 : 2 * core.MAXL); D += 2){
    const s = createStore();
    assert.equal(M.buildGrammar(s, V.sponge56, D).root, spongeRow(s, D), `sponge56 at D = ${D}: not the ·FEV row`);
    // The open frame (findings Q4) is the ··EV row the same way.
    assert.equal(M.buildGrammar(s, V.frame, D).root, spongeRow(s, D, EV), `frame at D = ${D}: not the ··EV row`);
  }
  // The colour (step 2): the field against the scan, at voxel centres and at a
  // coarse cell's centre, for an overlapping grammar, a turned one and a plain one.
  for (const [name, D, c] of [['flake', 9, 6], ['frame10', 10, 6], ['frame10', 8, 4], ['twist', 10, 4], ['sponge56', 8, 6]]){
    const f = M.grammarColour({ name, D, c }, (r, g, b) => [Math.round(r), Math.round(g), Math.round(b)]), R = 2 ** D;
    let h = 7;
    for (let i = 0; i < (quick ? 300 : 2000); i++){
      h = Math.imul(h ^ h >>> 13, 0x5bd1e995) + i | 0;
      const p = [h & R - 1, h >>> 10 & R - 1, h >>> 20 & R - 1].map(v => i & 1 ? v + 0.5 : (v & ~1) + 1);
      assert.deepEqual(f(...p), colourScan(M, name, D, c, ...p), `${name} at D = ${D}: the colour at ${p}`);
    }
  }
  // The symmetry, and the pinned counts.
  for (const g of M.GRAMMARS) for (const D of quick ? [6] : [6, 7, 8, 9]){
    const s = createStore(), r = M.buildGrammar(s, V[g.name], D).root;
    assert.ok(r >= FIRST_NODE);
    assert.equal(createClasses(s, OH48).stabOfNode(r), by(g.name).sym, `${g.name} at D = ${D}: the root's stabilizer isn't ${by(g.name).sym}`);
  }
  for (const [name, pins] of Object.entries(PINS)) for (const [D, size, sit] of pins){
    const s = createStore(), b = M.buildGrammar(s, V[name], D);
    assert.deepEqual([s.size, b.situations], [size, sit], `${name} at D = ${D}: [store, situations]`);
  }
  for (const [name, [p, step]] of Object.entries(STEP)){
    const size = D => { const s = createStore(); M.buildGrammar(s, V[name], D); return s.size; };
    for (let D = 12; D + p <= (quick ? 14 : 20); D++)
      assert.equal(size(D + p) - size(D), step, `${name}: D = ${D} → ${D + p} adds ${step} nodes`);
  }
}

test('grammars: memo = oracle, the two cross-checks, stabilizers and counts', () => suite(REAL));
test('the colour at every level (look \'levels\', findings Q18 (b)): the scan, the descriptor', () => levelsSuite(REAL));

test('the twist breaks the path\'s half turn, and the control keeps it', () => {
  /* The argument, worked with MUL rather than read off the classes. The
     occupied cells of the root's 4³ grid are the path P (each holds a
     non-empty copy), so a symmetry h of the world maps P to itself: h is 1
     or h0, the half turn (x, y, z) → (3 − z, 3 − y, 3 − x), found here as
     the one non-identity element that does. If h0 kept the world, the copy
     at cell p (turn e_p) would land on the copy at h0(p): h0·e_p·A =
     e_h0(p)·A, so e_h0(p)⁻¹ ∘ h0 ∘ e_p keeps A, and Stab(A) ⊆ {1, h0}. */
  const argue = name => {
    const rules = REAL.validate(REAL.grammarByName(name)).syms[0].rules;
    const img = (r, h) => applyG(r.off.map(v => 2 * v - 3), h).map(v => (v + 3) / 2).join();
    const at = new Map(rules.map(r => [r.off.join(), r.e]));
    const keeps = Array.from({ length: 48 }, (_, h) => h).filter(h => rules.every(r => at.has(img(r, h))));
    assert.equal(keeps.length, 2, `${name}: the path's cells are kept by two elements`);
    const h0 = keeps.find(h => h !== 0);
    assert.deepEqual(applyG([1, 2, 3], h0), [-3, -2, -1], 'h0 is (x, y, z) → (−z, −y, −x) about the centre');
    return rules.map(r => MUL[INV[at.get(img(r, h0))] * 48 + MUL[h0 * 48 + r.e]]).map(g => g === 0 || g === h0);
  };
  // Some copy lands on one turned another way, outside {1, h0} ⊇ Stab(A):
  // h0 is no symmetry of the twist, whose stabilizer is then 1.
  assert.ok(argue('twist').includes(false));
  // Without the turns every conjugate is h0 itself, so the control keeps it
  // (by induction down the levels): its stabilizer is 2.
  assert.ok(argue('twist0').every(Boolean));
});

test('the twist reaches 12 turns a level, alternating halves of the rotations', () => {
  /* Why the twist is 12× its control a level and not 24× (grammar-findings
     §4): a quarter turn is an odd permutation of the cube's four diagonals,
     so a product of j of them is even or odd with j. The turns copies carry
     at grammar level j are the products of j of Rx, Ry, Rz: from level 3 on,
     a subgroup of 12 (T, even levels) and its coset (odd levels). */
  const es = [RX, RY, RZ];
  const lv = [new Set([0])];
  for (let j = 1; j <= 8; j++){ const nx = new Set(); for (const t of lv[j - 1]) for (const e of es) nx.add(MUL[t * 48 + e]); lv.push(nx); }
  for (let j = 3; j <= 6; j++){
    assert.equal(lv[j].size, 12, `level ${j}: 12 turns`);
    assert.ok([...lv[j]].every(t => !lv[j + 1].has(t)), `levels ${j} and ${j + 1} share no turn`);
    assert.deepEqual([...lv[j]].sort(), [...lv[j + 2]].sort(), `level ${j + 2} is level ${j} again`);
  }
  const T = lv[4];
  assert.ok(T.has(0) && [...T].every(a => [...T].every(b => T.has(MUL[a * 48 + b]))), 'the even levels\' turns are a group');
  assert.equal(new Set([...lv[3], ...lv[4]]).size, 24, 'together, all 24 rotations');
  assert.ok([...T].every(t => { const d = applyG([1, 2, 3], t); return d[0] * d[1] * d[2] > 0 === (d.map(Math.abs).join() === '1,2,3' || d.map(Math.abs).join() === '2,3,1' || d.map(Math.abs).join() === '3,1,2'); }), 'every turn is a rotation');
});

test('the twist sketch\'s strut candidates: memo = oracle, stabilizers, turns and nodes a level', () => {
  /* experiments/grammar-twists.mjs, read in grammar-findings §8 (Q2's
     sketch). Each candidate's turns mix both parities (a joint keeps its
     parent's turn, a strut cell takes a quarter), so a grammar level
     reaches all 24 rotations, and a copy level holds 24 ÷ (the rotations
     keeping a turned copy) nodes: 24 for the two ten-strut sets, whose
     only symmetry is a mirror, 8 for the pinwheel, whose turns leave C3 of
     its D3. The counts are the DAG's, walked here; the stabilizers are the
     classes'. */
  const SK = TWISTS.candidateGrammars(), want = { frame10: 1, frame100: 2, gym10: 1, gym100: 2, pinwheel9: 3, pinwheel90: 6 };
  const perLevel = { frame10: [24, 192], gym10: [24, 192], pinwheel9: [8, 64] };
  const dagByLevel = (s, root, D) => {
    const out = new Array(D + 1).fill(0), seen = new Set(), st = [root], solid = new Set(Array.from({ length: D }, (_, k) => s.solid(k + 1)));
    while (st.length){
      const id = st.pop();
      if (id < FIRST_NODE || seen.has(id) || solid.has(id)) continue;
      seen.add(id); out[s.levelOf(id)]++;
      for (let o = 0; o < 8; o++) st.push(s.child(id, o));
    }
    return out;
  };
  const lv16 = {};
  for (const g of SK){
    const W = REAL.validate(g);
    for (const D of [2, 4, 6]){
      const s = createStore();
      assert.equal(REAL.buildGrammar(s, W, D).root, viaOracle(REAL, s, W, D), `${g.name} at D = ${D}: memo ≠ oracle`);
    }
    for (const D of [6, 8]){
      const s = createStore(), r = REAL.buildGrammar(s, W, D).root;
      assert.equal(createClasses(s, OH48).stabOfNode(r), want[g.name], `${g.name} at D = ${D}: root stabilizer`);
    }
    // Turns a grammar level, from the rules' own turns.
    const es = [...new Set(W.syms[0].rules.map(r => r.e))], lv = [new Set([0])];
    for (let j = 1; j <= 5; j++){ const nx = new Set(); for (const t of lv[j - 1]) for (const e of es) nx.add(MUL[t * 48 + e]); lv.push(nx); }
    assert.equal(lv[5].size, g.control ? 24 : 1, `${g.name}: turns at grammar level 5`);
    const s = createStore(), d = dagByLevel(s, REAL.buildGrammar(s, W, 16).root, 16);
    lv16[g.name] = d;
    const [a, b] = perLevel[g.name] || [1, 8];
    // Nine levels below the top every turn is reached (the frames need four
    // grammar levels); above that a level holds fewer. Level 2 is a copy at
    // 4³ voxels, its cells alone, untwisted, which the pinwheel's whole D3
    // keeps (4 nodes); its turned copies inside, which leave C3, start at 4.
    for (let k = 4; k <= 6; k += 2) assert.deepEqual([d[k], d[k + 1]], [a, b], `${g.name} at D = 16: nodes at levels ${k}, ${k + 1}`);
  }
  // Swapping 0 ↔ 1 and 2 ↔ 3 on each axis carries the frame's edges onto the
  // jungle gym's rods, commutes with Oh and keeps every octant: same counts.
  assert.deepEqual(lv16.gym10, lv16.frame10);
});

test('the world\'s pieces (step 2): frame10 is the sketch\'s, depths, and the colour\'s descriptor', async () => {
  const sketch = TWISTS.candidateGrammars().find(g => g.name === 'frame10');
  for (const D of [6, 10, 14]){
    const s = createStore();
    assert.equal(REAL.buildGrammar(s, REAL.grammarByName('frame10'), D).root, REAL.buildGrammar(s, sketch, D).root, `frame10 at D = ${D}: not the sketch's`);
  }
  // Every grammar in the menu is in the catalogue, and none is the control.
  for (const w of REAL.GRAMMAR_WORLDS) assert.ok(!REAL.grammarByName(w.name).control, w.name);
  // Every D to 20 for the flake, even D for the rest; past 20 (Q16 (b)) even D to 38 for all.
  const DEEP = [22, 24, 26, 28, 30, 32, 34, 36, 38];
  for (const n of ['flake', 'flakecube']) assert.deepEqual(REAL.grammarDepths(REAL.grammarByName(n)), [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, ...DEEP], n);
  for (const n of ['sponge56', 'frame', 'frame10', 'twist']) assert.deepEqual(REAL.grammarDepths(REAL.grammarByName(n)), [8, 10, 12, 14, 16, 18, 20, ...DEEP], n);
  // A file's descriptor is outside input: colourOf refuses what it can't make.
  const { colourOf } = await import('../colours.js');
  assert.equal(typeof colourOf({ kind: 'grammar', name: 'frame10', D: 12, c: 6 }), 'function');
  for (const bad of [{ name: 'nope', D: 12 }, { name: 'frame10', D: 0 }, { name: 'frame10', D: 12.5 }, { name: 'frame10', D: 12, c: 13 }, { name: '__proto__', D: 12 }])
    assert.throws(() => colourOf({ kind: 'grammar', ...bad }), undefined, JSON.stringify(bad));
  assert.deepEqual(REAL.grammarDesc({ name: 'flake', D: 9 }), { kind: 'grammar', name: 'flake', D: 9, c: 7 });
  // A grammar world through a world file keeps its colour: the reader's colourOf
  // makes the same field from the descriptor alone. A name this code doesn't
  // know reads as 'unknown' (no colour), not as an error.
  const { writeVdag, readVdag } = await import('../vdag-core.js');
  const s = createStore(), D = 10, root = REAL.buildGrammar(s, REAL.grammarByName('frame10'), D).root, colour = REAL.grammarDesc({ name: 'frame10', D });
  const bytes = await writeVdag([{ keys: s.snapshot().keys, root, D, name: 'grammar', colour }], { colourOf });
  const { worlds: [r] } = await readVdag(bytes, { colourOf });
  assert.equal(r.colourStatus, 'same');
  assert.deepEqual(r.colour, colour);
  const renamed = await readVdag(bytes, { colourOf: d => colourOf({ ...d, name: 'unheard' }) });
  assert.equal(renamed.worlds[0].colourStatus, 'unknown');
  // The colour at every level through a file: the look travels in the descriptor.
  { const levels = REAL.grammarDesc({ name: 'frame10', D, look: 'levels' });
    const b2 = await writeVdag([{ keys: s.snapshot().keys, root, D, name: 'grammar', colour: levels }], { colourOf });
    const { worlds: [r2] } = await readVdag(b2, { colourOf });
    assert.deepEqual([r2.colourStatus, r2.colour], ['same', levels]);
    // Read by a page that makes the gradient whatever the look says, the colour has changed.
    const old = await readVdag(b2, { colourOf: d => colourOf({ kind: d.kind, name: d.name, D: d.D, c: d.c }) });
    assert.equal(old.worlds[0].colourStatus, 'changed'); }
  // The page's pins (test/browser/stream.test.js, file.test.js): [voxels, nodes, situations].
  for (const [name, D, pin] of [['frame10', 12, [481890304, 608, 756]], ['flake', 13, [2902376448, 305, 529]]]){
    const st = createStore(), b = REAL.buildGrammar(st, REAL.grammarByName(name), D);
    assert.deepEqual([createCounts(st).of(b.root), st.size, b.situations], pin, `${name} at D = ${D}: the page's pin`);
  }
});

test('porous lod (step 3): the alphas, any\'s fill, and shadow\'s silhouette', async () => {
  /* experiments/grammar-lod.mjs, read in grammar-findings §10. Its own
     checks run inside measure() and throw: any draws a column exactly when
     some fine column under it hits, no rule draws an empty column, and at
     D ≤ 8 the memoized projection is lod 0's cells, column for column and
     brick segment for brick segment. What the findings then claim:
     - the frame's projection along an axis is the 4 × 4 ring, 12 of 16, at
       every grammar level, so a touched column's mean alpha is exactly
       (3/4)^⌈lod/2⌉ at even D;
     - any's fill is 1/alpha, exactly, because it draws every touched
       column: §5.4's "heavier" grows geometrically with lod;
     - shadow's axis silhouette is any's, column for column, because it
       keeps the best cell of every column of each brick along each axis.
       So the viewer's rule has any's fill wherever you look along an axis;
     - adaptive draws less than any wherever alpha is below 1;
     - a column composited as the largest of its cells' own projected
       coverages is exactly f for the frame and the flake (stacked copies
       project onto one pattern), and a little short of it for the thread,
       whose turned copies don't. */
  const LOD = await import('../experiments/grammar-lod.mjs');
  for (const name of ['frame', 'flake', 'twist']){
    const r = LOD.measure(name, 8, { rules: ['any', 'shadow', 'adaptive'] });
    for (const l of r.lods){
      if (name === 'frame') assert.equal(l.alpha, 0.75 ** Math.ceil(l.lod / 2), `frame at lod ${l.lod}: alpha`);
      assert.ok(Math.abs(l.rows.any.fill * l.alpha - 1) < 1e-12, `${name} at lod ${l.lod}: any's fill is 1/alpha`);
      assert.equal(l.rows.shadow.fill, l.rows.any.fill, `${name} at lod ${l.lod}: shadow's silhouette is any's`);
      assert.equal(l.rows.shadow.holes, 0, `${name} at lod ${l.lod}: shadow opens no hole`);
      if (l.alpha < 1) assert.ok(l.rows.adaptive.fill < l.rows.any.fill, `${name} at lod ${l.lod}: adaptive draws less`);
      // Coverage as alpha: max over a column's cells is exactly f where stacked copies project alike.
      if (name !== 'twist') assert.equal(l.comp.errMax, 0, `${name} at lod ${l.lod}: max of the cells' alphas is f`);
      else assert.ok(l.comp.max < 1 && l.comp.max > 0.9, `the thread at lod ${l.lod}: max falls a little short (${l.comp.max})`);
    }
  }
});

test('a build can start from any situation', () => {
  const V = REAL.validate(REAL.grammarByName('twist'));
  const s = createStore();
  const a = REAL.buildGrammar(s, V, 10).root, b = REAL.buildGrammar(s, V, 10, [[0, 0, 0, 0, 0, 10]]).root;
  assert.equal(a, b, 'the axiom spelled out is the default start');
  // A start turned by Rx is the world turned by Rx.
  const c = REAL.buildGrammar(s, V, 10, [[0, RX, 0, 0, 0, 10]]).root;
  assert.equal(c, s.transform(a, RX));
});

test('the validator refuses what a build could get wrong', () => {
  const base = () => ({ name: 't', axiom: 'A', grid: 2, symbols: { A: { rules: [{ sym: 'A', e: 0, off: [0, 0, 0], k: 1 }] } } });
  const bad = (what, change, re) => {
    const g = base(); change(g);
    assert.throws(() => REAL.validate(g), re, what);
  };
  assert.doesNotThrow(() => REAL.validate(base()));
  bad('no symbols', g => { g.symbols = {}; }, /no symbols/);
  bad('the axiom', g => { g.axiom = 'Z'; }, /axiom/);
  bad('grid 0', g => { g.grid = 0; }, /grid/);
  bad('a body of 8³', g => { g.symbols.A.body = { m: 3, bits: [1, 0] }; }, /body is 2\^3/);
  bad('a bit past 1³', g => { g.symbols.A.body = { m: 0, bits: [2, 0] }; }, /past its 1 voxels/);
  bad('a bit past 2³', g => { g.symbols.A.body = { m: 1, bits: [0x100, 0] }; }, /past its 8 voxels/);
  bad('an empty body', g => { g.symbols.A.body = { m: 2, bits: [0, 0] }; }, /empty/);
  bad('no rules', g => { g.symbols.A.rules = []; }, /no rules/);
  bad('an unknown symbol', g => { g.symbols.A.rules[0].sym = 'Q'; }, /names no symbol/);
  bad('a turn of 48', g => { g.symbols.A.rules[0].e = 48; }, /Oh element/);
  bad('size 2^0', g => { g.symbols.A.rules[0].k = 0; }, /size/);
  bad('size finer than the grid', g => { g.symbols.A.rules[0].k = 3; }, /size/);
  bad('a fractional offset', g => { g.symbols.A.rules[0].off = [0.5, 0, 0]; }, /whole grid steps/);
  bad('out past the high side', g => { g.symbols.A.rules[0].off = [4, 0, 0]; g.symbols.A.rules[0].k = 2; }, /leaves its parent/);
  bad('out past the low side', g => { g.symbols.A.rules[0].off = [0, -1, 0]; }, /leaves its parent/);
  // Half size on a grid of eighths, cube body: at the smallest parent (2
  // voxels) an offset of one eighth is a quarter voxel.
  bad('between voxels', g => { g.grid = 3; g.symbols.A.rules[0].off = [2, 0, 0]; }, /between voxels/);
  assert.doesNotThrow(() => { const g = base(); g.grid = 3; g.symbols.A.rules[0].off = [4, 0, 0]; REAL.validate(g); }, 'four eighths is a voxel');
  // A pattern body that a copy can't stop at: the flake at D = 1.
  const flake = REAL.validate(REAL.grammarByName('flake'));
  assert.throws(() => REAL.buildGrammar(createStore(), flake, 1), /stops at 2\^1, its body is 2\^2/);
  assert.throws(() => REAL.voxelOf(flake, 1, 0, 0, 0), /stops at 2\^1, its body is 2\^2/);
});

/* ---- the dive (step 4) ---------------------------------------------------------
   What findings §11 rests on, each against something the dive's code doesn't share:
   - a re-rooted world, after one re-root or two, is the oracle's world p (or 2p)
     levels deeper, read from the box's corner: fromDense over oracleOf, by root id,
     at every box the half-box grid allows (the oracle knows nothing of cuts);
   - `dive: true` in the catalogue is exactly "the world at D is the any image of
     the world at D + p", worked from the oracle's voxels: the cube-bodied grammars
     and flakecube are, the octahedron flake isn't;
   - the 'fixed' colour is one field over the grammar: a dived world's colour at a
     point is the top world's at the same point, to the bit, after one re-root or
     two, the flake on cubes included (its copies overlap, so the frames' order
     matters); 'root' isn't;
   - H9 under any: grammar-dive.mjs's comparison, kept cells and masks equal, the
     colour exact above lod 0 and within a six-bit step at it; under shadow it
     isn't (the measured failure, held so a change that fixed it would show);
   - the decisions (diveCorner, diveDecision) and the refusals, and a long dive
     whose state stays a few copies. */
const anyImage = (M, V, D, p) => {
  const lo = M.oracleOf(V, D), hi = M.oracleOf(V, D + p), R = 2 ** D, k = 2 ** p;
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
    let any = 0;
    for (let c = 0; c < k ** 3 && !any; c++) any = hi(x * k + c % k, y * k + (c / k | 0) % k, z * k + (c / k / k | 0));
    if (any !== lo(x, y, z)) return false;
  }
  return true;
};
function diveSuite(M, { quick = false } = {}){
  const rgb = (r, g, b) => [Math.round(r), Math.round(g), Math.round(b)];
  for (const g of M.GRAMMARS.filter(g => !g.control)){
    const V = M.validate(g), p = M.grammarStep(V);
    assert.equal(!!g.dive, anyImage(M, V, p === 1 ? 4 : 4, p) && anyImage(M, V, p === 1 ? 3 : 2, p), `${g.name}: dive: ${!!g.dive}, but the any image says otherwise`);
  }
  for (const name of quick ? ['frame10', 'flakecube'] : ['frame10', 'flakecube', 'sponge56', 'twist', 'frame', 'flake']){
    const V = M.validate(M.grammarByName(name)), p = M.grammarStep(V), D = p === 1 ? 5 : 4, side = 2 ** (D - p), h = side / 2, n = (2 ** D - side) / h;
    let worlds = 0;
    for (let a = 0; a <= n; a++) for (let b = 0; b <= n; b += quick ? n : 1) for (let e = 0; e <= n; e += n){
      const c1 = [a * h, b * h, e * h];
      let d1;
      try { d1 = M.reroot(V, M.diveTop(V, D), D, c1, p); } catch (err){ assert.match(err.message, /holds nothing/); continue; }
      const c2 = [h, 0, h];
      let d2 = null;
      try { d2 = M.reroot(V, d1, D, c2, p); } catch (err){ assert.match(err.message, /holds nothing/); }
      for (const [d, k, off] of [[d1, 1, c1.map(v => v * 2 ** p)], ...(d2 ? [[d2, 2, c1.map((v, i) => v * 2 ** (2 * p) + c2[i] * 2 ** p)]] : [])]){
        const st = createStore(), R = 2 ** D, O = M.oracleOf(V, D + k * p), occ = new Uint8Array(R ** 3);
        for (let z = 0, i = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, i++) occ[i] = O(off[0] + x, off[1] + y, off[2] + z);
        assert.equal(M.buildGrammar(st, V, D, d.start).root, st.fromDense(occ, R).root, `${name}: ${k} re-root${k > 1 ? 's' : ''} at ${c1}: not the oracle's world ${k * p} deeper`);
        worlds++;
      }
      // The colour, 'fixed': the top's field at the same grammar point, to the bit. 'root': not.
      if (d2){
        const D2 = 8, top = M.grammarColour(M.grammarDesc({ name, D: D2 }), rgb), q = [c1, c2].map(c => c.map(v => v * 2 ** (D2 - D)));
        let one = M.reroot(V, M.diveTop(V, D2), D2, q[0], p), two = M.reroot(V, one, D2, q[1], p);
        const f1 = M.grammarColour(M.grammarDesc({ name, D: D2, c: one.c, frames: one.frames }), rgb), f2 = M.grammarColour(M.grammarDesc({ name, D: D2, c: two.c, frames: two.frames }), rgb);
        const r1 = M.reroot(V, M.diveTop(V, D2), D2, q[0], p, 'root'), fr = M.grammarColour(M.grammarDesc({ name, D: D2, c: r1.c, frames: r1.frames }), rgb);
        // At solid voxels of each dived world, where a job asks (a point between frames takes the first's).
        const s1 = createStore(), w1 = M.buildGrammar(s1, V, D2, one.start).root, s2 = createStore(), w2 = M.buildGrammar(s2, V, D2, two.start).root, k1 = 2 ** p;
        let differs = 0;
        for (let i = 1; i <= (quick ? 60 : 300); i++){
          const x = solidVoxel(s1, w1, D2, i), y = solidVoxel(s2, w2, D2, i);
          const at1 = x.map((v, a) => q[0][a] + v / k1), at2 = y.map((v, a) => q[0][a] + (q[1][a] + v / k1) / k1);
          assert.deepEqual(f1(...x), top(...at1), `${name}: the fixed colour after a re-root at ${x}`);
          assert.deepEqual(f2(...y), top(...at2), `${name}: the fixed colour after two re-roots at ${y}`);
          if (fr(...x).join() !== top(...at1).join()) differs++;
        }
        assert.ok(differs > 0, `${name}: the root colour should change with a re-root`);
      }
    }
    assert.ok(worlds >= (quick ? 4 : 8), `${name}: only ${worlds} re-rooted worlds`);
  }
  // The box for an eye: on the half-box grid, centred within a quarter side, kept inside.
  assert.deepEqual(M.diveCorner(10, 2, [300, 40, 1000]), [128, 0, 768]);
  for (const v of [130, 300, 511.5, 700]){ const c = M.diveCorner(10, 2, [v, v, v])[0]; assert.ok(Math.abs(v - (c + 128)) <= 64, `the box centred on ${v}`); }
  // When: in close, inside; out far, or outside, once dived; not both at once.
  const dd = o => M.diveDecision({ D: 10, p: 2, depth: 0, clear: 50, eye: [500, 500, 500], ...o });
  assert.equal(dd({ clear: M.DIVE_IN - 1 }), 'in');
  assert.equal(dd({ clear: M.DIVE_IN - 1, eye: [-3, 500, 500] }), null, 'not from outside the root');
  assert.equal(dd({ clear: 4 * (M.DIVE_IN - 1) + 7, depth: 1 }), null, 'a re-root in leaves the eye inside the band');
  assert.equal(dd({ clear: M.DIVE_IN * 8 + 1, depth: 1 }), 'out');
  assert.equal(dd({ clear: M.DIVE_IN * 8 + 1, depth: 0 }), null, 'nothing to unwind at the top');
  assert.equal(dd({ eye: [500, 1024, 500], depth: 1 }), 'out', 'left the root');
  // H9 in the chunks, under any; and shadow's measured failure.
  return true;
}

test('the dive (step 4): re-roots are the oracle, dive flags, the fixed colour, decisions', () => diveSuite(REAL));

test('the dive (step 4): H9 in the chunks, a long dive, refusals and a dived file', async () => {
  const DIVE = await import('../experiments/grammar-dive.mjs');
  for (const name of ['frame10', 'flakecube']){
    const r = DIVE.measure(name, 8, { boxes: 1, rules: ['any', 'shadow'] });
    const any = r.rows.filter(x => x.rule === 'any'), shadow = r.rows.filter(x => x.rule === 'shadow');
    for (const x of any){
      assert.equal(x.keptDiff, 0, `${name} lod ${x.lod}: any keeps the same cells`);
      assert.equal(x.mask, 0, `${name} lod ${x.lod}: no face differs but on the box's own`);
      if (x.lod > 0 && name === 'frame10') assert.equal(x.colour, 0, `${name} lod ${x.lod}: the colour is exact above lod 0`);
      assert.ok(x.colourMax <= 1, `${name} lod ${x.lod}: within a six-bit step`);
      assert.ok(x.rootColour > 0, `${name} lod ${x.lod}: the root colour changes`);
    }
    assert.ok(shadow.some(x => x.keptDiff > 0), `${name}: shadow kept the same cells (findings §11 says it can't)`);
  }
  // A long dive stays a few copies, and quick.
  const L = DIVE.longDive('frame10', 12, 25);
  assert.ok(L.startMax <= 6 && L.framesMax <= 4, `a long dive's state grew: ${L.startMax} copies, ${L.framesMax} frames`);
  // The refusals: off the half-box grid, p out of range, a box of nothing, a colour rule unknown.
  const V = REAL.validate(REAL.grammarByName('frame10')), top = REAL.diveTop(V, 10);
  assert.throws(() => REAL.reroot(V, top, 10, [100, 0, 0], 2), /half boxes/);
  assert.throws(() => REAL.reroot(V, top, 10, [0, 0, 1024], 2), /half boxes/);
  assert.throws(() => REAL.reroot(V, top, 10, [0, 0, 0], 0), /isn't 1 to D/);
  assert.throws(() => REAL.reroot(V, top, 10, [0, 0, 0], 2, 'speckle'), /no colour rule/);
  const empty = REAL.diveTop(V, 10);
  assert.throws(() => REAL.reroot(V, { ...empty, start: [[0, 0, 0, 0, 0, 4]] }, 10, [512, 512, 512], 2), /holds nothing/);
  // A dived world's colour is outside input in a file: what the reader checks.
  const { colourOf } = await import('../colours.js');
  const dived = REAL.reroot(V, top, 10, [128, 128, 128], 2);
  for (const [why, frames, c] of [['not a list', 'x', 10], ['empty', [], 10], ['five numbers', [[0, 0, 0, 0, 0]], 10], ['a fraction', [[0, 0, 0.5, 0, 0, 10]], 10],
                                  ['no symbol 3', [[3, 0, 0, 0, 0, 10]], 10], ['turn 48', [[0, 48, 0, 0, 0, 10]], 10], ['outside the root', [[0, 0, 1024, 0, 0, 4]], 10],
                                  ['a level above the frames', dived.frames, 99], ['too many', Array.from({ length: REAL.DIVE_FRAMES + 1 }, () => [0, 0, 0, 0, 0, 10]), 10]])
    assert.throws(() => colourOf({ kind: 'grammar', name: 'frame10', D: 10, c, frames }), undefined, why);
  // Through a file: the dived world and its frames come back the same.
  const { writeVdag, readVdag } = await import('../vdag-core.js');
  const st = createStore(), root = REAL.buildGrammar(st, V, 10, dived.start).root, colour = REAL.grammarDesc({ name: 'frame10', D: 10, c: dived.c, frames: dived.frames });
  const bytes = await writeVdag([{ keys: st.snapshot().keys, root, D: 10, name: 'dived', colour }], { colourOf });
  const { worlds: [w] } = await readVdag(bytes, { colourOf });
  assert.equal(w.colourStatus, 'same');
  assert.deepEqual(w.colour, colour);
});

/* Each mutant: [name, the text, what replaces it]. */
const MUTANTS = [
  ['colour capped at 30 again', 'D < 1 || D > 40)', 'D < 1 || D > 30)'],
  ['children turned child first', 'MUL[t * 48 + r.e]', 'MUL[r.e * 48 + t]'],
  ['offset turned by the child', 'w = applyG(lc, t)', 'w = applyG(lc, MUL[t * 48 + r.e])'],
  ['corner from the wrong side', 'cx + (H + w[0] - s) / 2', 'cx + (H - w[0] - s) / 2'],
  ['oracle turns forward', 'applyG([a, b, d], INV[r.e])', 'applyG([a, b, d], r.e)'],
  ['voxel body read unturned', '1 - 2 * c[4] - M], INV[c[1]]);', '1 - 2 * c[4] - M], c[1]);'],
  ['voxel body y-major', 'bodyBit(S[c[0]], v[0] + M * (v[1] + M * v[2]))', 'bodyBit(S[c[0]], v[1] + M * (v[0] + M * v[2]))'],
  ['cube shortcut on two axes', 'c[2] <= 0 && c[3] <= 0 && c[4] <= 0 &&', 'c[2] <= 0 && c[3] <= 0 &&'],
  ['stops a level late', 'r.k + syms[r.sym].m), s.m + 1)', 'r.k + syms[r.sym].m + 1), s.m + 1)'],
  ['expands a level late', 'c[5] > n - 1) big.push', 'c[5] > n) big.push'],
  ['crosses a touching box', 'c[2] < x + side && c[2] + s > x', 'c[2] <= x + side && c[2] + s > x'],
  ['memo blind to the level', "const key = n + '|' + copies.join(';');", "const key = copies.join(';');"],
  ['grid step halved', 'out[a] = 2 * r.off[a] * u + s - 2 ** n;', 'out[a] = r.off[a] * u + s - 2 ** n;'],
  ['containment off by one', 'if (v < 0 || v + span > 2 ** grid)', 'if (v < 0 || v + span > 2 ** grid + 1)'],
  ['between voxels let through', 'if (shift < 0 && r.off.some(v => v % 2 ** -shift))', 'if (false)'],
  ['octahedron a voxel fat', 'Math.abs(2 * z - 3) <= 4', 'Math.abs(2 * z - 3) <= 5'],
  ['sponge keeps its core', '.filter(p => !p.every(v => v === 1 || v === 2))', '.filter(p => p)'],
  ['twist turns y about x', 'PATH.push([[3, t, 0], RY])', 'PATH.push([[3, t, 0], RX])'],
  ['colour copy unturned', 'const w = applyG(u, INV[r.e]);', 'const w = applyG(u, 0);'],
  ['colour table a cell short', 'for (let z = 0; z < span; z++)', 'for (let z = 0; z < span - 1 + (span === 1); z++)'],
  ['frame joints turned', "e: turned && onFull.get(c.join()) === 1 ? AX[s[0]] : 0", "e: turned ? AX[s[0]] : 0"],
  // The dive (step 4).
  ['cut a level late', 'if (c[5] > level && c[5] >= V.E[c[0]]){ for', 'if (c[5] > level + 1 && c[5] >= V.E[c[0]]){ for'],
  ['cut out of order', 'for (const d of expandCopy(V, c)) visit(d)', 'for (const d of expandCopy(V, c).reverse()) visit(d)'],
  ['re-root scaled short', 'const k = 2 ** p, scale', 'const k = 2 ** (p - 1), scale'],
  ['colour level left behind', 'c = dive.c + p;', 'c = dive.c;'],
  ['colour frame unturned', 'if (f[1]){ const w', 'if (false){ const w'],
  ['box not centred', 'Math.round((v - h) / h) * h', 'Math.floor(v / h) * h'],
  ['out as soon as in', 'clear > DIVE_IN * 2 ** (p + 1)', 'clear > DIVE_IN * 2 ** p'],
  ['flakecube on the core', "body: { m: 1, bits: [255, 0] }, outline: 1, rules: OCT6", "body: { m: 1, bits: [129, 0] }, outline: 1, rules: OCT6"],
  // The colour at every level (findings Q18 (b)).
  ['levels by first boxes', 'if (D >= stop && !chain(axiom, D)) greedy(axiom, D);', 'if (D >= stop) greedy(axiom, D);'],
  ['levels without the fade', 'f = Math.min(1, (n - stop) / (FULL - FROM));', 'f = 1;'],
  ['levels blind to the level', 'stop = level + FROM; top = 0;', 'stop = FROM; top = 0;'],
  ['levels without the outline', 'if (OUT[si] !== null){', 'if (false){'],
  ['the outline blind to the cell', 'reach = 2 ** level - 1;', 'reach = 0;'],
  ['the outline a voxel loose', '> 2 ** n + OUT[si]) return false;', '> 2 ** n + OUT[si] + 2) return false;'],
  // Not a mutant: max(0, …) for max(1, …) where a cell straddles a copy's mid-plane.
  // A cell's centre is even and its voxels' odd, so the sum it changes is off by one
  // from a parity the outline's odd bound never sits between: equivalent (8,000
  // solid cells of both flakes, none changed).
  ['flakecube\'s outline short', "outline: 1, rules: OCT6", "outline: -1, rules: OCT6"],
  ['the flake\'s outline loose', "outline: -1, rules: OCT6", "outline: 1, rules: OCT6"],
  ['levels with copies unturned', 'g = AXIS[INV[r.e]]', 'g = AXIS[0]'],
  ['the default look written down', "return look === 'fixed' ? { kind: 'grammar', name, D, c } :", "return look === 'fixed' ? { kind: 'grammar', name, D, c, look } :"],
  ['a stray look taken', 'if (!GRAMMAR_LOOKS.includes(look)) throw', 'if (false) throw'],
];
/* Alternative 1 of docs/dive-alternatives.md: a deep D instead of a re-root
   (findings §12). The viewer flew frame10 and flakecube to D = 38
   (experiments/grammar-deep.mjs); this holds what that rests on. A world 18
   levels deeper is the same world seen 18 lods coarser: its chunk at lod
   l + 18 is the D = 20 world's at lod l, record for record, and with the
   colour relative to the root (c = D − 2), word for word. flakecube's words
   are left out: one in ~700K came out a six-bit step apart at D = 36, a
   count-weighted mean whose float64 counts round differently past level 17
   (CLAUDE.md, "Coarse counts are float64"). And chunk-core's nodeAt is right
   at D = 38, where a chunk's coordinate passes 2^31: `X >> b & 1` keeps the
   low 32 bits, so it holds while the shift count stays under 32, which is
   D ≤ 38 at level 6 (GRAMMAR_D.deep). At D = 39 it reads bit b mod 32. */
function deepSuite(M, { quick = false } = {}){
  const mk = (name, D) => {
    const st = createStore(), b = M.buildGrammar(st, M.validate(M.grammarByName(name)), D), counts = createCounts(st);
    return { st, root: b.root, D, counts, nodes: st.size, colour: colourOf(M.grammarDesc({ name, D }), { store: st, root: b.root, D, counts }) };
  };
  for (const name of ['frame10', 'flakecube']){
    const A = mk(name, 20), B = mk(name, 38), s = 18;
    let compared = 0;
    // Quick takes lods 1 and 8, where these six chunks hold something on both worlds
    // (frame10's second at lod 1, flakecube's fifth at lod 8): until 2026-12-08 it took
    // two chunks at lod 2, both empty, so the count below failed for every mutant and
    // the mutant test caught them all whatever they did.
    for (const lod of quick ? [1, 8] : [1, 2, 4, 8]) for (let i = 0; i < 6; i++){
      const side = 2 ** (20 - 6 - lod), c = [(i * 7 + 1) % side, (i * 5 + 2) % side, (i * 3 + 3) % side];
      const a = expandChunk(A.st, A.root, 20, { lod, cx: c[0], cy: c[1], cz: c[2] }, { lodRule: 'any', counts: A.counts, colour: A.colour, seams: true });
      const b = expandChunk(B.st, B.root, 38, { lod: lod + s, cx: c[0], cy: c[1], cz: c[2] }, { lodRule: 'any', counts: B.counts, colour: B.colour, seams: true });
      assert.equal(b.records.length, a.records.length, `${name}: chunk ${c} at lod ${lod} against ${lod + s}, records`);
      for (let k = 0; k < a.records.length; k++) if (a.records[k] !== b.records[k]) assert.fail(`${name}: chunk ${c} at lod ${lod}, record ${k} differs at D = 38`);
      if (name === 'frame10') for (let k = 0; k < a.attrs.length; k++) if (a.attrs[k] !== b.attrs[k]) assert.fail(`${name}: chunk ${c} at lod ${lod}, colour word ${k} differs at D = 38`);
      compared += a.records.length;
    }
    assert.ok(compared > (quick ? 100 : 10000), `${name}: compared ${compared} records`);
    // Constant growth carries on to D = 38: frame10 +216 every two levels from its 1,472 at 20, flakecube +28 a level from 501.
    assert.equal(B.nodes, name === 'frame10' ? 1472 + 9 * 216 : 501 + 18 * 28, `${name}: nodes at D = 38`);
    if (quick) continue;
    // nodeAt at level 6 against a descent in float arithmetic, at chunks that hold something.
    const bit = (v, k) => Math.floor(v / 2 ** k) % 2;
    let h = 99, bad = 0;
    for (let i = 0; i < 500; i++){
      let id = B.root;
      const X = [0, 0, 0];
      for (let k = 38 - 1; k >= 6 && id >= FIRST_NODE; k--){
        const opts = [];
        for (let o = 0; o < 8; o++) if (id === FULL || B.st.child(id, o) !== EMPTY) opts.push(o);
        h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d) + 0x297a2d39 | 0;
        const o = opts[(h >>> 0) % opts.length];
        for (let a = 0; a < 3; a++) X[a] += bit(o, a) * 2 ** (k - 6);
        if (id !== FULL) id = B.st.child(id, o);
      }
      if (nodeAt(B.st, B.root, 38, 6, X[0], X[1], X[2]) !== id) bad++;
    }
    assert.equal(bad, 0, `${name}: nodeAt at D = 38, level 6`);
  }
  // The colour's descriptor takes the deep depths (30 until the measurement) and stops past 40.
  assert.equal(M.grammarDesc({ name: 'frame10', D: 38 }).D, 38);
  assert.throws(() => M.grammarDesc({ name: 'frame10', D: 41 }), /isn't 1 to 40/);
}
test('a deep D (dive-alternatives, alternative 1): D = 38 is D = 20 eighteen lods coarser, and nodeAt holds there', () => deepSuite(REAL));

test('every mutant of the grammar core is caught', async t => {
  const src = readFileSync(new URL('../grammar-core.js', import.meta.url), 'utf8');
  const file = k => fileURLToPath(new URL(`../mutant-grammar-${k}.js`, import.meta.url));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in grammar-core.js`);
      writeFileSync(file(k), src.replace(from, to));
      const M = await import(new URL(`../mutant-grammar-${k}.js`, import.meta.url).href);
      let caught = null;
      try {
        suite(M, { quick: true });
        diveSuite(M, { quick: true });
        deepSuite(M, { quick: true });
        levelsSuite(M, { quick: true });
        // The validator's refusals, through the mutant.
        assert.throws(() => M.validate({ name: 't', axiom: 'A', grid: 2, symbols: { A: { rules: [{ sym: 'A', e: 0, off: [4, 0, 0], k: 2 }] } } }), /leaves its parent/);
        assert.throws(() => M.validate({ name: 't', axiom: 'A', grid: 3, symbols: { A: { rules: [{ sym: 'A', e: 0, off: [2, 0, 0], k: 1 }] } } }), /between voxels/);
      } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally {
    for (let k = 0; k < MUTANTS.length; k++) rmSync(file(k), { force: true });
  }
});
