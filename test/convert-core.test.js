/* convert/convert-core.js, the page's glb → vdag, held to the script it
   stands in for (docs/convert.md).

   The promise: an asset whose textures are 8-bit PNG gives the page the
   script's files byte for byte. So the script itself runs here, as a child
   process (experiments/mesh-vdag.mjs on test/glb-fixture.js's asset, at
   D = 6 and 7, baked at six and eight bits and unbaked), and convertGlb must
   write the same bytes. They share glb-core.mjs; what they don't share is
   the reader's wrapper (fs and Buffer there, bytes here) and the PNG's
   inflate (zlib there, DecompressionStream here), and those are what this
   holds, with the fixture's PNGs using every filter type.

   Then what only the page does: images glb-core can't decode go to the
   platform's decoder (the worker's createImageBitmap), and the pixels it
   gives are used exactly as a PNG's would be (the same file as a PNG of
   them); an image beside the .glb is found among the files dropped with it;
   one nobody can decode is a note and its factor. The PNG decode against
   the script's (zlib) for every colour type; the picture against a dense
   projection; refusals. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createCounts } from '../dag-core.js';
import { rgb8 } from '../attr-core.js';
import { closestOnTri } from '../experiments/mesh-core.mjs';
import { readPly, plyMesh } from '../convert/ply-core.js';
import { sphereMesh, texturedGlb } from './ply-fixture.js';
import { convertGlb, decodePng, thumbnail, nameOf, slugOf, DEPTHS } from '../convert/convert-core.js';
import { decodePng as zlibPng } from '../experiments/mesh-asset.mjs';
import { parseGlb, glbImages, glbMesh, analyse, bakeDepth, bakeSkin } from '../experiments/glb-core.mjs';
import { fixtureGlb, png, rgbaTexture } from './glb-fixture.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

test('the PNG decode is the script\'s, for every colour type and filter', async () => {
  const w = 13, h = 11, ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  for (const type of [0, 2, 3, 4, 6]) for (const filter of [() => 0, y => y % 5, y => 4 - y % 5, () => 4]){
    const px = new Uint8Array(w * h * ch[type]);
    for (let i = 0; i < px.length; i++) px[i] = type === 3 ? (i * 7 + (i >> 3)) % 5 : (i * 151 + (i >> 4) * 29) & 255;
    const pal = type === 3 ? Uint8Array.from({ length: 15 }, (_, i) => i * 17) : null, trns = type === 3 ? Uint8Array.from([0, 128, 255]) : null;
    const bytes = png(w, h, type, px, { filter, pal, trns });
    const a = await decodePng(new Uint8Array(bytes)), b = zlibPng(bytes);
    assert.equal(a.w, w); assert.equal(a.h, h);
    assert.ok(same(a.rgba, b.rgba), `type ${type}: the page's pixels aren't the script's`);
  }
  // The texture the fixture's box uses, read back as written.
  const t = rgbaTexture(16, 16), d = await decodePng(new Uint8Array(png(16, 16, 6, t)));
  assert.ok(same(d.rgba, t));
  await assert.rejects(decodePng(new Uint8Array(png(4, 4, 2, new Uint8Array(4 * 4 * 6), { depth: 16 }))), /only 8-bit/);
});

test('the page writes the script\'s files, byte for byte', { timeout: 120000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'convert-core-')), glb = fixtureGlb(), file = join(dir, 'fixture-box.glb');
  try {
    writeFileSync(file, glb);
    for (const [k, flags, opts] of [['six', [], { bits: 6 }], ['eight', ['--bits=8'], { bits: 8 }], ['plain', ['--bake=off'], { bake: false }]]){
      const out = join(dir, k); mkdirSync(out);
      const r = spawnSync(process.execPath, [join(ROOT, 'experiments/mesh-vdag.mjs'), file, '--D=6,7', `--out=${out}`, ...flags], { encoding: 'utf8' });
      assert.equal(r.status, 0, `mesh-vdag.mjs ${flags.join(' ')} failed:\n${r.stderr}`);
      const stages = [], seen = [];
      const got = await convertGlb(glb, { name: nameOf(file), depths: [6, 7], ...opts, onStage: (D, s) => stages.push(`${D}:${s}`), onWorld: w => seen.push(w.D) });
      assert.deepEqual(seen, [6, 7]);
      assert.equal(got.worlds.length, 2);
      for (const w of got.worlds){
        assert.equal(w.file, `fixture-box-d${w.D}.vdag`);
        assert.ok(same(w.bytes, readFileSync(join(out, w.file))), `${k}, D = ${w.D}: not the script's bytes`);
        assert.equal(w.bits, opts.bake === false ? 0 : opts.bits);
        assert.ok(w.skin > 0 === (opts.bake !== false));
      }
      // Stages in order, the bake's only when baking.
      const want = ['null:reading', 'null:analysing', ...[6, 7].flatMap(D => [...(opts.bake === false ? ['shape'] : ['shape', 'skin', 'words']), 'writing', 'checking', 'picture', null].map(s => `${D}:${s}`))];
      assert.deepEqual(stages, want);
      assert.equal(got.asset.solid, 1);
      assert.equal(got.asset.components, 3);
      assert.equal(got.asset.textured, 2);
      assert.equal(got.asset.cutouts, 1);
      assert.deepEqual(got.asset.notes, []);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('images the core can\'t read go to the platform, and its pixels are used as a PNG\'s', async () => {
  const t = rgbaTexture(16, 16), asPng = { bytes: png(16, 16, 6, t), mimeType: 'image/png' };
  const want = (await convertGlb(fixtureGlb({ image0: asPng }), { name: 'x', depths: [6] })).worlds[0].bytes;
  const calls = [], platform = async (bytes, type) => { calls.push(type); return { w: 16, h: 16, rgba: t.slice() }; };
  // A JPEG (by its magic: the bytes needn't be one, the platform is a stand-in).
  const jpeg = { bytes: Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), mimeType: 'image/jpeg' };
  let r = await convertGlb(fixtureGlb({ image0: jpeg }), { name: 'x', depths: [6], platform });
  assert.deepEqual(calls.splice(0), ['image/jpeg']);
  assert.ok(same(r.worlds[0].bytes, want), 'a JPEG decoded by the platform isn\'t used as its pixels');
  assert.deepEqual(r.asset.notes, []);
  // A type that isn't PNG by name, magic or not.
  r = await convertGlb(fixtureGlb({ image0: { bytes: asPng.bytes, mimeType: 'image/webp' } }), { name: 'x', depths: [6], platform });
  assert.deepEqual(calls.splice(0), ['image/webp']);
  assert.ok(same(r.worlds[0].bytes, want));
  // A PNG glb-core refuses (16 bits) goes to the platform too, where the script skips it.
  const deep = { bytes: png(4, 4, 2, new Uint8Array(4 * 4 * 6), { depth: 16 }), mimeType: 'image/png' };
  r = await convertGlb(fixtureGlb({ image0: deep }), { name: 'x', depths: [6], platform });
  assert.deepEqual(calls.splice(0), ['image/png']);
  assert.ok(same(r.worlds[0].bytes, want));
  // Nobody can: a note, and the factor colours it (so not the PNG's file).
  r = await convertGlb(fixtureGlb({ image0: jpeg }), { name: 'x', depths: [6] });
  assert.equal(r.asset.notes.length, 1);
  assert.match(r.asset.notes[0], /^image 0 .*skipped: no image decoder here/);
  assert.equal(r.asset.textured, 1);
  assert.ok(!same(r.worlds[0].bytes, want));
  // An image beside the .glb: found among the files dropped with it (by its decoded name), else a note.
  const ext = fixtureGlb({ external: true });
  r = await convertGlb(ext, { name: 'x', depths: [6], files: new Map([['box texture.png', new Uint8Array(asPng.bytes)]]) });
  assert.deepEqual(r.asset.notes, []);
  assert.ok(same(r.worlds[0].bytes, want), 'an image beside the .glb isn\'t used');
  r = await convertGlb(ext, { name: 'x', depths: [6] });
  assert.match(r.asset.notes[0], /box%20texture\.png isn't in the \.glb/);
});

test('the picture is the front view of the world', async () => {
  const glb = fixtureGlb(), { J, BIN } = parseGlb(glb), images = [];
  for (const im of glbImages(J, BIN)) images.push(await decodePng(im.bytes));
  const G = glbMesh(J, BIN, images), A = analyse(G);
  for (const D of [6, 7]){
    const { b } = bakeDepth(G, A, D, { bake: false }), occ = b.store.expand(b.root, D), R = 2 ** D;
    const pic = thumbnail(b.store, b.root, D, null);
    assert.equal(pic.w, R);
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++){
      // Pixel (i, j) is column x = i, y = R − 1 − j, seen from +z: lit if any voxel is in it.
      const y = R - 1 - j; let any = false;
      for (let z = 0; z < R && !any; z++) any = !!occ[i + R * (y + R * z)];
      assert.equal(pic.rgba[4 * (i + R * j) + 3], any ? 255 : 0, `D = ${D}: pixel ${i}, ${j}`);
    }
  }
  // Past 256 a side, a pixel every 2^(D − 8) columns.
  assert.equal(thumbnail({ child: () => 0 }, 0, 9, null).w, 256);
});

test('names and refusals', async () => {
  assert.equal(nameOf('/a/b/Knight Final.GLB'), 'Knight Final');
  assert.equal(slugOf('Knight Final'), 'knight-final');
  assert.equal(slugOf('***'), 'asset');
  assert.deepEqual(DEPTHS, [6, 7, 8, 9, 10]);
  const glb = fixtureGlb();
  await assert.rejects(convertGlb(glb, { depths: [11] }), /D = 11/);
  await assert.rejects(convertGlb(glb, { depths: [5] }), /D = 5/);
  await assert.rejects(convertGlb(glb, { depths: [6], bits: 7 }), /bits is 6 or 8/);
  await assert.rejects(convertGlb(new Uint8Array(64), { depths: [6] }), /not a glTF binary/);
});

/* ---- bakeSkin's grid start (convert.md §PLY Q2, 2026-11-18) ---------------------------------
   A skin voxel's word is the nearest asset triangle's colour at its centre
   (ties to the lowest index), or baker's when that triangle is cut away
   there. Both starts are held to that, worked out here by brute force over
   every triangle, on the fixture (textures, a cutout card, a sheet), the
   textured box (faces meeting at shared corners, where ties are) and a
   sphere of small triangles; then mutants of the grid's text. */
async function bakeCases(){
  const cases = [];
  const glb = fixtureGlb(), { J, BIN } = parseGlb(glb), images = [];
  for (const im of glbImages(J, BIN)) images.push(await decodePng(im.bytes));
  cases.push(['fixture', glbMesh(J, BIN, images)]);
  const tg = texturedGlb(), T = parseGlb(tg), ti = [];
  for (const im of glbImages(T.J, T.BIN)) ti.push(await decodePng(im.bytes));
  cases.push(['textured box', glbMesh(T.J, T.BIN, ti)]);
  async function* one(b){ yield b; }
  cases.push(['sphere', plyMesh(await readPly(one(sphereMesh('le', 40))))]);
  return cases;
}
function bruteWords(M, sample, store, skin, D, slow){
  let nA = 0; while (nA < M.n && M.src[nA] >= 0) nA++;
  const N = 2 ** D, list = [], bary = [0, 0, 0], p = [0, 0, 0];
  const morton = (x, y, z) => { let m = 0; for (let b = 0; b < D; b++) m += ((x >> b & 1) + 2 * (y >> b & 1) + 4 * (z >> b & 1)) * 8 ** b; return m; };
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (store.query(skin, D, x, y, z)) list.push([morton(x, y, z), x, y, z]);
  list.sort((a, b) => a[0] - b[0]);
  return list.map(([, x, y, z]) => {
    p[0] = x + 0.5; p[1] = y + 0.5; p[2] = z + 0.5;
    let best = Infinity, bi = -1;
    for (let i = 0; i < nA; i++){ const d = closestOnTri(M, i, p, bary); if (d < best){ best = d; bi = i; } }
    if (M.keep && !M.keep(bi, p)){ const c = slow(x, y, z); return rgb8(c[0], c[1], c[2]); }
    closestOnTri(M, bi, p, bary);
    const c = sample(bi, bary);
    return rgb8(c[0], c[1], c[2]);
  });
}
async function bakeSuite(bakeSkin, { quick = false } = {}){
  for (const [what, G] of await bakeCases()){
    const A = analyse(G);
    for (const D of quick ? [7] : [6, 7, 8]){
      // The real build for the shape, the skin and the sampler (no words); the bake under test on top.
      const { M, sample, b, sk, slow } = bakeDepth(G, A, D, { colour: () => ({ words: null }) });
      const oracle = bruteWords(M, sample, b.store, sk.root, D, slow), tests = {};
      for (const start of ['grid', 'root']){
        const W = bakeSkin(G, M, sample, b.store, sk.root, D, slow, { start });
        const words = Array.from(W.words); tests[start] = W.tests;
        assert.equal(words.length, createCounts(b.store).of(sk.root));
        assert.deepEqual(words, oracle, `${what}, D = ${D}, start ${start}: not the nearest triangle's words`);
      }
      if (D === 8) assert.ok(tests.grid < tests.root, `${what}: the grid made ${tests.grid} tests, the walk ${tests.root}`);
    }
  }
}
test('bakeSkin from a grid: the nearest triangle\'s words, as from the root', { timeout: 300000 }, async () => {
  await bakeSuite(bakeSkin);
});
const BAKE_MUTANTS = [
  // The bound is a worst case, so a little too tight (0.75) passes on these assets; a whole voxel too tight doesn't.
  ['the bound too tight', "inset = start === 'grid' ? 0.5 : 0;", "inset = start === 'grid' ? 1 : 0;"],
  ['the cell\'s bound too tight', 'const lim = Math.sqrt(best) + 2 * (h - 0.5) * R3 + 1e-9 * side;', 'const lim = Math.sqrt(best) + 1e-9 * side;'],
  ['the rings stop at the first that holds one', 'if (best < Infinity && (r - 0.5) * side >', 'if (best < Infinity && r > 0 || 0 >'],
  // Not a mutant: the list's sort (ties to the lowest index). place() nudges every asset off the grid, so an
  // exact tie between two triangles in different bins needs a coincidence none of these assets has.
  ['a triangle in its first corner\'s bin', 'lo.push(Math.max(0, Math.floor(Math.min(a, b, c) / side))); hi.push(Math.min(n - 1, Math.floor(Math.max(a, b, c) / side)));', 'lo.push(Math.max(0, Math.floor(a / side))); hi.push(Math.min(n - 1, Math.floor(a / side)));'],
];
test('every mutant of the grid start is caught', { timeout: 600000 }, async t => {
  const src = readFileSync(join(ROOT, 'experiments/glb-core.mjs'), 'utf8'), dir = mkdtempSync(join(ROOT, 'experiments', '.bake-mutants-'));
  try {
    for (const [k, [name, from, to]] of BAKE_MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in glb-core.mjs`);
      const file = join(dir, `glb-mutant-${k}.mjs`);
      writeFileSync(file, src.replace(from, to).replaceAll("from '../", "from '../../").replaceAll("from './", "from '../"));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { await bakeSuite(M.bakeSkin, { quick: true }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 160)}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
