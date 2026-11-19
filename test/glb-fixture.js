/* A small glTF binary made here, for test/convert-core.test.js and
   test/browser/convert.test.js, so neither needs test-3d-models/ (gitignored).

   What it holds is what the converter's paths need, not what looks good:
     - a lopsided box (closed, so solid), textured by an RGBA PNG whose rows
       use all five filter types in turn (the script's own encodePng writes
       filter 0 only, and real exporters use the others), placed by a TRS
       node turned about y;
     - an open sheet (surface only) coloured by its factor, a child node
       with a translation, so the matrices compose;
     - an alpha-cutout card (MASK) whose texture is a palette PNG with tRNS,
       half its texels clear, placed by a matrix.
   `png` writes any of PNG's 8-bit colour types with chosen filters, for the
   decode test. Deterministic: the same bytes every run. */
import zlib from 'node:zlib';

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function chunk(type, data){
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); Buffer.from(data).copy(b, 8);
  let c = -1; for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  b.writeUInt32BE((c ^ -1) >>> 0, 8 + data.length);
  return b;
}
/* px: the samples, w·ch a row (ch from the type). filter(y): the row's filter, 0–4. */
export function png(w, h, type, px, { filter = y => y % 5, pal = null, trns = null, depth = 8 } = {}){
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], stride = w * ch, bpp = Math.max(1, ch * depth / 8), rowBytes = stride * depth / 8;
  const raw = Buffer.alloc((rowBytes + 1) * h);
  for (let y = 0; y < h; y++){
    const f = filter(y), o = y * (rowBytes + 1), cur = px.subarray(y * rowBytes, (y + 1) * rowBytes), prev = y ? px.subarray((y - 1) * rowBytes, y * rowBytes) : null;
    raw[o] = f;
    for (let i = 0; i < rowBytes; i++){
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev ? prev[i] : 0, c = i >= bpp && prev ? prev[i - bpp] : 0;
      let p = 0;
      if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1;
      else if (f === 4){ const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      raw[o + 1 + i] = (cur[i] - p) & 255;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = depth; ihdr[9] = type;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    ...(pal ? [chunk('PLTE', pal)] : []), ...(trns ? [chunk('tRNS', trns)] : []),
    // Two IDATs, so the decoder has to join them.
    ...(() => { const z = zlib.deflateSync(raw), m = z.length >> 1; return [chunk('IDAT', z.subarray(0, m)), chunk('IDAT', z.subarray(m))]; })(),
    chunk('IEND', Buffer.alloc(0))]);
}
// A hash-ish byte for texel (x, y, k): varied enough that every filter predicts badly.
const tex = (x, y, k) => (x * 37 + y * 101 + k * 59 + ((x * y) ^ (k * 13)) * 7) & 255;
export function rgbaTexture(w = 16, h = 16){
  const px = new Uint8Array(4 * w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) px[4 * (x + w * y) + k] = k === 3 ? 255 - (x & 3) : tex(x, y, k);
  return px;
}

/* A .glb from parts: meshes of one primitive each, as plain arrays. */
export function glb({ meshes, materials, images = [], textures = [], nodes, scene }){
  const bin = [], views = [], accessors = [];
  let off = 0;
  const put = (bytes, target) => {
    const pad = (4 - off % 4) % 4; if (pad){ bin.push(Buffer.alloc(pad)); off += pad; }
    views.push({ buffer: 0, byteOffset: off, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    bin.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)); off += bytes.byteLength;
    return views.length - 1;
  };
  const acc = (arr, type, componentType, target, extra = {}) => { accessors.push({ bufferView: put(arr, target), componentType, count: arr.length / { SCALAR: 1, VEC2: 2, VEC3: 3 }[type], type, ...extra }); return accessors.length - 1; };
  const J = { asset: { version: '2.0', generator: 'test/glb-fixture.js' }, scene: 0, scenes: [{ nodes: scene }], nodes, materials, meshes: [], accessors, bufferViews: views, buffers: [] };
  for (const m of meshes){
    const P = Float32Array.from(m.positions), lo = [0, 1, 2].map(k => Math.min(...P.filter((_, i) => i % 3 === k))), hi = [0, 1, 2].map(k => Math.max(...P.filter((_, i) => i % 3 === k)));
    const attributes = { POSITION: acc(P, 'VEC3', 5126, 34962, { min: lo, max: hi }) };
    if (m.uvs) attributes.TEXCOORD_0 = acc(Float32Array.from(m.uvs), 'VEC2', 5126, 34962);
    // COLOR_0, linear floats (test/ply-core.test.js: a PLY mesh's colours as glTF holds them).
    if (m.colors) attributes.COLOR_0 = acc(Float32Array.from(m.colors), 'VEC3', 5126, 34962);
    J.meshes.push({ primitives: [{ attributes, indices: acc(Uint16Array.from(m.indices), 'SCALAR', 5123, 34963), material: m.material }] });
  }
  if (images.length){
    J.images = images.map(im => im.uri ? { uri: im.uri, ...(im.mimeType ? { mimeType: im.mimeType } : {}) } : { bufferView: put(im.bytes), mimeType: im.mimeType });
    J.textures = textures.length ? textures : images.map((_, i) => ({ source: i }));
  }
  const body = Buffer.concat(bin), binChunk = Buffer.concat([body, Buffer.alloc((4 - body.length % 4) % 4)]);
  J.buffers = [{ byteLength: binChunk.length }];
  let json = Buffer.from(JSON.stringify(J)); json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + json.length + 8 + binChunk.length, 8);
  const ch = (type, d) => { const h = Buffer.alloc(8); h.writeUInt32LE(d.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, d]); };
  return new Uint8Array(Buffer.concat([head, ch(0x4e4f534a, json), ch(0x004e4942, binChunk)]));
}

// A box from lo to hi: 24 vertices (a face's own UVs), outward triangles.
function box(lo, hi){
  const positions = [], uvs = [], indices = [];
  for (let a = 0; a < 3; a++) for (const s of [0, 1]){
    const u = (a + 1) % 3, v = (a + 2) % 3, base = positions.length / 3;
    for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]){
      const p = [0, 0, 0]; p[a] = s ? hi[a] : lo[a]; p[u] = i ? hi[u] : lo[u]; p[v] = j ? hi[v] : lo[v];
      positions.push(...p); uvs.push(i, j);
    }
    indices.push(...(s ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map(k => base + k));
  }
  return { positions, uvs, indices };
}
const quad = (p, uv = true) => ({ positions: p.flat(), ...(uv ? { uvs: [0, 0, 1, 0, 1, 1, 0, 1] } : {}), indices: [0, 1, 2, 0, 2, 3] });

/* The asset. `image0` replaces the box's texture (bytes and type), for the
   platform tests: a JPEG, or a PNG the core can't decode. */
export function fixtureGlb({ image0 = null, external = false } = {}){
  const W = 16, card = new Uint8Array(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) card[x + W * y] = ((x >> 2) + (y >> 2)) & 1 ? 1 : 0;
  const pal = Uint8Array.from([200, 40, 30, 30, 160, 60]), trns = Uint8Array.from([0, 255]);
  const img0 = image0 ?? { bytes: png(W, W, 6, rgbaTexture(W, W)), mimeType: 'image/png' };
  const images = [external ? { uri: 'box%20texture.png' } : img0, { bytes: png(W, W, 3, card, { pal, trns }), mimeType: 'image/png' }];
  const s = Math.sin(0.15), c = Math.cos(0.15);
  return glb({
    meshes: [box([-0.5, 0, -0.35], [0.5, 1.6, 0.35]),
             quad([[0.7, 0.1, -0.3], [1.3, 0.1, -0.3], [1.3, 0.9, 0.2], [0.7, 0.9, 0.2]], false),
             quad([[-1.4, 0.2, 0], [-0.7, 0.2, 0], [-0.7, 1.2, 0], [-1.4, 1.2, 0]])].map((m, i) => ({ ...m, material: i })),
    materials: [
      { name: 'box', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, baseColorFactor: [1, 0.9, 0.8, 1] } },
      { name: 'sheet', pbrMetallicRoughness: { baseColorFactor: [0.2, 0.6, 0.3, 1] } },
      { name: 'card', pbrMetallicRoughness: { baseColorTexture: { index: 1 } }, alphaMode: 'MASK', alphaCutoff: 0.5, doubleSided: true },
    ],
    images,
    nodes: [
      { mesh: 0, rotation: [0, s, 0, c], children: [1] },
      { mesh: 1, translation: [0.1, 0, 0.05] },
      { mesh: 2, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0.05, 0.1, 1] },
    ],
    scene: [0, 2],
  });
}
