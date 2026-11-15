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
import { fileURLToPath } from 'node:url';
import { convertGlb, decodePng, thumbnail, nameOf, slugOf, DEPTHS } from '../convert/convert-core.js';
import { decodePng as zlibPng } from '../experiments/mesh-asset.mjs';
import { parseGlb, glbImages, glbMesh, analyse, bakeDepth } from '../experiments/glb-core.mjs';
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
