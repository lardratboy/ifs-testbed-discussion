/* convert/vox-core.js, MagicaVoxel's .vox to world files (docs/convert.md §VOX).

   The files are test/vox-fixture.js's, written from the format's notes and
   sharing nothing with the reader. What's held:
     - the reader against the values written: models, voxels, the palette
       (entry i is index i + 1), the default palette built again from what it
       is (a 6³ cube without black, then four ramps), every chunk in any
       order, unknown chunks, IMAP changing nothing, a dict key __proto__;
     - the rotation byte: the notes' own example, all 48 matrices written by
       the fixture's encoder and read back, every other byte refused, bit 7
       ignored;
     - the scene: the copies the graph shows (hidden objects and layers,
       groups' own transforms, animation's first frame) against the list the
       fixture says it wrote;
     - every depth against a dense oracle of its own: the voxels placed by
       float arithmetic (R·(v + ½ − ⌊s/2⌋) + t − ½), a later copy over an
       earlier, the depth's cells by Math.floor and Math.ceil, the world a
       dense grid made a DAG by fromDense (so the same voxels are the same
       id), its skin a face test on the grid, and every word the cell's mean
       of its shown voxels (or all), in a Morton order made bit by bit.
       Coarse (cells of 2 and 4), native, and scaled ×2 to ×16, on the
       lopsided model, the scene and a bigger blob; each file read back into
       a store of its own and held the same way;
     - what it notes and refuses: dropped voxels, overlaps, materials, old
       files, the native depth past 10, every truncation and 400 damaged
       files (VoxDamaged or read, nothing else), cycles, a scene that
       multiplies, too many voxels;
   then 43 mutants of vox-core.js's text, each written beside it in a temp
   folder (imports rewritten) and run through the suite, which must fail.
   A mutant's text must occur exactly once, so change it with the code. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createStore } from '../dag-core.js';
import { readVdag } from '../vdag-core.js';
import * as REAL from '../convert/vox-core.js';
import { skinOf } from '../vdb/vdb-convert.js';
import { chunk, raw, size, xyzi, rgba, trn, grp, shp, layr, pack, voxFile, rotationByte, signedPermutations, rng,
         lopsided, blob, palette, oneModel, sceneModels, sceneFile, SCENE_COPIES, SCENE_ALL, oldFile, ANIM, animFile, dictBytes } from './vox-fixture.js';
import { eachVoxel } from '../vdb/vdb-convert.js';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..');
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/* ---- the oracle ---------------------------------------------------------------------------- */
// A palette as the reader should give it: entry i of the fixture's list is index i + 1.
const indexed = pal => { const P = new Uint8Array(768); pal.slice(0, 255).forEach(([r, g, b], i) => P.set([r, g, b], 3 * (i + 1))); return P; };
// The default palette from what it is, not from the table.
function defaultPalette(){
  const P = new Uint8Array(768), steps = [255, 204, 153, 102, 51, 0], ramp = [0xee, 0xdd, 0xbb, 0xaa, 0x88, 0x77, 0x55, 0x44, 0x22, 0x11];
  for (let i = 1; i <= 215; i++){ const k = i - 1; P.set([steps[Math.floor(k / 36)], steps[Math.floor(k / 6) % 6], steps[k % 6]], 3 * i); }
  for (let j = 0; j < 10; j++){ P.set([ramp[j], 0, 0], 3 * (216 + j)); P.set([0, ramp[j], 0], 3 * (226 + j)); P.set([0, 0, ramp[j]], 3 * (236 + j)); P.set([ramp[j], ramp[j], ramp[j]], 3 * (246 + j)); }
  return P;
}
// Every copy's voxels placed, in float arithmetic, a later one over an earlier: "x,y,z" → index.
function placed(models, copies){
  const at = new Map();
  for (const { model, R, t } of copies){
    const { size: s, voxels } = models[model];
    for (const [x, y, z, c] of voxels){
      if (x >= s[0] || y >= s[1] || z >= s[2] || c === 0) continue;
      const v = [x + 0.5 - Math.floor(s[0] / 2), y + 0.5 - Math.floor(s[1] / 2), z + 0.5 - Math.floor(s[2] / 2)];
      const w = [0, 1, 2].map(i => R[3 * i] * v[0] + R[3 * i + 1] * v[1] + R[3 * i + 2] * v[2] + t[i] - 0.5);
      at.set(w.join(','), c);
    }
  }
  return at;
}
const mortonKey = (x, y, z, D) => { let k = 0; for (let b = D - 1; b >= 0; b--) k = k * 8 + ((z >> b & 1) << 2 | (y >> b & 1) << 1 | (x >> b & 1)); return k; };
/* The world at depth D, scale exponent e (2^e world voxels a .vox voxel;
   e < 0 cells of 2^−e), as the notes in vox-core.js state it, by a dense grid. */
function denseWorld(at, P, D, e, box = null){
  const pts = [...at].map(([k, c]) => [...k.split(',').map(Number), c]);
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let a = 0; a < 3; a++){ lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
  // An animation's frames share the box of all of them.
  if (box){ lo = box.lo; hi = box.hi; }
  const size = hi.map((h, a) => h - lo[a] + 1), shows = p => [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(d => !at.has([p[0] + d[0], p[1] + d[1], p[2] + d[2]].join(',')));
  const Dp = e > 0 ? D - e : D, c = 2 ** Math.max(0, -e), k = 2 ** Math.max(0, e), sideP = 2 ** Dp, side = 2 ** D;
  const mq = size.map(m => Math.ceil(m / c)), mw = [mq[0], mq[2], mq[1]];
  const off = [Math.floor((sideP - mw[0]) / 2), Math.min(Math.round(0.04 * sideP), sideP - mw[1]), Math.floor((sideP - mw[2]) / 2)];
  const cells = new Map();
  for (const p of pts){
    const q = [0, 1, 2].map(a => Math.floor((p[a] - lo[a]) / c)), w = [q[0] + off[0], q[2] + off[1], mq[1] - 1 - q[1] + off[2]], key = w.join(',');
    let cell = cells.get(key);
    if (!cell) cells.set(key, cell = { w, s: [0, 0, 0], ns: 0, a: [0, 0, 0], na: 0 });
    const col = [P[3 * p[3]], P[3 * p[3] + 1], P[3 * p[3] + 2]], sh = shows(p);
    for (let a = 0; a < 3; a++){ cell.a[a] += col[a]; if (sh) cell.s[a] += col[a]; }
    cell.na++; if (sh) cell.ns++;
  }
  const occ = new Uint8Array(side ** 3), word = new Map();
  for (const { w, s, ns, a, na } of cells.values()){
    const m = ns ? s.map(v => Math.round(v / ns)) : a.map(v => Math.round(v / na));
    word.set(w.join(','), m[0] | m[1] << 8 | m[2] << 16);
    for (let z = w[2] * k; z < (w[2] + 1) * k; z++) for (let y = w[1] * k; y < (w[1] + 1) * k; y++) for (let x = w[0] * k; x < (w[0] + 1) * k; x++) occ[x + side * (y + side * z)] = 1;
  }
  const skin = new Uint8Array(side ** 3), list = [];
  const solid = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < side && y < side && z < side && occ[x + side * (y + side * z)];
  for (let z = 0; z < side; z++) for (let y = 0; y < side; y++) for (let x = 0; x < side; x++){
    if (!occ[x + side * (y + side * z)]) continue;
    if (solid(x - 1, y, z) && solid(x + 1, y, z) && solid(x, y - 1, z) && solid(x, y + 1, z) && solid(x, y, z - 1) && solid(x, y, z + 1)) continue;
    skin[x + side * (y + side * z)] = 1;
    list.push([mortonKey(x, y, z, D), word.get([Math.floor(x / k), Math.floor(y / k), Math.floor(z / k)].join(','))]);
  }
  list.sort((a, b) => a[0] - b[0]);
  return { occ, skin, side, words: Uint32Array.from(list, l => l[1]), voxels: occ.reduce((a, v) => a + v, 0), size, fit: Math.ceil(Math.log2(Math.max(...size))), lo, hi: off.map((o, a) => (o + mw[a]) * k), off: off.map(o => o * k) };
}
// The box of several frames' voxels.
function unionBox(ats){
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const at of ats) for (const k of at.keys()){ const p = k.split(',').map(Number); for (let a = 0; a < 3; a++){ lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); } }
  return { lo, hi };
}
/* One voxel a voxel at any depth, too big for a grid: the world's voxels,
   its skin and its words as lists in a Morton order made bit by bit. */
function sparseNative(at, P, D){
  const pts = [...at].map(([k, c]) => [...k.split(',').map(Number), c]), side = 2 ** D;
  const lo = [0, 1, 2].map(a => pts.reduce((m, p) => Math.min(m, p[a]), Infinity)), hi = [0, 1, 2].map(a => pts.reduce((m, p) => Math.max(m, p[a]), -Infinity));
  const size = hi.map((h, a) => h - lo[a] + 1), mw = [size[0], size[2], size[1]];
  const off = [Math.floor((side - mw[0]) / 2), Math.min(Math.round(0.04 * side), side - mw[1]), Math.floor((side - mw[2]) / 2)];
  const world = pts.map(p => [p[0] - lo[0] + off[0], p[2] - lo[2] + off[1], size[1] - 1 - (p[1] - lo[1]) + off[2], P[3 * p[3]] | P[3 * p[3] + 1] << 8 | P[3 * p[3] + 2] << 16]);
  const has = new Set(world.map(w => w.slice(0, 3).join(','))), key = w => mortonKey(w[0], w[1], w[2], D);
  const skin = world.filter(w => [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(d => !has.has([w[0] + d[0], w[1] + d[1], w[2] + d[2]].join(','))));
  const order = l => l.slice().sort((a, b) => key(a) - key(b));
  return { voxels: order(world).map(w => w.slice(0, 3)), skin: order(skin).map(w => w.slice(0, 3)), words: order(skin).map(w => w[3]) };
}
async function holdSparse(bytes, want, what){
  const { worlds: [back] } = await readVdag(bytes), st = createStore(), map = st.importKeys(back.keys), list = id => { const out = []; eachVoxel(st, id, back.D, (x, y, z) => out.push([x, y, z])); return out; };
  assert.deepEqual(list(map[back.root]), want.voxels, `${what}: voxels`);
  assert.deepEqual(list(map[back.colour.skin]), want.skin, `${what}: skin`);
  assert.deepEqual([...back.colour.words], want.words, `${what}: words`);
}
// A file's world read into a store of its own, against the oracle by root id, skin id and every word (eight bits).
async function holdFile(bytes, want, what, index = 0){
  const { worlds } = await readVdag(bytes), back = worlds[index], st = createStore(), map = st.importKeys(back.keys);
  assert.equal(map[back.root], st.fromDense(want.occ, want.side).root, `${what}: not the oracle's voxels`);
  assert.equal(back.voxels, want.voxels, `${what}: voxels`);
  if (want.words){
    assert.equal(back.colourStatus, 'baked', `${what}: not baked`);
    assert.equal(map[back.colour.skin], st.fromDense(want.skin, want.side).root, `${what}: not the oracle's skin`);
    if (back.colour.bits === 8) assert.deepEqual([...back.colour.words], [...want.words], `${what}: words`);
    else assert.equal(back.colour.words.length, want.words.length, `${what}: words`);
  }
  return back;
}
const same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

/* ---- the suite, run on the real core and on every mutant ------------------------------- */
async function suite(M, { quick = false } = {}){
  // The reader: one model as written.
  const pal = palette(), vox = lopsided(), V = M.readVox(oneModel(vox, [13, 9, 11], { pal }));
  assert.equal(V.version, 200);
  assert.equal(V.models.length, 1);
  assert.deepEqual(V.models[0].size, [13, 9, 11]);
  assert.deepEqual([...V.models[0].xyzi], vox.flat());
  assert.deepEqual([...V.palette], [...indexed(pal)], 'the palette: entry i is index i + 1');
  assert.equal(V.paletteFrom, 'file');
  assert.deepEqual(V.notes, []);
  // The default palette, from what it is.
  assert.deepEqual([...M.readVox(oldFile()).palette], [...defaultPalette()], 'the default palette');
  for (let i = 1; i < 256; i++){ const v = M.DEFAULT_PALETTE[i]; assert.deepEqual([v & 255, v >>> 8 & 255, v >>> 16 & 255, v >>> 24], [...defaultPalette().subarray(3 * i, 3 * i + 3), 255]); }
  assert.equal(M.DEFAULT_PALETTE[0], 0);
  // Chunks in another order (palette first, models after the scene), an unknown chunk and IMAP: the same voxels and colours.
  const imap = chunk('IMAP', Uint8Array.from({ length: 256 }, (_, i) => 255 - i));
  const shuffled = voxFile([rgba(pal), trn(0, 1), grp(1, [2]), imap, trn(2, 3, { layer: 0 }), shp(3, [[0]]), chunk('rOBJ', new Uint8Array([0, 0, 0, 0])), size(13, 9, 11), xyzi(vox), layr(0)]);
  const V2 = M.readVox(shuffled);
  assert.deepEqual([[...V2.palette], [...V2.models[0].xyzi]], [[...V.palette], [...V.models[0].xyzi]]);
  const a1 = await M.convertVox(oneModel(vox, [13, 9, 11], { pal }), { depths: [6], native: false, thumbs: false });
  const a2 = await M.convertVox(shuffled, { depths: [6], native: false, thumbs: false });
  assert.ok(same(a1.worlds[0].bytes, a2.worlds[0].bytes), 'chunk order or IMAP changed the file');
  // A dict key that's a prototype's name is only a key.
  const proto = M.readVox(voxFile([size(1, 1, 1), xyzi([[0, 0, 0, 1]]), trn(0, 1, { attrs: [['__proto__', 'x'], ['constructor', 'y']] }), shp(1, [[0]])]));
  assert.equal(proto.nodes.get(0).attrs.get('__proto__'), 'x');

  // The rotation byte: the notes' example, all 48, every other byte refused, bit 7 ignored.
  assert.deepEqual([...M.rotationOf(105)], [0, 1, 0, 0, 0, -1, -1, 0, 0]);
  const seen = new Set();
  for (const R of signedPermutations()){
    const r = rotationByte(R);
    assert.deepEqual([...M.rotationOf(r)], R, `rotation ${r}`);
    assert.deepEqual([...M.rotationOf(r | 128)], R, `rotation ${r} with bit 7`);
    seen.add(r);
  }
  assert.equal(seen.size, 48);
  for (let r = 0; r < 128; r++) if (!seen.has(r)) assert.throws(() => M.rotationOf(r), M.VoxDamaged, `rotation ${r} isn't one`);
  for (const r of [-1, 256, 1.5]) assert.throws(() => M.rotationOf(r), M.VoxDamaged);

  // The scene: the copies the graph shows, in its order.
  const VS = M.readVox(sceneFile({ pal })), S = M.sceneOf(VS);
  assert.deepEqual(S.instances.map(i => ({ model: i.model, R: [...i.R], t: i.t })), SCENE_COPIES);
  assert.deepEqual(S.notes, ['2 hidden objects left out']);
  // Kept (§VOX Q3): the hidden transform's copy and the hidden layer's in their places.
  const SH = M.sceneOf(VS, { hidden: true });
  assert.deepEqual(SH.instances.map(i => ({ model: i.model, R: [...i.R], t: i.t })), SCENE_ALL);
  assert.deepEqual(SH.notes, ['2 hidden objects kept']);
  // The base pose, where MagicaVoxel stores one apart from the frames.
  const based = M.sceneOf(M.readVox(voxFile([size(1, 1, 1), xyzi([[0, 0, 0, 1]]), trn(0, 1, { attrs: [['_frm_r', String(rotationByte(SCENE_COPIES[1].R))], ['_frm_t', '5 6 7']], frames: [[['_t', '1 1 1'], ['_f', '0']], [['_t', '2 2 2'], ['_f', '9']]] }), shp(1, [[0]])])));
  assert.deepEqual(based.instances.map(i => [[...i.R], i.t]), [[SCENE_COPIES[1].R, [5, 6, 7]]]);
  // placeOf against the oracle's arithmetic, every voxel of a model of odd and even sides, every turn.
  for (const R of signedPermutations()) for (const s of [[13, 9, 11], [4, 6, 2], [1, 1, 1]]){
    const at = M.placeOf({ R: Int8Array.from(R), t: [3, -7, 11] }, s), q = [0, 0, 0];
    for (const v of [[0, 0, 0], [s[0] - 1, s[1] - 1, s[2] - 1], [s[0] >> 1, 0, s[2] - 1]]){
      at(...v, q);
      const want = placed([{ size: s, voxels: [[...v, 1]] }], [{ model: 0, R, t: [3, -7, 11] }]);
      assert.deepEqual(q.join(','), [...want.keys()][0], `placeOf ${R} at ${v} of ${s}`);
    }
  }

  /* Which way up and which face front, in the page's own picture (the front
     view, from +z): an F drawn in MagicaVoxel's x–z plane must read as an F,
     upright and not mirrored, and show its y = 0 layer, the face MagicaVoxel's
     default camera sees (x right, y into the screen, z up). The front layer is
     red and the back one blue, so a mirror in depth shows blue. */
  const Fv = [], fpal = Array.from({ length: 256 }, () => [40, 40, 40, 255]);
  fpal[0] = [250, 0, 0, 255]; fpal[1] = [0, 0, 250, 255];
  for (let y = 0; y < 2; y++){
    for (let z = 0; z < 20; z++) for (let x = 0; x < 3; x++) Fv.push([x, y, z, 1 + y]);
    for (let x = 3; x < 13; x++) for (let z = 17; z < 20; z++) Fv.push([x, y, z, 1 + y]);
    for (let x = 3; x < 9; x++) for (let z = 9; z < 12; z++) Fv.push([x, y, z, 1 + y]);
  }
  const Fw = (await M.convertVox(voxFile([size(13, 2, 20), xyzi(Fv), rgba(fpal)]), { depths: [], bits: 8 })).worlds[0].thumb;
  const lit = [];
  for (let j = 0; j < Fw.h; j++) for (let i = 0; i < Fw.w; i++){ const o = 4 * (i + Fw.w * j); if (Fw.rgba[o + 3]) lit.push([i, j, Fw.rgba[o], Fw.rgba[o + 2]]); }
  const i0 = Math.min(...lit.map(p => p[0])), j0 = Math.min(...lit.map(p => p[1])), on = new Set(lit.map(([i, j]) => `${i - i0},${j - j0}`));
  const want = new Set(Fv.filter(v => v[1] === 0).map(([x, , z]) => `${x},${19 - z}`));
  assert.deepEqual([...on].sort(), [...want].sort(), 'the F in the picture: upright, not mirrored');
  assert.ok(lit.every(p => p[2] > 4 * p[3]), 'the picture shows the F\'s back (y = 1): the depth is mirrored');

  // Every depth against the dense oracle. The lopsided model (F = 4): native at 6, ×4 at D = 6, ×8 at 7; below F by cellsOf directly.
  const P1 = M.mergeVoxels(V, M.sceneOf(V)), at1 = placed([{ size: [13, 9, 11], voxels: vox }], [{ model: 0, R: I3, t: [0, 0, 5] }]), ip = indexed(pal);
  assert.equal(P1.n, at1.size);
  assert.equal(M.fitDepth(P1.size), 4);
  assert.deepEqual([[1, 1, 1], [2, 1, 1], [16, 3, 1], [17, 1, 1], [3, 256, 9]].map(M.fitDepth), [0, 1, 4, 5, 8], 'fitDepth');
  for (const [D, e] of [[4, 0], [3, -1], [2, -2], [5, 1], [6, 2], [6, 0], ...(quick ? [] : [[7, 3], [1, -3]])]){
    const st = createStore(), d = M.voxDepth(P1, D, e, st, V.palette), want = denseWorld(at1, ip, D, e);
    assert.equal(d.root, st.fromDense(want.occ, want.side).root, `lopsided, D = ${D}, e = ${e}: not the oracle's voxels`);
    const skin = skinOf(st, d.root, D);
    assert.equal(skin, st.fromDense(want.skin, want.side).root, `lopsided, D = ${D}, e = ${e}: skin`);
    assert.deepEqual([...M.wordsOf(st, skin, D, d.cells, d.shift)], [...want.words], `lopsided, D = ${D}, e = ${e}: words`);
    assert.deepEqual([d.M.lo, d.M.hi], [want.off, want.hi], `lopsided, D = ${D}, e = ${e}: the box`);
  }
  // Through convertVox and its files: eight bits, depths 6 and 7 and native.
  const one = await M.convertVox(oneModel(vox, [13, 9, 11], { pal }), { name: 'one', depths: [6, 7], bits: 8 });
  assert.deepEqual(one.worlds.map(w => [w.file, w.D, w.scale, w.native]), [['one-d6.vdag', 6, 2, false], ['one-d7.vdag', 7, 3, false], ['one-native-d6.vdag', 6, 0, true]]);
  assert.deepEqual([one.asset.kind, one.asset.models, one.asset.instances, one.asset.voxels, one.asset.size, one.asset.fit, one.asset.native, one.asset.palette], ['vox', 1, 1, at1.size, [13, 9, 11], 4, 6, 'file']);
  for (const w of one.worlds){
    const back = await holdFile(w.bytes, denseWorld(at1, ip, w.D, w.scale), w.file);
    assert.equal(back.name, w.native ? 'one (native, D = 6)' : `one (D = ${w.D})`);
    assert.ok(w.thumb.rgba.some((v, i) => i % 4 === 3 && v === 255), `${w.file}: no picture`);
  }

  // The scene: four copies, turned, mirrored, moved, a group's transform; two hidden. Native at 6 (F = 6), so D = 6 is written once.
  const atS = placed(sceneModels(), SCENE_COPIES), sc = await M.convertVox(sceneFile({ pal }), { name: 'scene', depths: [6, 7], bits: 8 });
  assert.deepEqual(sc.worlds.map(w => [w.file, w.scale]), [['scene-d7.vdag', 1], ['scene-native-d6.vdag', 0]]);
  assert.ok(sc.asset.notes.includes('D = 6 is its native depth: written once, as native'));
  assert.ok(sc.asset.notes.includes('2 colours are glass, metal in MagicaVoxel: the colour alone kept'), sc.asset.notes.join(' | '));
  assert.equal(sc.asset.voxels, atS.size);
  for (const w of sc.worlds) await holdFile(w.bytes, denseWorld(atS, ip, w.D, w.scale), w.file);

  // A bigger blob (F = 7): cells of two at D = 6, native at 7, ×2 at 8.
  const bv = blob(), Vb = voxFile([size(100, 40, 70), xyzi(bv), rgba(pal)]), atB = placed([{ size: [100, 40, 70], voxels: bv }], [{ model: 0, R: I3, t: [0, 0, 0] }]);
  const big = await M.convertVox(Vb, { name: 'blob', depths: quick ? [6] : [6, 8], bits: 8 });
  assert.deepEqual(big.worlds.map(w => [w.D, w.scale, w.native]), quick ? [[6, -1, false], [7, 0, true]] : [[6, -1, false], [8, 1, false], [7, 0, true]]);
  for (const w of big.worlds) await holdFile(w.bytes, denseWorld(atB, ip, w.D, w.scale), w.file);
  // Six bits is the default, and a different file; no bake is the shape alone.
  const six = await M.convertVox(Vb, { name: 'blob', depths: [6], native: false });
  assert.equal(six.worlds[0].bits, 6);
  assert.ok(!same(six.worlds[0].bytes, big.worlds[0].bytes));
  await holdFile(six.worlds[0].bytes, denseWorld(atB, ip, 6, -1), 'six bits');
  const bare = await M.convertVox(Vb, { name: 'blob', depths: [6], native: false, bake: false });
  assert.deepEqual([bare.worlds[0].skin, bare.worlds[0].bits, (await readVdag(bare.worlds[0].bytes)).worlds[0].colour], [0, 0, null]);
  // The same file twice is the same bytes.
  const again = await M.convertVox(Vb, { name: 'blob', depths: [6], native: false });
  assert.ok(same(again.worlds[0].bytes, six.worlds[0].bytes));

  // An old file: frames as models, no scene, the default palette, version 150: a world a model, in one box.
  const old = await M.convertVox(oldFile(), { name: 'old', depths: [6], bits: 8 });
  assert.deepEqual(old.asset.notes, ['2 models and no scene: older files kept animation frames as models, so a frame a model']);
  assert.deepEqual([old.asset.palette, old.asset.frames], ['default', 2]);
  const atO = [lopsided(6, 6, 6, 4), [[0, 0, 0, 5]]].map(v => placed([{ size: [6, 6, 6], voxels: v }], [{ model: 0, R: I3, t: [0, 0, 0] }])), boxO = unionBox(atO);
  for (const w of old.worlds){
    assert.equal(w.frames, 2);
    for (const k of [0, 1]){
      const back = await holdFile(w.bytes, denseWorld(atO[k], defaultPalette(), w.D, w.scale, boxO), `${w.file}, frame ${k}`, k);
      assert.equal(back.name, `old (frame ${k}, ${w.native ? 'native, ' : ''}D = 6)`);
    }
  }

  // Hidden objects kept: the file holds them.
  const kept = await M.convertVox(sceneFile({ pal }), { name: 'kept', depths: [], hidden: true, bits: 8 }), atK = placed(sceneModels(), SCENE_ALL);
  assert.ok(kept.asset.notes.includes('2 hidden objects kept'));
  await holdFile(kept.worlds[0].bytes, denseWorld(atK, ip, kept.worlds[0].D, 0), 'hidden kept');

  /* An animation (§VOX Q4), against a sampler of the oracle's own: the loop
     as the one frame in range congruent to f, the position as t₀ plus the
     share of the way to t₁, truncated. */
  for (let a = -3; a <= 3; a++) for (let b = a; b <= a + 5; b++) for (let f = -20; f <= 20; f++){
    const len = b - a + 1, want = [...Array(len).keys()].map(i => a + i).find(g => ((f - g) % len + len) % len === 0);
    assert.equal(M.loopFrame(a, b, f), want, `loopFrame(${a}, ${b}, ${f})`);
  }
  const mm = (A, B) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]));
  const mv = (A, v) => [0, 1, 2].map(i => A[3 * i] * v[0] + A[3 * i + 1] * v[1] + A[3 * i + 2] * v[2]);
  const wrap = (T, f) => { if (!T.loop) return f; const a = T.keys[0][0], b = T.keys.at(-1)[0], len = b - a + 1; return a + ((f - a) % len + len) % len; };
  const sampleT = (T, f) => {
    const g = wrap(T, f), K = T.keys, pose = k => ({ R: k[1] ?? I3, t: k[2] });
    if (g <= K[0][0]) return pose(K[0]);
    if (g >= K.at(-1)[0]) return pose(K.at(-1));
    const i = K.findLastIndex(k => k[0] <= g), [f0, R0, t0] = K[i], [f1, , t1] = K[i + 1];
    return { R: R0 ?? I3, t: t0.map((v, a) => Math.trunc(v + (t1[a] - v) * (g - f0) / (f1 - f0))) };
  };
  const sampleS = (S, f) => { const g = wrap(S, f); return S.keys.findLast(k => k[0] <= g)?.[1] ?? S.keys[0][1]; };
  const animAt = f => {
    const T2 = sampleT(ANIM.T2, f), T4 = sampleT(ANIM.T4, f), T6 = sampleT(ANIM.T6, f), T8 = sampleT(ANIM.T8, f);
    return [{ model: sampleS(ANIM.S3, f), R: T2.R, t: T2.t }, { model: 0, R: mm(T4.R, T6.R), t: mv(T4.R, T6.t).map((v, a) => v + T4.t[a]) }, { model: sampleS(ANIM.S9, f), R: T8.R, t: T8.t }];
  };
  const Va = M.readVox(animFile({ pal })), FA = M.framesOf(Va);
  assert.deepEqual(FA, { frames: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], notes: ['4 things move: 10 frames (0 to 9), a world a frame'] });
  assert.deepEqual(M.framesOf(M.readVox(animFile({ meta: false }))).frames, [0, 1, 2, 3, 4, 5, 6, 7, 8], 'no META: the keyframes\' range');
  for (let f = -3; f <= 12; f++)
    assert.deepEqual(M.sceneOf(Va, { frame: f }).instances.map(i => ({ model: i.model, R: [...i.R], t: i.t })), animAt(f), `frame ${f}`);
  const anim = await M.convertVox(animFile({ pal }), { name: 'anim', depths: quick ? [] : [6], bits: 8 }), atA = FA.frames.map(f => placed(sceneModels(), animAt(f))), boxA = unionBox(atA);
  assert.equal(anim.asset.frames, 10);
  for (const w of anim.worlds){
    assert.equal(w.frames, 10);
    for (const [k, f] of FA.frames.entries()){
      const back = await holdFile(w.bytes, denseWorld(atA[k], ip, w.D, w.scale, boxA), `${w.file}, frame ${f}`, k);
      assert.equal(back.name, `anim (frame ${f}, ${w.native ? 'native, ' : ''}D = ${w.D})`);
    }
  }
  // The frames share nodes (one store): the file holds far fewer than its worlds' nodes added up.
  const { worlds: backs } = await readVdag(anim.worlds.at(-1).bytes), alone = backs.reduce((a, b) => a + b.nodes, 0);
  assert.ok(anim.worlds.at(-1).nodes < alone / 2, `ten frames: ${anim.worlds.at(-1).nodes} nodes shared, ${alone} alone`);
  // A META range that isn't one, and a range past MAX_FRAMES.
  const metaOf = r => voxFile([size(1, 1, 1), xyzi([[0, 0, 0, 1]]), size(1, 1, 1), xyzi([[0, 0, 0, 2]]), trn(0, 1), shp(1, [[0, [['_f', '0']]], [1, [['_f', '3']]]]), chunk('META', dictBytes([['_anim_range', r]]))]);
  assert.deepEqual(M.framesOf(M.readVox(metaOf('5 2'))), { frames: [0, 1, 2, 3], notes: ['an animation range of "5 2" ignored', '1 thing moves: 4 frames (0 to 3), a world a frame'] });
  const capped = M.framesOf(M.readVox(metaOf('0 5000')));
  assert.deepEqual([capped.frames.length, capped.frames.at(-1), capped.notes[0]], [1024, 1023, '5001 frames: the first 1024']);

  // What's dropped and what's over what: a voxel past its size, colour 0, a later copy and a later voxel winning.
  const messy = voxFile([size(4, 4, 4), xyzi([[0, 0, 0, 3], [1, 0, 0, 4], [9, 0, 0, 5], [2, 0, 0, 0], [1, 0, 0, 6]]), size(2, 1, 1), xyzi([[0, 0, 0, 7], [1, 0, 0, 8]]),
                         trn(0, 1), grp(1, [2, 4]), trn(2, 3), shp(3, [[0]]), trn(4, 5, { frames: [[['_t', '-1 -2 -2']]] }), shp(5, [[1]]), rgba(pal)]);
  const Vm = M.readVox(messy), Pm = M.mergeVoxels(Vm, M.sceneOf(Vm));
  assert.deepEqual(Pm.notes, ['1 voxels past their model\'s size dropped', '1 voxels of colour 0 (none) dropped', '3 voxels under a later one']);
  const atM = placed([{ size: [4, 4, 4], voxels: [[0, 0, 0, 3], [1, 0, 0, 4], [9, 0, 0, 5], [2, 0, 0, 0], [1, 0, 0, 6]] }, { size: [2, 1, 1], voxels: [[0, 0, 0, 7], [1, 0, 0, 8]] }],
                     [{ model: 0, R: I3, t: [0, 0, 0] }, { model: 1, R: I3, t: [-1, -2, -2] }]);
  assert.equal(Pm.n, atM.size);
  assert.deepEqual([...atM.values()].sort(), [7, 8], 'the oracle: the later copy over both, the later voxel under it');
  const mz = await M.convertVox(messy, { depths: [], bits: 8 });
  await holdFile(mz.worlds[0].bytes, denseWorld(atM, ip, 6, 0), 'messy');
  // The two tables, a byte a place and the hash, give the same voxels, colours, shown flags and notes.
  const asMap = Q => new Map(Array.from({ length: Q.n }, (_, i) => [`${Q.X[i]},${Q.Y[i]},${Q.Z[i]}`, `${Q.C[i]},${Q.shown[i]}`]));
  for (const [what, W] of [['the scene', VS], ['the messy file', Vm], ['the blob', M.readVox(Vb)], ['far apart', M.readVox(voxFile([size(3, 2, 1), xyzi([[0, 0, 0, 4], [2, 1, 0, 5]]), trn(0, 1), grp(1, [2, 4]), trn(2, 3), shp(3, [[0]]), trn(4, 5, { frames: [[['_t', '2000 1 0']]] }), shp(5, [[0]])]))]]){
    const Sw = M.sceneOf(W), Pd = M.mergeVoxels(W, Sw), Ph = M.mergeVoxels(W, Sw, { denseMax: 0 });
    assert.deepEqual([Ph.n, Ph.size, Ph.notes], [Pd.n, Pd.size, Pd.notes], `${what}: the hash against the grid`);
    assert.deepEqual(asMap(Ph), asMap(Pd), `${what}: the hash's voxels against the grid's`);
    assert.deepEqual([Pd.table, Ph.table], ['dense', 'hash'], `${what}: the tables`);
  }
  // The switch: a box of exactly denseMax places is the grid, one place more the hash (the copies' boxes, not the voxels').
  const box = (() => { const Sv = M.sceneOf(VS); let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; const q = [0, 0, 0];
    for (const inst of Sv.instances){ const sz = VS.models[inst.model].size, at = M.placeOf(inst, sz); for (const c of [[0, 0, 0], sz.map(v => v - 1)]){ at(...c, q); lo = lo.map((v, a) => Math.min(v, q[a])); hi = hi.map((v, a) => Math.max(v, q[a])); } }
    return hi.reduce((p, h, a) => p * (h - lo[a] + 1), 1); })();
  assert.deepEqual([M.mergeVoxels(VS, M.sceneOf(VS), { denseMax: box }).table, M.mergeVoxels(VS, M.sceneOf(VS), { denseMax: box - 1 }).table], ['dense', 'hash']);
  // Notes on the file itself: an unknown version, bytes after MAIN, PACK disagreeing.
  const odd = M.readVox(voxFile([pack(3), size(1, 1, 1), xyzi([[0, 0, 0, 1]])], { version: 177, after: new Uint8Array(5) }));
  assert.deepEqual(odd.notes, ['version 177 (150 and 200 are known): read as 200', '5 bytes after the MAIN chunk ignored', 'PACK says 3 models, the file holds 1']);

  /* Native past the page's depths (§VOX Q5): a scene 2,001 across is native at D = 11, on wide keys, held to a
     sparse oracle, beside D = 6 in cells of 32. One 70,001 across would be D = 17, past 16: noted, its depths written. */
  const farOf = (d, extra = []) => voxFile([size(3, 1, 2), xyzi([[0, 0, 0, 9], [2, 0, 1, 10], ...extra]), trn(0, 1), grp(1, [2, 4]), trn(2, 3), shp(3, [[0]]), trn(4, 5, { frames: [[['_t', `${d} 0 0`]]] }), shp(5, [[0]])]);
  const atFar = d => placed([{ size: [3, 1, 2], voxels: [[0, 0, 0, 9], [2, 0, 1, 10]] }], [{ model: 0, R: I3, t: [0, 0, 0] }, { model: 0, R: I3, t: [d, 0, 0] }]);
  const far = farOf(1998), wide = await M.convertVox(far, { depths: [6], bits: 8 });
  assert.deepEqual([wide.asset.fit, wide.asset.native, wide.worlds.map(w => [w.D, w.scale, w.native])], [11, 11, [[6, -5, false], [11, 0, true]]]);
  await holdFile(wide.worlds[0].bytes, denseWorld(atFar(1998), defaultPalette(), 6, -5), 'far apart');
  await holdSparse(wide.worlds[1].bytes, sparseNative(atFar(1998), defaultPalette(), 11), 'far apart, native at D = 11');
  const vfar = farOf(69998), wider = await M.convertVox(vfar, { depths: [6], bits: 8 });
  assert.deepEqual([wider.asset.fit, wider.asset.native, wider.worlds.map(w => [w.D, w.scale])], [17, null, [[6, -11]]]);
  assert.ok(wider.asset.notes.includes('its native depth is D = 17, past 16: not written'));
  await holdFile(wider.worlds[0].bytes, denseWorld(atFar(69998), defaultPalette(), 6, -11), 'very far apart');
  await assert.rejects(M.convertVox(vfar, { depths: [] }), /nothing to write/);
  // Wide keys where narrow ones serve: the same cells. And the wide sort against Array's, ties in the order given.
  for (const [Q, D, s2] of [[P1, 6, 0], [P1, 3, 1], [M.mergeVoxels(M.readVox(Vb), M.sceneOf(M.readVox(Vb))), 6, 1]]){
    const a = M.cellsOf(Q, D, s2, V.palette), b = M.cellsOf(Q, D, s2, V.palette, { wide: true });
    assert.deepEqual([[...b.keys], [...b.words]], [[...a.keys], [...a.words]], `wide keys at D = ${D}, s = ${s2}`);
  }
  const rw = rng(5), wk = Float64Array.from({ length: 5000 }, () => rw() < 0.2 ? 77 * 2 ** 33 : Math.floor(rw() * 2 ** 48)), wsorted = M.radixSortWide(wk.slice(), Uint32Array.from(wk, (_, i) => i), 48);
  const wwant = [...wk.keys()].sort((a, b) => wk[a] - wk[b] || a - b);
  assert.deepEqual([...wsorted.vals], wwant, 'radixSortWide');
  assert.deepEqual([...wsorted.keys], wwant.map(i => wk[i]));
  assert.equal(M.DENSE_MAX, 2 ** 27);
  await assert.rejects(M.convertVox(far, { depths: [5] }), /the page makes 6 to 10/);
  await assert.rejects(M.convertVox(far, { depths: [6], bits: 7 }), /bits is 6 or 8/);

  // Refusals, each a VoxDamaged.
  const bad = [
    ['not a .vox', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), /doesn't start with VOX/],
    ['no MAIN', voxFile([]).map((b, i) => i === 8 ? 0x4e : b), /no MAIN chunk/],
    ['a side of 0', voxFile([size(0, 1, 1), xyzi([])]), /a side is 1 to 256/],
    ['a side of 257', voxFile([size(257, 1, 1), xyzi([])]), /a side is 1 to 256/],
    ['XYZI first', voxFile([xyzi([[0, 0, 0, 1]])]), /with no SIZE before it/],
    ['SIZE alone', voxFile([size(1, 1, 1)]), /SIZE chunk with no XYZI/],
    ['two SIZEs', voxFile([size(1, 1, 1), size(1, 1, 1), xyzi([])]), /after a SIZE with no XYZI/],
    ['no models', voxFile([rgba(pal)]), /no models/],
    ['XYZI short of its count', voxFile([size(1, 1, 1), raw('XYZI', new Uint8Array([2, 0, 0, 0, 0, 0, 0, 1]))]), /a count of 2/],
    ['XYZI too long', voxFile([size(1, 1, 1), raw('XYZI', new Uint8Array([1, 0, 0, 0, 0, 0, 0, 1, 9, 9, 9, 9]))]), /XYZI chunk of 1 voxels in 12 bytes/],
    ['RGBA short', voxFile([size(1, 1, 1), xyzi([]), raw('RGBA', new Uint8Array(1020))]), /RGBA chunk of 1020 bytes/],
    ['a chunk past MAIN', voxFile([size(1, 1, 1), raw('XYZI', new Uint8Array([0, 0, 0, 0]), 400)]), /runs past MAIN/],
    ['a node twice', voxFile([size(1, 1, 1), xyzi([]), trn(0, 1), shp(1, [[0]]), shp(1, [[0]])]), /node 1 twice/],
    ['no node 0', voxFile([size(1, 1, 1), xyzi([]), trn(5, 1), shp(1, [[0]])]), /no node 0/],
    ['a missing node', voxFile([size(1, 1, 1), xyzi([]), trn(0, 7)]), /node 7 isn't in the file/],
    ['a cycle', voxFile([size(1, 1, 1), xyzi([]), trn(0, 1), grp(1, [0])]), /node 0 is under itself/],
    ['a missing model', voxFile([size(1, 1, 1), xyzi([]), trn(0, 1), shp(1, [[3]])]), /names model 3 of 1/],
    ['a bad rotation', voxFile([size(1, 1, 1), xyzi([]), trn(0, 1, { frames: [[['_r', '3']]] }), shp(1, [[0]])]), /two rows on one axis/],
    ['a rotation that isn\'t a number', voxFile([size(1, 1, 1), xyzi([]), trn(0, 1, { frames: [[['_r', 'x']]] }), shp(1, [[0]])]), /isn't an integer/],
    ['a translation of two', voxFile([size(1, 1, 1), xyzi([]), trn(0, 1, { frames: [[['_t', '1 2']]] }), shp(1, [[0]])]), /a translation/],
    ['a shape of no model', voxFile([size(1, 1, 1), xyzi([]), trn(0, 1), shp(1, [])]), /has no model/],
    ['a dict past its chunk', voxFile([size(1, 1, 1), xyzi([]), raw('nTRN', new Uint8Array([0, 0, 0, 0, 200, 0, 0, 0]))]), /a count of 200/],
  ];
  for (const [what, bytes, re] of bad)
    assert.throws(() => { const W = M.readVox(bytes); M.sceneOf(W); }, e => e instanceof M.VoxDamaged && re.test(e.message), what);
  // A scene that multiplies: 24 groups, each holding the next twice, is 2^24 copies.
  const chain = [size(1, 1, 1), xyzi([[0, 0, 0, 1]]), trn(0, 1)];
  for (let i = 1; i <= 24; i++) chain.push(grp(i, [i + 1, i + 1]));
  chain.push(shp(25, [[0]]));
  assert.throws(() => M.sceneOf(M.readVox(voxFile(chain))), e => e instanceof M.VoxDamaged && /more than 1048576 steps/.test(e.message));
  // Too many voxels: 2^24 + a copy's worth refused before the table's made.
  const cube = []; for (let x = 0; x < 64; x++) for (let y = 0; y < 64; y++) for (let z = 0; z < 64; z++) cube.push([x, y, z, 1]);
  const kids = Array.from({ length: 65 }, (_, i) => 2 + 2 * i), lots = [size(64, 64, 64), xyzi(cube), trn(0, 1), grp(1, kids)];
  for (const [i, k] of kids.entries()) lots.push(trn(k, k + 1, { frames: [[['_t', `${64 * i} 0 0`]]] }), shp(k + 1, [[0]]));
  const VL = M.readVox(voxFile(lots));
  assert.throws(() => M.mergeVoxels(VL, M.sceneOf(VL)), /17,039,360 voxels placed, past the page's 16,777,216/);
  // Frames add up: 33 copies a frame is under the limit, two frames of them over it.
  const half = [size(64, 64, 64), xyzi(cube), trn(0, 1), grp(1, kids.slice(0, 33))];
  for (const [i, k] of kids.slice(0, 33).entries()) half.push(trn(k, k + 1, { frames: [[['_t', `${64 * i} 0 0`]]] }), shp(k + 1, [[0, [['_f', '0']]], [0, [['_f', '1']]]]));
  await assert.rejects(M.convertVox(voxFile(half), { depths: [6] }), /17,301,504 voxels placed in 2 frames, past the page's 16,777,216/);

  // Every truncation of the scene file is damaged; changed bytes read or are damaged, nothing else.
  const file = sceneFile({ pal });
  for (let n = 0; n < file.length; n += quick ? 7 : 1)
    assert.throws(() => M.sceneOf(M.readVox(file.subarray(0, n))), e => e instanceof M.VoxDamaged, `cut at ${n}`);
  const r = rng(11);
  for (let i = 0; i < (quick ? 60 : 400); i++){
    const b = file.slice();
    for (let j = 0, nj = 1 + Math.floor(r() * 4); j < nj; j++) b[Math.floor(r() * b.length)] = Math.floor(r() * 256);
    try { const W = M.readVox(b); M.mergeVoxels(W, M.sceneOf(W)); }
    catch (e){ assert.ok(e instanceof M.VoxDamaged || /^(no voxels|.* voxels placed, past|the scene spans)/.test(e.message), `damaged file ${i}: ${e.stack}`); }
  }
}

test('vox-core: the reader, the scene and every depth against their oracles', { timeout: 300000 }, async () => {
  await suite(REAL);
});

/* ---- mutants ------------------------------------------------------------------------------ */
const MUTANTS = [
  ['RGBA entry i is index i', 'const q = 3 * (i + 1); palette[q] = rgba[4 * i];', 'const q = 3 * i; palette[q] = rgba[4 * i];'],
  ['the default palette\'s blue is green', 'palette[3 * i + 2] = v >>> 16 & 255; }', 'palette[3 * i + 2] = v >>> 8 & 255; }'],
  ['the pivot ceil(size / 2)', 'p = size.map(s => s >> 1);', 'p = size.map(s => s + 1 >> 1);'],
  ['the pivot\'s half voxel lost', 'out[0] = (R[0] * a + R[1] * b + R[2] * c + 2 * t[0] - 1) / 2;', 'out[0] = (R[0] * a + R[1] * b + R[2] * c + 2 * t[0]) / 2;'],
  ['R transposed', 'out[1] = (R[3] * a + R[4] * b + R[5] * c', 'out[1] = (R[1] * a + R[4] * b + R[7] * c'],
  ['row 1\'s column from bits 4–5', 'const a = r & 3, b = r >> 2 & 3;', 'const a = r & 3, b = r >> 4 & 3;'],
  ['row 2\'s sign is row 1\'s', 'R[6 + (3 - a - b)] = r & 64 ? -1 : 1;', 'R[6 + (3 - a - b)] = r & 32 ? -1 : 1;'],
  ['a group\'s transform not composed', 'walk(nd.child, mul3(R, f.R), [Rt[0] + t[0], Rt[1] + t[1], Rt[2] + t[2]]);', 'walk(nd.child, f.R, f.t);'],
  ['the translation not turned', 'Rt = apply3(R, f.t);', 'Rt = f.t;'],
  ['hidden drawn', "const off = nd.attrs.get('_hidden') === '1' || V.layers.get(nd.layer)?.get('_hidden') === '1';", "const off = V.layers.get(nd.layer)?.get('_hidden') === '1';"],
  ['hidden layers drawn', "|| V.layers.get(nd.layer)?.get('_hidden') === '1';", ';'],
  ['the base pose ignored', "if (nd.attrs.has('_frm_r') || nd.attrs.has('_frm_t')) return poseOf(nd.attrs, '_frm_r', '_frm_t');", ''],
  // The answers (§VOX, 2026-11-25): hidden kept, frames, native past 10.
  ['hidden never kept', 'if (!off || keep){', 'if (!off){'],
  ['the rotation from the later keyframe', 'return { R: A.R, t: A.t.map(', 'return { R: B.R, t: A.t.map('],
  ['the position floored', 'Math.trunc((v * (b.f - g)', 'Math.floor((v * (b.f - g)'],
  ['the position snaps', 'if (!b) return A;', 'return A;'],
  ['no loop', 'if (loop) f = loopFrame(', 'if (false) f = loopFrame('],
  ['the loop\'s other way', 'last - (first - f - 1) % len', 'last - (first - f) % len'],
  ['keyframes in the order written', '.sort((a, b) => a.f - b.f || a.i - b.i)', ''],
  ['a model from the next keyframe', "nd.attrs.get('_loop') === '1')[0].k.model;", "nd.attrs.get('_loop') === '1')[1]?.k.model ?? 0;"],
  ['the META range ignored', 'if (m && +m[1] <= +m[2]){ lo = +m[1]; hi = +m[2]; }', 'if (m && +m[1] <= +m[2]){}'],
  ['an old file\'s frames all its first model', 'instances: [{ model: frame ?? 0,', 'instances: [{ model: 0,'],
  ['each frame its own box', 'if (d.some(Boolean)) for', 'if (false) for'],
  ['frames not added up', 'if (nf > 1 && placed > MAX_VOXELS)', 'if (false)'],
  ['native at most 10', 'if (Dn > MAX_NATIVE_D) notes.push', 'if (Dn > 10) notes.push'],
  ['wide keys overlap', 'morton(x >> 10, y >> 10, z >> 10) * 2 ** 30;', 'morton(x >> 10, y >> 10, z >> 10) * 2 ** 27;'],
  ['the wide sort\'s digit', 'for (let i = 0; i < n; i++) count[Math.floor(k[i] / P) % 2048]++;', 'for (let i = 0; i < n; i++) count[Math.floor(k[i] / P) % 1024]++;'],
  ['an earlier copy over a later', 'put(k, c){ const was = v[k] !== 0; v[k] = c; return was; },', 'put(k, c){ const was = v[k] !== 0; if (!was) v[k] = c; return was; },'],
  ['the hash keeps the earlier', 'put(k, c){ const i = slot(k), was = keys[i] === k; keys[i] = k; vals[i] = c; return was; },', 'put(k, c){ const i = slot(k), was = keys[i] === k; keys[i] = k; if (!was) vals[i] = c; return was; },'],
  // (`has` as any slot's would be no mutant: a probe stops only at its key or an empty slot.)
  ['the hash skips place 0', 'each(f){ for (let i = 0; i < cap; i++) if (keys[i] >= 0) f(keys[i], vals[i]); },', 'each(f){ for (let i = 0; i < cap; i++) if (keys[i] > 0) f(keys[i], vals[i]); },'],
  ['colour 0 kept', 'if (!c){ zero++; continue; }', ''],
  ['inside shows', '!T.has(k - NY * NZ) || !T.has(k + NY * NZ) || !T.has(k - NZ) || !T.has(k + NZ) || !T.has(k - 1) || !T.has(k + 1) ? 1 : 0;', '!T.has(k - NY * NZ) || !T.has(k + NY * NZ) ? 1 : 0;'],
  ['every scene through the hash', 'const T = cells <= denseMax ? denseTable(cells) : hashTable(total);', 'const T = hashTable(total);'],
  ['y not flipped', 'mq[1] - 1 - (Y[i] >> s) + off[2]', '(Y[i] >> s) + off[2]'],
  ['y and z swapped back', 'keys[i] = key((X[i] >> s) + off[0], (Z[i] >> s) + off[1],', 'keys[i] = key((X[i] >> s) + off[0], (Y[i] >> s) + off[1],'],
  ['no floor', 'Math.min(Math.round(0.04 * side), side - mw[1])', '0'],
  ['cells rounded down', 'mq = P.size.map(m => (m - 1 >> s) + 1)', 'mq = P.size.map(m => m >> s)'],
  ['every voxel\'s colour, shown or not', 'if (shown[v]){ r += palette[p]; g += palette[p + 1]; b += palette[p + 2]; c++; }', ''],
  ['a solid leaf a voxel', 'if (id === from.solid(l)) return to.solid(l + e);', 'if (id === from.solid(l)) return l ? to.solid(l + e) : to.solid(0);'],
  ['the fit one too deep', 'while (2 ** D < Math.max(...size)) D++;', 'while (2 ** D <= Math.max(...size)) D++;'],
  ['native below 6', 'Dn = Math.max(DEPTHS[0], F)', 'Dn = F'],
  ['native written twice', 'if (same >= 0){ plan.splice(same, 1);', 'if (same >= 0){'],
];

test('every mutant of vox-core.js is caught', { timeout: 900000 }, async t => {
  const src = readFileSync(join(ROOT, 'convert/vox-core.js'), 'utf8');
  const dir = mkdtempSync(join(ROOT, 'convert', '.vox-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in vox-core.js`);
      const file = join(dir, `vox-mutant-${k}.js`);
      writeFileSync(file, src.replace(from, to).replaceAll("from '../", "from '../../").replaceAll("from './", "from '../"));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { await suite(M, { quick: true }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 160)}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
