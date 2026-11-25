/* vdb/index.html, the OpenVDB converter's page, by its real controls: the
   file input (DevTools' setFileInputFiles), a drop (a DragEvent carrying
   Files), the depth boxes, the colour bits, sampling and up menus, a file's
   own choices (grid, solid, threshold, colour) and "again", cancel, remove,
   the settings across a reload; the gamma box (linear colour as it stands),
   and a point grid with what a point fills and the opacity (README
   questions 1 and 5, 2026-11-24).

   Every file the page makes must be the bytes vdb-convert.js makes in Node
   for the same file and settings, which vdb/test/vdb-convert.test.js holds
   to its dense oracle. So this holds the worker, its File reads (in pieces,
   vdb-core's fileSource) and the wiring.

   Then mutants of the page's wiring (MUTANTS), each a copy written beside it
   as vdb/mutant-vdb-<k>.html (gitignored), which the same run must fail. A
   mutant's text must occur exactly once in the page. VDB_PAGE picks the page. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from '../../../test/browser/harness.js';
import { convertVdb } from '../../vdb-convert.js';
import { bytesSource } from '../../vdb-core.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.VDB_PAGE || 'vdb/index.html';
const FIX = join(REPO_ROOT, 'vdb', 'test', 'fixtures');
let server, browser, consoleErrors = [];

before(async () => {
  if (skip) return;
  server = await serveStatic();
  browser = await launchChrome(chrome);
  browser.session.ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
    if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
});
after(async () => { await browser?.close(); await server?.close(); });

const fixture = f => new Uint8Array(readFileSync(join(FIX, f)));
const node = (f, opts) => convertVdb(bytesSource(fixture(f)), { name: f.replace(/\.vdb$/, ''), ...opts });
async function setDepths(s, want){
  await s.evaluate(`(() => { for (const D of [6, 7, 8, 9, 10, 'native']){ const c = document.getElementById('d' + D); if (c.checked !== ${JSON.stringify(want)}.includes(D)) c.click(); } return true; })()`);
}
async function setSelect(s, sel, v){
  await s.evaluate(`(() => { const c = document.querySelector(${JSON.stringify(sel)}); c.value = ${JSON.stringify(v)}; c.dispatchEvent(new Event('change')); return c.value === ${JSON.stringify(v)}; })()`);
}
async function pick(s, path){
  const { root } = await s.send('DOM.getDocument', { depth: 0 }), { nodeId } = await s.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#files' });
  await s.send('DOM.setFileInputFiles', { nodeId, files: [path] });
}
async function drop(s, files){
  await s.evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, data] of ${JSON.stringify(files)}){
      const t = atob(data), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
      dt.items.add(new File([u], name));
    }
    for (const type of ['dragenter', 'dragover', 'drop']) document.getElementById('drop').dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    return true;
  })()`);
}
const jobs = s => s.evaluate('__vdb.jobs()');
async function settled(s, n, label){
  await s.waitFor(`__vdb.idle() && __vdb.jobs().length === ${n}`, { timeout: 120000, label });
  return (await jobs(s))[n - 1];
}
async function expectSame(s, i, expected, what){
  const js = await jobs(s);
  assert.equal(js[i].worlds.length, expected.worlds.length, `${what}: ${js[i].worlds.length} files, not ${expected.worlds.length}`);
  for (const [k, w] of expected.worlds.entries()){
    const got = Buffer.from(await s.evaluate(`__vdb.bytes(${i}, ${k})`), 'base64');
    assert.equal(js[i].worlds[k].file, w.file, `${what}: file ${k}'s name`);
    assert.ok(Buffer.compare(got, Buffer.from(w.bytes)) === 0, `${what}, ${w.file}: not Node's bytes`);
  }
}
// The i-th job's card: pictures lit, links, its choices.
const card = (s, i) => s.evaluate(`(() => {
  const c = [...document.querySelectorAll('.job')].filter(e => e.querySelector('.name'))[${i}], cvs = [...c.querySelectorAll('.world canvas')];
  const lit = cvs.map(v => { const d = v.getContext('2d').getImageData(0, 0, v.width, v.height).data; let n = 0; for (let k = 3; k < d.length; k += 4) n += d[k] > 0; return n; });
  const sel = q => c.querySelector('.choices').querySelectorAll('select')[q];
  return { lit, links: [...c.querySelectorAll('.world a')].map(a => a.download), grids: c.querySelector('.grids').textContent, choices: !c.querySelector('.choices').hidden,
           gridOptions: [...sel(0).options].map(o => o.value), grid: sel(0).value, rule: sel(1).value, colour: sel(2).value, threshold: c.querySelector('.choices input').value,
           rules: [...sel(1).options].filter(o => !o.disabled).map(o => o.value), colours: [...sel(2).options].map(o => o.value), thresholdShown: !c.querySelector('.choices input').parentElement.hidden };
})()`);
const choice = (i, q) => `[...document.querySelectorAll('.job')].filter(e => e.querySelector('.name'))[${i}].querySelector('.choices').querySelectorAll('${q}')`;

async function drive(s, page){
  consoleErrors = [];
  await s.send('Page.navigate', { url: `${server.origin}/${page}` });
  await s.waitFor('!!window.__vdb', { timeout: 30000, label: 'the vdb page to boot' });
  await s.evaluate('(localStorage.clear(), true)');
  await s.send('Page.reload', {});
  await s.waitFor('!!window.__vdb', { timeout: 30000, label: 'the vdb page to boot again' });

  // 1. Blender's smoke picked: D = 6 and native, six bits; z-up, coloured by its channels over density.
  await setDepths(s, [6, 'native']);
  await pick(s, join(FIX, 'blender-smoke-blosc.vdb'));
  let j = await settled(s, 1, 'the picked file');
  assert.equal(j.state, 'done', `the picked file: ${j.state} ${j.error ?? ''}`);
  await expectSame(s, 0, await node('blender-smoke-blosc.vdb', { depths: [6, 'native'], bits: 6 }), 'the picked file');
  let c = await card(s, 0);
  assert.ok(c.lit.length === 2 && c.lit.every(n => n > 50), `pictures not drawn: ${c.lit}`);
  assert.deepEqual(c.links, ['blender-smoke-blosc-d6.vdag', 'blender-smoke-blosc-native-d4.vdag']);
  assert.ok(c.choices, 'the choices shown');
  assert.equal(c.grid, 'density'); assert.equal(c.rule, 'above'); assert.equal(c.threshold, '0.05');
  assert.equal(c.colour, 'rgb:color_r,color_g,color_b/density');
  assert.ok(c.gridOptions.includes('flame') && c.gridOptions.includes('velocity'));
  assert.match(j.about, /file format 224 .* 8 grids · z-up · solid 10 × 10 × 11/);
  assert.match(c.grids, /▸ density: float \(half\), fog volume, 1,327 active/);

  // 2. Its own choices changed, and the settings, then again: flame, heat from temperature, D = 7 at eight bits, nearest.
  await setSelect(s, '#bits', '8'); await setSelect(s, '#sampling', 'nearest'); await setDepths(s, [7]);
  await s.evaluate(`(() => { const [g, , cl] = ${choice(0, 'select')}; g.value = 'flame'; g.dispatchEvent(new Event('change')); cl.value = 'heat:temperature'; cl.dispatchEvent(new Event('change')); return true; })()`);
  c = await card(s, 0);
  assert.equal(c.rule, 'above', 'a new grid takes its own rule'); assert.equal(c.threshold, '0.05');
  await s.evaluate(`(() => { const i = ${choice(0, 'input')}[0]; i.value = '0.02'; i.dispatchEvent(new Event('change')); return true; })()`);
  await s.evaluate(`[...document.querySelectorAll('.job')].filter(e => e.querySelector('.name'))[0].querySelector('.buttons').children[1].click()`);
  j = await settled(s, 1, 'again');
  assert.equal(j.state, 'done', `again: ${j.error ?? ''}`);
  await expectSame(s, 0, await node('blender-smoke-blosc.vdb', { depths: [7], bits: 8, sampling: 'nearest', grid: 'flame', mode: 'above', threshold: 0.02, colour: 'heat:temperature' }), 'again with new choices');

  // 3. A drop: pyopenvdb's grids (the sphere, no colour), D = 6, up forced to z.
  await setDepths(s, [6]); await setSelect(s, '#bits', '6'); await setSelect(s, '#sampling', 'trilinear'); await setSelect(s, '#up', 'z');
  // (Another file first: the drop takes the .vdb out of everything dropped.)
  await drop(s, [['notes.txt', Buffer.from('x').toString('base64')], ['pyvdb-grids.vdb', Buffer.from(fixture('pyvdb-grids.vdb')).toString('base64')]]);
  j = await settled(s, 2, 'the dropped file');
  assert.equal(j.state, 'done', `the dropped file: ${j.error ?? ''}`);
  await expectSame(s, 1, await node('pyvdb-grids.vdb', { depths: [6], up: 'z' }), 'the dropped file');
  c = await card(s, 1);
  assert.equal(c.grid, 'sphere'); assert.equal(c.rule, 'inside'); assert.equal(c.colour, 'none');
  // A grid of another kind brings its own rule and threshold, and back.
  const pickGrid = g => s.evaluate(`(() => { const [x] = ${choice(1, 'select')}; x.value = '${g}'; x.dispatchEvent(new Event('change')); return true; })()`);
  await pickGrid('density'); c = await card(s, 1);
  assert.deepEqual([c.rule, c.threshold], ['above', '0.05'], 'the fog\'s own rule');
  await pickGrid('sphere'); c = await card(s, 1);
  assert.deepEqual([c.rule, c.threshold], ['inside', '0'], 'the sphere\'s own rule');

  // 4. A failure keeps the choices: nothing in the sphere is below −50.
  await s.evaluate(`(() => { const i = ${choice(1, 'input')}[0]; i.value = '-50'; i.dispatchEvent(new Event('change')); return true; })()`);
  await s.evaluate(`[...document.querySelectorAll('.job')].filter(e => e.querySelector('.name'))[1].querySelector('.buttons').children[1].click()`);
  j = await settled(s, 2, 'a failure');
  assert.equal(j.state, 'failed'); assert.match(j.error, /nothing in sphere is solid/);
  assert.ok((await card(s, 1)).choices, 'choices kept after a failure');

  // 5. Not a .vdb: refused, nothing queued.
  await drop(s, [['notes.txt', Buffer.from('x').toString('base64')]]);
  await s.waitFor(`[...document.querySelectorAll('.job .status.bad')].some(e => /not a \\.vdb: notes\\.txt/.test(e.textContent))`, { label: 'the refusal' });
  assert.equal((await jobs(s)).length, 2);

  // 6. Cancel mid-build (D = 10, seconds), then remove it.
  await setDepths(s, [10]); await setSelect(s, '#up', 'auto');
  await pick(s, join(FIX, 'blender-smoke-zip.vdb'));
  await s.waitFor(`__vdb.jobs().length === 3 && __vdb.jobs()[2].state === 'running' && /D = 10/.test(__vdb.jobs()[2].status)`, { timeout: 60000, label: 'the D = 10 build to start' });
  await s.evaluate(`[...document.querySelectorAll('.job')].filter(e => e.querySelector('.name'))[2].querySelector('.buttons').children[2].click()`);
  j = await settled(s, 3, 'cancelled');
  assert.equal(j.state, 'cancelled'); assert.equal(j.worlds.length, 0);
  await s.evaluate(`[...document.querySelectorAll('.job')].filter(e => e.querySelector('.name'))[2].querySelector('.buttons').children[3].click()`);
  assert.equal((await jobs(s)).length, 2, 'removed');

  // 7. Gamma off: Blender's channels as they stand.
  const tick = (id, on) => s.evaluate(`(() => { const c = document.getElementById('${id}'); if (c.checked !== ${on}) c.click(); return c.checked; })()`);
  await setDepths(s, [6]); await tick('gamma', false);
  await pick(s, join(FIX, 'blender-smoke-blosc.vdb'));
  j = await settled(s, 3, 'gamma off');
  assert.equal(j.state, 'done', `gamma off: ${j.error ?? ''}`);
  await expectSame(s, 2, await node('blender-smoke-blosc.vdb', { depths: [6], gamma: false }), 'gamma off');
  assert.match(j.status, /linear colour as it stands/);

  // 8. A point grid: balls of radius 1½, points under 0.3 dropped, D = 6 and native, gamma on again.
  await tick('gamma', true); await setDepths(s, [6, 'native']); await setSelect(s, '#point', 'ball:1');
  await s.evaluate(`(() => { const i = document.getElementById('opacity'); i.value = '0.3'; i.dispatchEvent(new Event('change')); return true; })()`);
  await pick(s, join(FIX, 'ovdb-points.vdb'));
  j = await settled(s, 4, 'the point grid');
  assert.equal(j.state, 'done', `the point grid: ${j.error ?? ''}`);
  await expectSame(s, 3, await node('ovdb-points.vdb', { depths: [6, 'native'], point: { shape: 'ball', r: 1 }, opacity: 0.3 }), 'the point grid');
  c = await card(s, 3);
  assert.equal(c.grid, 'cloud'); assert.equal(c.rule, 'points'); assert.equal(c.colour, 'attr:Cd');
  assert.deepEqual(c.rules, ['points'], 'a point grid\'s one rule'); assert.ok(!c.thresholdShown, 'no threshold for points');
  assert.deepEqual(c.colours, ['none', 'attr:Cd', 'attr:N']);
  assert.match(c.grids, /▸ cloud: points: P, Cd, N, pscale, Alpha, id, w, density, name, __group/);
  assert.match(j.about, /file format 225 .* 4,000 points \(2,8\d\d kept\) in 51 leaves.* a point a ball of radius 1½/);
  // Another grid of the file, its colour from its own Cd as it stands, again.
  await s.evaluate(`(() => { const [g, , cl] = ${choice(3, 'select')}; g.value = 'plain'; g.dispatchEvent(new Event('change')); return true; })()`);
  await s.evaluate(`[...document.querySelectorAll('.job')].filter(e => e.querySelector('.name'))[3].querySelector('.buttons').children[1].click()`);
  j = await settled(s, 4, 'another point grid');
  assert.equal(j.state, 'done', `another point grid: ${j.error ?? ''}`);
  await expectSame(s, 3, await node('ovdb-points.vdb', { depths: [6, 'native'], point: { shape: 'ball', r: 1 }, opacity: 0.3, grid: 'plain', mode: 'points', colour: 'attr:Cd' }), 'another point grid');
  assert.match(j.notes, /no Alpha or opacity attribute/);

  // 9. The settings across a reload.
  await setDepths(s, [8, 'native']); await setSelect(s, '#bits', '8'); await setSelect(s, '#sampling', 'nearest'); await setSelect(s, '#up', 'y');
  await tick('gamma', false); await setSelect(s, '#point', 'cube:2');
  await s.evaluate(`(() => { const i = document.getElementById('opacity'); i.value = '0.25'; i.dispatchEvent(new Event('change')); return true; })()`);
  await s.send('Page.reload', {});
  await s.waitFor('!!window.__vdb', { timeout: 30000, label: 'the page after a reload' });
  const kept = await s.evaluate(`({ depths: [6, 7, 8, 9, 10, 'native'].filter(D => document.getElementById('d' + D).checked), bits: document.getElementById('bits').value, sampling: document.getElementById('sampling').value, up: document.getElementById('up').value,
                                     gamma: document.getElementById('gamma').checked, point: document.getElementById('point').value, opacity: document.getElementById('opacity').value })`);
  assert.deepEqual(kept, { depths: [8, 'native'], bits: '8', sampling: 'nearest', up: 'y', gamma: false, point: 'cube:2', opacity: '0.25' });
  assert.deepEqual(consoleErrors, [], 'console errors');
}

test('vdb page: picked and dropped files make Node\'s bytes; choices, again, failure, cancel, remove, settings', { skip, timeout: 300000 }, async () => {
  await drive(browser.session, PAGE);
});

const MUTANTS = [
  ['the depth boxes ignored', 'depths: ALL.filter(D => document.getElementById(`d${D}`).checked), bits', 'depths: [6, \'native\'], bits'],
  ['eight bits ignored', 'bits: +bitsSel.value, sampling', 'bits: 6, sampling'],
  ['sampling ignored', 'sampling: samplingSel.value, up', 'sampling: \'trilinear\', up'],
  ['up ignored', 'up: upSel.value,', 'up: \'auto\','],
  ['the file\'s choices not sent', 'w.postMessage({ vdb: job.file, name: job.name, ...job.s, ...job.pick });', 'w.postMessage({ vdb: job.file, name: job.name, ...job.s });'],
  ['a new grid keeps the old rule', 'if (sh){ job.ruleSel.value = sh.mode; job.thrIn.value = String(sh.threshold); }', ''],
  ['the threshold not read', 'threshold: pts ? null : Number.isFinite(t) ? t : null,', 'threshold: null,'],
  ['again keeps the old settings', 'job.again.onclick = () => { reset(job, settings()); next(); };', 'job.again.onclick = () => { reset(job, job.s); next(); };'],
  ['a drop takes one file', 'const all = [...list], files', 'const all = [...list].slice(0, 1), files'],
  ['cancel does nothing', "if (job.state !== 'running' && job.state !== 'waiting') return;", 'return;'],
  ['no picture', 'if (w.thumb){', 'if (false){'],
  ['saved depths not read', 'const chosen = new Set(Array.isArray(saved.depths) ? saved.depths.filter(d => ALL.includes(d)) : [8, 10]);', 'const chosen = new Set([8, 10]);'],
  ['the file\'s name with .vdb', "name: job.name, ...job.s", "name: job.file.name, ...job.s"],
  ['gamma ignored', 'gamma: gammaBox.checked,', 'gamma: true,'],
  ['a point\'s fill ignored', 'point: { shape, r: +r },', "point: { shape: 'cube', r: 0 },"],
  ['opacity ignored', 'opacity: opacityOf() }; };', 'opacity: 0 }; };'],
  ['a volume\'s rules offered for points', "for (const o of job.ruleSel.options) o.disabled = (o.value === 'points') !== pts;", ''],
  ['saved gamma not read', "if (typeof saved.gamma === 'boolean') gammaBox.checked = saved.gamma;", ''],
  ['saved opacity not read', 'if (Number.isFinite(saved.opacity) && saved.opacity >= 0 && saved.opacity <= 1) opacityIn.value = String(saved.opacity);', ''],
];
test('the vdb page test catches every mutant of the page', { skip, timeout: 900000 }, async t => {
  const src = readFileSync(join(REPO_ROOT, PAGE), 'utf8'), at = PAGE.replace(/[^/]*$/, '');
  for (const [k, [name, from, to]] of MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `${at}mutant-vdb-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      let caught = null;
      try { await drive(browser.session, file); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});
