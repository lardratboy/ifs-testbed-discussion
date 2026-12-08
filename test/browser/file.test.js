/* World files through the viewer's real controls (docs/binaryoutput.md §11).

   stream-viewer.html carries fileSelftest(). It builds a kit, a scatter, a
   lattice, the caves, clay on the ground, a dungeon, a city, a shape and a row, keeps each with the real button,
   saves the shelf, empties it and opens the file through the real input. Each
   world must come back with the same counts (Node's, where stream.test.js
   pins them) and draw the frame its original drew, **byte for byte**, raster
   only and ray only: that's the shape, the tables and the colour words at
   once. Then a real drop, the bytes written again from the file, bad files,
   stale colour, a name that's markup, baked worlds (glb-colour step 5: a
   sphere baked with the named sphere's own colours must draw its frame byte
   for byte, on workers restarted as it opens; a ball whose shell is its
   skin draws in its colours, and in gamut as its plain shape; it exports to
   the same bytes), an edited world saved (savedStep: flattened, its lod-0
   chunks the workers' word for word, the file drawing the session's lod-0
   frame byte for byte; then the file edited again, its frame at every lod a
   fresh install's of the same ops, and saved again and reopened byte for
   byte: docs/edit-saved-plan.md), and supersession both ways. Then the baked and saved
   steps again on a page with ?workers=0, so the main-thread runner gets the
   words too, and on mutant copies of the page, each of which they must catch.

   STREAM_PAGE picks the page (default stream-viewer.html). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.STREAM_PAGE || 'stream-viewer.html';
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
  await s.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 600, deviceScaleFactor: 1, mobile: false });
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?world=row:146&depth=6&workers=2` });
  await s.waitFor(`!!window.__stream && !!window.fileSelftest`, { timeout: 60000, label: 'the stream viewer to boot' });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

test('fileSelftest: worlds survive the file byte for byte, and bad files don\'t hurt', { skip, timeout: 900000 }, async t => {
  const r = await browser.session.evaluate('fileSelftest()', { timeout: 900000 });
  t.diagnostic(`${r.ms} ms, ${r.allFile.bytes} bytes for ${r.opened} worlds in ${r.allFile.name}`);
  for (const w of r.worlds) t.diagnostic(JSON.stringify(w));
  assert.equal(r.shelfDirect.differ, 0, 'a world on the shelf drew another frame');
  assert.equal(r.allFile.shelfBefore, r.worlds.length);
  // Eleven since a grammar joined (docs/cyclicworld.md step 2); ten since the math world, nine before.
  assert.match(r.allFile.name, /^worlds-11\.vdag$/);
  assert.equal(r.afterEmpty.select, r.afterEmpty.world, 'the dropdown lost the world after the shelf emptied');
  assert.ok(r.afterEmpty.removeDisabled && r.afterEmpty.exportDisabled, 'shelf buttons stayed on with an empty shelf');
  assert.equal(r.opened, r.worlds.length);
  assert.ok(r.firstShown, 'opening didn\'t show the first world');
  assert.ok(r.depthHidden, 'the depth control shows on a shelf world');
  assert.equal(r.url, 'kit:1', 'a shelf world\'s link isn\'t what it was built from');
  for (const w of r.worlds){
    assert.equal(w.voxels, w.wantVoxels, `${w.world}: voxels`);
    assert.equal(w.nodes, w.wantNodes, `${w.world}: nodes`);
    if (w.pin){ assert.equal(w.voxels, w.pin[0], `${w.world}: Node's voxels`); assert.equal(w.nodes, w.pin[1], `${w.world}: Node's nodes`); }
    assert.equal(w.colourStatus, 'same', `${w.world}: colour`);
    assert.ok(w.viewKept, `${w.world}: the view wasn't kept`);
    assert.ok(w.convergedRaster && w.convergedRay, `${w.world}: didn't converge`);
    assert.equal(w.differRaster, 0, `${w.world}: raster frame differs`);
    assert.equal(w.differRay, 0, `${w.world}: ray frame differs`);
    assert.ok(w.lit > 500, `${w.world}: the frame is nearly empty (${w.lit})`);
    assert.equal(w.failed, 0, `${w.world}: failed jobs`);
    assert.equal(w.url, w.world, `${w.world}: the link`);
    // The default that goes with the kind, from the descriptor.
    assert.equal(w.occlusion, /^(kit|caves|dungeon|city):/.test(w.world) ? 'queries' : 'off', `${w.world}: occlusion default`);
  }
  assert.equal(r.oneName, 'kit-1-d10.vdag');
  assert.ok(r.droppedShown, 'the drop didn\'t show the world');
  assert.ok(r.rewriteSame, 'a world written again from its file gave other bytes');
  assert.ok(r.textDragIgnored, 'a drag of text was taken');
  assert.ok(r.fileDragTaken && r.hintLeaves, 'the drop hint');
  for (const b of r.bad){
    assert.ok(b.panels, `${b.name}: the error was said in a hidden panel`);
    assert.ok(b.matched, `${b.name}: said "${b.said}"`);
    assert.ok(b.stayed, `${b.name}: the world or the shelf changed`);
    assert.ok(b.warned, `${b.name}: no warning shown`);
  }
  assert.ok(r.mixedOpened, `one bad file stopped a good one: ${r.mixed}`);
  assert.equal(r.bare.name, 'all-solid-d10');
  assert.equal(r.bare.voxels, 2 ** 30);
  assert.equal(r.bare.colourStatus, 'unknown');
  assert.equal(r.bare.colour, null);
  assert.ok(r.bare.converged, 'the bare file didn\'t converge');
  assert.ok(r.bare.lit > 500, `the bare file drew almost nothing (${r.bare.lit})`);
  assert.equal(r.bare.failed, 0);
  // No colour, and no mode picked: gamut, in the menu too (attribute drew it almost black).
  assert.equal(r.bare.colourMode, 3);
  assert.equal(r.bare.menu, '3');
  assert.equal(r.stale.status, 'changed');
  assert.equal(r.stale.colourMode, 8, 'a world with a colour went back to attribute');
  assert.ok(r.stale.warned, 'stale colour wasn\'t said in the HUD');
  assert.ok(r.stale.panels, 'stale colour was said in a hidden HUD');
  assert.ok(!r.stale.imgInHud && !r.stale.imgInInfo && !r.stale.pwned, 'a name from a file reached the page as markup');
  assert.ok(r.stale.option, 'the name should still show, as text');
  assert.ok(r.stale.noUrl, 'a world with no source should link nowhere');
  assert.ok(r.small.refused, r.small.said);
  bakedAsserts(r, 'workers');
  t.diagnostic(JSON.stringify({ saved: r.saved }));
  savedAsserts(r);
  assert.equal(r.fileBeatsBuild.landed, false, 'a superseded build installed');
  assert.ok(r.fileBeatsBuild.shown, 'the file should have won');
  assert.equal(r.buildBeatsFile.shown, 'shape:sphere', 'the file took the screen from a world asked for later');
  assert.equal(r.buildBeatsFile.select, 'shape:sphere');
  assert.equal(r.buildBeatsFile.added, r.worlds.length, 'the file\'s worlds should wait on the shelf');
  assert.ok(r.toastHidden, 'the toast stayed up');
  assert.equal(r.glError, 0);
  assert.equal(r.mode, 'workers');
  assert.deepEqual(consoleErrors, []);
});

/* What step 10 must say, on workers or on the main thread. */
function bakedAsserts(r, mode){
  const t = r.bakedTwin, b = r.baked;
  assert.equal(t.status, 'baked', t.said);
  assert.equal(t.colourMode, 8, 'a baked world opens in attribute mode');
  assert.equal(t.namedMode, 8);
  assert.ok(t.converged, 'the twin spheres didn\'t converge');
  assert.ok(t.lit > 500, `the sphere drew almost nothing (${t.lit})`);
  assert.equal(t.differRaster, 0, 'the baked sphere\'s raster frame isn\'t the named sphere\'s');
  assert.equal(t.differRay, 0, 'the baked sphere\'s ray frame isn\'t the named sphere\'s');
  assert.equal(t.mode, mode);
  if (mode === 'workers'){
    assert.ok(t.killed > 0 && t.restarted >= t.killed && t.live === t.killed, `workers failed ${t.killed}, restarted ${t.restarted}, live ${t.live}`);
  } else assert.equal(t.killed, 0);
  assert.equal(b.status, 'baked', b.said);
  assert.equal(b.bits, 6);
  assert.equal(b.words, b.wantWords);
  assert.equal(b.snapWords, b.wantWords, 'the snapshot doesn\'t carry the words');
  assert.equal(b.colourMode, 8, 'a baked world opens in attribute mode');
  assert.equal(b.plainMode, 3, 'a world with no colour opens in gamut');
  assert.ok(b.converged, 'the balls didn\'t converge');
  assert.ok(b.lods.includes(0) && b.lods.includes(1), `the ball should draw lods 0 and 1 (${b.lods})`);
  assert.ok(b.differRaster > 500 && b.differRay > 500, `the baked ball drew the plain ball's frame (${b.differRaster}, ${b.differRay} pixels differ)`);
  assert.equal(b.gamutRaster, 0, 'in gamut, the baked ball\'s raster frame isn\'t the plain ball\'s');
  assert.equal(b.gamutRay, 0, 'in gamut, the baked ball\'s ray frame isn\'t the plain ball\'s');
  assert.ok(b.lit > 500, `the ball drew almost nothing (${b.lit})`);
  assert.equal(b.failed, 0);
  assert.ok(b.note, 'the HUD didn\'t say the colour is baked');
  assert.ok(b.rewriteSame, 'exporting the baked world gave other bytes');
  assert.equal(r.glError, 0);
}

test('fileSelftest\'s baked worlds on the main thread (?workers=0)', { skip, timeout: 600000 }, async t => {
  const s = browser.session;
  consoleErrors = [];
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?world=row:146&depth=6&workers=0` });
  await s.waitFor(`!!window.__stream && !!window.fileSelftest`, { timeout: 60000, label: 'the stream viewer to boot without workers' });
  const r = await s.evaluate(`fileSelftest({ only: 'baked' })`, { timeout: 600000 });
  t.diagnostic(JSON.stringify({ twin: r.bakedTwin, baked: r.baked }));
  bakedAsserts(r, 'compatibility');
  assert.equal(r.mode, 'compatibility');
  assert.deepEqual(consoleErrors, []);
});

/* An edited world, saved (fileSelftest's savedStep; docs/open-questions.md §1,
   road 2): the page's flatten against the workers' own runner, the buttons, the
   download, the shelf, the refusal, and the file drawing the session's lod-0 frame. */
function savedAsserts(r){
  const s = r.saved;
  assert.ok(s.ops >= 4, `the edits didn't all land: ${s.ops} ops`);
  assert.ok(s.chunks > 0 && s.mains === s.skinVoxels, `the skin (${s.skinVoxels}) isn't the lod-0 main records (${s.mains}) of its ${s.chunks} chunks`);
  assert.equal(s.recordsDiffer, 0, 'a flattened chunk has other records than the session\'s');
  assert.equal(s.wordsDiffer, 0, 'a flattened chunk has other words than the workers drew');
  assert.equal(s.flatVoxels, s.voxels);
  assert.match(s.name, /, edited$/);
  assert.ok(s.enabled, 'export and shelf off with edits');
  assert.ok(s.busy, 'export and shelf on while a flatten runs');
  assert.ok(s.afterEnabled, 'export and shelf off after the flatten');
  assert.match(s.fileName, /-edited-d12\.vdag$/);
  assert.match(s.exportSaid, /flattened: [\d,]+ voxels that can show/);
  assert.deepEqual(s.shelf, { added: 1, status: 'baked', kind: 'baked', voxels: s.voxels, words: s.skinVoxels });
  assert.equal(s.refused.downloads, 0, 'a skin over the limit downloaded');
  assert.match(s.refused.said, /can't be saved: [\d,.]+ (thousand |million )?voxels can show/);
  assert.equal(s.status, 'baked', s.dropSaid);
  assert.equal(s.openedVoxels, s.voxels);
  // It takes edits again, with both tools (docs/edit-saved-plan.md, 2026-11-27).
  assert.deepEqual({ edit: s.edit, noEdit: s.noEdit, tools: s.tools }, { edit: true, noEdit: null, tools: ['blocks', 'scene'] }, 'the saved world should take blocks and worlds');
  assert.ok(s.converged, 'a frame never converged');
  assert.ok(s.lit > 1000, `${s.lit} pixels lit: the view missed the world`);
  assert.equal(s.differRaster, 0, 'the saved world\'s raster frame at lod 0 isn\'t the session\'s');
  assert.equal(s.differRay, 0, 'the saved world\'s ray frame at lod 0 isn\'t the session\'s');
  // g–i: edited again over chunks cached from the baked base, against a fresh install of the same ops.
  const a = s.again;
  assert.ok(a, 'the saved world was never edited again');
  assert.equal(a.ops, 5, `the second session's ops didn't all land: ${a.ops}`);
  assert.ok(a.converged && a.reinstalled, `a frame of the second session never converged, or the file didn't reinstall: ${JSON.stringify(a)}`);
  assert.ok(a.shown > 50 && a.lit > 1000, `the ops didn't show (${a.shown} pixels changed, ${a.lit} lit)`);
  assert.deepEqual({ raster: a.differRaster, ray: a.differRay, raster0: a.differRaster0, ray0: a.differRay0 }, { raster: 0, ray: 0, raster0: 0, ray0: 0 },
    'the edited saved world, its chunks cached from the base, isn\'t a fresh install of the same ops (pixels that differ: at the view\'s lods, then locked at 0)');
  assert.ok(a.runnerChunks > 10 && a.runnerDiffer === 0, `the main-thread runner against a fresh one: ${a.runnerDiffer} of ${a.runnerChunks} chunks differ`);
  const f2 = a.flat;
  assert.ok(f2.chunks > 0 && f2.mains === f2.skinVoxels && f2.recordsDiffer === 0 && f2.wordsDiffer === 0, `saved again, against the workers: ${JSON.stringify(f2)}`);
  assert.match(f2.name, /, edited, edited$/);
  assert.deepEqual({ status: a.status, voxels: a.openedVoxels, edit: a.edit }, { status: 'baked', voxels: a.flatVoxels, edit: true }, a.dropSaid);
  assert.ok(a.reopenedConverged, 'the second file\'s frame never converged');
  assert.equal(a.reopenedRaster, 0, 'the second file\'s raster frame at lod 0 isn\'t the second session\'s');
  assert.equal(a.reopenedRay, 0, 'the second file\'s ray frame at lod 0 isn\'t the second session\'s');
}
test('fileSelftest\'s saved edited world on the main thread (?workers=0)', { skip, timeout: 600000 }, async t => {
  const s = browser.session;
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?world=row:146&depth=6&workers=0` });
  await s.waitFor(`!!window.__stream && !!window.fileSelftest`, { timeout: 60000, label: 'the stream viewer to boot on the main thread' });
  const r = await s.evaluate(`fileSelftest({ only: 'saved' })`, { timeout: 600000 });
  t.diagnostic(JSON.stringify({ saved: r.saved }));
  savedAsserts(r);
});

/* The baked step bites. Each mutant is one string of the page replaced, written
   beside it (it imports its modules by relative path) as mutant-<k>.html, which
   .gitignore keeps out, and removed after. Each must fail bakedAsserts. A
   mutant whose text no longer occurs exactly once fails the test, so change it
   along with the page. */
const PAGE_MUTANTS = [
  ['the colour nulled, as before step 5', "({ root, D, colour } = file);", "({ root, D, colour } = file); if (colour?.kind === 'baked') colour = null;"],
  ['the words reversed on their way to the snapshot', "({ root, D, colour } = file);",
   "({ root, D, colour } = file); if (colour?.kind === 'baked') colour = { ...colour, words: colour.words.slice().reverse() };"],
];
/* So does the saved step: the flatten sampling the base's field without the log
   (the blocks' and drops' colours lost), the buttons left off with edits, and a
   saved world refused edits as it was before docs/edit-saved-plan.md. */
const SAVED_MUTANTS = [
  ['the save without the one log\'s colours', "const field = table.field(colourOf(w.colour,", "const field = (b => b)(colourOf(w.colour,"],
  ['export and shelf off with edits', "(!!W.file && !edited) || busy;", "edited || busy;"],
  // docs/edit-saved-plan.md: the saved world takes edits again.
  ['a saved world still refused', "  if (!e.colour) return 'a world with no colour", "  if (e.colour?.kind === 'baked') return 'a world with baked colour can\\'t take edits';\n  if (!e.colour) return 'a world with no colour"],
];
test('the saved step catches every mutant of the page', { skip, timeout: 600000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of SAVED_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-saved-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      await s.send('Page.navigate', { url: `${server.origin}/${file}?world=row:146&depth=6&workers=2` });
      await s.waitFor(`!!window.__stream && !!window.fileSelftest`, { timeout: 60000, label: `mutant ${name} to boot` });
      let caught = null;
      try { savedAsserts(await s.evaluate(`fileSelftest({ only: 'saved' })`, { timeout: 600000 })); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});

test('the baked step catches every mutant of the page', { skip, timeout: 600000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of PAGE_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      await s.send('Page.navigate', { url: `${server.origin}/${file}?world=row:146&depth=6&workers=2` });
      await s.waitFor(`!!window.__stream && !!window.fileSelftest`, { timeout: 60000, label: `mutant ${name} to boot` });
      const r = await s.evaluate(`fileSelftest({ only: 'baked' })`, { timeout: 600000 });
      let caught = null;
      try { bakedAsserts(r, 'workers'); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});
