/* convert/ply-core.js, the converter's PLY reader and point-cloud voxels
   (docs/convert.md §PLY), held to things it doesn't share code with.

   The reader: the same values written by test/ply-fixture.js's own writer in
   ASCII, little- and big-endian binary, read back in chunks broken at every
   size from one byte up, must come back as written (the properties it skips,
   the elements after, the lists, the faces fanned). Every colour encoding
   against the formula written out here. `parseNum` against Number() on
   random decimals of every shape. Every refusal a file can earn.

   The cloud: `pointsDepth` against a dense oracle with its own arithmetic
   (the fit written again, each point stamped into a grid, colours summed per
   voxel, the grid made a DAG by `fromDense`, so the same voxels are the same
   id, and the words in a Morton order the oracle computes bit by bit).

   The mesh: `plyMesh` is glb-core's G for a .glb of the same triangles with
   its colours as COLOR_0, and `convertPly` writes the same files as
   `convertGlb` of that .glb. The CLI (experiments/ply-vdag.mjs) writes the
   core's bytes.

   Then **mutants of ply-core.js's text** (the walk-core way): each one
   string replaced, imported from a temp file, and the suite run against it,
   which must fail. A mutant's text must occur exactly once. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createStore, createCounts } from '../dag-core.js';
import { rgb8 } from '../attr-core.js';
import { readVdag } from '../vdag-core.js';
import * as REAL from '../convert/ply-core.js';
import { convertPly, convertGlb, nameOf } from '../convert/convert-core.js';
import { parseGlb, glbImages, glbMesh } from '../experiments/glb-core.mjs';
import { writePly, cloud, cloudElements, mesh, meshGlb, rng } from './ply-fixture.js';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..');
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
async function* chunked(bytes, size){
  for (let o = 0; o < bytes.length; o += size) yield bytes.slice(o, o + size);
}
// Sizes that break the file everywhere: one byte, primes, and the whole file.
const SIZES = [1, 2, 3, 7, 13, 64, 509, 4096, 1 << 30];

/* ---- what the fixture wrote, read off its own rows ------------------------------------ */
const CLOUD = (() => {
  const [v] = cloudElements(), xyz = [], rgb = [];
  for (const r of v.rows){ xyz.push(r[1], r[3], r[6]); rgb.push(r[2], r[5], r[7]); }
  return { n: v.rows.length, xyz, rgb };
})();

/* ---- the oracle: a cloud to a dense grid, by its own arithmetic ----------------------- */
function denseCloud(xyz, rgb, D){
  const pts = [];
  for (let i = 0; i < xyz.length / 3; i++){
    const p = [xyz[3 * i], xyz[3 * i + 1], xyz[3 * i + 2]];
    if (p.every(Number.isFinite)) pts.push([p, rgb ? [rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2]] : null]);
  }
  const lo = [0, 1, 2].map(a => Math.min(...pts.map(([p]) => p[a]))), hi = [0, 1, 2].map(a => Math.max(...pts.map(([p]) => p[a])));
  const side = 2 ** D, ext = Math.max(...[0, 1, 2].map(a => hi[a] - lo[a])), s = 0.92 * side / ext;
  // Centred in x and z, 4% up in y, nudged off the grid: glb-core's place, read off its comment.
  const at = a => (a === 1 ? 0.04 * side : (side - (hi[a] - lo[a]) * s) / 2) - lo[a] * s + 0.0137 * Math.SQRT2 * (a + 1);
  const off = [at(0), at(1), at(2)], occ = new Uint8Array(side ** 3), sums = new Map();
  for (const [p, c] of pts){
    const v = p.map((x, a) => Math.floor(x * s + off[a]));
    assert.ok(v.every(x => x >= 0 && x < side), 'a point outside the world');
    const k = v[0] + side * (v[1] + side * v[2]);
    occ[k] = 1;
    if (c){ const t = sums.get(k) ?? [0, 0, 0, 0]; t[0] += c[0]; t[1] += c[1]; t[2] += c[2]; t[3]++; sums.set(k, t); }
  }
  // Morton order by bits: x bit b at 3b, y at 3b + 1, z at 3b + 2.
  const morton = k => { const x = k % side, y = Math.floor(k / side) % side, z = Math.floor(k / side / side); let m = 0; for (let b = 0; b < D; b++) m += ((x >> b & 1) + 2 * (y >> b & 1) + 4 * (z >> b & 1)) * 8 ** b; return m; };
  const order = [...occ.keys()].filter(k => occ[k]).sort((a, b) => morton(a) - morton(b));
  const words = rgb ? order.map(k => { const t = sums.get(k); return rgb8(t[0] / t[3], t[1] / t[3], t[2] / t[3]); }) : null;
  return { occ, side, voxels: order.length, words, lo: lo.map((v, a) => v * s + off[a]), hi: hi.map((v, a) => v * s + off[a]) };
}

/* ---- the suite: everything ply-core promises, against module M ------------------------- */
async function suite(M, { quick = false } = {}){
  // parseNum is Number(), on random decimals of every shape.
  const r = rng(11), digits = n => Array.from({ length: n }, () => (r() * 10) | 0).join('');
  const tokens = ['0', '-0', '+5', '1.', '.5', '-.25', '1e5', '1E-5', '2.5e+3', '007', '0.000', '123456789012345', '1234567890123456', '9007199254740993',
    '0.1', '0.3', '1e22', '1e23', '1e-22', '1e-23', '4.9e-324', '1.7976931348623157e308', '1e400', '-1e-400'];
  for (let i = 0; i < (quick ? 3000 : 30000); i++){
    const sign = ['', '-', '+'][(r() * 3) | 0], a = digits((r() * 12) | 0), b = r() < 0.7 ? digits((r() * 20) | 0) : null;
    let t = sign + (r() < 0.2 ? '0'.repeat((r() * 4) | 0) : '') + a + (b !== null ? '.' + b : '');
    if (!/\d/.test(t)) t += '0';
    if (r() < 0.4) t += (r() < 0.5 ? 'e' : 'E') + ['', '-', '+'][(r() * 3) | 0] + ((r() * 40) | 0);
    tokens.push(t);
  }
  const bytes = s => Buffer.from(s, 'latin1');
  for (const t of tokens){ const b = bytes(t), v = M.parseNum(b, 0, b.length); assert.ok(Object.is(v, Number(t)), `parseNum(${t}) = ${v}, not ${Number(t)}`); }
  for (const t of ['nan', '-nan', '-nan(ind)', 'x', '1.5x', '0x10', '--1', '1e', 'e5', '.', '-', '1..2', '1e+']) assert.ok(Number.isNaN(M.parseNum(bytes(t), 0, t.length)), `${t} isn't NaN`);
  assert.equal(M.parseNum(bytes('inf'), 0, 3), Infinity);
  assert.equal(M.parseNum(bytes('-Infinity'), 0, 9), -Infinity);

  // The cloud, in every encoding and broken at every size, reads back as written.
  for (const format of ['ascii', 'le', 'be']){
    const file = cloud(format, format === 'ascii' ? { eol: '\r\n' } : {});
    for (const size of quick ? [1, 7, 4096] : SIZES){
      const P = await M.readPly(chunked(file, size));
      assert.equal(P.n, CLOUD.n);
      assert.ok(P.xyz instanceof Float32Array);
      assert.deepEqual(Array.from(P.xyz), CLOUD.xyz, `${format}, chunks of ${size}: the points`);
      assert.deepEqual(Array.from(P.rgb), CLOUD.rgb, `${format}, chunks of ${size}: the colours`);
      assert.equal(P.tris, null);
      assert.equal(P.colour, 'vertex');
      assert.deepEqual(P.comments, ['test/ply-fixture.js: a cloud', 'written before end_header, on purpose']);
    }
  }

  // Colours in every encoding the reader knows, coordinates signed shorts and doubles.
  const f = Math.fround, C0 = 1 / (2 * Math.sqrt(Math.PI)), byte = c => Math.min(255, Math.max(0, Math.round(c)));
  const variants = [
    ['ushort', ['red', 'green', 'blue'], 'ushort', () => (r() * 65536) | 0, v => byte(v * 255 / 65535)],
    ['float', ['r', 'g', 'b'], 'float', () => f(r() * 1.2 - 0.1), v => byte(v * 255)],
    ['double', ['diffuse_red', 'diffuse_green', 'diffuse_blue'], 'double', () => r(), v => byte(v * 255)],
    ['splat', ['f_dc_0', 'f_dc_1', 'f_dc_2'], 'float', () => f(r() * 4 - 2), v => byte(127.5 + v * 255 * C0)],
  ];
  for (const [what, names, type, gen, want] of variants) for (const format of ['ascii', 'le', 'be']){
    const rows = Array.from({ length: 40 }, (_, i) => [i * 37 % 200 - 100, 0 - i * 11 % 300, i - 20, gen(), gen(), gen()]);
    const el = { name: 'vertex', props: [{ name: 'x', type: 'short' }, { name: 'y', type: 'int16' }, { name: 'z', type: 'char' }, ...names.map(name => ({ name, type }))], rows };
    const P = await M.readPly(chunked(writePly(format, [el]), 5));
    assert.deepEqual(Array.from(P.xyz), rows.flatMap(r => r.slice(0, 3)), `${what} ${format}: signed coordinates`);
    assert.deepEqual(Array.from(P.rgb), rows.flatMap(r => r.slice(3).map(want)), `${what} ${format}: colours`);
    assert.equal(P.colour, what === 'splat' ? 'splat' : 'vertex');
  }
  // Doubles stay doubles: survey coordinates keep their millimetres.
  const far = [[500000.123456789, 4649776.987654321, 312.25], [500010.5, 4649780.000001, 300.125]];
  for (const format of ['ascii', 'be']){
    const P = await M.readPly(chunked(writePly(format, [{ name: 'vertex', props: ['x', 'y', 'z'].map(name => ({ name, type: 'double' })), rows: far }]), 3));
    assert.ok(P.xyz instanceof Float64Array);
    assert.deepEqual(Array.from(P.xyz), far.flat());
    assert.equal(P.rgb, null);
  }

  // The mesh: faces fanned, the short ones skipped, in every encoding and index type.
  const glbG = (() => { const g = meshGlb(), { J, BIN } = parseGlb(g); return glbMesh(J, BIN, glbImages(J, BIN)); })();
  for (const format of ['ascii', 'le', 'be']) for (const indexType of ['int', 'uint', 'ushort']){
    const P = await M.readPly(chunked(mesh(format, { indexType }), quick ? 64 : 3));
    assert.equal(P.nt, 13);
    assert.equal(P.polygons, 9);
    assert.ok(P.notes.some(n => /2 faces with fewer than three corners skipped/.test(n)), P.notes.join());
    const G = M.plyMesh(P);
    assert.deepEqual(Array.from(G.P), Array.from(glbG.P), `${format} ${indexType}: the corners aren't the .glb's`);
    assert.deepEqual(Array.from(G.CO), Array.from(glbG.CO), `${format} ${indexType}: the colours aren't the .glb's`);
    assert.deepEqual(Array.from(G.MAT), Array.from(glbG.MAT));
    assert.deepEqual([G.materials, G.images], [glbG.materials, glbG.images]);
  }

  // Refusals: each says what's wrong.
  const read = b => M.readPly(chunked(b instanceof Uint8Array ? b : Buffer.from(b, 'latin1'), 4096));
  const vtx = 'element vertex 2\nproperty float x\nproperty float y\nproperty float z\n';
  const bad = [
    ['', /an empty file/],
    ['solid foo\n', /not a PLY file/],
    ['ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\n', /no end_header/],
    ['ply\nformat binary_middle_endian 1.0\n' + vtx + 'end_header\n', /a format this doesn't read/],
    ['ply\n' + vtx + 'end_header\n0 0 0 1 1 1\n', /no format line/],
    ['ply\nformat ascii 1.0\nelement vertex 2\nproperty float3 x\nend_header\n', /a bad property/],
    ['ply\nformat ascii 1.0\nproperty float x\nend_header\n', /a property before any element/],
    ['ply\nformat ascii 1.0\nelement vertex -2\nend_header\n', /a bad element line/],
    ['ply\nformat ascii 1.0\nelement vertex 99999999999\nproperty float x\nend_header\n', /more than this reads/],
    ['ply\nformat ascii 1.0\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n3 0 1 2\n', /no vertex element/],
    ['ply\nformat ascii 1.0\nelement vertex 0\nproperty float x\nend_header\n', /no vertices/],
    ['ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nend_header\n0 0\n', /no x, y and z/],
    ['ply\nformat ascii 1.0\n' + vtx + 'element face 1\nproperty uchar n\nend_header\n0 0 0 1 1 1 3\n', /no vertex_indices/],
    ['ply\nformat ascii 1.0\n' + vtx + 'end_header\n0 0 0 1 1\n', /ends early, at vertex 1 of 2/],
    ['ply\nformat ascii 1.0\n' + vtx + 'element face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0 1 1 1 3 0 1 2\n', /face 0 names vertex 2 of 2/],
    ['ply\nformat ascii 1.0\n' + vtx + 'element face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0 1 1 1 3 0 1 -1\n', /names vertex -1/],
    ['ply\nformat ascii 1.0\n' + vtx + 'element face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0 1 1 1 -3 0 1 1\n', /a list of -3 items/],
    ['ply\nformat ascii 1.0\nbogus line\n' + vtx + 'end_header\n', /a line this doesn't know/],
    ['ply\nformat ascii 1.0\ncomment ' + 'x'.repeat(1.2e6) + '\n', /no end_header in the first megabyte/],
  ];
  for (const [text, re] of bad) await assert.rejects(read(text), re, `${JSON.stringify(text.slice(0, 60))} should be refused with ${re}`);
  // A binary file cut short, wherever it's cut, says so.
  const le = cloud('le');
  for (const cut of [le.length - 1, le.length - 7, le.length - 300]) await assert.rejects(read(le.subarray(0, cut)), /ends early/);
  // Data after the last element is noted, not refused.
  assert.ok((await read(Buffer.concat([Buffer.from(cloud('ascii')), Buffer.from('1 2 3\n')]))).notes.some(n => /bytes after the last element ignored/.test(n)));

  // fromMorton is fromDense, on random grids with whole blocks filled (the solid shortcut).
  for (const D of [1, 3, 5]){
    const side = 2 ** D, occ = new Uint8Array(side ** 3), st = createStore();
    for (let i = 0; i < occ.length; i++) occ[i] = r() < 0.3 ? 1 : 0;
    for (let k = 0; k < 3 && D >= 2; k++){ const bx = ((r() * side / 2) | 0) & ~1, by = ((r() * side / 2) | 0) & ~1, bz = ((r() * side / 2) | 0) & ~1; for (let z = 0; z < 2; z++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) occ[bx + x + side * (by + y + side * (bz + z))] = 1; }
    if (D === 1) occ.fill(1);
    const keys = [];
    for (let i = 0; i < occ.length; i++) if (occ[i]){ const x = i % side, y = (i / side | 0) % side, z = i / side / side | 0; let m = 0; for (let b = 0; b < D; b++) m += ((x >> b & 1) | (y >> b & 1) << 1 | (z >> b & 1) << 2) * 8 ** b; keys.push(m); }
    keys.sort((a, b) => a - b);
    assert.equal(M.fromMorton(st, Uint32Array.from(keys), keys.length, D), st.fromDense(occ, side).root, `fromMorton at D = ${D}`);
  }

  // The cloud's voxels and words against the dense oracle.
  for (const D of quick ? [6] : [5, 6, 7]){
    const P = await M.readPly(chunked(cloud('le'), 4096)), box = M.pointBox(P), st = createStore();
    assert.equal(box.kept, CLOUD.n - 2);
    const got = M.pointsDepth(P, box, D, st), want = denseCloud(CLOUD.xyz, CLOUD.rgb, D);
    assert.equal(got.root, st.fromDense(want.occ, want.side).root, `D = ${D}: not the oracle's voxels`);
    assert.equal(got.voxels, want.voxels);
    assert.ok(got.voxels < box.kept, 'no voxel holds two points: the colour mean goes untested');
    assert.deepEqual(Array.from(got.words), want.words, `D = ${D}: not the oracle's words`);
    assert.deepEqual([got.M.lo, got.M.hi, got.M.side], [want.lo, want.hi, want.side]);
    assert.equal(createCounts(st).of(got.root), want.voxels);
    assert.equal(M.pointsDepth(P, box, D, createStore(), { bake: false }).words, null);
  }
}

test('ply-core: the reader, the numbers, the cloud and the mesh against their oracles', { timeout: 300000 }, async () => {
  await suite(REAL);
});

/* ---- convertPly, through the page's core and the CLI -------------------------------------- */
test('convertPly: a cloud\'s files, in any encoding; stages, progress, names, no colour', { timeout: 120000 }, async () => {
  const runs = [];
  for (const format of ['ascii', 'le', 'be']){
    const file = cloud(format), stages = [], fracs = [];
    const got = await convertPly(chunked(file, 1000), { name: 'cloud', depths: [6, 7], size: file.length,
      onStage: (D, s) => stages.push(`${D}:${s}`), onProgress: f => fracs.push(f) });
    assert.deepEqual(stages, ['null:reading', ...[6, 7].flatMap(D => ['points', 'writing', 'checking', 'picture', null].map(s => `${D}:${s}`))]);
    assert.ok(fracs.length === Math.ceil(file.length / 1000) && fracs.every((f, i) => i === 0 || f >= fracs[i - 1]) && fracs.at(-1) === 1, `progress: ${fracs.slice(-3)}`);
    assert.equal(got.asset.kind, 'points');
    assert.equal(got.asset.points, CLOUD.n);
    assert.equal(got.asset.kept, CLOUD.n - 2);
    assert.ok(got.asset.notes.some(n => /2 points with no finite place dropped/.test(n)));
    runs.push(got);
  }
  for (const [k, w] of runs[0].worlds.entries()){
    assert.ok(same(w.bytes, runs[1].worlds[k].bytes) && same(w.bytes, runs[2].worlds[k].bytes), `D = ${w.D}: the encodings give different files`);
    assert.equal(w.file, `cloud-d${w.D}.vdag`);
    const want = denseCloud(CLOUD.xyz, CLOUD.rgb, w.D), { worlds: [back] } = await readVdag(w.bytes);
    assert.equal(back.voxels, want.voxels);
    assert.equal(back.colourStatus, 'baked');
    assert.equal(w.skin, want.voxels);
    assert.ok(w.thumb.rgba.some((v, i) => i % 4 === 3 && v === 255));
  }
  // Eight bits, and no bake.
  const eight = await convertPly(chunked(cloud('le'), 1 << 20), { name: 'cloud', depths: [6], bits: 8 });
  assert.equal(eight.worlds[0].bits, 8);
  assert.ok(!same(eight.worlds[0].bytes, runs[0].worlds[0].bytes));
  const plain = await convertPly(chunked(cloud('le'), 1 << 20), { name: 'cloud', depths: [6], bake: false });
  assert.deepEqual([plain.worlds[0].skin, plain.worlds[0].bits, (await readVdag(plain.worlds[0].bytes)).worlds[0].colour], [0, 0, null]);
  // A cloud with no colour: the shape alone, and a note saying so.
  const bare = writePly('le', [{ name: 'vertex', props: ['x', 'y', 'z'].map(name => ({ name, type: 'float' })), rows: CLOUD.xyz.reduce((a, v, i) => (i % 3 ? a.at(-1).push(v) : a.push([v]), a), []) }]);
  const nc = await convertPly(chunked(bare, 999), { name: 'bare', depths: [6] });
  assert.ok(nc.asset.notes.some(n => /no colour in the file/.test(n)));
  const asPlain = await convertPly(chunked(cloud('le'), 1 << 20), { name: 'bare', depths: [6], bake: false });
  assert.ok(same(nc.worlds[0].bytes, asPlain.worlds[0].bytes), 'a cloud with no colour isn\'t the coloured cloud unbaked');
  assert.equal(nc.worlds[0].skin, 0);
  assert.equal(nc.worlds[0].voxels, denseCloud(CLOUD.xyz, null, 6).voxels);
  // Names and refusals.
  assert.equal(nameOf('/scans/Scan Final.PLY'), 'Scan Final');
  await assert.rejects(convertPly(chunked(cloud('le'), 4096), { depths: [11] }), /D = 11/);
  await assert.rejects(convertPly(chunked(cloud('le'), 4096), { bits: 7 }), /bits is 6 or 8/);
  const nowhere = writePly('ascii', [{ name: 'vertex', props: ['x', 'y', 'z'].map(name => ({ name, type: 'float' })), rows: [[NaN, 0, 0]] }]);
  await assert.rejects(convertPly(chunked(nowhere, 4096), { depths: [6] }), /no point with finite coordinates/);
});

test('convertPly: a mesh writes the files convertGlb writes of the same triangles', { timeout: 120000 }, async () => {
  for (const [what, opts] of [['six', { bits: 6 }], ['eight', { bits: 8 }], ['plain', { bake: false }]]){
    const want = await convertGlb(meshGlb(), { name: 'box', depths: [6, 7], ...opts });
    for (const format of ['ascii', 'be']){
      const stages = [];
      const got = await convertPly(chunked(mesh(format), 777), { name: 'box', depths: [6, 7], ...opts, onStage: (D, s) => stages.push(`${D}:${s}`) });
      assert.equal(got.asset.kind, 'mesh');
      assert.equal(got.asset.solid, 1);
      assert.equal(got.asset.components, 2);
      assert.equal(got.asset.vertexColours, true);
      assert.deepEqual(stages, ['null:reading', 'null:analysing', ...[6, 7].flatMap(D => [...(opts.bake === false ? ['shape'] : ['shape', 'skin', 'words']), 'writing', 'checking', 'picture', null].map(s => `${D}:${s}`))]);
      for (const [k, w] of want.worlds.entries()) assert.ok(same(got.worlds[k].bytes, w.bytes), `${what} ${format}, D = ${w.D}: not the .glb's file`);
    }
  }
  // No colour: the shape alone, as the .glb's unbaked file.
  const want = await convertGlb(meshGlb({ coloured: false }), { name: 'box', depths: [6], bake: false });
  const got = await convertPly(chunked(mesh('le', { coloured: false }), 4096), { name: 'box', depths: [6] });
  assert.ok(same(got.worlds[0].bytes, want.worlds[0].bytes));
  assert.ok(got.asset.notes.some(n => /no colour in the file/.test(n)));
});

test('experiments/ply-vdag.mjs writes the page\'s bytes', { timeout: 120000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ply-vdag-'));
  try {
    for (const [file, bytes] of [['Cloud Scan.ply', cloud('ascii')], ['box.ply', mesh('le')]]){
      writeFileSync(join(dir, file), bytes);
      const r = spawnSync(process.execPath, [join(ROOT, 'experiments/ply-vdag.mjs'), join(dir, file), '--D=6,7', `--out=${dir}`], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      const want = await convertPly(chunked(bytes, 65536), { name: nameOf(file), depths: [6, 7], thumbs: false });
      for (const w of want.worlds) assert.ok(same(readFileSync(join(dir, w.file)), w.bytes), `${file}, D = ${w.D}: the CLI's file isn't the page's`);
    }
    assert.deepEqual(readdirSync(dir).filter(f => f.endsWith('.vdag')).sort(), ['box-d6.vdag', 'box-d7.vdag', 'cloud-scan-d6.vdag', 'cloud-scan-d7.vdag']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/* ---- mutants ------------------------------------------------------------------------------ */
const MUTANTS = [
  ['fraction not scaled', 'e--; digits = true; k++;', 'digits = true; k++;'],
  ['inexact negative powers', 'else if (e < 0 && e >= -22) v = m / POW10[-e];', 'else if (e < 0 && e >= -22) v = m * Math.pow(10, e);'],
  ['long mantissas trusted', 'if (nd > 15) return Number(String.fromCharCode.apply(null, b.subarray(i, j)));', ''],
  ['exponent sign lost', 'if (b[k] === 45){ es = -1; k++; }', 'if (b[k] === 45){ k++; }'],
  ['always little-endian', "this.le = header.format === 'le';", 'this.le = true;'],
  ['shorts unsigned', 'case 2: v = dv.getInt16(o, le); break;', 'case 2: v = dv.getUint16(o, le); break;'],
  ['ASCII tail dropped', 'this.carry = b.slice(end);', 'this.carry = null;'],
  ['binary tail dropped', 'else this.carry = b.slice(o);', 'else this.carry = null;'],
  ['a strip, not a fan', 'T[o] = P[0]; T[o + 1] = P[i];', 'T[o] = P[i - 1]; T[o + 1] = P[i];'],
  ['one index too many', 'if (!(v >= 0 && v < nv && v === Math.floor(v)))', 'if (!(v >= 0 && v <= nv && v === Math.floor(v)))'],
  ['ushort as bytes', ': SIZE[p.t] === 1 ? 1 : 255 / (2 ** (8 * SIZE[p.t]) - 1);', ': 1;'],
  ['splat bias', 'p.scale = 255 * C0; p.bias = 127.5;', 'p.scale = 255 * C0; p.bias = 128;'],
  ['empty list', 'if (v === 0) this.endList(); else this.left = v;', 'this.left = v;'],
  ['doubles to float', 'const double = xyz.some(p => p.t === 7);', 'const double = false;'],
  ['end_header inside a line', 'if (i && b[i - 1] !== 10) continue;', ''],
  ['blue is red', 'words[u] = rgb8(r / c, g / c, b / c);', 'words[u] = rgb8(r / c, g / c, r / c);'],
  ['first point\'s colour', 'if (words){ const q = 3 * I[j]; r += rgb[q];', 'if (words && j === i){ const q = 3 * I[j]; r += rgb[q];'],
  ['the floor at 5%', '(a === 1 ? 0.04 * side :', '(a === 1 ? 0.05 * side :'],
  ['infinities kept', 'if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) continue;\n    kept++;', 'kept++;'],
  ['a run past its child', 'while (b < hi && keys[b] < lim) b++;', 'while (b < hi && keys[b] <= lim) b++;'],
  ['one radix pass short', 'for (let shift = 0; shift < bits; shift += 11){', 'for (let shift = 0; shift < bits - 11; shift += 11){'],
  ['sRGB as linear', 'Math.pow(c / 255, 2.2)', 'c / 255'],
];

test('every mutant of ply-core.js is caught', { timeout: 600000 }, async t => {
  const src = readFileSync(join(ROOT, 'convert/ply-core.js'), 'utf8');
  // Beside the real one, so its relative imports resolve.
  const dir = mkdtempSync(join(ROOT, 'convert', '.ply-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ply-core.js`);
      const file = join(dir, `ply-mutant-${k}.js`);
      writeFileSync(file, src.replace(from, to).replaceAll("from '../", "from '../../"));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { await suite(M, { quick: true }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 160)}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
