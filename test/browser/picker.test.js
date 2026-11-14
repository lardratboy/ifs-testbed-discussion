/* The world menu and the row picker in stream-viewer.html, by real input
   (docs/world-picker.md).

   The menu held sol-v4's 194 testbed rows as 194 options. It holds one entry for
   them now ("all 194 rows…", plus the row on screen if it's one), which opens a
   panel: a filter, a section an axis, the rows that come in fill variants as a
   table. What the panel must show is worked out here from sol-v4's own core in
   Node (testbed-rows.js's rowsOf, sliced from the page's HTML, as the viewer does),
   not read back from the page:
     - every row once, as a button naming row:<its index>, in its axis's section;
     - the row on screen highlighted, the filter focused;
     - a filter of words keeps exactly the rows whose axis, name and variant hold
       every word, and the axes' chips with them; none, and it says so;
     - Enter takes the first row shown, in the rows' order; a click on a button
       takes that one (scrolled to by its axis's chip, a real click); either way
       the panel closes and the menu shows the row;
     - while it's open the page's keys don't fly the camera (a held W, with the
       focus on one of the panel's buttons); Esc closes it, and so does a click
       on the dimmed page around it;
     - a world that isn't a row leaves the menu with the entry alone.
   Then mutants of the page (PICKER_MUTANTS), each a copy that must fail the run.
   STREAM_PAGE picks the page. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, serveStatic, launchChrome, REPO_ROOT } from './harness.js';
import { sliceCore, rowsOf, AXIS_NAMES } from '../../testbed-rows.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (TESTBED_CHROME=/path/to/chrome to point at one, =0 to skip)';
const PAGE = process.env.STREAM_PAGE || 'stream-viewer.html';
const QUERY = 'world=row:146&depth=6&workers=2&ray=off';
const ROWS = rowsOf(sliceCore(readFileSync(join(REPO_ROOT, 'sol-v4-tower-contact-sheet.html'), 'utf8')));
let server, browser, consoleErrors = [];

before(async () => {
  if (skip) return;
  server = await serveStatic();
  browser = await launchChrome(chrome);
  const s = browser.session;
  s.ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      consoleErrors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
    if (m.method === 'Runtime.exceptionThrown')
      consoleErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  await s.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 680, deviceScaleFactor: 1, mobile: false });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

// The rows a filter keeps, by this file's own reading of the rule.
const matching = words => ROWS.map((r, i) => ({ r, i }))
  .filter(({ r }) => { const t = `${AXIS_NAMES[r.axis]} ${r.label} ${r.depth === '-' ? '' : r.depth}`.toLowerCase(); return words.every(w => t.includes(w)); })
  .map(({ i }) => 'row:' + i);

async function pickerInput(s, { wait = 60000 } = {}){
  const until = (cond, label) => s.waitFor(cond, { timeout: wait, label });
  const ev = x => s.evaluate(x);
  const key = async (code, k, vk = 0) => {
    await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: k, windowsVirtualKeyCode: vk });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, windowsVirtualKeyCode: vk });
  };
  const click = async ([x, y]) => {
    await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
    await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  };
  const centre = sel => ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  const menu = () => ev(`[...document.getElementById('world').options].map(o => [o.value, o.textContent])`);
  const open = async () => {
    // The menu's own list can't be driven from DevTools, so its change is sent as the page would get it.
    await ev(`(() => { const sel = document.getElementById('world'); sel.value = '__rows'; sel.dispatchEvent(new Event('change')); return true; })()`);
    await until(`!document.getElementById('rowPicker').hidden`, 'the picker to open');
  };
  const isOpen = () => ev(`!document.getElementById('rowPicker').hidden`);
  const shown = () => ev(`[...document.querySelectorAll('#rowBody button[data-id]:not([hidden])')].map(b => b.dataset.id)`);
  const world = () => ev('window.__stream.world.id');

  // The menu: the row on screen and the entry, and no other row.
  { const m = await menu(), rows = m.filter(([v]) => /^row:/.test(v));
    assert.deepEqual(rows.map(([v]) => v), ['row:146'], `the menu's rows: ${JSON.stringify(rows)}`);
    assert.ok(rows[0][1].includes(ROWS[146].label), `the row's option names it: ${rows[0][1]}`);
    assert.ok(m.some(([v, t]) => v === '__rows' && t.includes(String(ROWS.length))), 'the entry for all the rows, with their count'); }

  // Open: every row once, in its axis's section, the one on screen lit, the filter focused.
  await open();
  assert.equal(await ev(`document.getElementById('world').value`), 'row:146', 'the menu goes back to the world on screen');
  { const all = await ev(`[...document.querySelectorAll('#rowBody button[data-id]')].map(b => [b.dataset.id, +b.closest('section').dataset.axis])`);
    assert.deepEqual(all.map(([id]) => id).sort(), ROWS.map((_, i) => 'row:' + i).sort(), 'every row once');
    for (const [id, a] of all) assert.equal(a, ROWS[+id.slice(4)].axis, `${id} in its axis's section`); }
  assert.deepEqual(await ev(`[...document.querySelectorAll('#rowBody button.on')].map(b => b.dataset.id)`), ['row:146'], 'the row on screen lit');
  assert.equal(await ev('document.activeElement.id'), 'rowFilter', 'the filter has the focus');
  assert.deepEqual(await shown(), matching([]), 'all shown, in the rows\' order');

  // A held W with the focus on a button of the panel: nothing flies.
  { await key('Tab', 'Tab', 9);
    assert.equal(await ev('document.activeElement.tagName'), 'BUTTON', 'Tab to a button');
    const eye = await ev('__edit.view().eye');
    await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87 });
    await new Promise(r => setTimeout(r, 400));
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87 });
    assert.deepEqual(await ev('__edit.view().eye'), eye, 'W flew the camera under the picker');
    assert.ok(await isOpen(), 'W closed the picker'); }

  // The filter, typed into by a real click and real text.
  await click(await centre('#rowFilter'));
  await s.send('Input.insertText', { text: 'td casc' });
  { const want = matching(['td', 'casc']);
    assert.ok(want.length > 1, 'the filter case keeps more than one row');
    assert.deepEqual(await shown(), want, '"td casc" keeps the rows holding both words');
    const axes = [...new Set(want.map(id => ROWS[+id.slice(4)].axis))].sort();
    assert.deepEqual(await ev(`[...document.querySelectorAll('#rowJump button:not([hidden])')].map(b => +b.dataset.axis).sort()`), axes, 'the chips of the axes still shown');
    await key('Enter', 'Enter', 13);
    await until(`window.__stream.world.id === ${JSON.stringify(want[0])}`, 'Enter to take the first row shown');
    assert.ok(!await isOpen(), 'Enter closed the picker');
    assert.equal(await ev(`document.getElementById('world').value`), want[0], 'the menu shows the row taken');
    assert.deepEqual((await menu()).filter(([v]) => /^row:/.test(v)).map(([v]) => v), [want[0]], 'and no other row'); }

  // A click on a button, reached by its axis's chip.
  { const g = AXIS_NAMES.indexOf('graph systems'), want = 'row:' + ROWS.findLastIndex(r => r.axis === g);
    await open();
    assert.deepEqual(await ev(`[...document.querySelectorAll('#rowBody button.on')].map(b => b.dataset.id)`), [await world()], 'the new row lit');
    await click(await centre(`#rowJump button[data-axis="${g}"]`));
    await click(await centre(`#rowBody button[data-id="${want}"]`));
    await until(`window.__stream.world.id === ${JSON.stringify(want)}`, 'a click to take its row');
    assert.ok(!await isOpen(), 'the click closed the picker'); }

  // Esc, and a click on the page around the panel, close it and change nothing.
  { const w = await world();
    await open();
    await key('Escape', 'Escape', 27);
    await until(`document.getElementById('rowPicker').hidden`, 'Esc to close the picker');
    await open();
    await click([6, 674]);
    await until(`document.getElementById('rowPicker').hidden`, 'a click around the panel to close it');
    assert.equal(await world(), w, 'closing changed the world'); }

  // Nothing matches.
  { await open();
    await s.send('Input.insertText', { text: 'zzzz' });
    assert.deepEqual(await shown(), [], 'nothing matches zzzz');
    assert.ok(await ev(`!document.getElementById('rowNone').hidden && [...document.querySelectorAll('#rowBody section')].every(x => x.hidden)`), 'it says no row matches');
    await key('Escape', 'Escape', 27); }

  // A world that isn't a row: the entry alone.
  await ev(`(() => { const sel = document.getElementById('world'); sel.value = 'shape:sphere'; sel.dispatchEvent(new Event('change')); return true; })()`);
  await until(`window.__stream.world.id === 'shape:sphere'`, 'the sphere');
  assert.deepEqual((await menu()).filter(([v]) => /^row:/.test(v)), [], 'no row in the menu off the rows');
}

test('the world menu holds the rows as one entry, and the picker shows, filters and takes them', { skip, timeout: 300000 }, async () => {
  consoleErrors.length = 0;
  const s = browser.session;
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?${QUERY}` });
  await s.waitFor(`!!window.__stream && window.__stream.world?.id === 'row:146'`, { timeout: 120000, label: 'the viewer to boot' });
  await pickerInput(s);
  assert.deepEqual(consoleErrors, []);
});

/* Each mutant is one string of the page replaced (its text must occur exactly once),
   written beside it as mutant-picker-<k>.html (gitignored) and removed after. */
const PICKER_MUTANTS = [
  ['every row in the menu', "if (ROWS[i]) out.push({ id: state.world, label: `${AXIS_NAMES[ROWS[i].axis]}: ${rowLabel(ROWS[i])}`, group: 'IFS testbed rows' });",
   "ROWS.forEach((r, k) => out.push({ id: 'row:' + k, label: rowLabel(r), group: 'IFS testbed rows' }));"],
  ['the menu left on the entry', "$('world').value = state.world; $('world').blur(); openRowPicker();", "$('world').blur(); openRowPicker();"],
  ['keys fly under the picker', "if (rowPickerOpen()){ if (e.key === 'Escape'){ e.preventDefault(); closeRowPicker(); } return; }",
   "if (rowPickerOpen() && e.key === 'Escape'){ e.preventDefault(); closeRowPicker(); return; }"],
  ['the filter ignores the axis', "b.dataset.match = `${axis} ${r.label} ${r.depth === '-' ? '' : r.depth}`.toLowerCase();", "b.dataset.match = `${r.label} ${r.depth === '-' ? '' : r.depth}`.toLowerCase();"],
  ['Enter takes the last', "const b = $('rowBody').querySelector('button[data-id]:not([hidden])');", "const b = [...$('rowBody').querySelectorAll('button[data-id]:not([hidden])')].pop();"],
  ['nothing lit', "if (cur){ cur.classList.add('on');", 'if (cur){'],
  ['the filter not focused', "  $('rowFilter').focus();\n  return true;", '  return true;'],
  ['a click around the panel does nothing', "if (e.target === $('rowPicker')) closeRowPicker();", "if (e.target === $('rowPanel')) closeRowPicker();"],
];
test('the picker test catches every mutant of the page', { skip, timeout: 900000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of PICKER_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-picker-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      await s.send('Page.navigate', { url: `${server.origin}/${file}?${QUERY}` });
      await s.waitFor(`!!window.__stream && window.__stream.world?.id === 'row:146'`, { timeout: 120000, label: `mutant ${name} to boot` });
      let caught = null;
      try { await pickerInput(s, { wait: 8000 }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});

/* The keys and links dialog (#helpModal, asked for 2026-11-13): the keys that sat at
   the foot of the controls in one white-space:pre block, which ran out of the panel
   and over the world. Opened by the corner's button or ?, closed by ×, Esc, ? and a
   press on the dimmed page around it; a press inside it doesn't close it, and keys
   don't fly while it's open. Every line stays inside the panel, at this width and at
   a phone's: no box in it scrolls sideways, and the panel lies within the window, 16 px in. */
async function helpInput(s, { wait = 60000 } = {}){
  const until = (cond, label) => s.waitFor(cond, { timeout: wait, label });
  const ev = x => s.evaluate(x);
  const key = async (code, k, vk = 0) => {
    await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: k, windowsVirtualKeyCode: vk });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, windowsVirtualKeyCode: vk });
  };
  const click = async ([x, y]) => {
    await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
    await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  };
  const centre = sel => ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  const isOpen = () => ev(`!document.getElementById('helpModal').hidden`);
  const opened = label => until(`!document.getElementById('helpModal').hidden`, label);
  const closed = label => until(`document.getElementById('helpModal').hidden`, label);
  // Nothing in the panel wider than its box, and the panel inside the window.
  const inBounds = async label => {
    const r = await ev(`(() => {
      const p = document.getElementById('helpPanel'), b = p.getBoundingClientRect();
      const wide = [p, ...p.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.tagName + '#' + e.id);
      return { wide, l: b.left, r: b.right, t: b.top, b: b.bottom, w: innerWidth, h: innerHeight };
    })()`);
    assert.deepEqual(r.wide, [], `${label}: boxes wider than the panel`);
    // A 16 px gutter each side (the panel's calc(100vw - 32px)); a flex parent would
    // shrink a fixed width to the window, edge to edge, so the gutter is what tells.
    assert.ok(r.l >= 15.5 && r.r <= r.w - 15.5 && r.t >= 0 && r.b <= r.h, `${label}: the panel outside the window's gutter ${JSON.stringify(r)}`);
  };

  assert.equal(await ev(`document.querySelectorAll('#ctl .keys').length`), 0, 'the keys gone from the controls');
  assert.ok(!await isOpen(), 'closed at the start');

  // The corner's button opens it, with the panels hidden; the keys are in it.
  await click(await centre('#helpToggle'));
  await opened('the button to open the keys');
  assert.ok(await ev(`document.getElementById('helpBody').textContent.includes('WASD: move') && document.getElementById('helpBody').textContent.includes('?occlusion=queries|depth')`), 'the keys and the link\'s options in it');
  await inBounds('1000 wide');

  // A held W: nothing flies, and it stays open.
  { const eye = await ev('__edit.view().eye');
    await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87 });
    await new Promise(r => setTimeout(r, 400));
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87 });
    assert.deepEqual(await ev('__edit.view().eye'), eye, 'W flew the camera under the keys');
    assert.ok(await isOpen(), 'W closed the keys'); }

  // A click inside doesn't close it; the × does.
  await click(await centre('#helpBody h3'));
  assert.ok(await isOpen(), 'a click inside the panel closed it');
  await click(await centre('#helpClose'));
  await closed('the × to close the keys');

  // ? opens, Esc closes; ? opens, ? closes; ? opens, a click around closes.
  await key('Slash', '?', 191); await opened('? to open the keys');
  await key('Escape', 'Escape', 27); await closed('Esc to close the keys');
  await key('Slash', '?', 191); await opened('? to open the keys again');
  await key('Slash', '?', 191); await closed('? to close the keys');
  await key('Slash', '?', 191); await opened('? to open the keys a third time');
  await click([6, 674]); await closed('a click around the panel to close the keys');

  // A phone's width: still inside.
  await s.send('Emulation.setDeviceMetricsOverride', { width: 380, height: 680, deviceScaleFactor: 1, mobile: false });
  try {
    await key('Slash', '?', 191); await opened('? to open the keys at 380 wide');
    await inBounds('380 wide');
    await key('Escape', 'Escape', 27); await closed('Esc at 380 wide');
  } finally {
    await s.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 680, deviceScaleFactor: 1, mobile: false });
  }
}

test('the keys open in a dialog that holds its text and closes every way', { skip, timeout: 300000 }, async () => {
  consoleErrors.length = 0;
  const s = browser.session;
  await s.send('Page.navigate', { url: `${server.origin}/${PAGE}?${QUERY}` });
  await s.waitFor(`!!window.__stream && window.__stream.world?.id === 'row:146'`, { timeout: 120000, label: 'the viewer to boot' });
  await helpInput(s);
  assert.deepEqual(consoleErrors, []);
});

const HELP_MUTANTS = [
  ['the lines unwrapped', 'color:#a0a0b2; white-space:pre-wrap; overflow-wrap:anywhere;', 'color:#a0a0b2; white-space:pre;'],
  ['the panel a fixed width', 'width:min(720px, calc(100vw - 32px)); max-height:86vh; display:flex; flex-direction:column; box-sizing:border-box;',
   'width:720px; max-height:86vh; display:flex; flex-direction:column; box-sizing:border-box;'],
  ['keys fly under the keys', "if (helpOpen()){ if (e.key === 'Escape' || e.key === '?'){ e.preventDefault(); closeHelp(); } return; }",
   "if (helpOpen() && (e.key === 'Escape' || e.key === '?')){ e.preventDefault(); closeHelp(); return; }"],
  ['? does nothing', "e.preventDefault(); openHelp(); return; }", 'return; }'],
  ['the × does nothing', "  $('helpClose').addEventListener('click', closeHelp);\n", ''],
  ['a click around does nothing', "if (e.target === $('helpModal')) closeHelp();", "if (e.target === $('helpPanel')) closeHelp();"],
  ['a click inside closes', "if (e.target === $('helpModal')) closeHelp();", 'closeHelp();'],
];
test('the keys test catches every mutant of the page', { skip, timeout: 900000 }, async t => {
  const s = browser.session, src = readFileSync(join(REPO_ROOT, PAGE), 'utf8');
  for (const [k, [name, from, to]] of HELP_MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${PAGE}`);
    const file = `mutant-help-${k}.html`;
    writeFileSync(join(REPO_ROOT, file), src.replace(from, to));
    try {
      await s.send('Page.navigate', { url: `${server.origin}/${file}?${QUERY}` });
      await s.waitFor(`!!window.__stream && window.__stream.world?.id === 'row:146'`, { timeout: 120000, label: `mutant ${name} to boot` });
      let caught = null;
      try { await helpInput(s, { wait: 8000 }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0].slice(0, 200)}`);
    } finally { rmSync(join(REPO_ROOT, file), { force: true }); }
  }
});
