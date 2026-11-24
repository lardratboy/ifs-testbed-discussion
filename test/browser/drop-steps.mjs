/* A large drop in the page, timed (docs/scene-log.md §6, 2026-11-24): the D = 12
   scatter dropped on flat ground at D = 20, the case that held the page for 100 s
   and brought up the browser's "wait or kill" dialog. It's what a person does: the
   scatter's file opened (so it's on the shelf), flat ground picked from the world
   menu, B, the world tool, the scatter picked, a drop straight down.

   It prints the bake (its frames and wall time, from the click to the log taking
   it), the flip (the click to the frame showing it), and the page's frames over
   both: the longest gap between two, how many passed 50 ms and 250 ms. The longest
   gap is what the drop costs the page now; before the steps it was the bake whole.

     node test/browser/drop-steps.mjs [--D=12] [--turn=0|41] [--scale=0] [--dx=13] [--dz=7]

   The scatter's file is built by scatter-core in Node the first time
   (`worlds/scatter-d<D>.vdag`, gitignored; ~40 s at D = 12) and kept. With no
   colour, so the file opens in gamut: the drop doesn't care. It measures frame
   times, so **run it on an idle machine**. */
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';
import { buildScatter, scatterDesc } from '../../scatter-core.js';
import { writeVdag } from '../../vdag-core.js';

const arg = (k, d) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? +a.split('=')[1] : d; };
const D = arg('D', 12), turn = arg('turn', 0), scale = arg('scale', 0), dx = arg('dx', 13), dz = arg('dz', 7);
const file = `worlds/scatter-d${D}.vdag`, path = join(REPO_ROOT, file);
if (!existsSync(path)){
  const t = Date.now();
  console.error(`building the D = ${D} scatter for ${file}`);
  const w = buildScatter(scatterDesc({ D }));
  mkdirSync(join(REPO_ROOT, 'worlds'), { recursive: true });
  writeFileSync(path, await writeVdag([{ name: `scatter D = ${D}`, D, root: w.root, keys: w.store.snapshot().keys }]));
  console.error(`  ${w.nodes.toLocaleString()} nodes, ${((Date.now() - t) / 1000).toFixed(0)} s`);
}
const chrome = findChrome();
if (!chrome){ console.error('no Chrome found'); process.exit(1); }
const server = await serveStatic(), browser = await launchChrome(chrome), s = browser.session;
s.ws.addEventListener('message', ({ data }) => {
  const m = JSON.parse(data);
  if (m.method === 'Runtime.exceptionThrown') console.error('page:', m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});
try {
  await s.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 680, deviceScaleFactor: 1, mobile: false });
  await s.send('Page.navigate', { url: `${server.origin}/stream-viewer.html?world=clay&clay=20,0,ball,1&nolock` });
  await s.waitFor(`!!window.__stream && !!window.__edit && window.__stream.world?.id === 'clay'`, { timeout: 120000, label: 'flat ground' });
  await s.evaluate(`(async () => {
    const dt = new DataTransfer();
    dt.items.add(new File([await (await fetch('/${file}')).arrayBuffer()], '${file.split('/').pop()}'));
    const input = document.getElementById('fileInput');
    input.files = dt.files; input.dispatchEvent(new Event('change'));
    return true;
  })()`);
  await s.waitFor(`/^file:/.test(window.__stream.world.id) && __edit.state().shelf >= 1`, { timeout: 600000, interval: 1000, label: 'the file to open' });
  const id = await s.evaluate(`(() => {
    const sel = document.getElementById('world'), id = [...sel.options].map(o => o.value).find(v => /^file:/.test(v));
    sel.value = 'clay'; sel.dispatchEvent(new Event('change'));
    return id;
  })()`);
  await s.waitFor(`window.__stream.world.id === 'clay' && __edit.state().editable`, { timeout: 120000, label: 'flat ground again' });
  const settled = label => s.waitFor(`window.__stream.missing === 0 && window.__stream.pending === 0 && window.__stream.holes === 0 && !__edit.state().editing && !__edit.state().pending && !__edit.state().baking`, { timeout: 900000, label });
  const c = 2 ** 19;
  await s.evaluate(`(() => { __edit.mode(true); __edit.tool('scene'); __edit.entry(${JSON.stringify(id)}); __edit.turn(${turn}); __edit.scale(${scale}); __edit.grid(1); __edit.under(false);
    __edit.look([${c + dx + 0.5}, ${c + 3000.5}, ${c + dz + 0.5}], 0, -Math.PI / 2 + 1e-4); return true; })()`);
  await settled('flat ground to stream');
  const r = await s.evaluate(`(async () => {
    const gaps = [];
    let last = performance.now(), on = true;
    const tick = t => { gaps.push(t - last); last = t; if (on) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    await new Promise(r => setTimeout(r, 500));
    const st = __edit.state(), t0 = performance.now(), f0 = gaps.length, ok = __edit.step('drop'), click = performance.now() - t0, steps = !!__edit.state().baking;
    const landed = await __edit.baked(), bakeMs = performance.now() - t0, frames = gaps.length - f0;
    const end = performance.now() + 900000;
    while (performance.now() < end && (__edit.state().pending || __edit.state().editing || __stream.pending || __stream.missing)) await new Promise(r => setTimeout(r, 50));
    const flipMs = performance.now() - t0;
    on = false;
    const after = __edit.state(), during = gaps.slice(f0);
    return { ok, steps, landed, aim: st.aim?.drop?.at ?? st.aim?.why, click, bakeMs, bakeFrames: frames, flipMs, last: after.last,
             nodes: after.storeNodes - st.storeNodes, memo: after.placeMemo, longest: Math.max(...during), over50: during.filter(g => g > 50).length, over250: during.filter(g => g > 250).length, frames: during.length,
             worst: during.map((g, i) => [g, i]).sort((a, b) => b[0] - a[0]).slice(0, 5).map(([g, i]) => [Math.round(g), i]) };
  })()`);
  console.log(JSON.stringify({ D, turn, scale, dx, dz, ...r, click: +r.click.toFixed(1), bakeMs: Math.round(r.bakeMs), flipMs: Math.round(r.flipMs), longest: Math.round(r.longest) }));
} finally {
  await browser.close?.();
  server.close?.();
}
