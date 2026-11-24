/* Screenshots and readings of a carved knight, for docs/onelog-log.md §4
   (docs/onelog-plan.md step 4).
     node test/browser/carve-shots.mjs [outdir] [filter]   (default docs/images)
   Flat ground at D = 20, the world with both tools (onelog-plan Q1). The knight's
   baked files go on the shelf through the page's own file input, the knight is
   dropped through editStep('drop') with the world tool, and then carved with the
   block tool through editStep('break'), the click's own path, aimed by the camera
   (no pointer: the middle of the view, as a selftest aims). Each stage waits for
   its flips and is shot from the views named below.

   What it shows is the inside as onelog-plan Q2's answer A gives it: a voxel the
   file has no word for (85% of the D = 8 knight) takes the mean of the smallest
   aligned cube around it in the child's frame that holds skin, up to 64 on a side
   (baked-core's climb). Nothing in this step changes that rule; it's here to be
   looked at.

   The files are made by
     node experiments/mesh-vdag.mjs test-3d-models/armored-knight-character/source/<id>.glb --D=8,10 --name=knight --out=worlds/scene
   (worlds/ is gitignored, as the assets are). The knight faces +x: its box is 134
   across x and 230 across z, shoulders along z. */
import { writeFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

const FILES = (process.env.CARVE_FILES || 'worlds/scene/knight-d8.vdag,worlds/scene/knight-d10.vdag').split(',');
for (const f of FILES) if (!existsSync(join(REPO_ROOT, f))){ console.error(`no ${f}: see this file's header for how it's made`); process.exit(1); }
const c = 2 ** 19;   // flat ground's top: voxels with y < c are solid

/* A scene: one drop ({ world: a file's index, scale, at: [x, z] straight down }),
   then stages. A stage is a list of carves and the views shot after it. Carves
   are relative to the dropped child's box `b` ({ lo, hi }, parent voxels) and run
   in the page:
     - { tunnel: [v, w], level, n }: from in front (+x, the way the knight faces),
       aimed level at the box's y = lo + v·size, z = lo + w·size, broken n times
       (each break takes the first block the ray meets, so n of them dig a tunnel);
     - { top: y, level }: from above, a ray down every voxel column over the
       box, each broken until the block it would take next reaches under
       y = lo + y·size (rounded to the block), so the child is cut flat there;
     - { front: x, level, y: [y0, y1] }: the same from in front, across the
       box's z and between heights y0 and y1, down to x = lo + x·size: the
       front cut away, the section left standing;
     - { place: [v, w], level, slot }: a block in front of the first thing hit.
   A ray a voxel, not a block: one ray down the middle of each block's column
   leaves every thin plate off that line standing, a cut of flakes.
   A view: { eye, at }, as fractions of the box (x and z from lo by the box's
   size; y likewise), so the views follow the child. */
const SCENES = {
  'd8': {
    drop: { world: 0, scale: 0, at: [c + 0.5, c + 0.5] },
    stages: [
      { name: 'whole', carves: [], views: { '': { eye: [2.8, 0.85, 1.6], at: [0.5, 0.45, 0.5] } } },
      { name: 'tunnel', carves: [{ tunnel: [0.6, 0.5], level: 4, n: 6 }, { tunnel: [0.3, 0.38], level: 3, n: 14 }],
        views: { '': { eye: [2.3, 0.7, 0.75], at: [0.5, 0.5, 0.5] }, '-near': { eye: [1.35, 0.7, 0.66], at: [0.62, 0.6, 0.5] } } },
      { name: 'sliced', carves: [{ top: 0.58, level: 3 }],
        views: { '': { eye: [1.15, 1.55, 0.5], at: [0.5, 0.5, 0.5] }, '-side': { eye: [2.6, 1.15, 1.7], at: [0.5, 0.45, 0.5] } } },
      { name: 'halved', carves: [{ front: 0.5, level: 2, y: [0, 0.58] }],
        views: { '': { eye: [2.4, 0.5, 0.5], at: [0.5, 0.3, 0.5] }, '-near': { eye: [1.45, 0.4, 0.62], at: [0.5, 0.3, 0.5] },
                 '-angle': { eye: [1.7, 0.62, 1.3], at: [0.5, 0.3, 0.5] } } },
    ],
  },
  'd10': {
    drop: { world: 1, scale: 0, at: [c + 3000.5, c + 0.5] },
    stages: [
      { name: 'whole', carves: [], views: { '': { eye: [2.8, 0.85, 1.6], at: [0.5, 0.45, 0.5] } } },
      { name: 'sliced', carves: [{ top: 0.58, level: 4 }],
        views: { '': { eye: [1.15, 1.55, 0.5], at: [0.5, 0.5, 0.5] } } },
      { name: 'halved', carves: [{ front: 0.5, level: 3, y: [0, 0.58] }],
        views: { '': { eye: [2.4, 0.5, 0.5], at: [0.5, 0.3, 0.5] }, '-near': { eye: [1.45, 0.4, 0.62], at: [0.5, 0.3, 0.5] } } },
    ],
  },
};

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
const J = JSON.stringify;
const settled = (label, timeout = 600000) => s.waitFor(`window.__stream && window.__stream.cut && window.__stream.missing === 0 && window.__stream.pending === 0 && window.__stream.holes === 0 && !__edit.state().editing && !__edit.state().pending`,
                                   { timeout, label });
const t0 = Date.now(), secs = () => ((Date.now() - t0) / 1000).toFixed(0);

/* The carves, in the page. `look(eye, at)` points the camera (the page's fwd() is
   (cos p · sin y, sin p, cos p · cos y)); a break is editStep's, and its aim
   (updateAim's breakAt: a block's level and its corner in blocks) says where the
   next one would land, so a loop can stop before it takes the ground. */
const PAGE = `
  const c = ${c};
  const look = (eye, at) => { const d = at.map((x, i) => x - eye[i]), l = Math.hypot(...d);
    __edit.look(eye, Math.atan2(d[0], d[2]), Math.asin(Math.max(-1 + 1e-9, Math.min(1 - 1e-9, d[1] / l)))); };
  const P = (b, f) => f.map((t, i) => b.lo[i] + t * (b.hi[i] - b.lo[i]));
  // A block's box in voxels from breakAt ({ level, X, Y, Z }, the corner in blocks).
  const boxOf = a => { const s = 2 ** a.level; return { lo: [a.X * s, a.Y * s, a.Z * s], hi: [(a.X + 1) * s, (a.Y + 1) * s, (a.Z + 1) * s] }; };
  // yaw −π/2 is looking down −x, at the knight's front; pitch −π/2 is straight down.
  const FROM = { top: { axis: 1, yaw: 0, pitch: -Math.PI / 2 + 1e-4, across: [0, 2] },
                 front: { axis: 0, yaw: -Math.PI / 2, pitch: 0, across: [1, 2] } };
  function carve(b, k){
    const size = b.hi.map((v, i) => v - b.lo[i]);
    let n = 0, refused = 0, rays = 0;
    __edit.level(k.level);
    if (k.tunnel){
      const at = P(b, [0.5, k.tunnel[0], k.tunnel[1]]), eye = [b.hi[0] + 60, at[1], at[2]];
      for (let i = 0; i < k.n; i++){ look(eye, at); if (__edit.step('break')) n++; else refused++; }
    } else if (k.top != null || k.front != null){
      const f = FROM[k.top != null ? 'top' : 'front'], A = f.axis, [u, v] = f.across, s = 2 ** k.level;
      // Down to the plane, rounded to the block: a block reaching under it stays.
      const cut = Math.round((b.lo[A] + (k.top ?? k.front) * size[A]) / s) * s;
      const range = (i, r) => r ? [b.lo[i] + r[0] * size[i], b.lo[i] + r[1] * size[i]] : [b.lo[i], b.hi[i]];
      const [u0, u1] = range(u, null), [v0, v1] = range(v, u === 1 ? k.y : v === 1 ? k.y : null);
      for (let p = Math.floor(u0); p < u1; p++) for (let q = Math.max(v === 1 ? c : -Infinity, Math.floor(v0)); q < v1; q++){
        const eye = [0, 0, 0]; eye[A] = b.hi[A] + 40; eye[u] = p + 0.5; eye[v] = q + 0.5;
        for (let guard = 0; guard < 1 << 12; guard++){
          __edit.look(eye, f.yaw, f.pitch); rays++;
          const a = __edit.aim()?.breakAt; if (!a) break;
          const B = boxOf(a); if (B.lo[A] < cut || B.lo[1] < c) break;   // under the cut, or the ground
          if (__edit.step('break')) n++; else { refused++; break; }
        }
      }
    } else if (k.place){
      const at = P(b, [0.5, k.place[0], k.place[1]]);
      __edit.slot(k.slot ?? 0);
      look([b.hi[0] + 60, at[1], at[2]], at);
      if (__edit.step('place')) n++; else refused++;
    }
    return { n, refused, rays };
  }
`;

const rows = [];
for (const [name, def] of Object.entries(SCENES)){
  if (only && !only.test(name)) continue;
  await s.send('Page.navigate', { url: `${server.origin}/stream-viewer.html?world=clay&clay=20,0,ball,1&quiet` });
  await s.waitFor(`!!window.__stream && !!window.__edit && window.__stream.world?.id === 'clay'`, { timeout: 120000, label: 'the viewer to boot' });
  // The files through the file input; the page shows the first one it opened, so flat ground is picked again after.
  await s.evaluate(`(async () => {
    const dt = new DataTransfer();
    for (const f of ${J(FILES)}) dt.items.add(new File([await (await fetch('/' + f)).arrayBuffer()], f.split('/').pop()));
    const input = document.getElementById('fileInput');
    input.files = dt.files; input.dispatchEvent(new Event('change'));
    return true;
  })()`);
  await s.waitFor(`/^file:/.test(window.__stream.world.id) && __edit.state().shelf >= ${FILES.length}`, { timeout: 600000, interval: 1000, label: 'the files to open' });
  const ids = await s.evaluate(`(() => {
    const sel = document.getElementById('world'), ids = [...sel.options].map(o => o.value).filter(v => /^file:/.test(v));
    sel.value = 'clay'; sel.dispatchEvent(new Event('change'));
    return ids;
  })()`);
  await s.waitFor(`window.__stream.world.id === 'clay' && window.__stream.world.D === 20 && __edit.state().editable`, { timeout: 120000, label: 'flat ground' });
  console.error(`${name}: files open, flat ground, ${secs()} s`);
  // The drop, from straight above its spot.
  const d = def.drop;
  const drop = await s.evaluate(`(async () => {
    __edit.mode(true); __edit.tool('scene');
    __edit.entry(${J(ids[d.world])}); __edit.turn(0); __edit.scale(${d.scale}); __edit.grid(1); __edit.under(false);
    __edit.look([${d.at[0]}, ${c + 4000}, ${d.at[1]}], 0, -Math.PI / 2 + 1e-4);
    const st = __edit.state(), ok = __edit.step('drop');
    await __edit.baked();       // a large child bakes in steps, a slice a frame
    const after = __edit.state();
    return { ok, why: st.aim?.why ?? null, ghost: st.aim?.ghost ?? null, nodes: after.storeNodes - st.storeNodes, last: after.last };
  })()`);
  if (!drop.ok){ console.log(`${name}: the drop was refused: ${drop.why}`); continue; }
  const box = drop.ghost;
  console.log(`${name}: dropped ${basename(FILES[d.world])} at ×${2 ** d.scale}, box ${box.lo.join(',')} .. ${box.hi.join(',')}, ${drop.nodes.toLocaleString()} new nodes`);
  await s.evaluate(`(() => { __edit.tool('blocks'); return true; })()`);
  for (const stage of def.stages){
    const t1 = Date.now();
    const done = await s.evaluate(`(() => { ${PAGE}
      const b = ${J(box)}, st0 = __edit.state(), t = performance.now();
      const res = ${J(stage.carves)}.map(k => carve(b, k)), st1 = __edit.state();
      return { res, ms: performance.now() - t, ops: st1.ops, nodes: st1.storeNodes - st0.storeNodes };
    })()`);
    await s.evaluate(`(() => { __edit.look([${box.lo[0] - 300}, ${c + 2000}, ${box.lo[2] - 300}], 0, 1.5); return true; })()`);
    await settled(`${name} ${stage.name} to flip`);
    const sum = f => done.res.reduce((a, r) => a + r[f], 0), breaks = sum('n');
    // ms is the whole carve on the main thread: every aim (a pick or two a ray) and every break's log step.
    const row = { scene: name, stage: stage.name, rays: sum('rays'), breaks, refused: sum('refused'), ops: done.ops, ms: Math.round(done.ms), nodes: done.nodes, settleS: +((Date.now() - t1) / 1000).toFixed(1) };
    rows.push(row);
    console.log('  ' + J(row));
    for (const [tag, v] of Object.entries(stage.views)){
      const P = f => f.map((t, i) => box.lo[i] + t * (box.hi[i] - box.lo[i]));
      const eye = P(v.eye), at = P(v.at), dd = at.map((x, i) => x - eye[i]), l = Math.hypot(...dd);
      await s.evaluate(`(() => { __edit.mode(false); __edit.look(${J(eye)}, ${Math.atan2(dd[0], dd[2])}, ${Math.asin(dd[1] / l)}); return true; })()`);
      try { await settled(`${name}-${stage.name}${tag} to settle`, 420000); }
      catch { console.error(`${name}-${stage.name}${tag}: not settled`); }
      await new Promise(r => setTimeout(r, 2000));
      const { data } = await s.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(out, `carve-${name}-${stage.name}${tag}.png`), Buffer.from(data, 'base64'));
      console.error(`carve-${name}-${stage.name}${tag}: shot, ${secs()} s`);
      await s.evaluate(`(() => { __edit.mode(true); __edit.tool('blocks'); return true; })()`);
    }
  }
}
if (rows.length){
  console.log('\n| scene | stage | rays | breaks | refused | ops | aim + log, ms | new nodes | to rest, s |\n| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const r of rows) console.log(`| ${r.scene} | ${r.stage} | ${r.rays.toLocaleString()} | ${r.breaks.toLocaleString()} | ${r.refused} | ${r.ops.toLocaleString()} | ${r.ms.toLocaleString()} | ${r.nodes.toLocaleString()} | ${r.settleS} |`);
}
await browser.close(); await server.close();
