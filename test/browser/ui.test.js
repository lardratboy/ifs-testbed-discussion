/* The contact sheet's non-render surface after the radix-4 port: permalinks
   (including a v3 base-3 link, which must be refused rather than decoded),
   the JSON and OBJ exports, the isolated-cell label and the level keys.

   Downloads are intercepted in the page, as in block-showroom's
   marks.test.js: URL.createObjectURL keeps the Blob and the anchor's click is
   swallowed, so nothing is written to disk. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { findChrome, serveStatic, launchChrome, loadSheet } from './harness.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.TESTBED_PAGE || 'sol-v4-tower-contact-sheet.html';

let server, browser;
before(async () => {
  if (skip) return;
  server = await serveStatic();
  browser = await launchChrome(chrome);
  await browser.session.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function key(s, k){
  for (const type of ['keyDown', 'keyUp'])
    // only printable keys carry text; DevTools rejects text: 'Escape'
    await s.send('Input.dispatchKeyEvent', { type, key: k, text: type === 'keyDown' && k.length === 1 ? k : undefined });
}
async function click(s, x, y){
  for (const type of ['mousePressed', 'mouseReleased'])
    await s.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
}
const text = (s, id) => s.evaluate(`document.getElementById('${id}').innerText`);
async function intercept(s){
  await s.evaluate(`(() => {
    window.__download = null; window.__blob = null;
    URL.createObjectURL = blob => { window.__blob = blob; return 'blob:intercepted'; };
    HTMLAnchorElement.prototype.click = function(){ window.__download = this.download; };
  })()`);
}
const downloaded = s => s.evaluate(`window.__blob.text().then(text => ({ name: window.__download, text }))`);

test('a radix-4 permalink imports; a v3 link is refused by name', { skip }, async () => {
  const s = browser.session;
  // one level of all 64 bits, one of just the inner core (digit bytes 0..7 are octant 0's children)
  await loadSheet(s, `${server.origin}/${PAGE}?t=r4.2.ffffffffffffffff.0000000000000080`);
  assert.match(await text(s, 'labels'), /imported rule stack/);
  assert.match(await text(s, 'labels'), /L=2\s+side 16³\s+64 voxels/);

  await loadSheet(s, `${server.origin}/${PAGE}?t=6.ak8r.ak8r.ak8r.ak8r.ak8r.ak8r`);
  assert.doesNotMatch(await text(s, 'labels'), /imported/);
  assert.match(await text(s, 'toast'), /base-3 stack from v3/);
});

test('JSON export describes the radix-4 sheet, with real counts for graph rows', { skip }, async () => {
  const s = browser.session;
  await loadSheet(s, `${server.origin}/${PAGE}`);
  for (let i = 0; i < 3; i++) await key(s, 'a');          // shells -> Td -> polyhedra -> graph-directed
  await intercept(s);
  await key(s, 'j');
  await s.waitFor('window.__download', { label: 'json export' });
  const doc = JSON.parse((await downloaded(s)).text);
  assert.equal(doc.radix, 4);
  assert.equal(doc.axis, 'graph-directed');
  assert.deepEqual(doc.shells.sizes, [8, 24, 24, 8]);
  assert.equal(doc.rows.length, 6);
  const top = doc.rows[0];
  assert.equal(top.levels[0].side, 4);
  assert.ok(top.levels[1].voxels > 0, 'v3 wrote k^L = 0 for graph rows');
  assert.match(top.levels[0].stack, /^r4\.1\.ffffffffffffffff$/);
  assert.deepEqual(await s.evaluate('window.__errors'), []);
});

test('isolating a cell labels it; OBJ export of a rule row has the right voxel count', { skip }, async () => {
  const s = browser.session;
  await loadSheet(s, `${server.origin}/${PAGE}`);
  // first row (OFEV, all 64) x first column (L=1): the cell at the grid origin
  const r = await s.evaluate(`(() => { const e = [...document.querySelectorAll('.lbl.col')][0].getBoundingClientRect(); return { x: e.left + e.width/2 }; })()`);
  await click(s, r.x, 26 + 20);
  await sleep(200);
  const lbl = await text(s, 'labels');
  assert.match(lbl, /OFEV × L=1/);
  assert.match(lbl, /4³\s+k=64\s+dim 3\.0000\s+64 voxels\s+← bimoblock \(4³ node\)/);
  await intercept(s);
  await key(s, 'o');
  await s.waitFor('window.__download', { label: 'obj export' });
  const obj = (await downloaded(s)).text;
  assert.match(obj, /# levels 1\s+side 4\s+k 64/);
  assert.equal((obj.match(/^f /gm) || []).length, 6 * 16, 'a solid 4^3 has 6 x 16 exposed faces');
  assert.equal((obj.match(/^v( -?[\d.]+){6}$/gm) || []).length, 4 * 6 * 16, 'every vertex has x y z r g b');
  await key(s, 'Escape');
});

test('level keys rebuild the sheet from L=1..5 to 1..7 and back', { skip }, async () => {
  const s = browser.session;
  await loadSheet(s, `${server.origin}/${PAGE}`);
  assert.match(await text(s, 'hud'), /levels\s+1\.\.5/);
  await key(s, '='); await key(s, '=');
  assert.match(await text(s, 'hud'), /levels\s+1\.\.7/);
  await key(s, '=');                                    // capped at 7
  assert.match(await text(s, 'hud'), /levels\s+1\.\.7/);
  assert.match(await text(s, 'labels'), /16384³/);
  for (let i = 0; i < 6; i++) await key(s, '-');
  assert.match(await text(s, 'hud'), /levels\s+1\.\.2/, 'floor is 2: a brick needs a level pair');
  assert.deepEqual(await s.evaluate('window.__errors'), []);
});
