/* Screenshots of stream-viewer.html for docs/stream-findings.md.
   node test/browser/stream-shots.mjs [outdir] [filter]   (default docs/images)
   Each shot is a query string; the file is stream-<name>.png (ray-* shots
   are step 5's). A shot is
   taken once the view has converged (the whole cut resident, nothing
   pending, no holes), so it shows what the streamer settles on. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

export const SHOTS = {
  'oh-row-lod':        'world=row:142&depth=8&eye=-9830,72090,-16384&yaw=0.62&pitch=-0.5&color=0',
  'oh-row-pose':       'world=row:142&depth=8&eye=-9830,72090,-16384&yaw=0.62&pitch=-0.5&color=1',
  'seed-row-inside':   'world=row:146&depth=8&eye=32768,40632,32768&yaw=2.4&pitch=-0.3&color=0',
  'terrain-lod':       'world=shape:terrain&depth=11&eye=1024,1597,164&yaw=0&pitch=-0.35&color=0',
  // 80 voxels above the ground, looking along it: lod 0 → 1 at 128 voxels,
  // 1 → 2 at 256, so the transitions cross the middle of the frame.
  'terrain-low-lod':   'world=shape:terrain&depth=11&eye=1024,1090,300&yaw=0&pitch=-0.25&color=0',
  'terrain-seams-off': 'world=shape:terrain&depth=11&eye=1024,1090,300&yaw=0&pitch=-0.25&color=4&seams=0',
  'terrain-seams-on':  'world=shape:terrain&depth=11&eye=1024,1090,300&yaw=0&pitch=-0.25&color=4&seams=1',
  'sphere-surface':    'world=shape:sphere&depth=12&eye=2048,2300,180&yaw=0&pitch=-0.2&color=0',
  // Step 5 (docs/ray-findings.md): the ray path. Rows traced from lod 0;
  // the terrain split at lod 1, coloured by path (raster warm, ray cool).
  'ray-seed-row':      'world=row:146&depth=8&eye=32768,40632,32768&yaw=2.4&pitch=-0.3&color=0&ray=0',
  'ray-graph-row':     'world=row:100&depth=8&eye=-9830,72090,-16384&yaw=0.62&pitch=-0.5&color=3&ray=0',
  'ray-terrain-path':  'world=shape:terrain&depth=11&eye=1024,1090,300&yaw=0&pitch=-0.25&color=6&ray=1',
  // Step 6 (docs/attrs-findings.md): attribute words, raster and traced.
  'attr-terrain':      'world=shape:terrain&depth=11&eye=1024,1090,300&yaw=0&pitch=-0.25&color=8',
  'attr-terrain-ray':  'world=shape:terrain&depth=11&eye=1024,1090,300&yaw=0&pitch=-0.25&color=8&ray=1',
  'attr-terrain-high': 'world=shape:terrain&depth=11&eye=1024,1597,164&yaw=0&pitch=-0.35&color=8',
  'attr-seed-row':     'world=row:146&depth=8&eye=32768,40632,32768&yaw=2.4&pitch=-0.3&color=8',
  'attr-oh-row':       'world=row:142&depth=8&eye=-9830,72090,-16384&yaw=0.62&pitch=-0.5&color=8',
  'attr-sphere':       'world=shape:sphere&depth=12&eye=2048,2300,180&yaw=0&pitch=-0.2&color=8',
  'attr-half-space':   'world=shape:half-space&depth=12&eye=2048,3072,3072&yaw=3.6&pitch=-0.4&color=8',
  // The lattice world (docs/lattice3d-findings.md), from its default view:
  // the default 8³ at R = 32; R = 5 at its largest cube; turned R = 64; the
  // trait cube (group along x, density up y, field along z).
  'lattice-default':   'world=lattice:1&lattice=32,8,8,8,8,0,random',
  'lattice-r5':        'world=lattice:1&lattice=5,32,32,32,2,0,random',
  'lattice-r64-turned':'world=lattice:1&lattice=64,6,6,6,16,1,random',
  'lattice-traits':    'world=lattice:1&lattice=16,10,12,16,4,0,traits',
  // 2026-11-03 (lattice3d-findings §7, §9): R = 5 at 128³, 2M specimens;
  // R = 12 at 16³ with the pitch rounded up to 16.
  'lattice-r5-128':    'world=lattice:1&lattice=5,128,128,128,2,0,random,0',
  'lattice-aligned':   'world=lattice:1&lattice=12,16,16,16,3,0,random,1',
  // The kit world (docs/kit-findings.md): the default D = 14 from its
  // default view (outside the low corner), from a street of it, floating
  // (no ground), and D = 16; and the far views with the colour read in
  // level-4 frames (4,096³), which survive the coarse lods' mean.
  'kit-default':       'world=kit:1&kit=14,8.6.4.3,4,1,2',
  'kit-default-level4':'world=kit:1&kit=14,8.6.4.3,4,1,4',
  'kit-d16-level4':    'world=kit:1&kit=16,8.6.4.3.2,4,1,4',
  'kit-street':        'world=kit:1&kit=14,8.6.4.3,4,1,2&eye=328,1966,328&yaw=0.78&pitch=-0.05',
  'kit-floating':      'world=kit:1&kit=14,8.6.4.3,4,0,2',
  'kit-d16':           'world=kit:1&kit=16,8.6.4.3.2,4,1,2',
  // The smallest kit (2026-11-14): D = 8, two levels, the world one 256³ assembly.
  'kit-d8':            'world=kit:1&kit=8,8,4,1,2',
  // D = 6, one level: the world one 64³ assembly of parts, a single chunk.
  'kit-d6':            'world=kit:1&kit=6,,4,1,1',
  // The kit the page opens with (no ?kit=): D = 8 in level-1 colour frames.
  'kit-opening':       'world=kit:1',
  // Clay (docs/clay-log.md), at D = 20: the default lump, a block, on the ground, the ground alone.
  'clay-default':      'world=clay&clay=20,256,ball,0',
  'clay-block':        'world=clay&clay=20,256,block,0',
  'clay-on-ground':    'world=clay&clay=20,256,ball,1',
  'clay-flat':         'world=clay&clay=20,0,ball,1',
  // The caves (docs/caves-log.md), D = 12, seed 1: the start chamber (the
  // default view), the range from outside, a lava pool and a water pool
  // from their chambers, and a mouth from the slope outside it (the
  // viewpoints from cave-core's plan).
  'caves-start':       'world=caves:1&depth=12',
  'caves-outside':     'world=caves:1&depth=12&eye=-500,3300,-500&yaw=0.78&pitch=-0.42',
  'caves-lava':        'world=caves:1&depth=12&eye=2137,544,1373&yaw=0.80&pitch=-0.45',
  'caves-water':       'world=caves:1&depth=12&eye=1788,1095,2761&yaw=0.98&pitch=-0.54',
  'caves-mouth':       'world=caves:1&depth=12&eye=2356,856,1837&yaw=-3.13&pitch=-0.1',
  // The dungeon (docs/dungeon-log.md), D = 10, 4 floors, seed 1: the opening
  // view (over the top floor's middle room), the whole top floor from high up.
  'dungeon-opening':   'world=dungeon:1&dungeon=10,4',
  'dungeon-above':     'world=dungeon:1&dungeon=10,4&eye=-180,700,-180&yaw=0.785&pitch=-0.6',
  // Inside the ground floor: a hall two floors tall (4 × 4 cells at 53, 50) from
  // its corner, its gallery along the walls and its bridge; a stair's foot (cell
  // 34, 16) looking up it. Since the second round (dungeon-log §10; the views of
  // the first round's were 262,10,278 and 520,7,76, which are rock now): the
  // bridge from the gallery's end, a spiral stair from over the roofless top
  // floor, straight down its shaft, a tall room, a pit from beside it, a corridor's
  // water, and a secret door (the wall facing the eye, a shade darker).
  'dungeon-hall':      'world=dungeon:1&dungeon=10,4&eye=852,10,804&yaw=0.785&pitch=0.15',
  'dungeon-stair':     'world=dungeon:1&dungeon=10,4&eye=540,6,264&yaw=1.5708&pitch=0.25',
  'dungeon-bridge':    'world=dungeon:1&dungeon=10,4&eye=851,24,845&yaw=1.816&pitch=-0.25&hud=0',
  'dungeon-spiral':    'world=dungeon:1&dungeon=10,4&eye=181,84,243&yaw=0.785&pitch=-1.25&hud=0',
  'dungeon-tall':      'world=dungeon:1&dungeon=10,4&eye=452,6,212&yaw=0.896&pitch=0.3&hud=0',
  'dungeon-pit':       'world=dungeon:1&dungeon=10,4&eye=175,28,255&yaw=0.785&pitch=-0.55&hud=0',
  'dungeon-water':     'world=dungeon:1&dungeon=10,4&eye=434,6,425&yaw=1.571&pitch=-0.2&hud=0',
  'dungeon-secret':    'world=dungeon:1&dungeon=10,4&eye=512,6,212&yaw=1.3&pitch=0.05&hud=0',
  // The city (docs/city-log.md), seed 1: the opening view at D = 11 and 12.
  'city-opening':      'world=city:1&depth=11&hud=0',
  'city-d12':          'world=city:1&depth=12&hud=0',
  // At D = 11 (city-core's plan for seed 1): a downtown crossing at walking height;
  // the glass slab's lobby (building 0, tiles 100…122 × 100…110) and its 20th
  // storey; a flat's largest room (3 × 2 tiles) on the 3rd storey of building 76, from its corner; the setback tower's terrace
  // at storey 44 (building 2), looking back across downtown; the glass slab's
  // stair core from its ground landing; the central park; the suburb's gables;
  // the industrial yards.
  'city-street':       'world=city:1&depth=11&eye=1024,14,1024&yaw=-2.36&pitch=0.42&hud=0',
  'city-lobby':        'world=city:1&depth=11&eye=828,13,845&yaw=1.5708&pitch=-0.05&hud=0',
  'city-office':       'world=city:1&depth=11&eye=828,173,845&yaw=1.5708&pitch=-0.05&hud=0',
  'city-flat':         'world=city:1&depth=11&eye=1338,37,1306&yaw=0.98&pitch=-0.2&hud=0',
  'city-terrace':      'world=city:1&depth=11&eye=916,366,960&yaw=-1.9&pitch=-0.12&hud=0',
  'city-stair':        'world=city:1&depth=11&eye=884,13,834&yaw=0&pitch=0.35&hud=0',
  'city-park':         'world=city:1&depth=11&eye=640,15,420&yaw=0.7&pitch=0.12&hud=0',
  'city-suburb':       'world=city:1&depth=11&eye=230,70,-30&yaw=0.6&pitch=-0.35&hud=0',
  'city-industrial':   'world=city:1&depth=11&eye=430,190,1420&yaw=0.75&pitch=-0.42&hud=0',
  // The second round (docs/city-log.md §10), D = 11 seed 1: the coast is +z, the river runs along z
  // through x 768…1024, the railway along x over the street at z = 1024 to the station (x 1304…1512),
  // the stadium at x 280…488, z 24…232, the cathedral at x 1048…1256, z 1304…1512 (its front at −z).
  'city2-overview':    'world=city:1&depth=11&eye=1948,700,2348&yaw=-2.45&pitch=-0.41&hud=0',
  'city2-river':       'world=city:1&depth=11&eye=890,70,560&yaw=0.05&pitch=-0.22&hud=0',
  'city2-harbour':     'world=city:1&depth=11&eye=560,110,1780&yaw=0.69&pitch=-0.31&hud=0',
  'city2-viaduct':     'world=city:1&depth=11&eye=1030,50,1036&yaw=-1.5708&pitch=-0.15&hud=0',
  'city2-hall':        'world=city:1&depth=11&eye=1322,32,1004&yaw=1.35&pitch=0.12&hud=0',
  'city2-station':     'world=city:1&depth=11&eye=1560,140,1160&yaw=-2.34&pitch=-0.47&hud=0',
  'city2-stadium':     'world=city:1&depth=11&eye=384,170,380&yaw=3.1416&pitch=-0.55&hud=0',
  'city2-stands':      'world=city:1&depth=11&eye=384,14,128&yaw=1.5708&pitch=0.2&hud=0',
  'city2-cathedral':   'world=city:1&depth=11&eye=1300,90,1180&yaw=-0.5&pitch=0.0&hud=0',
  'city2-nave':        'world=city:1&depth=11&eye=1152,14,1340&yaw=0&pitch=0.25&hud=0',
  'city2-ship':        'world=city:1&depth=11&eye=640,40,1960&yaw=0.9&pitch=-0.3&hud=0',
  // Grammar worlds (docs/cyclicworld.md step 2, grammar-log §9), each from its
  // default view at D = 12, then the twisting frame at D = 16.
  'grammar-frame10':   'world=grammar:frame10&depth=12&hud=0',
  'grammar-frame':     'world=grammar:frame&depth=12&hud=0',
  'grammar-flake':     'world=grammar:flake&depth=12&hud=0',
  'grammar-sponge56':  'world=grammar:sponge56&depth=12&hud=0',
  'grammar-twist':     'world=grammar:twist&depth=12&hud=0',
  'grammar-frame10-16':'world=grammar:frame10&depth=16&hud=0',
};
const out = process.argv[2] || join(REPO_ROOT, 'docs/images');
const chrome = findChrome();
if (!chrome){ console.error('no Chrome found'); process.exit(1); }
const server = await serveStatic(), browser = await launchChrome(chrome), s = browser.session;
await s.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 680, deviceScaleFactor: 1, mobile: false });
const only = process.argv[3] ? new RegExp(process.argv[3]) : null;
for (const [name, q] of Object.entries(SHOTS)){
  if (only && !only.test(name)) continue;
  // ?quiet: the page doesn't draw until converged, so admission isn't
  // held to SwiftShader's frame rate.
  // The HUD shows unless the shot says hud=0 (the second round's dungeon tiles: the panels hid them).
  await s.send('Page.navigate', { url: `${server.origin}/stream-viewer.html?${q}&quiet${/(^|&)hud=0/.test(q) ? '' : '&hud=1'}` });
  await s.waitFor('window.__stream && window.__stream.cut && window.__stream.missing === 0 && window.__stream.pending === 0 && window.__stream.holes === 0',
                  { timeout: 600000, label: `${name} to converge` });
  await new Promise(r => setTimeout(r, 1500));       // a few more frames, and the HUD
  const { data } = await s.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `stream-${name}.png`), Buffer.from(data, 'base64'));
  const v = await s.evaluate('window.__stream');
  console.log(name, JSON.stringify({ cut: v.cut, resident: v.resident, MB: +(v.cacheBytes / 1048576).toFixed(1), drawn: v.view.drawn, cubes: v.view.instances }));
}
await browser.close(); await server.close();
