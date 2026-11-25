/* .vox files for the tests (test/vox-core.test.js, test/browser/convert.test.js):
   a writer of the format as its notes give it (ephtracy's
   MagicaVoxel-file-format-vox.txt and -extension.txt), written from those and
   sharing nothing with convert/vox-core.js. A file is a list of chunks in
   the order given, so a test can put the palette first, leave it out, put
   a chunk the reader doesn't know between two others, or say a length that
   isn't so (`raw`). No MagicaVoxel file is committed: none was at hand, and
   these hold every chunk the reader reads.

   And the files the tests use: a lopsided model (no two axes alike, so a
   turn or a mirror shows), a scene of three copies (turned, mirrored,
   moved, one in a turned group, one under a hidden layer, one hidden), an old file with frames as
   models and no palette. */
const le32 = v => { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); return b; };
const cat = parts => { const n = parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(n); let o = 0; for (const p of parts){ out.set(p, o); o += p.length; } return out; };
const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0));
const str = s => { const b = new TextEncoder().encode(s); return cat([le32(b.length), b]); };
export const dictBytes = pairs => dict(pairs);
const dict = pairs => cat([le32(pairs.length), ...pairs.flatMap(([k, v]) => [str(k), str(String(v))])]);

// A chunk: its id, content and children lengths, content, children.
export const chunk = (id, content, children = new Uint8Array(0)) => cat([ascii(id), le32(content.length), le32(children.length), content, children]);
// A chunk with lengths of the caller's choosing (a damaged file).
export const raw = (id, content, n = content.length, m = 0) => cat([ascii(id), le32(n), le32(m), content]);

export const size = (x, y, z) => chunk('SIZE', cat([le32(x), le32(y), le32(z)]));
// Voxels as [x, y, z, index] each.
export const xyzi = voxels => chunk('XYZI', cat([le32(voxels.length), Uint8Array.from(voxels.flat())]));
// A palette as 256 [r, g, b, a]: entry i is index i + 1.
export const rgba = entries => chunk('RGBA', Uint8Array.from(entries.flat()));
// nTRN: frames as lists of [key, value] (_r, _t, _f).
export const trn = (id, child, { attrs = [], layer = -1, frames = [[]], reserved = -1 } = {}) =>
  chunk('nTRN', cat([le32(id), dict(attrs), le32(child), le32(reserved), le32(layer), le32(frames.length), ...frames.map(dict)]));
export const grp = (id, children, attrs = []) => chunk('nGRP', cat([le32(id), dict(attrs), le32(children.length), ...children.map(le32)]));
// nSHP: models as [id, attrs] each.
export const shp = (id, models, attrs = []) => chunk('nSHP', cat([le32(id), dict(attrs), le32(models.length), ...models.flatMap(([m, a = []]) => [le32(m), dict(a)])]));
export const layr = (id, attrs = []) => chunk('LAYR', cat([le32(id), dict(attrs), le32(-1)]));
export const matl = (id, attrs = []) => chunk('MATL', cat([le32(id), dict(attrs)]));
export const pack = n => chunk('PACK', le32(n));

// A whole file: 'VOX ', the version, MAIN holding the chunks.
export const voxFile = (chunks, { version = 200, after = new Uint8Array(0) } = {}) => cat([ascii('VOX '), le32(version), chunk('MAIN', new Uint8Array(0), cat(chunks)), after]);

/* The rotation byte of a signed permutation matrix (row-major, rows of
   [-1, 0, 1]), as the notes' (c) says: each row's column and sign. */
export function rotationByte(R){
  const col = i => [0, 1, 2].find(j => R[3 * i + j] !== 0), neg = i => R[3 * i + col(i)] < 0 ? 1 : 0;
  return col(0) | col(1) << 2 | neg(0) << 4 | neg(1) << 5 | neg(2) << 6;
}
// Every one of the 48: three columns in any order, any signs.
export function signedPermutations(){
  const out = [];
  for (const p of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]])
    for (let s = 0; s < 8; s++){ const R = new Array(9).fill(0); for (let i = 0; i < 3; i++) R[3 * i + p[i]] = s >> i & 1 ? -1 : 1; out.push(R); }
  return out;
}

export function rng(seed){
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 2 ** 32; };
}
/* A lopsided model of sx × sy × sz: a solid body, a column up one corner
   along z (up in MagicaVoxel), an arm along +x and a nub on −y, coloured by
   part, with a few holes so some inside shows; `seed` adds scattered
   voxels. Voxels as [x, y, z, index]. */
export function lopsided(sx = 13, sy = 9, sz = 11, seed = 1){
  const out = [], at = new Map(), put = (x, y, z, c) => {
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return;
    const k = `${x},${y},${z}`;
    if (at.has(k)) out[at.get(k)][3] = c; else { at.set(k, out.length); out.push([x, y, z, c]); }
  };
  for (let x = 1; x < 6; x++) for (let y = 1; y < 6; y++) for (let z = 0; z < 5; z++) if ((x + y + z) % 7) put(x, y, z, 1 + (x * 3 + y * 5 + z) % 9);
  for (let z = 0; z < sz; z++) put(1, 1, z, 20 + z);
  for (let x = 6; x < sx; x++) put(x, 3, 2, 40 + x);
  put(3, 0, 1, 255); put(3, 0, 2, 254);
  const r = rng(seed);
  for (let i = 0; i < 12; i++) put(Math.floor(r() * sx), Math.floor(r() * sy), Math.floor(r() * sz), 60 + Math.floor(r() * 190));
  return out;
}
/* A bigger model for the coarse depths: a lumpy ellipsoid of sx × sy × sz
   with tunnels through it, its colour banded by height and side, so cells
   of two or four voxels mix colours and some of their voxels are inside. */
export function blob(sx = 100, sy = 40, sz = 70, seed = 7){
  const out = [], r = rng(seed), bumps = Array.from({ length: 6 }, () => [r() * sx, r() * sy, r() * sz, 0.15 + 0.2 * r()]);
  for (let x = 0; x < sx; x++) for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++){
    const u = (2 * x + 1) / sx - 1, v = (2 * y + 1) / sy - 1, w = (2 * z + 1) / sz - 1;
    let f = u * u + v * v + w * w;
    for (const [bx, by, bz, h] of bumps) f -= h * Math.exp(-((x - bx) ** 2 + (y - by) ** 2 + (z - bz) ** 2) / 60);
    if (f > 0.9 || (Math.abs(v) < 0.15 && Math.abs(w - 0.1) < 0.12) || ((x * 7 + z * 3) % 23 === 0 && Math.abs(u) < 0.5)) continue;
    out.push([x, y, z, 1 + (z >> 3) * 16 + (x * 5 + y) % 16]);
  }
  return out;
}
// A palette of 256 entries: index i + 1's colour is entry i, every one different.
export const palette = (seed = 3) => { const r = rng(seed); return Array.from({ length: 256 }, () => [Math.floor(r() * 256), Math.floor(r() * 256), Math.floor(r() * 256), 255]); };

/* One model, as MagicaVoxel writes a file of one: SIZE, XYZI, its scene
   (a transform, a group, a transform, a shape) and the palette. */
export function oneModel(voxels = lopsided(), s = [13, 9, 11], { version = 200, pal = palette() } = {}){
  return voxFile([size(...s), xyzi(voxels), trn(0, 1), grp(1, [2]), trn(2, 3, { layer: 0, frames: [[['_t', '0 0 5']]] }), shp(3, [[0]]), layr(0), rgba(pal)], { version });
}
/* A scene: two models, four copies. The lopsided one as it is, turned a
   quarter about z and moved, mirrored in x on a layer that's shown; a
   second model of odd sides turned about x; and a copy under a hidden
   transform and one on a hidden layer, which aren't drawn. A group's own
   transform moves everything under it. An unknown chunk sits among them,
   and materials: a glass colour among the voxels, a metal one not. */
export const SCENE_TURN = [0, -1, 0, 1, 0, 0, 0, 0, 1], SCENE_MIRROR = [-1, 0, 0, 0, 1, 0, 0, 0, 1], SCENE_X = [1, 0, 0, 0, 0, -1, 0, 1, 0];
export function sceneModels(){
  const small = [];
  for (let x = 0; x < 5; x++) for (let y = 0; y < 3; y++) for (let z = 0; z < 7; z++) if (x === 0 || y === 2 || z === 6 || (x + z) % 4 === 0) small.push([x, y, z, 100 + x + 5 * z]);
  return [{ size: [13, 9, 11], voxels: lopsided() }, { size: [5, 3, 7], voxels: small }];
}
export function sceneFile({ pal = palette() } = {}){
  const [a, b] = sceneModels();
  return voxFile([
    pack(2),
    size(...a.size), xyzi(a.voxels),
    size(...b.size), xyzi(b.voxels),
    chunk('NOTE', new Uint8Array([0, 0, 0, 0])),
    trn(0, 1), grp(1, [2, 4, 6, 8, 10, 14]),
    trn(2, 3, { layer: 0, frames: [[['_t', '0 0 6']]] }), shp(3, [[0]]),
    trn(4, 5, { layer: 0, frames: [[['_r', String(rotationByte(SCENE_TURN))], ['_t', '20 -3 8']]] }), shp(5, [[0]]),
    trn(6, 7, { layer: 1, frames: [[['_r', String(rotationByte(SCENE_MIRROR))], ['_t', '-18 4 6']]] }), shp(7, [[0]]),
    trn(8, 9, { attrs: [['_hidden', '1']], layer: 0, frames: [[['_t', '60 60 60']]] }), shp(9, [[0]]),
    trn(10, 11, { layer: 2, frames: [[['_t', '-60 0 0']]] }), shp(11, [[1]]),
    trn(14, 15, { attrs: [['_name', 'a group']], layer: 0, frames: [[['_r', String(rotationByte(SCENE_TURN))], ['_t', '3 2 1']]] }), grp(15, [12]),
    trn(12, 13, { layer: 0, frames: [[['_r', String(rotationByte(SCENE_X))], ['_t', '4 14 3']]] }), shp(13, [[1]]),
    layr(0), layr(1, [['_name', 'mirrored']]), layr(2, [['_hidden', '1']]),
    matl(101, [['_type', '_glass'], ['_alpha', '0.5']]), matl(7, [['_type', '_metal']]), matl(102, [['_type', '_diffuse']]),
    rgba(pal),
  ]);
}
/* What sceneFile shows, for the oracle: each copy's model, R and t, in walk
   order; and with its hidden objects kept, the hidden transform's copy and
   the hidden layer's in their places. */
export const SCENE_COPIES = [
  { model: 0, R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 6] },
  { model: 0, R: SCENE_TURN, t: [20, -3, 8] },
  { model: 0, R: SCENE_MIRROR, t: [-18, 4, 6] },
  // The group's quarter turn after the copy's own: R = TURN · X, t = TURN · (4, 14, 3) + (3, 2, 1).
  { model: 1, R: [0, 0, 1, 1, 0, 0, 0, 1, 0], t: [-11, 6, 4] },
];
export const SCENE_ALL = [...SCENE_COPIES.slice(0, 3), { model: 0, R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [60, 60, 60] }, { model: 1, R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [-60, 0, 0] }, SCENE_COPIES[3]];

/* An animation: the two models of sceneFile. A shape that swaps model at
   frame 6 under a transform that steps left; a copy that loops between its
   keyframes at 2 and 6 (a quarter turn and a move that goes negative, so
   the position is truncated toward zero, not floored) under a group whose
   own transform moves at 0 and 8; a still copy. The META range is 0 to 9,
   so the loop wraps frames 0, 1, 7, 8 and 9. Keyframes are written out of
   order once, since a file's order isn't its frames'. ANIM is what it is,
   for the oracle: each transform's keyframes as [frame, R, t] and each
   shape's as [frame, model], with which loop. */
export const ANIM = {
  range: [0, 9],
  T2: { loop: false, keys: [[0, null, [-20, 0, 0]], [4, null, [-25, 3, 1]]] },
  S3: { loop: false, keys: [[0, 0], [6, 1]] },
  T4: { loop: false, keys: [[0, null, [0, 0, 0]], [8, SCENE_TURN, [6, 2, -3]]] },
  T6: { loop: true, keys: [[2, null, [10, 0, 0]], [6, SCENE_X, [3, -7, 4]]] },
  S7: { loop: false, keys: [[0, 0]] },
  T8: { loop: false, keys: [[0, SCENE_MIRROR, [30, 5, 0]]] },
  S9: { loop: false, keys: [[0, 1]] },
};
const keyDicts = keys => keys.map(([f, R, t]) => [['_f', String(f)], ...(R ? [['_r', String(rotationByte(R))]] : []), ['_t', t.join(' ')]]);
export function animFile({ meta = true, pal = palette() } = {}){
  const [a, b] = sceneModels();
  return voxFile([
    size(...a.size), xyzi(a.voxels), size(...b.size), xyzi(b.voxels),
    trn(0, 1), grp(1, [2, 4, 8]),
    trn(2, 3, { frames: keyDicts(ANIM.T2.keys).reverse() }), shp(3, ANIM.S3.keys.map(([f, m]) => [m, [['_f', String(f)]]])),
    trn(4, 5, { frames: keyDicts(ANIM.T4.keys) }), grp(5, [6]),
    trn(6, 7, { attrs: [['_loop', '1']], frames: keyDicts(ANIM.T6.keys) }), shp(7, [[0]]),
    trn(8, 9, { frames: keyDicts(ANIM.T8.keys) }), shp(9, [[1]]),
    ...(meta ? [chunk('META', dictBytes([['_anim_range', '0 9']]))] : []),
    rgba(pal),
  ]);
}
/* A file from before the scene graph (MagicaVoxel 0.98): two models as
   animation frames under PACK, version 150, no palette (the default one). */
export function oldFile(){
  return voxFile([pack(2), size(6, 6, 6), xyzi(lopsided(6, 6, 6, 4)), size(6, 6, 6), xyzi([[0, 0, 0, 5]])], { version: 150 });
}
