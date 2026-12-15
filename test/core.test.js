/* CPU invariants for the radix-4 core, under Node, no browser.

   lockstep.test.js proves the shader and classifyCPU AGREE. It cannot prove
   they are RIGHT: a mistake both sides share (a wrong digit order, a wrong
   residual step) passes it. These tests check classifyCPU against things
   that don't go through it at all:

     rule stacks   the product of per-level popcounts, and enumerateVoxels
     graphs        countGraphVoxels (a transfer-matrix count) and lambda
     polyhedra     countPolyhedronVoxels (z-intervals) and a direct dyadic
                   centre test A.x <= T, exact in doubles
     bricks        a CPU copy of the GLSL brick path, reading the compiled words
     symmetry      stabilisers, group invariance, transformRule as an action

   Run with `npm test`. The numbers printed with t.diagnostic are the ones
   docs/measurements.md quotes. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadCore, PAGE } from './load-core.js';
import { sliceCore } from '../testbed-rows.js';

const core = loadCore();
const {
  RADIX, DIGITS, MAXL, digitOf, DIGIT_Q, centreOf, digitOfCentre,
  maskHas, maskSet, maskEq, maskHex, maskFromHex, popcount, stackMask, MASK_FULL,
  SHELL_OF, SHELL_SIZES, ruleFromShells, transformRule, stabOrder, TD, TD_RULES, tdOrbits,
  GROUPS, GEN, mulE, FIELD_NAMES, ruleForGroup, conicParams, ruleRandom, rulesFor, DEPTH_NAMES,
  POLYHEDRA, GRAPH_SYSTEMS, countGraphVoxels, countPolyhedronVoxels,
  classifyCPU, solidExtentCPU, solidTails, voxelCount, enumerateVoxels,
  compileRuleBricks, compileGraphBricks, BRICK_WORDS, BRICK_NEXT_WORDS,
  encodeStack, decodeStack, encodeOBJ, encodeGLB, GLB_FORMS,
} = core;

const sideOf = L => RADIX ** L;
const stackOf = (m, L) => { const st = new Uint32Array(2 * MAXL); for (let l = 0; l < L; l++){ st[2*l] = m[0]; st[2*l+1] = m[1]; } return st; };
const allPass = () => new Uint32Array(2 * MAXL).fill(0xffffffff);
function countCPU(S, cfg){
  let n = 0;
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++)
    if (classifyCPU([x, y, z], S, cfg) === 0) n++;
  return n;
}
function rng(seed){
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const randomMask = r => [Math.floor(r() * 2 ** 32) >>> 0, Math.floor(r() * 2 ** 32) >>> 0];

/* ---- addressing ---------------------------------------------------------- */

test('digits are a bijection, and Morton octant-major', () => {
  const seen = new Set();
  for (let qz = 0; qz < 4; qz++) for (let qy = 0; qy < 4; qy++) for (let qx = 0; qx < 4; qx++){
    const d = digitOf(qx, qy, qz);
    assert.ok(d >= 0 && d < DIGITS);
    seen.add(d);
    assert.deepEqual(DIGIT_Q[d], [qx, qy, qz]);
    assert.equal(digitOfCentre(centreOf(d)), d);
    // byte k of a mask = coarse octant k: d >> 3 is the coarse octant
    assert.equal(d >> 3, (qx >> 1) | ((qy >> 1) << 1) | ((qz >> 1) << 2));
    assert.equal(d & 7, (qx & 1) | ((qy & 1) << 1) | ((qz & 1) << 2));
  }
  assert.equal(seen.size, 64);
  for (let d = 0; d < DIGITS; d++) for (const e of centreOf(d)) assert.ok([-3, -1, 1, 3].includes(e));
});

test('64-bit masks survive bits 31 and 63, hex, and permalinks', () => {
  const m = maskSet(maskSet(maskSet([0, 0], 31), 63), 0);
  assert.deepEqual(m, [0x80000001, 0x80000000]);
  assert.equal(popcount(m), 3);
  assert.equal(popcount(MASK_FULL), 64);
  assert.ok(maskEq(maskFromHex(maskHex(m)), m));
  assert.equal(maskHex(m), '8000000080000001');
  const r = rng(7);
  for (let i = 0; i < 50; i++){
    const L = 1 + (i % MAXL), st = new Uint32Array(2 * MAXL);
    for (let l = 0; l < L; l++){ const x = randomMask(r); st[2*l] = x[0]; st[2*l+1] = x[1]; }
    const back = decodeStack(encodeStack(st, L));
    assert.equal(back.L, L);
    assert.deepEqual([...back.rules], [...st]);
  }
  assert.deepEqual(decodeStack('6.ak8r.ak8r.ak8r.ak8r.ak8r.ak8r'), { legacy: true }, 'a v3 link is recognised');
  assert.equal(decodeStack('r4.2.00000000000000ff'), null, 'wrong level count');
  assert.equal(decodeStack('r4.1.xyz'), null, 'not hex');
});

/* ---- shells, Td, the group action ---------------------------------------- */

test('shells are the four Oh orbits, 8/24/24/8, and all 15 subsets are Oh-invariant', () => {
  const sizes = [0, 0, 0, 0];
  for (let d = 0; d < DIGITS; d++) sizes[SHELL_OF[d]]++;
  assert.deepEqual(sizes, [8, 24, 24, 8]);
  assert.deepEqual(SHELL_SIZES, sizes);
  for (let sub = 1; sub < 16; sub++){
    const m = ruleFromShells(sub);
    assert.equal(stabOrder(m), 48, `subset ${sub}`);
    assert.equal(popcount(m), [0, 1, 2, 3].reduce((k, i) => k + ((sub >> i & 1) ? sizes[i] : 0), 0));
  }
});

test('transformRule is a group action: bijective, and composes like mulE', () => {
  const r = rng(11);
  for (let i = 0; i < 40; i++){
    const m = randomMask(r), a = Math.floor(r() * 48), b = Math.floor(r() * 48);
    assert.equal(popcount(transformRule(m, a)), popcount(m));
    assert.ok(maskEq(transformRule(transformRule(m, a), b), transformRule(m, mulE(b, a))));
  }
  assert.ok(maskEq(transformRule([0x12345678, 0x9abcdef0], 0), [0x12345678, 0x9abcdef0]), 'identity');
});

test('Td splits every shell: 120 chiral pairs exist; the axis carries 8, each with stabiliser 24', t => {
  const orbs = tdOrbits();
  assert.deepEqual(orbs.map(o => o.length).sort((a, b) => a - b), [4, 4, 4, 4, 12, 12, 12, 12]);
  let exact = 0;
  for (let s = 0; s < 256; s++){
    const m = [0, 0];
    orbs.forEach((o, i) => { if ((s >> i) & 1) for (const d of o) maskSet(m, d); });
    if (stabOrder(m) === 24) exact++;
  }
  assert.equal(exact, 240);
  assert.equal(TD_RULES.length, 8);
  const tdEls = new Set(TD.els);
  for (const row of TD_RULES){
    assert.equal(stabOrder(row.base), 24);
    for (let e = 0; e < 48; e++)
      assert.equal(maskEq(transformRule(row.base, e), row.base), tdEls.has(e), 'stabiliser is exactly Td');
  }
  assert.equal(new Set(TD_RULES.map(r => maskHex(r.base))).size, 8, 'distinct rows');
  t.diagnostic(`Td rows k = ${TD_RULES.map(r => r.k).join(', ')}`);
});

test('the Sierpinski tetrahedron is tetrahedral at both binary levels: corners + half of F', () => {
  // octant o is in the x*y*z < 0 tetrahedron when an odd number of its bits are 0 (negative halves)
  const inTet = o => ((3 - pop3(o)) & 1) === 1, pop3 = o => (o & 1) + ((o >> 1) & 1) + ((o >> 2) & 1);
  const m = [0, 0];
  for (let d = 0; d < DIGITS; d++) if (inTet(d >> 3) && inTet(d & 7)) maskSet(m, d);
  assert.equal(maskHex(m), '0069690069000069', 'Morton: octants 0,3,5,6 each holding children 0,3,5,6');
  assert.equal(popcount(m), 16);                          // dim log 16 / log 4 = 2
  assert.equal(stabOrder(m), 24);
  const perShell = [0, 0, 0, 0];
  for (let d = 0; d < DIGITS; d++) if (maskHas(m, d)) perShell[SHELL_OF[d]]++;
  assert.deepEqual(perShell, [0, 12, 0, 4], 'one F half and one corner tetrahedron; not on the Td axis');
});

test('symmetry-group rules are invariant under the (g48-conjugated) group', () => {
  const inv = e => { for (let x = 0; x < 48; x++) if (mulE(x, e) === 0) return x; return -1; };
  for (const g48 of [0, 13, 47]) for (let gi = 0; gi < GROUPS.length; gi++)
    for (let f = 0; f < FIELD_NAMES.length; f++) for (const density of [0.22, 0.55]){
      const m = ruleForGroup(gi, f, 42, density, g48, conicParams(42));
      assert.ok(popcount(m) > 0);
      // the rule is fold_G(g48 . v), so it is invariant under g48^-1 G g48
      for (const h of GROUPS[gi].els){
        const conj = mulE(inv(g48), mulE(h, g48));
        assert.ok(maskEq(transformRule(m, conj), m), `${GROUPS[gi].name} field ${FIELD_NAMES[f]} g48 ${g48}`);
      }
    }
});

/* ---- rule stacks ----------------------------------------------------------- */

test('rule stacks: classifyCPU counts = product of popcounts = enumerateVoxels', () => {
  const r = rng(3);
  const bases = [ruleFromShells(15), ruleFromShells(6), TD_RULES[3].base, randomMask(r), ruleRandom(42, 0, 28),
                 ruleForGroup(4, 2, 42, 0.44, 0, conicParams(42))];
  for (const base of bases) for (let dm = 0; dm < DEPTH_NAMES.length; dm++) for (const L of [1, 2, 3]){
    if (L === 3 && dm > 1) continue;                      // 262K cells each; two modes are enough at L=3
    const st = rulesFor(base, dm, L, 13, 42), S = sideOf(L);
    const expect = voxelCount(st, L);
    assert.equal(expect, popcount(base) ** L, 'depth modes permute digits, so k^L');
    assert.equal(countCPU(S, { rules: st, levels: L }), expect, `${maskHex(base)} ${DEPTH_NAMES[dm]} L=${L}`);
    const E = enumerateVoxels(st, L, 1e6);
    assert.equal(E.xyz.length / 3, expect);
    for (let i = 0; i < E.xyz.length; i += 3 * 97)         // every 97th voxel classifies as occupied
      assert.equal(classifyCPU([E.xyz[i], E.xyz[i+1], E.xyz[i+2]], S, { rules: st, levels: L }), 0);
  }
});

test('OBJ export: every vertex carries the gamut colour of its position', () => {
  // The page colours by colorize(W) = W/2 + 1/2 (GLSL_SHADE). The export must
  // write that colour on each vertex ("v x y z r g b"); until 2026-12-15 it
  // wrote positions only. Checked from the text alone: six numbers a vertex,
  // rgb from xyz by this test's own arithmetic, and the faces still counted.
  const r = rng(11);
  for (const [base, L] of [[MASK_FULL, 1], [ruleFromShells(6), 2], [randomMask(r), 2]]){
    const st = stackOf(base, L), S = sideOf(L);
    const res = encodeOBJ(st, L, ['# test'], 1e6);
    const vs = res.text.split('\n').filter(l => l.startsWith('v '));
    assert.equal(vs.length, 4 * res.quads, 'four vertices a quad');
    for (const l of vs){
      const n = l.slice(2).trim().split(/\s+/).map(Number);
      assert.equal(n.length, 6, `six numbers a vertex: ${l}`);
      for (let a = 0; a < 3; a++){
        assert.ok(n[a] >= -1 && n[a] <= 1, l);
        assert.ok(Math.abs(n[a + 3] - (n[a] + 1) / 2) <= 1e-5, `gamut colour on ${l}`);
      }
    }
    if (L === 1 && base === MASK_FULL) assert.equal(res.quads, 6 * S * S, 'a solid cube shows 6 S^2 faces');
  }
});

/* ---- the .glb export (2026-12-15, docs/tower-glb-log.md) ----------------
   Read with a reader of this file's own, and held to things that don't go
   through encodeGLB or exposedFaces: the faces a brute force over
   classifyCPU finds (occupied behind, empty or outside in front), each
   triangle's winding against its face's outward axis, the gamut by this
   file's own sRGB curve (float32: MeshLab misreads integer colours), and glTF's rules (4-byte alignment, uint16
   indices only below 65535). Then mutants of the page's text, sliced in
   memory, which must each fail. */
function readGlb(bytes){
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(dv.getUint32(0, true), 0x46546c67, 'magic glTF');
  assert.equal(dv.getUint32(4, true), 2, 'version 2');
  assert.equal(dv.getUint32(8, true), bytes.length, 'header length is the file');
  const jl = dv.getUint32(12, true);
  assert.equal(dv.getUint32(16, true), 0x4e4f534a, 'JSON chunk first');
  assert.equal(jl % 4, 0);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jl)));
  const bl = dv.getUint32(20 + jl, true);
  assert.equal(dv.getUint32(24 + jl, true), 0x004e4942, 'BIN chunk second');
  assert.equal(28 + jl + bl, bytes.length, 'two chunks and nothing after');
  assert.equal(json.buffers[0].byteLength, bl);
  const bin = bytes.slice(28 + jl, 28 + jl + bl);
  const TYPES = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const WIDTH = { SCALAR: 1, VEC3: 3, VEC4: 4 };
  const read = k => {
    const a = json.accessors[k], v = json.bufferViews[a.bufferView], T = TYPES[a.componentType];
    assert.ok(T, `component type ${a.componentType}`);
    assert.equal(v.byteOffset % 4, 0, 'views 4-byte aligned');
    assert.equal(v.byteLength, a.count * WIDTH[a.type] * T.BYTES_PER_ELEMENT, 'a view holds its accessor exactly');
    assert.ok(v.byteOffset + v.byteLength <= bl);
    return new T(bin.buffer, v.byteOffset, a.count * WIDTH[a.type]);
  };
  return { json, read };
}
const linearOf = c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const firstDiff = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return `${i}: ${a[i]} vs ${b[i]}`; return null; };
// Faces as "x,y,z,axis,sign" of the cell behind them, by classifyCPU alone.
function facesByBrute(st, L){
  const S = sideOf(L), cfg = { rules: st, levels: L }, out = [];
  const full = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < S && y < S && z < S && classifyCPU([x, y, z], S, cfg) === 0;
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++){
    if (!full(x, y, z)) continue;
    for (let a = 0; a < 3; a++) for (const sg of [1, -1]){
      const n = [x, y, z]; n[a] += sg;
      if (!full(...n)) out.push(`${x},${y},${z},${a},${sg}`);
    }
  }
  return out.sort();
}
function checkGlb(C, st, L, normals, expect){
  const S = sideOf(L), res = C.encodeGLB(st, L, { normals, name: 'tower', extras: { levels: L } });
  const { json, read } = readGlb(res.bytes);
  const prim = json.meshes[0].primitives[0], node = json.nodes[0];
  assert.equal(prim.mode, 4);
  assert.deepEqual(node.scale, [2 / S, 2 / S, 2 / S]);
  assert.deepEqual(node.translation, [-1, -1, -1], 'the tower in [-1,1], as the OBJ');
  assert.equal(node.extras.levels, L);
  assert.equal(json.materials[0].pbrMetallicRoughness.metallicFactor, 0, 'not metallic, or the colours draw black');
  assert.equal('NORMAL' in prim.attributes, normals);
  const P = read(prim.attributes.POSITION), Cl = read(prim.attributes.COLOR_0), I = read(prim.indices);
  const N = normals ? read(prim.attributes.NORMAL) : null, nv = P.length / 3;
  assert.equal(nv, res.vertices);
  const pa = json.accessors[prim.attributes.POSITION], ca = json.accessors[prim.attributes.COLOR_0];
  // float: MeshLab scales a float colour by 255 and copies an integer one unscaled (§5)
  assert.equal(ca.type, 'VEC3'); assert.equal(ca.componentType, 5126);
  for (let a = 0; a < 3; a++){
    let lo = Infinity, hi = -Infinity;
    for (let v = 0; v < nv; v++){ lo = Math.min(lo, P[3*v + a]); hi = Math.max(hi, P[3*v + a]); }
    assert.equal(pa.min[a], lo); assert.equal(pa.max[a], hi);
  }
  // indices: in range, uint16 exactly while every index fits below 65535
  assert.equal(I instanceof Uint16Array, nv <= 65535, `index width at ${nv} vertices`);
  for (const i of I) assert.ok(i < nv);
  // vertices: integers on the grid, the gamut colour, written once per corner (and direction)
  const seen = new Set();
  for (let v = 0; v < nv; v++){
    const k = [P[3*v], P[3*v+1], P[3*v+2]];
    for (let a = 0; a < 3; a++){
      assert.ok(Number.isInteger(k[a]) && k[a] >= 0 && k[a] <= S);
      assert.equal(Cl[3*v + a], Math.fround(linearOf(k[a] / S)), 'gamut, linear');
    }
    const key = k.join() + (normals ? '|' + [N[3*v], N[3*v+1], N[3*v+2]].join() : '');
    assert.ok(!seen.has(key), `vertex ${key} written twice`);
    seen.add(key);
  }
  // triangles: wound outward, two to a unit face, faces as the brute force has them
  const tri = new Map();
  for (let t = 0; t < I.length; t += 3){
    const p = [0, 1, 2].map(j => [P[3*I[t+j]], P[3*I[t+j]+1], P[3*I[t+j]+2]]);
    const e1 = p[1].map((x, a) => x - p[0][a]), e2 = p[2].map((x, a) => x - p[0][a]);
    const cr = [e1[1]*e2[2] - e1[2]*e2[1], e1[2]*e2[0] - e1[0]*e2[2], e1[0]*e2[1] - e1[1]*e2[0]];
    const a = cr.findIndex(c => c !== 0);
    assert.ok(a >= 0 && cr.filter(c => c !== 0).length === 1 && Math.abs(cr[a]) === 1, `triangle ${t / 3} is half a unit face`);
    const sg = Math.sign(cr[a]);
    if (normals) for (let j = 0; j < 3; j++)
      for (let b = 0; b < 3; b++) assert.equal(N[3*I[t+j] + b], b === a ? sg : 0, 'NORMAL is the winding\'s');
    const cell = [0, 1, 2].map(b => b === a ? p[0][a] - (sg > 0 ? 1 : 0) : Math.floor((p[0][b] + p[1][b] + p[2][b]) / 3));
    const key = `${cell.join()},${a},${sg}`;
    tri.set(key, (tri.get(key) || 0) + 1);
  }
  for (const [k, n] of tri) assert.equal(n, 2, `face ${k} has ${n} triangles`);
  const got = [...tri.keys()].sort();
  assert.equal(firstDiff(got, expect), null, 'faces against classifyCPU');
  assert.equal(res.quads, expect.length);
  return res;
}
const GLB_STACKS = [[decodeStack('r4.2.015636781e6c6a80.015636781e6c6a80'), 'S6:diag-6 L2'],
                    [{ rules: stackOf(MASK_FULL, 1), L: 1 }, 'solid L1'],
                    [{ rules: stackOf(ruleFromShells(6), 2), L: 2 }, 'shells 6 L2'],
                    [{ rules: stackOf(randomMask(rng(5)), 2), L: 2 }, 'random L2']];

test('GLB export: faces, winding, normals, gamut and sharing, read back by a reader of our own', t => {
  for (const [{ rules, L }, label] of GLB_STACKS){
    const expect = facesByBrute(rules, L);
    const a = checkGlb(core, rules, L, true, expect), b = checkGlb(core, rules, L, false, expect);
    assert.ok(b.vertices < a.vertices && b.bytes.length < a.bytes.length, `${label}: smallest is smaller`);
    t.diagnostic(`${label}: ${a.quads} quads, ${GLB_FORMS[0]} ${a.vertices} vertices ${a.bytes.length} B, ${GLB_FORMS[1]} ${b.vertices} vertices ${b.bytes.length} B`);
  }
  // L3 (S = 64): the shared form passes 65,535 vertices, so uint32 indices; the smallest stays uint16
  const { rules, L } = decodeStack('r4.3.015636781e6c6a80.015636781e6c6a80.015636781e6c6a80');
  const expect = facesByBrute(rules, L);
  assert.ok(checkGlb(core, rules, L, true, expect).vertices > 65535);
  assert.ok(checkGlb(core, rules, L, false, expect).vertices <= 65535);
  assert.equal(encodeGLB(rules, L, { cap: 100 }), null, 'the cap refuses');
  assert.equal(encodeGLB(stackOf([0, 0], 1), 1, {}).quads, 0, 'an empty tower has no file');
});

test('GLB export: mutants of the page\'s text each fail', () => {
  const html = readFileSync(PAGE, 'utf8');
  const MUTANTS = [
    ['winding', 'idx.set([a, b, c, a, c, d], 6 * q);', 'idx.set([a, c, b, a, d, c], 6 * q);'],
    ['colour not linear', '(_, p) => srgbToLinear(p / S))', '(_, p) => p / S)'],
    ['corners shared across directions', '(normals ? 6 : 1) + (normals ? fi : 0)', '(normals ? 6 : 1) + 0'],
    ['a face hidden by the wrong neighbour', 'occ.has(nx + S * (ny + S * nz)));', 'occ.has(nx + S * (ny + S * ny)));'],
    ['translation', 'translation: [-1, -1, -1],', 'translation: [-1, -1, 1],'],
    ['accessor max', 'if (p > hi[a]) hi[a] = p;', 'if (p > hi[a]) hi[a] = p + 1;'],
    ['index width', 'const wide = nv > 65535,', 'const wide = nv > 65535 * 4,'],
    ['metallic', 'metallicFactor: 0, roughnessFactor: 1 } }],\n    buffers', 'metallicFactor: 1, roughnessFactor: 1 } }],\n    buffers'],
  ];
  const L3 = decodeStack('r4.3.015636781e6c6a80.015636781e6c6a80.015636781e6c6a80');
  const cases = [...GLB_STACKS.map(([st]) => st), L3].map(st => ({ ...st, expect: facesByBrute(st.rules, st.L) }));
  for (const [name, from, to] of MUTANTS){
    assert.equal(html.split(from).length, 2, `mutant "${name}": its text must occur exactly once`);
    const M = sliceCore(html.replace(from, to), `mutant ${name}`);
    assert.throws(() => { for (const c of cases) for (const nm of [true, false]) checkGlb(M, c.rules, c.L, nm, c.expect); },
                  undefined, `mutant "${name}" survived`);
  }
});

/* ---- graph-directed ---------------------------------------------------------- */

test('graph systems: classifyCPU counts = countGraphVoxels; lambda matches growth', t => {
  for (const g of GRAPH_SYSTEMS){
    for (const L of [1, 2, 3])
      assert.equal(countCPU(sideOf(L), { rules: allPass(), levels: L, graph: g.states }), countGraphVoxels(g.states, L), `${g.label} L=${L}`);
    // two-step growth ratio converges to lambda^2 even for the periodic row
    const growth = Math.sqrt(countGraphVoxels(g.states, 8) / countGraphVoxels(g.states, 6));
    assert.ok(Math.abs(growth - g.lam) / g.lam < 0.01, `${g.label}: lambda ${g.lam} vs growth ${growth}`);
  }
  t.diagnostic(GRAPH_SYSTEMS.map(g => `${g.label} λ=${g.lam.toFixed(4)} dim=${g.dim.toFixed(5)} (base 3: λ=${g.lam3})`).join('; '));
});

test('the ··EV/OFEV graph system is not a product set (v3\'s 23.7123 claim, radix 4)', t => {
  const g = GRAPH_SYSTEMS.find(x => x.label === '··EV/OFEV');
  let reach = new Set([0]), product = 1;
  for (let l = 0; l < 3; l++){
    const R = new Set(), next = new Set();
    for (const st of reach) for (let d = 0; d < DIGITS; d++)
      if (maskHas(g.states[st].keep, d)){ R.add(d); next.add(g.states[st].succ[d]); }
    product *= R.size; reach = next;
  }
  const count = countGraphVoxels(g.states, 3);
  t.diagnostic(`L=3: ${count} voxels, smallest product superset ${product}`);
  assert.equal(count, 90112);
  assert.equal(product, 131072);
});

/* ---- polyhedra --------------------------------------------------------------- */

test('polyhedra: classifyCPU = direct dyadic centre test = countPolyhedronVoxels', t => {
  const out = [];
  for (const poly of POLYHEDRA){
    for (const L of [1, 2, 3]){
      const S = sideOf(L), cfg = { rules: allPass(), levels: L, planes: poly.planes };
      let n = 0;
      for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++){
        // centres (2c + 1 - S)/S are dyadic, so this is exact in doubles
        const c = [x, y, z].map(v => (2*v + 1 - S) / S);
        const inside = poly.planes.every(([A, B, C, T]) => A*c[0] + B*c[1] + C*c[2] <= T);
        const got = classifyCPU([x, y, z], S, cfg) === 0;
        if (got !== inside) assert.fail(`${poly.name} L=${L} cell ${x},${y},${z}: classify ${got}, geometry ${inside}`);
        n += inside;
      }
      assert.equal(countPolyhedronVoxels(poly.planes, L), n, `${poly.name} L=${L}`);
      if (L === 3) out.push(`${poly.name} ${n}`);
    }
  }
  t.diagnostic(`L=3 voxels: ${out.join(', ')}`);
});

test('solidExtentCPU never claims an extent containing an empty cell', () => {
  // the exit-solid skip is only safe if every cell of the returned block is occupied
  const cases = [
    ...POLYHEDRA.slice(0, 3).map(p => ({ rules: allPass(), planes: p.planes })),
    { rules: stackOf(MASK_FULL, MAXL) },
    ...GRAPH_SYSTEMS.slice(0, 2).map(g => ({ rules: allPass(), graph: g.states })),
  ];
  for (const base of cases) for (const L of [2, 3]){
    const S = sideOf(L), cfg = { ...base, levels: L }, tails = solidTails(cfg.rules, L, cfg.graph);
    const r = rng(L);
    for (let i = 0; i < 3000; i++){
      const c = [0, 1, 2].map(() => Math.floor(r() * S));
      if (classifyCPU(c, S, cfg) !== 0) continue;
      const size = solidExtentCPU(c, S, cfg, tails), lo = c.map(v => Math.floor(v / size) * size);
      if (size === 1) continue;
      for (let k = 0; k < 64; k++){
        const p = lo.map(v => v + Math.floor(r() * size));
        assert.equal(classifyCPU(p, S, cfg), 0, `extent ${size} at ${c} holds an empty cell ${p}`);
      }
    }
  }
});

/* ---- bricks -------------------------------------------------------------------- */

/* A CPU copy of classifyBricks() from the GLSL, reading the words that
   compileRuleBricks / compileGraphBricks upload. This tests the brick
   compiler (brickIndex, the successor nibbles) without a GPU; the classify
   probe then tests the GLSL reading the same words. */
function classifyBricksCPU(c, S, L, rules, graph, compiled){
  let size = S, gs = 0;
  const bitAt = (row, b) => (compiled.bits[row * BRICK_WORDS + (b >> 5)] >>> (b & 31)) & 1;
  for (let pair = 0; pair < (L >> 1); pair++){
    const fine = size / 16, q = c.map(v => Math.floor(v / fine) % 16);
    const b = q[0] + 16*q[1] + 256*q[2];
    if (!bitAt(graph ? gs : pair, b)){
      const d = digitOf(q[0] >> 2, q[1] >> 2, q[2] >> 2);
      const keep = graph ? graph[gs].keep : stackMask(rules, 2*pair);
      return maskHas(keep, d) ? fine : fine * 4;
    }
    if (graph && 2*pair + 2 < L)
      gs = (compiled.next[gs * BRICK_NEXT_WORDS + (b >> 3)] >>> ((b & 7) * 4)) & 15;
    size = fine;
  }
  if (L & 1){
    size /= 4;
    const d = digitOf(...c.map(v => Math.floor(v / size) % 4));
    if (!maskHas(graph ? graph[gs].keep : stackMask(rules, L - 1), d)) return size;
  }
  return 0;
}

test('the compiled 16^3 bricks give exactly classifyCPU', () => {
  const r = rng(5);
  const stacks = [rulesFor(ruleRandom(42, 1, 30), 1, MAXL, 13, 42), rulesFor(TD_RULES[2].base, 3, MAXL, 0, 9),
                  rulesFor(ruleForGroup(6, 3, 42, 0.44, 13, conicParams(42)), 2, MAXL, 0, 42)];
  for (const st of stacks) for (const L of [2, 3, 4, 5]){
    const S = sideOf(L), compiled = compileRuleBricks(st, MAXL);
    for (let i = 0; i < 20000; i++){
      const c = [0, 1, 2].map(() => Math.floor(r() * S));
      assert.equal(classifyBricksCPU(c, S, L, st, null, compiled), classifyCPU(c, S, { rules: st, levels: L }));
    }
  }
  for (const g of GRAPH_SYSTEMS){
    const compiled = compileGraphBricks(g.states);
    for (const L of [2, 3, 4, 5]){
      const S = sideOf(L);
      for (let i = 0; i < 20000; i++){
        const c = [0, 1, 2].map(() => Math.floor(r() * S));
        assert.equal(classifyBricksCPU(c, S, L, null, g.states, compiled),
                     classifyCPU(c, S, { rules: allPass(), levels: L, graph: g.states }), `${g.label} L=${L}`);
      }
    }
  }
});
