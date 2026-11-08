/* Screenshots of fliers in stream-viewer.html for docs/actors-log.md.
   node test/browser/actor-shots.mjs [outdir] [filter]   (default docs/images)
   Since step 3 they have bodies, and the files are actors-bodies-*.png; step 2's
   actors-*.png (boxes) are kept for its log.
   Each shot opens the viewer with ?actors=100, lets the view converge, then
   lets the fliers fly another 60 ticks before the capture. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

const SHOTS = {
  'clay':  'world=clay&clay=12,64,block,1&eye=2150,2140,2150&yaw=-2.356&pitch=-0.35',
  'kit':   'world=kit:1&kit=12&eye=1200,700,1200&yaw=0.78&pitch=-0.45',
  'caves': 'world=caves:1&depth=10&ray=off',
};
const out = process.argv[2] || join(REPO_ROOT, 'docs/images');
const chrome = findChrome();
if (!chrome) throw new Error('no Chrome');
const server = await serveStatic(), browser = await launchChrome(chrome), s = browser.session;
await s.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 600, deviceScaleFactor: 1, mobile: false });
const only = process.argv[3] ? new RegExp(process.argv[3]) : null;
for (const [name, q] of Object.entries(SHOTS)){
  if (only && !only.test(name)) continue;
  // ?quiet: no drawing until converged, so admission isn't held to SwiftShader's
  // frame rate. The fliers tick meanwhile (no draw needed), then fly on a little.
  await s.send('Page.navigate', { url: `${server.origin}/stream-viewer.html?${q}&actors=100&quiet` });
  await s.waitFor('window.__stream && window.__stream.cut && window.__stream.missing === 0 && window.__stream.pending === 0 && window.__stream.holes === 0',
                  { timeout: 600000, label: `${name} to converge` });
  const t0 = await s.evaluate('window.__stream.actors.t');
  await s.waitFor(`window.__stream.actors.t > ${t0 + 60}`, { timeout: 300000, label: `${name}'s fliers to fly` });
  const { data } = await s.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `actors-bodies-${name}.png`), Buffer.from(data, 'base64'));
  console.log(name, JSON.stringify((await s.evaluate('window.__stream')).actors));
}
await browser.close(); await server.close();
