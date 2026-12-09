/* The dive in the viewer: what a re-root looks like, and how long it holds
   (docs/cyclicworld.md step 4, H9–H11; readings in docs/grammar-findings.md §11)

     node experiments/grammar-dive-shots.mjs            # ~3 min on the GPU
     node experiments/grammar-dive-shots.mjs --only=frame10

   For each grammar that dives, at D = 12, with the eye 12 voxels over a
   solid voxel (found by grammar-dive.mjs's walk and the oracle), looking
   down at it at an angle, `?dive=off` so nothing re-roots by itself:

     before   the world, its cut resident;
     after    one re-root in (window.__dive.move), its cut resident;
     floored  the same, drawn with no lod below p (the streamer's minLod):
              the lods a re-root adds are the new detail, and what's left
              of the difference from *before* is the re-root's pop: the
              box's edge (H11), the lod rule (H9) and the colour.

   under *any* and *shadow* (the viewer's rule), colour 'fixed', and once
   with colour 'root' under *any*. The hitch (H10): from the re-root to the
   cut resident, in page time, and how many frames that was. Pixels are
   compared in the frame as drawn (8 bits): **changed** is the share that
   moved by more than 2 on any channel, and **lost** the share that had ink
   before and is background after (content gone with the box's edge). The
   strips are before, after, floored and |before − floored| × 4, in
   docs/images/grammar-dive-<world>-<rule>.png.

   Then **the fill-in on the dive** (findings Q8, parked until this step):
   step 3 found *any*'s and *shadow*'s fill-in barely shows from outside. The
   dive looks from inside, through layers of the world, at lods 4 and coarser
   far off. The same comparison as grammar-lod-shots.mjs's, at D = 10 (lod 0
   of a D = 12 world is out of reach: 482M voxels for frame10): the eye 12 over
   a solid voxel, before and after one re-root, under *shadow* and *any*, each
   frame's ink against a lod-0 reference (locked) at 2× the pixels, box-filtered
   in linear light, the 1× reference's ink as the check. The sealed sponge has
   no reference. --alpha=0 skips it; --alpha-only skips the rest. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from '../test/browser/harness.js';
import { decodePng, encodePng } from './mesh-asset.mjs';
import * as G from '../grammar-core.js';
import { airAbove } from './grammar-dive.mjs';

const args = process.argv.slice(2), arg = k => { const a = args.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : null; };
const ONLY = arg('only') ? arg('only').split(',') : null, D = 12, W = 1000, H = 680, UP = 12;
const ALPHA = arg('alpha') !== '0', ALPHA_ONLY = args.includes('--alpha-only'), AD = 10;
const WORLDS = G.GRAMMAR_WORLDS.map(w => w.name).filter(n => G.grammarByName(n).dive && (!ONLY || ONLY.includes(n)));
const RUNS = [['any', 'fixed'], ['shadow', 'fixed'], ['any', 'root']];

const eyeOf = name => airAbove(name, D, UP);

const BG = [7, 7, 10];
const isBg = (px, i) => Math.abs(px[i] - BG[0]) <= 3 && Math.abs(px[i + 1] - BG[1]) <= 3 && Math.abs(px[i + 2] - BG[2]) <= 3;
function compare(a, b){
  let changed = 0, lost = 0, sum = 0;
  const n = a.w * a.h;
  for (let i = 0; i < 4 * n; i += 4){
    const d = Math.max(Math.abs(a.rgba[i] - b.rgba[i]), Math.abs(a.rgba[i + 1] - b.rgba[i + 1]), Math.abs(a.rgba[i + 2] - b.rgba[i + 2]));
    sum += d;
    if (d > 2){ changed++; if (!isBg(a.rgba, i) && isBg(b.rgba, i)) lost++; }
  }
  return { changed: changed / n, lost: lost / n, mean: sum / n };
}
function strip(frames, diff){
  const half = f => ({ w: f.w >> 1, h: f.h >> 1, at: (x, y, c) => (f.rgba[4 * (2 * y * f.w + 2 * x) + c] + f.rgba[4 * (2 * y * f.w + 2 * x + 1) + c] + f.rgba[4 * ((2 * y + 1) * f.w + 2 * x) + c] + f.rgba[4 * ((2 * y + 1) * f.w + 2 * x + 1) + c]) / 4 });
  const hs = frames.map(half), Gp = 6, w = hs.reduce((s, f) => s + f.w, 0) * 1 + (hs[0].w) + Gp * hs.length, h = hs[0].h, rgb = new Uint8Array(3 * w * h).fill(40);
  let x0 = 0;
  for (const f of hs){ for (let y = 0; y < h; y++) for (let x = 0; x < f.w; x++) for (let c = 0; c < 3; c++) rgb[3 * (y * w + x0 + x) + c] = f.at(x, y, c); x0 += f.w + Gp; }
  const [a, b] = diff.map(half);
  for (let y = 0; y < h; y++) for (let x = 0; x < a.w; x++) for (let c = 0; c < 3; c++) rgb[3 * (y * w + x0 + x) + c] = Math.min(255, 4 * Math.abs(a.at(x, y, c) - b.at(x, y, c)));
  return encodePng(w, h, rgb);
}

const chrome = findChrome();
if (!chrome){ console.error('no Chrome found'); process.exit(1); }
const server = await serveStatic(), browser = await launchChrome(chrome), s = browser.session;
await s.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
const hide = `(() => { for (const id of ['corner', 'fps', 'tris', 'ctl', 'hud', 'toast']){ const e = document.getElementById(id); if (e) e.style.display = 'none'; } return true; })()`;
const settle = `(async () => { const t0 = performance.now(); while (!(window.__dive && __dive.converged())) { if (performance.now() - t0 > 120000) return false; await new Promise(r => setTimeout(r, 20)); } await new Promise(r => setTimeout(r, 300)); return true; })()`;
const capture = async () => { const { data } = await s.send('Page.captureScreenshot', { format: 'png' }); return decodePng(Buffer.from(data, 'base64')); };

const rows = [];
if (!ALPHA_ONLY) for (const world of WORLDS){
  const eye = eyeOf(world), p = G.grammarStep(G.grammarByName(world));
  for (const [rule, colour] of RUNS){
    const q = `world=grammar:${world}&depth=${D}&eye=${eye.join(',')}&yaw=0.6&pitch=-1.0&rule=${rule}&divecolour=${colour}&dive=off&hud=0`;
    await s.send('Page.navigate', { url: `${server.origin}/stream-viewer.html?${q}` });
    await s.waitFor('window.__stream && window.__stream.cut && window.__dive', { timeout: 120000, label: q });
    if (!await s.evaluate(settle, { awaitPromise: true })) throw new Error(`${world} ${rule}: never resident`);
    await s.evaluate(hide);
    const before = await capture(), cubesBefore = await s.evaluate('__stream.view.instances');
    const hitch = JSON.parse(await s.evaluate(`(async () => {
      const t0 = performance.now(), f0 = __stream.fps ?? 0, why = __dive.move('in');
      let frames = 0;
      while (!__dive.converged() || __dive.held()) { await new Promise(r => requestAnimationFrame(r)); frames++; if (performance.now() - t0 > 120000) break; }
      return JSON.stringify({ why, ms: performance.now() - t0, frames });
    })()`, { awaitPromise: true }));
    if (hitch.why) throw new Error(`${world}: ${hitch.why}`);
    await s.evaluate(settle, { awaitPromise: true });
    const after = await capture(), cubesAfter = await s.evaluate('__stream.view.instances');
    const last = await s.evaluate('JSON.stringify(__stream.world.grammar.dive.last)');
    await s.evaluate(`__dive.floor(${p})`);
    await s.evaluate(settle, { awaitPromise: true });
    const floored = await capture();
    const row = { world, rule, colour, p, eye, hitch, last: JSON.parse(last), cubes: [cubesBefore, cubesAfter],
                  after: compare(before, after), floored: compare(before, floored) };
    rows.push(row);
    console.log(JSON.stringify(row));
    if (colour === 'fixed') writeFileSync(join(REPO_ROOT, 'docs/images', `grammar-dive-${world}-${rule}.png`), strip([before, after, floored], [before, floored]));
    else writeFileSync(join(REPO_ROOT, 'docs/images', `grammar-dive-${world}-root-colour.png`), strip([before, after, floored], [before, floored]));
  }
}

/* The fill-in on the dive. Ink as grammar-lod-shots.mjs reads it: mean linear
   luminance above the background, a frame's over the reference's. */
const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const LIN = Float64Array.from({ length: 256 }, (_, i) => lin(i));
const BGL = 0.2126 * LIN[BG[0]] + 0.7152 * LIN[BG[1]] + 0.0722 * LIN[BG[2]];
function ink({ w, h, rgba }, f){
  const ow = Math.floor(w / f), oh = Math.floor(h / f), k = 1 / (f * f);
  let s = 0;
  for (let oy = 0; oy < oh; oy++) for (let ox = 0; ox < ow; ox++){
    let r = 0, g = 0, b = 0;
    for (let y = oy * f; y < oy * f + f; y++) for (let x = ox * f; x < ox * f + f; x++){
      const i = 4 * (y * w + x); r += LIN[rgba[i]] * k; g += LIN[rgba[i + 1]] * k; b += LIN[rgba[i + 2]] * k;
    }
    s += Math.max(0, 0.2126 * r + 0.7152 * g + 0.0722 * b - BGL);
  }
  return s / (ow * oh);
}
const resident = `(async () => { const t0 = performance.now(); while (!(window.__stream && __stream.cut && __stream.missing === 0 && __stream.pending === 0 && __stream.holes === 0 && __dive.converged() && !__dive.held())) { if (performance.now() - t0 > 900000) return false; await new Promise(r => setTimeout(r, 50)); } await new Promise(r => setTimeout(r, 1500)); return true; })()`;
async function alphaShot(world, eye, rule, dived, scale){
  await s.send('Emulation.setDeviceMetricsOverride', { width: W * scale, height: H * scale, deviceScaleFactor: 1, mobile: false });
  const q = `world=grammar:${world}&depth=${AD}&eye=${eye.join(',')}&yaw=0.6&pitch=-1.0&${rule}&dive=off&hud=0&quiet`;
  await s.send('Page.navigate', { url: `${server.origin}/stream-viewer.html?${q}` });
  await s.waitFor('window.__stream && window.__stream.cut && window.__dive', { timeout: 120000, label: q });
  if (!await s.evaluate(resident, { awaitPromise: true })) throw new Error(`${world} ${rule}: never resident`);
  if (dived){
    const why = await s.evaluate(`__dive.move('in')`);
    if (why) throw new Error(`${world}: ${why}`);
    if (!await s.evaluate(resident, { awaitPromise: true })) throw new Error(`${world} ${rule}: never resident after the re-root`);
  }
  await s.evaluate(hide);
  await new Promise(r => setTimeout(r, 300));
  const v = await s.evaluate('({ cubes: __stream.view.instances, cut: __stream.cut, depth: __dive.state().depth })');
  if (v.depth !== (dived ? 1 : 0)) throw new Error(`${world}: dive depth ${v.depth}`);
  return { img: await capture(), ...v };
}
const alphaRows = [];
if (ALPHA) for (const world of WORLDS.filter(w => w !== 'sponge56')){
  const eye = airAbove(world, AD, UP);
  for (const dived of [false, true]){
    const r = {};
    for (const up of [2, 1]){
      const x = await alphaShot(world, eye, 'rule=locked&lock=0&max=8192&cache=4096', dived, up);
      if (x.cut.capped || x.cut.lods.join() !== '0') throw new Error(`${world}: the reference isn't all lod 0 (lods ${x.cut.lods}, capped ${x.cut.capped})`);
      r['ref' + up] = ink(x.img, up); r['refCubes' + up] = x.cubes;
    }
    for (const rule of ['shadow', 'any']){
      const x = await alphaShot(world, eye, `rule=${rule}`, dived, 1);
      r[rule] = ink(x.img, 1); r[rule + 'Cubes'] = x.cubes; r[rule + 'Lods'] = x.cut.lods.join('');
    }
    const row = { world, eye, dived, ...r };
    alphaRows.push(row);
    console.log(JSON.stringify(row));
  }
}
await browser.close(); await server.close();
const pc = v => (100 * v).toFixed(2) + '%';
console.log('\n| world | rule | colour | to resident: ms, frames | held (page) | cubes before, after | after: changed, lost | floored: changed, lost, mean |');
console.log('|---|---|---|---|---|---|---|---|');
for (const r of rows) console.log(`| ${r.world} | ${r.rule} | ${r.colour} | ${r.hitch.ms.toFixed(0)}, ${r.hitch.frames} | ${r.last ? `${r.last.heldMs.toFixed(0)} ms${r.last.converged ? '' : ', cap'}` : '–'} | ${r.cubes.map(c => (c / 1e3).toFixed(0) + 'K').join(', ')} | ${pc(r.after.changed)}, ${pc(r.after.lost)} | ${pc(r.floored.changed)}, ${pc(r.floored.lost)}, ${r.floored.mean.toFixed(2)} |`);

if (alphaRows.length){
  console.log(`\n| world (D = ${AD}) | | lods in the cut (shadow) | reference ink (1× ÷ 2×) | shadow ÷ ref | any ÷ ref | cubes: shadow, any | reference cubes |`);
  console.log('|---|---|---|---:|---:|---:|---|---:|');
  for (const r of alphaRows) console.log(`| ${r.world} | ${r.dived ? 'after one re-root' : 'before'} | ${r.shadowLods} | ${r.ref2.toFixed(4)} (${(r.ref1 / r.ref2).toFixed(3)}) | ${(r.shadow / r.ref2).toFixed(2)} | ${(r.any / r.ref2).toFixed(2)} | ${[r.shadowCubes, r.anyCubes].map(c => (c / 1e6).toFixed(2) + 'M').join(', ')} | ${(r.refCubes2 / 1e6).toFixed(2)}M |`);
}
