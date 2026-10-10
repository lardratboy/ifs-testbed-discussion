/* Screenshots of chunk-viewer.html for docs/expand-findings.md.
   node test/browser/chunk-shots.mjs [outdir]   (default docs/images)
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
};
const out = process.argv[2] || join(REPO_ROOT, 'docs/images');
const chrome = findChrome();
if (!chrome){ console.error('no Chrome found'); process.exit(1); }
const server = await serveStatic(), browser = await launchChrome(chrome), s = browser.session;
await s.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 640, deviceScaleFactor: 1, mobile: false });
for (const [name, q] of Object.entries(SHOTS)){
  await s.send('Page.navigate', { url: `${server.origin}/chunk-viewer.html?${q}` });
  await s.waitFor('!!window.__chunkViewer', { timeout: 120000 });
  const { data } = await s.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `chunk-${name}.png`), Buffer.from(data, 'base64'));
  console.log(name, JSON.stringify(await s.evaluate('window.__chunkViewer.stats')));
}
await browser.close(); await server.close();
