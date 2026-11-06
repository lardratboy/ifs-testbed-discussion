/* Screenshots of edit mode for docs/edit-mode-log.md.
   node test/browser/edit-shots.mjs [outdir]   (default docs/images)
   Real clicks through the page's own editStep, on the views below, each shot taken
   once the view has settled, with the crosshair, the outline and the bar showing. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

const c = 2 ** 19;
/* Each click is [kind, side, palette slot, yaw offset, pitch offset] from the view. */
const scatter = (n, f) => Array.from({ length: n }, (_, i) => f(i, Math.sin(i * 12.9898) * 43758.5453 % 1, Math.sin(i * 78.233) * 12543.123 % 1));
const SHOTS = {
  'carved': {
    q: 'world=clay', eye: [c + 95, c + 118, c - 95], yaw: -0.78, pitch: -0.72,
    clicks: [
      ...scatter(14, (i, a, b) => ['break', 16, 0, a * 0.5, b * 0.35]),
      ...scatter(40, (i, a, b) => ['break', 4, 0, a * 0.42, b * 0.3]),
      ...scatter(26, (i, a, b) => ['place', 4, i % 8, a * 0.5, b * 0.34]),
    ],
  },
  'flat': {
    q: 'world=clay&clay=20,0,ball,1', eye: [c + 10, c + 34, c + 10], yaw: 0.6, pitch: -0.62,
    clicks: [
      ...scatter(30, (i, a, b) => ['place', 2, (i >> 2) % 8, a * 0.5, b * 0.28]),
      ...scatter(10, (i, a, b) => ['break', 8, 0, a * 0.4, b * 0.24]),
    ],
  },
};
const out = process.argv[2] || join(REPO_ROOT, 'docs/images');
const chrome = findChrome();
if (!chrome){ console.error('no Chrome found'); process.exit(1); }
const server = await serveStatic(), browser = await launchChrome(chrome), s = browser.session;
await s.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 680, deviceScaleFactor: 1, mobile: false });
const settled = label => s.waitFor(`window.__stream && window.__stream.cut && window.__stream.missing === 0 && window.__stream.pending === 0 && window.__stream.holes === 0 && !__edit.state().editing`,
                                   { timeout: 600000, label });
for (const [name, def] of Object.entries(SHOTS)){
  await s.send('Page.navigate', { url: `${server.origin}/stream-viewer.html?${def.q}&nolock&quiet&hud=1` });
  await s.waitFor('!!window.__edit && !!window.__stream && window.__stream.world.id === "clay"', { timeout: 60000, label: 'boot' });
  await s.evaluate(`(() => { __edit.look(${JSON.stringify(def.eye)}, ${def.yaw}, ${def.pitch}); __edit.mode(true, { lock: false }); return true; })()`);
  await settled(`${name} to stream`);
  const done = await s.evaluate(`(() => { let n = 0; for (const [kind, side, slot, dy, dp] of ${JSON.stringify(def.clicks)}){
      __edit.level(Math.log2(side)); __edit.slot(slot); __edit.look(${JSON.stringify(def.eye)}, ${def.yaw} + dy, ${def.pitch} + dp);
      if (__edit.step(kind)) n++; }
    __edit.level(2); __edit.slot(1); __edit.look(${JSON.stringify(def.eye)}, ${def.yaw}, ${def.pitch}); return n; })()`);
  await settled(`${name} to settle`);
  await new Promise(r => setTimeout(r, 1500));
  const { data } = await s.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `edit-${name}.png`), Buffer.from(data, 'base64'));
  console.log(name, done, 'clicks', JSON.stringify(await s.evaluate('__edit.state().bar')));
}
await browser.close(); await server.close();
