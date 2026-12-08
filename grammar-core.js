/* ================== GRAMMAR CORE (pure) ===============================
   The cyclic grammar world, step 1 (docs/cyclicworld.md): a world that is a
   small set of rewriting rules, built into the DAG at a cost that doesn't
   grow with its size. No DOM, no gl, no Worker, no floats in the build.

   A grammar (plan §2) is a list of symbols, an axiom, and for each symbol a
   body and some rules. A rule { sym, e, off, k } puts a copy of `sym` inside
   its parent: 2^−k of the parent's side, turned by the Oh element `e`
   (dag-core's encoding: Rx = 10, Ry = 44, Rz = 17 are the quarter turns, the
   same codes zoomify's grammars.md used), with its box's low corner at
   `off`, in units of the parent's side ÷ 2^grid, measured in the parent's
   own frame. So a turned parent turns its children's offsets too (the trap
   grammars.md §1 found: the offset is turned by the PARENT, not the child).

   A copy stops and draws its body once it's small. The body is which voxels
   the smallest copy fills: the whole box (a cube body, the default, which
   draws as any other world does), or a pattern of 2^m voxels a side, m ≤ 2,
   for the one grammar whose cross-check needs it (the flake's octahedra,
   your answer to plan §7 Q1). Everything still draws as cubes.

   When does a copy stop? A copy of side 2^n of symbol s expands while
   n ≥ E[s] = max(m_s + 1, max over its rules of k + m_child): only when
   every child it would make is at least its own body's size. Below E[s] it
   draws its body: a cube body fills its box at whatever size it stopped
   (so the 56/64 sponge at an odd D ends on 2³ cubes), and a pattern body
   only at exactly 2^m, or the build throws. One rule for the build and the
   oracle, decided here, in validate(), and nowhere else.

   Integer arithmetic only, the city's and the dungeon's discipline:
   Chrome and Node must build the same world (math-world.md §9.5). Every
   position is a whole voxel. Turns act about a box's centre, which is a
   half voxel when the box is odd, so centres are kept doubled: a box
   [c, c + s) has doubled centre 2c + s, an integer.

   The build (buildGrammar) is fromRadix4's shape with a situation for the
   automaton state: a node's situation is the sorted list of copies that
   cross its box, each as (symbol, turn, corner relative to the box, size).
   Memoize on level | situation; per octant, expand the copies bigger than
   the child, keep those that cross it, recurse; intern the eight. A cycle
   in the grammar (a symbol that names itself) is unrolled to depth D, and
   it shows as a bounded number of situations a level: hash-consing meets
   or beats the memo, as it meets fromRadix4's `states`. The store stays
   acyclic and children-first, as every builder keeps it.

   The oracle (voxelOf) shares nothing with the build but validate() and the
   offset arithmetic `childCentre`. It never forms a situation: it maps the
   voxel's centre down through the copies that hold it, by the INVERSE of
   each turn, until a body answers. The build composes turns forward
   (parent ∘ rule, through MUL); the oracle undoes them one at a time
   (through INV). A composition in the wrong order passes neither check.
   ===================================================================== */

import { applyG, MUL, INV, EMPTY, FULL } from './dag-core.js';

/* The three quarter turns, as Oh elements: Rx sends (x, y, z) to
   (x, −z, y), Ry to (z, y, −x), Rz to (−y, x, z). */
export const RX = 10, RY = 44, RZ = 17;

/* ---- the format and its validator -----------------------------------------
   validate(g) returns the grammar ready to build: symbols numbered in the
   order given, rules with a symbol index, bodies as [lo, hi] masks, and E,
   the size from which each symbol expands. It throws on anything a build
   could get wrong: a size that isn't a power of two below the parent, an
   offset that doesn't land on a voxel when the child is at its body's
   size, a child box that leaves its parent's box, a turn outside Oh, a
   body bit outside 2^m. So everything a grammar makes stays inside the
   root, and every voxel is whole. Body bits are a dense index, x + S·y +
   S²·z with S = 2^m (block-showroom's `occ` layout), not a radix-4 digit. */
const isInt = v => Number.isInteger(v);
export function validate(g){
  if (!g || typeof g !== 'object') throw new Error('grammar: not an object');
  const names = Object.keys(g.symbols || {});
  if (!names.length) throw new Error(`grammar ${g.name}: no symbols`);
  if (!(g.axiom in g.symbols)) throw new Error(`grammar ${g.name}: the axiom "${g.axiom}" isn't a symbol`);
  const grid = g.grid;
  if (!isInt(grid) || grid < 1 || grid > 8) throw new Error(`grammar ${g.name}: grid ${grid} isn't 1 to 8`);
  const index = new Map(names.map((n, i) => [n, i]));
  const syms = names.map(name => {
    const s = g.symbols[name], b = s.body || { m: 0, bits: [1, 0] };
    if (!isInt(b.m) || b.m < 0 || b.m > 2) throw new Error(`grammar ${g.name}: ${name}'s body is 2^${b.m}, not 1, 2 or 4 voxels`);
    const n = 8 ** b.m, lo = b.bits[0] >>> 0, hi = b.bits[1] >>> 0;
    if ((n < 32 && lo >>> n) || (n <= 32 && hi)) throw new Error(`grammar ${g.name}: ${name}'s body has bits past its ${n} voxels`);
    if (!lo && !hi) throw new Error(`grammar ${g.name}: ${name}'s body is empty`);
    const cube = n === 64 ? lo === 0xffffffff && hi === 0xffffffff : n === 32 ? lo === 0xffffffff : lo === (2 ** n - 1);
    if (!Array.isArray(s.rules) || !s.rules.length) throw new Error(`grammar ${g.name}: ${name} has no rules`);
    return { name, m: b.m, bits: [lo, hi], cube, rules: s.rules };
  });
  for (const s of syms){
    s.rules = s.rules.map((r, i) => {
      const where = `grammar ${g.name}: ${s.name}'s rule ${i}`;
      if (!index.has(r.sym)) throw new Error(`${where} names no symbol "${r.sym}"`);
      if (!isInt(r.e) || r.e < 0 || r.e > 47) throw new Error(`${where}: turn ${r.e} isn't an Oh element`);
      if (!isInt(r.k) || r.k < 1 || r.k > grid) throw new Error(`${where}: size 2^−${r.k} isn't between 2^−1 and the grid's 2^−${grid}`);
      if (!Array.isArray(r.off) || r.off.length !== 3 || !r.off.every(isInt)) throw new Error(`${where}: the offset isn't three whole grid steps`);
      const span = 2 ** (grid - r.k);
      for (const v of r.off) if (v < 0 || v + span > 2 ** grid) throw new Error(`${where}: the copy leaves its parent's box`);
      const c = syms[index.get(r.sym)];
      // The smallest parent this rule fires in is 2^(k + m_child): there the
      // offset is off · 2^(k + m_child − grid) voxels, a whole number only if
      // k + m_child ≥ grid, or the low bits of off are zero.
      const shift = r.k + c.m - grid;
      if (shift < 0 && r.off.some(v => v % 2 ** -shift)) throw new Error(`${where}: the offset lands between voxels when the copy is at its body's size`);
      return { sym: index.get(r.sym), e: r.e, off: r.off.slice(), k: r.k };
    });
  }
  const E = syms.map(s => s.rules.reduce((a, r) => Math.max(a, r.k + syms[r.sym].m), s.m + 1));
  return { name: g.name, grid, axiom: index.get(g.axiom), syms, E };
}

/* The child's doubled centre relative to its parent's centre, in the
   parent's own frame (before the parent's turn), for a parent of side 2^n:
   the box [off · 2^(n − grid), + 2^(n − k)) against the parent's [0, 2^n).
   Shared by the build and the oracle: it is the definition of `off`. */
export function childCentre(V, r, n){
  const s = 2 ** (n - r.k), u = 2 ** (n - V.grid), out = [0, 0, 0];
  for (let a = 0; a < 3; a++) out[a] = 2 * r.off[a] * u + s - 2 ** n;
  return out;
}

const bodyBit = (sym, i) => (i < 32 ? sym.bits[0] >>> i : sym.bits[1] >>> (i - 32)) & 1;

/* ---- the oracle -----------------------------------------------------------
   voxelOf(V, D, x, y, z): is voxel (x, y, z) of the world at depth D solid?
   q is the voxel's centre, doubled, relative to the current copy's centre,
   in that copy's own frame. A copy of side 2^n holds it when every |q| <
   2^n (centres are odd and the box's half-side even, or both 0 at side 1).
   Into a child: subtract its centre, then undo its turn. Plain: it tries
   every rule of every copy that holds the point. oracleOf(V, D) is the
   same with each rule's centre at each size worked out once, since a test
   asks it for every voxel of a 128³ world (6 µs a voxel without, for the
   sponge's 56 rules). */
export function oracleOf(V, D){
  if (!V.syms) V = validate(V);
  const centres = V.syms.map(s => s.rules.map(r => Array.from({ length: D + 1 }, (_, n) => n >= r.k ? childCentre(V, r, n) : null)));
  const inside = (si, n, q) => {
    const h = 2 ** n;
    if (Math.abs(q[0]) >= h || Math.abs(q[1]) >= h || Math.abs(q[2]) >= h) return false;
    const s = V.syms[si];
    if (n < V.E[si]){
      if (s.cube) return true;
      if (n !== s.m) throw new Error(`grammar ${V.name}: a copy of ${s.name} stops at 2^${n}, its body is 2^${s.m}`);
      const S = 2 ** n, v = q.map(c => (c + S - 1) / 2);
      return bodyBit(s, v[0] + S * (v[1] + S * v[2])) === 1;
    }
    // The box test first (a turn about the centre doesn't move the box): the
    // sponge has 56 rules and a point is in at most a few of them.
    const rules = s.rules, cs = centres[si];
    for (let i = 0; i < rules.length; i++){
      const r = rules[i], c = cs[i][n], a = q[0] - c[0], b = q[1] - c[1], d = q[2] - c[2], hk = 2 ** (n - r.k);
      if (Math.abs(a) >= hk || Math.abs(b) >= hk || Math.abs(d) >= hk) continue;
      if (inside(r.sym, n - r.k, applyG([a, b, d], INV[r.e]))) return true;
    }
    return false;
  };
  const R = 2 ** D;
  return (x, y, z) => inside(V.axiom, D, [2 * x + 1 - R, 2 * y + 1 - R, 2 * z + 1 - R]) ? 1 : 0;
}
export const voxelOf = (V, D, x, y, z) => oracleOf(V, D)(x, y, z);

/* ---- the build ---------------------------------------------------------------
   A copy is [sym, turn, cx, cy, cz, n]: its box is [c, c + 2^n) on each axis,
   relative to the node it's listed under. buildGrammar(store, g, D, start)
   returns { root, D, situations, perLevel, maxCopies }: `situations` is the
   memo's size, the bound hash-consing should meet or beat, perLevel[n] how
   many of them sit at level n, and maxCopies[n] the longest list among them
   (how much the copies overlap, plan H2). `start` is the root's situation, the axiom filling
   the box by default; step 4's re-root will pass another.

   Two shortcuts, both exact: a node no copy crosses is EMPTY, and a node
   inside a stopped cube body is solid(n), which is what interning its
   voxels would give. A list is sorted before it is keyed. Repeats aren't
   dropped: no grammar here makes the same copy twice (dropping them changed
   no id and no count, docs/grammar-log.md), and a repeat costs a memo
   entry, never a voxel. */
export function buildGrammar(store, g, D, start){
  const V = g.syms ? g : validate(g);
  const memo = new Map(), perLevel = new Array(D + 1).fill(0), maxCopies = new Array(D + 1).fill(0);
  const bufs = Array.from({ length: D + 1 }, () => new Uint32Array(8));
  const stopped = c => c[5] < V.E[c[0]];
  // A stopped pattern body must be at its body's size: checked where a copy is made.
  const made = c => {
    const s = V.syms[c[0]];
    if (stopped(c) && !s.cube && c[5] !== s.m) throw new Error(`grammar ${V.name}: a copy of ${s.name} stops at 2^${c[5]}, its body is 2^${s.m}`);
    return c;
  };
  // The children of copy c (not stopped), in the same relative frame as c.
  const expand = c => {
    const [si, t, cx, cy, cz, n] = c, out = [];
    for (const r of V.syms[si].rules){
      const lc = childCentre(V, r, n), w = applyG(lc, t), s = 2 ** (n - r.k), H = 2 ** n;
      // World corner = parent corner + (H + w − s)/2: the doubled centre back to a corner.
      out.push(made([r.sym, MUL[t * 48 + r.e], cx + (H + w[0] - s) / 2, cy + (H + w[1] - s) / 2, cz + (H + w[2] - s) / 2, n - r.k]));
    }
    return out;
  };
  const crosses = (c, x, y, z, side) => {
    const s = 2 ** c[5];
    return c[2] < x + side && c[2] + s > x && c[3] < y + side && c[3] + s > y && c[4] < z + side && c[4] + s > z;
  };
  const cmp = (a, b) => { for (let i = 0; i < 6; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
  const norm = list => list.sort(cmp);
  const S = V.syms;
  function rec(n, copies){
    if (!copies.length) return EMPTY;
    const side = 2 ** n;
    for (const c of copies)
      if (stopped(c) && S[c[0]].cube && c[2] <= 0 && c[3] <= 0 && c[4] <= 0 && c[2] + 2 ** c[5] >= side && c[3] + 2 ** c[5] >= side && c[4] + 2 ** c[5] >= side)
        return n ? store.solid(n) : FULL;
    const key = n + '|' + copies.join(';');
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let id;
    if (n === 0){
      // A voxel: only stopped pattern bodies can be left (a cube one took the shortcut).
      id = EMPTY;
      for (const c of copies){
        const m = S[c[0]].m, M = 2 ** m;
        const d = applyG([1 - 2 * c[2] - M, 1 - 2 * c[3] - M, 1 - 2 * c[4] - M], INV[c[1]]);
        const v = d.map(q => (q + M - 1) / 2);
        if (bodyBit(S[c[0]], v[0] + M * (v[1] + M * v[2]))){ id = FULL; break; }
      }
    } else {
      const h = side / 2, big = [];
      for (const c of copies) if (!stopped(c) && c[5] > n - 1) big.push(...expand(c)); else big.push(c);
      const ch = bufs[n];
      for (let o = 0; o < 8; o++){
        const x = (o & 1) * h, y = (o >> 1 & 1) * h, z = (o >> 2) * h, sub = [];
        for (const c of big) if (crosses(c, x, y, z, h)) sub.push([c[0], c[1], c[2] - x, c[3] - y, c[4] - z, c[5]]);
        ch[o] = rec(n - 1, norm(sub));
      }
      id = store.intern(n, ch);
    }
    memo.set(key, id);
    perLevel[n]++;
    if (copies.length > maxCopies[n]) maxCopies[n] = copies.length;
    return id;
  }
  const first = start || [[V.axiom, 0, 0, 0, 0, D]];
  for (const c of first) made(c);
  const root = rec(D, norm(first.map(c => c.slice())));
  return { root, D, situations: memo.size, perLevel, maxCopies };
}

/* ---- the catalogue ---------------------------------------------------------
   The three you chose first (plan §7 Q2): one with overlap, one held to a
   testbed row, one with turns. Each with what it is held to. */
const OCT6 = [[2, 1, 1], [0, 1, 1], [1, 2, 1], [1, 0, 1], [1, 1, 2], [1, 1, 0]];

/* The octahedron sampled at 4³: a voxel whose doubled centre d (each of
   ±1, ±3) has |dx| + |dy| + |dz| ≤ 4, i.e. |x| + |y| + |z| ≤ 1 in the box's
   [−1, 1]³. The sums are 3, 5, 7 or 9, so no centre is on the face, and
   only the inner 2³ is in: the fractal study's octahedra end on these
   eight voxels (fractal-shapes.mjs, `octahedral`, stopping at 4 across). */
function octaBody(){
  const bits = [0, 0];
  for (let z = 0; z < 4; z++) for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++)
    if (Math.abs(2 * x - 3) + Math.abs(2 * y - 3) + Math.abs(2 * z - 3) <= 4){
      const i = x + 4 * (y + 4 * z);
      bits[i >> 5] = (bits[i >> 5] | (1 << (i & 31))) >>> 0;
    }
  return bits;
}

/* The twisting lattice. Cube bodies can't show a turn (a turned cube is the
   cube), so the turns have to show through the rules: the copies sit on a
   chiral path of three cube edges from corner (0, 0, 0) to (3, 3, 3) of the
   4³ grid, along x, then y, then z, ten cells, and each copy is turned a
   quarter about the axis of its edge. The path alone (`twist0`, the
   control) is kept by one half turn of Oh, the one that runs it backwards,
   (x, y, z) → (3 − z, 3 − y, 3 − x); the turned copies break even that
   (test/grammar-core.test.js works the argument with MUL). */
const PATH = [];
for (let t = 0; t < 4; t++) PATH.push([[t, 0, 0], RX]);
for (let t = 1; t < 4; t++) PATH.push([[3, t, 0], RY]);
for (let t = 1; t < 4; t++) PATH.push([[3, 3, t], RZ]);

export const GRAMMARS = [
  {
    name: 'flake', axiom: 'A', grid: 2, sym: 48,
    note: 'the octahedron flake: six half-size copies at ±½ on each axis, overlapping, ending on the octahedron at 4³',
    cross: "fractal-shapes.mjs's octahedral(D − 2), same root id",
    symbols: { A: { body: { m: 2, bits: octaBody() }, rules: OCT6.map(off => ({ sym: 'A', e: 0, off, k: 1 })) } },
  },
  {
    name: 'sponge56', axiom: 'A', grid: 2, sym: 48,
    note: 'the 56/64 sponge: the 4³ grid less its inner 2³, quarter-size copies, cube body',
    cross: "the shells row ·FEV (uniform) through fromRadix4 at L = D/2, same root id",
    symbols: { A: { rules: Array.from({ length: 64 }, (_, i) => [i & 3, i >> 2 & 3, i >> 4])
      .filter(p => !p.every(v => v === 1 || v === 2)).map(off => ({ sym: 'A', e: 0, off, k: 2 })) } },
  },
  {
    name: 'twist', axiom: 'A', grid: 2, sym: 1,
    note: 'the twisting lattice: ten quarter-size copies on a chiral path of three edges, each turned a quarter about its edge, cube body',
    cross: 'root stabilizer, and DAG ÷ Oh classes against twist0',
    symbols: { A: { rules: PATH.map(([off, e]) => ({ sym: 'A', e, off, k: 2 })) } },
  },
  {
    name: 'twist0', axiom: 'A', grid: 2, sym: 2, control: true,
    note: 'the control: the twisting lattice without its turns',
    cross: 'root stabilizer',
    symbols: { A: { rules: PATH.map(([off]) => ({ sym: 'A', e: 0, off, k: 2 })) } },
  },
];
export const grammarByName = name => {
  const g = GRAMMARS.find(s => s.name === name);
  if (!g) throw new Error(`no grammar "${name}"`);
  return g;
};
