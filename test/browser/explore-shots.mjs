/* Screenshots of the DAG explorer for docs/explore.md, into docs/images/explore-*.png
   (or the directory given): the D = 10 kit and the D = 10 caves, built here by their
   cores and written as .vdag files in a temp directory, then opened through the
   page's file input and driven by its real controls and clicks.

     node test/browser/explore-shots.mjs [outdir]

   Since §8's answers (§9 there): the kit's class graph, a class's copies boxed by
   pose, a Ctrl tooltip, and the caves' colour pyramid.

   Prints what each step showed. ~30 s on the GPU. */
import { writeFileSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';
import { writeVdag } from '../../vdag-core.js';
import { colourOf } from '../../colours.js';
import { kitDesc, buildKit } from '../../kit-core.js';
import { caveDesc, buildCaves } from '../../cave-core.js';

const OUT = process.argv[2] || join(REPO_ROOT, 'docs/images');
mkdirSync(OUT, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), 'explore-shots-'));
const put = async (file, w) => writeFileSync(join(dir, file), await writeVdag([w], { colourOf }));
const kd = kitDesc({ D: 10 }), k = buildKit(kd);
await put('kit-d10.vdag', { keys: k.store.snapshot().keys, root: k.root, D: 10, name: 'kit (D = 10)', colour: kd });
const cd = caveDesc({ D: 10 }), c = buildCaves(cd);
await put('caves-d10.vdag', { keys: c.store.snapshot().keys, root: c.root, D: 10, name: 'caves (D = 10)', colour: cd });

const server = await serveStatic(), browser = await launchChrome(findChrome()), s = browser.session;
const set = (id, v) => s.evaluate(`(() => { const c = document.getElementById('${id}'); if (c.type === 'checkbox') c.checked = ${JSON.stringify(v)}; else c.value = ${JSON.stringify(String(v))}; c.dispatchEvent(new Event(c.type === 'range' ? 'input' : 'change')); return true; })()`);
const idle = () => s.waitFor('__explore.idle()', { timeout: 120000, interval: 50, label: 'idle' });
async function click(x, y){
  const [l, t] = await s.evaluate('__explore.canvasBox()');
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
    await s.send('Input.dispatchMouseEvent', { type, x: l + x, y: t + y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
}
async function shot(name){
  await new Promise(r => setTimeout(r, 300));
  const { data } = await s.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT, `explore-${name}.png`), Buffer.from(data, 'base64'));
  const st = await s.evaluate('__explore.state()');
  console.log(`explore-${name}.png: ${st.graph ? `graph ${st.graph.lo}–${st.D}, ${st.graph.nodes} nodes, ${st.graph.edges} refs; ` : ''}${st.sel ? `picked ${st.sel.kind} ${st.sel.id}${st.sel.places ? `, ${st.sel.places} places` : ''}` : ''}`);
}
try {
  await s.send('Page.navigate', { url: `${server.origin}/explore/` });
  await s.waitFor('!!window.__explore', { label: 'boot' });
  await s.evaluate('(localStorage.clear(), true)');
  const { root } = await s.send('DOM.getDocument', { depth: 0 }), { nodeId } = await s.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#files' });
  await s.send('DOM.setFileInputFiles', { nodeId, files: [join(dir, 'kit-d10.vdag'), join(dir, 'caves-d10.vdag')] });
  await idle();
  await shot('kit');
  // From level 4 up, sized by places; the root by its dot, then down the panel's buttons.
  await s.evaluate(`(document.querySelectorAll('#levels tr[data-level="4"]')[0].click(), true)`);
  await set('nodeSize', 'places');
  const st = await s.evaluate('__explore.state()');
  let p = await s.evaluate(`__explore.screenOf(${st.root})`);
  await click(p[0], p[1]);
  for (let k = 0; k < 6; k++){
    const kids = (await s.evaluate('__explore.state()')).sel.children;
    if (!kids.length) break;
    const pick = kids[kids.length >> 1].id;
    await s.evaluate(`(document.querySelector('#sel [data-node="${pick}"]').click(), true)`);
  }
  await shot('kit-places');
  await set('layout', 'grid');
  await shot('kit-grid');
  await set('layout', 'place');
  await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  // A cell, its path and its chunk's stamp, then the job's records in place.
  await set('showChunks', true);
  const [, , w, h] = await s.evaluate('__explore.canvasBox()');
  await click(w / 2, h * 0.72);
  if ((await s.evaluate('__explore.state()')).sel?.chunk){
    await s.evaluate(`(document.getElementById('job').click(), true)`);
    await idle();
  }
  await shot('kit-path');
  await set('showGraph', false); await set('copies', true);
  await s.evaluate('(__explore.frame(), true)');
  await shot('kit-chunks');
  await set('showChunks', false); await set('lod', 6); await idle(); await set('showOrder', true);
  await shot('kit-order');
  // The class graph (§9.1): from level 3 up, a class with the most copies picked, its copies boxed by pose; then a tooltip.
  await set('showOrder', false); await set('showGraph', true); await set('lod', 3); await idle();
  await s.evaluate(`(document.querySelectorAll('#levels tr[data-level="3"]')[0].click(), true)`);
  await set('layout', 'class'); await set('nodeColour', 'members');
  await s.evaluate('(__explore.frame(), true)');
  await shot('kit-classes');
  await s.evaluate(`(document.getElementById('posesBox').scrollIntoView(), true)`);
  await shot('kit-poses');
  await s.evaluate(`(document.querySelector('aside').scrollTop = 0, true)`);
  const target = await s.evaluate(`__explore.mostCopies(4)`);
  if (target){
    await s.evaluate(`(() => { const b = document.createElement('button'); b.dataset.cls = ${target.cls}; document.getElementById('sel').append(b); b.click(); return true; })()`);
    await shot('kit-class-copies');
    const q = await s.evaluate(`__explore.screenOf(${target.rep})`);
    const [l, t] = await s.evaluate('__explore.canvasBox()');
    await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: l + q[0], y: t + q[1], button: 'none', buttons: 0, modifiers: 2 });
    await s.waitFor('__explore.state().tip !== null', { timeout: 10000, label: 'the tooltip' });
    await shot('kit-tip');
    await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: l + q[0], y: t + q[1], button: 'none', buttons: 0, modifiers: 0 });
  }
  await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await set('layout', 'place'); await set('nodeColour', 'field');
  // The colour pyramid (§9.2) of the caves, the references off.
  await s.evaluate(`(document.querySelector('[data-file="1"]').click(), true)`);
  await s.waitFor('__explore.state().current === 1 && __explore.idle()', { timeout: 120000, label: 'the caves' });
  await set('showRefs', false); await set('showPyramid', true); await idle();
  await s.evaluate('(__explore.frame(), true)');
  await shot('caves-pyramid');
  await set('showGraph', false); await set('showWorld', false);
  await shot('caves-pyramid-alone');
  await set('showGraph', true); await set('showWorld', true); await set('showRefs', true); await set('showPyramid', false);
  await s.evaluate(`(document.querySelector('[data-file="0"]').click(), true)`);
  await s.waitFor('__explore.state().current === 0 && __explore.idle()', { timeout: 120000, label: 'the kit again' });
  await s.evaluate(`(document.querySelector('[data-file="1"]').click(), true)`);
  await s.waitFor('__explore.state().current === 1 && __explore.idle() && __explore.nodeField(__explore.state().root) !== null', { timeout: 120000, label: 'the caves' });
  await shot('caves');
} finally {
  await browser.close(); await server.close();
  rmSync(dir, { recursive: true, force: true });
}
