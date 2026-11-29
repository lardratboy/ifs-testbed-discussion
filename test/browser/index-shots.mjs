/* Thumbnails for the front page (index.html): `node test/browser/index-shots.mjs [outdir] [filter]`
   opens every page index.html links to in headless Chrome on the GPU,
   waits for it to settle, and writes `index/<name>.jpg` (beside index.html, not in docs/,
   which isn't deployed) at
   1280 × 800 (sips then halves it to 640 × 400, so the front page loads
   15 small pictures, not 15 of the docs' PNGs at half a megabyte each).

   A wait is a fixed time, not a convergence test: these are pictures, and
   a frame a second early only shows a coarser lod. The films are paused at
   a chosen second (`?t=…&paused`) so a regenerated thumbnail is the same
   frame. The converters are the exception: they're shot once every depth's
   world card has landed (`worlds`), scrolled just far enough to show the
   whole of their job's card (`scroll`), since an empty drop zone says
   nothing and the card's previews are the picture. Scrollbars are hidden: a page taller than
   the window drew one down the right edge of its thumbnail. */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

const out = process.argv[2] || join(REPO_ROOT, 'index');
const filter = process.argv[3] || '';
mkdirSync(out, { recursive: true });

// [name, url, ms to wait after load, a file for the page's #files (gitignored ones skipped if missing),
//  { worlds: world cards to wait for, scroll: the element scrolled into view, its bottom 16 px up }]
// The arena's picture is its own shots.mjs's blast (a rocket mid-explosion
// needs the page driven by __destroy, and a fixed wait would show the card),
// so run destroy/test/browser/shots.mjs first when the arena changes. The
// painter's is its own too (an empty editor is an empty cube): run
// editor/test/browser/shots.mjs, which paints a scene with the page's tools.
const COPIES = [['destroy', 'destroy/images/destroy-blast.jpg'], ['editor', 'editor/images/editor.jpg']];
const PAGES = [
  ['stream-viewer', 'stream-viewer.html?world=city:1', 20000],
  ['explore', 'explore/index.html', 3000, 'worlds/kit-d10.vdag'],
  ['export', 'export/index.html', 3000, 'worlds/scene/knight-d10.vdag'],
  ['convert', 'convert/index.html', 2000, 'test-3d-models/convert/stylized_barbarian.glb', { worlds: 2, scroll: '.job' }],
  ['vdb', 'vdb/index.html', 2000, 'vdb/test/fixtures/blender-smoke-blosc.vdb', { worlds: 2, scroll: '.job' }],
  ['animation', 'animation/index.html?t=95&paused', 8000],
  ['renderanim', 'renderanim/index.html?t=200&paused', 8000],
  ['renderer-explainer', 'renderer-explainer.html', 8000],
  ['lod-explainer', 'lod-explainer.html', 6000],
  ['colorfields-explainer', 'colorfields-explainer.html', 6000],
  ['dagskits-explainer', 'dagskits-explainer.html', 6000],
  ['sol-v4', 'sol-v4-tower-contact-sheet.html', 6000],
  ['sol-v3', 'sol-v3-tower-contact-sheet.html', 6000],
  ['chunk-viewer', 'chunk-viewer.html', 6000],
];

for (const [name, from] of COPIES){
  if (filter && !name.includes(filter)) continue;
  execFileSync('sips', ['-Z', '640', '-s', 'format', 'jpeg', '-s', 'formatOptions', '80', join(REPO_ROOT, from), '--out', join(out, `${name}.jpg`)], { stdio: 'ignore' });
  console.log('copied', name);
}
const server = await serveStatic(), browser = await launchChrome(findChrome()), s = browser.session;
await s.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await s.send('Emulation.setScrollbarsHidden', { hidden: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const evaluate = async expression => (await s.send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
for (const [name, url, wait, world, opt = {}] of PAGES){
  if (filter && !name.includes(filter)) continue;
  await s.send('Page.navigate', { url: `${server.origin}/${url}` });
  await sleep(wait);
  if (world && existsSync(join(REPO_ROOT, world))){
    const { root } = await s.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await s.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#files' });
    await s.send('DOM.setFileInputFiles', { nodeId, files: [join(REPO_ROOT, world)] });
    if (opt.worlds){
      const until = Date.now() + 300000;
      while (await evaluate(`document.querySelectorAll('.world').length`) < opt.worlds && Date.now() < until) await sleep(500);
      await sleep(500);
    } else await sleep(10000);
    if (opt.scroll) await evaluate(`(e => e && scrollTo(0, Math.max(0, e.getBoundingClientRect().bottom + scrollY + 16 - innerHeight)))(document.querySelector(${JSON.stringify(opt.scroll)}))`);
    await sleep(300);
  } else if (world) console.log(`(${world} missing: ${name} shot empty)`);
  const { data } = await s.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
  const file = join(out, `${name}.jpg`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  execFileSync('sips', ['-Z', '640', '-s', 'formatOptions', '80', file], { stdio: 'ignore' });
  console.log('wrote', name);
}
await browser.close(); await server.close();
