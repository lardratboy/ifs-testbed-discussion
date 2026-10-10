/* Screenshots of chunk-viewer.html for docs/expand-findings.md.
   node test/browser/chunk-shots.mjs [outdir] [filter]   (default docs/images)
   Each shot is a query string; the file is chunk-<name>.png. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

const SHOTS = {
  'gyroid-pose':      'shape=gyroid&R=128&color=1',
  'sphere-chunks':    'shape=sphere&R=256&color=2',
  'torus-pose':       'shape=torus&R=128&color=1',
  'gyroid-lod2':      'shape=gyroid&R=256&lod=2&color=0',
  'terrain-chunks':   'shape=terrain&R=256&color=2',
  // Step 3b (docs/coverage-findings.md): each lod rule on the two thin
  // shapes, at lod 3 where the rules disagree most.
  ...Object.fromEntries(['any', 'majority', 'volume', 'opacity', 'adaptive'].flatMap(rule => [
    [`gyroid-lod3-${rule}`, `shape=gyroid&R=256&lod=3&color=0&rule=${rule}`],
    [`shell-lod3-${rule}`,  `shape=shell&R=256&lod=3&color=0&rule=${rule}`],
  ])),
  // Step 6 (docs/attrs-findings.md): every shape's colour field, and the
  // coarse mean at lod 3 descending 0, 1 and 3 levels (3 is exact).
  ...Object.fromEntries(['sphere', 'shell', 'torus', 'half-space', 'terrain', 'gyroid', 'box', 'blob'].map(n =>
    [`attr-${n}`, `shape=${n}&R=256&color=4`])),
  ...Object.fromEntries([0, 1, 3].map(m => [`attr-terrain-lod3-mean${m}`, `shape=terrain&R=256&lod=3&color=4&rule=adaptive&mean=${m}`])),
};
const out = process.argv[2] || join(REPO_ROOT, 'docs/images');
const chrome = findChrome();
if (!chrome){ console.error('no Chrome found'); process.exit(1); }
const server = await serveStatic(), browser = await launchChrome(chrome), s = browser.session;
await s.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 640, deviceScaleFactor: 1, mobile: false });
const only = process.argv[3] ? new RegExp(process.argv[3]) : null;
for (const [name, q] of Object.entries(SHOTS)){
  if (only && !only.test(name)) continue;
  await s.send('Page.navigate', { url: `${server.origin}/chunk-viewer.html?${q}` });
  await s.waitFor('!!window.__chunkViewer', { timeout: 120000 });
  const { data } = await s.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `chunk-${name}.png`), Buffer.from(data, 'base64'));
  console.log(name, JSON.stringify(await s.evaluate('window.__chunkViewer.stats')));
}
await browser.close(); await server.close();
