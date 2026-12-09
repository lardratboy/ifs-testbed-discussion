/* Worlds dropped into the kit, through the viewer's real workers and input
   (docs/scene-plan.md step 4, docs/scene-log.md §4).

   stream-viewer.html carries sceneSelftest(): shelf worlds (a named sphere, the
   same sphere with its colours baked, a torus, a blob with no colour) dropped into
   a D = 10 kit through editStep('drop'), turned, at ½, ×1 and ×2, snapped to 16 or
   the voxel, with undos and redos between, and a worker killed part way. Every
   frame keeps invariants() with oneRoot on. Then, raster only and ray only, **byte
   for byte**: every drop undone is the kit's own frame, redone is the frame before,
   a twin baked from scratch in its own store is that frame too, and the baked
   sphere is the named sphere's frame with every worker killed as it draws. Twice:
   with workers, and on the main thread (?workers=0).

   **The placement box** (docs/gizmo-plan.md step 2, docs/gizmo-log.md): half the
   selftest's drops go in through a box (opened, turned by the keys' functions to any
   of the 48, sized, moved, baked), so the comparisons above hold them; a box opened,
   changed and closed leaves the root, the store and the frame as they were; and an
   undo picks the last drop up into a box that bakes back to the same root.

   The input test drives the real keys, wheel and mouse through DevTools: a click
   opens the box, a drag on each kind of handle must end in the state gizmo-core
   gives **in this file**, for the rays this file works out from the page's camera
   (so the page's pointer ray and its wiring are held, not just the core again),
   Enter bakes, Z picks up, Esc closes, shift-click drops at once, and a drag off
   the box looks. The same on hills, which takes worlds since the box.

   **The preview** (docs/gizmo-plan.md step 3): previewSelftest() draws the child in
   the box and holds every pixel to a CPU ray cast of the child turned by
   scatter-core's rotateOcc, in all 48 turns and at a coarse lod: its distance,
   solid in front of the world and faint behind it, and its word at lod 0.

   **Every named world** (docs/gizmo-plan.md §7 step 4, docs/gizmo-log.md §10):
   sceneSelftest again with a testbed row as the parent, and with the kit as a file
   off the shelf (a view, imported into a real store at install), each held as the
   kit is. toolSelftest() says who is refused and why: a file with no colour, too
   large, or holding a node twice; since 2026-11-24 it drops the scatter on flat
   ground baked in steps; and since 2026-11-27 a file has both tools and a baked
   file takes a drop and a block (docs/edit-saved-plan.md). 16 mutants of that wiring.

   **The preview's detail** (docs/gizmo-log.md §11): previewSelftest casts a child
   of eight chunks at the bake's own voxels, and counts the page's frames on a
   solid block: coarse when it's just opened, a lod at a time down to the bake's
   while it's still, the finest lod under the moving budget when it moves or a
   handle is held, the keys' function. The real shift - and shift = are in the
   input test. Then 15 mutants of the preview's wiring in the page, each of which
   it must catch. STREAM_PAGE picks the page (default stream-viewer.html). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';
import * as gizmo from '../../gizmo-core.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.STREAM_PAGE || 'stream-viewer.html';
const KIT = 'world=kit:1&kit=10,8.6,4,1,2';
let server, browser, consoleErrors = [];

before(async () => {
  if (skip) return;
  server = await serveStatic();
  browser = await launchChrome(chrome);
  const s = browser.session;
  s.ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      consoleErrors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
    if (m.method === 'Runtime.exceptionThrown')
      consoleErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  await s.send('Emulation.setDeviceMetricsOverride', { width: 480, height: 360, deviceScaleFactor: 1, mobile: false });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const open = async (query, ready = 'window.__stream.world?.kit') => {
  const s = browser.session;
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?${query}` });
  await s.waitFor(`!!window.__stream && !!window.__edit && ${ready}`, { timeout: 120000, label: 'the stream viewer to boot on its world' });
};
const SAME = { raster: 0, ray: 0, settled: true };

function holdScene(r, { baked = true, parent = 'kit' } = {}){
  assert.deepEqual(r.violations, []);
  assert.equal(r.kit.kind, 'scene', `the ${parent} has no scene log`);
  // A file has both tools (docs/edit-saved-plan.md Q1 (a)); the kit and a row the world tool alone.
  assert.deepEqual(r.kit.tools, parent === 'file' ? ['blocks', 'scene'] : ['scene'], `the ${parent}'s tools`);
  // The kit and a file are views made real at install; a row is built in a real store.
  if (parent !== 'row') assert.ok(r.kit.realMs >= 0, `the ${parent} has no real store`);
  assert.equal(r.kit.file, parent === 'file', `the parent should${parent === 'file' ? '' : 'n\'t'} be a world off the shelf`);
  assert.match(r.kit.id, { kit: /^kit:/, row: /^row:/, file: /^file:/ }[parent]);
  assert.deepEqual(r.snap, { ...r.snap, first: true, second: true, snapped: true, aligned: true, moved: true }, `the second copy didn't snap to the first: ${JSON.stringify(r.snap)}`);
  assert.ok(r.done >= 5, `only ${r.done} drops landed`);
  // The box: closed, it left nothing; half the drops went in through one; an undo picked one up.
  assert.deepEqual(r.esc, { ...r.esc, opened: true, changed: true, closed: true, root: true, ops: 0, nodes: 0, drawn: 0, held: true, vsKit: SAME }, `a box opened and closed changed something: ${JSON.stringify(r.esc)}`);
  assert.ok(r.boxed >= 2, `only ${r.boxed} drops went in through a box`);
  assert.ok(r.mirrors >= 1 && r.turns >= 3, `${r.turns} turns and ${r.mirrors} mirrors among the drops`);
  assert.deepEqual(r.pickup, { picked: true, same: true, undone: true, baked: true, root: true, ops: true, open: false }, `an undo didn't pick the last drop up, or it didn't bake back: ${JSON.stringify(r.pickup)}`);
  assert.ok(r.afterUndo >= 1, 'no drop after an undo: the epoch went untested');
  assert.ok(r.worlds === 4, `${r.worlds} of the 4 worlds were dropped`);
  assert.ok(r.exportEnabled, 'a world with drops exports and shelves (flattened)');
  assert.ok(r.hudBake, 'the HUD doesn\'t say what the bake cost');
  assert.ok(r.voxelsEqualLog, 'the HUD\'s voxels aren\'t the log\'s');
  assert.ok(r.changed > 0, 'the drops changed no pixel, so the comparisons say nothing');
  assert.deepEqual(r.undone, { root: true, voxels: true, exportEnabled: true, canRedo: true }, 'after undoing every drop');
  assert.deepEqual(r.undoneVsKit, SAME, 'undoing every drop isn\'t the kit\'s own frame');
  assert.deepEqual(r.redoneVsEdited, SAME, 'redoing every drop isn\'t the frame before');
  assert.deepEqual(r.twin, { drops: true, bake: true, voxels: true }, 'the twin');
  assert.deepEqual(r.twinVsEdited, SAME, 'a twin baked from scratch draws another frame');
  if (!baked) return;
  const b = r.baked;
  assert.ok(b.named && b.baked && b.sameAt, `the two spheres didn't land in one place: ${JSON.stringify(b)}`);
  assert.deepEqual(b.lods, [0], 'the sphere should be seen at lod 0, where baked and named words agree');
  assert.ok(b.shows > 0, 'the named sphere changed no pixel');
  assert.deepEqual(b.vsNamed, SAME, 'the baked sphere doesn\'t draw the named sphere\'s colours');
}

test('sceneSelftest with workers: drops, undo, redo, a twin and a baked child, byte for byte', { skip, timeout: 1800000 }, async t => {
  await open(`${KIT}&workers=2&nolock`);
  const r = await browser.session.evaluate(process.env.SCENE_QUICK ? 'sceneSelftest({ drops: 6 })' : 'sceneSelftest()');
  t.diagnostic(JSON.stringify(r));
  holdScene(r);
  assert.equal(r.kit.mode, 'workers');
  assert.ok(r.killedAt >= 0, 'no worker was killed');
  assert.ok(r.baked.killed >= 1 && r.baked.restarted >= 1, 'the baked sphere drew with no worker restarted');
  // A restarted worker that missed a tail throws on the next one and dies for good.
  assert.equal(r.liveWorkers, 2, 'a killed worker did not come back and stay');
  assert.equal(r.glError, 0);
  assert.deepEqual(consoleErrors, []);
});

test('sceneSelftest on the main thread: the fallback follows drops too', { skip, timeout: 1200000 }, async t => {
  consoleErrors.length = 0;
  await open(`${KIT}&workers=0&nolock`);
  const r = await browser.session.evaluate('sceneSelftest({ drops: 8, baked: false })');
  t.diagnostic(JSON.stringify(r));
  holdScene(r, { baked: false });
  assert.equal(r.mode, 'compatibility');
  assert.deepEqual(consoleErrors, []);
});

/* Step 4: the same selftest with the other parents that take worlds now. */
test('sceneSelftest in a testbed row: drops, undo, redo and a twin, byte for byte', { skip, timeout: 1200000 }, async t => {
  consoleErrors.length = 0;
  await open(`${KIT}&workers=2&nolock`);
  const r = await browser.session.evaluate(`sceneSelftest({ parent: 'row', drops: ${process.env.SCENE_QUICK ? 6 : 8}, baked: false })`);
  t.diagnostic(JSON.stringify(r));
  holdScene(r, { baked: false, parent: 'row' });
  assert.equal(r.liveWorkers, 2, 'a killed worker did not come back and stay');
  assert.deepEqual(consoleErrors, []);
});
test('sceneSelftest in a file: the kit off the shelf takes worlds as the kit does', { skip, timeout: 1200000 }, async t => {
  consoleErrors.length = 0;
  await open(`${KIT}&workers=2&nolock`);
  const r = await browser.session.evaluate(`sceneSelftest({ parent: 'file', drops: ${process.env.SCENE_QUICK ? 6 : 8}, baked: false })`);
  t.diagnostic(JSON.stringify(r));
  holdScene(r, { baked: false, parent: 'file' });
  assert.equal(r.liveWorkers, 2, 'a killed worker did not come back and stay');
  assert.deepEqual(consoleErrors, []);
});

/* Who takes worlds, and who is told why not. */
function holdTool(r){
  assert.equal(r.glError, 0);
  // A row has worlds alone; a file both tools, opening in blocks (docs/edit-saved-plan.md Q1 (a)).
  const both = ['blocks', 'scene'];
  for (const [k, kind, tools] of [['row', 'scene', ['scene']], ['file', 'blocks', both], ['baked', 'blocks', both]])
    assert.deepEqual({ kind: r[k].kind, tools: r[k].tools, why: r[k].why, button: r[k].button, picker: r[k].picker, entered: r[k].entered },
      { kind, tools, why: null, button: true, picker: true, entered: true }, `a ${k} should take edits: ${JSON.stringify(r[k])}`);
  const f = r.file;
  assert.ok(f.real && f.sameRoot && f.sameNodes && f.realMs >= 0, `the file's store isn't its keys made real, id for id: ${JSON.stringify(f)}`);
  assert.ok(Array.isArray(f.aim) && f.dropped && f.flipped && f.grew && f.failed === 0, `a drop into the file didn't reach the frame: ${JSON.stringify(f)}`);
  assert.ok(f.undone, 'the drop undone isn\'t the file\'s root and voxels');
  // A baked file (2026-11-27): a drop into it and a block on it, through the frame and back.
  const b = r.baked;
  assert.ok(b.real && b.sameRoot && b.toScene && Array.isArray(b.aim) && b.dropped && b.flipped && b.grew && b.failed === 0 && b.undone, `a drop into the baked file: ${JSON.stringify(b)}`);
  assert.ok(b.toBlocks && b.placed && b.placeFlipped && b.placeGrew && b.placeFailed === 0 && b.placeUndone, `a block on the baked file: ${JSON.stringify(b)}`);
  const no = { bare: /no colour/, twice: /holds a node twice/, bigTwice: /holds a node twice/, grammar32: /no editing past D = 30/ };
  for (const [k, why] of Object.entries(no)){
    assert.deepEqual({ kind: r[k].kind, entered: r[k].entered }, { kind: null, entered: false }, `${k} should take no worlds: ${JSON.stringify(r[k])}`);
    assert.match(r[k].why ?? '', why, `${k}: the page should know why it takes none`);
    assert.match(r[k].bar ?? '', why, `${k}: B should say why`);
    assert.ok(r[k].voxels > 0, `${k} should still be shown`);
  }
  // The ones a look at the shelf entry can tell have no button; the ones only the import can tell have it, and B says why.
  assert.deepEqual([r.bare.button, r.twice.button, r.bigTwice.button, r.grammar32.button], [false, true, true, true]);
  // A grammar at D = 30, the deepest an edit goes (edit-core's MAX_D; findings Q16 (b)), takes a drop.
  const g30 = r.grammar30;
  assert.deepEqual({ kind: g30.kind, tools: g30.tools, why: g30.why, entered: g30.entered }, { kind: 'scene', tools: ['scene'], why: null, entered: true }, `the D = 30 grammar: ${JSON.stringify(g30)}`);
  assert.ok(Array.isArray(g30.aim) && g30.dropped && g30.flipped && g30.changed && g30.failed === 0 && g30.undone, `a drop into the D = 30 grammar: ${JSON.stringify(g30)}`);
  assert.ok(r.twice.sameVoxels && r.bigTwice.sameVoxels, 'the file that holds a node twice should be the sphere it was');
  // Over the limit, the import waits for B (step 5): the first file's twice-held node is found then.
  assert.deepEqual({ lazy: r.twice.lazy, bigLazy: r.bigTwice.lazy, lazyAfter: r.bigTwice.lazyAfter }, { lazy: false, bigLazy: true, lazyAfter: false }, `a node twice: ${JSON.stringify(r.bigTwice)}`);
  // Views made real at B (step 5): a file over the limit, the scatter, the lattice, the caves and the math world.
  const real = { why: null, button: true, picker: true, lazy: true, importing: true, enteredAtOnce: false, entered: true, real: true,
                 sameWorld: true, sameRoot: true, streamerStore: true, kept: true, lazyAfter: false };
  for (const [k, nodes] of [['big', 1464], ['scatter', 31748], ['lattice', 3184], ['caves', 83692], ['math', 17252]]){
    // The file over the limit has both tools once real, as at install; the rest worlds alone.
    const x = r[k], want = { ...real, ...(k === 'big' ? { kind: 'blocks', tools: both } : { kind: 'scene', tools: ['scene'] }) };
    assert.deepEqual(Object.fromEntries(Object.keys(want).map(f => [f, x[f]])), want, `${k} made real at B: ${JSON.stringify(x)}`);
    assert.equal(x.nodes, nodes, `${k}: the real store's nodes`);
    assert.ok(x.realMs >= 0, `${k}: realMs`);
  }
  for (const k of ['big', 'scatter', 'caves', 'math']){
    const x = r[k];
    assert.ok(x.toScene && Array.isArray(x.aim) && x.dropped && x.flipped && x.changed && x.failed === 0 && x.undone, `a drop into ${k} made real: ${JSON.stringify(x)}`);
  }
  // Flat ground: both tools as clay (onelog-plan Q1), opening in blocks; both again as a file of it, at D = 20 (edit-saved-plan Q1 (a)).
  const g = r.ground;
  assert.deepEqual({ blocks: g.blocks, clayTools: g.clayTools, kind: g.kind, tools: g.tools, why: g.why, D: g.D, sameRoot: g.sameRoot, entered: g.entered, toScene: g.toScene },
    { blocks: 'blocks', clayTools: both, kind: 'blocks', tools: both, why: null, D: 20, sameRoot: true, entered: true, toScene: true }, `flat ground off the shelf: ${JSON.stringify(g)}`);
  assert.ok(Array.isArray(g.aim) && g.stands && g.dropped && g.flipped && g.changed && g.failed === 0 && g.undone, `a sphere dropped on flat ground at D = 20: ${JSON.stringify(g)}`);
  // The same scatter off the shelf is a named file under the limit, made real at install.
  const sf = r.scatterFile;
  assert.deepEqual({ kind: sf.kind, tools: sf.tools, why: sf.why, entered: sf.entered, sameRoot: sf.sameRoot, sameNodes: sf.sameNodes, nodes: sf.nodes }, { kind: 'blocks', tools: both, why: null, entered: true, sameRoot: true, sameNodes: true, nodes: 31748 }, `the scatter off the shelf: ${JSON.stringify(sf)}`);
  // That scatter dropped on flat ground in steps (2026-11-24): the log and the frame
  // stand while it bakes, a second drop is refused, it lands, and one go is the same root.
  const st = r.steps, want = { started: true, baking: true, refused: true, stood: true, grewMeanwhile: true, landed: true, after: false, flipped: true, changed: true,
                               failed: 0, undone: true, again: true, oneGo: true, undoneAgain: true, secondStarted: true, secondBaking: true, secondLanded: false };
  assert.ok(Array.isArray(st.aim), `the scatter's aim on flat ground: ${JSON.stringify(st)}`);
  assert.deepEqual(Object.fromEntries(Object.keys(want).map(k => [k, st[k]])), want, `a drop baked in steps: ${JSON.stringify(st)}`);
  assert.ok(st.steps >= 3, `it baked in ${st.steps} frames`);
}
test('toolSelftest: rows and named files take worlds, and the scatter, lattice, caves and large files once B makes them real; baked, colourless and renumbered files say why not', { skip, timeout: 300000 }, async t => {
  consoleErrors.length = 0;
  await open(HILLS.query, HILLS.ready);
  const r = await browser.session.evaluate('toolSelftest()', { timeout: 300000 });
  t.diagnostic(JSON.stringify(r));
  holdTool(r);
  assert.deepEqual(consoleErrors, []);
});
const TOOL_MUTANTS = [
  ['a file\'s tool over its view', 'if (same){ store = real; sceneKeys = file.keys;', 'if (same){ sceneKeys = file.keys;'],
  ['a renumbered store given the tool', 'if (same){ store = real; sceneKeys = file.keys;', 'if (true){ store = real; sceneKeys = file.keys;'],
  // Saved worlds and imported assets take edits (docs/edit-saved-plan.md, 2026-11-27).
  ['a baked file still refused', "  if (!e.colour) return 'a world with no colour", "  if (e.colour?.kind === 'baked') return 'a world with baked colour can\\'t take edits';\n  if (!e.colour) return 'a world with no colour"],
  ['a file\'s tools left at worlds alone', "sceneKeys, ['blocks', 'scene'])", "sceneKeys, ['scene'])"],
  ['a file made real at B given worlds alone', "w.file ? ['blocks', 'scene'] : ['scene']", "['scene']"],
  ['a colourless parent takes worlds', "if (!e.colour) return 'a world with no colour", "if (!e.colour) return null; if (!e) return 'a world with no colour"],
  ['a large file made real at install', 'if (!noEdit && file.keys.length / 9 > tool.importMax) lazy = true;', 'if (!noEdit && file.keys.length / 9 > Infinity) lazy = true;'],
  ['the scatter stays a view', 'specimens on hills`;\n    lazy = true;', 'specimens on hills`;\n'],
  ['the streamer keeps the view', '      streamer.setStore(real);\n', '\n'],
  ['a renumbering import made real', 'if (importSame(real, keys, from, Math.min(n, from + tool.slice)) >= 0){', 'if (importSame(real, keys, from, Math.min(n, from + tool.slice)) >= Infinity){'],
  ['B waits on the import and never opens', "makeReal().then(made => { if (made && W.edit) setEditMode(true); })", "makeReal()"],
  ['rows take nothing', 'fromRadix4 built it here, in a real store.\n    shaped = true;', 'fromRadix4 built it here, in a real store.\n'],
  // Past edit-core's MAX_D a world is for flying (findings Q16 (b)).
  ['a world past D = 30 edits', 'const tooDeep = D > EDIT_MAX_D;', 'const tooDeep = false;'],
  ['B doesn\'t say why', "esc(W?.noEdit ?? 'edit mode works on", "esc(null ?? 'edit mode works on"],
  // The drop in steps (2026-11-24).
  ['a large drop in one go', 'if (drop && drop.world.store.size > tool.bakeAsync) return bakeInSteps(drop, t0);', ''],
  ['an edit taken while a drop bakes', 'if (E.baking){ say(`still dropping', 'if (false){ say(`still dropping'],
  ['a drop landing in the next world', '        if (!ours()) return false;\n        r = slice();', '        r = slice();'],
];
test('toolSelftest catches every mutant of which worlds take worlds', { skip, timeout: 900000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of TOOL_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-tool-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      await s.send('Page.navigate', { url: `${server.origin}/${file}?${HILLS.query}` });
      await s.waitFor(`!!window.__stream && !!window.toolSelftest && ${HILLS.ready}`, { timeout: 120000, label: `mutant ${name} to boot` });
      // A page that throws (a drop into a view can't intern) is caught too.
      let caught = null;
      try { holdTool(await s.evaluate('toolSelftest()', { timeout: 300000 })); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});

/* The real events: B, the keys, the wheel, the mouse, the picker, and the box's
   handles. Waits count what the page did, not milliseconds.

   **A drag is held to gizmo-core here, not in the page.** This file asks the page for
   its camera, its handles and the child's boxes, works out the pointer's rays with
   its own arithmetic (the half field of view is 0.45 rad, up and down), and runs
   startDrag and dragTo itself. If the page's ray were off by a pixel's worth of
   aspect, or it handed the core the wrong grid or box, the states would differ. */
const sub = (a, b) => a.map((v, i) => v - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
function rayOf(view, px){
  const f = [Math.cos(view.pitch) * Math.sin(view.yaw), Math.sin(view.pitch), Math.cos(view.pitch) * Math.cos(view.yaw)];
  const r = unit(cross(f, [0, 1, 0])), u = cross(r, f), k = Math.tan(view.half);
  const x = (2 * px[0] / view.width - 1) * k * view.width / view.height, y = (1 - 2 * px[1] / view.height) * k;
  return { o: view.eye, d: f.map((v, i) => v + r[i] * x + u[i] * y) };
}
// Where a point of the world is on the page, or null behind the eye.
function pageOf(view, p){
  const f = [Math.cos(view.pitch) * Math.sin(view.yaw), Math.sin(view.pitch), Math.cos(view.pitch) * Math.cos(view.yaw)];
  const r = unit(cross(f, [0, 1, 0])), u = cross(r, f), k = Math.tan(view.half), v = sub(p, view.eye), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], d = dot(v, f);
  return d > 0 ? [(dot(v, r) / d / (k * view.width / view.height) + 1) / 2 * view.width, (1 - dot(v, u) / d / k) / 2 * view.height] : null;
}
// `n` pixels from `from`, the way the world direction `dir` at `p` goes on the page.
function along(view, p, dir, from, n){
  const a = pageOf(view, p), b = pageOf(view, p.map((v, i) => v + dir[i])), d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d) || 1;
  return [Math.round(from[0] + n * d[0] / l), Math.round(from[1] + n * d[1] / l)];
}
async function boxInput(s, { world, over, at, extra = async () => {}, wait = 60000 }){
  const st = () => s.evaluate('__edit.state()');
  const key = async (code, { key: k = code, shift = false } = {}) => {
    const modifiers = shift ? 8 : 0;
    await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: k, modifiers, windowsVirtualKeyCode: 0 });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, modifiers });
  };
  const mouse = (type, [x, y], button = 'none', modifiers = 0) => s.send('Input.dispatchMouseEvent', { type, x, y, button, buttons: { none: 0, left: 1, right: 2 }[button], clickCount: type === 'mouseMoved' ? 0 : 1, modifiers });
  const click = async (px, button = 'left', modifiers = 0) => { await mouse('mouseMoved', px); await mouse('mousePressed', px, button, modifiers); await mouse('mouseReleased', px, button, modifiers); };
  // A wait that times out says what the page's bar and aim were, which is usually why.
  const until = async (expr, label) => {
    try { return await s.waitFor(expr, { timeout: wait, label }); }
    catch (e){ const x = await s.evaluate('__edit.state()'); throw new Error(`${e.message}; ops ${x.ops}, box ${JSON.stringify(x.box)}, aim ${JSON.stringify(x.aim)}, bar: ${x.bar}`); }
  };
  await until(`window.__stream.resident > 0`, `${world} to stream`);
  const ids = await s.evaluate('__edit.children()');
  assert.equal(ids.length, 4);
  assert.deepEqual(await s.evaluate(`['editL', 'placeL'].map(id => document.getElementById(id).hidden)`), [false, false], `the edit button and the picker should show in ${world}`);
  await s.evaluate(over);
  await mouse('mouseMoved', at);
  await key('KeyB', { key: 'b' });
  await until(`__edit.state().on`, 'B to enter edit mode');
  const a = await st();
  assert.equal(a.kind, 'scene');
  assert.equal(a.entry, ids[0], 'the first shelf world should be the one to place');
  assert.ok(a.aim?.drop && a.aim.ghost, `nothing to place on from here: ${JSON.stringify(a.aim)}`);
  // A free cursor: no lock, no crosshair, the bar.
  assert.ok(!a.cross && a.bar && !a.locked, 'the world tool should have a bar, no crosshair and no pointer lock');
  // The turn keys mean what they look like from this heading: gizmo-core's, worked out here.
  let turn = 0;
  for (const [code, name] of [['KeyL', 'spinRight'], ['KeyI', 'tipAway'], ['KeyO', 'rollRight'], ['KeyJ', 'spinLeft'], ['KeyK', 'tipToward'], ['KeyU', 'rollLeft']]){
    turn = gizmo.turned(turn, ...gizmo.viewTurn(a.yaw, name));
    await key(code, { key: code.slice(3).toLowerCase() });
    await until(`__edit.state().turn === ${turn} && __edit.state().aim.drop.turn === ${turn}`, `${code} to turn what's held to ${turn}`);
  }
  const mirrored = gizmo.mirrored(turn, gizmo.viewAxes(a.yaw).right[0]);
  await key('KeyM', { key: 'm' }); await until(`__edit.state().turn === ${mirrored}`, 'M to mirror');
  await key('KeyM', { key: 'm' }); await until(`__edit.state().turn === ${turn}`, 'M to mirror back');
  await key('KeyV', { key: 'v' }); await until(`__edit.state().under === true`, 'V for underside to the face');
  await key('KeyV', { key: 'v' }); await until(`__edit.state().under === false`, 'V again');
  await s.evaluate('__edit.turn(0)');
  await key('KeyG', { key: 'g' }); await until(`__edit.state().grid === 1`, 'G to the voxel snap');
  await key('KeyG', { key: 'g' }); await until(`__edit.state().grid === 16`, 'G back to 16');
  await key('Equal', { key: '=' }); await until(`__edit.state().scale === 1`, '= for ×2');
  await key('Minus', { key: '-' }); await until(`__edit.state().scale === 0`, '- for ×1');
  await s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at[0], y: at[1], deltaX: 0, deltaY: -120 });
  await until(`__edit.state().scale === 1`, 'the wheel up for ×2');
  await s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at[0], y: at[1], deltaX: 0, deltaY: 120 });
  await until(`__edit.state().scale === 0`, 'the wheel down for ×1');
  // Shifted, the same keys step the preview's detail and leave the size alone (gizmo-log §11).
  // The sphere is D = 6, one chunk: its coarse lod is the bake's, so there's nothing to step, and it says so.
  await key('Minus', { key: '_', shift: true });
  await until(`/the preview rests at 64 cells across: the voxels a bake makes/.test(__edit.state().bar)`, 'shift - to say where the preview rests');
  assert.equal((await st()).scale, 0, 'shift - changed the size');
  await key('Equal', { key: '+', shift: true });
  assert.deepEqual([(await st()).scale, (await st()).detail], [0, 'all'], 'shift = changed the size, or the detail of a child with one lod');
  await key('Digit2', { key: '2' }); await until(`__edit.state().entry === ${JSON.stringify(ids[1])}`, '2 for the second shelf world');
  await key('Digit1', { key: '1' }); await until(`__edit.state().entry === ${JSON.stringify(ids[0])}`, '1 for the first');
  // Blocks are clay's and flat ground's (onelog-plan Q1): Tab says so, and the tool stays.
  await key('Tab', { key: 'Tab' });
  await until(`/worlds alone/.test(__edit.state().bar) && __edit.state().kind === 'scene'`, 'Tab to say blocks are clay\'s');
  // Q and E fly again: E held goes up.
  const y0 = (await s.evaluate('__edit.view()')).eye[1];
  await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyE', key: 'e', windowsVirtualKeyCode: 0 });
  await until(`__edit.view().eye[1] > ${y0}`, 'E to fly up');
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyE', key: 'e' });
  assert.equal((await st()).turn, 0, 'E turned what\'s held: it flies now');
  await s.evaluate(over);
  // A drag off any box looks, and opens nothing.
  { const yaw0 = (await st()).yaw;
    await mouse('mouseMoved', at); await mouse('mousePressed', at, 'left');
    await mouse('mouseMoved', [at[0] + 40, at[1] + 10], 'left'); await mouse('mouseReleased', [at[0] + 40, at[1] + 10], 'left');
    const b = await st();
    assert.ok(b.yaw !== yaw0 && !b.box && b.ops === 0, `a drag on the world should look and open nothing: ${JSON.stringify({ yaw0, yaw: b.yaw, box: b.box })}`);
    await s.evaluate(over); }
  // A click opens the box where the ghost was, and bakes nothing.
  await mouse('mouseMoved', at);
  const ghost = (await st()).aim;
  await click(at);
  await until(`!!__edit.state().box`, 'a click to open the box');
  const opened = await st();
  assert.equal(opened.ops, 0, 'a click baked something');
  await until(`__edit.state().previewInfo?.cubes > 0`, 'the child to be drawn in the box');
  assert.deepEqual([opened.box.at, opened.box.turn, opened.box.scale], [ghost.drop.at, ghost.drop.turn, ghost.drop.scale], 'the box didn\'t open where the ghost was');
  // The handles: each kind dragged with the real mouse must end where gizmo-core says, for this file's rays.
  const boxes = await s.evaluate('__edit.boxes()');
  const ctxOf = st1 => ({ boxOf: (e, sc) => boxes[`${e}|${sc}`], side: st1.side, scales: st1.scales, grid: st1.grid });
  const dragged = [];
  // The box as this file sees it: the page's camera and state, the core's handles for them.
  const scene = async () => {
    const state = await st(), view = await s.evaluate('__edit.view()'), ctx = ctxOf(state), s0 = { c2: state.box.c2, turn: state.box.turn, scale: state.box.scale };
    const f = [Math.cos(view.pitch) * Math.sin(view.yaw), Math.sin(view.pitch), Math.cos(view.pitch) * Math.cos(view.yaw)];
    const H = gizmo.handlesOf(ctx, s0, { eye: view.eye, fwd: f, pixel: 2 * Math.tan(view.half) / view.height }), box = gizmo.boxAt(ctx, s0);
    const onPage = px => px && px[0] > 20 && px[0] < view.width - 20 && px[1] > 20 && px[1] < view.height - 70;
    return { state, view, ctx, s0, H, box, onPage, under: px => gizmo.hitHandle(H, rayOf(view, px), box) };
  };
  const dragHandle = async (choose) => {
    await mouse('mouseMoved', [5, 5]);
    const sc = await scene(), listed = await s.evaluate('__edit.handles()');
    // The page lists the handles this file's core has, and each one that's alone under its own point can be taken there.
    assert.deepEqual(listed.map(x => x.id).sort(), sc.H.map(x => x.id).sort(), 'the page\'s handles aren\'t the core\'s for its camera');
    const free = listed.map(x => ({ ...x, px: x.px && x.px.map(Math.round) })).filter(x => sc.onPage(x.px) && sc.under(x.px)?.id === x.id);
    const chosen = choose(free, sc);
    assert.ok(chosen?.h, `no handle to take: ${JSON.stringify(free.map(x => x.id))} of ${JSON.stringify(listed.map(x => x.id))}${chosen?.why ? `; ${chosen.why}` : ''}`);
    const { h, to } = chosen, from = h.px, ray0 = rayOf(sc.view, from);
    const want = gizmo.dragTo(sc.ctx, gizmo.startDrag(sc.ctx, sc.s0, sc.under(from), ray0), rayOf(sc.view, to));
    await mouse('mouseMoved', from);
    await until(`__edit.state().hot === ${JSON.stringify(h.id)}`, `${h.id} to light up under the pointer`);
    await mouse('mousePressed', from, 'left');
    for (let i = 1; i <= 4; i++) await mouse('mouseMoved', from.map((v, k) => Math.round(v + (to[k] - v) * i / 4)), 'left');
    const held = await st();
    await mouse('mouseReleased', to, 'left');
    const after = await st();
    assert.deepEqual([after.box.c2, after.box.turn, after.box.scale], [want.c2, want.turn, want.scale], `${h.id} dragged from ${from} to ${to}: the page's box isn't the core's`);
    assert.deepEqual([held.box.c2, held.box.turn, held.box.scale], [want.c2, want.turn, want.scale], `${h.id}: the box didn't follow the drag before the release`);
    assert.equal(after.ops, 0, 'a drag baked something');
    dragged.push({ id: h.id, moved: !gizmo.sameState(want, sc.s0) });
    return { before: sc.state, after };
  };
  const E3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  // An arrow, 70 pixels the way it points on the page.
  { const { before, after } = await dragHandle((hs, sc) => {
      const h = hs.find(x => x.kind === 'arrow' && x.axis !== 1) ?? hs.find(x => x.kind === 'arrow');
      return h && { h, to: along(sc.view, h.at, E3[h.axis].map(v => v * h.sign), h.px, 70) };
    });
    const moved = after.box.at.map((v, i) => v - before.box.at[i]);
    assert.equal(moved.filter(v => v !== 0).length, 1, `an arrow moved ${moved}: one axis, and not nothing`);
    assert.ok(moved.every(v => v % 16 === 0), `an arrow on the 16 snap moved ${moved}`); }
  // The ring about y, pulled a quarter of the way round along its tangent: a turn that keeps y.
  { const { before, after } = await dragHandle((hs, sc) => {
      const h = hs.find(x => x.id === 'ring:y');
      return h && { h, to: along(sc.view, h.at, cross([0, 1, 0], sub(h.at, h.centre)), h.px, 105) };
    });
    assert.notEqual(after.box.turn, before.box.turn, 'the ring about y didn\'t turn the box');
    assert.deepEqual(gizmo.frameOf(after.box.turn).down, gizmo.frameOf(before.box.turn).down, 'a turn about y moved the underside'); }
  /* A corner, pulled along the box's diagonal as the page shows it: out for a doubling or in
     for a halving, whichever corner and pull this view has room for (a diagonal that points
     near the eye moves little on the page, and past its vanishing point it can't say). */
  { const { before, after } = await dragHandle((hs, sc) => {
      const tried = [];
      for (const h of hs.filter(x => x.kind === 'corner')){
        const far = [0, 1, 2].map(i => h.bits >> i & 1 ? sc.box.lo[i] : sc.box.hi[i]), c = pageOf(sc.view, far), from = h.px;
        if (!c) continue;
        const drag = gizmo.startDrag(sc.ctx, sc.s0, sc.under(from), rayOf(sc.view, from));
        for (const k of [0.9, 1.4, 2, -0.4, -0.6, -0.8]){
          const to = [Math.round(from[0] + (from[0] - c[0]) * k), Math.round(from[1] + (from[1] - c[1]) * k)], scale = gizmo.dragTo(sc.ctx, drag, rayOf(sc.view, to)).scale;
          if (sc.onPage(to) && scale !== sc.s0.scale) return { h, to };
          tried.push({ id: h.id, k, to, scale });
        }
      }
      return { why: `no pull of a corner along its diagonal changes the scale from this view: ${JSON.stringify(tried)}` };
    });
    assert.ok(after.box.scale !== before.box.scale, `a corner didn't change the scale (${before.box.scale})`);
    // The opposite corner is where it was.
    const moved = [0, 1, 2].filter(i => after.box.lo[i] !== before.box.lo[i] && after.box.hi[i] !== before.box.hi[i]);
    assert.deepEqual(moved, [], `a corner drag moved both faces of axes ${moved}`); }
  assert.ok(dragged.every(d => d.moved), `a drag that changed nothing proves nothing: ${JSON.stringify(dragged)}`);
  // The keys turn the box now, not what's held.
  { const b = await st(), t = gizmo.turned(b.box.turn, ...gizmo.viewTurn(b.yaw, 'spinLeft'));
    await key('KeyJ', { key: 'j' });
    await until(`__edit.state().box.turn === ${t}`, 'J to spin the box');
    assert.equal((await st()).turn, 0, 'J turned what\'s held, with a box open'); }
  await extra({ st, key, click, mouse, until, scene });
  // Esc closes it, and the world is as it was. Then again, and Enter bakes.
  await key('Escape', { key: 'Escape' });
  await until(`!__edit.state().box && __edit.state().on`, 'Esc to close the box and stay in edit mode');
  assert.equal((await st()).ops, 0);
  await click(at);
  await until(`!!__edit.state().box`, 'a click to open a box again');
  const again = await st();
  // The pointer goes elsewhere first: Enter bakes the box, not what's under the pointer.
  await mouse('mouseMoved', [at[0] + 70, at[1] - 50]);
  await key('Enter', { key: 'Enter' });
  await until(`__edit.state().ops === 1 && !__edit.state().box`, 'Enter to bake');
  await until(`__edit.state().shownRoot === __edit.state().root`, 'the flip');
  const baked = await st();
  assert.ok(!baked.exportDisabled && !baked.addDisabled, 'a world with a drop exports and shelves (flattened)');
  assert.equal(baked.last.kind, 'drop');
  // Z picks it up where it stood; Enter puts it back: the same root.
  await key('KeyZ', { key: 'z' });
  await until(`__edit.state().ops === 0 && !!__edit.state().box`, 'Z to undo and pick it up');
  const picked = await st();
  assert.ok(picked.box.picked, 'the box Z opened isn\'t a picked-up one');
  assert.deepEqual([picked.box.at, picked.box.turn, picked.box.scale], [again.box.at, again.box.turn, again.box.scale], 'Z didn\'t open the box where the drop stood');
  await mouse('mouseMoved', [at[0] - 60, at[1] + 30]);
  await key('Enter', { key: 'Enter' });
  await until(`__edit.state().ops === 1 && !__edit.state().box`, 'Enter to put it back');
  assert.equal((await st()).root, baked.root, 'a drop picked up and put back unmoved isn\'t the root it was');
  // A right click picks up too; Z on a picked-up box closes it (and there's none before it); shift-Z puts the drop back.
  await click(at, 'right');
  await until(`__edit.state().ops === 0 && !!__edit.state().box?.picked`, 'a right click to undo and pick up');
  await key('KeyZ', { key: 'z' });
  await until(`!__edit.state().box && __edit.state().ops === 0 && __edit.state().canRedo`, 'Z to close a picked-up box');
  await key('KeyZ', { key: 'Z', shift: true });
  await until(`__edit.state().ops === 1 && !__edit.state().box`, 'shift-Z to redo');
  // A box a click opened: Z only closes it.
  await click(at);
  await until(`!!__edit.state().box`, 'a third box');
  await key('KeyZ', { key: 'z' });
  await until(`!__edit.state().box && __edit.state().ops === 1`, 'Z to close a box a click opened, and undo nothing');
  // Shift-click drops at once.
  await click(at, 'left', 8);
  await until(`__edit.state().ops === 2 && !__edit.state().box`, 'shift-click to drop at once');
  assert.equal((await st()).held.length, 0, 'a drop shouldn\'t repeat');
  // The picker in the panel.
  await s.evaluate(`(() => { const el = document.getElementById('placeWorld'); el.value = ${JSON.stringify(ids[2])}; el.dispatchEvent(new Event('change')); })()`);
  await until(`__edit.state().entry === ${JSON.stringify(ids[2])}`, 'the picker');
  await key('KeyZ', { key: 'z' }); await key('Escape', { key: 'Escape' });
  await key('KeyZ', { key: 'z' }); await key('Escape', { key: 'Escape' });
  await until(`__edit.state().ops === 0 && !__edit.state().box && __edit.state().on`, 'both drops undone, their boxes closed');
  await key('Escape', { key: 'Escape' });
  await until(`!__edit.state().on`, 'Esc to leave edit mode');
  await until(`!__edit.state().exportDisabled && !__edit.state().addDisabled`, 'export and shelf on with every drop undone');
}

test('real input in the kit: the keys, the box and its handles, Enter, Z, Esc, shift-click', { skip, timeout: 300000 }, async () => {
  consoleErrors.length = 0;
  await open(`${KIT}&workers=2&nolock&ray=off`);
  // Over the kit's lowest ground, as sceneSelftest stands (most of the D = 10 kit is towers, and
  // a drop on one that reaches the world's top lands outside the world: a first run stood on one).
  await boxInput(browser.session, { world: 'the kit', over: '(() => { const [x, z] = __edit.low(); return __edit.over(x, z + 40, 110.5); })()', at: [240, 180],
    // The body slides the box over the world: somewhere else, still a placement, the turn and scale kept.
    extra: async ({ st, mouse, scene }) => {
      const sc = await scene(), b = sc.state;
      // A point of the box with no handle before it, by this file's core.
      let px = null;
      for (const fx of [0.5, 0.3, 0.7]) for (const fy of [0.5, 0.3, 0.7]) for (const fz of [0.5, 0.3, 0.7]){
        const p = pageOf(sc.view, [fx, fy, fz].map((f, i) => sc.box.lo[i] + f * (sc.box.hi[i] - sc.box.lo[i])))?.map(Math.round);
        if (!px && sc.onPage(p) && sc.under(p)?.kind === 'body') px = p;
      }
      assert.ok(px, 'no point of the box is clear of its handles');
      await mouse('mouseMoved', px);
      await browser.session.waitFor(`__edit.state().hot === 'body'`, { timeout: 60000, label: 'the box to light up under the pointer' });
      await mouse('mousePressed', px, 'left');
      for (let i = 1; i <= 4; i++) await mouse('mouseMoved', [px[0] - 12 * i, px[1] + 6 * i], 'left');
      await mouse('mouseReleased', [px[0] - 48, px[1] + 24], 'left');
      const a = await st();
      assert.ok(a.box && a.ops === 0 && a.box.turn === b.box.turn && a.box.scale === b.box.scale, 'a body drag closed the box, baked, turned or sized it');
      assert.notDeepEqual(a.box.at, b.box.at, 'a body drag left the box where it was');
    } });
  assert.deepEqual(consoleErrors, []);
});

/* Hills, heading nearly +x (yaw 1.7), so a key that read the heading wrong would turn about the wrong axis. */
const HILLS = { query: 'world=shape:hills&depth=9&workers=2&nolock&ray=off', ready: `window.__stream.world?.id === 'shape:hills'`,
                input: { world: 'hills', over: '__edit.over(200.5, 256.5, 120.5, 1.7, -0.6)', at: [250, 200] } };
test('real input on hills: a shape takes worlds, by the same box', { skip, timeout: 300000 }, async () => {
  consoleErrors.length = 0;
  await open(HILLS.query, HILLS.ready);
  await boxInput(browser.session, HILLS.input);
  assert.deepEqual(consoleErrors, []);
});

/* The input test bites. Each mutant is one string of the page replaced, written beside
   it as mutant-scene-<k>.html (.gitignore keeps mutant-*.html out) and removed after:
   the wiring between the mouse, the keys and gizmo-core, which no Node test sees. Each
   must fail the hills run above. A mutant whose text no longer occurs exactly once
   fails the test, so change it with the page. Waits are 8 s here, since several
   mutants are caught by one that never comes true. */
const PAGE_MUTANTS = [
  ['the pointer\'s ray forgets the page\'s shape', '(2 * px[0] / innerWidth - 1) * k * innerWidth / innerHeight', '(2 * px[0] / innerWidth - 1) * k'],
  ['handles sized by the page\'s width', 'pixel: 2 * Math.tan(0.45) / innerHeight });', 'pixel: 2 * Math.tan(0.45) / innerWidth });'],
  ['the core isn\'t told the snap', 'scales: scaleRange(world), grid: edit.grid });', 'scales: scaleRange(world), grid: 1 });'],
  ['a click drops at once, as it used to', 'else openBox(a.drop, { rest, lift: a.lift });', 'else editStep(\'drop\');'],
  ['Enter bakes what\'s under the pointer, not the box', "if (!editStep('bake', p)) return false;", "if (!editStep('drop')) return false;"],
  ['an undo picks nothing up', 'openBox(op, { picked: true }); }', '}'],
  ['Z undoes a drop when it should only close a box', 'if (B){ closeBox(); if (!B.picked) return true; }', 'if (B){ closeBox(); }'],
  ['the keys turn what\'s held with a box open', 'if (B){ edit.box = gizmo.turnAbout(ctxOf(B.world), B, axis, quarters); showEdit(); return; }', 'if (false){ edit.box = gizmo.turnAbout(ctxOf(B.world), B, axis, quarters); showEdit(); return; }'],
  ['the keys forget the heading', 'gizmo.viewTurn(cam.yaw, name), B = edit.box;', 'gizmo.viewTurn(0, name), B = edit.box;'],
  ['a mirror across the forward axis', 'const axis = gizmo.viewAxes(cam.yaw).right[0], B = edit.box;', 'const axis = gizmo.viewAxes(cam.yaw).forward[0], B = edit.box;'],
  ['shift-click opens a box', "if (shift) return editStep('drop');", "if (false) return editStep('drop');"],
  ['Esc leaves edit mode with a box open', "if (isScene() && edit.box) closeBox(); else setEditMode(false); return true; }", "setEditMode(false); return true; }"],
  ['E still turns', "if (e.code === 'KeyM'){ mirrorKey(); return true; }", "if (e.code === 'KeyM'){ mirrorKey(); return true; } if (e.code === 'KeyE'){ turnKey('spinRight'); return true; }"],
  ['a drag on the world opens a box', "if (p.moved){ if (!p.grab) saveView(); return; }", "if (p.moved && p.grab) return;"],
  ['shift - halves the size', "if (e.shiftKey) detailKey(-1); else scaleStep(-1);", "scaleStep(-1);"],
  ['shift = doubles the size', "if (e.shiftKey) detailKey(1); else scaleStep(1);", "scaleStep(1);"],
  ['a drag is a sum of moves', 'const B = p.drag.from, ctx = ctxOf(B.world);', 'const B = edit.box, ctx = ctxOf(B.world); p.drag = gizmo.startDrag(ctx, B, p.grab, pointerRay([p.lx, p.ly]));'],
];
test('the input test catches every mutant of the page\'s wiring', { skip, timeout: 900000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of PAGE_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-scene-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      await s.send('Page.navigate', { url: `${server.origin}/${file}?${HILLS.query}` });
      await s.waitFor(`!!window.__stream && !!window.__edit && ${HILLS.ready}`, { timeout: 120000, label: `mutant ${name} to boot` });
      let caught = null;
      try { await boxInput(s, { ...HILLS.input, wait: 8000 }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});

/* The preview. Its pixels against the cast are the promise; the counts say the
   sample was worth something (the D = 5 tripod at ×2 in 48 turns, 24 of them
   mirrors; the D = 7 one at ½, where the cells are the bake's, and at ×1). */
function holdPreview(r, { quick = false } = {}){
  const tot = k => r.cases.reduce((a, c) => a + c[k], 0);
  assert.ok(r.converged, 'hills didn\'t converge');
  assert.equal(r.glError, 0);
  assert.equal(r.cases.length, quick ? 18 : 68);
  for (const c of r.cases) assert.ok(c.cubes > 0 && c.covered > 100, `a case drew nothing to check: ${JSON.stringify(c)}`);
  const bad = r.cases.filter(c => c.bad || c.wordsBad);
  assert.deepEqual(bad, [], 'the preview isn\'t the cast of the turned child');
  assert.ok(tot('front') > (quick ? 1500 : 5000) && tot('behind') > (quick ? 1500 : 5000), `front ${tot('front')}, behind ${tot('behind')}: half buried, both should be plenty`);
  assert.ok(tot('words') > (quick ? 3000 : 10000), `only ${tot('words')} words checked`);
  assert.ok(tot('edge') < tot('covered') / 50, `${tot('edge')} silhouette pixels of ${tot('covered')}`);
  assert.ok(r.cases.filter(c => c.mirrored).length >= (quick ? 1 : 24), 'too few mirrored cases');
  assert.ok(r.cases.some(c => c.lod === 1), 'no coarse case');
  // The bake's own voxels of a child wider than a chunk, a mirror among them.
  const wide = r.cases.filter(c => c.chunks > 1);
  assert.ok(wide.length >= 2 && wide.every(c => c.lod === 0 && c.words > 500) && wide.some(c => c.mirrored), `the cases of more than one chunk: ${JSON.stringify(wide.map(c => [c.turn, c.lod, c.chunks, c.words, c.mirrored]))}`);
  // The detail, on the block: by the page's own plan and clock.
  const d = r.detail, at = x => x && { lod: x.lod, making: x.making };
  assert.equal(d.glError, 0);
  assert.deepEqual([at(d.first), at(d.second), d.started], [{ lod: 2, making: null }, { lod: 2, making: null }, [2]], 'a box just opened should draw the coarse lod and start nothing finer');
  assert.deepEqual(d.seen, [2, 1, 0], 'still, it should sharpen a lod at a time to the bake\'s voxels');
  assert.deepEqual([at(d.last), at(d.after), d.last.rest, d.last.fine, d.last.held], [{ lod: 0, making: null }, { lod: 0, making: null }, 0, 0, false], 'at rest it should stay at the bake\'s lod, making nothing');
  for (const l of d.lods){
    assert.ok(l.done && l.cubes === l.want && l.cubes > 0, `lod ${l.lod}'s cubes aren't those of every chunk of its grid: ${JSON.stringify(l)}`);
    assert.ok(l.made >= l.showing && l.made <= l.grid, `lod ${l.lod}: ${l.made} chunks made, ${l.showing} show something, of ${l.grid}`);
  }
  assert.ok(d.lods[2].made < d.lods[2].grid, 'the block\'s buried chunk was made: the walk skips nothing');
  assert.ok(d.lods[2].cubes > d.budget && d.lods[1].cubes <= d.budget, `the block should straddle the moving budget: ${JSON.stringify(d.lods.map(l => l.cubes))} about ${d.budget}`);
  assert.deepEqual([at(d.moved), at(d.held), at(d.flown)], [{ lod: 1, making: null }, { lod: 1, making: null }, { lod: 1, making: null }], 'moved, with a handle held, or with the camera turned, it should draw the finest lod under the moving budget and make nothing');
  assert.deepEqual(at(d.rested), { lod: 0, making: null }, 'with the handle let go and the box still, the bake\'s lod again');
  assert.deepEqual(d.keys, [{ k: -1, detail: 1, lod: 1 }, { k: -1, detail: 0, lod: 2 }, { k: -1, detail: 0, lod: 2 }, { k: 1, detail: 1, lod: 1 }, { k: 1, detail: 'all', lod: 0 }], 'the detail keys');
  assert.ok(r.drawn && r.drawn.cubes > 0, 'a real frame with the box open drew no preview');
  assert.deepEqual(r.off, { info: null, lit: 0 }, 'P off still draws');
  assert.ok(r.ghost.aim && r.ghost.info?.cubes > 0, 'the ghost before a click has no preview');
}
test('previewSelftest: the child in the box is the cast of it turned, solid in front, faint behind, its words', { skip, timeout: 300000 }, async t => {
  consoleErrors.length = 0;
  await open(HILLS.query, HILLS.ready);
  const r = await browser.session.evaluate('previewSelftest()', { timeout: 300000 });
  const tot = k => r.cases.reduce((a, c) => a + c[k], 0);
  t.diagnostic(JSON.stringify({ ms: r.ms, cases: r.cases.length, covered: tot('covered'), front: tot('front'), behind: tot('behind'), level: tot('level'), edge: tot('edge'), words: tot('words'), drawn: r.drawn }));
  holdPreview(r);
  assert.deepEqual(consoleErrors, []);
});

const PREVIEW_MUTANTS = [
  ['a mirror drawn inside out', 'gl.frontFace(map.mirrored ? gl.CW : gl.CCW);', 'gl.frontFace(gl.CCW);'],
  ['the turn transposed', 'PREVIEW_TURN[3 * c + r] = map.M[3 * r + c];', 'PREVIEW_TURN[3 * r + c] = map.M[3 * r + c];'],
  ['half a voxel off', 'map.shift[1] - e[1], map.shift[2] - e[2]);', 'map.shift[1] - e[1] + 0.5, map.shift[2] - e[2]);'],
  ['everything in front', 'bool front = t <= rasterTMax(', 'bool front = 0.0 <= rasterTMax('],
  ['nothing faint', 'outColor.a = front ? 1.0 : uBehind;', 'outColor.a = 1.0;'],
  ['the adaptive rule', "{ lodRule: 'any', counts: ctx.counts, colour: ctx.colour }", "{ lodRule: 'adaptive', counts: ctx.counts, colour: ctx.colour }"],
  ['no words', 'if (part.attrs){ all.set(part.attrs, n + at); g.attr = true; }', ';'],
  ['every chunk drawn where the first is', '64.0 * vec3(float(aChunk & 1023u)', '0.0 * vec3(float(aChunk & 1023u)'],
  ['a chunk\'s y and z swapped', 'where: (cx | cy << 10 | cz << 20) >>> 0', 'where: (cx | cz << 10 | cy << 20) >>> 0'],
  ['a full chunk on the world\'s edge skipped', 'full(level, x, y, z) && full(level, x - 1, y, z) && full(level, x + 1, y, z)', 'full(level, x, y, z) && full(level, x + 1, y, z)'],
  ['it never rests', 'moving: now - edit.previewMoved < PREVIEW_REST_MS, have', 'moving: true, have'],
  ['it never moves', 'moving: now - edit.previewMoved < PREVIEW_REST_MS, have', 'moving: false, have'],
  ['a held handle is at rest', '|| p.world !== edit.previewOf || edit.press?.grab){', '|| p.world !== edit.previewOf){'],
  ['a turning camera is at rest', 'key = `${p.at}|${p.turn}|${p.scale}|${cam.eye}|${cam.yaw}|${cam.pitch}`', 'key = `${p.at}|${p.turn}|${p.scale}|${cam.eye}|${cam.pitch}`'],
  ['a near plane in the child', 'Math.max(0.05, 0.5 * Math.sqrt(dn))', 'Math.max(0.05, 1.3 * Math.sqrt(dn))'],
];
test('previewSelftest catches every mutant of the preview\'s wiring', { skip, timeout: 900000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of PREVIEW_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-preview-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      await s.send('Page.navigate', { url: `${server.origin}/${file}?${HILLS.query}` });
      await s.waitFor(`!!window.__stream && !!window.previewSelftest && ${HILLS.ready}`, { timeout: 120000, label: `mutant ${name} to boot` });
      const r = await s.evaluate('previewSelftest({ quick: true })', { timeout: 300000 });
      let caught = null;
      try { holdPreview(r, { quick: true }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});
