/* An OpenVDB writer of the tests' own, for what the real files in fixtures/
   don't hold: zlib (Blender's "ZIP" cache writes active-mask only, and
   pyopenvdb can't choose), Blosc chunks of every shape (split or not, stored,
   several blocks, zlib inside), each of readCompressedValues' metadata codes
   chosen on purpose, raw chunks behind a negative size, half grids with no
   active values, mask, int64 and vec3i grids, node sizes other than 5-4-3,
   a stream without grid offsets, an instance, every map type.

   It writes what OpenVDB's writer writes, as vdb-core.js's header describes
   it; where the two could share a misreading, the real files are the check
   (vdb-core.test.js holds the reader to OpenVDB's own read of them first).
   Its LZ4 and Blosc encoders are its own too, and Node's zlib does the
   deflating, so the decoders are never checked against themselves.

   A grid is given sparsely: `voxels` (a Map 'x,y,z' → { v, on }) and
   `tiles` ({ level, origin, v, on }: level 0 a root tile, 1.. an internal
   node's), the rest background and inactive. `expect(grid)(x, y, z)` is
   what any voxel should read back as. */
import { deflateSync } from 'node:zlib';

export const MAGIC = [0x20, 0x42, 0x44, 0x56, 0, 0, 0, 0];
// Which of readCompressedValues' metadata codes the writer has written, so a test can say it saw each.
export const written = { codes: new Set() };

/* ---- bytes ---------------------------------------------------------------------- */
class Out {
  constructor(){ this.parts = []; this.n = 0; }
  bytes(b){ b = b instanceof Uint8Array ? b : Uint8Array.from(b); this.parts.push(b); this.n += b.length; return this; }
  num(kind, v){ const b = new Uint8Array({ u8: 1, i8: 1, u16: 2, u32: 4, i32: 4, i64: 8, f32: 4, f64: 8 }[kind]), d = new DataView(b.buffer);
    ({ u8: () => d.setUint8(0, v), i8: () => d.setInt8(0, v), u16: () => d.setUint16(0, v, true), u32: () => d.setUint32(0, v, true), i32: () => d.setInt32(0, v, true),
       i64: () => d.setBigInt64(0, BigInt(v), true), f32: () => d.setFloat32(0, v, true), f64: () => d.setFloat64(0, v, true) })[kind]();
    return this.bytes(b); }
  str(s){ const b = new TextEncoder().encode(s); return this.num('u32', b.length).bytes(b); }
  get length(){ return this.n; }
  done(){ const out = new Uint8Array(this.n); let o = 0; for (const p of this.parts){ out.set(p, o); o += p.length; } return out; }
}

/* ---- half floats, round to nearest even --------------------------------------- */
const F32 = new Float32Array(1), U32 = new Uint32Array(F32.buffer);
export function toHalf(v){
  F32[0] = v; const x = U32[0], sign = (x >>> 16) & 0x8000, e = (x >>> 23) & 255, m = x & 0x7fffff;
  if (e === 255) return sign | 0x7c00 | (m ? 0x200 : 0);
  let E = e - 127 + 15;
  if (E >= 31) return sign | 0x7c00;
  if (E <= 0){
    if (E < -10) return sign;
    const mm = m | 0x800000, shift = 14 - E, h = mm >>> shift, rem = mm & ((1 << shift) - 1), half = 1 << (shift - 1);
    return sign | (h + (rem > half || (rem === half && (h & 1)) ? 1 : 0));
  }
  let h = (E << 10) | (m >>> 13);
  const rem = m & 0x1fff;
  if (rem > 0x1000 || (rem === 0x1000 && (h & 1))) h++;
  return sign | h;
}

/* ---- LZ4 blocks: greedy, a hash of four bytes, matches may overlap ------------ */
export function lz4Encode(src, { minMatch = 4, window = 65535 } = {}){
  const out = [], n = src.length, table = new Map();
  let anchor = 0, i = 0;
  const putLen = v => { while (v >= 255){ out.push(255); v -= 255; } out.push(v); };
  const emit = (litEnd, off, ml) => {
    const lit = litEnd - anchor, tokenLit = Math.min(lit, 15), tokenMl = ml == null ? 0 : Math.min(ml - 4, 15);
    out.push(tokenLit << 4 | tokenMl);
    if (lit >= 15) putLen(lit - 15);
    for (let k = anchor; k < litEnd; k++) out.push(src[k]);
    if (ml == null) return;
    out.push(off & 255, off >> 8);
    if (ml - 4 >= 15) putLen(ml - 4 - 15);
  };
  while (i + minMatch <= n){
    const key = src[i] | src[i + 1] << 8 | src[i + 2] << 16 | src[i + 3] << 24, cand = table.get(key);
    table.set(key, i);
    if (cand != null && i - cand <= window && i - cand > 0){
      let ml = 0;
      while (i + ml < n && src[cand + ml] === src[i + ml]) ml++;
      if (ml >= 4){ emit(i, i - cand, ml); i += ml; anchor = i; continue; }
    }
    i++;
  }
  emit(n, 0, null);
  return Uint8Array.from(out);
}

/* ---- Blosc 1 chunks -------------------------------------------------------------
   { typesize, shuffle, blocksize, split: 'auto' | 'always' | 'never',
     flag10 (set 0x10 when not split, as newer Blosc does), codec: 'lz4' |
     'zlib', memcpy }. A stream that doesn't shrink is stored raw (its size
   is then its length, which is how Blosc says so). */
export function bloscEncode(data, { typesize = 4, shuffle = true, blocksize = data.length, split = 'auto', flag10 = true, codec = 'lz4', memcpy = false } = {}){
  const nbytes = data.length, bs = Math.max(1, Math.min(blocksize, nbytes || 1));
  const codecId = { lz4: 1, zlib: 3 }[codec];
  let flags = (shuffle ? 1 : 0) | codecId << 5;
  const header = new Out();
  if (memcpy || !nbytes){
    flags |= 2;
    const h = new Out().num('u8', 2).num('u8', 1).num('u8', flags).num('u8', typesize).num('u32', nbytes).num('u32', bs).num('u32', 16 + nbytes);
    return new Out().bytes(h.done()).bytes(data).done();
  }
  const nblocks = Math.ceil(nbytes / bs), leftover = nbytes % bs, blocks = [];
  let splitAll = true;
  for (let b = 0; b < nblocks; b++){
    const last = b === nblocks - 1 && leftover, size = last ? leftover : bs, block = data.subarray(b * bs, b * bs + size);
    const doShuffle = shuffle && typesize > 1;
    let sh = block;
    if (doShuffle){
      sh = new Uint8Array(size);
      const q = Math.floor(size / typesize);
      for (let j = 0; j < typesize; j++) for (let k = 0; k < q; k++) sh[j * q + k] = block[k * typesize + j];
      for (let k = q * typesize; k < size; k++) sh[k] = block[k];
    }
    const canSplit = !last && typesize <= 16 && typesize > 1 && size % typesize === 0 && size / typesize >= 128;
    const splits = (split === 'always' && canSplit) || (split === 'auto' && canSplit) ? typesize : 1;
    if (splits === 1 && canSplit) splitAll = false;
    const o = new Out(), share = size / splits;
    for (let j = 0; j < splits; j++){
      const part = sh.subarray(j * share, (j + 1) * share);
      const c = codec === 'lz4' ? lz4Encode(part) : new Uint8Array(deflateSync(part));
      if (c.length >= share) o.num('i32', share).bytes(part); else o.num('i32', c.length).bytes(c);
    }
    blocks.push(o.done());
  }
  if (flag10 && !splitAll) flags |= 0x10;
  const starts = [];
  let at = 16 + 4 * nblocks;
  for (const b of blocks){ starts.push(at); at += b.length; }
  const h = new Out().num('u8', 2).num('u8', 1).num('u8', flags).num('u8', typesize).num('u32', nbytes).num('u32', bs).num('u32', at);
  for (const s of starts) h.num('i32', s);
  for (const b of blocks) h.bytes(b);
  return h.done();
}

/* ---- the grid writer --------------------------------------------------------------- */
const TYPES = {
  float: { bytes: 4, comps: 1, put: (o, v) => o.num('f32', v), real: true },
  double: { bytes: 8, comps: 1, put: (o, v) => o.num('f64', v), real: true },
  int32: { bytes: 4, comps: 1, put: (o, v) => o.num('i32', v) },
  int64: { bytes: 8, comps: 1, put: (o, v) => o.num('i64', v) },
  bool: { bytes: 1, comps: 1, put: (o, v) => o.num('u8', v ? 1 : 0), bits: true },
  mask: { bytes: 1, comps: 1, put: (o, v) => o.num('u8', v ? 1 : 0), bits: true, mask: true },
  vec3s: { bytes: 4, comps: 3, put: (o, v) => o.num('f32', v), real: true },
  vec3d: { bytes: 8, comps: 3, put: (o, v) => o.num('f64', v), real: true },
  vec3i: { bytes: 4, comps: 3, put: (o, v) => o.num('i32', v) },
  // File format 225's half grid: two bytes a value, whatever the half flag.
  half: { bytes: 2, comps: 1, put: (o, v) => o.num('u16', toHalf(v)), halfType: true },
};
const arr = (v, n) => Array.isArray(v) ? v : Array(n).fill(v);
const same = (a, b) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]) || x === b[i]);
const neg = (t, v) => t.bits ? v.map(x => x ? 0 : 1) : v.map(x => -x);

function writeMap(o, m){
  o.str(m.name);
  const v3 = v => { for (const x of v) o.num('f64', x); };
  switch (m.name){
    case 'UniformScaleMap': case 'ScaleMap': { const s = m.scale; v3(s); v3(s); v3(s.map(x => 1 / x)); v3(s.map(x => 1 / x / x)); v3(s.map(x => 0.5 / x)); break; }
    case 'UniformScaleTranslateMap': case 'ScaleTranslateMap': { const s = m.scale; v3(m.translate); v3(s); v3(s); v3(s.map(x => 1 / x)); v3(s.map(x => 1 / x / x)); v3(s.map(x => 0.5 / x)); break; }
    case 'TranslationMap': v3(m.translate); break;
    case 'AffineMap': case 'UnitaryMap': for (const x of m.matrix) o.num('f64', x); break;
    case 'NonlinearFrustumMap': for (const x of m.box) o.num('f64', x); o.num('f64', m.taper); o.num('f64', m.depth); writeMap(o, m.second); break;
    default: o.str('?'); throw new Error(`fixture: map ${m.name}`);
  }
}
function writeMeta(o, meta){
  const entries = Object.entries(meta);
  o.num('u32', entries.length);
  for (const [name, [type, value]] of entries){
    o.str(name).str(type);
    const b = new Out();
    if (type === 'string') b.bytes(new TextEncoder().encode(value));
    else if (type === 'bool') b.num('u8', value ? 1 : 0);
    else if (type === 'int32') b.num('i32', value);
    else if (type === 'int64') b.num('i64', value);
    else if (type === 'float') b.num('f32', value);
    else if (type === 'double') b.num('f64', value);
    else if (type === 'vec3i') for (const x of value) b.num('i32', x);
    else if (type === 'vec3d') for (const x of value) b.num('f64', x);
    else b.bytes(value);                                    // an unknown type: raw bytes
    const d = b.done();
    o.num('u32', d.length).bytes(d);
  }
}
/* readData's writing side: count values of esize bytes, through the grid's
   codec, or raw behind a negative size when `raw` says so. */
function writeData(o, bytes, g, rng){
  const c = g.compression;
  if (c & 4){
    if (g.rawChance && rng() < g.rawChance){ o.num('i64', -bytes.length).bytes(bytes); return; }
    const b = bloscEncode(bytes, { typesize: 4, ...(g.blosc?.(rng) ?? {}) });
    o.num('i64', b.length).bytes(b);
  } else if (c & 1){
    if (g.rawChance && rng() < g.rawChance){ o.num('i64', -bytes.length).bytes(bytes); return; }
    const z = new Uint8Array(deflateSync(bytes, { level: g.zlevel ?? 6 }));
    o.num('i64', z.length).bytes(z);
  } else o.bytes(bytes);
}
/* writeCompressedValues: the metadata byte OpenVDB would choose (or `force`
   one for the node), then the values. `isChild` marks slots holding a child,
   whose values don't count. */
function writeValues(o, g, t, values, active, isChild, rng){
  const n = values.length, bg = g.bgv, nbg = neg(t, bg), masked = !!(g.compression & 2);
  let meta = 6, in0 = null, in1 = null, select = null;
  if (g.old){
    // Before file format 222: no metadata byte, every value (an internal node's: only its slots with no child).
    const keep = values.filter((_, i) => !isChild[i]), half = g.half && t.real, b = new Out();
    for (const v of keep) for (const x of v){ if (half) b.num('u16', toHalf(x)); else t.put(b, x); }
    if (half && !keep.length) return;
    writeData(o, b.done(), g, rng);
    return;
  }
  if (masked){
    const inactive = [];
    for (let i = 0; i < n; i++) if (!active[i] && !isChild[i] && !inactive.some(v => same(v, values[i]))) inactive.push(values[i]);
    if (inactive.length === 0 || (inactive.length === 1 && same(inactive[0], bg))) meta = 0;
    else if (inactive.length === 1 && same(inactive[0], nbg)) meta = 1;
    else if (inactive.length === 1){ meta = 2; in0 = inactive[0]; }
    else if (inactive.length === 2){
      let [a, b] = inactive;
      if ((same(a, bg) && same(b, nbg)) || (same(a, nbg) && same(b, bg))){ meta = 3; in0 = nbg; in1 = bg; }
      else if (same(b, bg)){ meta = 4; in0 = a; in1 = bg; }
      else if (same(a, bg)){ meta = 4; in0 = b; in1 = bg; }
      else { meta = 5; in0 = a; in1 = b; }
    }
    if (meta >= 3 && meta <= 5){ select = new Uint8Array(n); for (let i = 0; i < n; i++) if (!active[i] && same(values[i], in1)) select[i] = 1; }
  }
  o.num('i8', meta);
  written.codes.add(meta);
  if (meta === 2 || meta === 4 || meta === 5){ for (const x of in0) t.put(o, x); }
  if (meta === 5){ for (const x of in1) t.put(o, x); }
  if (select) writeMask(o, select);
  const keep = [];
  for (let i = 0; i < n; i++) if (meta === 6 || !masked || active[i]) keep.push(values[i]);
  const half = g.half && t.real, esize = (half ? 2 : t.bytes) * t.comps;
  if (half && !keep.length) return;                            // HalfWriter writes nothing for no values
  const b = new Out();
  for (const v of keep) for (const x of v){ if (half) b.num('u16', toHalf(x)); else t.put(b, x); }
  const bytes = b.done();
  if (bytes.length !== keep.length * esize) throw new Error('fixture: value size');
  writeData(o, bytes, g, rng);
}
function writeMask(o, bits){
  const words = new Uint8Array(bits.length / 8);
  for (let i = 0; i < bits.length; i++) if (bits[i]) words[i >> 3] |= 1 << (i & 7);
  o.bytes(words);
}
/* One grid's tree: the nodes the voxels and tiles need, OpenVDB's order. */
function writeTree(g, rng){
  const t = TYPES[g.value], dims = g.dims ?? [5, 4, 3], depth = dims.length, total = dims.map((_, l) => dims.slice(l).reduce((a, b) => a + b, 0));
  const L = dims[depth - 1], LS = 1 << 3 * L, bg = g.bgv;
  // Leaves from voxels, internal tiles, root tiles.
  const leaves = new Map();
  for (const [k, vox] of g.voxels){
    const [x, y, z] = k.split(',').map(Number), m = ~((1 << L) - 1), key = `${x & m},${y & m},${z & m}`;
    if (!leaves.has(key)) leaves.set(key, { origin: [x & m, y & m, z & m], values: Array.from({ length: LS }, () => bg), active: new Uint8Array(LS) });
    const lf = leaves.get(key), i = ((x & ~m) << 2 * L) | ((y & ~m) << L) | (z & ~m);
    lf.values[i] = arr(vox.v, t.comps); lf.active[i] = vox.on ? 1 : 0;
  }
  // Internal nodes: a tree of Maps keyed by origin, level by level.
  const nodes = dims.slice(0, -1).map(() => new Map());
  const nodeAt = (l, p) => {
    const m = ~(2 ** total[l] - 1), o = p.map(v => v & m), key = o.join(',');
    if (!nodes[l].has(key)){
      const slots = 1 << 3 * dims[l];
      nodes[l].set(key, { origin: o, level: l, children: new Map(), tiles: new Map() });
      if (l > 0) nodeAt(l - 1, o).children.set(slotOf(l - 1, o), { node: nodes[l].get(key) });
      void slots;
    }
    return nodes[l].get(key);
  };
  const slotOf = (l, p) => { const n = dims[l], below = total[l + 1], M = (1 << n) - 1; return (((p[0] >> below) & M) << 2 * n) | (((p[1] >> below) & M) << n) | ((p[2] >> below) & M); };
  for (const lf of leaves.values()) nodeAt(depth - 2, lf.origin).children.set(slotOf(depth - 2, lf.origin), { leaf: lf });
  const rootTiles = [];
  for (const tl of g.tiles ?? []){
    if (tl.level === 0){ rootTiles.push(tl); continue; }
    nodeAt(tl.level - 1, tl.origin).tiles.set(slotOf(tl.level - 1, tl.origin), tl);
  }
  // The root's children in Coord order (x, then y, then z), its tiles first.
  const cmp = (a, b) => a.origin[0] - b.origin[0] || a.origin[1] - b.origin[1] || a.origin[2] - b.origin[2];
  rootTiles.sort(cmp);
  const tops = [...nodes[0].values()].sort(cmp);
  const o = new Out();
  o.num('i32', 1);
  for (const x of bg) t.put(o, x);
  o.num('u32', rootTiles.length).num('u32', tops.length);
  for (const tl of rootTiles){ for (const v of tl.origin) o.num('i32', v); for (const x of arr(tl.v, t.comps)) t.put(o, x); o.num('u8', tl.on ? 1 : 0); }
  const leafOrder = [];
  const topo = node => {
    const n = dims[node.level], slots = 1 << 3 * n, childMask = new Uint8Array(slots), valueMask = new Uint8Array(slots), isChild = new Uint8Array(slots);
    const values = Array.from({ length: slots }, () => bg);
    for (const [i] of node.children){ childMask[i] = 1; isChild[i] = 1; values[i] = arr(0, t.comps); }
    for (const [i, tl] of node.tiles){ values[i] = arr(tl.v, t.comps); valueMask[i] = tl.on ? 1 : 0; }
    writeMask(o, childMask); writeMask(o, valueMask);
    writeValues(o, g, t, values, valueMask, isChild, rng);
    for (let i = 0; i < slots; i++){
      const ch = node.children.get(i);
      if (!ch) continue;
      if (ch.node) topo(ch.node);
      else {
        leafOrder.push(ch.leaf);
        if (t.mask){ const b = new Uint8Array(LS); for (let k = 0; k < LS; k++) b[k] = ch.leaf.active[k] && ch.leaf.values[k][0] ? 1 : 0; writeMask(o, b); }
        else writeMask(o, ch.leaf.active);
      }
    }
  };
  for (const top of tops){ for (const v of top.origin) o.num('i32', v); topo(top); }
  const topology = o.length;
  for (const lf of leafOrder){
    if (t.mask){
      const b = new Uint8Array(LS); for (let k = 0; k < LS; k++) b[k] = lf.active[k] && lf.values[k][0] ? 1 : 0;
      writeMask(o, b); for (const v of lf.origin) o.num('i32', v);
    } else if (t.bits){
      writeMask(o, lf.active); for (const v of lf.origin) o.num('i32', v);
      writeMask(o, lf.values.map(v => v[0] ? 1 : 0));
    } else {
      writeMask(o, lf.active);
      // Before 222 a leaf's buffer carries its origin and a buffer count; extra buffers follow, ignored.
      const extra = g.old ? (g.auxBuffers ?? 0) : 0;
      if (g.old){ for (const v of lf.origin) o.num('i32', v); o.num('i8', 1 + extra); }
      writeValues(o, g, t, lf.values, lf.active, new Uint8Array(LS), rng);
      for (let k = 0; k < extra; k++) writeValues(o, g, t, lf.values.map(v => v.map(x => -x)), lf.active, new Uint8Array(LS), rng);
    }
  }
  return { bytes: o.done(), topology };
}

/* The file. grids: [{ name, value, half, class, dims, compression, background,
   transform, voxels, tiles, meta, parent (an instance: no tree), blosc(rng),
   rawChance, zlevel }]. `offsets: false` writes a stream (zero offsets). */
export function writeVdb(grids, { version = 224, library = [10, 0], offsets = true, fileMeta = {}, seed = 1, zipped = false } = {}){
  let s = seed >>> 0;
  const rng = () => { s = (s + 0x6d2b79f5) >>> 0; let x = s; x = Math.imul(x ^ x >>> 15, x | 1); x ^= x + Math.imul(x ^ x >>> 7, x | 61); return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  const o = new Out().bytes(MAGIC).num('u32', version).num('u32', library[0]).num('u32', library[1]).num('u8', offsets ? 1 : 0);
  // 220 and 221: one compression for the file, a byte, zlib or none; a grid then has none of its own.
  const old = version < 222;
  if (old) o.num('u8', zipped ? 1 : 0);
  o.bytes(new TextEncoder().encode('00000000-1111-2222-3333-444444444444'));
  writeMeta(o, fileMeta);
  o.num('i32', grids.length);
  for (const g of grids){
    const t = TYPES[g.value];
    g.bgv = arr(g.background ?? 0, t.comps);
    const typeName = g.typeName ?? `Tree_${g.value === 'mask' ? 'mask' : g.value}_${(g.dims ?? [5, 4, 3]).join('_')}${g.half ? '_HalfFloat' : ''}`;
    o.str(g.unique ?? g.name).str(typeName).str(g.parent ?? '');
    const body = new Out();
    g.old = old;
    if (old) g.compression = zipped ? 1 : 0;
    else body.num('u32', g.compression ?? 0);
    writeMeta(body, { class: ['string', g.class ?? 'unknown'], name: ['string', g.name], ...(g.meta ?? {}) });
    writeMap(body, g.transform ?? { name: 'UniformScaleMap', scale: [1, 1, 1] });
    let topoEnd = body.length;
    if (!g.parent){ const tr = writeTree(g, rng); topoEnd = body.length + tr.topology; body.bytes(tr.bytes); }
    const b = body.done(), gridPos = o.length + 24;
    if (offsets) o.num('i64', gridPos).num('i64', gridPos + topoEnd).num('i64', gridPos + b.length);
    else o.num('i64', 0).num('i64', 0).num('i64', 0);
    o.bytes(b);
  }
  return o.done();
}

/* What a grid should read back as at any voxel: [value, active]. */
export function expect(g){
  const t = TYPES[g.value], dims = g.dims ?? [5, 4, 3], total = dims.map((_, l) => dims.slice(l).reduce((a, b) => a + b, 0));
  const bg = arr(g.background ?? 0, t.comps), half = g.half && t.real;
  const r = v => half || t.halfType ? v.map(x => Math.fround(x)) : t.bytes === 4 && t.real ? v.map(x => Math.fround(x)) : v;
  const L = dims.at(-1), m = ~((1 << L) - 1), leafs = new Set();
  for (const k of g.voxels.keys()){ const [a, b, c] = k.split(',').map(Number); leafs.add(`${a & m},${b & m},${c & m}`); }
  return (x, y, z) => {
    const vox = g.voxels.get(`${x},${y},${z}`);
    if (vox){
      if (t.mask) return [[vox.on && arr(vox.v, 1)[0] ? 1 : 0], vox.on && arr(vox.v, 1)[0] ? 1 : 0];
      return [r(arr(vox.v, t.comps)).map(v => t.bits ? (v ? 1 : 0) : v), vox.on ? 1 : 0];
    }
    // In a leaf the voxels made? Then background, inactive.
    if (leafs.has(`${x & m},${y & m},${z & m}`)) return [r(bg), 0];
    let best = null;
    for (const tl of g.tiles ?? []){
      const span = 2 ** (tl.level === 0 ? total[0] : total[tl.level]);
      if (x >= tl.origin[0] && x < tl.origin[0] + span && y >= tl.origin[1] && y < tl.origin[1] + span && z >= tl.origin[2] && z < tl.origin[2] + span) best = tl;
    }
    if (best) return [r(arr(best.v, t.comps)).map(v => t.bits ? (v ? 1 : 0) : v), best.on ? 1 : 0];
    return [r(bg), 0];
  };
}
