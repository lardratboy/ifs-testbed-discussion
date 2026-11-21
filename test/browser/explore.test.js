/* explore/index.html, the DAG explorer (docs/explore.md), by its real controls:
   two files picked at once through the file input (DevTools'
   setFileInputFiles), a third dropped (a DragEvent carrying a File), the file
   list (a click, a ×), the world menu, the show boxes, the layout, colour and
   rule menus, a level's row, real mouse clicks on the view (a dot, then a
   cell), the panel's node buttons and the job button, Esc, and the settings
   kept across a reload.

   Every number the page shows must be the one explore-core.js gives in Node
   for the same file read by readVdag (test/explore-core.test.js holds the core
   to its brute forces): the levels, the graph's nodes and references, the
   world's cells, the chunks; a picked node's places and relatives; a picked
   cell's node and path, for the ray the page's camera makes at the pixel
   clicked (rayCell run here); the chunk holding it and its stamp; the chunk's
   job, expandChunk's counts and words run here; the colours the worker gives
   (cellMean at a node's places, as written here). Since the answers
   (docs/explore.md §8): the class graph's dots, references and poses
   (classGraph, classEdgesOf), a class picked by a real click and walked by
   its buttons (classRelativesOf, classPlacesOf); the tooltip by a real Ctrl
   key and pointer (a class, then a pyramid cell with its word, cellAttr run
   here); the pyramid's layers (pyramidLods, cellsAt) and a real click on one
   of them, for the page's own ray squashed into it. So this holds the
   worker, the wiring and the menus, not the arithmetic.

   Then mutants of the page's wiring (EXPLORE_MUTANTS), each a copy written
   beside it as explore/mutant-explore-page-<k>.html (gitignored), which the
   same run must fail. A mutant's text must occur exactly once in the page.

   EXPLORE_PAGE picks the page (default explore/index.html). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';
import { createStore, createCounts, storeView } from '../../dag-core.js';
import { CHUNK_LEVELS, cellMean, cellAttr, expandChunk } from '../../chunk-core.js';
import { rgb8 } from '../../attr-core.js';
import { writeVdag, readVdag } from '../../vdag-core.js';
import { colourOf } from '../../colours.js';
import { kitDesc, buildKit } from '../../kit-core.js';
import { SHAPES, fieldOf } from '../../experiments/shapes.mjs';
import { analyse, graphRange, edgesOf, cellsAt, chunksAt, placesOf, relativesOf, pathTo, rayCell, stampWith, MAX_SIDE, CELL_BUDGET, CHUNK_BUDGET,
         classGraph, classEdgesOf, classRelativesOf, classPlacesOf, pyramidLods } from '../../explore/explore-core.js';
import { solidBaked } from '../baked-worlds.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.EXPLORE_PAGE || 'explore/index.html';
let server, browser, dir, consoleErrors = [];
const FILES = {};

function shapeWorld(name, D){
  const shape = SHAPES.find(s => s.name === name), store = createStore(), root = store.fromField(D, fieldOf(shape, D)).root;
  return { keys: store.snapshot().keys, root, D, name: `${name} (D = ${D})`, colour: { kind: 'shape', name, D } };
}
before(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), 'explore-page-'));
  const put = async (file, worlds) => { const b = await writeVdag(worlds, { colourOf }); writeFileSync(join(dir, file), b); FILES[file] = b; };
  await put('shapes.vdag', [shapeWorld('sphere', 7), shapeWorld('torus', 6)]);
  const desc = kitDesc({ D: 8 }), k = buildKit(desc);
  await put('kit.vdag', [{ keys: k.store.snapshot().keys, root: k.root, D: 8, name: 'kit (D = 8)', colour: desc }]);
  const b = solidBaked(6, 4);
  await put('baked.vdag', [{ keys: b.store.snapshot().keys, root: b.root, D: 6, name: 'baked (D = 6)', colour: { kind: 'baked', skin: b.skin, words: b.words, bits: 6 } }]);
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

/* What Node makes of a file's world: the analysis, the page's default lods
   (the finest of at most a million cells, chunks 2^9 across at most), and the
   field over its own view. */
async function expected(file, world = 0){
  const w = (await readVdag(FILES[file], { colourOf })).worlds[world], store = storeView({ keys: w.keys }), counts = createCounts(store);
  const A = analyse(w.keys, w.root, w.D), D = w.D;
  const field = w.colour ? colourOf(w.colour, { store, counts, D }) : null;
  const lods = [], clods = [];
  for (let k = 0; k <= D; k++) if (2 ** (D - k) <= MAX_SIDE && A.levelCells[k] <= CELL_BUDGET) lods.push(k);
  for (let k = 0; k <= Math.max(0, D - CHUNK_LEVELS); k++) if (A.levelCells[Math.min(D, k + CHUNK_LEVELS)] <= CHUNK_BUDGET) clods.push(k);
  const lod = lods.find(k => A.levelCells[k] <= 1e6) ?? lods.at(-1), clod = clods.find(k => k >= D - 9) ?? clods.at(-1) ?? 0;
  const MEAN = new Float64Array(3);
  const meanAt = (id, x, y, z) => { const l = A.level[id]; cellMean(store, counts, field, id, l, Math.min(1, l), x, y, z, MEAN); return rgb8(MEAN[0], MEAN[1], MEAN[2]); };
  return { w, A, D, store, counts, field, lod, clod, meanAt };
}
const state = s => s.evaluate('__explore.state()');
const setControl = (s, id, v) => s.evaluate(`(() => { const c = document.getElementById('${id}'); if (c.type === 'checkbox') c.checked = ${JSON.stringify(v)}; else c.value = ${JSON.stringify(String(v))}; c.dispatchEvent(new Event(c.type === 'range' ? 'input' : 'change')); return true; })()`);
const idle = (s, label, wait = 60000) => s.waitFor('__explore.idle()', { timeout: wait, interval: 50, label });
async function pick(s, paths){
  const { root } = await s.send('DOM.getDocument', { depth: 0 }), { nodeId } = await s.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#files' });
  await s.send('DOM.setFileInputFiles', { nodeId, files: paths });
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
// A real click (press and release, no move) at CSS pixels on the canvas.
async function click(s, x, y){
  const [l, t] = await s.evaluate('__explore.canvasBox()');
  await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: l + x, y: t + y, button: 'none', buttons: 0 });
  await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: l + x, y: t + y, button: 'left', buttons: 1, clickCount: 1 });
  await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: l + x, y: t + y, button: 'left', buttons: 0, clickCount: 1 });
}
const nodeButton = (s, id) => s.evaluate(`(document.querySelector('#sel [data-node="${id}"]').click(), true)`);
const classButton = (s, c) => s.evaluate(`(document.querySelector('#sel [data-cls="${c}"]').click(), true)`);
// Ctrl down or up, as a real key; and the pointer moved, with Ctrl held or not.
const ctrl = (s, down) => s.send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, modifiers: down ? 2 : 0 });
async function hover(s, x, y, held){
  const [l, t] = await s.evaluate('__explore.canvasBox()');
  await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: l + x, y: t + y, button: 'none', buttons: 0, modifiers: held ? 2 : 0 });
}
const word6 = w => [(w >>> 2 & 63) * 255 / 63, (w >>> 10 & 63) * 255 / 63, (w >>> 18 & 63) * 255 / 63].map(Math.round);

// The page's numbers for a world against Node's.
async function sameWorld(s, E, what){
  const st = await state(s), A = E.A;
  assert.equal(st.error, null, `${what}: ${st.error}`);
  assert.equal(st.D, E.D, `${what}: D`);
  assert.equal(st.nodes, A.nodes, `${what}: nodes`);
  assert.deepEqual(st.levels.nodes, [...A.levelNodes], `${what}: nodes a level`);
  assert.deepEqual(st.levels.cells, [...A.levelCells], `${what}: cells a level`);
  assert.deepEqual(st.levels.edges, [...A.levelEdges], `${what}: references a level`);
  assert.deepEqual(st.levels.classes, A.levelClasses && [...A.levelClasses], `${what}: classes a level`);
  const lo = graphRange(A).lo;
  assert.deepEqual(st.graph, { lo, layout: st.graph.layout, nodes: A.levelStart[A.D + 1] - A.levelStart[lo], edges: edgesOf(A, E.w.keys, lo, A.D).count }, `${what}: the graph`);
  const c = cellsAt(A, E.w.keys, E.lod);
  assert.deepEqual(st.cells, { lod: E.lod, total: c.total, shown: c.shown, words: !!E.field }, `${what}: the world's cells`);
  const ch = chunksAt(A, E.w.keys, E.clod);
  assert.deepEqual(st.chunks, { lod: E.clod, total: ch.total, distinct: ch.distinct, over: false }, `${what}: the chunks`);
  assert.equal(st.drawn.cubes, c.shown, `${what}: every surface cell drawn`);
  return st;
}

/* The whole run, on one page. Throws at the first thing wrong. */
async function drive(s, page, { wait = 60000 } = {}){
  consoleErrors = [];
  await s.send('Page.navigate', { url: `${server.origin}/${page}` });
  await s.waitFor('!!window.__explore', { timeout: 30000, label: 'the explorer to boot' });
  await s.evaluate('(localStorage.clear(), true)');
  await s.send('Page.reload', {});
  await s.waitFor('!!window.__explore', { timeout: 30000, label: 'the explorer to boot again' });

  // 1. Two files picked at once: the first opens, its first world, every number Node's.
  await pick(s, [join(dir, 'shapes.vdag'), join(dir, 'kit.vdag')]);
  await idle(s, 'the picked files', wait);
  const sphere = await expected('shapes.vdag'), A = sphere.A;
  let st = await sameWorld(s, sphere, 'the sphere');
  assert.deepEqual(st.files, ['shapes.vdag', 'kit.vdag']);
  assert.equal(st.current, 0, 'the first picked file is shown');
  assert.equal(st.colourStatus, 'same');
  assert.equal(st.drawn.nodes, st.graph.nodes, 'every node drawn');
  assert.equal(st.drawn.edges, st.graph.edges, 'every reference drawn');
  assert.ok(await s.evaluate('__explore.lit()') > 5000, 'the view draws something');

  // 2. A real click on the root's dot picks it.
  const p = await s.evaluate(`__explore.screenOf(${A.root})`);
  await click(s, p[0], p[1]);
  st = await state(s);
  assert.equal(st.sel?.kind, 'node', 'a click on a dot picks a node');
  assert.equal(st.sel.id, A.root, 'the root');
  const R = relativesOf(A, sphere.w.keys, A.root);
  assert.deepEqual(st.sel.children, R.children, 'the root\'s children');
  assert.deepEqual(st.sel.parents, [], 'the root has no parents');

  // 3. Down by the panel's buttons, each time the child with the most places, to a node shared 40 times or more.
  let id = A.root;
  while (A.places[id] < 40 && A.level[id] > 0){
    const kids = relativesOf(A, sphere.w.keys, id).children;
    id = kids.reduce((b, c) => A.places[c.id] > A.places[b.id] ? c : b).id;
    await nodeButton(s, id);
  }
  await s.waitFor('__explore.state().sel.words', { timeout: wait, interval: 20, label: 'the colours at its places' });
  st = await state(s);
  const P = placesOf(A, sphere.w.keys, id);
  assert.equal(st.sel.id, id);
  assert.equal(st.sel.places, P.total, 'its places');
  assert.equal(st.sel.boxed, P.list.length / 3, 'its places boxed');
  assert.equal(st.boxes, P.list.length / 3, 'a box a place (no chunks shown)');
  assert.equal(st.lines, P.list.length / 3, 'a line from its dot to each place');
  const want = Array.from({ length: Math.min(32, P.total) }, (_, i) => sphere.meanAt(id, P.list[3 * i], P.list[3 * i + 1], P.list[3 * i + 2]));
  assert.deepEqual(st.sel.words, want, 'its colour at its first places, the worker\'s cellMean');

  // 4. Nodes coloured by the field at their first place.
  await setControl(s, 'nodeColour', 'field');
  await s.waitFor(`__explore.nodeField(${A.root}) !== null`, { timeout: wait, interval: 20, label: 'the graph\'s colours' });
  for (let i = 0; i < A.order.length; i += Math.max(1, A.order.length >> 5)){
    const n = A.order[i];
    if (A.level[n] < graphRange(A).lo) continue;
    assert.equal(await s.evaluate(`__explore.nodeField(${n})`), sphere.meanAt(n, A.px[n], A.py[n], A.pz[n]), `node ${n}'s colour`);
  }

  // 4b. The class graph (§8 Q2): a dot a class, references by (class, pose), every number Node's.
  await setControl(s, 'nodeColour', 'members');
  await setControl(s, 'layout', 'class');
  st = await state(s);
  const G = classGraph(A), glo = st.graph.lo, CE = classEdgesOf(A, G, glo, A.D);
  assert.equal(st.sel, null, 'a node picked is let go in the class graph');
  assert.deepEqual(st.classes, { shown: G.levelStart[A.D + 1] - G.levelStart[glo], edges: CE.count, poses: [...CE.poses] }, 'the class graph');
  assert.ok(st.classes.shown < A.levelStart[A.D + 1] - A.levelStart[glo], 'the oracle: classes fewer than nodes');
  assert.equal(st.graph.nodes, st.classes.shown, 'the graph is the classes');
  assert.equal(st.drawn.nodes, st.classes.shown, 'a dot a class');
  assert.equal(st.drawn.edges, CE.count, 'every class reference drawn');
  assert.ok(!(await s.evaluate(`document.getElementById('posesBox').hidden`)), 'the 48 shown');
  // The root's dot by a real click: its class.
  const rp = await s.evaluate(`__explore.screenOf(${A.root})`);
  await click(s, rp[0], rp[1]);
  st = await state(s);
  let cls = A.cls[A.root];
  assert.deepEqual(st.sel && [st.sel.kind, st.sel.cls], ['class', cls], 'a click on a dot picks its class');
  assert.deepEqual(st.sel.children, classRelativesOf(A, G, cls).children, 'the root class\'s children and their poses');
  // Down by the class buttons to a class with more than one copy here.
  while (G.members[cls] < 2 && A.level[G.rep[cls]] > 0){
    const kids = classRelativesOf(A, G, cls).children;
    cls = kids.reduce((b, c) => G.places[c.cls] > G.places[b.cls] ? c : b).cls;
    await classButton(s, cls);
  }
  st = await state(s);
  const CP = classPlacesOf(A, sphere.w.keys, G, cls), CR = classRelativesOf(A, G, cls);
  assert.ok(G.members[cls] > 1, 'the oracle: a class of turned copies');
  assert.deepEqual(st.sel, { kind: 'class', cls, members: [...G.memberIds.subarray(G.memberStart[cls], G.memberStart[cls + 1])], places: CP.total, boxed: CP.list.length / 3, who: [...CP.who], parents: CR.parents, children: CR.children }, 'the class picked');
  assert.equal(st.boxes, CP.list.length / 3, 'a box a place of each copy');
  // 4c. The tooltip (§8 Q5): the pointer over the class's dot, then Ctrl; gone with Ctrl.
  const cp = await s.evaluate(`__explore.screenOf(${G.rep[cls]})`);
  await hover(s, cp[0], cp[1], false);
  assert.equal((await state(s)).tip, null, 'no tooltip without Ctrl');
  await ctrl(s, true);
  await s.waitFor('__explore.state().tip !== null', { timeout: wait, interval: 20, label: 'the tooltip' });
  st = await state(s);
  assert.ok(st.tip.startsWith(`class ${cls} level ${A.level[G.rep[cls]]}`) && st.tip.includes(`copies here ${G.members[cls]}`), `the class's tooltip: ${st.tip}`);
  await ctrl(s, false);
  assert.equal((await state(s)).tip, null, 'Ctrl let go, the tooltip goes');
  await setControl(s, 'layout', 'place');
  assert.equal((await state(s)).sel, null, 'a class picked is let go in the node graph');
  await setControl(s, 'nodeColour', 'field');

  // 5. Esc lets go.
  await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  assert.equal((await state(s)).sel, null, 'Esc lets go');

  // 6. The world alone at lod 1 (not the chunks' lod), chunks shown, a click on the sphere where the
  //    chunk's y and z differ: the cell the ray meets, its path and its chunk.
  await setControl(s, 'showGraph', false);
  await setControl(s, 'showChunks', true);
  await setControl(s, 'lod', 1);
  await s.waitFor('__explore.state().cells.lod === 1 && __explore.idle()', { timeout: wait, interval: 20, label: 'lod 1' });
  await s.evaluate('(__explore.frame(), true)');
  const vlod = 1, span = 2 ** Math.min(A.D, sphere.clod + CHUNK_LEVELS) / 2 ** vlod;
  assert.notEqual(vlod, sphere.clod, 'the oracle: the view\'s lod isn\'t the chunks\'');
  const [, , cw, ch] = await s.evaluate('__explore.canvasBox()');
  let px, py, hit = null;
  search: for (let j = 0; j < 24; j++) for (let i = 0; i < 24; i++){
    const x = Math.round(cw * (0.3 + 0.4 * i / 23)), y = Math.round(ch * (0.3 + 0.4 * j / 23));
    const ray = await s.evaluate(`__explore.cellRay(${x}, ${y})`), h = rayCell(sphere.store, A.root, A.D, ray.lod, ray.o, ray.d);
    if (h && Math.floor(h.y / span) !== Math.floor(h.z / span)){ px = x; py = y; hit = h; break search; }
  }
  assert.ok(hit, 'the oracle: a pixel on the sphere whose chunk has y ≠ z');
  await click(s, px, py);
  st = await state(s);
  assert.deepEqual(st.sel && [st.sel.kind, st.sel.lod, st.sel.x, st.sel.y, st.sel.z, st.sel.id], ['cell', vlod, hit.x, hit.y, hit.z, hit.id], 'the cell the ray meets');
  assert.deepEqual(st.sel.path, pathTo(sphere.w.keys, A.root, A.D, vlod, hit.x, hit.y, hit.z), 'its path from the root');
  const at = [hit.x, hit.y, hit.z].map(v => Math.floor(v / span));
  assert.deepEqual(st.sel.chunk, { lod: sphere.clod, at, stamp: stampWith(sphere.store, A.root, A.D, sphere.clod, ...at).map(x => x.id) }, 'its chunk and the stamp');

  // 7. Its job, under two rules: expandChunk's counts and words.
  for (const rule of ['shadow', 'any']){
    if (rule !== 'shadow') await setControl(s, 'rule', rule); else await s.evaluate(`(document.getElementById('job').click(), true)`);
    await s.waitFor(`__explore.state().job?.lodRule === '${rule}' && __explore.idle()`, { timeout: wait, interval: 20, label: `the ${rule} job` });
    const j = expandChunk(sphere.store, A.root, A.D, { lod: sphere.clod, cx: at[0], cy: at[1], cz: at[2] }, { lodRule: rule, counts: sphere.counts, seams: true, colour: sphere.field });
    st = await state(s);
    assert.deepEqual(st.job, { count: j.count, quads: j.quads, borderCount: j.borderCount, occupied: j.occupied, lodRule: rule, words: [...j.attrs] }, `the ${rule} job`);
    assert.equal(st.drawn.job, j.count, `the ${rule} job's records drawn`);
  }

  // 7b. The colour pyramid (§8 Q4) from level 2: a layer a lod, each its surface cells with words.
  await setControl(s, 'showPyramid', true);
  await s.evaluate(`(document.querySelector('#levels tr[data-level="2"]').click(), true)`);
  await s.waitFor('__explore.state().pyramid?.lo === 2 && __explore.idle()', { timeout: wait, interval: 20, label: 'the pyramid' });
  st = await state(s);
  const lods = pyramidLods(A, 2);
  assert.deepEqual(st.pyramid, { lo: 2, lods, shown: lods.map(k => cellsAt(A, sphere.w.keys, k).shown), words: lods.map(() => true) }, 'the pyramid\'s layers');
  assert.equal(st.drawn.pyramid, st.pyramid.shown.reduce((a, b) => a + b, 0), 'every layer\'s cubes drawn');
  // A real click on a cell of the second layer: the nearest of every layer's and the world's first cell, for the page's rays.
  await s.evaluate('(__explore.frame(), true)');
  // A pixel whose ray meets two or more of them, so the nearest has to be chosen.
  const k2 = lods[1], c2 = cellsAt(A, sphere.w.keys, k2);
  let px2, py2, best = null;
  for (let i = 0; i < c2.shown && !best; i += Math.max(1, c2.shown >> 5)){
    const m = c2.xyz[i], q = await s.evaluate(`__explore.layerCellOf(${k2}, ${m & 1023}, ${m >> 10 & 1023}, ${m >> 20})`);
    if (!q) continue;
    px2 = Math.round(q[0]); py2 = Math.round(q[1]);
    const hits = [];
    for (const k of lods){
      const r = await s.evaluate(`__explore.layerRay(${px2}, ${py2}, ${k})`), h = rayCell(sphere.store, A.root, A.D, k, r.o, r.d);
      if (h) hits.push({ h, k, layer: true });
    }
    const wr = await s.evaluate(`__explore.cellRay(${px2}, ${py2})`), wh = rayCell(sphere.store, A.root, A.D, wr.lod, wr.o, wr.d);
    if (wh) hits.push({ h: wh, k: wr.lod, layer: false });
    const near = hits.reduce((b, x) => !b || x.h.t < b.h.t ? x : b, null);
    if (hits.length >= 2 && near.layer) best = near;
  }
  assert.ok(best, 'the oracle: a pixel meeting a layer first and something else behind it');
  await click(s, px2, py2);
  st = await state(s);
  assert.deepEqual(st.sel && [st.sel.kind, st.sel.lod, st.sel.x, st.sel.y, st.sel.z, st.sel.id, st.sel.layer], ['cell', best.k, best.h.x, best.h.y, best.h.z, best.h.id, true], 'the pyramid cell the ray meets');
  assert.deepEqual(st.sel.path, pathTo(sphere.w.keys, A.root, A.D, best.k, best.h.x, best.h.y, best.h.z), 'its path');
  // Ctrl over it: its node and its word, the worker's cellAttr.
  await hover(s, px2, py2, true);
  await s.waitFor('__explore.state().tip !== null', { timeout: wait, interval: 20, label: 'the cell\'s tooltip' });
  st = await state(s);
  const cs = 2 ** best.k, wd = word6(cellAttr(sphere.store, sphere.counts, sphere.field, best.h.id, best.k, 1, best.h.x * cs, best.h.y * cs, best.h.z * cs));
  assert.ok(st.tip.startsWith(`cell (${best.h.x}, ${best.h.y}, ${best.h.z}) at lod ${best.k} (pyramid)`) && st.tip.includes(`node #${best.h.id}`) && st.tip.includes(wd.join(', ')), `the cell's tooltip: ${st.tip}, want ${wd}`);
  await hover(s, px2, py2, false);
  assert.equal((await state(s)).tip, null, 'moved without Ctrl, the tooltip goes');
  await setControl(s, 'showPyramid', false);
  assert.equal((await state(s)).drawn.pyramid, 0, 'the pyramid off');

  // 8. The second world by its menu.
  await setControl(s, 'world', 1);
  await s.waitFor('__explore.state().world === 1 && __explore.idle()', { timeout: wait, interval: 50, label: 'the torus' });
  await sameWorld(s, await expected('shapes.vdag', 1), 'the torus');

  // 9. A level's row: the lowest level drawn, and the references from it.
  await s.evaluate(`(document.querySelector('#levels tr[data-level="3"]').click(), true)`);
  st = await state(s);
  const torus = await expected('shapes.vdag', 1);
  assert.deepEqual([st.graph.lo, st.graph.nodes, st.graph.edges], [3, torus.A.levelStart[torus.D + 1] - torus.A.levelStart[3], edgesOf(torus.A, torus.w.keys, 3, torus.D).count], 'a row sets the lowest level');

  // 10. A third file dropped: it opens; baked colours.
  await drop(s, 'baked.vdag');
  await s.waitFor('__explore.state().current === 2 && __explore.idle()', { timeout: wait, interval: 50, label: 'the dropped file' });
  st = await sameWorld(s, await expected('baked.vdag'), 'the baked file');
  assert.equal(st.colourStatus, 'baked');

  // 11. The list: the kit by a click, then the first file removed (the kit stays shown), then the kit.
  await s.evaluate(`(document.querySelector('[data-file="1"]').click(), true)`);
  await s.waitFor('__explore.state().current === 1 && __explore.idle()', { timeout: wait, interval: 50, label: 'the kit' });
  await sameWorld(s, await expected('kit.vdag'), 'the kit');
  await s.evaluate(`(document.querySelector('[data-remove="0"]').click(), true)`);
  st = await state(s);
  assert.deepEqual([st.files, st.current], [['kit.vdag', 'baked.vdag'], 0], 'the first removed, the kit still shown');
  await s.evaluate(`(document.querySelector('[data-remove="0"]').click(), true)`);
  await s.waitFor('__explore.state().files.length === 1 && __explore.idle()', { timeout: wait, interval: 50, label: 'the kit removed' });
  st = await state(s);
  assert.deepEqual([st.files, st.current], [['baked.vdag'], 0], 'the shown file removed: the next one shown');

  // 12. Settings kept across a reload.
  await setControl(s, 'layout', 'grid'); await setControl(s, 'cellColour', 'identity'); await setControl(s, 'showOrder', true);
  await s.send('Page.reload', {});
  await s.waitFor('!!window.__explore', { timeout: 30000, label: 'the explorer after a reload' });
  const controls = `['layout', 'nodeColour', 'cellColour', 'rule', 'showGraph', 'showChunks', 'showOrder', 'showPyramid'].map(id => { const c = document.getElementById(id); return c.type === 'checkbox' ? c.checked : c.value; })`;
  assert.deepEqual(await s.evaluate(controls), ['grid', 'field', 'identity', 'any', false, true, true, false], 'settings kept');
  assert.deepEqual(consoleErrors, [], 'no console errors');
}

test('the explorer by its real controls', { skip, timeout: 600000 }, async () => {
  await drive(browser.session, PAGE);
});

/* ---- mutants of the page's wiring: each must fail the run --------------------------------- */
const EXPLORE_MUTANTS = [
  ['files open at the last picked', 'openFile(S.files.length - fresh.length, 0);', 'openFile(S.files.length - 1, 0);'],
  ['the world menu ignored', "openFile(S.current, +$('world').value)", 'openFile(S.current, 0)'],
  ['a removal keeps the index', 'else { if (i < S.current) S.current--; fileList(); }', 'else { fileList(); }'],
  ['the coarsest lod by default', "String(lods.find(k => A.levelCells[k] <= 1e6) ?? lods.at(-1))", 'String(lods.at(-1))'],
  ['references from level 0 always', 'S.edges = edgesOf(A, S.keys, S.lo, A.D);', 'S.edges = edgesOf(A, S.keys, 0, A.D);'],
  ['the click\'s ray not in cells', 'o.map(v => (v + 1) * half), d.map(v => v * half)), S.cells.lod, false);', 'o.map(v => v * half), d.map(v => v * half)), S.cells.lod, false);'],
  ['the chunk\'s z from y', 'cz = Math.floor(hit.z / span);', 'cz = Math.floor(hit.y / span);'],
  ['the stamp at the cell\'s lod', 'stamp: stampWith(S.view, S.A.root, D, clod, cx, cy, cz)', 'stamp: stampWith(S.view, S.A.root, D, lod, cx, cy, cz)'],
  ['the job\'s rule ignored', "rule: $('rule').value });", "rule: 'shadow' });"],
  ['one colour asked for', 'const list = sel.places.list.slice(0, 3 * 32);', 'const list = sel.places.list.slice(0, 3);'],
  ['a click is a drag', 'Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4', 'Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 0'],
  ['settings forgotten', 'const remember = () => { try { localStorage.setItem(KEY,', "const remember = () => { try { localStorage.setItem('elsewhere',"],
  // Since the answers (§8).
  ['a dot picks its node in the class graph', "return classMode() ? { kind: 'class', cls: A.cls[best], id: best }", "return false ? { kind: 'class', cls: A.cls[best], id: best }"],
  ['the class graph draws every node', 'if (G){ ids = ids.filter(id => G.isRep[id]);', 'if (G){'],
  ['a class picked is kept in the node graph', "if (S.sel && (S.sel.kind === 'class' || (S.sel.kind === 'node' && classMode()))) select(null);", 'if (false) select(null);'],
  ['a class\'s places its rep\'s alone', 'sel.places = classPlacesOf(A, S.keys, S.G, sel.cls, PLACE_LIST);', 'sel.places = placesOf(A, S.keys, S.G.rep[sel.cls], PLACE_LIST); sel.places.who = new Uint32Array(sel.places.list.length / 3).fill(S.G.rep[sel.cls]);'],
  ['the pyramid from level 0', 'for (const lod of pyramidLods(A, S.lo)){', 'for (const lod of pyramidLods(A, 0)){'],
  ['the pyramid not asked again for a new range', '  if (S.sel) select(S.sel);\n  quiet(pyramid());\n', '  if (S.sel) select(S.sel);\n'],
  ['a layer\'s ray not unsquashed', 'nearest(rayCell(S.view, A.root, A.D, c.lod, [o[0] + 1, (o[1] - off) / sc + 1', 'nearest(rayCell(S.view, A.root, A.D, c.lod, [o[0] + 1, (o[1] - off) + 1'],
  ['the nearer of world and layer not asked', 'if (hit && (!near || hit.t < near.hit.t)) near =', 'if (hit && !near) near ='],
  ['Ctrl pressed over a still pointer', "addEventListener('keydown', e => { if (e.key === 'Control' && pointer) tipSoon(); });", ''],
  ['the tooltip outlives Ctrl', "addEventListener('keyup', e => { if (e.key === 'Control') hideTip(); });", ''],
  ['the tooltip without Ctrl', 'if (e.ctrlKey && !drag) tipSoon(); else if (!e.ctrlKey) hideTip();', 'if (!drag) tipSoon();'],
  ['the tooltip\'s word off the world\'s list', "c = layer ? S.pyr.layers.find(l => l.lod === lod) : S.cells,", 'c = S.cells,'],
];
test('mutants of the explorer\'s wiring are caught', { skip, timeout: 1800000 }, async () => {
  const src = readFileSync(join(REPO_ROOT, PAGE), 'utf8'), escaped = [];
  try {
    for (const [k, [name, from, to]] of EXPLORE_MUTANTS.entries()){
      const n = src.split(from).length - 1;
      assert.equal(n, 1, `mutant "${name}": its text occurs ${n} times in the page, not once`);
      const page = `explore/mutant-explore-page-${k}.html`;
      writeFileSync(join(REPO_ROOT, page), src.replace(from, to));
      let caught = false;
      try { await drive(browser.session, page, { wait: 20000 }); } catch { caught = true; }
      if (!caught) escaped.push(name);
    }
  } finally {
    for (let k = 0; k < EXPLORE_MUTANTS.length; k++) rmSync(join(REPO_ROOT, `explore/mutant-explore-page-${k}.html`), { force: true });
  }
  assert.deepEqual(escaped, [], `mutants not caught: ${escaped.join('; ')}`);
});
