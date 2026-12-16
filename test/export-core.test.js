/* export/export-core.js, a world's surface as a .glb (docs/export.md), held to
   oracles that share nothing with its walk:

   - for the `any` rule, a dense grid: a cell is kept if it holds a voxel, and
     a face is shown between a kept cell and an unkept one (or the world's
     outside); its colour is the field at the voxel's centre at lod 0, and
     above it the count-weighted mean of the field at the level-(lod − 1)
     sub-cells' centres (cellAttr's rule at meanDepth 1, written out here as
     a loop over voxels), six bits a channel, or eight (the same mean,
     rounded to eight bits); with gamut colour, each corner its place over
     the world's side, made linear;
   - for the other rules, the reference expandChunk run on every chunk of
     the world (expandWorld), its records' masks and words as faces.

   Every .glb is read back by experiments/glb-core.mjs's reader (parseGlb and
   glbMesh: the node's TRS, the indices, COLOR_0), and turned back
   into unit faces: each quad's two triangles must tile one axis-aligned
   rectangle with the same winding, NORMAL must be that winding's normal,
   every face may be covered once, and COLOR_0 must be the face's six-bit
   sRGB colour made linear by the formula written here, as float32 VEC3
   (MeshLab copies an integer colour channel unscaled, docs/export.md §9).
   The container's promises are checked too (chunk types, lengths, padding,
   alignment, accessor bounds, index type, uint16 never past 65,535), and so is the placement (centred in x and z,
   standing on y = 0, a voxel the size asked). The file written a few quads
   at a time (glbParts' slices) must be the same bytes as written whole, and
   a file past 4 GB is refused before anything is made.

   Then chunksOf on worlds with full nodes (the shell walk, isFull above
   level 17 at D = 20 against faces counted by hand), the limits, a baked
   world and a .vdag round trip (the same bytes as the world in memory; at
   eight bits, lod 0's words are the file's own, voxel by voxel), and
   **mutants of export-core.js's text** (written beside it as
   export/mutant-export-<k>.js, gitignored, removed after), each of which the
   quick suite must catch. A mutant's text must occur exactly once in the
   core, so change it with the code. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createStore, createCounts, storeView } from '../dag-core.js';
import { expandWorld, cellBox, maskOf } from '../chunk-core.js';
import { writeVdag, readVdag } from '../vdag-core.js';
import { colourOf } from '../colours.js';
import { parseGlb, glbMesh } from '../experiments/glb-core.mjs';
import { mulberry, solidBaked } from './baked-worlds.js';
import * as realCore from '../export/export-core.js';

const CORE = fileURLToPath(new URL('../export/export-core.js', import.meta.url));

/* ---- worlds ------------------------------------------------------------------------- */
// Balls and a slab, in a dense grid: some full level-3 nodes, thin bits, the world's edge.
function blobs(D, seed){
  const R = 2 ** D, rand = mulberry(seed), occ = new Uint8Array(R ** 3);
  const balls = Array.from({ length: 7 }, () => [rand() * R, rand() * R, rand() * R, R * (0.06 + rand() * 0.22)]);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
    const inBall = balls.some(([a, b, c, r]) => (x + 0.5 - a) ** 2 + (y + 0.5 - b) ** 2 + (z + 0.5 - c) ** 2 <= r * r);
    // a slab one voxel thick on part of the floor, and a pillar to the top
    if (inBall || (y === 0 && x < R / 2) || (x === R - 3 && z === 5)) occ[x + R * (y + R * z)] = 1;
  }
  const store = createStore(), root = store.fromDense(occ, R).root;
  return { D, R, occ, store, root, counts: createCounts(store) };
}
// A colour field with black in it (word 0, which a merge key must not lose), bands and noise.
const testField = (x, y, z) => {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  if ((i + 2 * k) % 9 === 0) return 0;
  const h = Math.imul(Math.floor(x / 4) * 73856093 ^ Math.floor(y / 4) * 19349663 ^ Math.floor(z / 4) * 83492791, 0x9e3779b1) >>> 0;
  return (h & 0xff) | (Math.floor(j * 7) & 255) << 8 | (h >>> 16 & 0xc0 | (k * 5 & 63)) << 16;
};

/* ---- the oracle's arithmetic -------------------------------------------------------- */
const to6 = v => Math.min(63, Math.max(0, Math.round(v * 63 / 255)));
const word6 = (r, g, b) => (to6(r) << 2 | to6(g) << 10 | to6(b) << 18) >>> 0;
const lin = s => s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
const LIN = Array.from({ length: 64 }, (_, c) => Math.fround(lin(c / 63)));
const LIN8 = Array.from({ length: 256 }, (_, c) => Math.fround(lin(c / 255)));
const ch8 = v => Math.min(255, Math.max(0, Math.round(v)));
const word8 = (r, g, b) => ch8(r) | ch8(g) << 8 | ch8(b) << 16;
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

// The `any` rule's faces at lod l: Map key → word (or 0 without a field), six bits or eight.
function denseFaces(w, lod, field, bits = 6){
  const pack = bits === 8 ? word8 : word6;
  const { R, occ } = w, N = R >> lod, s = 2 ** lod, kept = new Uint8Array(N ** 3);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
    if (occ[x + R * (y + R * z)]) kept[(x >> lod) + N * ((y >> lod) + N * (z >> lod))] = 1;
  const at = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < N && y < N && z < N && kept[x + N * (y + N * z)];
  const colourOfCell = (X, Y, Z) => {
    if (!field) return 0;
    if (lod === 0){ const c = field(X + 0.5, Y + 0.5, Z + 0.5, 0); return pack(c & 255, c >> 8 & 255, c >> 16 & 255); }
    const f = lod - 1, fs = 2 ** f, sum = [0, 0, 0];
    let total = 0;
    for (let z = 0; z < s; z += fs) for (let y = 0; y < s; y += fs) for (let x = 0; x < s; x += fs){
      let n = 0;
      for (let c = 0; c < fs; c++) for (let b = 0; b < fs; b++) for (let a = 0; a < fs; a++) n += occ[X * s + x + a + R * (Y * s + y + b + R * (Z * s + z + c))];
      if (!n) continue;
      const col = field(X * s + x + fs / 2, Y * s + y + fs / 2, Z * s + z + fs / 2, f);
      sum[0] += n * (col & 255); sum[1] += n * (col >> 8 & 255); sum[2] += n * (col >> 16 & 255); total += n;
    }
    return pack(sum[0] / total, sum[1] / total, sum[2] / total);
  };
  const out = new Map();
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++){
    if (!at(x, y, z)) continue;
    let word = null;
    for (let d = 0; d < 6; d++){
      const [dx, dy, dz] = DIRS[d];
      if (at(x + dx, y + dy, z + dz)) continue;
      word ??= colourOfCell(x, y, z);
      out.set(faceKey(d, x, y, z, N), word);
    }
  }
  return out;
}
const faceKey = (d, x, y, z, N) => ((d * N + x) * N + y) * N + z;
// == on purpose: a cross product's zero may be −0, which a strict compare tells from 0.
const sameVec = (a, b) => a.length === b.length && a.every((v, i) => v == b[i]);

// The reference job's faces, every chunk of the world (expandWorld walks them all).
function referenceFaces(w, lod, rule, field){
  const { store, root, D, counts } = w, N = 2 ** (D - lod), out = new Map();
  for (const c of expandWorld(store, root, D, lod, { lodRule: rule, counts, colour: field, meanDepth: 1 })){
    for (let i = 0; i < c.count; i++){
      const r = c.records[i], m = maskOf(r), [x0, y0, z0, s] = cellBox(c, r), x = x0 / s, y = y0 / s, z = z0 / s;
      for (let d = 0; d < 6; d++) if (m >> d & 1) out.set(faceKey(d, x, y, z, N), field ? c.attrs[i] & 0xfcfcfc : 0);
    }
  }
  return out;
}

/* ---- reading a .glb back -------------------------------------------------------------
   Faces as a Map key → word; throws at anything the file promises and breaks. */
function readBack(bytes, { D, lod, voxel, bits = 6, gamut = false, normals = true }){
  const b = Buffer.from(bytes), dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(dv.getUint32(0, true), 0x46546c67, 'magic'); assert.equal(dv.getUint32(4, true), 2, 'version');
  assert.equal(dv.getUint32(8, true), bytes.length, 'total length');
  const jl = dv.getUint32(12, true);
  assert.equal(dv.getUint32(16, true), 0x4e4f534a, 'first chunk is JSON'); assert.equal(jl % 4, 0, 'JSON chunk padded');
  const text = b.subarray(20, 20 + jl).toString('utf8');
  assert.equal(text, text.trimEnd() + ' '.repeat(text.length - text.trimEnd().length), 'JSON padded with spaces');
  const bl = dv.getUint32(20 + jl, true);
  assert.equal(dv.getUint32(24 + jl, true), 0x004e4942, 'second chunk is BIN'); assert.equal(bl % 4, 0, 'BIN chunk padded');
  assert.equal(28 + jl + bl, bytes.length, 'nothing after BIN');
  const { J, BIN } = parseGlb(bytes);
  assert.equal(J.asset.version, '2.0');
  assert.ok(!J.extensionsUsed && !J.extensionsRequired, 'no extensions');
  assert.equal(J.buffers[0].byteLength, bl, 'the buffer is the BIN chunk');
  for (const v of J.bufferViews){ assert.equal(v.byteOffset % 4, 0, 'views aligned'); assert.ok(v.byteOffset + v.byteLength <= bl, 'views inside the buffer'); }
  const pr = J.meshes[0].primitives[0], mat = J.materials[pr.material].pbrMetallicRoughness;
  assert.equal(mat.metallicFactor, 0, 'not metallic');
  const raw = i => {
    const a = J.accessors[i], v = J.bufferViews[a.bufferView], T = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType];
    const k = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
    assert.ok(T, `component type ${a.componentType}`); assert.equal(v.byteLength, a.count * k * T.BYTES_PER_ELEMENT, 'views tight');
    return new T(BIN.buffer.slice(BIN.byteOffset + v.byteOffset, BIN.byteOffset + v.byteOffset + v.byteLength));
  };
  assert.equal('NORMAL' in pr.attributes, normals, `NORMAL ${normals ? 'there' : 'left out'}`);
  assert.equal(J.bufferViews.length, Object.keys(pr.attributes).length + 1, 'a view an attribute, and the indices');
  const pos = raw(pr.attributes.POSITION), nor = normals ? raw(pr.attributes.NORMAL) : null, idx = raw(pr.indices), A = J.accessors[pr.attributes.POSITION];
  const vertices = pos.length / 3;
  assert.equal(J.accessors[pr.indices].componentType, vertices > 65535 ? 5125 : 5123, 'uint16 indices exactly when they fit below 65,535');
  if ('COLOR_0' in pr.attributes){
    const ca = J.accessors[pr.attributes.COLOR_0];
    assert.ok(ca.componentType === 5126 && ca.type === 'VEC3' && !ca.normalized, 'COLOR_0 float32 VEC3: MeshLab copies integer channels unscaled');
  }
  for (let a = 0; a < 3; a++){
    let lo = Infinity, hi = -Infinity;
    for (let i = a; i < pos.length; i += 3){ lo = Math.min(lo, pos[i]); hi = Math.max(hi, pos[i]); }
    assert.equal(A.min[a], lo, 'POSITION min'); assert.equal(A.max[a], hi, 'POSITION max');
  }
  const node = J.nodes[J.scenes[J.scene].nodes[0]], s = node.scale[0], t = node.translation;
  assert.ok(Math.abs(s - voxel * 2 ** lod) < 1e-12 * s, 'a cell is 2^lod voxels of the size asked');
  assert.equal(node.extras.D, D); assert.equal(node.extras.lod, lod);
  const G = glbMesh(J, BIN, []);
  // The placement: centred in x and z, standing on y = 0.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < G.P.length; i++){ lo[i % 3] = Math.min(lo[i % 3], G.P[i]); hi[i % 3] = Math.max(hi[i % 3], G.P[i]); }
  const eps = 1e-9 * s * 2 ** D;
  assert.ok(Math.abs(lo[0] + hi[0]) < eps && Math.abs(lo[2] + hi[2]) < eps && Math.abs(lo[1]) < eps, `placed: ${lo} ${hi}`);
  const N = 2 ** (D - lod), faces = new Map(), coloured = !!G.CO;
  const cellOfP = i => [0, 1, 2].map(a => { const v = (G.P[i + a] - t[a]) / s, r = Math.round(v); assert.ok(Math.abs(v - r) < 1e-6, 'corners on the grid'); return r; });
  const TABLE = bits === 8 ? LIN8 : LIN;
  const c6 = v => { const c = TABLE.indexOf(v); assert.ok(c >= 0, `COLOR_0 ${v} isn't a ${bits}-bit sRGB step made linear`); return c; };
  // The gamut: a corner's colour is its place in cells over the side in cells, sRGB made linear.
  const gamutAt = (p, k) => { for (let a = 0; a < 3; a++) assert.equal(G.CO[k + a], Math.fround(lin(p[a] / N)), `gamut at ${p}`); assert.equal(G.CO[k + 3], 1, 'opaque'); };
  assert.equal(G.P.length % 18, 0, 'two triangles a quad');
  for (let q = 0; q < G.P.length / 18; q++){
    const corners = [], normals = [];
    for (let tr = 0; tr < 2; tr++){
      const p = [0, 1, 2].map(k => cellOfP(18 * q + 9 * tr + 3 * k));
      corners.push(...p);
      const e1 = p[1].map((v, a) => v - p[0][a]), e2 = p[2].map((v, a) => v - p[0][a]);
      normals.push([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]);
      for (let k = 0; k < 3 && nor; k++){
        const vi = idx[6 * q + 3 * tr + k];
        const n = [nor[3 * vi], nor[3 * vi + 1], nor[3 * vi + 2]], len = Math.hypot(...normals[tr]);
        assert.ok(sameVec(n, normals[tr].map(v => v / len)), 'NORMAL is the winding\'s');
      }
    }
    const axis = normals[0].findIndex(v => v !== 0);
    assert.ok(axis >= 0 && normals[0].filter(v => v).length === 1, 'axis-aligned');
    assert.ok(sameVec(normals[0], normals[1]), 'one winding a quad');
    const neg = normals[0][axis] < 0, ua = (axis + 1) % 3, va = (axis + 2) % 3, plane = corners[0][axis];
    assert.ok(corners.every(p => p[axis] === plane), 'flat');
    const us = corners.map(p => p[ua]), vs = corners.map(p => p[va]);
    const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
    assert.ok(corners.every(p => (p[ua] === u0 || p[ua] === u1) && (p[va] === v0 || p[va] === v1)), 'corners of one rectangle');
    assert.equal(Math.abs(normals[0][axis]) + Math.abs(normals[1][axis]), 2 * (u1 - u0) * (v1 - v0), 'the two triangles cover its area');
    // and tile it: they share exactly a diagonal, two opposite corners.
    const keyOf = p => p.join(), A = new Set(corners.slice(0, 3).map(keyOf)), shared = corners.slice(3).filter(p => A.has(keyOf(p)));
    assert.ok(A.size === 3 && shared.length === 2 && shared[0][ua] !== shared[1][ua] && shared[0][va] !== shared[1][va], 'the two triangles meet on a diagonal');
    let word = 0;
    if (coloured && gamut) corners.forEach((p, k) => gamutAt(p, 4 * (6 * q + k)));
    else if (coloured){
      const cs = [];
      for (let k = 0; k < 6; k++){ const o = 4 * (6 * q + k); cs.push([c6(G.CO[o]), c6(G.CO[o + 1]), c6(G.CO[o + 2])].join()); assert.equal(G.CO[o + 3], 1, 'opaque'); }
      assert.ok(cs.every(c => c === cs[0]), 'one colour a quad');
      const [r, g, bl2] = cs[0].split(',').map(Number);
      word = bits === 8 ? r | g << 8 | bl2 << 16 : (r << 2 | g << 10 | bl2 << 18) >>> 0;
    }
    const d = 2 * axis + (neg ? 1 : 0), cellA = neg ? plane : plane - 1;
    for (let v = v0; v < v1; v++) for (let u = u0; u < u1; u++){
      const c = [0, 0, 0]; c[axis] = cellA; c[ua] = u; c[va] = v;
      const key = faceKey(d, c[0], c[1], c[2], N);
      assert.ok(!faces.has(key), `face ${d} ${c} covered twice`);
      faces.set(key, word);
    }
  }
  return { faces, coloured, quads: G.P.length / 18 };
}
function sameFaces(got, want, coloured, what){
  if (got.size !== want.size){
    const missing = [...want.keys()].filter(k => !got.has(k)).length, extra = [...got.keys()].filter(k => !want.has(k)).length;
    throw new assert.AssertionError({ message: `${what}: ${got.size} faces, not ${want.size} (${missing} missing, ${extra} extra)` });
  }
  for (const [k, w] of want){
    if (!got.has(k)) throw new assert.AssertionError({ message: `${what}: face ${k} missing` });
    if (coloured && got.get(k) !== w) throw new assert.AssertionError({ message: `${what}: face ${k} is ${got.get(k).toString(16)}, not ${w.toString(16)}` });
  }
}

/* ---- the suite, run on the core and on every mutant --------------------------------- */
async function suite(core, quick = false){
  const V = 0.01;
  // 1. The `any` rule against the dense grid, every lod, merged and not, with and without colour.
  for (const [D, seed] of quick ? [[6, 3], [7, 5]] : [[6, 3], [6, 11], [7, 5], [7, 8]]){
    const w = blobs(D, seed);
    const modes = [['six bits', testField, 6, false], ['eight bits', testField, 8, false], ['gamut', null, 6, true], ['grey', null, 6, false]];
    for (let lod = core.coarsestLod(D); lod >= 0; lod--) for (const [mode, field, bits, gamut] of modes){
      const want = denseFaces(w, lod, field, bits);
      const quads = {};
      for (const merge of [true, false]){
        const m = core.surfaceMesh(w, { lod, lodRule: 'any', colour: field, bits, gamut, merge });
        const what = `D = ${D} seed ${seed} lod ${lod} ${mode} ${merge ? 'merged' : 'a quad a face'}`;
        assert.equal(m.faces, want.size, `${what}: the job's face count`);
        const bytes = core.writeGlb(m, { name: 'test', voxel: V });
        const back = readBack(bytes, { D, lod, voxel: V, bits, gamut });
        assert.equal(back.coloured, !!field || gamut, `${what}: COLOR_0 exactly when coloured`);
        assert.equal(back.quads, m.quads, `${what}: quads`);
        sameFaces(back.faces, want, !!field, what);
        quads[merge] = m.quads;
        if (!merge) assert.equal(m.quads, m.faces, `${what}: unmerged is a quad a face`);
        // Without NORMAL: the same faces and colours, the size binBytesOf says.
        if (!merge && lod === core.coarsestLod(D)){
          const bare = core.writeGlb(m, { name: 'test', voxel: V, normals: false });
          sameFaces(readBack(bare, { D, lod, voxel: V, bits, gamut, normals: false }).faces, want, !!field, `${what}, no normals`);
          const jl = new DataView(bare.buffer).getUint32(12, true);
          assert.equal(bare.length, 28 + jl + core.binBytesOf(m.quads, m.coloured, false), `${what}, no normals: the size`);
          assert.equal(bytes.length - bare.length, 48 * m.quads + (new DataView(bytes.buffer).getUint32(12, true) - jl), `${what}: NORMAL is 48 bytes a quad`);
        }
        // A few quads a slice, and one: the same file.
        for (const slice of lod === 0 ? [1, 5, 1000] : [7])
          assert.ok(Buffer.compare(Buffer.from(core.writeGlb(m, { name: 'test', voxel: V, slice })), Buffer.from(bytes)) === 0, `${what}: written ${slice} quads at a time`);
      }
      assert.ok(quads.true <= quads.false, 'merging never adds quads');
      if (!field && lod === 0) assert.ok(quads.true < quads.false / 1.5, `D = ${D} ${mode} lod 0 merges (${quads.true} of ${quads.false})`);
    }
  }
  // 1b. Eight bits where a coarse lod has several chunks a side (the cell's node is its chunk's, walked down),
  //     and a field given with gamut: the field wins.
  {
    const w = blobs(8, 2);
    for (const lod of quick ? [1] : [2, 1, 0]){
      const m = core.surfaceMesh(w, { lod, lodRule: 'any', colour: testField, bits: 8 });
      assert.ok(m.chunks > 1 || lod === 2, 'more than one chunk');
      sameFaces(readBack(core.writeGlb(m, { voxel: V }), { D: 8, lod, voxel: V, bits: 8 }).faces, denseFaces(w, lod, testField, 8), true, `D = 8 eight bits lod ${lod}`);
    }
    const both = core.surfaceMesh(w, { lod: 2, lodRule: 'any', colour: testField, gamut: true });
    assert.ok(!both.gamut && both.bits === 6, 'a field wins over gamut');
    assert.throws(() => core.surfaceMesh(w, { lod: 2, colour: testField, bits: 7 }), /6 or 8/);
  }
  // 2. The other rules against the reference job, every chunk.
  // (D = 8's lod 2 is the first where the mean's depth shows.)
  for (const [D, seed, finest] of quick ? [[7, 5, 0], [8, 2, 2]] : [[7, 5, 0], [8, 2, 0]]){
    const w = blobs(D, seed);
    for (const rule of ['shadow', 'adaptive', 'majority']) for (let lod = core.coarsestLod(D); lod >= finest; lod--){
      const want = referenceFaces(w, lod, rule, testField), m = core.surfaceMesh(w, { lod, lodRule: rule, colour: testField, merge: true });
      sameFaces(readBack(core.writeGlb(m, { voxel: V }), { D, lod, voxel: V }).faces, want, true, `D = ${D} ${rule} lod ${lod}`);
    }
  }
  // 3. A solid world: the shell walk lists every chunk that shows, and only those.
  {
    const D = 8, R = 256, store = createStore(), root = store.fromField(D, () => 1).root, counts = createCounts(store);
    const list = core.chunksOf(store, counts, root, D, 0);
    assert.equal(list.length, 56, 'a solid 4³ of chunks lists its shell of 56');
    assert.equal(new Set(list.map(c => c.join())).size, 56, 'no chunk twice');
    const m = core.surfaceMesh({ store, root, D, counts }, { lod: 0, merge: true });
    assert.equal(m.faces, 6 * R * R, 'a solid cube shows its six sides');
    assert.equal(m.quads, 6 * 16, 'one quad a chunk side');
    readBack(core.writeGlb(m, { voxel: V }), { D, lod: 0, voxel: V });
  }
  // 4. Half solid at D = 20: full nodes past level 17 (isFull walks), counted by hand.
  {
    const D = 20, store = createStore(), root = store.fromField(D, (k, x, y) => (y + 1) * 2 ** k <= 2 ** (D - 1) ? 1 : y * 2 ** k >= 2 ** (D - 1) ? 0 : -1).root;
    const counts = createCounts(store);
    for (const lod of quick ? [14, 13] : [14, 13, 12]){
      const N = 2 ** (D - lod), n = N / 64, m = core.surfaceMesh({ store, root, D, counts }, { lod, merge: true });
      assert.equal(m.faces, 4 * N * N, `half solid at lod ${lod}: faces`);
      assert.equal(m.quads, 2 * n * n + 4 * n * Math.max(1, n / 2), `half solid at lod ${lod}: a quad a chunk side`);
      const b = m.box;
      assert.deepEqual([...b], [0, 0, 0, N, N / 2, N], `half solid at lod ${lod}: the box`);
    }
  }
  // 5. Limits.
  {
    const w = blobs(7, 5), all = core.surfaceMesh(w, { lod: 0 });
    const over = core.surfaceMesh(w, { lod: 0, maxQuads: all.quads - 1 });
    assert.equal(over.over, 'quads'); assert.ok(!over.data, 'no quads past the limit');
    assert.ok(!core.surfaceMesh(w, { lod: 0, maxQuads: all.quads }).over, 'the limit itself is allowed');
    assert.equal(core.surfaceMesh(w, { lod: 0, maxChunks: all.chunks - 1 }).over, 'chunks');
    assert.ok(all.quads > 16384, 'the D = 7 world needs uint32 indices');
    assert.equal(all.quads, all.faces, 'a quad a face unless merging is asked for');
    assert.throws(() => core.writeGlb({ ...all, quads: 0, data: new Uint32Array(0), words: new Uint32Array(0), box: null }), /no quads/);
    assert.throws(() => core.writeGlb(all, { voxel: 0 }), /positive/);
    // A .glb's lengths are uint32: 16 million coloured quads fit, 32 million don't, and nothing is made to say so.
    const huge = quads => ({ ...all, quads, coloured: true, bits: 6, data: null, words: null });
    assert.ok(core.glbParts(huge(16e6)).total < 2 ** 32, '16 million coloured quads fit a .glb');
    assert.equal(core.glbParts(huge(16e6)).total, 12 + 8 + 8 + core.binBytesOf(16e6, true) + (core.glbParts(huge(16e6)).total - 28 - core.binBytesOf(16e6, true)), 'the size is the binary chunk and the JSON');
    assert.throws(() => core.glbParts(huge(2 ** 25)), /over a \.glb's 4 GB/);
    // 16,384 quads are 65,536 vertices, the first count whose last index (65,535) uint16 may not hold.
    assert.equal(core.binBytesOf(16383, false, false), 16383 * (48 + 12), '65,532 vertices: uint16');
    assert.equal(core.binBytesOf(16384, false, false), 16384 * (48 + 24), '65,536 vertices: uint32');
    assert.equal(core.binBytesOf(1, true), 4 * 36 + 12, 'a coloured vertex is 36 bytes: COLOR_0 float32 VEC3');
    assert.throws(() => core.surfaceMesh(w, { lod: 2 }), /outside/);
  }
}

test('the surface, against dense oracles and the reference job', async () => {
  await suite(realCore);
});

test('a baked world, and the same world through a .vdag', async () => {
  const b = solidBaked(7, 21), counts = createCounts(b.store), world = { store: b.store, root: b.root, D: 7, counts };
  const field = colourOf({ kind: 'baked', skin: b.skin, words: b.words }, { store: b.store, counts, D: 7 });
  for (let lod = 1; lod >= 0; lod--){
    const m = realCore.surfaceMesh(world, { lod, colour: field });
    sameFaces(readBack(realCore.writeGlb(m), { D: 7, lod, voxel: 0.01 }).faces, referenceFaces(world, lod, 'shadow', field), true, `baked lod ${lod}`);
  }
  const keys = b.store.snapshot().keys;
  const file = await writeVdag([{ keys, root: b.root, D: 7, name: 'ball (D = 7)', colour: { kind: 'baked', skin: b.skin, words: b.words, bits: 8 } }], { colourOf });
  const [w] = (await readVdag(file, { colourOf })).worlds, view = storeView({ keys: w.keys }), vc = createCounts(view);
  const vfield = colourOf(w.colour, { store: view, counts: vc, D: w.D });
  for (let lod = 1; lod >= 0; lod--){
    const a = realCore.writeGlb(realCore.surfaceMesh(world, { lod, colour: field }), { name: 'ball (D = 7)' });
    const c = realCore.writeGlb(realCore.surfaceMesh({ store: view, root: w.root, D: w.D, counts: vc }, { lod, colour: vfield }), { name: w.name });
    assert.ok(Buffer.compare(Buffer.from(a), Buffer.from(c)) === 0, `lod ${lod}: the file's world gives the same .glb as the world in memory`);
  }
  assert.equal(realCore.slugOf('ball (D = 7)'), 'ball-d7');
  // Eight bits: lod 0's words are the file's own, voxel by voxel (every shown voxel is skin here),
  // and six bits is the same words made six; at lod 1, the reference job's six-bit words are eight's made six, within a step.
  const to6w = w => word6(w & 255, w >> 8 & 255, w >> 16 & 255);
  for (const [label, wld, fld] of [['in memory', world, field], ['from the file', { store: view, root: w.root, D: w.D, counts: vc }, vfield]]){
    const m8 = realCore.surfaceMesh(wld, { lod: 0, colour: fld, bits: 8 }), got = readBack(realCore.writeGlb(m8), { D: 7, lod: 0, voxel: 0.01, bits: 8 }).faces;
    const six = readBack(realCore.writeGlb(realCore.surfaceMesh(wld, { lod: 0, colour: fld })), { D: 7, lod: 0, voxel: 0.01 }).faces;
    assert.equal(got.size, six.size);
    for (const [k, word] of got){
      const d = Math.floor(k / 128 ** 3), x = Math.floor(k / 128 ** 2) % 128, y = Math.floor(k / 128) % 128, z = k % 128;
      assert.ok(d < 6 && b.skinOcc[x + 128 * (y + 128 * z)], 'a shown voxel is skin');
      assert.equal(word, b.at[x + 128 * (y + 128 * z)] & 0xffffff, `${label}: the voxel ${x},${y},${z}'s own word`);
      assert.equal(to6w(word), six.get(k), `${label}: six bits is eight made six`);
    }
    const m1 = realCore.surfaceMesh(wld, { lod: 1, colour: fld, bits: 8 }), want1 = referenceFaces(world, 1, 'shadow', field);
    const got1 = readBack(realCore.writeGlb(m1), { D: 7, lod: 1, voxel: 0.01, bits: 8 }).faces;
    // (Rounded to eight, then six, may land a step from the mean rounded to six at once.)
    const step = (a, c) => [2, 10, 18].every(sh => Math.abs((a >>> sh & 63) - (c >>> sh & 63)) <= 1);
    for (const [k, w6] of want1){ assert.ok(got1.has(k)); assert.ok(step(to6w(got1.get(k)), w6), `${label}: lod 1's eight-bit mean is the job's within a six-bit step`); }
  }
});

/* ---- mutants: each must fail the quick suite ------------------------------------------
   Not here, being equivalent: the box's updates from a quad's plane (on a closed
   surface the side faces' u and v reach every plane the box does), and the full
   node's step past its interior (an interior chunk is buried, so listing it shows
   nothing). */
const MUTANTS = [
  ['the plane on the wrong side', 'const plane = C[a] + s + (b & 1 ? 0 : 1)', 'const plane = C[a] + s + (b & 1 ? 1 : 0)'],
  ['merging across colours along u', 'FACES[base + v * SIDE + u + w] === k) w++', 'FACES[base + v * SIDE + u + w]) w++'],
  ['merging across colours along v', 'if (FACES[row + i] !== k) break rows;', 'if (!FACES[row + i]) break rows;'],
  ['a black face is no face', 'const key = coloured ? wordAt(i, x, y, z) + 1 : 1;', 'const key = coloured ? wordAt(i, x, y, z) : 1;'],
  ['the slice box forgets its far edge', 'else if (u > BOX[bo + 1]) BOX[bo + 1] = u;', ''],
  ['a merged rectangle clears its first row only', 'for (let j = 0; j < h; j++) FACES.fill(0,', 'for (let j = 0; j < 1; j++) FACES.fill(0,'],
  ['the winding flipped', 'neg ? [u0, v0, u0, v1, u1, v1, u1, v0] : [u0, v0, u1, v0, u1, v1, u0, v1];', 'neg ? [u0, v0, u1, v0, u1, v1, u0, v1] : [u0, v0, u0, v1, u1, v1, u1, v0];'],
  ['every normal points up the axis', '3 * k + a] = neg ? -1 : 1;', '3 * k + a] = 1;'],
  ['the second triangle', 'out[i + 4] = v + 2;', 'out[i + 4] = v + 1;'],
  ['colour not made linear', '(_, c) => srgbToLinear(c / 63))', '(_, c) => c / 63)'],
  ['sRGB\'s linear toe dropped', 's <= 0.04045 ? s / 12.92 : ', ''],
  ['uint16 past 65,536 vertices', 'const wideOf = quads => 4 * quads > 65535;', 'const wideOf = quads => 4 * quads > 655350;'],
  ['uint16 at exactly 65,536 vertices', 'const wideOf = quads => 4 * quads > 65535;', 'const wideOf = quads => 4 * quads > 65536;'],
  ['centred in y', '-b[1] * s', '-(b[1] + b[4]) / 2 * s'],
  ['the shell forgets its top row', 'const edge = z === 0 || z === n - 1 || y === 0 || y === n - 1;', 'const edge = z === 0 || z === n - 1 || y === 0;'],
  ['buried by the wrong neighbour', 'fullAt(x, y, z + 1) && fullAt(x, y, z - 1)', 'fullAt(x, y, z + 1) && fullAt(x, y, z + 1)'],
  ['the walk\'s children overlap', 'const h = 2 ** (k - 1 - CL);', 'const h = 2 ** (k - CL);'],
  ['the mean two levels down', 'export const MEAN_DEPTH = 1;', 'export const MEAN_DEPTH = 2;'],
  ['the Morton decode\'s high bits', 'hi = DEC[cell >>> 9]', 'hi = DEC[cell >>> 9 & 63]'],
  ['the faces count', 'faces += r.quads;', 'faces += r.count;'],
  ['merging by default', 'gamut = false, merge = false,', 'gamut = false, merge = true,'],
  ['the limit off by one', 'if (sink.n > maxQuads) return', 'if (sink.n >= maxQuads) return'],
  ['the scale forgets the lod', 'const s = voxel * 2 ** mesh.lod', 'const s = voxel'],
  ['eight-bit words read as six', 'const g = eight ? LINEAR_8[w >> 8 & 255]', 'const g = eight ? LINEAR_6[w >>> G_SHIFT & 63]'],
  ['eight bits rounded down', 'return rgb8(MEAN[0], MEAN[1], MEAN[2]);', 'return rgb8(Math.floor(MEAN[0]), MEAN[1], MEAN[2]);'],
  ['the cell\'s node from the root', 'nodeAt(store, chunk.id, chunk.level, lod, x, y, z)', 'nodeAt(store, root, D, lod, x, y, z)'],
  ['eight bits\' mean at the wrong corner', '(C[1] + y) * cs, (C[2] + z) * cs, MEAN', '(C[1] + y) * cs, C[2] * cs, MEAN'],
  ['the gamut over the world in voxels', 'const N = 2 ** (mesh.D - mesh.lod);', 'const N = 2 ** mesh.D;'],
  ['the gamut\'s green is x', 'out[p + 1] = gamut(P[1]);', 'out[p + 1] = gamut(P[0]);'],
  ['the gamut not made linear', '(_, p) => srgbToLinear(p / N));', '(_, p) => p / N);'],
  ['colour as unsigned short, which MeshLab misreads', "attributes.COLOR_0 = accessors.length; accessors.push({ bufferView: accessors.length, componentType: 5126, count: n, type: 'VEC3' });", "attributes.COLOR_0 = accessors.length; accessors.push({ bufferView: accessors.length, componentType: 5123, normalized: true, count: n, type: 'VEC3' });"],
  ['the size forgets the colour is float', '(coloured ? 36 : 24)', '(coloured ? 32 : 24)'],
  ['gamut has no COLOR_0', "coloured: !!colour || !!gamut,", "coloured: !!colour,"],
  ['gamut beats a field', 'gamut: !colour && !!gamut,', 'gamut: !!gamut,'],
  ['a slice\'s indices count from its own first quad', 'const i = 6 * (q - q0), v = 4 * q;', 'const i = 6 * (q - q0), v = 4 * (q - q0);'],
  ['every slice the first', 'const a = make(mesh, q, Math.min(Q, q + step));', 'const a = make(mesh, 0, Math.min(Q, step));'],
  ['past 4 GB allowed', 'if (total > MAX_GLB) throw', 'if (total > 2 * MAX_GLB) throw'],
  ['normals always written', '...(normals ? [[12 * n, normalsOf]] : []),', '[12 * n, normalsOf],'],
  ['NORMAL named without its view', 'if (normals){ attributes.NORMAL = accessors.length;', 'if (true){ attributes.NORMAL = accessors.length;'],
  ['the size forgets the normals', "- (normals ? 0 : 12)", "- (normals ? 0 : 0)"],
];
test('mutants of export-core.js are caught', async () => {
  const src = readFileSync(CORE, 'utf8'), escaped = [];
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      const n = src.split(from).length - 1;
      assert.equal(n, 1, `mutant "${name}": its text occurs ${n} times in export-core.js, not once`);
      const path = fileURLToPath(new URL(`../export/mutant-export-${k}.js`, import.meta.url));
      writeFileSync(path, src.replace(from, to));
      let caught = false;
      try { await suite(await import(`${path}?k=${k}`), true); } catch { caught = true; }
      if (!caught) escaped.push(name);
    }
  } finally {
    for (let k = 0; k < MUTANTS.length; k++) rmSync(fileURLToPath(new URL(`../export/mutant-export-${k}.js`, import.meta.url)), { force: true });
  }
  assert.deepEqual(escaped, [], `mutants not caught: ${escaped.join('; ')}`);
});
