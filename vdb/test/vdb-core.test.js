/* vdb/vdb-core.js, the OpenVDB reader.

   First against the real library: fixtures/ holds files OpenVDB 10.0 wrote
   (pyopenvdb's grids, and Blender's smoke caches with Blosc, active-mask
   only and no compression at all), each with what OpenVDB reads back from
   it (make-fixtures.py's dump: every voxel of every leaf with its active
   bit, every tile that isn't inactive background, a count of the ones that
   are, the leaf count, the transform at four points, the metadata). Every
   one must be what the reader says, ===.

   OpenVDB 14 (Homebrew's, through openvdb-tool.cpp) wrote file format 225's
   half grids and the point data grids: every point's voxel-space position,
   every attribute's values, the groups, the strings, the leaves' offsets
   and masks, and the world positions must be OpenVDB's, and between them
   the files must hold the shapes the reader takes apart (several pages, a
   stored page, one Blosc padded, an array uniform in some leaves and not
   others, every codec). Every unit vector code against OpenVDB's unpack,
   by hash.

   Then against vdb-fixture.js's writer, for what those files don't hold:
   zlib, Blosc chunks of every shape, raw chunks behind a negative size,
   every readCompressedValues code (0–6, each written on purpose and seen
   written), half grids, mask, bool, int64, vec3i, vec3s and double grids,
   tiles at the root and in both internal levels, node sizes 4-3 and
   3-3-3-3, every map, a stream without offsets, an instance. Each voxel
   round every grid must read back as written.

   Then damage: every truncation of a file throws Damaged, and 400 files
   with a byte changed either read or throw Damaged (never another error);
   and the refusals. Then mutants of vdb-core.js's text. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { writeVdb, expect, written, toHalf } from './vdb-fixture.js';

const HERE = dirname(fileURLToPath(import.meta.url)), CORE = join(HERE, '..', 'vdb-core.js'), FIX = join(HERE, 'fixtures');
const R0 = await import(process.env.VDB_CORE ?? CORE);
export const REAL = ['pyvdb-grids.vdb', 'blender-smoke-blosc.vdb', 'blender-smoke-zip.vdb', 'blender-smoke-none.vdb', 'ovdb14-grids.vdb'];
// Point data grids OpenVDB 14 wrote (openvdb-tool.cpp): Blosc, zlib and none; the last two hold the same grids, one dump.
export const POINTS = [['ovdb-points.vdb', 'ovdb-points.vdb'], ['ovdb-points-zip.vdb', 'ovdb-points-small'], ['ovdb-points-none.vdb', 'ovdb-points-small']];
const dumpOf = name => JSON.parse(gunzipSync(readFileSync(join(FIX, name + '.dump.json.gz'))));

function rng(seed){ let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let x = s; x = Math.imul(x ^ x >>> 15, x | 1); x ^= x + Math.imul(x ^ x >>> 7, x | 61); return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }

/* Every internal node's origin on its own grid and inside its parent, every
   leaf's inside its node: what a slot's position means, read off the tree. */
function nodeOrigins(t, what){
  const { nodes, total, dims, leafOrigin } = t;
  for (const node of nodes){
    const span = 2 ** total[node.level], below = total[node.level + 1], n = node.log2;
    assert.ok(node.origin.every(v => v % span === 0), `${what}: a level-${node.level} node at ${node.origin}`);
    for (let i = 0; i < node.child.length; i++){
      const ch = node.child[i];
      if (ch < 0) continue;
      const want = [node.origin[0] + ((i >> 2 * n) << below), node.origin[1] + (((i >> n) & ((1 << n) - 1)) << below), node.origin[2] + ((i & ((1 << n) - 1)) << below)];
      const got = node.level + 2 >= dims.length ? [...leafOrigin.subarray(3 * ch, 3 * ch + 3)] : nodes[ch].origin;
      assert.deepEqual(got, want, `${what}: slot ${i} of a level-${node.level} node`);
    }
  }
}

/* ---- the real files ---------------------------------------------------------------- */
async function realChecks(R){
  for (const f of REAL){
    const bytes = new Uint8Array(readFileSync(join(FIX, f))), src = R.bytesSource(bytes);
    const dump = JSON.parse(gunzipSync(readFileSync(join(FIX, f + '.dump.json.gz'))));
    const file = await R.inspectVdb(src);
    assert.deepEqual(file.library, dump.library.slice(0, 2), `${f}: the library version`);
    assert.equal(file.grids.length, dump.grids.length, `${f}: grids`);
    for (const [k, v] of Object.entries(dump.meta)) assert.equal(String(file.meta[k]), v, `${f}: file metadata ${k}`);
    for (const d of dump.grids){
      const info = file.grids.find(g => g.name === d.name), what = `${f} ${d.name}`;
      assert.ok(info, `${what}: not found`);
      assert.equal(info.value, d.valueType, `${what}: value type`);
      assert.equal(info.half, d.half, `${what}: half`);
      assert.equal(info.class, d.class === 'unknown' ? (info.meta.class ?? 'unknown') : d.class, `${what}: class`);
      for (const [k, v] of Object.entries(d.meta)) assert.deepEqual(info.meta[k], v, `${what}: metadata ${k}`);
      // index → world at four points, as OpenVDB's transform gives them.
      const m = info.transform.matrix;
      for (const [i, p] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]].entries()){
        const w = [0, 1, 2].map(k => p[0] * m[k] + p[1] * m[4 + k] + p[2] * m[8 + k] + m[12 + k]);
        for (let k = 0; k < 3; k++) assert.ok(Math.abs(w[k] - d.indexToWorld[i][k]) <= 1e-12 * (1 + Math.abs(w[k])), `${what}: indexToWorld ${p} is ${w}, not ${d.indexToWorld[i]}`);
      }
      const t = await R.readGrid(src, file, info), comps = t.comps, out = new Float64Array(comps);
      assert.equal(t.leafCount, d.leafCount, `${what}: leaves`);
      // The leaves' origins (the converter's boxes rest on them; a probe never reads them).
      const origins = new Set(d.leaves.map(L => L.origin.join(',')));
      for (let j = 0; j < t.leafCount; j++) assert.ok(origins.has([...t.leafOrigin.subarray(3 * j, 3 * j + 3)].join(',')), `${what}: a leaf at ${t.leafOrigin.subarray(3 * j, 3 * j + 3)}`);
      nodeOrigins(t, what);
      assert.deepEqual([...t.background], d.background.map(v => d.valueBytes === 8 ? v : Math.fround(v)), `${what}: background`);
      for (const L of d.leaves){
        const act = Buffer.from(L.active, 'base64'), vb = Buffer.from(L.values, 'base64');
        const ab = vb.buffer.slice(vb.byteOffset, vb.byteOffset + vb.length), vals = d.valueBytes === 8 ? new Float64Array(ab) : new Float32Array(ab);
        for (let i = 0; i < 512; i++){
          const x = L.origin[0] + (i >> 6), y = L.origin[1] + (i >> 3 & 7), z = L.origin[2] + (i & 7);
          const a = t.probe(x, y, z, out);
          if (a !== ((act[i >> 3] >> (i & 7)) & 1)) assert.fail(`${what}: (${x}, ${y}, ${z}) active ${a}`);
          for (let k = 0; k < comps; k++){
            const want = d.valueBytes === 8 ? vals[comps * i + k] : vals[comps * i + k];
            const got = d.valueBytes === 8 ? out[k] : Math.fround(out[k]);
            if (!Object.is(got, want)) assert.fail(`${what}: (${x}, ${y}, ${z})[${k}] is ${got}, not ${want}`);
          }
        }
      }
      // Tiles: the listed ones at their corners and middle; the rest of every internal node's tile slots inactive background.
      for (const T of d.tiles) for (const p of [T.min, T.max, T.min.map((v, a) => Math.floor((v + T.max[a]) / 2))]){
        const a = t.probe(...p, out);
        assert.equal(a, T.active ? 1 : 0, `${what}: tile at ${p} active`);
        T.value.forEach((v, k) => assert.equal(d.valueBytes === 8 ? out[k] : Math.fround(out[k]), d.valueBytes === 8 ? v : Math.fround(v), `${what}: tile at ${p}`));
      }
      let quiet = 0, loud = t.rootTiles.length;
      for (const node of t.nodes) for (let i = 0; i < node.child.length; i++){
        if (node.child[i] >= 0) continue;
        const on = (node.valueMask[i >>> 5] >>> (i & 31)) & 1, bg = [...t.background].every((b, k) => Object.is(node.values[i * comps + k], Math.fround(b)) || node.values[i * comps + k] === b);
        if (!on && bg) quiet++; else loud++;
      }
      assert.equal(quiet, d.quietTiles, `${what}: inactive background tiles`);
      assert.equal(loud, d.tiles.length, `${what}: other tiles`);
    }
  }
}
test('reader: every voxel, tile and transform of files OpenVDB wrote, as OpenVDB reads them', () => realChecks(R0));

/* ---- point data grids ------------------------------------------------------------------ */
const b64 = (s, T) => { const b = Buffer.from(s, 'base64'); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
async function pointChecks(R){
  const seen = { paged: 0, stored: 0, padded: 0, mixedUniform: 0, codecs: new Set(), strided: 0 };
  for (const [f, dn] of POINTS){
    const bytes = new Uint8Array(readFileSync(join(FIX, f))), src = R.bytesSource(bytes), dump = dumpOf(dn);
    const file = await R.inspectVdb(src);
    assert.equal(file.version, 225, `${f}: file format`);
    assert.deepEqual(file.library, dump.library, `${f}: the library version`);
    assert.equal(file.grids.length, dump.grids.length, `${f}: grids`);
    for (const d of dump.grids){
      const info = file.grids.find(g => g.name === d.name), what = `${f} ${d.name}`;
      assert.ok(info?.points, `${what}: a point grid`);
      assert.equal(info.why, null, `${what}: ${info.why}`);
      for (const [k, v] of Object.entries(d.meta)) assert.deepEqual(info.meta[k], v, `${what}: metadata ${k}`);
      await assert.rejects(R.readGrid(src, file, info), /readPoints/, `${what}: readGrid refuses it`);
      const t = await R.readPoints(src, file, info);
      assert.equal(t.leafCount, d.leafCount, `${what}: leaves`);
      assert.equal(t.count, d.points, `${what}: points`);
      // Leaves in file order (OpenVDB's leaf iterator's): origin, mask, offsets.
      d.leaves.forEach((L, j) => {
        assert.deepEqual([...t.leafOrigin.subarray(3 * j, 3 * j + 3)], L.origin, `${what}: leaf ${j}'s origin`);
        const act = Buffer.from(L.active, 'base64'), off = b64(L.offsets, Uint32Array);
        for (let i = 0; i < 512; i++){
          if (((t.leafMask[16 * j + (i >> 5)] >>> (i & 31)) & 1) !== ((act[i >> 3] >> (i & 7)) & 1)) assert.fail(`${what}: leaf ${j} voxel ${i}'s active bit`);
          if (t.offsets[512 * j + i] !== off[i]) assert.fail(`${what}: leaf ${j} voxel ${i}'s offset ${t.offsets[512 * j + i]}, not ${off[i]}`);
        }
      });
      const vp = b64(d.voxelPositions, Float32Array);
      for (let i = 0; i < vp.length; i++) if (!Object.is(vp[i], t.position[i])) assert.fail(`${what}: position ${i / 3 | 0}[${i % 3}] is ${t.position[i]}, not ${vp[i]}`);
      // Each point's voxel from the offsets, counted the plain way.
      for (let j = 0, k = 0; j < t.leafCount; j++) for (let i = 0; i < 512; i++){
        const end = t.offsets[512 * j + i], o = t.leafOrigin.subarray(3 * j, 3 * j + 3);
        for (let p = i ? t.offsets[512 * j + i - 1] : 0; p < end; p++, k++){
          const want = [o[0] + (i >> 6), o[1] + (i >> 3 & 7), o[2] + (i & 7)];
          for (let a = 0; a < 3; a++) if (t.voxel[3 * k + a] !== want[a]) assert.fail(`${what}: point ${k}'s voxel`);
        }
      }
      if (d.worldPositions){
        const W = b64(d.worldPositions, Float64Array), out = [0, 0, 0];
        for (let k = 0; k < t.count; k++){
          R.worldOf(t, info.transform.matrix, k, out);
          for (let a = 0; a < 3; a++) if (Math.abs(out[a] - W[3 * k + a]) > 1e-12 * (1 + Math.abs(W[3 * k + a]))) assert.fail(`${what}: point ${k}'s world ${out}, not ${[...W.subarray(3 * k, 3 * k + 3)]}`);
        }
      }
      assert.deepEqual(t.attributes.map(a => a.name), d.attributes.map(a => a.name), `${what}: attributes in order`);
      for (const A of d.attributes){
        const a = t.attributes.find(x => x.name === A.name), aw = `${what} ${A.name}`;
        assert.equal(a.valueType, A.valueType, `${aw}: type`); assert.equal(a.codec, A.codec, `${aw}: codec`); assert.equal(a.stride, A.stride, `${aw}: stride`);
        assert.equal(a.why, null, `${aw}: ${a.why}`);
        seen.codecs.add(`${A.valueType}/${A.codec}`);
        if (A.stride > 1) seen.strided++;
        if (A.strings){
          for (let i = 0; i < A.strings.length; i++) if (a.strings[a.values[i]] !== A.strings[i]) assert.fail(`${aw}: point ${i} is "${a.strings[a.values[i]]}", not "${A.strings[i]}"`);
          continue;
        }
        const want = b64(A.values, A.width === 'f64' ? Float64Array : A.width === 'i32' ? Int32Array : Float32Array);
        assert.equal(a.values.length, want.length, `${aw}: values`);
        for (let i = 0; i < want.length; i++) if (!Object.is(want[i], a.values[i])) assert.fail(`${aw}: value ${i} is ${a.values[i]}, not ${want[i]}`);
      }
      for (const G of d.groups){
        const w = Buffer.from(G.members, 'base64'), m = t.groups.find(x => x.name === G.name)?.members;
        assert.ok(m, `${what}: group ${G.name}`);
        for (let i = 0; i < w.length; i++) if (w[i] !== m[i]) assert.fail(`${what}: point ${i} in group ${G.name}: ${m[i]}, not ${w[i]}`);
      }
      // Asked for one attribute: only it (and P) decoded, the rest walked over, the same values.
      const some = await R.readPoints(src, file, info, { want: [t.attributes.at(-1).name] });
      assert.deepEqual(some.attributes.map(a => a.decoded), t.attributes.map((a, i) => a.name === 'P' || i === t.attributes.length - 1), `${what}: want`);
      assert.deepEqual([...some.attributes.at(-1).values], [...t.attributes.at(-1).values], `${what}: want's values`);
      for (const p of t.pages) for (const [cs, us] of p){
        if (cs < 0) seen.stored++;
        if (cs > 0 && us >= 48 && us < 128) seen.padded++;
      }
      if (t.pages.some(p => p.length > 1)) seen.paged++;
    }
  }
  // The leaves' own uniform flags aren't in the dump; a uniform page holds one value a leaf.
  assert.ok(seen.paged && seen.stored && seen.padded && seen.strided, `the fixtures hold several pages, a stored one, a padded one and a stride: ${JSON.stringify({ ...seen, codecs: [...seen.codecs] })}`);
  for (const c of ['vec3s/fxpt16', 'vec3s/fxpt8', 'vec3s/null', 'vec3s/trnc', 'vec3s/uvec', 'vec3s/ufxpt16', 'float/ufxpt8', 'float/null', 'double/null', 'vec3d/null', 'int32/null', 'int64/null', 'uint32/str', 'uint8/grp'])
    assert.ok(seen.codecs.has(c), `a fixture holds ${c}`);
  // Every unit vector code as OpenVDB unpacks it (65,536 × 3 float32), by hash.
  const all = new Float32Array(3 * 65536);
  for (let c = 0; c < 65536; c++) R.unpackUnitVec(c, all, 3 * c);
  assert.equal(createHash('sha256').update(new Uint8Array(all.buffer)).digest('hex'), readFileSync(join(FIX, 'ovdb-uvec.sha256'), 'utf8').trim(), 'every unit vector code');
}
test('reader: every point, attribute and group of point grids OpenVDB wrote, as OpenVDB reads them', () => pointChecks(R0));

/* ---- the writer's files ------------------------------------------------------------- */
const half8 = r => Math.round((r() * 200 - 100) * 8) / 8;                 // exact in a half
function grids(seed){
  const r = rng(seed), out = [];
  // A float grid whose leaves each force one metadata code, with tiles at every level.
  {
    const bg = 2.5, voxels = new Map(), put = (x, y, z, v, on) => voxels.set(`${x},${y},${z}`, { v, on });
    const leafAt = (ox, oy, oz, inactive) => {
      for (let i = 0; i < 512; i++){
        const x = ox + (i >> 6), y = oy + (i >> 3 & 7), z = oz + (i & 7);
        if (i % 5 === 0) put(x, y, z, half8(r), true);
        else put(x, y, z, inactive(i), false);
      }
    };
    leafAt(0, 0, 0, () => bg);                               // 0: inactive all background
    leafAt(8, 0, 0, () => -bg);                              // 1: all minus background
    leafAt(16, 0, 0, () => 7);                               // 2: one other value
    leafAt(0, 8, 0, i => i & 1 ? bg : -bg);                  // 3: ± background, a mask
    leafAt(0, 16, 0, i => i & 1 ? 7 : bg);                   // 4: one other and background
    leafAt(0, 0, 8, i => i & 1 ? 7 : 9);                     // 5: two others
    leafAt(-8, -8, -8, i => [7, 9, 11][i % 3]);              // 6: three: every value written
    out.push({ name: 'codes', value: 'float', class: 'fog volume', background: bg, voxels,
               tiles: [{ level: 2, origin: [64, 0, 0], v: 4, on: true }, { level: 2, origin: [72, 0, 0], v: -2.5, on: false }, { level: 1, origin: [128, 0, 0], v: 3, on: true },
                       { level: 0, origin: [4096, 0, -4096], v: 1.5, on: true }, { level: 0, origin: [-8192, 0, 0], v: 6, on: false }] });
  }
  // Every other value type, a few hundred voxels each, both signs of every axis.
  const scatter = (n, value) => { const m = new Map(); for (let i = 0; i < n; i++){ const p = [0, 1, 2].map(() => Math.floor(r() * 60 - 30)); m.set(p.join(','), { v: value(), on: r() < 0.7 }); } return m; };
  out.push({ name: 'dbl', value: 'double', voxels: scatter(300, () => r() * 1e6 - 5e5), background: 0.125 });
  out.push({ name: 'i32', value: 'int32', voxels: scatter(200, () => Math.floor(r() * 2e9 - 1e9)), background: -3 });
  out.push({ name: 'i64', value: 'int64', voxels: scatter(200, () => Math.floor(r() * 2 ** 52) - 2 ** 51), background: 5 });
  out.push({ name: 'v3s', value: 'vec3s', voxels: scatter(300, () => [half8(r), half8(r), half8(r)]), background: [0, 1, 0] });
  out.push({ name: 'v3d', value: 'vec3d', voxels: scatter(200, () => [r(), -r(), r() * 1e9]) });
  out.push({ name: 'v3i', value: 'vec3i', voxels: scatter(200, () => [Math.floor(r() * 100), -7, Math.floor(r() * 1e6)]) });
  out.push({ name: 'flags', value: 'bool', voxels: scatter(300, () => r() < 0.5), tiles: [{ level: 2, origin: [96, 0, 0], v: true, on: true }] });
  out.push({ name: 'sel', value: 'mask', voxels: scatter(300, () => true) });
  out.push({ name: 'small', value: 'float', dims: [4, 3], voxels: scatter(300, () => half8(r)), tiles: [{ level: 1, origin: [80, 8, 0], v: 9, on: true }], background: 1 });
  out.push({ name: 'deep', value: 'float', dims: [3, 3, 3, 3], voxels: scatter(300, () => half8(r)), tiles: [{ level: 3, origin: [200, 200, 200], v: 2, on: true }] });
  return out;
}
const MAPS = [
  { name: 'UniformScaleMap', scale: [0.5, 0.5, 0.5], m: [0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 1] },
  { name: 'ScaleTranslateMap', scale: [1, 2, 3], translate: [4, 5, 6], m: [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 3, 0, 4, 5, 6, 1] },
  { name: 'TranslationMap', translate: [-1, 0.25, 9], m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0.25, 9, 1] },
  { name: 'AffineMap', matrix: [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 2, 0, 1, 2, 3, 1], m: [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 2, 0, 1, 2, 3, 1] },
  { name: 'UnitaryMap', matrix: [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1], m: [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1] },
  { name: 'NonlinearFrustumMap', box: [0, 0, 0, 10, 10, 10], taper: 0.5, depth: 2, second: { name: 'UniformScaleMap', scale: [1, 1, 1] }, m: null },
];
const VARIANTS = [
  { label: 'none', compression: 0 },
  { label: 'active mask', compression: 2 },
  { label: 'zlib + mask', compression: 3, rawChance: 0.2 },
  { label: 'zlib', compression: 1, zlevel: 9 },
  { label: 'blosc + mask', compression: 6, rawChance: 0.2, blosc: r => [{}, { split: 'never' }, { shuffle: false }, { codec: 'zlib' }, { memcpy: true }, { blocksize: 256 }][Math.floor(r() * 6)] },
  { label: 'blosc', compression: 4 },
];

// A value as a half grid holds it: the writer's rounding, read back by the bits (not the reader's table).
const F = new Float32Array(1), U = new Uint32Array(F.buffer);
const fromHalf = h => { const s = h >> 15, e = h >> 10 & 31, m = h & 1023; if (e === 31) return m ? NaN : s ? -Infinity : Infinity; if (!e) return (s ? -1 : 1) * m / 1024 / 16384; U[0] = (s << 31 | (e + 112) << 23 | m << 13) >>> 0; return F[0]; };
const asHalf = v => Array.isArray(v) ? v.map(x => fromHalf(toHalf(x))) : fromHalf(toHalf(v));
const halved = g => {
  if (!['float', 'double', 'vec3s', 'vec3d'].includes(g.value)) return g;
  return { ...g, half: true, voxels: new Map([...g.voxels].map(([k, x]) => [k, { ...x, v: asHalf(x.v) }])), tiles: g.tiles?.map(t => ({ ...t, v: asHalf(t.v) })) };
};

async function writerChecks(R){
  written.codes.clear();
  let files = 0;
  for (const [vi, v] of VARIANTS.entries()) for (const half of [false, true]) for (const offsets of [true, false]){
    const gs = grids(17 + vi).map((g, i) => ({ ...(half ? halved(g) : g), ...v, transform: MAPS[i % MAPS.length] }));
    // An instance of the first grid, which has no tree of its own.
    gs.push({ name: 'again', unique: 'again', value: 'float', parent: 'codes', compression: v.compression, transform: MAPS[0], voxels: new Map() });
    const bytes = writeVdb(gs, { offsets, seed: vi + 1, fileMeta: { creator: ['string', 'vdb-fixture'], odd: ['__custom', Uint8Array.of(1, 2, 3)] } });
    const src = R.bytesSource(bytes), file = await R.inspectVdb(src), what = `${v.label}${half ? ', half' : ''}${offsets ? '' : ', a stream'}`;
    files++;
    assert.equal(file.hasOffsets, offsets, `${what}: offsets flag`);
    assert.equal(file.meta.creator, 'vdb-fixture');
    assert.deepEqual(file.meta.odd, { unknown: '__custom', bytes: 3 });
    for (const g of gs){
      const info = file.grids.find(x => x.uniqueName === (g.unique ?? g.name));
      assert.ok(info, `${what}: grid ${g.name}`);
      assert.equal(info.why, null, `${what}: ${g.name}: ${info.why}`);
      const mm = (g.parent ? MAPS[0] : g.transform).m;
      if (mm) assert.deepEqual(info.transform.matrix, mm, `${what}: ${g.name}'s map`);
      else assert.equal(info.transform.matrix, null);
      const t = await R.readGrid(src, file, info), want = expect(g.parent ? gs[0] : g), out = new Float64Array(t.comps);
      nodeOrigins(t, `${what}: ${g.name}`);
      // Each leaf's origin holds a voxel the grid was given.
      const G = g.parent ? gs[0] : g, L = (G.dims ?? [5, 4, 3]).at(-1), m = ~((1 << L) - 1), given = new Set([...G.voxels.keys()].map(k => k.split(',').map(v => +v & m).join(',')));
      assert.equal(t.leafCount, given.size, `${what}: ${g.name}'s leaves`);
      for (let j = 0; j < t.leafCount; j++) assert.ok(given.has([...t.leafOrigin.subarray(3 * j, 3 * j + 3)].join(',')), `${what}: ${g.name}: a leaf at ${t.leafOrigin.subarray(3 * j, 3 * j + 3)}`);
      const pts = [];
      for (const k of (g.parent ? gs[0] : g).voxels.keys()){ const [x, y, z] = k.split(',').map(Number); pts.push([x, y, z], [x + 1, y, z - 1], [x - 3, y + 8, z]); }
      for (const tl of (g.parent ? gs[0] : g).tiles ?? []) pts.push(tl.origin, tl.origin.map(c => c + 1), tl.origin.map(c => c - 1));
      pts.push([9999, -9999, 5]);
      for (const p of pts){
        const [vals, on] = want(...p), a = t.probe(...p, out);
        assert.equal(a, on, `${what}: ${g.name} (${p}) active`);
        // Values are kept as float32 whatever the type (vdb-core.js says why);
        // a root tile's and the background are kept whole.
        for (let k = 0; k < t.comps; k++){
          const exp = vals[k], got = out[k];
          if (!(got === Math.fround(exp) || got === exp)) assert.fail(`${what}: ${g.name} (${p})[${k}] is ${got}, not ${exp}`);
        }
      }
    }
  }
  assert.deepEqual([...written.codes].sort(), [0, 1, 2, 3, 4, 5, 6], 'every metadata code written');
  return files;
}
test('reader: the writer\'s files, every compression, code, type, map and node size', () => writerChecks(R0));

/* Files before 222 (220, 221: one compression for the file, no metadata
   byte, an internal node's tiles only where it has no child, a leaf's
   origin and buffer count in its buffer, extra buffers ignored), and 225's
   half grids. */
async function oldChecks(R){
  let files = 0;
  // Six of the sixteen ways (each value of each, and each pair but one), on the grids with tiles at every level, a vector, other node sizes.
  const WAYS = [[220, false, false, 0], [220, true, true, 2], [221, true, false, 0], [221, false, true, 2], [220, true, false, 2], [221, true, true, 0]];
  for (const [version, zipped, half, aux] of WAYS){
    const gs = grids(40 + files).filter(g => ['codes', 'dbl', 'v3s', 'i64', 'small', 'deep'].includes(g.name)).map((g, i) => ({ ...(half ? halved(g) : g), auxBuffers: aux, transform: MAPS[i % 5] }));
    const bytes = writeVdb(gs, { version, zipped, seed: files + 1 }), src = R.bytesSource(bytes), file = await R.inspectVdb(src), what = `${version}${zipped ? ' zlib' : ''}${half ? ' half' : ''} ${aux} extra`;
    files++;
    assert.equal(file.version, version);
    assert.equal(file.compression, zipped ? R.COMPRESS_ZIP : 0, `${what}: the file's compression`);
    for (const g of gs){
      const info = file.grids.find(x => x.name === g.name), t = await R.readGrid(src, file, info), want = expect(g), out = new Float64Array(t.comps);
      assert.equal(info.compression, zipped ? R.COMPRESS_ZIP : 0, `${what}: ${g.name}'s compression is the file's`);
      nodeOrigins(t, `${what}: ${g.name}`);
      const pts = [];
      for (const k of g.voxels.keys()){ const [x, y, z] = k.split(',').map(Number); pts.push([x, y, z], [x + 1, y, z - 1], [x - 3, y + 8, z]); }
      for (const tl of g.tiles ?? []) pts.push(tl.origin, tl.origin.map(c => c + 1));
      for (const p of pts){
        const [vals, on] = want(...p), a = t.probe(...p, out);
        assert.equal(a, on, `${what}: ${g.name} (${p}) active`);
        for (let k = 0; k < t.comps; k++) if (!(out[k] === Math.fround(vals[k]) || out[k] === vals[k])) assert.fail(`${what}: ${g.name} (${p})[${k}] is ${out[k]}, not ${vals[k]}`);
      }
    }
  }
  // 225's half grid, every compression, its background and tiles two bytes too.
  for (const v of VARIANTS){
    const r = rng(5), voxels = new Map();
    for (let i = 0; i < 400; i++) voxels.set([0, 1, 2].map(() => Math.floor(r() * 50 - 25)).join(','), { v: half8(r), on: r() < 0.7 });
    const g = { name: 'h', value: 'half', ...v, voxels, background: 0.5, tiles: [{ level: 2, origin: [96, 0, 0], v: -2, on: true }, { level: 0, origin: [4096, 0, 0], v: 3, on: false }] };
    const bytes = writeVdb([g], { version: 225 }), src = R.bytesSource(bytes), file = await R.inspectVdb(src), info = file.grids[0];
    assert.equal(info.value, 'half'); assert.equal(info.half, false, 'a half grid isn\'t "saved as half"');
    const t = await R.readGrid(src, file, info), want = expect(g), out = new Float64Array(1);
    for (const p of [...voxels.keys()].map(k => k.split(',').map(Number)).concat([[96, 3, 4], [5000, 1, 1], [-900, 0, 0]])){
      const [vals, on] = want(...p);
      assert.equal(t.probe(...p, out), on, `half ${v.label} (${p}) active`);
      assert.equal(out[0], vals[0], `half ${v.label} (${p})`);
    }
  }
}
test('reader: file formats 220 and 221, and 225\'s half grids', () => oldChecks(R0));

/* ---- damage and refusals ------------------------------------------------------------ */
async function readAll(R, bytes){
  const src = R.bytesSource(bytes), file = await R.inspectVdb(src);
  for (const g of file.grids) if (!g.why) await R.readGrid(src, file, g);
  return file;
}
async function damageChecks(R){
  const small = writeVdb(grids(3).slice(0, 3).map(g => ({ ...g, compression: 6, blosc: () => ({}) })), { seed: 3 });
  await readAll(R, small);
  for (let cut = 0; cut < small.length; cut += cut < 2000 ? 1 : 37){
    await assert.rejects(readAll(R, small.subarray(0, cut)), e => e instanceof R.Damaged, `cut at ${cut}`);
  }
  const real = new Uint8Array(readFileSync(join(FIX, 'blender-smoke-none.vdb'))), r = rng(11);
  for (const base of [small, real]) for (let k = 0; k < 200; k++){
    const d = base.slice(), at = Math.floor(r() * d.length);
    d[at] ^= 1 << Math.floor(r() * 8);
    try { await readAll(R, d); } catch (e){ assert.ok(e instanceof R.Damaged, `byte ${at} flipped: ${e?.stack ?? e}`); }
  }
  const head = (version, extra = []) => Uint8Array.from([0x20, 0x42, 0x44, 0x56, 0, 0, 0, 0, version & 255, version >> 8, 0, 0, ...extra]);
  await assert.rejects(R.inspectVdb(R.bytesSource(new TextEncoder().encode('not a vdb file at all, no'))), /not an OpenVDB file/);
  await assert.rejects(R.inspectVdb(R.bytesSource(head(219, new Array(60).fill(0)))), /file format 219/);
  // 64-bit point offsets and an unknown type are listed with why, not read; a volume isn't read as points.
  const pts = writeVdb([{ name: 'pts', value: 'float', typeName: 'Tree_ptdataidx64_5_4_3', voxels: new Map() }, { name: 'odd', value: 'float', typeName: 'Tree_quat_5_4_3', voxels: new Map() }, { name: 'vol', value: 'float', voxels: new Map() }]);
  const pf = await R.inspectVdb(R.bytesSource(pts));
  assert.match(pf.grids[0].why, /64-bit offsets/);
  assert.match(pf.grids[1].why, /quat values/);
  await assert.rejects(R.readGrid(R.bytesSource(pts), pf, pf.grids[0]), /64-bit/);
  await assert.rejects(R.readPoints(R.bytesSource(pts), pf, pf.grids[2]), /not a point data grid/);
  // A real point file: every truncation (a stride through it) and 200 changed bytes read or throw Damaged.
  const pbytes = new Uint8Array(readFileSync(join(FIX, 'ovdb-points-zip.vdb'))), readPts = async b => {
    const src = R.bytesSource(b), file = await R.inspectVdb(src);
    for (const g of file.grids) if (g.points) await R.readPoints(src, file, g);
  };
  await readPts(pbytes);
  for (let cut = 0; cut < pbytes.length; cut += cut < 1500 ? 7 : 997) await assert.rejects(readPts(pbytes.subarray(0, cut)), e => e instanceof R.Damaged, `a point file cut at ${cut}`);
  for (let k = 0; k < 200; k++){
    const d = pbytes.slice(), at = Math.floor(r() * d.length);
    d[at] ^= 1 << Math.floor(r() * 8);
    try { await readPts(d); } catch (e){ assert.ok(e instanceof R.Damaged, `a point file's byte ${at} flipped: ${e?.stack ?? e}`); }
  }
  // An instance of a grid that isn't there.
  const orphan = writeVdb([{ name: 'lost', value: 'float', parent: 'nobody', voxels: new Map() }]);
  assert.match((await R.inspectVdb(R.bytesSource(orphan))).grids[0].why, /nobody/);
  // A grid that doesn't end where its descriptor says: a byte late, with that
  // byte in the file, so only the end check can see it.
  const g1 = writeVdb([{ name: 'a', value: 'float', voxels: new Map([['1,2,3', { v: 1, on: true }]]) }]);
  const late = new Uint8Array(g1.length + 1); late.set(g1);
  const dv = new DataView(late.buffer), endAt = g1.indexOf(0x61) + 1 + 4 + 'Tree_float_5_4_3'.length + 4 + 16;   // after name, type, parent and two offsets
  assert.equal(Number(dv.getBigInt64(endAt, true)), g1.length, 'the end offset found');
  dv.setBigInt64(endAt, BigInt(g1.length + 1), true);
  await readAll(R, g1);
  await assert.rejects(readAll(R, late), /ends at/);
}
test('reader: every truncation throws Damaged, a changed byte reads or throws Damaged, refusals say why', () => damageChecks(R0));

/* ---- mutants -------------------------------------------------------------------------- */
const MUTANTS = [
  ['x and z swapped in a slot', "const o = [origin[0] + ((i >> 2 * n) << childTotal), origin[1] + (((i >> n) & ((1 << n) - 1)) << childTotal), origin[2] + ((i & ((1 << n) - 1)) << childTotal)];",
    "const o = [origin[0] + ((i & ((1 << n) - 1)) << childTotal), origin[1] + (((i >> n) & ((1 << n) - 1)) << childTotal), origin[2] + ((i >> 2 * n) << childTotal)];"],
  ['a leaf voxel x-minor', 'const i = ((x & LM) << 2 * L) | ((y & LM) << L) | (z & LM), b = j * LS * comps + i * comps;', 'const i = ((z & LM) << 2 * L) | ((y & LM) << L) | (x & LM), b = j * LS * comps + i * comps;'],
  ['minus background not negated', 'if (meta !== NO_MASK_OR_INACTIVE_VALS) in0 = g.negBackground;', 'if (meta !== NO_MASK_OR_INACTIVE_VALS) in0 = g.background;'],
  ['the selection mask inverted', 'const fill = select && isOn(select, slot) ? in1 : in0, d = at + slot * comps;', 'const fill = select && !isOn(select, slot) ? in1 : in0, d = at + slot * comps;'],
  ['no second inactive value', '    if (meta === MASK_AND_TWO_INACTIVE_VALS) in1 = raw();\n', '    if (meta === MASK_AND_TWO_INACTIVE_VALS) raw();\n'],
  ['mask compression ignored', "const packed = (compression & COMPRESS_ACTIVE_MASK) && meta !== NO_MASK_AND_ALL_VALS;", "const packed = false;"],
  ['code 6 treated as packed', "const packed = (compression & COMPRESS_ACTIVE_MASK) && meta !== NO_MASK_AND_ALL_VALS;", "const packed = !!(compression & COMPRESS_ACTIVE_MASK);"],
  ['half grids with no values read a size', 'const bytes = half && n < 1 ? new Uint8Array(0) : readData(c, n, esize, compression, what);', 'const bytes = readData(c, n, esize, compression, what);'],
  ['negative sizes refused', "if (n <= 0){\n      if (-n !== nbytes)", "if (n < 0){\n      if (-n !== nbytes)"],
  ['zip read as blosc', '(compression & COMPRESS_BLOSC ? bloscDecode : inflate)(c.b, start, start + n, out, 0, nbytes);', 'bloscDecode(c.b, start, start + n, out, 0, nbytes);'],
  ['a scale-translate map read scale first', "const t = vec3(c), s = vec3(c); for (let i = 0; i < 4; i++) vec3(c);", "const s = vec3(c), t = vec3(c); for (let i = 0; i < 4; i++) vec3(c);"],
  ['a scale map with one vector too few', "const s = vec3(c); for (let i = 0; i < 4; i++) vec3(c);     // voxel size, inverse, inverse², inverse·½", "const s = vec3(c); for (let i = 0; i < 3; i++) vec3(c);"],
  ['the root\'s tiles inactive', 'rootTiles.push({ origin, value, active: c.u8() !== 0 });', 'rootTiles.push({ origin, value, active: (c.u8(), false) });'],
  ['a bool leaf\'s origin not skipped', "c.need(12, 'a bool leaf'); c.p += 12;", "c.need(12, 'a bool leaf');"],
  ['a bool leaf\'s values from its mask', 'for (let i = 0; i < leafSlots; i++) leafValues[j * leafSlots + i] = isOn(data, i);', 'for (let i = 0; i < leafSlots; i++) leafValues[j * leafSlots + i] = isOn(again, i);'],
  ['a tile\'s active bit from the child mask', 'return (node.valueMask[i >>> 5] >>> (i & 31)) & 1;\n      }', 'return (node.childMask[i >>> 5] >>> (i & 31)) & 1;\n      }'],
  // (A cache that never hits is only slower: these make one answer for the wrong place.)
  ['the cached leaf taken for any z', 'if ((x & ~LM) === cx && (y & ~LM) === cy && (z & ~LM) === cz) return fromLeaf(cl, x, y, z, out);', 'if ((x & ~LM) === cx && (y & ~LM) === cy) return fromLeaf(cl, x, y, z, out);'],
  ['the cached root entry taken for any y', 'if ((x & m) !== rx || (y & m) !== ry || (z & m) !== rz){', 'if ((x & m) !== rx || (z & m) !== rz){'],
  ['a stream\'s grid count skipped', '    head.count = c.i32();                  // written with or without offsets (Archive::write)', '    head.count = head.hasOffsets ? c.i32() : 1;'],
  ['an instance reads itself', "const from = info.parent ? file.grids.find(p => p.uniqueName === info.parent) : info;", "const from = info;"],
  ['the half suffix kept', "const half = type.endsWith('_HalfFloat'), t = half ? type.slice(0, -'_HalfFloat'.length) : type;", "const half = type.endsWith('_HalfFloat'), t = type;"],
  ['a grid\'s end not checked', "if (size == null && c.at !== info.endPos)", "if (false)"],
  ['an unknown metadata type believed', "default: return { unknown: type, bytes: n };", "default: return new TextDecoder().decode(b);"],
  // Before 222.
  ['the old header\'s compression byte unread', "const compression = version < MASK_COMPRESSION_VERSION ? (c.u8() !== 0 ? COMPRESS_ZIP : 0) : null;", "const compression = version < MASK_COMPRESSION_VERSION ? COMPRESS_ZIP : null;"],
  ['old files read a metadata byte', "const meta = g.old ? NO_MASK_AND_ALL_VALS : c.i8();", "const meta = c.i8();"],
  ['old internal nodes read every slot', "    if (!old) readValues(c, g, slots, node.valueMask, node.values, 0,", "    if (true) readValues(c, g, slots, node.valueMask, node.values, 0,"],
  ['old tiles put in the first slots', "for (let i = 0, j = 0; i < slots; i++) if (!isOn(node.childMask, i)){", "for (let i = 0, j = 0; i < slots && j < free; i++) {"],
  ['an old leaf\'s origin unread', "const o = [c.i32(), c.i32(), c.i32()];\n        if (o[0] !== lf.origin[0]", "const o = lf.origin;\n        if (o[0] !== lf.origin[0]"],
  ['old extra buffers left in the stream', "buffers = c.i8();", "buffers = (c.i8(), 1);"],
  // 225.
  ['a half grid\'s values four bytes', "half:   { bytes: 2, comps: 1,", "half:   { bytes: 4, comps: 1,"],
  // Point data grids.
  ['fixed point positions not shifted', "shift = fx[1] === 'fxpt' ? 0.5 : 0", "shift = 0"],
  ['8-bit fixed point over 65,535', "max = b === 1 ? 255 : 65535", "max = 65535"],
  ['a unit vector\'s complement kept', "  if (x + y > 126){ x = 127 - x; y = 127 - y; }\n  out[at] = ", "  out[at] = "],
  ['a unit vector\'s x and y signs swapped', "if (code & 0x8000) out[at] = -out[at];\n  if (code & 0x4000) out[at + 1] = -out[at + 1];", "if (code & 0x4000) out[at] = -out[at];\n  if (code & 0x8000) out[at + 1] = -out[at + 1];"],
  ['a shared descriptor not kept', "if (header & 1) shared = d;", "if (header & 4) shared = d;"],
  ['a page header for every array', "if (S.left === 0){", "if (true){"],
  ['a stored page\'s size negative', "const us = cs > 0 ? c.i32() : -cs;", "const us = cs > 0 ? c.i32() : cs;"],
  ['Blosc\'s padding taken as damage', "const size = inside === BLOSC_PAD && expect <= BLOSC_PAD ? BLOSC_PAD : expect;", "const size = expect;"],
  ['a point\'s voxel x and z swapped', "voxel[3 * k] = o[0] + (i >> 6); voxel[3 * k + 1] = o[1] + (i >> 3 & 7); voxel[3 * k + 2] = o[2] + (i & 7);", "voxel[3 * k] = o[0] + (i & 7); voxel[3 * k + 1] = o[1] + (i >> 3 & 7); voxel[3 * k + 2] = o[2] + (i >> 6);"],
  ['a uniform array read a value a point', "const e = m.uniform ? 0 : m.constant ? p * st + s : p,", "const e = m.constant ? p * st + s : p,"],
  ['a stride ignored', "const e = m.uniform ? 0 : m.constant ? p * st + s : p,", "const e = m.uniform ? 0 : m.constant ? p + s : p,"],
  ['a group a bit over', "members[i] = src[i] >> bit & 1;", "members[i] = src[i] >> (bit + 1 & 7) & 1;"],
  ['strings not shifted by one', "table[1 + Number(k.slice(7))] = v;", "table[Number(k.slice(7))] = v;"],
  ['a world position without its voxel', "const x = v[3 * k] + P[3 * k], y", "const x = P[3 * k], y"],
  ['P only when asked for', "(S => n => S.has(n))(new Set([...want, 'P']))", "(S => n => S.has(n))(new Set(want))"],
  ['a uniform plain array reads a Blosc flag', "const blosc = m.uniform ? 0 : c.u8();", "const blosc = c.u8();"],
];
test('reader: every mutant of vdb-core.js is caught', { skip: !!process.env.VDB_CORE }, async t => {
  const src = readFileSync(CORE, 'utf8');
  for (const [k, [name, from, to]] of MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in vdb-core.js`);
    const file = join(HERE, '..', `mutant-core-${k}.js`);
    writeFileSync(file, src.replace(from, to));
    try {
      const M = await import(`${file}?${k}`);
      let caught = null;
      for (const run of [realChecks, pointChecks, oldChecks, writerChecks, damageChecks]){
        try { await run(M); } catch (e){ caught = e; break; }
      }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${String(caught.message).split('\n')[0].slice(0, 140)}`);
    } finally { rmSync(file, { force: true }); }
  }
});
