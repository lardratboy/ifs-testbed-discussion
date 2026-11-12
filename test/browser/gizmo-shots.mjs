/* Screenshots of the placement box, for docs/gizmo-log.md (docs/gizmo-plan.md step 2).
     node test/browser/gizmo-shots.mjs [outdir] [filter]   (default docs/images)
   It opens the knight's baked file through the page's own file input, goes to hills
   (D = 10) or the kit (D = 10), and drives the box with the real mouse and keys
   through DevTools: a move of the pointer (the ghost), a click (the box opens), a
   drag on a handle, a key, Enter. A shot is taken after each step named below, so
   the pictures are what the page drew for that input and not a state set by hand.

   The knight's file is made by
     node experiments/mesh-vdag.mjs test-3d-models/armored-knight-character/source/<id>.glb --D=8,10 --name=knight --out=worlds/scene
   (worlds/ is gitignored, as the assets are). Without it, the selftest's children
   stand in (a sphere, a torus), which show less of a turn. */
import { writeFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';

const FILE = process.env.GIZMO_FILE || 'worlds/scene/knight-d8.vdag';
const hasFile = existsSync(join(REPO_ROOT, FILE));
const out = process.argv[2] || join(REPO_ROOT, 'docs/images');
const only = process.argv[3] ? new RegExp(process.argv[3]) : null;
const chrome = findChrome();
if (!chrome){ console.error('no Chrome found'); process.exit(1); }
const server = await serveStatic(), browser = await launchChrome(chrome), s = browser.session;
s.ws.addEventListener('message', ({ data }) => {
  const m = JSON.parse(data);
  if (m.method === 'Runtime.exceptionThrown') console.error('page:', m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.error('page console:', m.params.args.map(a => a.value ?? a.description).join(' '));
});
const WIDTH = 1000, HEIGHT = 680;
await s.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
const J = JSON.stringify;
const st = () => s.evaluate('__edit.state()');
const settled = (label, timeout = 300000) => s.waitFor(`window.__stream && window.__stream.cut && window.__stream.missing === 0 && window.__stream.pending === 0 && window.__stream.holes === 0 && !__edit.state().editing && !__edit.state().pending`, { timeout, label });
const mouse = (type, x, y, button = 'none', extra = {}) => s.send('Input.dispatchMouseEvent', { type, x, y, button, buttons: { none: 0, left: 1, right: 2 }[button], clickCount: type === 'mouseMoved' ? 0 : 1, ...extra });
const move = (x, y, button = 'none') => mouse('mouseMoved', x, y, button);
const click = async (x, y, button = 'left', extra = {}) => { await move(x, y); await mouse('mousePressed', x, y, button, extra); await mouse('mouseReleased', x, y, button, extra); };
const drag = async (from, to, steps = 6) => {
  await move(...from); await mouse('mousePressed', ...from, 'left');
  for (let i = 1; i <= steps; i++) await move(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps, 'left');
};
const drop = to => mouse('mouseReleased', ...to, 'left');
const key = async (code, k = code) => {
  await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: k, windowsVirtualKeyCode: 0 });
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k });
};
const frames = n => s.evaluate(`new Promise(r => { let k = ${n}; const f = () => --k > 0 ? requestAnimationFrame(f) : r(true); requestAnimationFrame(f); })`);
const shot = async name => {
  if (only && !only.test(name)) return;
  await frames(4);
  const { data } = await s.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `gizmo-${name}.png`), Buffer.from(data, 'base64'));
  const b = (await st()).box;
  console.log(`${name}: ${b ? `box ${b.lo.join(',')}..${b.hi.join(',')} turn ${b.turn} scale ${b.scale}` : 'no box'}, ${(await st()).ops} drops`);
};
const handle = async id => (await s.evaluate('__edit.handles()')).find(h => h.id === id);

async function open(world, query, eye, yaw, pitch){
  await s.send('Page.navigate', { url: `${server.origin}/stream-viewer.html?world=shape:sphere&depth=6&nolock` });
  await s.waitFor(`!!window.__stream && !!window.__edit && window.__stream.world?.id === 'shape:sphere'`, { timeout: 120000, label: 'the viewer to boot' });
  if (hasFile){
    await s.evaluate(`(async () => {
      const dt = new DataTransfer();
      dt.items.add(new File([await (await fetch('/' + ${J(FILE)})).arrayBuffer()], ${J(basename(FILE))}));
      const input = document.getElementById('fileInput');
      input.files = dt.files; input.dispatchEvent(new Event('change'));
      return true;
    })()`);
    await s.waitFor(`/^file:/.test(window.__stream.world.id) && __edit.state().shelf >= 1`, { timeout: 300000, interval: 500, label: 'the file to open' });
  } else await s.evaluate('__edit.children().length');
  await s.evaluate(`(() => { ${query} return true; })()`);
  await s.waitFor(`window.__stream.world.id === ${J(world)} && __edit.state().editable`, { timeout: 300000, label: world });
  await s.evaluate(`(() => { __edit.look(${J(eye)}, ${yaw}, ${pitch}); return true; })()`);
  await settled(`${world} to stream`);
}
const pickWorld = (id, depth) => `const sel = document.getElementById('world'); sel.value = ${J(id)}; sel.dispatchEvent(new Event('change')); const d = document.getElementById('depth'); d.value = ${J(String(depth))}; d.dispatchEvent(new Event('change'));`;

/* Hills: the eye a little over the ground, looking across it. */
{
  await open('shape:hills', pickWorld('shape:hills', 10), [512, 500, 200], 0, -0.3);
  const top = await s.evaluate(`(() => { __edit.over(512.5, 260.5, 230, 0, -0.45); return __edit.view().eye; })()`);
  console.log('hills: the eye', top.map(v => Math.round(v)).join(', '));
  await settled('hills from the eye');
  await key('KeyB', 'b');
  await s.waitFor(`__edit.state().on`, { label: 'edit mode' });
  // The ghost follows the pointer.
  await move(540, 380);
  await shot('ghost');
  await click(540, 380);
  await s.waitFor(`!!__edit.state().box`, { label: 'the box to open' });
  await move(700, 200);
  await shot('open');
  // Pushed into the hill by the arrow on his feet, to show the buried part drawn faint, and back.
  { const h = await handle('arrow:y-');
    if (h){ const to = [h.px[0], h.px[1] + 60]; await drag(h.px, to, 8); await drop(to); await move(900, 120); await shot('buried');
            const h2 = await handle('arrow:y-'); if (h2){ const up = [h2.px[0], h2.px[1] - 60]; await drag(h2.px, up, 8); await drop(up); } } }
  // An arrow: to the side, held while the shot is taken.
  { const h = await handle('arrow:x-') ?? await handle('arrow:x+');
    if (h){ const to = [h.px[0] + 120, h.px[1] + 4]; await drag(h.px, to); await shot('arrow-held'); await drop(to); } }
  // A ring: a quarter turn about y.
  { const h = await handle('ring:y'), v = (await st()).box;
    if (h){ await move(...h.px); await shot('ring-hot'); await drag(h.px, [h.px[0] + 130, h.px[1] + 30]); await drop([h.px[0] + 130, h.px[1] + 30]); await move(820, 120); await shot('ring-turned'); }
    console.log('  the turn went from', v.turn, 'to', (await st()).box.turn); }
  // Tip it over with a key, mirror it, and back.
  await key('KeyI', 'i'); await shot('tipped');
  await key('KeyK', 'k'); await key('KeyM', 'm'); await shot('mirrored');
  await key('KeyM', 'm');
  // A corner: double it.
  { const hs = (await s.evaluate('__edit.handles()')).filter(h => h.kind === 'corner' && h.px), b = (await st()).box;
    const mid = await s.evaluate(`(() => { const b = __edit.state().box; return b.lo.map((v, i) => (v + b.hi[i]) / 2); })()`);
    // One that's on the page, pulled away from the opposite corner by the diagonal's length again.
    const h = hs.find(x => x.px[0] > 40 && x.px[0] < WIDTH - 40 && x.px[1] > 40 && x.px[1] < HEIGHT - 80);
    if (h){
      const far = await s.evaluate(`(() => { const b = __edit.state().box, bits = ${h.bits}; __edit.pointer(null); return [0, 1, 2].map(i => bits >> i & 1 ? b.lo[i] : b.hi[i]); })()`);
      const c = (await s.evaluate(`__edit.project(${J(far)})`)) ?? [WIDTH / 2, HEIGHT / 2], to = [h.px[0] + (h.px[0] - c[0]) * 0.9, h.px[1] + (h.px[1] - c[1]) * 0.9];
      await drag(h.px, to, 10); await shot('corner-held'); await drop(to); await move(900, 120); await shot('doubled');
    }
    console.log('  the scale went from', b.scale, 'to', (await st()).box.scale, 'about', mid.map(Math.round).join(',')); }
  // That box is closed (a corner pulled down grew it into the ground), and a new one is
  // opened, spun a quarter with a key, and baked.
  await key('Escape', 'Escape');
  await s.waitFor(`!__edit.state().box`, { label: 'Esc to close the box' });
  await click(540, 380);
  await s.waitFor(`!!__edit.state().box`, { label: 'a second box' });
  await key('KeyL', 'l');
  await move(900, 120);
  await key('Enter', 'Enter');
  await s.waitFor(`__edit.state().ops === 1 && !__edit.state().box`, { label: 'Enter to bake' });
  await settled('the bake to show');
  await move(300, 380);
  await shot('baked');
  // Z picks it back up.
  await key('KeyZ', 'z');
  await s.waitFor(`__edit.state().ops === 0 && __edit.state().box?.picked`, { label: 'Z to pick it up' });
  await settled('the undo to show');
  await move(900, 120);
  await shot('picked-up');
  await key('Enter', 'Enter');
  await settled('the second bake');
}

/* The kit: a wall, with "underside to the face". */
if (!only || only.test('kit')){
  await open('kit:1', `const k = document.getElementById('world'); k.value = 'kit:1'; k.dispatchEvent(new Event('change')); const d = document.getElementById('depth'); d.value = '12'; d.dispatchEvent(new Event('change'));`, [2000, 2400, 1200], 0.4, -0.5);
  await s.waitFor(`window.__stream.world.D === 12`, { timeout: 300000, label: 'the D = 12 kit' });
  await s.evaluate(`(() => { __edit.over(2100.5, 2100.5, 260, 0.5, -0.5); return true; })()`);
  await settled('the kit from the eye');
  await key('KeyB', 'b');
  await s.waitFor(`__edit.state().on`, { label: 'edit mode' });
  await move(520, 330);
  await shot('kit-ghost');
  await key('KeyV', 'v');
  await shot('kit-ghost-under');
  await click(520, 330);
  await s.waitFor(`!!__edit.state().box`, { label: 'the box to open' });
  await move(880, 140);
  await shot('kit-open');
}
await browser.close(); await server.close();
