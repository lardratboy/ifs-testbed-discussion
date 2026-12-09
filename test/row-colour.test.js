/* The testbed rows' colour at every level (colours.js's rowLevels; your call
   2026-12-08, docs/row-levels-log.md).

   THE ORACLE. Its own arithmetic: the sample as doubled integer coordinates
   (a level-l cell's centre, 2·corner + 2^l), each block's place from BigInt
   remainders, the three turns of the direction written out as a table, and
   the fade from LEVELS. The field must give its channels to within the
   rounding (0.5 of a 0–255 channel) at every D from 4 to 40, every sample
   level and the world's edges.

   THE PINS. The default look ('fixed', or no look) is the colour every row
   had: a row world's words, its file's print and the pinned chunks in the
   other suites rest on it, so three samples are pinned to main's values.

   WHAT IT LOOKS LIKE (experiments/row-levels.mjs): zoomed in to a box of
   side 2^10 on row 100 (80% full), the gradient is one hue and the levels
   look isn't, held by the sketch's own panel and spread.

   Then mutants of colours.js's text, each written beside it as
   mutant-colours-<k>.js (gitignored, removed after), each of which the
   quick suite must fail. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '../grammar-core.js';
import * as REAL from '../colours.js';

const TURNS = [[5, 3, 2], [2, 5, 3], [3, 2, 5]];
const tri = x => { const f = x - Math.floor(x); return 1 - Math.abs(2 * f - 1); };
// The channels, unrounded, of a level-`level` cell whose doubled centre is X2.
function oracle(D, X2, level){
  const { A, FROM, FULL, LIFT, SPAN, PHASE } = LEVELS, acc = [0, 0, 0];
  for (let k = D / 2; 2 * k >= level + FROM; k--){
    const side2 = 2n * 4n ** BigInt(k);
    const p = X2.map(v => Number(BigInt(v) % side2) / Number(side2) - 0.5);
    const f = Math.min(1, (2 * k - level - FROM) / (FULL - FROM));
    for (let c = 0; c < 3; c++){
      const w = TURNS[(c + k) % 3];
      acc[c] += f * (w[0] * p[0] + w[1] * p[1] + w[2] * p[2]) / Math.sqrt(38);
    }
  }
  return acc.map((a, c) => Math.min(255, Math.max(0, LIFT + SPAN * tri(PHASE[c] + A * a))));
}
// A seeded stream of samples: [doubled centre, level], the world's corners first.
function samples(D, n, seed = 1){
  let h = seed;
  const rnd = m => { h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d) + 0x297a2d39 | 0; return (h >>> 0) % m; };
  const out = [];
  for (let i = 0; i < n; i++){
    const level = i < 2 * (D + 1) ? i >> 1 : rnd(D + 1), cells = 2 ** (D - level);
    // Below 2^30 cells a side, a uniform cell; past it, two draws make one.
    const pick = () => i < 2 * (D + 1) ? (i & 1 ? cells - 1 : 0) : cells <= 2 ** 30 ? rnd(cells) : (rnd(2 ** 20) * 2 ** 20 + rnd(2 ** 20)) % cells;
    out.push([[pick(), pick(), pick()].map(c => 2 * c * 2 ** level + 2 ** level), level]);
  }
  return out;
}

function levelsSuite(M, { quick = false } = {}){
  // The oracle, channel by channel, to within the rounding.
  for (const D of quick ? [8, 16, 40] : [4, 8, 12, 16, 24, 40]){
    const f = M.rowColour(D, 'levels');
    for (const [X2, level] of samples(D, quick ? 600 : 4000, D)){
      const want = oracle(D, X2, level), got = f(X2[0] / 2, X2[1] / 2, X2[2] / 2, level);
      const have = [got & 255, got >> 8 & 255, got >> 16 & 255];
      for (let c = 0; c < 3; c++)
        if (!(Math.abs(have[c] - want[c]) <= 0.5 + 1e-9)) assert.fail(`D = ${D}, level ${level}, centre ${X2.map(v => v / 2)}: channel ${c} is ${have[c]}, the oracle's ${want[c].toFixed(3)}`);
    }
  }
  // Through colourOf: the look travels in the descriptor.
  const lv = M.colourOf({ kind: 'row', D: 16, look: 'levels' }), direct = M.rowColour(16, 'levels');
  for (const [X2, level] of samples(16, 50, 3)) assert.equal(lv(X2[0] / 2, X2[1] / 2, X2[2] / 2, level), direct(X2[0] / 2, X2[1] / 2, X2[2] / 2, level));
  // The default look is main's, by descriptor and by name: pinned.
  const PIN = [[[3.5, 4.5, 5.5], 0x2093dc], [[100.5, 2.5, 255.5], 0x731950], [[17, 33, 129], 0x2644ca]];
  for (const f of [M.colourOf({ kind: 'row', D: 8 }), M.colourOf({ kind: 'row', D: 8, look: 'fixed' }), M.rowColour(8)])
    for (const [p, want] of PIN) assert.equal(f(...p), want, `the gradient at ${p}`);
  // A file's descriptor is outside input: what the field refuses.
  for (const [why, desc] of [['an unknown look', { look: 'speckle' }], ['a look that isn\'t a name', { look: 7 }], ['an odd D', { D: 9, look: 'levels' }],
                             ['D 0', { D: 0, look: 'levels' }], ['D past 40', { D: 42, look: 'levels' }], ['a fractional D', { D: 8.5, look: 'levels' }]])
    assert.throws(() => M.colourOf({ kind: 'row', D: 8, ...desc }), /row colour/, why);
}

test('the levels look: the oracle at D = 4 to 40, the pinned gradient, the refusals', () => levelsSuite(REAL));

test('through a world file the look is kept, and a reader that ignores it says the colour changed', async () => {
  const { createStore } = await import('../dag-core.js');
  const { loadTestbed, rowsOf, automatonOf } = await import('../experiments/testbed-corpus.mjs');
  const { writeVdag, readVdag } = await import('../vdag-core.js');
  const tb = loadTestbed(), row = rowsOf(tb)[146], s = createStore(), a = automatonOf(tb, row.cfgFor(4));
  const { root, D } = s.fromRadix4(4, a.start, a.step, a.accept, a.keyOf), colour = { kind: 'row', D, look: 'levels' };
  const bytes = await writeVdag([{ keys: s.snapshot().keys, root, D, name: 'row', colour }], { colourOf: REAL.colourOf });
  const { worlds: [r] } = await readVdag(bytes, { colourOf: REAL.colourOf });
  assert.deepEqual([r.colourStatus, r.colour], ['same', colour]);
  // A page from before the look makes the gradient whatever the descriptor says.
  const old = await readVdag(bytes, { colourOf: d => REAL.colourOf({ kind: d.kind, D: d.D }) });
  assert.equal(old.worlds[0].colourStatus, 'changed');
});

test('zoomed in, a row keeps its colour (row 100, 80% full, a box of side 2^10)', async () => {
  const { createStore, createCounts } = await import('../dag-core.js');
  const { loadTestbed, rowsOf, automatonOf } = await import('../experiments/testbed-corpus.mjs');
  const { panel, solidAt } = await import('../experiments/grammar-colour.mjs');
  const tb = loadTestbed(), row = rowsOf(tb)[100], store = createStore(), a = automatonOf(tb, row.cfgFor(8));
  const { root, D } = store.fromRadix4(8, a.start, a.step, a.accept, a.keyOf), world = { store, root, D, counts: createCounts(store) };
  const P = solidAt(store, root, D), fixed = panel(world, REAL.rowColour(D), P, 10), levels = panel(world, REAL.rowColour(D, 'levels'), P, 10);
  // The sketch's numbers (docs/row-levels-log.md): 13.2 and 82.7.
  assert.ok(fixed.spread < 20, `the gradient's spread ${fixed.spread.toFixed(1)}`);
  assert.ok(levels.spread > 60, `the levels look's spread ${levels.spread.toFixed(1)}`);
});

/* Each mutant: [name, the text, what replaces it]. */
const MUTANTS = [
  ['half-levels add terms', 'n >= stop; n -= 2)', 'n >= stop; n -= 1)'],
  ['the root left out', 'for (let n = D; n >= stop', 'for (let n = D - 2; n >= stop'],
  ['the fade blind to the level', 'const stop = level + FROM;', 'const stop = FROM;'],
  ['the fade from the level, not the stop', 'f = Math.min(1, (n - stop) / RAMP)', 'f = Math.min(1, (n - level) / RAMP)'],
  ['the channels not turned', 'W.set(TURN[(c + k) % 3]', 'W.set(TURN[k % 3]'],
  ['the levels not turned', 'W.set(TURN[(c + k) % 3]', 'W.set(TURN[c % 3]'],
  ['places not centred', 'pu = u - Math.floor(u) - 0.5', 'pu = u - Math.floor(u)'],
  ['the direction not a unit', 'v / Math.sqrt(38)', 'v / 6'],
  ['a turn mixed up', '[DIR[2], DIR[0], DIR[1]]', '[DIR[0], DIR[2], DIR[1]]'],
  ['a weight off by one', 'W[o + 4] * pv', 'W[o + 5] * pv'],
  ['the scale of the level below', 'SCALE[n], f', 'SCALE[n - 1], f'],
  ['colourOf drops the look', 'rowColour(desc.D, desc.look)', 'rowColour(desc.D)'],
  ['levels never chosen', "if (look === 'levels') return rowLevels(D);", ''],
  ['any look taken', 'if (!ROW_LOOKS.includes(look)) throw', 'if (false) throw'],
  ['an odd D taken', ' || D % 2) throw', ') throw'],
];
test('every mutant of the rows\' colour is caught', async t => {
  const src = readFileSync(new URL('../colours.js', import.meta.url), 'utf8');
  const file = k => fileURLToPath(new URL(`../mutant-colours-${k}.js`, import.meta.url));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in colours.js`);
      writeFileSync(file(k), src.replace(from, to));
      const M = await import(new URL(`../mutant-colours-${k}.js`, import.meta.url).href);
      let caught = null;
      try { levelsSuite(M, { quick: true }); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally {
    for (let k = 0; k < MUTANTS.length; k++) rmSync(file(k), { force: true });
  }
});
