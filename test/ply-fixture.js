/* PLY files made here, for test/ply-core.test.js and test/browser/convert.test.js,
   so neither needs the user's files (which are large and not in the repo).

   `writePly` writes any schema in any of the three encodings, so the reader's
   promise (the same arrays whatever the encoding and wherever the chunks
   break) can be held on one set of values. Floats are written as the float32
   they'll be read into (`fround`), and in ASCII as JavaScript prints that
   double, which reads back as the same double.

   The fixtures:
     - `cloud`: a coloured point cloud in three clumps, with properties the
       reader must skip around (normals, alpha, a double, a list) and an
       element after the vertices, plus a NaN point and an infinite one;
     - `mesh`: a lopsided closed box (each side one quad, cut into a fan) and
       an open triangle, with vertex colours, and `meshGlb`, the same
       triangles as a .glb with the colours as glTF holds them (linear
       float32), which must convert to the same file;
     - `bigCloud`: an ASCII cloud of any size streamed to disk, for the page's
       large-file test. Deterministic: the same bytes every run.
   And for the answers to convert.md §PLY's questions (2026-11-18):
     - `splat`: Gaussian splats (f_dc colours, a logit opacity, sizes and a
       turn the reader skips) in clumps, and floaters far off with low
       opacity, for the opacity threshold;
     - `texturedMesh` / `texturedGlb`: the box with two TextureFiles, a
       face's texcoord list (before or after its vertices) or a vertex's
       u, v, a texnumber a face (one past the last texture), and the same
       triangles as a .glb with v flipped, which must convert to the same
       file; `boxTextures` are the two PNGs;
     - `sphereMesh`: a UV sphere of small triangles with vertex colours,
       for the colour from a scan's vertices. */
import { createWriteStream } from 'node:fs';
import { glb, png, rgbaTexture } from './glb-fixture.js';

const SIZE = { char: 1, uchar: 1, short: 2, ushort: 2, int: 4, uint: 4, float: 4, double: 8, int8: 1, uint8: 1, int16: 2, uint16: 2, int32: 4, uint32: 4, float32: 4, float64: 8 };
const SET = { char: 'setInt8', uchar: 'setUint8', short: 'setInt16', ushort: 'setUint16', int: 'setInt32', uint: 'setUint32', float: 'setFloat32', double: 'setFloat64' };
const canon = t => ({ int8: 'char', uint8: 'uchar', int16: 'short', uint16: 'ushort', int32: 'int', uint32: 'uint', float32: 'float', float64: 'double' }[t] ?? t);
const FMT = { ascii: 'ascii', le: 'binary_little_endian', be: 'binary_big_endian' };

/* elements: [{ name, props: [{ name, type } | { name, list: [countType, itemType] }], rows: [[value | [items]], ...] }] */
export function writePly(format, elements, { comments = [], eol = '\n' } = {}){
  const head = ['ply', `format ${FMT[format]} 1.0`, ...comments.map(c => `comment ${c}`)];
  for (const e of elements){
    head.push(`element ${e.name} ${e.rows.length}`);
    for (const p of e.props) head.push(p.list ? `property list ${p.list[0]} ${p.list[1]} ${p.name}` : `property ${p.type} ${p.name}`);
  }
  head.push('end_header');
  const header = Buffer.from(head.join(eol) + eol, 'latin1');
  if (format === 'ascii'){
    const lines = [];
    for (const e of elements) for (const r of e.rows) lines.push(r.map(v => Array.isArray(v) ? [v.length, ...v].join(' ') : String(v)).join(' '));
    return new Uint8Array(Buffer.concat([header, Buffer.from(lines.join(eol) + eol, 'latin1')]));
  }
  let n = 0;
  for (const e of elements) for (const r of e.rows) r.forEach((v, k) => { const p = e.props[k]; n += p.list ? SIZE[p.list[0]] + v.length * SIZE[p.list[1]] : SIZE[p.type]; });
  const body = new DataView(new ArrayBuffer(n)), le = format === 'le';
  let o = 0;
  const put = (t, v) => { t = canon(t); body[SET[t]](o, v, le); o += SIZE[t]; };
  for (const e of elements) for (const r of e.rows) r.forEach((v, k) => {
    const p = e.props[k];
    if (p.list){ put(p.list[0], v.length); for (const x of v) put(p.list[1], x); } else put(p.type, v);
  });
  return new Uint8Array(Buffer.concat([header, Buffer.from(body.buffer)]));
}

// A small deterministic generator (an LCG's top bits), so fixtures are the same every run.
export function rng(seed = 1){
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
}

/* A coloured cloud: n points in three clumps of different sizes, so voxels
   hold anything from one point to dozens, and a NaN and an infinite point
   (dropped). Properties around the ones read, in a jumbled order. */
export function cloudElements(n = 600, seed = 7){
  const r = rng(seed), rows = [];
  const clumps = [[0, 0, 0, 1.0], [2.5, 0.4, -0.6, 0.4], [-1.2, 1.8, 0.9, 0.15]];
  for (let i = 0; i < n; i++){
    const [cx, cy, cz, w] = clumps[i % 3], f = v => Math.fround(v);
    const x = f(cx + (r() - 0.5) * w * 2), y = f(cy + (r() - 0.5) * w), z = f(cz + (r() - 0.5) * w * 1.5);
    rows.push([f(r()), x, (r() * 255) | 0, y, f(r() - 0.5), (r() * 255) | 0, z, (r() * 255) | 0, 255, r() * 1e3, [i & 7, i % 5]]);
  }
  rows.push([0, NaN, 1, 0, 0, 2, 0, 3, 255, 0, []]);
  rows.push([0, 1, 1, Infinity, 0, 2, 0, 3, 255, 0, [1]]);
  return [
    { name: 'vertex', props: [{ name: 'nx', type: 'float' }, { name: 'x', type: 'float' }, { name: 'red', type: 'uchar' }, { name: 'y', type: 'float32' },
      { name: 'ny', type: 'float' }, { name: 'green', type: 'uint8' }, { name: 'z', type: 'float' }, { name: 'blue', type: 'uchar' }, { name: 'alpha', type: 'uchar' },
      { name: 'quality', type: 'double' }, { name: 'tags', list: ['uchar', 'short'] }], rows },
    { name: 'edge', props: [{ name: 'vertex1', type: 'int' }, { name: 'vertex2', type: 'int' }], rows: [[0, 1], [1, 2]] },
  ];
}
export const cloud = (format, opts) => writePly(format, cloudElements(), { comments: ['test/ply-fixture.js: a cloud', 'written before end_header, on purpose'], ...opts });

/* A mesh: a closed lopsided box, each side a quad (fanned into two
   triangles), and one open triangle off to the side, with a two-gon and an
   empty face between (skipped), every vertex its own colour. */
const BOX = (() => {
  const lo = [-0.5, 0, -0.35], hi = [0.5, 1.6, 0.35], V = [];
  for (let k = 0; k < 8; k++) V.push([k & 1 ? hi[0] : lo[0], k & 2 ? hi[1] : lo[1], k & 4 ? hi[2] : lo[2]]);
  V.push([0.9, 0.1, -0.3], [1.4, 0.2, -0.2], [1.1, 0.9, 0.25]);
  // Outward quads, corner order as a fan from the first.
  const F = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5], [8, 9, 10], [8, 9], []];
  return { V, F };
})();
const colourOf = v => [(v * 53 + 20) & 255, (v * 97 + 140) & 255, (v * 31 + 70) & 255];
export function meshElements({ coloured = true, indexType = 'int' } = {}){
  const f = Math.fround;
  return [
    { name: 'vertex', props: [{ name: 'x', type: 'float' }, { name: 'y', type: 'float' }, { name: 'z', type: 'float' },
      ...(coloured ? [{ name: 'red', type: 'uchar' }, { name: 'green', type: 'uchar' }, { name: 'blue', type: 'uchar' }] : [])],
      rows: BOX.V.map((p, v) => [...p.map(f), ...(coloured ? colourOf(v) : [])]) },
    { name: 'face', props: [{ name: 'flags', type: 'uchar' }, { name: 'vertex_indices', list: ['uchar', indexType] }], rows: BOX.F.map((c, i) => [i, c]) },
  ];
}
export const mesh = (format, opts = {}) => writePly(format, meshElements(opts), { comments: ['test/ply-fixture.js: a box'] });
// The same triangles as a .glb, no material, the colours linear as glTF's COLOR_0 holds them.
export function meshGlb({ coloured = true } = {}){
  const positions = [], colors = [], indices = [];
  for (const c of BOX.F){
    if (c.length < 3) continue;
    for (let i = 1; i + 1 < c.length; i++) for (const v of [c[0], c[i], c[i + 1]]){
      indices.push(positions.length / 3);
      positions.push(...BOX.V[v]);
      colors.push(...colourOf(v).map(b => Math.fround(Math.pow(b / 255, 2.2))));
    }
  }
  return glb({ meshes: [{ positions, indices, ...(coloured ? { colors } : {}) }], materials: [], nodes: [{ mesh: 0 }], scene: [0] });
}

/* A large ASCII cloud straight to disk: n points on a lumpy shell, six
   decimals a coordinate, coloured by place. 36 bytes or so a point, so
   n = 3.7 million is 130 MB. */
export async function bigCloud(path, n){
  const out = createWriteStream(path), r = rng(3);
  const write = s => new Promise(res => { if (out.write(s)) res(); else out.once('drain', res); });
  await write(['ply', 'format ascii 1.0', 'comment test/ply-fixture.js: a big cloud', `element vertex ${n}`,
               'property float x', 'property float y', 'property float z', 'property uchar red', 'property uchar green', 'property uchar blue', 'end_header', ''].join('\n'));
  const BATCH = 50000;
  for (let i = 0; i < n; i += BATCH){
    let s = '';
    for (let k = i; k < Math.min(n, i + BATCH); k++){
      const u = r() * 2 - 1, t = r() * 2 * Math.PI, q = Math.sqrt(1 - u * u), rad = 1 + 0.15 * Math.sin(5 * t) * q;
      const x = rad * q * Math.cos(t), y = rad * u, z = rad * q * Math.sin(t);
      s += `${x.toFixed(6)} ${y.toFixed(6)} ${z.toFixed(6)} ${(x * 120 + 128) | 0} ${(y * 120 + 128) | 0} ${(z * 120 + 128) | 0}\n`;
    }
    await write(s);
  }
  await new Promise(res => out.end(res));
}

/* Splats: clumps of opaque ones, and floaters off to one side, faint. A
   splat's opacity is a logit (sigmoid gives its alpha): a row's
   `opacity` is drawn so some of each kind fall either side of the
   thresholds the test uses. */
export function splatElements(n = 300, seed = 5){
  const r = rng(seed), f = v => Math.fround(v), rows = [];
  for (let i = 0; i < n; i++){
    const floater = i % 6 === 5, w = floater ? 0.3 : 0.6;
    const c = floater ? [4 + r() * 2, 3 * r(), -2 + r()] : [(i % 2) * 1.5, 0.5 * (i % 3), 0];
    const op = floater ? r() * 4 - 5 : r() * 6 - 1;
    rows.push([f(c[0] + (r() - 0.5) * w), f(c[1] + (r() - 0.5) * w), f(c[2] + (r() - 0.5) * w), 0, 0, 0,
               f(r() * 3 - 1.5), f(r() * 3 - 1.5), f(r() * 3 - 1.5), f(op), f(-3 - r()), f(-3 - r()), f(-3 - r()), 1, 0, 0, 0]);
  }
  const names = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
  return [{ name: 'vertex', props: names.map(name => ({ name, type: 'float' })), rows }];
}
export const splat = format => writePly(format, splatElements());

/* The box textured: faces in texture order (texture 0's, then 1's, then
   the open triangle on texnumber 2, which isn't there), so the .glb can
   hold them in the same order as one primitive a material. Texture
   corners are sixteenths, so 1 − v is exact in float32 too. */
const TEX_FACES = [[[0, 2, 3, 1], 0], [[4, 5, 7, 6], 0], [[0, 1, 5, 4], 0], [[2, 6, 7, 3], 1], [[0, 4, 6, 2], 1], [[1, 3, 7, 5], 1], [[8, 9, 10], 2], [[8, 9], 0], [[], 1]];
const cornerUV = (f, k) => [((f * 3 + k * 5) % 15 + 0.5) / 16, ((f * 7 + k * 3) % 13 + 1) / 16];
export function boxTextures(){
  return [png(16, 16, 6, rgbaTexture(16, 16)), png(8, 8, 2, Uint8Array.from({ length: 8 * 8 * 3 }, (_, i) => (i * 37 + (i >> 3) * 11) & 255))];
}
/* `uvAt`: 'face' (a texcoord list a face, after its vertices or `before`
   them) or 'vertex' (u, v on the vertices: each vertex its own corners, so
   the box's vertices are unwelded and every face has its own). */
export function texturedElements({ uvAt = 'face', before = false, coloured = true } = {}){
  const f = Math.fround;
  if (uvAt === 'vertex'){
    const rows = [], faces = [];
    for (const [fi, [c, t]] of TEX_FACES.entries()){
      const ids = c.map((v, k) => { rows.push([...BOX.V[v].map(f), ...cornerUV(fi, k).map(f), ...(coloured ? colourOf(v) : [])]); return rows.length - 1; });
      faces.push([ids, t]);
    }
    return [
      { name: 'vertex', props: [...['x', 'y', 'z', 's', 't'].map(name => ({ name, type: 'float' })), ...(coloured ? ['red', 'green', 'blue'].map(name => ({ name, type: 'uchar' })) : [])], rows },
      { name: 'face', props: [{ name: 'vertex_indices', list: ['uchar', 'int'] }, { name: 'texnumber', type: 'int' }], rows: faces.map(([ids, t]) => [ids, t]) },
    ];
  }
  const tc = { name: 'texcoord', list: ['uchar', 'float'] }, vi = { name: 'vertex_indices', list: ['uchar', 'int'] };
  return [
    { name: 'vertex', props: [{ name: 'x', type: 'float' }, { name: 'y', type: 'float' }, { name: 'z', type: 'float' },
      ...(coloured ? [{ name: 'red', type: 'uchar' }, { name: 'green', type: 'uchar' }, { name: 'blue', type: 'uchar' }] : [])],
      rows: BOX.V.map((p, v) => [...p.map(f), ...(coloured ? colourOf(v) : [])]) },
    { name: 'face', props: before ? [tc, { name: 'texnumber', type: 'uchar' }, vi] : [vi, { name: 'texnumber', type: 'uchar' }, tc],
      rows: TEX_FACES.map(([c, t], fi) => { const uv = c.flatMap((_, k) => cornerUV(fi, k).map(f)); return before ? [uv, t, c] : [c, t, uv]; }) },
  ];
}
export const texturedMesh = (format, opts = {}) => writePly(format, texturedElements(opts),
  { comments: ['test/ply-fixture.js: a textured box', ...(opts.textures ?? ['box texture.png', 'trim.png']).map(t => `TextureFile ${t}`)] });
// The same triangles as a .glb: one primitive a texture (the open triangle none), v flipped, no COLOR_0.
export function texturedGlb(){
  const meshes = [0, 1, 2].map(() => ({ positions: [], uvs: [], indices: [] }));
  for (const [fi, [c, t]] of TEX_FACES.entries()){
    if (c.length < 3) continue;
    for (let i = 1; i + 1 < c.length; i++) for (const k of [0, i, i + 1]){
      const m = meshes[t], [u, v] = cornerUV(fi, k);
      m.indices.push(m.positions.length / 3); m.positions.push(...BOX.V[c[k]]); m.uvs.push(u, 1 - v);
    }
  }
  const [t0, t1] = boxTextures();
  return glb({
    meshes: meshes.map((m, i) => ({ ...m, ...(i < 2 ? { material: i } : {}) })),
    materials: ['box texture.png', 'trim.png'].map((name, i) => ({ name, pbrMetallicRoughness: { baseColorTexture: { index: i } } })),
    images: [{ bytes: t0, mimeType: 'image/png' }, { bytes: t1, mimeType: 'image/png' }],
    nodes: [{ mesh: 0 }, { mesh: 1 }, { mesh: 2 }], scene: [0, 1, 2],
  });
}

/* A UV sphere of seg × seg/2 quads (fanned by the reader), coloured by
   place: the vertices of a scan, a voxel or a few apart at D = 6–7. */
export function sphereElements(seg = 48){
  const rows = [], faces = [], rings = seg / 2, f = v => Math.fround(v);
  for (let j = 0; j <= rings; j++) for (let i = 0; i < seg; i++){
    const th = Math.PI * j / rings, ph = 2 * Math.PI * i / seg, x = Math.sin(th) * Math.cos(ph), y = Math.cos(th), z = Math.sin(th) * Math.sin(ph);
    rows.push([f(x), f(y * 0.8), f(z), (x * 120 + 128) | 0, (y * 120 + 128) | 0, ((i * 53) ^ (j * 29)) & 255]);
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++){
    const a = j * seg + i, b = j * seg + (i + 1) % seg;
    faces.push([[a, a + seg, b + seg, b]]);
  }
  return [
    { name: 'vertex', props: [...['x', 'y', 'z'].map(name => ({ name, type: 'float' })), ...['red', 'green', 'blue'].map(name => ({ name, type: 'uchar' }))], rows },
    { name: 'face', props: [{ name: 'vertex_indices', list: ['uchar', 'int'] }], rows: faces },
  ];
}
export const sphereMesh = (format, seg) => writePly(format, sphereElements(seg));
