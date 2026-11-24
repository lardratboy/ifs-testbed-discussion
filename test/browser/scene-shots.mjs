/* Screenshots and readings of worlds dropped into the kit, for docs/scene-log.md §5
   (docs/scene-plan.md step 5).
     node test/browser/scene-shots.mjs [outdir] [filter]   (default docs/images)
   It opens the knight's baked files through the page's own file input, so they sit
   on the shelf as a dropped file's worlds do, goes back to the D = 14 kit, and
   drops them through editStep('drop'), the click's own path. Each drop is aimed
   straight down at a spot, or along a view's ray for a wall. After each one it
   waits for the flip and prints what the page measured: the bake (everything the
   log did on the main thread), the store's nodes and the place memo before and
   after, the flip's chunks and bytes, and the click-to-frame time. The frames are
   the GPU's since the harness launches with --enable-gpu (TESTBED_GL=software: 40 min).

   The files are made by
     node experiments/mesh-vdag.mjs test-3d-models/armored-knight-character/source/<id>.glb --D=8,10 --name=knight --out=worlds/scene
   (worlds/ is gitignored, as the assets are). SCENE_FILES=a.vdag,b.vdag names others;
   a drop's `world` is a file's index. */
import { writeFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

const FILES = (process.env.SCENE_FILES || 'worlds/scene/knight-d8.vdag,worlds/scene/knight-d10.vdag').split(',');
for (const f of FILES) if (!existsSync(join(REPO_ROOT, f))){ console.error(`no ${f}: see this file's header for how it's made`); process.exit(1); }

/* The D = 14 kit has no open ground: picking down on a 32 grid, the only flat
   square 384 across or more is one roof 512 wide at half the world's height
   (x 1792–2336, z 12032–12528, its top at y = 8191), with ground 800 below it to
   the south and pits to the north. The knights stand there; one hangs off its
   south wall; and one stands on a bumpy roof (heights 8163–8191 under its feet).
   A drop: { world (a file's index), turn (0–3, a quarter about y each: the page takes one of the 48
   since the box, so they're mapped to 0, 41, 5, 44 below), scale
   (−2…2), grid (16 or 1), and either `down: [x, z]` (aimed straight down from
   above everything) or `ray: [eye, at]` }. A view: { eye, at }, with `edit` to
   leave edit mode on (the ghost and the bar) and `hud` for the panels. The first
   view is where the page streams from while the drops land. */
const SHOTS = JSON.parse(process.env.SCENE_SHOTS || 'null') || {
  'row': {
    drops: [
      ...[1870, 2060, 2250].map(x => ({ world: 0, down: [x, 12420] })),                 // three upright, snapped to the first
      ...[1900, 2064, 2230].map((x, i) => ({ world: 0, turn: i + 1, down: [x, 12130] })), // the other three turns
      { world: 0, ray: [[2190, 8060, 13100], [2190, 8060, 12000]] },                      // on the roof slab's south face
    ],
    views: {
      '':      { eye: [2560, 8600, 13080], at: [2050, 8230, 12300] },
      '-near': { eye: [2380, 8380, 12700], at: [2060, 8290, 12400] },
      '-top':  { eye: [2064, 9100, 12290], at: [2064, 8192, 12280] },
      '-wall': { eye: [2620, 8130, 12900], at: [2190, 8060, 12600] },
      '-aim':  { eye: [2560, 8600, 13080], at: [2064, 8192, 12280], edit: true },
    },
  },
  'scales': {
    drops: [
      { world: 0, scale: -1, down: [1850, 12440] }, { world: 0, down: [2010, 12440] }, { world: 1, scale: -2, down: [2190, 12440] },
      { world: 0, scale: 1, down: [2064, 12100] },
    ],
    views: {
      '':      { eye: [2420, 8560, 13100], at: [2040, 8330, 12300] },
      '-pair': { eye: [2110, 8330, 12760], at: [2100, 8300, 12440] },      // D = 8 at ×1 beside D = 10 at ¼
    },
  },
  'contact': {
    drops: [{ world: 0, down: [1104, 1168] }, { world: 0, grid: 1, down: [1104 + 183, 1168 + 5] }],
    views: {
      '':      { eye: [1330, 8330, 1560], at: [1190, 8270, 1168] },
      '-feet': { eye: [1230, 8215, 1400], at: [1170, 8200, 1170] },
    },
  },
};
const KIT = process.env.SCENE_KIT || 'world=kit:1&kit=14';
const out = process.argv[2] || join(REPO_ROOT, 'docs/images');
const only = process.argv[3] ? new RegExp(process.argv[3]) : null;
const chrome = findChrome();
if (!chrome){ console.error('no Chrome found'); process.exit(1); }
const server = await serveStatic(), browser = await launchChrome(chrome), s = browser.session;
s.ws.addEventListener('message', ({ data }) => {
  const m = JSON.parse(data);
  if (m.method === 'Runtime.exceptionThrown') console.error('page:', m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});
await s.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 680, deviceScaleFactor: 1, mobile: false });
const settled = (label, timeout = 900000) => s.waitFor(`window.__stream && window.__stream.cut && window.__stream.missing === 0 && window.__stream.pending === 0 && window.__stream.holes === 0 && !__edit.state().editing && !__edit.state().pending`,
                                   { timeout, label });
const J = JSON.stringify;
// The page's fwd() is (cos p · sin y, sin p, cos p · cos y).
const lookOf = v => { const d = v.at.map((x, i) => x - v.eye[i]), l = Math.hypot(...d);
  return `__edit.look(${J(v.eye)}, ${Math.atan2(d[0], d[2])}, ${Math.asin(d[1] / l)});`; };
const t0 = Date.now();
const rows = [];
for (const [name, def] of Object.entries(SHOTS)){
  if (only && !only.test(name)) continue;
  /* The files first, on a D = 6 sphere, through the file input: with the D = 14 kit
     on screen, SwiftShader's frames hold the main thread and the two files took
     over 15 minutes to open. openFiles shows the first world it opened; then the
     kit is picked, once. ?quiet: no drawing until the view has converged. */
  const kitId = (def.kit || KIT).match(/world=([^&]+)/)[1];
  await s.send('Page.navigate', { url: `${server.origin}/stream-viewer.html?${(def.kit || KIT).replace(/world=[^&]+/, 'world=shape:sphere&depth=6')}&nolock&quiet${def.q || ''}` });
  await s.waitFor(`!!window.__stream && !!window.__edit && window.__stream.world?.id === 'shape:sphere'`, { timeout: 120000, label: 'the viewer to boot' });
  await s.evaluate(`(async () => {
    const dt = new DataTransfer();
    for (const f of ${J(FILES)}) dt.items.add(new File([await (await fetch('/' + f)).arrayBuffer()], f.split('/').pop()));
    const input = document.getElementById('fileInput');
    input.files = dt.files; input.dispatchEvent(new Event('change'));
    return true;
  })()`);
  await s.waitFor(`/^file:/.test(window.__stream.world.id) && window.__stream.world.file?.fileName === ${J(basename(FILES[0]))} && __edit.state().shelf >= ${FILES.length}`,
                  { timeout: 600000, interval: 1000, label: 'the files to open' });
  console.error(`${name}: files open`);
  const ids = await s.evaluate(`(() => {
    const sel = document.getElementById('world'), ids = [...sel.options].map(o => o.value).filter(v => /^file:/.test(v));
    sel.value = ${J(kitId)}; sel.dispatchEvent(new Event('change'));
    return ids;
  })()`);
  await s.waitFor(`window.__stream.world.id === ${J(kitId)} && !!window.__stream.world.kit && __edit.state().kind === 'scene'`, { timeout: 600000, label: 'the kit' });
  const kit = await s.evaluate(`({ nodes: __stream.world.nodes, D: __stream.world.D, id: __stream.world.id, realMs: __stream.world.kit.realMs })`);
  console.error(`${name}: kit D = ${kit.D}`);
  /* While the drops land the eye is the first view's, looking straight up: the cut
     follows the eye's place, not its direction, so the flips are the ones that
     view would see, and a frame of sky is quick. Looking at the kit, SwiftShader
     takes 15 s a frame at D = 14, and each drop took 190 s to show. */
  const main = `__edit.look(${J(Object.values(def.views)[0].eye)}, 0, 1.5);`;
  await s.evaluate(`(() => { ${main} __edit.mode(true, { lock: false }); return true; })()`);
  await settled(`${name} to stream`);
  let landed = 0;
  for (const [i, d] of (def.drops || []).entries()){
    const before = await s.evaluate(`(async () => {
      __edit.entry(${J(ids[d.world ?? 0])}); __edit.turn(${[0, 41, 5, 44][d.turn ?? 0]}); __edit.scale(${d.scale ?? 0}); __edit.grid(${d.grid ?? 16});
      ${d.down ? `__edit.look([${d.down[0] + 0.5}, ${d.up ?? 16000}, ${d.down[1] + 0.5}], 0, -Math.PI / 2 + 1e-4);` : lookOf({ eye: d.ray[0], at: d.ray[1] })}
      const st = __edit.state(), ok = __edit.step('drop');
      await __edit.baked();     // a large child bakes in steps, a slice a frame
      const after = __edit.state();
      return { ok, why: st.aim?.why ?? null, at: st.aim?.drop?.at ?? null, ghost: st.aim?.ghost ?? null, axis: st.aim?.axis, snapped: st.aim?.snapped,
               nodes0: st.storeNodes, memo0: st.placeMemo, nodes1: after.storeNodes, memo1: after.placeMemo };
    })()`);
    if (!before.ok){ console.log(`  ${name} drop ${i}: refused, ${before.why}`); continue; }
    landed++;
    console.error(`${name}: drop ${i} landed, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    await s.evaluate(`(() => { ${main} return true; })()`);
    await settled(`${name} drop ${i} to flip`);
    const last = await s.evaluate(`__edit.state().last`);
    const row = { shot: name, i, file: basename(FILES[d.world ?? 0]), turn: d.turn ?? 0, scale: d.scale ?? 0, grid: d.grid ?? 16, at: before.at, axis: before.axis, snapped: before.snapped,
                  bakeMs: +last.logMs.toFixed(1), setRootMs: +last.setRootMs.toFixed(2), nodes: before.nodes1 - before.nodes0, memo: before.memo1 - before.memo0,
                  chunks: last.chunks, kb: Math.round(last.bytes / 1024), ms: Math.round(last.ms), frames: last.frames };
    rows.push(row);
    console.log('  ' + J(row));
  }
  // SCENE_NOSHOTS=1: the drops and their readings only, a couple of minutes a page.
  // SCENE_VIEWS=<regex> picks views by tag (the first one's tag is empty: '^$').
  const tags = process.env.SCENE_VIEWS ? new RegExp(process.env.SCENE_VIEWS) : null;
  for (const [tag, v] of process.env.SCENE_NOSHOTS ? [] : Object.entries(def.views)){
    if (tags && !tags.test(tag)) continue;
    await s.evaluate(`(() => { __edit.mode(${!!v.edit}, { lock: false }); ${lookOf(v)} return true; })()`);
    // A view that won't settle is shot as it is, with what was still owed.
    try { await settled(`${name}${tag} to settle`, 420000); }
    catch { console.error(`${name}${tag}: not settled:`, J(await s.evaluate(`({ missing: __stream.missing, pending: __stream.pending, holes: __stream.holes, editing: __edit.state().editing, clicks: __edit.state().pending, cut: __stream.cut })`))); }
    // The panels only for the picture that's about them (they're written either way).
    await s.evaluate(`(() => { const on = !document.getElementById('hud').hidden; if (on !== ${!!v.hud}) document.getElementById('hudToggle').click(); return true; })()`);
    await new Promise(r => setTimeout(r, 2500));
    const { data } = await s.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, `scene-${name}${tag}.png`), Buffer.from(data, 'base64'));
    console.error(`${name}${tag}: shot, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  const end = await s.evaluate(`(() => { const st = __edit.state(); return { ops: st.ops, storeNodes: st.storeNodes, placeMemo: st.placeMemo, voxels: st.voxels }; })()`);
  console.log(name, `${landed} drops`, J({ kit, ...end }));
}
if (rows.length){
  console.log('\n| shot | # | file | turn | scale | snap | bake ms | new nodes | memo | chunks | KB | frames |\n| --- | ---: | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const r of rows) console.log(`| ${r.shot} | ${r.i} | ${r.file} | ${r.turn} | ${['¼', '½', '1', '×2', '×4'][r.scale + 2]} | ${r.grid}${r.snapped ? ', to the first' : ''} | ${r.bakeMs} | ${r.nodes.toLocaleString()} | ${r.memo.toLocaleString()} | ${r.chunks} | ${r.kb} | ${r.frames} |`);
}
await browser.close(); await server.close();
