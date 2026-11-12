/* What the preview's detail costs, and two pictures of it, for docs/gizmo-log.md §11.
     node test/browser/preview-detail.mjs [outdir]     (default docs/images)
   It opens each of the knight's baked files (worlds/scene/knight-d8.vdag and
   knight-d10.vdag, made as gizmo-shots.mjs says) through the page's file input,
   goes to hills at D = 10, opens a box with a real click and lets the page's own
   loop run. It prints, for each lod the preview rests at on the way down: its
   cells across, its cubes, what its chunks took to make, when it showed (ms since
   the click) and what one draw of it costs (__edit.previewCost: 20 draws, then a
   pixel read back). Then where it draws while it moves. It measures times, so
   run it on an idle machine. Headless Chrome on this machine's GPU. */
import { writeFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

const out = process.argv[2] || join(REPO_ROOT, 'docs/images');
const FILES = ['worlds/scene/knight-d8.vdag', 'worlds/scene/knight-d10.vdag'].filter(f => existsSync(join(REPO_ROOT, f)));
if (!FILES.length){ console.error('no knight files in worlds/scene (see gizmo-shots.mjs for how they\'re made)'); process.exit(1); }
const chrome = findChrome();
if (!chrome){ console.error('no Chrome found'); process.exit(1); }
const server = await serveStatic(), browser = await launchChrome(chrome), s = browser.session;
s.ws.addEventListener('message', ({ data }) => {
  const m = JSON.parse(data);
  if (m.method === 'Runtime.exceptionThrown') console.error('page:', m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});
const WIDTH = 1000, HEIGHT = 680, J = JSON.stringify;
await s.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
const st = () => s.evaluate('__edit.state()');
const mouse = (type, x, y, button = 'none') => s.send('Input.dispatchMouseEvent', { type, x, y, button, buttons: { none: 0, left: 1 }[button], clickCount: type === 'mouseMoved' ? 0 : 1 });
const key = async (code, k = code, modifiers = 0) => {
  await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: k, modifiers, windowsVirtualKeyCode: 0 });
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, modifiers });
};
const frames = n => s.evaluate(`new Promise(r => { let k = ${n}; const f = () => --k > 0 ? requestAnimationFrame(f) : r(true); requestAnimationFrame(f); })`);
const shot = async name => { await frames(4); const { data } = await s.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, `gizmo-detail-${name}.png`), Buffer.from(data, 'base64')); };
const settled = label => s.waitFor(`window.__stream && window.__stream.cut && window.__stream.missing === 0 && window.__stream.pending === 0 && window.__stream.holes === 0`, { timeout: 300000, label });

for (const FILE of FILES){
  const tag = basename(FILE, '.vdag');
  await s.send('Page.navigate', { url: `${server.origin}/stream-viewer.html?world=shape:sphere&depth=6&nolock` });
  await s.waitFor(`!!window.__stream && !!window.__edit && window.__stream.world?.id === 'shape:sphere'`, { timeout: 120000, label: 'the viewer to boot' });
  await s.evaluate(`(async () => {
    const dt = new DataTransfer();
    dt.items.add(new File([await (await fetch('/' + ${J(FILE)})).arrayBuffer()], ${J(basename(FILE))}));
    const input = document.getElementById('fileInput');
    input.files = dt.files; input.dispatchEvent(new Event('change'));
    return true;
  })()`);
  await s.waitFor(`/^file:/.test(window.__stream.world.id) && __edit.state().shelf >= 1`, { timeout: 300000, interval: 500, label: 'the file to open' });
  await s.evaluate(`(() => { const sel = document.getElementById('world'); sel.value = 'shape:hills'; sel.dispatchEvent(new Event('change')); const d = document.getElementById('depth'); d.value = '10'; d.dispatchEvent(new Event('change')); return true; })()`);
  await s.waitFor(`window.__stream.world.id === 'shape:hills' && window.__stream.world.D === 10 && __edit.state().editable`, { timeout: 300000, label: 'hills' });
  // Close to him: the eye 150 over the ground at D = 8 (the knight is 256 tall), further off at D = 10.
  const big = /d10/.test(tag);
  await s.evaluate(`(() => { __edit.over(512.5, ${big ? 160.5 : 330.5}, ${big ? 420 : 150}, 0, ${big ? -0.5 : -0.35}); return true; })()`);
  await settled('hills from the eye');
  await key('KeyB', 'b');
  await s.waitFor(`__edit.state().on`, { label: 'edit mode' });
  // Coarse only, for the first picture: the detail down as far as it goes.
  await mouse('mouseMoved', 500, 420);
  await s.waitFor(`__edit.state().previewInfo?.cubes > 0`, { label: 'the ghost' });
  for (let i = 0; i < 6; i++) await key('Minus', '_', 8);
  await mouse('mouseMoved', 500, 420); await mouse('mousePressed', 500, 420, 'left'); await mouse('mouseReleased', 500, 420, 'left');
  await s.waitFor(`!!__edit.state().box`, { label: 'the box to open' });
  await mouse('mouseMoved', 900, 80);
  await s.waitFor(`__edit.state().previewInfo && __edit.state().previewInfo.lod === __edit.state().previewInfo.rest && !__edit.state().previewInfo.making`, { label: 'the coarse lod at rest' });
  const coarse = (await st()).previewInfo, D = big ? 10 : 8, across = l => 2 ** (D - l);
  await shot(`${tag}-coarse`);
  const rows = [{ ...coarse, shown: 0, cost: await s.evaluate('__edit.previewCost()') }];
  // A lod finer a press, each timed from the press to the frame that shows it whole.
  for (let lod = coarse.coarse - 1; lod >= coarse.fine; lod--){
    const t0 = Date.now();
    await key('Equal', '+', 8);
    try { await s.waitFor(`__edit.state().previewInfo?.lod === ${lod} && !__edit.state().previewInfo.making`, { timeout: 180000, interval: 16, label: `lod ${lod}` }); }
    catch { const p = (await st()).previewInfo; console.log(`  lod ${lod} never showed: ${J(p)}`); break; }
    rows.push({ ...(await st()).previewInfo, shown: Date.now() - t0, cost: await s.evaluate('__edit.previewCost()') });
  }
  await shot(`${tag}-fine`);
  console.log(`\n${tag} on hills, ${WIDTH}×${HEIGHT}: the preview at rest, a lod finer a press of shift =`);
  console.log('| lod | cells across | cubes | made in, ms | shown after, ms | one draw, ms |\n| ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const r of rows) console.log(`| ${r.lod} | ${across(r.lod)} | ${r.cubes.toLocaleString()} | ${r.ms.toFixed(0)} | ${r.shown} | ${r.cost.ms.toFixed(2)} |`);
  // Moving: an arrow held and dragged. What's drawn then.
  const h = (await s.evaluate('__edit.handles()')).find(x => x.kind === 'arrow' && x.px && x.px[0] > 40 && x.px[0] < WIDTH - 40 && x.px[1] > 40 && x.px[1] < HEIGHT - 90);
  if (h){
    await mouse('mouseMoved', ...h.px); await mouse('mousePressed', ...h.px, 'left');
    for (let i = 1; i <= 6; i++) await mouse('mouseMoved', h.px[0] + 10 * i, h.px[1], 'left');
    await frames(3);
    const moving = (await st()).previewInfo;
    await shot(`${tag}-moving`);
    await mouse('mouseReleased', h.px[0] + 60, h.px[1], 'left');
    console.log(`with ${h.id} held: lod ${moving.lod}, ${across(moving.lod)} across, ${moving.cubes.toLocaleString()} cubes`);
    const t0 = Date.now();
    await s.waitFor(`__edit.state().previewInfo?.lod === __edit.state().previewInfo?.rest`, { timeout: 60000, interval: 16, label: 'the rest lod again' });
    console.log(`let go: lod ${(await st()).previewInfo.lod} again after ${Date.now() - t0} ms`);
  }
}
await browser.close(); await server.close();
