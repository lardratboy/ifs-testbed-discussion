/* stream-viewer.html with real module workers on a real (software) GPU
   (docs/stream-plan.md, "What gets built" 10).

   The page carries its own checker, streamSelftest(): it flies the real
   streamer, pool and workers over a testbed row (converge, fly, stop),
   repeats the flight under §6's tiny cache, then switches to a shape with
   jobs still in flight. Every frame is held to the invariants that
   stream-core.test.js holds in Node (no overlap, nothing drawn that isn't
   resident, upload budget, eviction only of unprotected chunks, no holes
   once the top chunk is in), and every phase must end converged and draw
   something. The decisions themselves are tested in Node; this is the
   check that the threads, the buffers and the shader agree with them.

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
  await s.waitFor(`!!window.__stream`, { timeout: 60000, label: 'the stream viewer to boot' });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

test('the viewer boots: rows load from sol-v4, workers start, the cut streams in', { skip }, async t => {
  await browser.session.waitFor(`window.__stream && window.__stream.mode === 'workers' && window.__stream.resident > 0`,
                                { timeout: 60000, label: 'workers to deliver a chunk' });
  const v = await browser.session.evaluate('window.__stream');
  t.diagnostic(JSON.stringify({ world: v.world, cut: v.cut, resident: v.resident, mode: v.mode }));
  assert.equal(v.world.id, 'row:146');
  assert.equal(v.world.D, 12);
  assert.deepEqual(consoleErrors, []);
});

/* A fake pad in place of navigator.getGamepads (headless Chrome has none):
   the page polls it once a frame, so swapping the function is a pad being
   moved. pad-core.test.js holds the mapping; this is the check that the
   page reads it, moves and turns the eye, takes RB's press once, and saves
   the view when the pad comes to rest.

   Waits count the page's polls, not milliseconds: under SwiftShader a frame
   right after boot took 400 ms, and a 1.5 s sleep saw no frame read the
   pad at all. __stream is refreshed with the HUD, every 6th frame. */
test('a gamepad flies the camera', { skip, timeout: 120000 }, async () => {
  const s = browser.session;
  const setPad = (axes, on = {}) => s.evaluate(`(() => {
    const on = ${JSON.stringify(on)}, p = { id: 'fake pad', mapping: 'standard', connected: true, axes: ${JSON.stringify(axes)},
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!on[i], value: on[i] ? 1 : 0 })) };
    window.__padPolls = 0; navigator.getGamepads = () => (window.__padPolls++, [p]); return true; })()`);
  const polls = (n, label) => s.waitFor(`window.__padPolls >= ${n}`, { timeout: 30000, label });
  const fresh = label => s.waitFor(`window.__stream.eye.map(Math.round).join(',') === new URLSearchParams(location.search).get('eye')`,
                                   { timeout: 30000, label });
  const url = async () => Object.fromEntries(new URLSearchParams(await s.evaluate('location.search')));
  const e0 = await s.evaluate('window.__stream.eye');
  await setPad([0, -1, 0, 0], { 5: 1 });                 // left stick pushed away, RB held
  await polls(8, 'frames with the stick pushed');
  await s.waitFor(`/pad fake pad/.test(document.getElementById('hud').textContent)`, { timeout: 30000, label: 'the HUD to show the pad' });
  assert.match(await s.evaluate(`document.getElementById('hud').textContent`), /speed ×2\.0 +pad fake pad/);   // one press, not one a frame
  await setPad([0, 0, 0, 0]); await polls(2, 'a frame at rest'); await fresh('__stream to catch up');
  const a = await url(), e1 = await s.evaluate('window.__stream.eye');
  assert.ok(Math.hypot(...e1.map((v, i) => v - e0[i])) > 1, `the eye moved: ${e0} → ${e1}`);
  assert.equal(a.eye, e1.map(v => Math.round(v)).join(','), 'the view was saved at rest');
  await setPad([0, 0, 1, 0]); await polls(4, 'frames with the right stick over');   // turn right, stay put
  await setPad([0, 0, 0, 0]); await polls(2, 'a frame at rest');
  const b = await url();
  assert.ok(+b.yaw < +a.yaw, `turned right: yaw ${a.yaw} → ${b.yaw}`);
  assert.equal(b.eye, a.eye);
  await s.evaluate(`(() => { navigator.getGamepads = () => []; return true; })()`);
  assert.deepEqual(consoleErrors, []);
});

test('streamSelftest: flights, the tiny cache and a world switch keep every invariant', { skip, timeout: 600000 }, async t => {
  const r = await browser.session.evaluate('streamSelftest()', { timeout: 600000 });
  for (const p of r.phases) t.diagnostic(`${p.phase}: ${p.frames} frames, converged ${p.converged}, resident ${p.resident}, ` +
                                         `drawn ${p.drawn}, max lods up ${p.maxUp}, lit ${p.lit}`);
  t.diagnostic(`${r.frames} frames, ${r.completed} jobs (${r.mode}), ${r.discarded} discarded, ${r.ms} ms; ` +
               `tiny cache kept ${r.tinyResident} of ${r.tinyProtected} protected`);
  assert.deepEqual(r.violations, []);
  for (const p of r.phases){
    if (!/flight/.test(p.phase)) assert.ok(p.converged, `${p.phase} didn't converge`);
    // The empty world is the one frame meant to be blank.
    if (p.phase === 'switch to empty') assert.equal(p.lit, 0, 'an empty world drew something');
    else assert.ok(p.lit > 500, `${p.phase}: the frame drew almost nothing (${p.lit} pixels)`);
  }
  assert.ok(r.tinyResident <= r.tinyProtected, 'the tiny cache kept an unprotected chunk');
  // The scatter world (docs/scatter-plan.md) built in its own workers, and
  // the same world Node builds (scatter-core.test.js): 16 specimens at D = 9.
  t.diagnostic(`scatter: ${JSON.stringify(r.scatter)}`);
  assert.equal(r.scatter.specimens, 16);
  assert.equal(r.scatter.voxels, 1343365, 'not the voxels Node builds (buildScatter, D = 9, seed 1)');
  // Pruned since 2026-11-03 (31,157 nodes before): the assembler worker's
  // prune, the same count as buildScatter's pruneWorld.
  assert.equal(r.scatter.nodes, 31748, 'not the nodes Node builds (buildScatter, pruned)');
  assert.ok(r.scatter.threads > 0 && !r.scatter.fellBack, `the scatter world was built on the main thread: ${r.scatter.fellBack}`);
  assert.ok(r.phases.some(p => p.phase === 'switch to scatter'), 'no scatter phase');
  // The math world (docs/math-world.md) built in the same workers, and the
  // world Node builds (math-core.test.js's PIN_D9): 4 objects at D = 9. Then
  // recoloured from its panel: the same build, the colour alone new.
  t.diagnostic(`math: ${JSON.stringify(r.math)}`);
  assert.equal(r.math.objects, 4);
  assert.deepEqual([r.math.voxels, r.math.nodes], [1284573, 17252], 'not the world Node builds (buildMath, D = 9, seed 1)');
  assert.ok(r.math.threads > 0 && !r.math.fellBack, `the math world was built on the main thread: ${r.math.fellBack}`);
  assert.ok(r.math.ctlShown && /4 objects of 4 shapes/.test(r.math.said), `the math panel: ${r.math.said}`);
  assert.equal(r.math.url, '1,32,128', 'the link holds ?math=');
  assert.deepEqual(r.math.recolour, { reused: true, sameRoot: true, sameStore: true, repeat: 2 });
  assert.ok(r.phases.some(p => p.phase === 'math recoloured'), 'no recolour phase');
  // The lattice world (docs/lattice3d-plan.md): a build at R = 64 asked
  // for and superseded before it landed, then R = 11 built in workers and
  // equal to Node's (lattice-core.test.js builds it the same way).
  t.diagnostic(`lattice: ${JSON.stringify(r.lattice)}`);
  assert.equal(r.lattice.firstLanded, false, 'the superseded lattice build installed');
  assert.equal(r.lattice.secondLanded, true);
  assert.equal(r.lattice.param, '11,6,5,4,3,1,random,0');
  assert.equal(r.lattice.voxels, 24412, 'not the voxels Node builds (buildLattice, R = 11, 6×5×4, turned)');
  // Pruned (dag-core's prune): only the nodes the root reaches, which the
  // voxels decide, so it doesn't depend on how the build was split.
  assert.equal(r.lattice.nodes, 3184);
  assert.ok(r.lattice.threads > 0 && !r.lattice.fellBack, `the lattice was built on the main thread: ${r.lattice.fellBack}`);
  assert.ok(r.lattice.toastHidden, 'the build toast stayed up');
  // The kit world (docs/kit-plan.md): the page's D = 10 kit equal to
  // Node's (buildKit, kitDesc({ D: 10 }), pruned), and its colour words
  // made in the workers from the descriptor alone.
  t.diagnostic(`kit: ${JSON.stringify(r.kit)}`);
  assert.equal(r.kit.param, '10,8.6,4,1,2');
  assert.equal(r.kit.voxels, 76250785, 'not the voxels Node builds (buildKit, D = 10)');
  assert.equal(r.kit.nodes, 3092, 'not the nodes Node builds (buildKit, D = 10, pruned)');
  assert.equal(r.kit.classes, 290, 'not the Oh classes Node finds (createClasses, OH48)');
  assert.ok(r.kit.words > 0, 'the kit streamed without colour words');
  // Built in workers since kit-findings §5: the assembler composes, the main thread never does.
  assert.ok(!r.kit.fellBack, `the kit was built on the main thread: ${r.kit.fellBack}`);
  // The seed control (setSeed): the same kit at seed 2, a different world
  // equal to Node's buildKit(kitDesc({ D: 10, seed: 2 })), with the world
  // id, the dropdown, the seed box and the permalink all following it.
  t.diagnostic(`kit seed: ${JSON.stringify(r.kitSeed)}`);
  assert.equal(r.kitSeed.world, 'kit:2');
  assert.equal(r.kitSeed.select, 'kit:2', 'the world dropdown lost the seeded kit');
  assert.equal(r.kitSeed.input, '2');
  assert.ok(r.kitSeed.shown, 'the seed control is hidden on a seeded world');
  assert.equal(r.kitSeed.seed, 2);
  assert.equal(r.kitSeed.param, '10,8.6,4,1,2', 'a new seed changed the kit\'s other knobs');
  assert.equal(r.kitSeed.url, 'kit:2', 'the permalink kept the old seed');
  // Seed 2 places seed 1's ornament library (ORNAMENT_SEED), since kit-findings §5's answers.
  assert.equal(r.kitSeed.voxels, 53302423, 'not the voxels Node builds (buildKit, D = 10, seed 2)');
  assert.equal(r.kitSeed.nodes, 3430, 'not the nodes Node builds (buildKit, D = 10, seed 2, pruned)');
  // The library was kept from seed 1's build: a new seed builds no ornaments.
  assert.ok(!r.kitSeed.fellBack, `the seed-2 kit was built on the main thread: ${r.kitSeed.fellBack}`);
  assert.equal(r.kitSeed.builtRanges, 0, 'a new seed rebuilt ornaments it already had');
  assert.equal(r.kitSeed.keptRanges, 1);
  // Clay (docs/clay-log.md), at the deepest the menu offers: the page's worlds
  // equal to Node's (buildClay), with their colour made in the workers from
  // the descriptor. Empty has nothing to draw and mustn't trip on that.
  t.diagnostic(`clay: ${JSON.stringify(r.clay)}`);
  assert.equal(r.clay.lump.param, '20,256,ball,0');
  assert.equal(r.clay.lump.voxels, 8783848, 'not the voxels Node builds (buildClay, clayDesc())');
  assert.equal(r.clay.lump.nodes, 12985, 'not the nodes Node builds (buildClay, clayDesc())');
  assert.equal(r.clay.lump.select, 'clay', 'the world dropdown lost clay');
  assert.ok(r.clay.lump.ctlShown, 'clay\'s controls are hidden');
  assert.equal(r.clay.lump.url, '20,256,ball,0', 'the permalink lost the descriptor');
  assert.ok(r.clay.lump.words > 0, 'the clay streamed without colour words');
  assert.equal(r.clay.flat.voxels, 2 ** 46, 'flat ground isn\'t a slab 64 deep (2^20 × 2^20 × 64)');
  assert.equal(r.clay.flat.nodes, 20, 'flat ground isn\'t one node a level');
  assert.ok(r.clay.flat.words > 0, 'the ground streamed without colour words');
  assert.equal(r.clay.empty.voxels, 0);
  assert.equal(r.clay.empty.cut, 0, 'an empty world has chunks');
  assert.equal(r.clay.fromNothing.voxels, 137376, 'not a ball of side 64');
  assert.ok(r.clay.fromNothing.eyeKept, 'a lump asked for in place moved the eye');
  // The dungeon (docs/dungeon-log.md): the page's plan and DAG against Node's
  // (buildDungeon; nodes are the store's, all reachable), through the floors
  // control and the seed. A change to the tiles, the weights, the seeds or the
  // joining changes these, so regenerate them from buildDungeon.
  t.diagnostic(`dungeon: ${JSON.stringify(r.dungeon)}`);
  const dg = r.dungeon;
  assert.deepEqual([dg.first.param, dg.first.nodes, dg.first.voxels, dg.first.rooms, dg.first.stairs], ['9,3', 1210, 8656926, 82, 6], 'not the D = 9, 3-floor dungeon Node builds');
  assert.equal(dg.first.select, 'dungeon:1', 'the world dropdown lost the dungeon');
  assert.ok(dg.first.ctlShown, 'the dungeon\'s controls are hidden');
  assert.equal(dg.first.url, '9,3', 'the permalink lost the descriptor');
  assert.deepEqual(dg.first.tools, ['blocks', 'scene'], 'the dungeon should take blocks and worlds');
  assert.ok(dg.first.words > 0, 'the dungeon streamed without colour words');
  assert.deepEqual([dg.floors.param, dg.floors.nodes, dg.floors.voxels], ['9,4', 1263, 11615466], 'four floors through the control isn\'t Node\'s');
  assert.ok(dg.floors.eyeKept, 'a change of floors moved the eye');
  assert.deepEqual([dg.seed2.seed, dg.seed2.world, dg.seed2.nodes, dg.seed2.voxels], [2, 'dungeon:2', 1341, 11547792], 'seed 2 isn\'t Node\'s');
  assert.deepEqual(dg.edit, { kind: 'blocks', broke: true, changed: true, lost: 1, undone: true }, 'a block broken out of the dungeon and undone');
  // Walking (docs/dungeon-log.md §11): by real key events, held to walk-core's promises on the page's world.
  const wk = dg.walk;
  assert.ok(wk.on && wk.url === '1', 'C didn\'t start walking, or the link didn\'t say so');
  assert.deepEqual(wk.landed, { ground: true, integer: true, fell: true, eyeIsWalker: true }, 'the fall from the opening view didn\'t land flush, with the eye the walker\'s');
  // (A wall in the way slides the walker along it, so some of the second goes aside: 6.86 and 3.74 from the opening view.)
  assert.ok(wk.went > 4 && wk.went > wk.aside, `W went ${wk.went} the way the eye looks and ${wk.aside} aside`);
  assert.ok(wk.jump.rose > 3 && wk.jump.rose <= 3.25 && wk.jump.back, `space rose ${wk.jump.rose} and came back: ${wk.jump.back}`);
  assert.ok(wk.followed, 'the walker didn\'t follow an eye moved by something else');
  assert.ok(wk.holes > 0, 'the dungeon\'s secret doors aren\'t holes for the walker');
  assert.equal(wk.insideAt, null, `the walker was inside the dungeon at ${wk.insideAt}`);
  assert.ok(wk.off && wk.flyKept && wk.urlOff === null, 'C didn\'t go back to flying where the walker stood');
  // The city (docs/city-log.md): the page's plan and DAG against Node's (buildCity; every
  // node reachable), its panel, its link, both tools, colour words; then seed 2 through the
  // seed control, keeping the eye. A change to the plan, the tiles or the colour's materials
  // changes these, so regenerate them from buildCity (city-core.test.js pins seed 1's too).
  t.diagnostic(`city: ${JSON.stringify(r.city)}`);
  const ct = r.city;
  assert.deepEqual([ct.first.D, ct.first.nodes, ct.first.voxels, ct.first.buildings, ct.first.rooms], [9, 3525, 5423681, 14, 4811], 'not the D = 9 city Node builds');
  assert.equal(ct.first.select, 'city:1', 'the world dropdown lost the city');
  assert.ok(ct.first.ctlShown && ct.first.said, 'the city\'s panel is hidden or says nothing');
  assert.deepEqual([ct.first.world, ct.first.depth], ['city:1', '9'], 'the permalink lost the city');
  assert.deepEqual(ct.first.tools, ['blocks', 'scene'], 'the city should take blocks and worlds');
  assert.equal(ct.first.occlusion, 'queries', 'the city should open with occlusion queries');
  assert.ok(ct.first.words > 0, 'the city streamed without colour words');
  assert.deepEqual([ct.seed2.seed, ct.seed2.world, ct.seed2.nodes, ct.seed2.voxels, ct.seed2.buildings], [2, 'city:2', 3401, 5472702, 13], 'seed 2 isn\'t Node\'s');
  assert.ok(ct.seed2.eyeKept, 'a new seed moved the eye');
  // column parts by the workers, equal to Node's (buildCavesInParts,
  // caveDesc({ D: 10 }), pruned), opening inside the start chamber (the
  // nearest voxel is a wall, not the eye's own cell), with colour words.
  t.diagnostic(`caves: ${JSON.stringify(r.caves)}`);
  assert.equal(r.caves.voxels, 386153834, 'not the voxels Node builds (buildCavesInParts, D = 10)');
  assert.equal(r.caves.nodes, 83692, 'not the nodes Node builds (buildCavesInParts, D = 10, pruned)');
  assert.equal(r.caves.chambers, 13);
  assert.ok(r.caves.threads > 0 && !r.caves.fellBack, `the caves were built on the main thread: ${r.caves.fellBack}`);
  // (clearance: the nearest voxel's distance from the eye, by the DAG)
  assert.ok(r.caves.clear >= 4 && r.caves.clear < 64, `the start view isn't inside a chamber (clearance ${r.caves.clear})`);
  assert.ok(r.caves.words > 0, 'the caves streamed without colour words');
  // Grammars (docs/cyclicworld.md step 2): built here by the memo, held to Node's
  // buildGrammar (voxels, the nodes the root reaches, the memo's situations); the
  // depth menu even D for the quarter-size twisting frame and every D for the flake.
  t.diagnostic(`grammar: ${JSON.stringify(r.grammar)}`);
  const gf = r.grammar.frame10, gk = r.grammar.flake;
  assert.deepEqual([gf.D, gf.voxels, gf.nodes, gf.situations], [12, 481890304, 608, 756], 'not the D = 12 twisting frame Node builds');
  assert.deepEqual([gk.D, gk.voxels, gk.nodes, gk.situations], [13, 2902376448, 305, 529], 'not the D = 13 flake Node builds');
  // Past 20, even D to 38 for every grammar (findings Q16 (b)).
  const DEEP = [22, 24, 26, 28, 30, 32, 34, 36, 38];
  assert.deepEqual(gf.depths, [8, 10, 12, 14, 16, 18, 20, ...DEEP], 'the twisting frame offers odd D');
  assert.deepEqual(gk.depths, [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, ...DEEP], 'the flake\'s depths');
  // D = 38 from the menu (Q16 (b)): Node's world (buildGrammar: the voxels a float64
  // count, the nodes the root reaches, the memo's situations), streamed to rest with
  // colour, and for flying only: no edit past edit-core's 30, no walking past the actors' 22.
  const gd = r.grammar.deep;
  assert.deepEqual([gd.name, gd.D, gd.voxels, gd.nodes, gd.situations], ['frame10', 38, 3.1333044500294087e+27, 3416, 3564], 'not the D = 38 twisting frame Node builds');
  assert.deepEqual([gd.select, gd.world, gd.depth], ['grammar:frame10', 'grammar:frame10', '38'], 'the link lost the deep grammar');
  assert.match(gd.label ?? '', /^D=38 .*flying only/, 'the menu should offer D = 38 and say it\'s for flying');
  assert.ok(gd.words > 0, 'the deep grammar streamed without colour words');
  assert.deepEqual({ tools: gd.tools, edit: gd.edit, walk: gd.walk }, { tools: null, edit: false, walk: false }, `D = 38 should be for flying only: ${JSON.stringify(gd)}`);
  assert.match(gd.why ?? '', /no editing past D = 30/);
  assert.match(gd.walkNote ?? '', /no walking past D = 22/);
  // The colour at every level (findings Q18 (b)), from the grammar's panel: the same
  // world with the eye kept, the look in the descriptor and the link, colour words,
  // and back to the gradient with no look in either.
  const lv = r.grammar.levels;
  t.diagnostic(`D = 38 to rest: the gradient ${gd.ms} ms, the levels colour ${lv.ms} ms`);
  assert.deepEqual({ look: lv.look, link: lv.link, panel: lv.panel, sameRoot: lv.sameRoot, eyeKept: lv.eyeKept, D: lv.D, nodes: lv.nodes },
                   { look: 'levels', link: 'levels', panel: true, sameRoot: true, eyeKept: true, D: 38, nodes: 3416 }, `the levels colour: ${JSON.stringify(lv)}`);
  assert.match(lv.info, /every scale/);
  assert.ok(lv.words > 0, 'the levels colour streamed without colour words');
  assert.deepEqual(lv.back, { colour: { kind: 'grammar', name: 'frame10', D: 38, c: 36 }, link: null }, 'back to the gradient');
  for (const g of [gf, gk]){
    assert.equal(g.select, 'grammar:' + g.name, 'the world dropdown lost the grammar');
    assert.deepEqual([g.world, g.depth], ['grammar:' + g.name, String(g.D)], 'the permalink lost the grammar');
    assert.deepEqual(g.tools, ['scene'], 'a grammar should take worlds, as a row does');
    assert.equal(g.colour, 'grammar');
    assert.ok(g.words > 0, `${g.name} streamed without colour words`);
  }
  // A testbed row's colour at every level (docs/row-levels-log.md), from the row's
  // panel: the descriptor carries the look only when it's levels (so the gradient's
  // files and prints are what they were), the link the same; the world rebuilt with
  // the eye kept; another row keeps the look; and back.
  const rl = r.rowLevels;
  t.diagnostic(`row levels: ${JSON.stringify(rl)}`);
  assert.deepEqual({ colour: rl.fixed.colour, link: rl.fixed.link, panel: rl.fixed.panel }, { colour: { kind: 'row', D: 14 }, link: null, panel: true }, 'row 146 in the gradient');
  assert.match(rl.fixed.info, /one hue/);
  assert.deepEqual({ colour: rl.levels.colour, link: rl.levels.link, sameRoot: rl.levels.sameRoot, eyeKept: rl.levels.eyeKept },
                   { colour: { kind: 'row', D: 14, look: 'levels' }, link: 'levels', sameRoot: true, eyeKept: true }, 'row 146 in the levels colour');
  assert.match(rl.levels.info, /every scale/);
  assert.ok(rl.levels.words > 0, 'the levels colour streamed without colour words');
  assert.deepEqual({ world: rl.other.world, colour: rl.other.colour, link: rl.other.link }, { world: 'row:142', colour: { kind: 'row', D: 14, look: 'levels' }, link: 'levels' }, 'another row lost the look');
  assert.deepEqual({ colour: rl.back.colour, link: rl.back.link }, { colour: { kind: 'row', D: 14 }, link: null }, 'back to the gradient');
  assert.equal(r.mode, 'workers');
  assert.equal(r.glError, 0);
  assert.deepEqual(consoleErrors, []);
});

/* The wireframe (docs/wireframe.md). The page holds its lines to a projection of the
   records, and its count to the records; see wireSelftest. */
/* Every shape the same in Chrome as in Node (docs/math-world.md §9.1): the D = 11
   math world (100 objects, all 45 shapes) built in the page's workers, by the
   ground's column parts and one queue, must be buildMath's world in Node, row for row
   of the table (shape, R, yaw, corner, voxels) and by voxels and nodes. Chrome's Math
   and Node's differ in the last bit (atan2), and Costa's surface once put 3 voxels
   of 66,790 elsewhere in Chrome: a fit read off points near its ends, and points on
   its planes of symmetry on the box's half-cell boundaries. The D = 9 pin holds four
   shapes; this holds them all. */
test('the math world at D = 11 is Node\'s, object by object: every shape the same in Chrome', { skip, timeout: 300000 }, async () => {
  const { buildMath, mathDesc, TABLE_WORDS, MATH_SHAPES } = await import(join(REPO_ROOT, 'math-core.js'));
  const { createCounts } = await import(join(REPO_ROOT, 'dag-core.js'));
  const w = buildMath(mathDesc({ D: 11 })), node = { table: Array.from(w.table), voxels: createCounts(w.store).of(w.root), nodes: w.nodes };
  const page = await browser.session.evaluate(`(async () => {
    const B = await import('/scatter-build.js'), M = await import('/math-core.js'), { createCounts } = await import('/dag-core.js');
    const w = await B.buildScatterInWorkers(M.mathDesc({ D: 11 }), { workers: 4 });
    return { table: Array.from(w.table), voxels: createCounts(w.store).of(w.root), nodes: w.nodes, threads: w.threads, fellBack: w.fellBack ?? null };
  })()`);
  assert.ok(page.threads > 0 && !page.fellBack, `built on the main thread: ${page.fellBack}`);
  const off = [];
  for (let c = 0; c < node.table.length / TABLE_WORDS; c++){
    const a = node.table.slice(TABLE_WORDS * c, TABLE_WORDS * (c + 1)), b = page.table.slice(TABLE_WORDS * c, TABLE_WORDS * (c + 1));
    if (a.join() !== b.join()) off.push(`cell ${c} (${MATH_SHAPES[a[0]].name}): Node ${a}, Chrome ${b}`);
  }
  assert.deepEqual(off, []);
  assert.equal(new Set(Array.from({ length: node.table.length / TABLE_WORDS }, (_, c) => node.table[TABLE_WORDS * c])).size, MATH_SHAPES.length, 'every shape in the world');
  assert.deepEqual([page.voxels, page.nodes], [node.voxels, node.nodes]);
});

test('the wireframe: every line where the records say, the count, the frame unchanged', { skip, timeout: 300000 }, async t => {
  consoleErrors.length = 0;
  const s = browser.session;
  const key = async (code, modifiers = 0) => {
    await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: code, modifiers, windowsVirtualKeyCode: 0 });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: code, modifiers });
  };
  const seen = () => s.evaluate(`(() => ({ on: document.getElementById('wireToggle').classList.contains('on'), count: !document.getElementById('tris').hidden,
    url: new URLSearchParams(location.search).get('wire') }))()`);
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?world=clay&clay=12,64,block,0&workers=2&eye=2110,2110,2110&yaw=-2.356&pitch=-0.6155` });
  await s.waitFor(`window.__stream && window.__stream.world.id === 'clay'`, { timeout: 60000, label: 'the viewer to boot' });
  assert.deepEqual(await seen(), { on: false, count: false, url: null }, 'the wireframe should start off');
  await key('KeyT');
  assert.deepEqual(await seen(), { on: true, count: true, url: '1' }, 'T should turn it on');
  await key('KeyT', 2);
  assert.deepEqual(await seen(), { on: true, count: true, url: '1' }, 'ctrl-T is the browser\'s');
  await key('KeyT');
  assert.deepEqual(await seen(), { on: false, count: false, url: null }, 'T should turn it off');
  const b = await s.evaluate(`(() => { const r = document.getElementById('wireToggle').getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; })()`);
  for (const type of ['mousePressed', 'mouseReleased'])
    await s.send('Input.dispatchMouseEvent', { type, x: b[0], y: b[1], button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
  assert.deepEqual(await seen(), { on: true, count: true, url: '1' }, 'a click on the button should turn it on');

  const r = await s.evaluate('wireSelftest()');
  t.diagnostic(JSON.stringify(r));
  assert.ok(r.converged && r.rayConverged, 'the view didn\'t converge');
  assert.ok(r.raster.lit > 1000, `the wireframe drew almost nothing (${r.raster.lit})`);
  assert.ok(r.raster.edges > 1000, 'too few edges to mean anything');
  assert.equal(r.raster.stray, 0, 'lines where no front-facing shown face has an edge');
  assert.equal(r.raster.missing, 0, 'an edge with no line');
  assert.equal(r.raster.triangles, 2 * r.raster.faces, 'the count isn\'t what the records show');
  assert.match(r.raster.text, /triangles/);
  assert.equal(r.frameDiffers, 0, 'the wireframe changed the frame under it');
  assert.ok(r.wireDiffersFromSolid > 0, 'the canvas shows the solid frame');
  assert.equal(r.solidAgain, 0, 'turning it off didn\'t bring the same frame back');
  assert.equal(r.ray.instances, 0);
  assert.equal(r.ray.triangles, 0);
  assert.ok(r.ray.rayChunks > 0 && r.ray.marked > 0 && r.ray.rayTriangle, 'ray only should trace');
  assert.ok(r.ray.lit > 0, 'traced chunks drew no boxes');
  assert.match(r.ray.text, new RegExp(`traced ${r.ray.rayChunks} chunks`));

  // Seams between lods: faces only an open side shows must be counted too.
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?world=shape:sphere&depth=9&detail=1&workers=2` });
  await s.waitFor(`window.__stream && window.__stream.world.id === 'shape:sphere'`, { timeout: 60000, label: 'the sphere' });
  const c = await s.evaluate('wireSelftest({ countOnly: true })');
  t.diagnostic(JSON.stringify(c));
  assert.ok(c.converged, 'the sphere didn\'t converge');
  assert.ok(c.opens > 0, 'no chunk has an open side, so this checks nothing');
  assert.equal(c.triangles, 2 * c.faces, 'the count isn\'t what the records show under open sides');
  assert.deepEqual(consoleErrors, []);
});

/* Three faces a cube (docs/city-frame-cost.md): the raster draws each record's three
   faces that can face the eye, chosen in rasterVS, not all six. facesSelftest draws
   each view with the six-face reference program and with the page's, raster only,
   in colour and as distance, and the bytes must be the same: at the world's eye and
   at two eyes a few voxels off its surface, six headings each. The sphere at detail 1
   has open sides, so faces shown only by a seam are in it. Then FACES_MUTANTS, copies
   of the page (mutant-faces-<k>.html, gitignored, removed after), each of which must
   fail: the face facesSelftest holds, the wireframe's lines wireSelftest holds. */
const FACES_WORLDS = ['world=kit:1', 'world=city:1&depth=9', 'world=shape:sphere&depth=9&detail=1',
                      'world=clay&clay=12,64,block,0&eye=2110,2110,2110&yaw=-2.356&pitch=-0.6155'];
const facesHold = r => {
  assert.ok(r.converged, `${r.world}: a view didn't converge`);
  assert.ok(r.eyes >= 3, `${r.world}: the walk to the surface found no eye near it (${r.eyes} eyes)`);
  assert.ok(r.drawn >= r.views.length / 3, `${r.world}: only ${r.drawn} of ${r.views.length} views drew anything`);
  assert.equal(r.diff, 0, `${r.world}: three faces a cube drew ${r.diff} bytes unlike six`);
};
const WIRE_QUERY = 'world=clay&clay=12,64,block,0&eye=2110,2110,2110&yaw=-2.356&pitch=-0.6155&wire=1';
const wireHolds = r => {
  assert.ok(r.raster.lit > 1000, `the wireframe drew almost nothing (${r.raster.lit})`);
  assert.equal(r.raster.stray, 0, 'lines where no front-facing shown face has an edge');
  assert.equal(r.raster.missing, 0, 'an edge with no line');
};
test('three faces a cube: the frame six faces draw, byte for byte', { skip, timeout: 300000 }, async t => {
  consoleErrors.length = 0;
  const s = browser.session;
  for (const q of FACES_WORLDS){
    await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?${q}&workers=2` });
    await s.waitFor(`!!window.__stream?.world && !!window.facesSelftest`, { timeout: 120000, label: q });
    const r = await s.evaluate('facesSelftest()');
    t.diagnostic(JSON.stringify({ world: r.world, eyes: r.eyes, views: r.views.length, drawn: r.drawn, diff: r.diff, cubes: Math.max(...r.views.map(v => v.cubes)) }));
    facesHold(r);
  }
  assert.deepEqual(consoleErrors, []);
});
const FACES_MUTANTS = [
  ['the far side', 'uint face = ALL_SIX ? k : 2u * k + (c[k] < 0.0 ? 0u : 1u)', 'uint face = ALL_SIX ? k : 2u * k + (c[k] < 0.0 ? 1u : 0u)', 'faces'],
  ['one axis decides', 'uint face = ALL_SIX ? k : 2u * k + (c[k] < 0.0', 'uint face = ALL_SIX ? k : 2u * k + (c[0] < 0.0', 'faces'],
  ['two faces', 'const RASTER_DRAW = { prog, U, tris: 18 };', 'const RASTER_DRAW = { prog, U, tris: 12 };', 'faces'],
  ['the wire\'s two faces', 'gl.drawElementsInstanced(gl.LINES, CUBE_LINES / 2,', 'gl.drawElementsInstanced(gl.LINES, CUBE_LINES / 3,', 'wire'],
];
// Not a mutant: the wire's six (all 60 lines). Vertex ids past 11 index past the three-face
// shader's arrays, which GLSL leaves undefined; ANGLE clamps, and the lines landed on lines
// already drawn, so wireSelftest saw the same picture.
test('the faces test catches every mutant of the page', { skip, timeout: 900000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to, check]] of FACES_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-faces-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      let caught = null;
      try {
        for (const q of check === 'wire' ? [WIRE_QUERY] : FACES_WORLDS.slice(0, 2)){
          await s.send('Page.navigate', { url: `${server.origin}/${file}?${q}&workers=2` });
          await s.waitFor(`!!window.__stream?.world && !!window.facesSelftest`, { timeout: 120000, label: `mutant ${name} to boot` });
          if (check === 'wire') wireHolds(await s.evaluate('wireSelftest()'));
          else facesHold(await s.evaluate('facesSelftest()'));
        }
      } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});

/* Many worlds in the pool and the workers (docs/universe-plan.md step 2):
   poolSelftest() flies a universe of the kit, the city and the flat ground with
   real workers, one killed part way, and holds every entry at rest to its own
   world's main-thread runner, word for word; then the main-thread pool, then a
   plain world and the universe again on the same workers. Nothing is drawn: the
   page draws a universe in step 3. Then mutants of stream-pool.js and
   chunk-worker.js, each a copy beside them (`mutant-pool-<k>.js`, whose worker
   is `mutant-worker-<k>.js` when the worker is the mutant), imported by the
   selftest in place of the pool. */
const poolHolds = r => {
  assert.deepEqual(r.errors, [], 'poolSelftest: ' + r.errors.join('; '));
  assert.ok(r.ok);
  assert.equal(r.mode, 'workers');
  assert.ok(r.workers.killedAt >= 0 && r.workers.restarted.after > 0, 'a worker killed, restarted, and working');
  for (const k of ['workers', 'compat', 'plain', 'again']){
    assert.ok(r[k].converged, `${k}: converged`);
    assert.ok(r[k].entries > 0 && r[k].bad === 0, `${k}: ${r[k].bad} of ${r[k].entries} entries not their world's bytes`);
  }
  assert.ok(r.workers.drawn > r.workers.distinct, 'copies share chunks');
  assert.ok(r.tailRefused);
};
// [name, file, text, replacement]: each text must occur exactly once in its file.
const POOL_MUTANTS = [
  ['one snapshot posted', 'stream-pool.js', 'for (const [id, snap] of snaps) slot.worker.postMessage', 'for (const [id, snap] of [...snaps].slice(0, 1)) slot.worker.postMessage'],
  ['the job names no world', 'stream-pool.js', 'id: job.world ?? null, lod: job.lod,', 'id: null, lod: job.lod,'],
  ['a restarted worker gets no snapshots', 'stream-pool.js', "this.mode = 'workers';\n          this._sendWorld(slot);", "this.mode = 'workers';\n          if (!this.world?.snaps) this._sendWorld(slot);"],
  ['the main thread runs the first world', 'stream-pool.js', 'const snap = snaps.get(job.world);', 'const snap = snaps.values().next().value;'],
  ['the main thread keeps one runner', 'stream-pool.js', 'let r = this.runners.get(job.world);', 'let r = this.runners.values().next().value;'],
  ['the worker keeps one world', 'chunk-worker.js', 'runners.set(data.id ?? null, runner);', 'runners.set(null, runner);'],
  ['the worker runs the first world', 'chunk-worker.js', 'const runner = runners.get(data.id ?? null);', 'const runner = runners.values().next().value;'],
];
test('many worlds in the pool: real workers, one killed, every entry its world\'s bytes', { skip, timeout: 300000 }, async t => {
  const e0 = consoleErrors.length, r = await browser.session.evaluate('poolSelftest()');
  t.diagnostic(JSON.stringify({ worlds: r.worlds, instances: r.instances, ms: r.ms,
    runs: ['workers', 'compat', 'plain', 'again'].map(k => r[k] && { k, frames: r[k].frames, entries: r[k].entries, drawn: r[k].drawn, distinct: r[k].distinct, failed: r[k].failed }) }));
  poolHolds(r);
  assert.deepEqual(consoleErrors.slice(e0), []);
});
test('the pool test catches every mutant of stream-pool.js and chunk-worker.js', { skip, timeout: 900000 }, async t => {
  const src = { 'stream-pool.js': readFileSync(join(REPO_ROOT, 'stream-pool.js'), 'utf8'), 'chunk-worker.js': readFileSync(join(REPO_ROOT, 'chunk-worker.js'), 'utf8') };
  const workerAt = "new URL('./chunk-worker.js', import.meta.url)";
  assert.equal(src['stream-pool.js'].split(workerAt).length, 2, 'the pool names its worker once');
  for (const [k, [name, file, from, to]] of POOL_MUTANTS.entries()){
    assert.equal(src[file].split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${file}`);
    const pool = `mutant-pool-${k}.js`, worker = `mutant-worker-${k}.js`;
    let poolText = file === 'stream-pool.js' ? src[file].replace(from, to) : src['stream-pool.js'];
    if (file === 'chunk-worker.js'){
      poolText = poolText.replace(workerAt, `new URL('./${worker}', import.meta.url)`);
      writeFileSync(join(REPO_ROOT, worker), src[file].replace(from, to));
    }
    writeFileSync(join(REPO_ROOT, pool), poolText);
    try {
      const r = await browser.session.evaluate(`poolSelftest({ pool: './${pool}', bail: true, frames: 90 })`);
      let caught = null;
      try { poolHolds(r); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, pool), { force: true }); rmSync(join(REPO_ROOT, worker), { force: true }); }
  }
});

/* Actors (docs/actors-log.md steps 2 and 3): fliers ticked on the page by
   actor-core.js, drawn as specimen bodies (body-core.js) into the raster target.
   With none the frame is the one before any were made, byte for byte, both
   paths; with them some are drawn; no box at rest in rock on any tick; the leash
   holds them near the eye; a population the core ticks alone gives the page's
   bytes; a lopsided body in all 24 turns lands where a CPU cast of rotateOcc
   says; a flier under a block and one sealed in a room are rescued; (step 4)
   explorers, vehicles and a mix the same way, and every quarter-turn pose where
   rotateOcc puts it. Then ?actors=100 and ?kinds=mixed from a link. */
const actorsHold = r => {
  for (const [path, p] of Object.entries(r.paths)){
    assert.ok(p.converged, `${path}: the view didn't converge`);
    assert.equal(p.differsAfter, 0, `${path}: the frame without actors isn't the one before them`);
    assert.ok(p.drawn > 0 && p.differsWith > 0, `${path}: no actor was drawn (${p.drawn} in view, ${p.differsWith} pixels)`);
    assert.ok(p.alive >= 90, `${path}: only ${p.alive} of 100 spawned`);
    assert.equal(p.rock, 0, `${path}: an actor at rest in rock`);
    assert.equal(p.wrongRoot, 0, `${path}: actors moved in another root's world`);
  }
  assert.ok(r.twin, 'the page\'s actors aren\'t the core\'s bytes');
  assert.ok(r.leash.near >= 0.9 * r.leash.alive, `the leash: only ${r.leash.near} of ${r.leash.alive} near the eye`);
  assert.ok(Math.abs(r.nearFlier.dist - r.nearFlier.want) < 0.05, `a flier 8 voxels ahead isn't what the centre shows (${JSON.stringify(r.nearFlier)})`);
  const T = r.turns;
  assert.equal(T.turns, 24);
  assert.equal(T.bad, 0, `a turned body isn't where rotateOcc puts it: ${JSON.stringify(T.first)}`);
  assert.ok(T.covered > 24 * 40 && T.edge < 0.2 * T.covered, `the turns' probe proves little (${JSON.stringify(T)})`);
  // Poses (actors-log step 4): every quarter-turn pose a turn rotateOcc draws.
  const Q = r.poses;
  assert.equal(Q.noTurn, 0, 'a quarter-turn pose on a turn wasn\'t a turn');
  assert.equal(Q.poses, 28);
  assert.equal(Q.bad, 0, `a posed body isn't where rotateOcc puts it: ${JSON.stringify(Q.first)}`);
  assert.ok(Q.covered > 28 * 40 && Q.edge < 0.2 * Q.covered, `the poses' probe proves little (${JSON.stringify(Q)})`);
  // Kinds: explorers, vehicles and a mixed crowd, each clear of rock, mostly on something, leaving the frame as it was, the core's bytes.
  for (const [mode, k] of Object.entries(r.kinds)){
    assert.equal(k.rock, 0, `${mode}: an actor at rest in rock`);
    assert.ok(k.alive >= 90, `${mode}: only ${k.alive} of 100 spawned`);
    assert.equal(k.differsAfter, 0, `${mode}: the frame without them isn't the one before them`);
    assert.ok(k.drawn > 0 && k.differsWith > 0, `${mode}: none drawn`);
    // The most on something at once. The block floats, and a vehicle drives off its edge in a few seconds (63 of 100 at most on the old block of 64; 100 on the 256, 2026-11-21), so its bar is lower.
    for (const kind of [1, 2]) if (k.byKind[kind]) assert.ok(k.placed[kind] >= (kind === 1 ? 0.6 : 0.4) * k.byKind[kind], `${mode}: only ${k.placed[kind]} of ${k.byKind[kind]} ${kind === 1 ? 'explorers on a surface' : 'vehicles on the ground'}`);
    assert.ok(k.twin, `${mode}: the page's actors aren't the core's bytes`);
    const want = { explorers: [0, k.alive, 0], vehicles: [0, 0, k.alive] }[mode];
    if (want) assert.deepEqual(k.byKind, want, `${mode}: the kinds are ${k.byKind}`);
    else assert.ok(k.byKind.every(c => c >= 30), `${mode}: the kinds are ${k.byKind}`);
    assert.ok(k.posed > 20 && k.posedNear >= 0.8 * k.posed, `${mode}: only ${k.posedNear} of ${k.posed} drawn in their kind's pose`);
  }
  assert.equal(Object.keys(r.kinds).join(), 'explorers,vehicles,mixed');
  const P = r.trapped;
  assert.ok(P.ran && P.clearBefore && P.placedOver && P.shell === 26, `the trap probe didn't set up (${JSON.stringify(P)})`);
  assert.ok(P.rescued >= 2, `only ${P.rescued} rescued`);
  for (const [i, a] of P.after.entries()) assert.ok(a.alive && a.trap === null, `flier ${i} after the rescue: ${JSON.stringify(a)}`);
  assert.ok(P.outOfRoom && P.undone, `the sealed flier is still in its room, or the blocks weren't undone (${JSON.stringify(P)})`);
  assert.equal(r.glError, 0);
};
/* The actors' world: a floating block of 256 in clay at D = 12, the eye 24 over its
   top corner on the diagonal, looking at it. 256 so the ground kinds have something
   under most of the leash's box (LEASH 96 since 2026-11-21: a block of 64, the old
   fixture, was under a ninth of it, and most explorers spawned over nothing and fell). */
const ACTOR_QUERY = 'world=clay&clay=12,256,block,0&workers=2&eye=2200,2200,2200&yaw=-2.356&pitch=-0.6155';
test('actors: the frame without them unchanged, drawn with them, leashed, the core\'s bytes', { skip, timeout: 300000 }, async t => {
  consoleErrors.length = 0;
  const s = browser.session;
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?${ACTOR_QUERY}` });
  await s.waitFor(`window.__stream && window.__stream.world.id === 'clay'`, { timeout: 60000, label: 'the viewer to boot' });
  const r = await s.evaluate('actorSelftest()');
  t.diagnostic(JSON.stringify(r));
  actorsHold(r);

  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?${ACTOR_QUERY}&actors=100` });
  await s.waitFor(`window.__stream && window.__stream.world.id === 'clay' && window.__stream.actors.t > 30`, { timeout: 60000, label: 'actors from the link to tick' });
  const v = await s.evaluate(`({ a: window.__stream.actors, select: document.getElementById('actors').value, url: new URLSearchParams(location.search).get('actors') })`);
  t.diagnostic(JSON.stringify(v));
  assert.equal(v.a.n, 100); assert.ok(v.a.alive >= 90); assert.equal(v.select, '100'); assert.equal(v.url, '100');
  // And a mix from the link: ?kinds=mixed, a third of each.
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?${ACTOR_QUERY}&actors=99&kinds=mixed` });
  await s.waitFor(`window.__stream && window.__stream.world.id === 'clay' && window.__stream.actors.t > 30`, { timeout: 60000, label: 'a mix from the link to tick' });
  const m = await s.evaluate(`({ a: window.__stream.actors, select: document.getElementById('actorKinds').value })`);
  assert.equal(m.a.kinds, 'mixed'); assert.equal(m.select, 'mixed');
  assert.ok(m.a.byKind.every(c => c >= 28), `a mix from the link: ${m.a.byKind}`);
  assert.deepEqual(consoleErrors, []);
});

/* Mutants of the actors' wiring in the page (each must fail actorSelftest; its text must
   occur exactly once in the page): step 3's two, kept from a hand run, and step 4's. */
const ACTOR_MUTANTS = [
  ['a body turned untransposed', 'for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) TURN_GL[3 * c + r] = R[3 * r + c];', 'for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) TURN_GL[3 * c + r] = R[3 * c + r];'],
  ['no rescue on a new root', 'const t0 = performance.now(), changed = diffBox(W.store, was.root, root, W.D);', 'const t0 = performance.now(), changed = null;'],
  ['a pose transposed', 'TURN_GL[3 * col + r] = Q[3 * r] * R[col] + Q[3 * r + 1] * R[3 + col] + Q[3 * r + 2] * R[6 + col];', 'TURN_GL[3 * col + r] = Q[r] * R[col] + Q[3 + r] * R[3 + col] + Q[6 + r] * R[6 + col];'],
  ['no pose drawn', 'if (A.kind[i] === KIND.flier || !actors.poses){', 'if (true){'],
  ['the pose about the corner', 'c = [0, 1, 2].map(a => A.size[3 * i + a] / 2)', 'c = [0, 0, 0]'],
  ['the pose never eased', 'q.set(actors.posed[i] ? slerp(q, want, k) : want);', 'q.set(actors.posed[i] ? q : want);'],
  ['every slot a flier', "const kindOfSlot = i => actors.kinds === 'mixed' ? i % 3 : ACTOR_MODES.indexOf(actors.kinds);", 'const kindOfSlot = i => 0;'],
  ['a mix of two', "const kindOfSlot = i => actors.kinds === 'mixed' ? i % 3 : ACTOR_MODES.indexOf(actors.kinds);", "const kindOfSlot = i => actors.kinds === 'mixed' ? i % 2 : ACTOR_MODES.indexOf(actors.kinds);"],
];
test('the actors test catches every mutant of the page', { skip, timeout: 1800000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of ACTOR_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-actors-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      let caught = null;
      try {
        await s.send('Page.navigate', { url: `${server.origin}/${file}?${ACTOR_QUERY}` });
        await s.waitFor(`window.__stream && window.__stream.world.id === 'clay'`, { timeout: 60000, label: `mutant ${name} to boot` });
        actorsHold(await s.evaluate('actorSelftest()'));
      } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});

/* The HUD button (docs/hud-toggle.md): real keys and a real click, because the trap
   is input. A click on the button must land on it, and leave the keys flying. */
test('the HUD button: hidden by default, the button and H, the link, benches open it', { skip, timeout: 120000 }, async () => {
  consoleErrors.length = 0;
  const s = browser.session;
  const open = async q => {
    await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?world=shape:sphere&depth=6&workers=2${q}` });
    await s.waitFor(`window.__stream && window.__stream.world.id === 'shape:sphere'`, { timeout: 60000, label: 'the viewer to boot' });
  };
  const seen = () => s.evaluate(`(() => {
    const on = id => getComputedStyle(document.getElementById(id)).display !== 'none';
    return { hud: on('hud'), ctl: on('ctl'), fps: on('fps'), button: on('hudToggle'), says: document.getElementById('hudToggle').textContent,
             url: new URLSearchParams(location.search).get('hud') }; })()`);
  const key = async (code, modifiers = 0) => {
    await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: code, modifiers, windowsVirtualKeyCode: 0 });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: code, modifiers });
  };
  const box = id => s.evaluate(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; })()`);
  const overlap = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const OFF = { hud: false, ctl: false, fps: true, button: true, says: 'show HUD (H)', url: null };
  const ON = { hud: true, ctl: true, fps: false, button: true, says: 'hide HUD (H)', url: '1' };

  await open('');
  assert.deepEqual(await seen(), OFF, 'the panels should start hidden');
  // Hidden doesn't stop the numbers: __stream and the tests read them.
  assert.match(await s.evaluate(`document.getElementById('hud').textContent`), /resident/);

  // The corner counts frames, and doesn't stop at frameMs's clamp: 200 ms a frame must read
  // about 5 fps, where 1000 / frameMs would say 10.
  const reading = `parseFloat(document.getElementById('fps').textContent)`;
  await s.waitFor(`/^\\d+(\\.\\d)? fps$/.test(document.getElementById('fps').textContent)`, { timeout: 30000, label: 'an fps reading' });
  await s.evaluate(`(() => { window.__hog = true; (function hog(){ if (!__hog) return; const t = performance.now(); while (performance.now() - t < 200); requestAnimationFrame(hog); })(); return true; })()`);
  await s.waitFor(`${reading} < 6`, { timeout: 30000, label: 'the corner to read a slow page' });
  assert.ok(await s.evaluate(`${reading}`) > 0);
  await s.evaluate(`window.__hog = false`);
  const fpsBox = await box('fps'), view = await s.evaluate(`[innerWidth, innerHeight]`);
  assert.ok(view[0] - fpsBox.r === 10 && view[1] - fpsBox.b === 8, 'the fps box isn\'t in the HUD\'s corner');

  const b = await box('hudToggle');
  for (const type of ['mousePressed', 'mouseReleased'])
    await s.send('Input.dispatchMouseEvent', { type, x: (b.l + b.r) / 2, y: (b.t + b.b) / 2, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
  assert.deepEqual(await seen(), ON, 'a click on the button should show them');
  assert.notEqual(await s.evaluate(`document.activeElement.id`), 'hudToggle', 'the button kept the focus, so Space would press it again');
  const on = await box('hudToggle');
  assert.ok(!overlap(on, await box('ctl')) && !overlap(on, await box('hud')), 'the button is under a panel');

  await key('KeyH');
  assert.deepEqual(await seen(), OFF, 'H should hide them');
  await key('KeyH', 2);
  assert.deepEqual(await seen(), OFF, 'ctrl-H is the browser\'s');
  await key('KeyH');
  assert.deepEqual(await seen(), ON, 'H should show them');
  // Over the panel's own inputs, H isn't ours. (The seed box is hidden on this
  // world, and focusing a hidden input does nothing: the slider is always there.)
  await s.evaluate(`document.getElementById('detail').focus()`);
  assert.equal(await s.evaluate(`document.activeElement.id`), 'detail');
  await key('KeyH');
  assert.deepEqual(await seen(), ON, 'H on an input hid the panels');
  await s.evaluate(`document.activeElement.blur()`);

  // The link keeps it, through saveView too, and a reload honours it.
  await s.evaluate(`document.getElementById('gl').dispatchEvent(new PointerEvent('pointerup'))`);
  assert.equal((await seen()).url, '1', 'saveView dropped it');
  await open('&hud=1');
  assert.deepEqual(await seen(), ON, '?hud=1 should open with them');
  await key('KeyH');
  assert.deepEqual(await seen(), OFF);

  // A bench is read from the HUD. Its progress must be on screen, called from the console too.
  await s.evaluate(`streamBench({ modes: [] })`);
  assert.deepEqual(await seen(), ON, 'streamBench ran with the HUD hidden');
  await key('KeyH');
  await s.evaluate(`editBench({ worlds: [] })`);
  assert.deepEqual(await seen(), ON, 'editBench ran with the HUD hidden');

  assert.deepEqual(consoleErrors, []);
});

/* The locked lod (stream-core §1, LOCKED; asked for 2026-11-20): the lod rule's
   menu takes `locked`, which shows a slider of lods from 0 to the world's top. On a
   D = 9 sphere (top 3) through the page's own controls: shadow to locked keeps the
   streamer (no reload, the same revision) and converges with every leaf at the lock
   (2 by default); the slider moves it to 0 and to 3, live, the link following; any
   other rule reloads and hides it; a link with ?rule=locked&lock=1 opens locked at 1.
   Then mutants of the page's wiring. */
async function lockInput(s, { wait = 60000 } = {}){
  const open = async q => {
    await s.send('Page.navigate', { url: `${server.origin}/${s.page ?? PAGE}?world=shape:sphere&depth=9&workers=2&hud=1&eye=256,300,-260&yaw=0&pitch=-0.6${q}` });
    await s.waitFor(`window.__stream && window.__stream.world.id === 'shape:sphere' && window.__stream.resident > 0`, { timeout: 60000, label: 'the viewer to boot' });
  };
  const st = () => s.evaluate(`(() => { const v = window.__stream, q = new URLSearchParams(location.search);
    return { rule: v.state.rule, lock: v.cut.lock, lods: v.cut.lods, capped: v.cut.capped, revision: v.revision, missing: v.missing,
             shown: !document.getElementById('lockCtl').hidden, max: document.getElementById('lock').max, says: document.getElementById('lockV').textContent,
             url: [q.get('rule'), q.get('lock')] }; })()`);
  const settle = label => s.waitFor(`window.__stream.missing === 0 && window.__stream.pending === 0`, { timeout: wait, label });
  const pick = rule => s.evaluate(`(() => { const e = document.getElementById('rule'); e.value = '${rule}'; e.dispatchEvent(new Event('change')); return true; })()`);
  const slide = v => s.evaluate(`(() => { const e = document.getElementById('lock'); e.value = '${v}'; e.dispatchEvent(new Event('input')); return true; })()`);
  await open('');
  await settle('shadow to converge');
  let r = await st();
  assert.deepEqual([r.rule, r.lock, r.shown, r.url[0]], ['shadow', null, false, null], 'shadow, unlocked, no slider');
  const rev = r.revision;
  await pick('locked');
  // __stream is the HUD's copy, refreshed a few times a second: wait for it to say so.
  await s.waitFor(`window.__stream.state.rule === 'locked' && window.__stream.cut.lock === 2`, { timeout: 10000, label: 'the cut locked at 2' });
  await settle('locked at 2 to converge');
  r = await st();
  assert.deepEqual([r.rule, r.lock, r.shown, r.max, r.says, r.url], ['locked', 2, true, '3', '2', ['locked', '2']], 'locked: the slider, at 2, its top 3, the link');
  assert.equal(r.revision, rev, 'shadow to locked reloaded the world');
  assert.deepEqual([r.lods, r.capped], [[2], 0], 'every leaf at the lock');
  for (const lock of [0, 3, 1]){
    await slide(lock);
    await s.waitFor(`window.__stream.cut.lock === ${lock}`, { timeout: 10000, label: `the cut locked at ${lock}` });
    await settle(`locked at ${lock} to converge`);
    r = await st();
    assert.deepEqual([r.lock, r.lods, r.capped, r.url[1], r.says], [lock, [lock], 0, String(lock), String(lock)], `the slider at ${lock}`);
    assert.equal(r.revision, rev, `the slider at ${lock} reloaded the world`);
  }
  await pick('any');
  await s.waitFor(`window.__stream.state.rule === 'any' && window.__stream.cut.lock === null`, { timeout: 30000, label: 'the rule any' });
  await settle('any to converge');
  r = await st();
  assert.deepEqual([r.rule, r.lock, r.shown, r.url], ['any', null, false, ['any', null]], 'any: unlocked, no slider, the link');
  assert.notEqual(r.revision, rev, 'another rule for the cells must reload');
  await open('&rule=locked&lock=1');
  await settle('a locked link to converge');
  r = await st();
  assert.deepEqual([r.rule, r.lock, r.lods, r.shown, r.says], ['locked', 1, [1], true, '1'], 'a link opens locked');
}
test('the locked lod: the rule menu, its slider, live, the link', { skip, timeout: 300000 }, async () => {
  consoleErrors.length = 0;
  await lockInput(browser.session);
});
const LOCK_PAGE_MUTANTS = [
  ['the lock never reaches the cut', "lodRuleOf: lod => lod === 0 ? 'any' : cellRule(state.rule), lock: lockOf(),", "lodRuleOf: lod => lod === 0 ? 'any' : cellRule(state.rule),"],
  ['the slider moves nothing', "state.lock = +$('lock').value; showLock(); streamer.setOptions({ lock: lockOf() });", "state.lock = +$('lock').value; showLock();"],
  ['locked reloads', 'if (cellRule(state.rule) !== was) loadWorld(false); else dirty = true;', 'loadWorld(false);'],
  ['the slider never shown', "$('lockCtl').hidden = state.rule !== 'locked';", "$('lockCtl').hidden = true;"],
  ['the slider\'s top fixed', 'return Math.max(0, W.D - 6);\n}', 'return 14;\n}'],
  ['the link forgets the lock', "if (state.rule === 'locked') q.set('lock', String(state.lock)); else q.delete('lock');", "q.delete('lock');"],
];
test('the locked lod test catches every mutant of the page', { skip, timeout: 1800000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of LOCK_PAGE_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-lock-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      s.page = file;
      let caught = null;
      try { await lockInput(s, { wait: 20000 }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { s.page = null; rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});

