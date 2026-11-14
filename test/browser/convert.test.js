/* convert/index.html, the page that makes world files from a .glb (docs/convert.md),
   by its real controls: the file input (DevTools' setFileInputFiles), drops
   (a DragEvent carrying Files), the depth boxes, the colour menu, cancel,
   again, remove, and the settings kept across a reload.

   Every file the page makes must be the bytes convert-core.js makes in
   Node for the same asset and settings, which test/convert-core.test.js
   holds to experiments/mesh-vdag.mjs's own. So this holds the worker, the
   browser's DecompressionStream, and the wiring. A JPEG goes through the
   worker's platform decoder: the page decodes the same JPEG on its main
   thread the same way, and a PNG of those pixels, converted in Node, must be
   the page's file. An image beside the .glb, dropped with it, is used.

   Then mutants of the page's wiring (CONVERT_MUTANTS), each a copy written
   beside it as convert/mutant-convert-<k>.html (gitignored), which the same
   run must fail. A mutant's text must occur exactly once in the page.

   CONVERT_PAGE picks the page (default convert/index.html). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';
import { convertGlb } from '../../convert/convert-core.js';
import { fixtureGlb, png, rgbaTexture } from '../glb-fixture.js';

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

  // 7. The settings outlive a reload.
  await s.send('Page.reload', {});
  await s.waitFor('!!window.__convert', { timeout: 30000, label: 'the reload' });
  const kept = await s.evaluate(`({ depths: [6, 7, 8, 9, 10].filter(D => document.getElementById('d' + D).checked), colour: document.getElementById('colour').value })`);
  assert.deepEqual(kept, { depths: [6], colour: '0' });
  assert.deepEqual(consoleErrors, []);
}

test('convert page: picked and dropped files make Node\'s bytes; cancel, again, remove, settings', { skip, timeout: 300000 }, async () => {
  await drive(browser.session, PAGE);
});

const CONVERT_MUTANTS = [
  ['the depth boxes ignored', 'const depths = DEPTHS.filter(D => document.getElementById(`d${D}`).checked), c = +colourSel.value;', 'const depths = [6, 7], c = +colourSel.value;'],
  ['eight bits ignored', 'return { depths, bake: c !== 0, bits: c || 6 };', 'return { depths, bake: c !== 0, bits: 6 };'],
  ['the colour menu ignored', 'return { depths, bake: c !== 0, bits: c || 6 };', 'return { depths, bake: true, bits: c || 6 };'],
  ['a drop takes one file', 'const all = [...list], glbs', 'const all = [...list].slice(0, 1), glbs'],
  ['files beside it not sent', 'w.postMessage({ glb, files, name', 'w.postMessage({ glb, files: [], name'],
  ['the file\'s whole name', 'name: job.name, depths: job.s.depths', 'name: job.file.name, depths: job.s.depths'],
  ['cancel does nothing', "if (job.state !== 'running' && job.state !== 'waiting') return;", 'return;'],
  ['again keeps the old settings', 'job.again.onclick = () => { reset(job, settings()); next(); };', 'job.again.onclick = () => { reset(job, job.s); next(); };'],
  ['no picture', 'if (w.thumb){', 'if (false){'],
  ['saved depths not read', 'const chosen = new Set(Array.isArray(saved.depths) ? saved.depths.filter(d => DEPTHS.includes(d)) : [8, 10]);', 'const chosen = new Set([8, 10]);'],
  ['saved colour not read', "if (['6', '8', '0'].includes(String(saved.colour))) colourSel.value = String(saved.colour);", ''],
  ['no depth still queues', "  if (!s.depths.length){ flash('pick at least one depth'); return; }\n  for (const file", '  for (const file'],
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
