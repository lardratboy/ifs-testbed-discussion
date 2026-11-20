/* export/index.html, the .vdag viewer and .glb exporter (docs/export.md), by its
   real controls: the file input (DevTools' setFileInputFiles), a drop (a
   DragEvent carrying a File), the world, rule, colour, bits, limit and size
   menus, a click on a lod's row, the save button (its download caught on
   disk, written by the save's worker), the real mouse on the view, and the
   settings kept across a reload (an old checkbox setting read as the menu).
   A world with no colour opens in gamut; an 8-bit baked file saves at eight
   bits when asked. Then, on its own, a big save: a D = 10 sphere's lod 0,
   3.2 million quads and 480 MB, more than one of the writer's slices and
   Blob folds, still Node's bytes.

   Every .glb the page makes must be the bytes export-core.js makes in Node
   from the same file read by readVdag with the same settings, which
   test/export-core.test.js holds to its dense oracles. So this holds the
   worker, the wiring and the menus. The view must draw something, the shown
   lod's every index; a drag must move the camera as camera-core's orbit,
   run here, says.

   Then mutants of the page's wiring (EXPORT_MUTANTS), each a copy written
   beside it as export/mutant-export-page-<k>.html (gitignored), which the
   same run must fail. A mutant's text must occur exactly once in the page.

   EXPORT_PAGE picks the page (default export/index.html). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync, mkdtempSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';
import { createStore, createCounts, storeView } from '../../dag-core.js';
import { writeVdag, readVdag } from '../../vdag-core.js';
import { colourOf } from '../../colours.js';
import { SHAPES, fieldOf } from '../../experiments/shapes.mjs';
import { surfaceMesh, writeGlb, coarsestLod } from '../../export/export-core.js';
import { orbit } from '../../camera-core.js';
import { solidBaked } from '../baked-worlds.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.EXPORT_PAGE || 'export/index.html';
let server, browser, dir, consoleErrors = [];
const FILES = {};

// A named shape world, as the stream viewer's file → export writes one.
function shapeWorld(name, D){
  const shape = SHAPES.find(s => s.name === name), store = createStore(), root = store.fromField(D, fieldOf(shape, D)).root;
  return { keys: store.snapshot().keys, root, D, name: `${name} (D = ${D})`, colour: { kind: 'shape', name, D } };
}
before(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), 'export-page-'));
  const put = async (file, worlds) => { const b = await writeVdag(worlds, { colourOf }); writeFileSync(join(dir, file), b); FILES[file] = b; };
  await put('two shapes.vdag', [shapeWorld('sphere', 8), shapeWorld('torus', 7)]);
  await put('big ball.vdag', [shapeWorld('sphere', 9)]);
  const b = solidBaked(7, 4);
  await put('baked.vdag', [{ keys: b.store.snapshot().keys, root: b.root, D: 7, name: 'baked (D = 7)', colour: { kind: 'baked', skin: b.skin, words: b.words, bits: 6 } }]);
  await put('baked8.vdag', [{ keys: b.store.snapshot().keys, root: b.root, D: 7, name: 'baked8 (D = 7)', colour: { kind: 'baked', skin: b.skin, words: b.words, bits: 8 } }]);
  await put('plain.vdag', [{ ...shapeWorld('torus', 7), name: 'plain (D = 7)', colour: null }]);
  await put('huge ball.vdag', [shapeWorld('sphere', 10)]);
  writeFileSync(join(dir, 'damaged.vdag'), FILES['two shapes.vdag'].subarray(0, 300));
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

/* What Node makes of a file and settings: each lod's mesh, coarse to fine, to the limit.
   colour: 'world' (the world's, gamut where it has none), 'gamut' or 'none'. */
async function expected(file, { world = 0, rule = 'shadow', colour = 'world', bits = 6, merge = false, maxQuads = 1e6 } = {}){
  const w = (await readVdag(FILES[file], { colourOf })).worlds[world], store = storeView({ keys: w.keys }), counts = createCounts(store);
  const field = colour === 'world' && w.colour ? colourOf(w.colour, { store, counts, D: w.D }) : null, gamut = !field && colour !== 'none', out = [];
  let over = null;
  for (let lod = coarsestLod(w.D); lod >= 0; lod--){
    const m = surfaceMesh({ store, root: w.root, D: w.D, counts }, { lod, lodRule: rule, colour: field, bits, gamut, merge, maxQuads, maxChunks: 32768 });
    if (m.over){ over = lod; break; }
    out.push(m);
  }
  return { name: w.name, meshes: out, over };
}
const glbOf = (m, name, file, voxel = 0.01, normals = true) => Buffer.from(writeGlb(m, { name, voxel, normals, extras: { source: file } }));

async function pick(s, path){
  const { root } = await s.send('DOM.getDocument', { depth: 0 }), { nodeId } = await s.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#files' });
  await s.send('DOM.setFileInputFiles', { nodeId, files: [path] });
}
async function drop(s, name){
  await s.evaluate(`(() => {
    const t = atob(${JSON.stringify(Buffer.from(FILES[name]).toString('base64'))}), u = new Uint8Array(t.length);
    for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
    const dt = new DataTransfer(); dt.items.add(new File([u], ${JSON.stringify(name)}));
    for (const type of ['dragenter', 'dragover', 'drop']) document.getElementById('view').dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    return true;
  })()`);
}
// Lit pixels whose channels differ: a gamut's hues, where grey has none.
const hues = s => s.evaluate('__export.hues()');
const setControl = (s, id, v) => s.evaluate(`(() => { const c = document.getElementById('${id}'); if (c.type === 'checkbox') c.checked = ${JSON.stringify(v)}; else c.value = ${JSON.stringify(String(v))}; c.dispatchEvent(new Event('change')); return true; })()`);
const state = s => s.evaluate('__export.state()');
async function settled(s, label, wait){
  await s.waitFor(`__export.idle() && __export.state().file !== null`, { timeout: wait, label });
  return state(s);
}
async function sameAs(s, want, file, what, voxel = 0.01){
  const st = await state(s);
  assert.equal(st.error, null, `${what}: ${st.error}`);
  assert.deepEqual(st.lods.map(l => [l.lod, l.quads, l.faces]), want.meshes.map(m => [m.lod, m.quads, m.faces]), `${what}: the lods`);
  for (const m of want.meshes){
    const got = Buffer.from(await s.evaluate(`__export.glb(${m.lod})`), 'base64');
    assert.ok(Buffer.compare(got, glbOf(m, want.name, file, voxel)) === 0, `${what}, lod ${m.lod}: not Node's bytes`);
  }
  return st;
}
const clickRow = (s, lod) => s.evaluate(`(document.querySelector('tr[data-lod="${lod}"]').click(), true)`);

/* The whole run, on one page. Throws at the first thing wrong. */
async function drive(s, page, { wait = 60000 } = {}){
  consoleErrors = [];
  const downloads = mkdtempSync(join(tmpdir(), 'export-downloads-'));
  try {
    await s.send('Page.navigate', { url: `${server.origin}/${page}` });
    await s.waitFor('!!window.__export', { timeout: 30000, label: 'the export page to boot' });
    await s.evaluate('(localStorage.clear(), true)');
    await s.send('Page.reload', {});
    await s.waitFor('!!window.__export', { timeout: 30000, label: 'the export page to boot again' });
    await s.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });

    // 1. The file input: two worlds, the first shown at its finest lod, drawn.
    await pick(s, join(dir, 'two shapes.vdag'));
    let st = await settled(s, 'the picked file', wait);
    const sphere = await expected('two shapes.vdag');
    await sameAs(s, sphere, 'two shapes.vdag', 'the picked file');
    assert.deepEqual(st.worlds.map(w => [w.name, w.D, w.colourStatus]), [['sphere (D = 8)', 8, 'same'], ['torus (D = 7)', 7, 'same']]);
    assert.equal(st.shown, 0, 'the finest lod is shown');
    assert.equal(st.drawn, 6 * sphere.meshes.at(-1).quads, 'every index drawn');
    assert.ok(await s.evaluate('__export.lit()') > 5000, 'the view draws the model');
    assert.equal(st.save, 'save sphere-d8-lod0.glb');

    // 2. A row picks the lod, and stays picked.
    await clickRow(s, 2);
    st = await state(s);
    assert.equal(st.shown, 2); assert.equal(st.drawn, 6 * sphere.meshes[0].quads); assert.equal(st.save, 'save sphere-d8-lod2.glb');

    // 3. Save: the download is the bytes.
    await s.evaluate(`(document.getElementById('save').click(), true)`);
    const saved = join(downloads, 'sphere-d8-lod2.glb');
    for (let i = 0; i < 100 && !(existsSync(saved) && !readdirSync(downloads).some(f => f.endsWith('.crdownload'))); i++) await new Promise(r => setTimeout(r, 100));
    assert.ok(existsSync(saved), `the save downloads sphere-d8-lod2.glb (${readdirSync(downloads)})`);
    assert.ok(Buffer.compare(readFileSync(saved), glbOf(sphere.meshes[0], sphere.name, 'two shapes.vdag')) === 0, 'the download is Node\'s bytes');

    // 4. A voxel's size changes the node's scale and nothing else; no rebuild.
    await setControl(s, 'voxel', 1);
    st = await state(s);
    assert.equal(st.shown, 2, 'the size keeps the lod');
    assert.ok(Buffer.compare(Buffer.from(await s.evaluate('__export.glb(2)'), 'base64'), glbOf(sphere.meshes[0], sphere.name, 'two shapes.vdag', 1)) === 0, 'a voxel of 1 m');
    assert.match(st.size, /m × .* m × .* m/);
    // Normals left out: the same, without NORMAL; no rebuild.
    await setControl(s, 'normals', false);
    st = await state(s);
    assert.equal(st.shown, 2, 'the normals keep the lod');
    assert.ok(Buffer.compare(Buffer.from(await s.evaluate('__export.glb(2)'), 'base64'), glbOf(sphere.meshes[0], sphere.name, 'two shapes.vdag', 1, false)) === 0, 'no normals');
    await s.evaluate(`(document.getElementById('save').click(), true)`);
    await s.waitFor('__export.idle()', { timeout: wait, label: 'the save without normals' });
    // Chrome writes it over the first save, of the same name: wait for the file to change.
    const bareBytes = glbOf(sphere.meshes[0], sphere.name, 'two shapes.vdag', 1, false);
    for (let i = 0; i < 100 && !(existsSync(saved) && readFileSync(saved).length === bareBytes.length && !readdirSync(downloads).some(f => f.endsWith('.crdownload'))); i++) await new Promise(r => setTimeout(r, 100));
    assert.ok(Buffer.compare(readFileSync(saved), bareBytes) === 0, 'the download without normals is Node\'s bytes');
    await setControl(s, 'normals', true);

    // 5. The mouse: a left drag orbits as camera-core's orbit does.
    const box = await s.evaluate(`(() => { const r = document.getElementById('gl').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, document.getElementById('gl').clientHeight]; })()`);
    const before = await s.evaluate('__export.camera()');
    const mouse = (type, x, y, button = 'none') => s.send('Input.dispatchMouseEvent', { type, x, y, button, buttons: button === 'left' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
    await mouse('mouseMoved', box[0], box[1]); await mouse('mousePressed', box[0], box[1], 'left');
    for (let i = 1; i <= 4; i++) await mouse('mouseMoved', box[0] + 10 * i, box[1] + 5 * i, 'left');
    await mouse('mouseReleased', box[0] + 40, box[1] + 20, 'left');
    const after = await s.evaluate('__export.camera()'), want = orbit(before, before.radius, 40, 20, box[2]);
    for (const [k, a, b] of [['yaw', after.yaw, want.yaw], ['pitch', after.pitch, want.pitch], ...[0, 1, 2].map(i => [`eye ${i}`, after.eye[i], want.eye[i]])])
      assert.ok(Math.abs(a - b) < 1e-6 * (1 + Math.abs(b)), `a drag orbits: ${k} ${a}, not ${b}`);

    // 6. The second world, by its menu.
    await setControl(s, 'voxel', 0.01);
    await setControl(s, 'world', 1);
    await settled(s, 'the second world', wait);
    await sameAs(s, await expected('two shapes.vdag', { world: 1 }), 'two shapes.vdag', 'the second world');

    // 7. The rule, colour and merge menus rebuild, each Node's bytes.
    await setControl(s, 'rule', 'any');
    await settled(s, 'the any rule', wait);
    await sameAs(s, await expected('two shapes.vdag', { world: 1, rule: 'any' }), 'two shapes.vdag', 'the any rule');
    await setControl(s, 'colour', 'gamut');
    st = await settled(s, 'gamut', wait);
    await sameAs(s, await expected('two shapes.vdag', { world: 1, rule: 'any', colour: 'gamut' }), 'two shapes.vdag', 'gamut');
    assert.ok(st.lods.every(l => l.gamut && l.coloured && l.bits === null), 'gamut asked for, gamut made');
    assert.ok(await hues(s) > 2000, 'the view draws the gamut\'s hues');
    assert.equal(await s.evaluate(`document.getElementById('bits').disabled`), true, 'bits mean nothing to the gamut');
    await setControl(s, 'colour', 'none');
    st = await settled(s, 'no colour', wait);
    await sameAs(s, await expected('two shapes.vdag', { world: 1, rule: 'any', colour: 'none' }), 'two shapes.vdag', 'no colour');
    assert.ok(st.lods.every(l => !l.coloured), 'none asked for, grey');
    assert.equal(await hues(s), 0, 'grey has no hues');
    await setControl(s, 'merge', true);
    await settled(s, 'merged', wait);
    await sameAs(s, await expected('two shapes.vdag', { world: 1, rule: 'any', colour: 'none', merge: true }), 'two shapes.vdag', 'merged');

    // 8. The settings are kept across a reload (normals off, so a forgotten one shows).
    await setControl(s, 'normals', false);
    await s.send('Page.reload', {});
    await s.waitFor('!!window.__export', { timeout: 30000, label: 'the page to boot after the reload' });
    const controls = `['rule', 'colour', 'bits', 'merge', 'limit', 'voxel', 'normals'].map(id => { const c = document.getElementById(id); return c.type === 'checkbox' ? c.checked : c.value; })`;
    assert.deepEqual(await s.evaluate(controls), ['any', 'none', '6', true, '16000000', '0.01', false], 'settings kept, the limit 16 million by default');
    // A setting from before the colour menu: the checkbox's true is the world's colour, false none.
    for (const [old, want] of [[true, 'world'], [false, 'none']]){
      await s.evaluate(`(localStorage.setItem('vdag-to-glb', JSON.stringify({ rule: 'any', colour: ${old}, merge: true, limit: 1000000, voxel: 0.01 })), true)`);
      await s.send('Page.reload', {});
      await s.waitFor('!!window.__export', { timeout: 30000, label: 'the page to boot with an old setting' });
      assert.equal((await s.evaluate(controls))[1], want, `the old checkbox's ${old} is ${want}`);
    }
    for (const [id, v] of [['rule', 'shadow'], ['colour', 'world'], ['merge', false], ['normals', true]]) await setControl(s, id, v);

    // 9. A limit: the D = 9 ball's lod 0 is over 250,000 quads, dropped on the page.
    await setControl(s, 'limit', 250000);
    await drop(s, 'big ball.vdag');
    st = await settled(s, 'the dropped file', wait);
    const big = await expected('big ball.vdag', { maxQuads: 250000 });
    assert.equal(big.over, 0, 'the oracle: lod 0 over the limit');
    await sameAs(s, big, 'big ball.vdag', 'the dropped file');
    assert.deepEqual(st.over, { lod: 0, over: 'quads' });
    assert.equal(st.shown, 1, 'the finest under the limit is shown');
    // Raised, the scan starts again; a row picked while finer lods are still coming stays shown.
    await setControl(s, 'limit', 1000000);
    await s.waitFor(`__export.state().lods.length >= 1`, { timeout: wait, interval: 10, label: 'the first lod again' });
    await clickRow(s, 3);
    assert.ok((await state(s)).running, 'picked while the finer lods were still being made (lod 0 is about a second)');
    st = await settled(s, 'the limit raised', wait);
    assert.equal(st.lods.length, 4, 'every lod made under the new limit');
    assert.equal(st.shown, 3, 'the picked lod stays shown as finer ones arrive');

    // 10. A baked world, six bits.
    await pick(s, join(dir, 'baked.vdag'));
    st = await settled(s, 'the baked file', wait);
    assert.equal(st.worlds[0].colourStatus, 'baked');
    await sameAs(s, await expected('baked.vdag'), 'baked.vdag', 'the baked file');

    // 10b. Eight bits: an 8-bit baked file's own words at lod 0.
    await setControl(s, 'bits', 8);
    await pick(s, join(dir, 'baked8.vdag'));
    st = await settled(s, 'the 8-bit baked file at eight bits', wait);
    assert.ok(st.lods.every(l => l.bits === 8), 'eight bits asked for, eight made');
    await sameAs(s, await expected('baked8.vdag', { bits: 8 }), 'baked8.vdag', 'the 8-bit baked file at eight bits');
    await setControl(s, 'bits', 6);
    await settled(s, 'the 8-bit baked file at six bits', wait);
    await sameAs(s, await expected('baked8.vdag'), 'baked8.vdag', 'the 8-bit baked file at six bits');

    // 10c. A world with no colour opens in gamut, as the viewer draws it.
    await pick(s, join(dir, 'plain.vdag'));
    st = await settled(s, 'the colourless file', wait);
    assert.equal(st.worlds[0].colourStatus, 'none');
    assert.ok(st.lods.every(l => l.gamut), 'no colour: gamut');
    await sameAs(s, await expected('plain.vdag'), 'plain.vdag', 'the colourless file');
    assert.ok(await hues(s) > 2000, 'drawn in the gamut\'s hues');
    assert.match(st.size, /colour gamut/);

    // 11. A damaged file says so, and shows nothing.
    await pick(s, join(dir, 'damaged.vdag'));
    st = await settled(s, 'the damaged file', wait);
    assert.ok(st.error && /damaged|section/.test(st.error), `the damaged file: ${st.error}`);
    assert.equal(st.drawn, 0); assert.equal(st.save, null);
    assert.match(st.status, /failed/);

    assert.deepEqual(consoleErrors, [], 'no console errors');
  } finally { rmSync(downloads, { recursive: true, force: true }); }
}

test('the export page, by its controls, makes Node\'s bytes', { skip, timeout: 300000 }, async () => {
  await drive(browser.session, PAGE);
});

/* A big save: 3.2 million quads, 480 MB, so the writer goes more than one
   slice (2^18 quads) and folds its Blob more than once (256 MB); the
   download must be Node's bytes. */
test('a big save is Node\'s bytes', { skip, timeout: 300000 }, async () => {
  const s = browser.session, downloads = mkdtempSync(join(tmpdir(), 'export-big-'));
  try {
    await s.send('Page.navigate', { url: `${server.origin}/${PAGE}` });
    await s.waitFor('!!window.__export', { timeout: 30000, label: 'the export page to boot' });
    await s.evaluate(`(localStorage.setItem('vdag-to-glb', JSON.stringify({ limit: 4000000 })), true)`);
    await s.send('Page.reload', {});
    await s.waitFor('!!window.__export', { timeout: 30000, label: 'the export page to boot again' });
    await s.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    await pick(s, join(dir, 'huge ball.vdag'));
    const st = await settled(s, 'the D = 10 ball', 240000);
    assert.equal(st.error, null);
    const want = await expected('huge ball.vdag', { maxQuads: 4e6 }), m = want.meshes.at(-1);
    assert.equal(m.lod, 0); assert.ok(m.quads > 3e6, `lod 0 is ${m.quads} quads`);
    assert.equal(st.shown, 0); assert.equal(st.drawn, 6 * m.quads, 'every quad drawn');
    await s.evaluate(`(document.getElementById('save').click(), true)`);
    await s.waitFor('__export.idle()', { timeout: 240000, label: 'the big save' });
    const saved = join(downloads, 'sphere-d10-lod0.glb');
    for (let i = 0; i < 600 && !(existsSync(saved) && !readdirSync(downloads).some(f => f.endsWith('.crdownload'))); i++) await new Promise(r => setTimeout(r, 100));
    const bytes = glbOf(m, want.name, 'huge ball.vdag');
    assert.ok(bytes.length > 256e6 * 1.5, `${bytes.length} bytes: more than one fold`);
    assert.ok(Buffer.compare(readFileSync(saved), bytes) === 0, 'the big download is Node\'s bytes');
    assert.match((await state(s)).status, /^saved sphere-d10-lod0\.glb/);
  } finally { rmSync(downloads, { recursive: true, force: true }); }
});

/* Each mutant is one string of the page replaced (its text must occur exactly once),
   written beside it as export/mutant-export-page-<k>.html (gitignored) and removed after. */
const EXPORT_MUTANTS = [
  ['the world menu ignored', 'w.postMessage({ file: S.file, world: S.world,', 'w.postMessage({ file: S.file, world: 0,'],
  ['colour always the world\'s', 'colour: s.colour, bits: s.bits, merge: s.merge,', "colour: 'world', bits: s.bits, merge: s.merge,"],
  ['normals ignored', 'normals: settings().normals,', 'normals: true,'],
  ['the normals forgotten', "$('normals').checked = saved.normals;", "void saved.normals;"],
  ['the old default limit', 'saved.limit ?? 16000000', 'saved.limit ?? 1000000'],
  ['bits ignored', 'bits: s.bits, merge: s.merge, maxQuads', 'bits: 6, merge: s.merge, maxQuads'],
  ['the old checkbox read as none', "(saved.colour ? 'world' : 'none')", "(saved.colour ? 'none' : 'none')"],
  ['the gamut drawn grey', 'else if (uColour == 1) vC', 'else if (uColour == 9) vC'],
  ['the colour menu forgotten', "choose($('colour'), typeof saved.colour", "void ($('colour'), typeof saved.colour"],
  ['the size ignored', 'voxel: settings().voxel, normals', 'voxel: 0.01, normals'],
  ['no source in the file', 'extras: { source: S.file.name }', 'extras: {}'],
  ['a row picks nothing', 'S.pick = +tr.dataset.lod; show(S.pick);', 'S.pick = +tr.dataset.lod; show(S.shown);'],
  ['each lod replaces the one picked', 'if (S.pick == null) show(data.mesh.lod);', 'show(data.mesh.lod);'],
  ['a drop does nothing', '  if (f) open(f);\n', '\n'],
  ['the rule forgotten', "choose($('rule'), saved.rule);", ''],
  ['the drag orbits upside down', "if (drag.mode === 'orbit') cam = orbit(cam, radius, dx, dy, h);", "if (drag.mode === 'orbit') cam = orbit(cam, radius, dx, -dy, h);"],
  ['the limit ignored', 'maxQuads: s.maxQuads, maxChunks: MAX_CHUNKS', 'maxQuads: 1e9, maxChunks: MAX_CHUNKS'],
  ['half the quads drawn', 'const instances = count / 6;', 'const instances = count / 12;'],
  ['the save writes the shown lod\'s neighbour', 'w.postMessage({ write: { mesh: m, ...glbOpts() } });', 'w.postMessage({ write: { mesh: S.meshes.get(m.lod - 1) ?? m, ...glbOpts() } });'],
];
test('the export test catches every mutant of the page\'s wiring', { skip, timeout: 1200000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of EXPORT_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = PAGE.replace(/[^/]*$/, `mutant-export-page-${k}.html`);
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      let caught = null;
      try { await drive(s, file, { wait: 20000 }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});
