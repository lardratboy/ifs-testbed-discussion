/* World files through the viewer's real controls (docs/binaryoutput.md §11).

   stream-viewer.html carries fileSelftest(). It builds a kit, a scatter, a
   lattice, the caves, clay on the ground, a shape and a row, keeps each with the real button,
   saves the shelf, empties it and opens the file through the real input. Each
   world must come back with the same counts (Node's, where stream.test.js
   pins them) and draw the frame its original drew, **byte for byte**, raster
   only and ray only: that's the shape, the tables and the colour words at
   once. Then a real drop, the bytes written again from the file, bad files,
   stale colour, a name that's markup, a baked world (drawn as its shape until
   glb-colour step 5, exported with its colours), and supersession both ways.

   STREAM_PAGE picks the page (default stream-viewer.html). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { findChrome, serveStatic, launchChrome } from './harness.js';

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
  assert.match(r.allFile.name, /^worlds-7\.vdag$/);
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
    assert.equal(w.occlusion, /^(kit|caves):/.test(w.world) ? 'queries' : 'off', `${w.world}: occlusion default`);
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
  // A baked world, shape only until step 5: the plain ball's frame, its colours kept for the export.
  assert.equal(r.baked.status, 'baked', r.baked.said);
  assert.equal(r.baked.colour, null, 'a baked colour reached the snapshot before step 5');
  assert.equal(r.baked.bits, 6);
  assert.equal(r.baked.words, r.baked.wantWords);
  assert.equal(r.baked.colourMode, 3, 'no colour drawn: gamut');
  assert.equal(r.baked.plainMode, 3);
  assert.ok(r.baked.converged, 'the balls didn\'t converge');
  assert.equal(r.baked.differRaster, 0, 'the baked ball\'s raster frame isn\'t the plain ball\'s');
  assert.equal(r.baked.differRay, 0, 'the baked ball\'s ray frame isn\'t the plain ball\'s');
  assert.ok(r.baked.lit > 500, `the ball drew almost nothing (${r.baked.lit})`);
  assert.equal(r.baked.failed, 0);
  assert.ok(r.baked.note, 'the HUD didn\'t say the colour isn\'t drawn');
  assert.ok(r.baked.rewriteSame, 'exporting the baked world gave other bytes');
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
