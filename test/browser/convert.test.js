/* convert/index.html, the page that makes world files from a .glb or a .ply (docs/convert.md),
   by its real controls: the file input (DevTools' setFileInputFiles), drops
   (a DragEvent carrying Files), the depth boxes, the colour menu, cancel,
   again, remove, and the settings kept across a reload.

   Every file the page makes must be the bytes convert-core.js makes in
   Node for the same asset and settings, which test/convert-core.test.js
   holds to experiments/mesh-vdag.mjs's own. So this holds the worker, the
   browser's DecompressionStream, and the wiring. A JPEG goes through the
   worker's platform decoder: the page decodes the same JPEG on its main
   thread the same way, and a PNG of those pixels, converted in Node, must be
   the page's file. An image beside the .glb, dropped with it, is used. A
   binary PLY cloud picked and an ASCII PLY mesh dropped (test/ply-fixture.js)
   must be Node's convertPly bytes, which test/ply-core.test.js holds to its
   oracles. The PLY row (convert.md §PLY, answered 2026-11-18): splats with
   a point size and an opacity, a textured box dropped with its two PNGs, a
   sphere coloured from its vertices, each Node's bytes for those settings,
   and the row's settings across a reload. And on its own, a 130 MB ASCII
   cloud: done, with progress shown while it's read, the page's thread never
   stalled, Node's bytes. A .vox (convert.md §VOX, 2026-11-25): a scene
   picked (two models, four copies, its native depth one of the depths
   asked for, so written once), two dropped with no depth ticked (native
   alone; one an old file on the default palette), one with native off and
   no colour, a .vox refused with neither, a scene with its hidden objects
   kept and an animation of ten frames (§VOX's answers), each Node's
   convertVox bytes, and the VOX row across a reload.

   Then mutants of the page's wiring (CONVERT_MUTANTS), each a copy written
   beside it as convert/mutant-convert-<k>.html (gitignored), which the same
   run must fail. A mutant's text must occur exactly once in the page.

   CONVERT_PAGE picks the page (default convert/index.html). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync, mkdtempSync, createReadStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';
import { convertGlb, convertPly } from '../../convert/convert-core.js';
import { fixtureGlb, png, rgbaTexture } from '../glb-fixture.js';
import { cloud, mesh, bigCloud, splat, texturedMesh, boxTextures, sphereMesh } from '../ply-fixture.js';
import { convertVox } from '../../convert/vox-core.js';
import { oneModel, sceneFile, oldFile, animFile } from '../vox-fixture.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.CONVERT_PAGE || 'convert/index.html';
let server, browser, dir, consoleErrors = [];
const b64 = u8 => Buffer.from(u8).toString('base64');
const PNG = { bytes: null };

before(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), 'convert-page-'));
  writeFileSync(join(dir, 'fixture-box.glb'), fixtureGlb());
  writeFileSync(join(dir, 'cloud scan.ply'), cloud('le'));
  writeFileSync(join(dir, 'castle scene.vox'), sceneFile());
  PNG.bytes = png(16, 16, 6, rgbaTexture(16, 16));
  server = await serveStatic();
  browser = await launchChrome(chrome);
  browser.session.ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      consoleErrors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
    if (m.method === 'Runtime.exceptionThrown')
      consoleErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function setDepths(s, want){
  await s.evaluate(`(() => { for (const D of [6, 7, 8, 9, 10]){ const c = document.getElementById('d' + D); if (c.checked !== ${JSON.stringify(want)}.includes(D)) c.click(); } return true; })()`);
}
async function setColour(s, v){
  await s.evaluate(`(() => { const c = document.getElementById('colour'); c.value = '${v}'; c.dispatchEvent(new Event('change')); return true; })()`);
}
async function setControl(s, id, v){
  await s.evaluate(`(() => { const c = document.getElementById('${id}'); c.value = '${v}'; c.dispatchEvent(new Event('change')); return true; })()`);
}
async function setCheck(s, id, on){
  await s.evaluate(`(() => { const c = document.getElementById('${id}'); if (c.checked !== ${on}) c.click(); return true; })()`);
}
async function drop(s, files){
  await s.evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, data] of ${JSON.stringify(files)}){
      const t = atob(data), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
      dt.items.add(new File([u], name));
    }
    for (const type of ['dragenter', 'dragover', 'drop']) document.getElementById('drop').dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    return true;
  })()`);
}
const jobs = s => s.evaluate('__convert.jobs()');
async function* chunked(bytes, size = 1 << 16){ for (let o = 0; o < bytes.length; o += size) yield bytes.slice(o, o + size); }
async function pick(s, path){
  const { root } = await s.send('DOM.getDocument', { depth: 0 }), { nodeId } = await s.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#files' });
  await s.send('DOM.setFileInputFiles', { nodeId, files: [path] });
}
// The newest card's line about its asset (a flash is a .job too, at the top, so not by index).
const lastAbout = s => s.evaluate(`[...document.querySelectorAll('.job')].at(-1).querySelector('.about').textContent`);
async function settled(s, n, label){
  await s.waitFor(`__convert.idle() && __convert.jobs().length === ${n}`, { timeout: 120000, label });
  return (await jobs(s))[n - 1];
}
async function filesOf(s, i){
  const js = await jobs(s), out = [];
  for (let k = 0; k < js[i].worlds.length; k++) out.push(Buffer.from(await s.evaluate(`__convert.bytes(${i}, ${k})`), 'base64'));
  return out;
}
async function expectSame(s, i, expected, what){
  const got = await filesOf(s, i);
  assert.equal(got.length, expected.worlds.length, `${what}: ${got.length} files, not ${expected.worlds.length}`);
  for (const [k, w] of expected.worlds.entries()) assert.ok(Buffer.compare(got[k], Buffer.from(w.bytes)) === 0, `${what}, D = ${w.D}: not Node's bytes`);
}

/* The whole run, on one page. Throws at the first thing wrong. */
async function drive(s, page){
  consoleErrors = [];
  await s.send('Page.navigate', { url: `${server.origin}/${page}` });
  await s.waitFor('!!window.__convert', { timeout: 30000, label: 'the convert page to boot' });
  await s.evaluate('(localStorage.clear(), true)');
  await s.send('Page.reload', {});
  await s.waitFor('!!window.__convert', { timeout: 30000, label: 'the convert page to boot again' });

  // 1. The file input: D = 6 and 7, six bits.
  await setDepths(s, [6, 7]); await setColour(s, '6');
  const { root } = await s.send('DOM.getDocument', { depth: 0 }), { nodeId } = await s.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#files' });
  await s.send('DOM.setFileInputFiles', { nodeId, files: [join(dir, 'fixture-box.glb')] });
  let j = await settled(s, 1, 'the picked file');
  assert.equal(j.state, 'done', `the picked file: ${j.state} ${j.error ?? ''}`);
  assert.deepEqual(j.worlds.map(w => w.file), ['fixture-box-d6.vdag', 'fixture-box-d7.vdag']);
  await expectSame(s, 0, await convertGlb(fixtureGlb(), { name: 'fixture-box', depths: [6, 7], bits: 6 }), 'the picked file');
  const ui = await s.evaluate(`(() => {
    const cards = [...document.querySelectorAll('.job')].at(-1), cvs = [...cards.querySelectorAll('.world canvas')];
    const lit = cvs.map(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 0; return n; });
    return { lit, links: [...cards.querySelectorAll('.world a')].map(a => [a.download, a.href.slice(0, 5)]), about: cards.querySelector('.about').textContent };
  })()`);
  assert.equal(ui.lit.length, 2);
  assert.ok(ui.lit.every(n => n > 100), `pictures not drawn: ${ui.lit}`);
  assert.deepEqual(ui.links, [['fixture-box-d6.vdag', 'blob:'], ['fixture-box-d7.vdag', 'blob:']]);
  assert.match(ui.about, /^16 triangles in 3 meshes .* 1 solid · 3 materials, 2 textured .* 1 alpha cutout$/);

  // 2. A drop of a .glb whose texture sits beside it, with that texture: D = 6, eight bits.
  await setDepths(s, [6]); await setColour(s, '8');
  const files = new Map([['box texture.png', new Uint8Array(PNG.bytes)]]), ext = fixtureGlb({ external: true });
  await drop(s, [['fixture-ext.glb', b64(ext)], ['box texture.png', b64(PNG.bytes)]]);
  j = await settled(s, 2, 'the dropped pair');
  assert.equal(j.state, 'done', `the dropped pair: ${j.state} ${j.error ?? ''}`);
  assert.equal(j.notes, '');
  await expectSame(s, 1, await convertGlb(ext, { name: 'fixture-ext', depths: [6], bits: 8, files }), 'the dropped pair');

  // 3. A JPEG, through the worker's platform decoder: the page's main thread decodes it the same way.
  const jp = await s.evaluate(`(async () => {
    const c = new OffscreenCanvas(16, 16), g = c.getContext('2d');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++){ g.fillStyle = 'rgb(' + (x * 16) + ',' + (y * 16) + ',' + ((x ^ y) * 16) + ')'; g.fillRect(x, y, 1, 1); }
    const jpeg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer());
    const bmp = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const d = new OffscreenCanvas(16, 16), h = d.getContext('2d', { willReadFrequently: true }); h.drawImage(bmp, 0, 0);
    const px = h.getImageData(0, 0, 16, 16).data, enc = u => { let s = ''; for (const b of u) s += String.fromCharCode(b); return btoa(s); };
    return { jpeg: enc(jpeg), px: enc(px) };
  })()`);
  const jpeg = Buffer.from(jp.jpeg, 'base64'), px = new Uint8Array(Buffer.from(jp.px, 'base64'));
  assert.equal(jpeg[0], 0xff);
  await drop(s, [['fixture-jpeg.glb', b64(fixtureGlb({ image0: { bytes: jpeg, mimeType: 'image/jpeg' } }))]]);
  j = await settled(s, 3, 'the JPEG');
  assert.equal(j.state, 'done', `the JPEG: ${j.state} ${j.error ?? ''}`);
  assert.equal(j.notes, '', 'the JPEG was skipped');
  await expectSame(s, 2, await convertGlb(fixtureGlb({ image0: { bytes: png(16, 16, 6, px), mimeType: 'image/png' } }), { name: 'fixture-jpeg', depths: [6], bits: 8 }), 'the JPEG');

  // 4. No depth: refused, nothing queued.
  await setDepths(s, []);
  await drop(s, [['fixture-box.glb', b64(fixtureGlb())]]);
  await sleep(300);
  assert.equal((await jobs(s)).length, 3, 'a file was queued with no depth');
  assert.match(await s.evaluate(`document.querySelector('#jobs .status.bad')?.textContent ?? ''`), /pick at least one depth/);

  // 5. Cancel while running, then again with the settings as they are now.
  await setDepths(s, [10]); await setColour(s, '6');
  await drop(s, [['slow.glb', b64(fixtureGlb())]]);
  await s.waitFor(`__convert.jobs()[3]?.state === 'running'`, { timeout: 30000, label: 'the slow job to start' });
  await s.evaluate(`([...document.querySelectorAll('.job')].at(-1).querySelector('.buttons button:nth-child(3)').click(), true)`);
  j = await settled(s, 4, 'the cancel');
  assert.equal(j.state, 'cancelled');
  assert.equal(j.worlds.length, 0);
  await setDepths(s, [6]); await setColour(s, '0');
  await s.evaluate(`([...document.querySelectorAll('.job')].at(-1).querySelector('.buttons button:nth-child(2)').click(), true)`);
  j = await settled(s, 4, 'again');
  assert.equal(j.state, 'done', `again: ${j.state} ${j.error ?? ''}`);
  assert.deepEqual([j.depths, j.bake], [[6], false]);
  await expectSame(s, 3, await convertGlb(fixtureGlb(), { name: 'slow', depths: [6], bake: false }), 'again, unbaked');

  // 6. Remove: the first goes, the rest stay in order.
  await s.evaluate(`(document.querySelector('.job .buttons button:nth-child(4)').click(), true)`);
  assert.deepEqual((await jobs(s)).map(j => j.name), ['fixture-ext.glb', 'fixture-jpeg.glb', 'slow.glb']);

  // 7. A binary PLY point cloud through the file input: D = 6 and 7, six bits. The worker reads the File itself.
  await setDepths(s, [6, 7]); await setColour(s, '6');
  await pick(s, join(dir, 'cloud scan.ply'));
  // Taken, or refused at once (a flash naming it), rather than waited on.
  await s.waitFor(`__convert.jobs().length === 4 || [...document.querySelectorAll('#jobs .status.bad')].some(e => e.textContent.includes('cloud scan'))`, { timeout: 30000, label: 'the cloud taken' });
  assert.equal((await jobs(s)).length, 4, 'the .ply wasn\'t taken');
  j = await settled(s, 4, 'the picked cloud');
  assert.equal(j.state, 'done', `the picked cloud: ${j.state} ${j.error ?? ''}`);
  assert.deepEqual(j.worlds.map(w => w.file), ['cloud-scan-d6.vdag', 'cloud-scan-d7.vdag']);
  assert.match(j.notes, /2 points with no finite place dropped/);
  assert.equal(await lastAbout(s), 'a point cloud (PLY, binary): 602 points, coloured');
  await expectSame(s, 3, await convertPly(chunked(cloud('le')), { name: 'cloud scan', depths: [6, 7], bits: 6 }), 'the picked cloud');

  // 8. A dropped ASCII PLY mesh: D = 6, eight bits.
  await setDepths(s, [6]); await setColour(s, '8');
  await drop(s, [['box.ply', b64(mesh('ascii'))]]);
  j = await settled(s, 5, 'the dropped mesh');
  assert.equal(j.state, 'done', `the dropped mesh: ${j.state} ${j.error ?? ''}`);
  assert.equal(await lastAbout(s), 'a mesh (PLY, ASCII): 13 triangles, 2 components, 1 solid · vertex colours');
  await expectSame(s, 4, await convertPly(chunked(mesh('ascii')), { name: 'box', depths: [6], bits: 8 }), 'the dropped mesh');

  // 9. The PLY row. Splats, each a ball of radius 2½, the faint dropped: D = 6, six bits.
  await setColour(s, '6'); await setControl(s, 'point', 'ball:2'); await setControl(s, 'opacity', '0.3');
  await drop(s, [['splats.ply', b64(splat('le'))]]);
  j = await settled(s, 6, 'the splats');
  assert.equal(j.state, 'done', `the splats: ${j.state} ${j.error ?? ''}`);
  assert.deepEqual([j.point, j.opacity], [{ shape: 'ball', r: 2 }, 0.3]);
  assert.match(j.notes, /points under opacity 0.3 dropped/);
  assert.match(await lastAbout(s), /^a point cloud \(PLY, binary\): 300 points, Gaussian splats .*, \d+ kept · a point a ball of radius 2½$/);
  assert.match(j.status, /baked, 6 bits · a point a ball of radius 2½ · opacity ≥ 0.3$/);
  await expectSame(s, 5, await convertPly(chunked(splat('le')), { name: 'splats', depths: [6], point: { shape: 'ball', r: 2 }, opacity: 0.3 }), 'the splats');

  // 10. A textured box dropped with its two PNGs (and a mesh colour from vertices asked for, which a texture overrides).
  await setControl(s, 'point', 'cube:1'); await setControl(s, 'opacity', '0'); await setControl(s, 'meshColour', 'vertices');
  const [t0, t1] = boxTextures(), texFiles = new Map([['box texture.png', new Uint8Array(t0)], ['trim.png', new Uint8Array(t1)]]);
  await drop(s, [['tex box.ply', b64(texturedMesh('ascii'))], ['box texture.png', b64(t0)], ['trim.png', b64(t1)]]);
  j = await settled(s, 7, 'the textured box');
  assert.equal(j.state, 'done', `the textured box: ${j.state} ${j.error ?? ''}`);
  assert.equal(await lastAbout(s), 'a mesh (PLY, ASCII): 13 triangles, 2 components, 1 solid · 2 textures');
  assert.match(j.notes, /vertex colours left out/);
  await expectSame(s, 6, await convertPly(chunked(texturedMesh('ascii')), { name: 'tex box', depths: [6], files: texFiles }), 'the textured box');

  // 11. A sphere coloured from its vertices.
  await drop(s, [['ball.ply', b64(sphereMesh('le', 40))]]);
  j = await settled(s, 8, 'the vertex-coloured sphere');
  assert.equal(j.state, 'done', `the sphere: ${j.state} ${j.error ?? ''}`);
  assert.match(await lastAbout(s), /vertex colours, coloured from its vertices$/);
  await expectSame(s, 7, await convertPly(chunked(sphereMesh('le', 40)), { name: 'ball', depths: [6], meshColour: 'vertices' }), 'the sphere from its vertices');

  // 13. A .vox scene picked: D = 6 and 7, eight bits, and native, which is D = 6: written once.
  await setDepths(s, [6, 7]); await setColour(s, '8'); await setCheck(s, 'voxNative', true);
  await pick(s, join(dir, 'castle scene.vox'));
  await s.waitFor(`__convert.jobs().length === 9 || [...document.querySelectorAll('#jobs .status.bad')].some(e => e.textContent.includes('castle scene'))`, { timeout: 30000, label: 'the scene taken' });
  assert.equal((await jobs(s)).length, 9, 'the .vox wasn\'t taken');
  j = await settled(s, 9, 'the picked scene');
  assert.equal(j.state, 'done', `the picked scene: ${j.state} ${j.error ?? ''}`);
  const scene = await convertVox(sceneFile(), { name: 'castle scene', depths: [6, 7], bits: 8 }), sa = scene.asset;
  assert.deepEqual(j.worlds.map(w => [w.file, w.native, w.scale]), [['castle-scene-d7.vdag', false, 1], ['castle-scene-native-d6.vdag', true, 0]]);
  assert.equal(await lastAbout(s), `a MagicaVoxel model (.vox 200): ${sa.voxels} voxels in 2 models, 4 copies, ${sa.size.join(' × ')} · native at D = 6`);
  assert.equal(j.notes, sa.notes.join(' · '));
  assert.match(j.notes, /written once, as native/);
  assert.match(j.status, /^done in .* · baked, 8 bits$/);
  const cards = await s.evaluate(`[...[...document.querySelectorAll('.job')].at(-1).querySelectorAll('.world')].map(c => [c.querySelector('.d').textContent, c.querySelector('.facts').textContent.split('\\n')[1]])`);
  assert.deepEqual(cards, [['D = 7', 'each voxel 2³'], ['native, D = 6', 'a voxel a voxel']]);
  await expectSame(s, 8, scene, 'the picked scene');

  // 14. Two dropped with no depth ticked: native alone. One is an old file, frames as models, the default palette.
  await setDepths(s, []); await setColour(s, '6');
  await drop(s, [['knight.vox', b64(oneModel())], ['old frames.vox', b64(oldFile())]]);
  await s.waitFor(`__convert.jobs().length === 11 || [...document.querySelectorAll('#jobs .status.bad')].some(e => /pick at least one depth/.test(e.textContent))`, { timeout: 30000, label: 'the pair taken' });
  assert.equal((await jobs(s)).length, 11, 'native alone wasn\'t enough for a .vox');
  j = await settled(s, 11, 'the dropped pair of .vox');
  const both = await jobs(s);
  assert.deepEqual(both.slice(9).map(j => [j.state, j.worlds.map(w => w.file)]), [['done', ['knight-native-d6.vdag']], ['done', ['old-frames-native-d6.vdag']]]);
  assert.match(both[9].status, /^done in /);
  const oldA = (await convertVox(oldFile(), { name: 'old frames', depths: [] })), oa = oldA.asset;
  assert.equal(await lastAbout(s), `a MagicaVoxel model (.vox 150): ${oa.voxels} voxels in 2 models, 1 copy, ${oa.size.join(' × ')} · 2 frames · native at D = 6 · the default palette`);
  assert.match(j.notes, /older files kept animation frames as models, so a frame a model/);
  await expectSame(s, 9, await convertVox(oneModel(), { name: 'knight', depths: [] }), 'the dropped knight');
  await expectSame(s, 10, oldA, 'the old file');

  // 15. Native off and no colour: D = 6 alone, the shape. Native off with no depth is refused.
  await setDepths(s, [6]); await setColour(s, '0'); await setCheck(s, 'voxNative', false);
  await drop(s, [['plain.vox', b64(oneModel())]]);
  j = await settled(s, 12, 'the plain .vox');
  assert.deepEqual([j.state, j.voxNative, j.bake, j.worlds.map(w => [w.file, w.scale])], ['done', false, false, [['plain-d6.vdag', 2]]]);
  assert.match(j.status, /^done in .* · no colour$/);
  await expectSame(s, 11, await convertVox(oneModel(), { name: 'plain', depths: [6], native: false, bake: false }), 'the plain .vox');
  await setDepths(s, []);
  await drop(s, [['plain.vox', b64(oneModel())]]);
  await sleep(300);
  assert.equal((await jobs(s)).length, 12, 'a .vox was queued with no depth and no native');

  // 16. The answers: the scene with its hidden objects kept, and an animation, ten frames a file. Native alone, eight bits.
  await setCheck(s, 'voxNative', true); await setCheck(s, 'voxHidden', true); await setColour(s, '8');
  await drop(s, [['kept.vox', b64(sceneFile())], ['anim.vox', b64(animFile())]]);
  await s.waitFor(`__convert.jobs().length === 14 || [...document.querySelectorAll('#jobs .status.bad')].some(e => /pick at least one depth/.test(e.textContent))`, { timeout: 30000, label: 'the answers taken' });
  j = await settled(s, 14, 'the kept scene and the animation');
  const answers = await jobs(s), keptN = await convertVox(sceneFile(), { name: 'kept', depths: [], hidden: true, bits: 8 }), animN = await convertVox(animFile(), { name: 'anim', depths: [], hidden: true, bits: 8 });
  assert.deepEqual(keptN.worlds.map(w => [w.file, w.frames]), [['kept-native-d8.vdag', 1]], 'kept: the hidden copies widen it to D = 8');
  assert.deepEqual(answers.slice(12).map(j => [j.state, j.voxHidden, j.worlds.map(w => [w.file, w.frames])]), [['done', true, [['kept-native-d8.vdag', 1]]], ['done', true, [['anim-native-d6.vdag', 10]]]]);
  assert.match(answers[12].status, /^done in .* · baked, 8 bits · hidden kept$/);
  assert.match(answers[12].notes, /2 hidden objects kept/);
  assert.match(await lastAbout(s), / · 10 frames · native at D = 6$/);
  const frameCard = await s.evaluate(`[...document.querySelectorAll('.job')].at(-1).querySelector('.world .facts').textContent.split('\\n')[2]`);
  assert.equal(frameCard, '10 frames, the first:');
  await expectSame(s, 12, keptN, 'the hidden kept');
  await expectSame(s, 13, animN, 'the animation');
  await setCheck(s, 'voxNative', false);
  await setDepths(s, [6]); await setColour(s, '0'); await setControl(s, 'opacity', '0.45');

  // 12. The settings outlive a reload.
  await s.send('Page.reload', {});
  await s.waitFor('!!window.__convert', { timeout: 30000, label: 'the reload' });
  const kept = await s.evaluate(`({ depths: [6, 7, 8, 9, 10].filter(D => document.getElementById('d' + D).checked), colour: document.getElementById('colour').value,
    point: document.getElementById('point').value, opacity: document.getElementById('opacity').value, meshColour: document.getElementById('meshColour').value, voxNative: document.getElementById('voxNative').checked, voxHidden: document.getElementById('voxHidden').checked })`);
  assert.deepEqual(kept, { depths: [6], colour: '0', point: 'cube:1', opacity: '0.45', meshColour: 'vertices', voxNative: false, voxHidden: true });
  assert.deepEqual(consoleErrors, []);
}

test('convert page: picked and dropped files make Node\'s bytes; cancel, again, remove, settings', { skip, timeout: 300000 }, async () => {
  await drive(browser.session, PAGE);
});

/* What .ply support was asked for: files of 120 MB and more, without the tab
   giving out. A 130 MB ASCII cloud (3.7 million points) is picked; the worker
   reads it a slice at a time and says how far it's got, the page's thread
   never stops for long (a 20 ms ticker's longest gap), and the file is
   Node's. Not in the mutant runs: it's the cost of a minute. */
test('convert page: a 130 MB ASCII cloud, read in the worker with progress, the page never stalls', { skip, timeout: 300000 }, async () => {
  const s = browser.session, path = join(dir, 'big cloud.ply');
  await bigCloud(path, 3_700_000);
  consoleErrors = [];
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}` });
  await s.waitFor('!!window.__convert', { timeout: 30000, label: 'the convert page to boot' });
  // The PLY row as it opens: the run before leaves its settings saved.
  await setDepths(s, [8]); await setColour(s, '6'); await setControl(s, 'point', 'cube:0'); await setControl(s, 'opacity', '0'); await setControl(s, 'meshColour', 'triangles');
  await s.evaluate(`(() => {
    const g = window.__watch = { last: performance.now(), max: 0, seen: new Set() };
    setInterval(() => {
      const now = performance.now(); g.max = Math.max(g.max, now - g.last); g.last = now;
      const st = document.querySelector('.job .status')?.textContent; if (st) g.seen.add(st.replace(/ · .*$/, ''));
    }, 20);
    return true;
  })()`);
  const t0 = performance.now();
  await pick(s, path);
  const j = await settled(s, 1, 'the big cloud');
  const took = performance.now() - t0;
  assert.equal(j.state, 'done', `the big cloud: ${j.state} ${j.error ?? ''}`);
  const watch = await s.evaluate('({ max: __watch.max, seen: [...__watch.seen] })');
  const pct = watch.seen.map(t => /^reading the file (\d+)%$/.exec(t)?.[1]).filter(Boolean).map(Number);
  assert.ok(pct.some(p => p > 0 && p < 100), `no progress shown while reading: ${watch.seen.join(' | ')}`);
  assert.ok(watch.max < 1000, `the page's thread stopped for ${watch.max.toFixed(0)} ms`);
  const want = await convertPly(createReadStream(path, { highWaterMark: 8 << 20 }), { name: 'big cloud', depths: [8] });
  await expectSame(s, 0, want, 'the big cloud');
  assert.deepEqual(consoleErrors, []);
  console.log(`# the big cloud: ${(took / 1000).toFixed(1)} s in the page, ${pct.length} progress steps, longest stall ${watch.max.toFixed(0)} ms`);
});

const CONVERT_MUTANTS = [
  ['the depth boxes ignored', 'const depths = DEPTHS.filter(D => document.getElementById(`d${D}`).checked), c = +colourSel.value,', 'const depths = [6, 7], c = +colourSel.value,'],
  ['eight bits ignored', 'return { depths, bake: c !== 0, bits: c || 6,', 'return { depths, bake: c !== 0, bits: 6,'],
  ['the colour menu ignored', 'return { depths, bake: c !== 0, bits: c || 6,', 'return { depths, bake: true, bits: c || 6,'],
  ['a drop takes one file', 'const all = [...list], models', 'const all = [...list].slice(0, 1), models'],
  ['files beside it not sent', 'w.postMessage({ glb, files, ...opts }', 'w.postMessage({ glb, files: [], ...opts }'],
  ['the file\'s whole name', 'name: job.name, depths: job.s.depths', 'name: job.file.name, depths: job.s.depths'],
  ['cancel does nothing', "if (job.state !== 'running' && job.state !== 'waiting') return;", 'return;'],
  ['again keeps the old settings', 'job.again.onclick = () => { reset(job, settings()); next(); };', 'job.again.onclick = () => { reset(job, job.s); next(); };'],
  ['no picture', 'if (w.thumb){', 'if (false){'],
  ['saved depths not read', 'const chosen = new Set(Array.isArray(saved.depths) ? saved.depths.filter(d => DEPTHS.includes(d)) : [8, 10]);', 'const chosen = new Set([8, 10]);'],
  ['saved colour not read', "if (['6', '8', '0'].includes(String(saved.colour))) colourSel.value = String(saved.colour);", ''],
  ['a .ply not taken', 'models = all.filter(f => /\\.(glb|ply|vox)$/i.test(f.name))', 'models = all.filter(f => /\\.(glb|vox)$/i.test(f.name))'],
  ['a .ply read as a .glb', 'const ply = /\\.ply$/i.test(job.file.name)', 'const ply = false'],
  ['a cloud described as a mesh', "if (a.kind === 'points'){", 'if (false){'],
  ['a PLY mesh described as a .glb', "if (a.kind === 'mesh'){", 'if (false){'],
  ['no depth still queues', "  if (!models.every(f => hasWork(s, f))){ flash('pick at least one depth'); return; }\n  for (const file", '  for (const file'],
  // The PLY row (convert.md §PLY, 2026-11-18).
  ['every point a cube', 'point: { shape, r: +r }, opacity', "point: { shape: 'cube', r: +r }, opacity"],
  ['the point not sent', 'Object.assign(opts, { point: job.s.point, opacity', 'Object.assign(opts, { opacity'],
  ['the opacity not sent', 'opacity: job.s.opacity, meshColour: job.s.meshColour });', 'meshColour: job.s.meshColour });'],
  ['the mesh colour not sent', 'meshColour: job.s.meshColour });', '});'],
  ['a .ply\'s images not sent', 'w.postMessage({ ply: job.file, files, ...opts }', 'w.postMessage({ ply: job.file, files: [], ...opts }'],
  ['saved point not read', 'if ([...pointSel.options].some(o => o.value === saved.point)) pointSel.value = saved.point;', ''],
  ['saved opacity not read', 'if (Number.isFinite(saved.opacity) && saved.opacity >= 0 && saved.opacity <= 1) opacityIn.value = String(saved.opacity);', ''],
  ['saved mesh colour not read', "if (saved.meshColour === 'vertices' || saved.meshColour === 'triangles') meshSel.value = saved.meshColour;", ''],
  // The VOX row (convert.md §VOX, 2026-11-25).
  ['a .vox not taken', 'models = all.filter(f => /\\.(glb|ply|vox)$/i.test(f.name))', 'models = all.filter(f => /\\.(glb|ply)$/i.test(f.name))'],
  ['a .vox read as a .glb', 'else if (vox) w.postMessage({ vox: glb, ...opts }, [glb]);', ''],
  ['native not sent', 'native: job.s.voxNative, hidden:', 'hidden:'],
  ['native always on', 'voxNative: voxBox.checked, voxHidden: hiddenBox.checked };', 'voxNative: true, voxHidden: hiddenBox.checked };'],
  ['a .vox with native still needs a depth', 'hasWork = (s, file) => s.depths.length > 0 || (isVox(file) && s.voxNative);', 'hasWork = (s, file) => s.depths.length > 0;'],
  ['native with no depth for any file', 'hasWork = (s, file) => s.depths.length > 0 || (isVox(file) && s.voxNative);', 'hasWork = (s, file) => s.depths.length > 0 || s.voxNative;'],
  ['saved native not read', "if (typeof saved.voxNative === 'boolean') voxBox.checked = saved.voxNative;", ''],
  ['a .vox described as a .glb', "if (a.kind === 'vox'){", 'if (false){'],
  // The answers (§VOX, 2026-11-25).
  ['hidden not sent', 'Object.assign(opts, { native: job.s.voxNative, hidden: job.s.voxHidden });', 'Object.assign(opts, { native: job.s.voxNative });'],
  ['hidden always kept', 'voxNative: voxBox.checked, voxHidden: hiddenBox.checked };', 'voxNative: voxBox.checked, voxHidden: true };'],
  ['saved hidden not read', "if (typeof saved.voxHidden === 'boolean') hiddenBox.checked = saved.voxHidden;", ''],
  ['frames not on the card', "${w.frames > 1 ? `\\n${w.frames} frames, the first:` : ''}", ''],
  ['a native card unnamed', "el('div', 'd', w.native ? `native, D = ${w.D}` : `D = ${w.D}`)", "el('div', 'd', `D = ${w.D}`)"],
];

test('the convert test catches every mutant of the page', { skip, timeout: 900000 }, async t => {
  const src = readFileSync(join(REPO_ROOT, PAGE), 'utf8'), at = PAGE.replace(/[^/]*$/, '');
  for (const [k, [name, from, to]] of CONVERT_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `${at}mutant-convert-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      let caught = null;
      try { await drive(browser.session, file); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});
