/* vdag-core.js against independent checks (docs/binaryoutput.md).
   - bytes written by hand from the format's definition, not by the encoder:
     the note's §2 one-voxel file, and all-solid and checkerboard payloads;
   - random worlds, every cell of a read-back world against the dense grid
     that built it (the encoder and decoder share no code with that grid);
   - every real kind of world, read back and imported into its own store:
     the same root, and not one new node;
   - several worlds in one file, each whole and pruned to itself, of
     different depths, sharing bytes but not depending on one another;
   - a hostile file: every truncation, and random byte flips, must either
     throw or give a world that really is what it says;
   - baked colour (ATTR, glb-colour-plan step 4): a section written by hand,
     dense worlds whose every voxel's word is found by a Morton decode of
     its own, sections that don't depend on each other, and every lie a
     file can tell about them; six bits a channel, every value, and what it
     does to the job's words (nothing at lod 0, at most a step above);
   - files outlive code: golden bytes for every kind of section, and an
     older reader (one that skips ATTR) emulated;
   - mutants: the whole file run against each of 22 one-string changes of
     vdag-core.js, every one of which must fail it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createStore, createCounts, storeView, EMPTY, FULL, FIRST_NODE } from '../dag-core.js';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, availableParallelism } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createBaked } from '../baked-core.js';
import { expandChunk } from '../chunk-core.js';
import { attrRGB } from '../attr-core.js';
import { solidBaked } from './baked-worlds.js';
// VDAG_CORE names a mutant of vdag-core.js to run this whole file against
// (the last test, below); otherwise it's the real one.
const MUTANT = process.env.VDAG_CORE || null;
const { encodeGraph, decodeGraph, graphEncoder, graphDecoder, writeVdag, readVdag, printVoxels, colourPrint, resolveColour, bakedWord, sixBitWords } =
  await import(MUTANT ? pathToFileURL(MUTANT).href : new URL('../vdag-core.js', import.meta.url).href);
import { colourOf } from '../colours.js';
import { kitDesc, buildKit } from '../kit-core.js';
import { clayDesc, buildClay } from '../clay-core.js';
import { caveDesc, buildCaves } from '../cave-core.js';
import { scatterDesc, buildScatter } from '../scatter-core.js';
import { latticeDesc, buildLattice } from '../lattice-core.js';
import { SHAPES, fieldOf } from '../experiments/shapes.mjs';

const hex = s => Uint8Array.from(s.trim().split(/\s+/).map(h => parseInt(h, 16)));
const toHex = b => [...b].map(v => v.toString(16).padStart(2, '0')).join(' ');
const keysOf = store => store.snapshot().keys;
function mulberry(a){
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
// Occupancy by a rule, bottom-up through fromDense.
function denseWorld(D, on){
  const R = 2 ** D, occ = new Uint32Array(R ** 3);
  for (let z = 0, i = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, i++) occ[i] = on(x, y, z) ? FULL : EMPTY;
  const store = createStore(), { root } = store.fromDense(occ, R);
  return { store, root, D, occ };
}
// The same voxel set: imported into the original store, no new nodes and the same id.
function assertSameWorld(original, keys, root, label){
  const before = original.store.size, map = original.store.importKeys(keys);
  assert.equal(map[root], original.root, `${label}: another world came back`);
  assert.equal(original.store.size, before, `${label}: the file made nodes the world doesn't have`);
}
function assertChildrenFirst(keys, label){
  for (let i = 0; i < keys.length / 9; i++) for (let o = 1; o <= 8; o++)
    assert.ok(keys[9 * i + o] < i + FIRST_NODE, `${label}: node ${i + FIRST_NODE} points up at ${keys[9 * i + o]}`);
}

/* ---- by hand ------------------------------------------------------------------ */
test('the one-voxel graph is the bytes in the note, and they come back', () => {
  const s = createStore(), { root } = s.fromField(10, (k, x, y, z) => x || y || z ? 0 : k === 0 ? 1 : -1);
  const want = hex('00 01 00 01 00 01 00 01 00 01 00 01 00 01 00 01 00 01 01');
  assert.equal(toHex(encodeGraph(s, [root], [10])), toHex(want));
  const d = decodeGraph(want, [10]);
  assert.equal(d.store.query(d.roots[0], 10, 0, 0, 0), 1);
  assert.equal(d.store.query(d.roots[0], 10, 1, 0, 0), 0);
  assert.equal(createCounts(d.store).of(d.roots[0]), 1);
});
test('all solid and the checkerboard: one body a level, seven back-references each', () => {
  const body = leaf => {
    const parts = [];
    for (let l = 10; l >= 3; l--) parts.push('00 ff');
    parts.push('00 ff', Array(8).fill(leaf).join(' '));
    for (let l = 3; l <= 10; l++) parts.push(Array(7).fill('01').join(' '));
    return hex(parts.join(' '));
  };
  const s = createStore(), solid = s.solid(10);
  assert.equal(toHex(encodeGraph(s, [solid], [10])), toHex(body('ff')));
  assert.equal(body('ff').length, 82);
  const c = createStore(), ch = new Uint32Array(8);
  for (let o = 0; o < 8; o++) ch[o] = (o & 1) ^ (o >> 1 & 1) ^ (o >> 2) ? FULL : EMPTY;
  let id = c.intern(1, ch);
  for (let k = 2; k <= 10; k++){ ch.fill(id); id = c.intern(k, ch); }
  assert.equal(toHex(encodeGraph(c, [id], [10])), toHex(body('96')));
  const d = decodeGraph(body('96'), [10]);
  assert.equal(createCounts(d.store).of(d.roots[0]), 2 ** 29);
});
test('the experiment\'s bare files still open, including the note\'s 69-byte file', async () => {
  const file = hex(`56 44 41 47 01 00 00 00
    44 45 53 43 0e 00 00 00 ${toHex(new TextEncoder().encode('{"kind":"one"}'))}
    52 4f 4f 54 02 00 00 00 01 0a
    4e 4f 44 45 15 00 00 00 01 00
    00 01 00 01 00 01 00 01 00 01 00 01 00 01 00 01 00 01 01`);
  assert.equal(file.length, 69);
  const { worlds: [w] } = await readVdag(file, { colourOf });
  assert.equal(w.D, 10);
  assert.equal(w.voxels, 1);
  assert.equal(w.nodes, 10);
  assert.equal(w.colourStatus, 'unknown', 'colours.js has no such kind');
  assert.equal(w.colour, null);
});
test('a bare file with a table: gzipped, no header, and the field works from it', async () => {
  const d = latticeDesc({ R: 11, n: [2, 2, 2] }), b = buildLattice(d), payload = encodeGraph(b.store, [b.root], [b.D]);
  const section = (tag, body) => { const h = new Uint8Array(8 + body.length); h.set(new TextEncoder().encode(tag)); new DataView(h.buffer).setUint32(4, body.length, true); h.set(body, 8); return h; };
  const node = new Uint8Array(2 + payload.length); node[0] = 1; node.set(payload, 2);
  const parts = [hex('56 44 41 47 01 00 00 00'), section('DESC', new TextEncoder().encode(JSON.stringify(d))), section('ROOT', hex(`01 ${b.D.toString(16)}`)), section('NODE', node), section('TBLE', gzipSync(new Uint8Array(b.table.buffer)))];
  const file = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0; for (const p of parts){ file.set(p, at); at += p.length; }
  const { worlds: [w] } = await readVdag(file, { colourOf });
  assert.equal(w.colourStatus, 'unchecked');
  assert.deepEqual([...w.colour.table], [...b.table]);
  assertSameWorld({ store: b.store, root: b.root }, w.keys, w.root, 'bare lattice');
});

/* ---- against a dense grid ------------------------------------------------------- */
test('random worlds, every cell against the grid that built them', async () => {
  const rand = mulberry(7);
  for (let t = 0; t < 40; t++){
    const D = 1 + (t % 5), p = rand() * rand();
    // Blocks of a random side, so that some worlds repeat a lot and some not at all.
    const shift = Math.floor(rand() * D), cells = new Map();
    const w = denseWorld(D, (x, y, z) => {
      const k = `${x >> shift},${y >> shift},${z >> shift}`;
      if (!cells.has(k)) cells.set(k, rand() < p);
      return cells.get(k);
    });
    const { worlds: [back] } = await readVdag(await writeVdag([{ keys: keysOf(w.store), root: w.root, D, name: 'r' }]));
    const view = storeView({ keys: back.keys }), R = 2 ** D;
    for (let z = 0, i = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, i++)
      assert.equal(view.query(back.root, D, x, y, z), w.occ[i], `D=${D} (${x},${y},${z})`);
    assert.equal(back.voxels, w.occ.reduce((a, v) => a + v, 0));
    assertChildrenFirst(back.keys, `D=${D}`);
  }
});
test('an empty world, alone and among others', async () => {
  const s = createStore(), solid = s.solid(4);
  for (const roots of [[EMPTY], [EMPTY, EMPTY], [EMPTY, solid], [solid, EMPTY, solid]]){
    const worlds = roots.map(root => ({ keys: keysOf(s), root, D: 4, name: 'e' }));
    const back = (await readVdag(await writeVdag(worlds))).worlds;
    back.forEach((w, i) => {
      assert.equal(w.voxels, roots[i] === EMPTY ? 0 : 4096);
      assert.equal(w.nodes, roots[i] === EMPTY ? 0 : 4);
      if (roots[i] === EMPTY) assert.equal(w.root, EMPTY);
    });
  }
});

/* ---- the worlds the viewer has ---------------------------------------------------- */
const KINDS = [
  ['kit', () => { const d = kitDesc({ D: 10 }), b = buildKit(d); return { store: b.store, root: b.root, D: 10, colour: d, voxels: 76250785, nodes: 3092 }; }],
  ['caves', () => { const d = caveDesc({ D: 8, G: 48 }), b = buildCaves(d); return { store: b.store, root: b.root, D: 8, colour: d }; }],
  ['scatter', () => { const d = scatterDesc({ D: 9 }), b = buildScatter(d); return { store: b.store, root: b.root, D: 9, colour: { kind: 'scatter', ...d, table: b.table }, voxels: 55656241, nodes: 29773 }; }],
  ['lattice', () => { const d = latticeDesc({ R: 11, n: [6, 5, 4], rotate: true }), b = buildLattice(d); return { store: b.store, root: b.root, D: b.D, colour: { ...d, table: b.table }, voxels: 24412, nodes: 3184 }; }],
  ['clay', () => { const d = clayDesc({ D: 12, lump: 64, ground: true }), b = buildClay(d); return { store: b.store, root: b.root, D: 12, colour: d }; }],
  ['shape', () => { const s = createStore(), shape = SHAPES.find(x => x.name === 'sphere'), { root } = s.fromField(8, fieldOf(shape, 8)); return { store: s, root, D: 8, colour: { kind: 'shape', name: 'sphere', D: 8 } }; }],
];
for (const [kind, make] of KINDS) test(`${kind}: the same world, table and colour come back`, async () => {
  const w = make(), view = { eye: [1.5, 2.5, 3.5], yaw: 0.25, pitch: -0.5 }, source = { world: `${kind}:1`, depth: w.D, lattice: null, kit: null };
  const file = await writeVdag([{ keys: keysOf(w.store), root: w.root, D: w.D, name: `a ${kind}`, colour: w.colour, view, source }], { colourOf });
  const { worlds: [b] } = await readVdag(file, { colourOf });
  assert.equal(b.name, `a ${kind}`);
  assert.equal(b.D, w.D);
  assert.deepEqual(b.view, view);
  assert.deepEqual(b.source, source);
  assert.equal(b.colourStatus, 'same');
  if (w.voxels != null){ assert.equal(b.voxels, w.voxels); assert.equal(b.nodes, w.nodes); }
  assertSameWorld(w, b.keys, b.root, kind);
  assertChildrenFirst(b.keys, kind);
  const { table = null, ...desc } = w.colour;
  assert.deepEqual({ ...b.colour, table: undefined }, { ...desc, table: undefined });
  if (table) assert.deepEqual(new Int32Array(b.colour.table), new Int32Array(table));
  else assert.equal(b.colour.table, undefined);
  // The field from the file against the field from the world, over voxels of the world.
  const a = colourOf(w.colour), c = colourOf(b.colour);
  for (const [x, y, z] of printVoxels(storeView({ keys: b.keys }), b.root, b.D)) assert.equal(c(x + 0.5, y + 0.5, z + 0.5), a(x + 0.5, y + 0.5, z + 0.5));
});

/* ---- several worlds ------------------------------------------------------------------ */
test('several worlds, each whole and of its own depth, sharing bytes', async () => {
  const made = [];
  for (const seed of [1, 2, 3]){ const d = kitDesc({ D: 10, seed }), b = buildKit(d); made.push({ store: b.store, root: b.root, D: 10, colour: d }); }
  { const d = kitDesc({ D: 12 }), b = buildKit(d); made.push({ store: b.store, root: b.root, D: 12, colour: d }); }
  { const d = latticeDesc({ R: 11, n: [6, 5, 4], rotate: true }), b = buildLattice(d); made.push({ store: b.store, root: b.root, D: b.D, colour: { ...d, table: b.table } }); }
  { const s = createStore(); made.push({ store: s, root: s.solid(7), D: 7, colour: null }); }
  const input = made.map((w, i) => ({ keys: keysOf(w.store), root: w.root, D: w.D, name: `world ${i}`, colour: w.colour }));
  const file = await writeVdag(input, { colourOf }), { worlds } = await readVdag(file, { colourOf });
  assert.equal(worlds.length, made.length);
  let separate = 0;
  for (let i = 0; i < made.length; i++){
    const w = worlds[i];
    assert.equal(w.name, `world ${i}`);
    assert.equal(w.D, made[i].D);
    assert.equal(w.colourStatus, made[i].colour ? 'same' : 'none');
    assertSameWorld(made[i], w.keys, w.root, `world ${i}`);
    // Pruned to itself: its nodes are exactly the ones its root reaches.
    assert.equal(w.nodes, storeView({ keys: w.keys }).size);
    const seen = new Set(), walk = id => { if (id < FIRST_NODE || seen.has(id)) return; seen.add(id); for (let o = 1; o <= 8; o++) walk(w.keys[(id - FIRST_NODE) * 9 + o]); };
    walk(w.root);
    assert.equal(seen.size, w.nodes, `world ${i} kept nodes it doesn't reach`);
    separate += (await writeVdag([input[i]], { colourOf })).length;
  }
  // The kits share their parts; one file beats six. (Eight seeds: 4×, §8.)
  assert.ok(file.length < 0.8 * separate, `${file.length} bytes together, ${separate} apart`);
});
test('the order of the worlds is the file\'s, and a world can be there twice', async () => {
  const a = denseWorld(3, x => x < 2), b = denseWorld(3, y => y === 1);
  const worlds = (await readVdag(await writeVdag([a, b, a].map((w, i) => ({ keys: keysOf(w.store), root: w.root, D: 3, name: String(i) }))))).worlds;
  assert.deepEqual(worlds.map(w => [w.name, w.voxels]), [['0', a.occ.reduce((s, v) => s + v, 0)], ['1', b.occ.reduce((s, v) => s + v, 0)], ['2', a.occ.reduce((s, v) => s + v, 0)]]);
});
test('a file is a function of its worlds, not of how they were built', async () => {
  // The same voxels through two stores with different ids and leftovers.
  const on = (x, y, z) => (x ^ y ^ z) & 1 && x > 2;
  const a = denseWorld(5, on);
  const b = createStore();
  b.fromField(5, (k, x) => k === 0 ? x & 1 : -1);          // ids the first store never had
  const { root } = b.fromField(5, (k, x, y, z) => {
    if (k) return -1;
    return on(x, y, z) ? 1 : 0;
  });
  assert.deepEqual(await writeVdag([{ keys: keysOf(a.store), root: a.root, D: 5, name: 'w' }]),
                   await writeVdag([{ keys: keysOf(b), root, D: 5, name: 'w' }]));
});

/* ---- colour that went stale ---------------------------------------------------------- */
test('the print: the same field matches, a changed one doesn\'t, a missing one says so', async () => {
  const d = kitDesc({ D: 10 }), b = buildKit(d);
  const file = await writeVdag([{ keys: keysOf(b.store), root: b.root, D: 10, name: 'k', colour: d }], { colourOf });
  assert.equal((await readVdag(file, { colourOf })).worlds[0].colourStatus, 'same');
  // kit-core changed since the file was written: the plan draws differently.
  const moved = desc => colourOf({ ...desc, seed: desc.seed + 1 });
  const stale = (await readVdag(file, { colourOf: moved })).worlds[0];
  assert.equal(stale.colourStatus, 'changed');
  assert.ok(stale.colour, 'a changed field still draws');
  // One channel off by one, everywhere: 256 samples see it.
  const nudged = desc => { const f = colourOf(desc); return (x, y, z) => f(x, y, z) ^ 1; };
  assert.equal((await readVdag(file, { colourOf: nudged })).worlds[0].colourStatus, 'changed');
  // This code has no such field any more.
  const gone = (await readVdag(file, { colourOf: () => { throw new Error('no such kind'); } })).worlds[0];
  assert.equal(gone.colourStatus, 'unknown');
  assert.equal(gone.colour, null);
  // A reader with no fields at all keeps the name.
  assert.equal((await readVdag(file)).worlds[0].colourStatus, 'unchecked');
});
test('print voxels are solid, in range and the same in any store', () => {
  const d = kitDesc({ D: 10 }), b = buildKit(d), view = storeView({ keys: keysOf(b.store) });
  const voxels = printVoxels(view, b.root, 10);
  assert.equal(voxels.length, 256);
  assert.ok(new Set(voxels.map(String)).size > 200, 'the walks barely differ');
  for (const [x, y, z] of voxels) assert.equal(view.query(b.root, 10, x, y, z), 1, `(${x},${y},${z})`);
  const other = createStore(); other.solid(5); const m = other.importKeys(keysOf(b.store));
  assert.deepEqual(printVoxels(other, m[b.root], 10), voxels);
  assert.equal(colourPrint(other, m[b.root], 10, () => 5), colourPrint(view, b.root, 10, () => 5));
  assert.deepEqual(resolveColour(view, b.root, 10, null, 1, colourOf), { colour: null, status: 'none' });
});

/* ---- a file from outside ------------------------------------------------------------------ */
// With a baked world last, so the hostile tests reach ATTR too.
const sample = async () => {
  const a = denseWorld(5, (x, y, z) => (x * 7 + y * 13 + z * 3) % 5 < 2), b = denseWorld(4, (x, y) => x < y);
  const d = latticeDesc({ R: 5, n: [1, 1, 1] }), l = buildLattice(d);
  const k = bakedWorld(4, (x, y, z) => x + y + z < 9, (x, y, z) => x + y + z > 6, mulberry(5));
  const file = await writeVdag([{ keys: keysOf(a.store), root: a.root, D: 5, name: 'a' }, { keys: keysOf(b.store), root: b.root, D: 4, name: 'b' },
                                { keys: keysOf(l.store), root: l.root, D: l.D, name: 'l', colour: { ...d, table: l.table } }, inputOf(k, 'k')]);
  return { a, b, file };
};
test('unknown sections are skipped, wherever they are', async () => {
  const { file, a } = await sample();
  const extra = hex('58 54 52 41 03 00 00 00 aa bb cc');
  const inFront = new Uint8Array(file.length + extra.length);
  inFront.set(file.subarray(0, 8)); inFront.set(extra, 8); inFront.set(file.subarray(8), 8 + extra.length);
  const atEnd = new Uint8Array(file.length + extra.length);
  atEnd.set(file); atEnd.set(extra, file.length);
  for (const f of [inFront, atEnd]) assertSameWorld(a, (await readVdag(f)).worlds[0].keys, (await readVdag(f)).worlds[0].root, 'skip');
});
test('things that aren\'t world files say so', async () => {
  await assert.rejects(readVdag(new Uint8Array(0)), /not a world file/);
  await assert.rejects(readVdag(new TextEncoder().encode('<!DOCTYPE html><html>')), /not a world file/);
  await assert.rejects(readVdag(hex('56 44 41 47 02 00 00 00')), /version 2/);
  const { file } = await sample();
  const newer = file.slice(); const at = toHex(newer).indexOf('4e 4f 44 45') / 3 + 8; newer[at] = 9;
  await assert.rejects(readVdag(newer), /node encoding 9/);
});
test('every truncation is refused', async () => {
  const { file } = await sample();
  for (let n = 0; n < file.length; n++) await assert.rejects(readVdag(file.subarray(0, n)), Error, `${n} of ${file.length} bytes read as a whole file`);
});
test('a corrupt graph is refused: bad references, empty nodes, leftovers', () => {
  const ok = hex('00 01 00 01 01');                                       // D = 3, one voxel
  assert.equal(createCounts(decodeGraph(ok, [3]).store).of(decodeGraph(ok, [3]).roots[0]), 1);
  assert.throws(() => decodeGraph(hex('00 01 05'), [3]), /points 5 back/);
  assert.throws(() => decodeGraph(hex('00 01 01'), [3]), /points 1 back at level 2, past the 0/, 'one past an empty table');
  assert.throws(() => decodeGraph(hex('00 03 00 01 01 02'), [3]), /points 2 back at level 2, past the 1/, 'one past a table of one');
  assert.throws(() => decodeGraph(hex('00 01 00 00 01'), [3]), /no children/);
  assert.throws(() => decodeGraph(hex('00 01 00 01 00'), [3]), /no children/);
  assert.throws(() => decodeGraph(hex('00 01 00 01 01 ff'), [3]), /bytes follow/);
  assert.throws(() => decodeGraph(hex('00 01 00 01'), [3]), /ends early/);
  assert.throws(() => decodeGraph(hex('00 01 80 80 80 80 80 80 80 80 80 01'), [3]), /too long/);
  assert.throws(() => decodeGraph(new Uint8Array(0), [3]), /middle of a number/);
});
test('random damage either throws or gives a world that really is what it says', async () => {
  const { file } = await sample(), rand = mulberry(11);
  let thrown = 0, read = 0;
  for (let t = 0; t < 1500; t++){
    const f = file.slice();
    for (let k = 1 + Math.floor(rand() * 3); k > 0; k--) f[Math.floor(rand() * f.length)] = Math.floor(rand() * 256);
    let out;
    try { out = await readVdag(f, { colourOf }); } catch (e){ assert.ok(e instanceof Error); thrown++; continue; }
    read++;
    for (const w of out.worlds){
      assertChildrenFirst(w.keys, 'damaged');
      assert.equal(createCounts(storeView({ keys: w.keys })).of(w.root), w.voxels);
      assert.ok(w.D >= 1 && w.D <= 30);
      // Levels step down by one everywhere, from the D the file says.
      for (let i = 0; i < w.keys.length / 9; i++) for (let o = 1; o <= 8; o++){
        const c = w.keys[9 * i + o];
        if (c >= FIRST_NODE) assert.equal(w.keys[(c - FIRST_NODE) * 9], w.keys[9 * i] - 1);
        else if (c === FULL) assert.equal(w.keys[9 * i], 1);
      }
      if (w.root >= FIRST_NODE) assert.equal(w.keys[(w.root - FIRST_NODE) * 9], w.D);
      if (w.colour?.kind === 'baked'){
        const v = storeView({ keys: w.keys }), sk = w.colour.skin;
        assert.equal(createCounts(v).of(sk), w.colour.words.length, 'a word a skin voxel');
        const R = 2 ** w.D;
        for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
          if (v.query(sk, w.D, x, y, z)) assert.equal(v.query(w.root, w.D, x, y, z), 1, 'the skin outside the shape');
      }
    }
  }
  assert.ok(thrown > 100, `only ${thrown} of 1500 damaged files were refused`);
  // The rest only touched names and such, so a damaged file still reading isn't by itself a failure.
  assert.ok(read + thrown === 1500);
});
test('hand-made lies: the counts beside a world are held to the graph', async () => {
  const a = denseWorld(4, (x, y) => x < y);
  const file = await writeVdag([{ keys: keysOf(a.store), root: a.root, D: 4, name: 'w' }]);
  const text = new TextDecoder().decode(file), m = text.match(/"voxels":(\d+)/);
  const lie = String(+m[1] + 1).padStart(m[1].length, '0').slice(-m[1].length);
  const f = file.slice(); f.set(new TextEncoder().encode(lie), text.indexOf(m[0]) + 9);
  await assert.rejects(readVdag(f), /not the/);
  // The node count, and a table that isn't there, through a rewritten DESC.
  await assert.rejects(readVdag(fileOf(withDesc(sectionsIn(file), d => { d.worlds[0].nodes++; return d; }))), /nodes, not the/);
  await assert.rejects(readVdag(fileOf(withDesc(sectionsIn(file), d => { d.worlds[0].tableWords = 3; return d; }))), /table has 0 words, not the 3/);
});

/* ---- baked colour (ATTR) ----------------------------------------------------------------
   A world with a skin inside it (dense, so the test knows every voxel) and
   random words. The test's ranks come from decoding Morton indices in turn,
   never from a walk. */
function bakedWorld(D, onShape, inSkin, rand){
  const R = 2 ** D, occ = new Uint32Array(R ** 3), sk = new Uint32Array(R ** 3);
  for (let z = 0, i = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, i++){
    occ[i] = onShape(x, y, z) ? FULL : EMPTY;
    sk[i] = occ[i] && inSkin(x, y, z) ? FULL : EMPTY;
  }
  const store = createStore(), root = store.fromDense(occ, R).root, skin = store.fromDense(sk, R).root;
  const rank = new Int32Array(R ** 3).fill(-1);
  let n = 0;
  for (let m = 0; m < R ** 3; m++){
    let x = 0, y = 0, z = 0;
    for (let l = 0; l < D; l++){ x |= (m >> 3 * l & 1) << l; y |= (m >> 3 * l + 1 & 1) << l; z |= (m >> 3 * l + 2 & 1) << l; }
    const i = x + R * (y + R * z);
    if (sk[i]) rank[i] = n++;
  }
  const words = Uint32Array.from({ length: n }, () => Math.floor(rand() * 2 ** 32));
  return { store, root, skin, D, occ, sk, rank, words };
}
const inputOf = (w, name, extra = {}) => ({ keys: keysOf(w.store), root: w.root, D: w.D, name, colour: { kind: 'baked', skin: w.skin, words: w.words }, ...extra });
function assertBaked(w, back, label){
  assert.equal(back.colourStatus, 'baked', label);
  assert.equal(back.colour.kind, 'baked', label);
  const v = storeView({ keys: back.keys }), R = 2 ** w.D, word = bakedWord(v, back.colour.skin, w.D, back.colour.words);
  for (let z = 0, i = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++, i++){
    assert.equal(v.query(back.root, w.D, x, y, z), w.occ[i], `${label}: shape (${x},${y},${z})`);
    assert.equal(v.query(back.colour.skin, w.D, x, y, z), w.sk[i], `${label}: skin (${x},${y},${z})`);
    if (w.sk[i]) assert.equal(word(x + 0.5, y + 0.5, z + 0.5), w.words[w.rank[i]], `${label}: word (${x},${y},${z})`);
  }
  assert.deepEqual([...back.colour.words], [...w.words], `${label}: words`);
  assertChildrenFirst(back.keys, label);
}
// A file's sections, and a file from sections, so a test can take one apart.
function sectionsIn(file){
  const dv = new DataView(file.buffer, file.byteOffset, file.byteLength), out = [];
  for (let p = 8; p < file.length;){ const n = dv.getUint32(p + 4, true); out.push({ tag: new TextDecoder().decode(file.subarray(p, p + 4)), body: file.slice(p + 8, p + 8 + n) }); p += 8 + n; }
  return out;
}
function fileOf(list){
  const parts = [hex('56 44 41 47 01 00 00 00'), ...list.map(({ tag, body }) => {
    const h = new Uint8Array(8 + body.length); h.set(new TextEncoder().encode(tag)); new DataView(h.buffer).setUint32(4, body.length, true); h.set(body, 8); return h;
  })];
  const f = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0; for (const p of parts){ f.set(p, at); at += p.length; }
  return f;
}
const withDesc = (list, edit) => list.map(s => s.tag !== 'DESC' ? s : { tag: 'DESC', body: new TextEncoder().encode(JSON.stringify(edit(JSON.parse(new TextDecoder().decode(s.body))))) });

test('an ATTR section written by hand: the skin goes on from the shape\'s tables', async () => {
  /* D = 3. A (level 2): leaves 03 at octant 0, 01 at octant 1. B (level 2):
     a full leaf at octant 0. The shape is A at octant 0 and B at octant 7;
     the skin is A' (leaves 02, 01) and the same B. NODE's payload numbers A
     and B 0 and 1 at level 2; the skin's A' is new (2), and B is then 2 back. */
  const s = createStore(), leaf = m => { const c = new Uint32Array(8); for (let o = 0; o < 8; o++) c[o] = m >> o & 1 ? FULL : EMPTY; return s.intern(1, c); };
  const node = (l, kids) => { const c = new Uint32Array(8); for (const [o, id] of Object.entries(kids)) c[o] = id; return s.intern(l, c); };
  const A = node(2, { 0: leaf(0x03), 1: leaf(0x01) }), B = node(2, { 0: leaf(0xff) }), A2 = node(2, { 0: leaf(0x02), 1: leaf(0x01) });
  const shape = node(3, { 0: A, 7: B }), skin = node(3, { 0: A2, 7: B });
  // Ten words that gzip can't shrink, so both parts are stored as they are.
  const rand = mulberry(3), words = Uint32Array.from({ length: 10 }, () => Math.floor(rand() * 2 ** 32));
  const file = await writeVdag([{ keys: keysOf(s), root: shape, D: 3, name: 'h', colour: { kind: 'baked', skin, words } }]);
  const secs = sectionsIn(file), at = tag => secs.find(x => x.tag === tag).body;
  assert.equal(toHex(at('NODE')), '01 00 00 81 00 03 03 01 00 01 ff');
  const wordBytes = toHex(new Uint8Array(words.buffer));
  assert.equal(toHex(at('ATTR')), `00 01 00 07 00 81 00 03 02 01 02 01 00 ${wordBytes}`);
  const desc = JSON.parse(new TextDecoder().decode(at('DESC'))).worlds[0];
  assert.deepEqual(desc.desc, { kind: 'baked' });
  assert.deepEqual(desc.skin, { voxels: 10, nodes: 6 }, 'A\', B, the root and three leaves');
  assert.equal(desc.nodes, 6);
  assert.equal(desc.voxels, 11);
  // The print, from ranks written out by hand: (1,0,0), (2,0,0), then B's 2³ block in octant order.
  const ranks = new Map([['1,0,0', 0], ['2,0,0', 1]]);
  for (let o = 0; o < 8; o++) ranks.set(`${4 + (o & 1)},${4 + (o >> 1 & 1)},${4 + (o >> 2)}`, 2 + o);
  assert.equal(desc.print, colourPrint(s, skin, 3, (x, y, z) => words[ranks.get(`${x | 0},${y | 0},${z | 0}`)]));
  // And back: the hand's ranks are the reader's.
  const { worlds: [w] } = await readVdag(file);
  const v = storeView({ keys: w.keys }), word = bakedWord(v, w.colour.skin, 3, w.colour.words);
  for (const [k, r] of ranks){ const [x, y, z] = k.split(',').map(Number); assert.equal(word(x, y, z), words[r], k); assert.equal(v.query(w.colour.skin, 3, x, y, z), 1); }
  assert.equal(createCounts(v).of(w.colour.skin), 10);
  assert.equal(w.colourStatus, 'baked');
  assert.equal(w.nodes, 6);
});
test('baked worlds, every voxel\'s word against a Morton decode', async () => {
  const rand = mulberry(17);
  for (let t = 0; t < 30; t++){
    const D = 1 + (t % 5), p = rand(), q = rand(), shift = Math.floor(rand() * D), cells = new Map();
    const on = (x, y, z) => { const k = `${x >> shift},${y >> shift},${z >> shift}`; if (!cells.has(k)) cells.set(k, rand() < p); return cells.get(k); };
    // Every few worlds the skin is all of the shape (hollow), or none of it.
    const kind = t % 6, inSkin = kind === 0 ? () => true : kind === 1 ? () => false : () => rand() < q;
    const w = bakedWorld(D, on, inSkin, rand), file = await writeVdag([inputOf(w, 'b')]);
    const { worlds: [back] } = await readVdag(file);
    assertBaked(w, back, `D=${D} t=${t}`);
    assert.equal(back.voxels, w.occ.reduce((a, v) => a + v, 0));
    // What step 3's job reads: createBaked over the file's view gives the words.
    const field = createBaked(storeView({ keys: back.keys }), back.colour.skin, D, back.colour.words), R = 2 ** D;
    for (let i = 0; i < R ** 3; i++) if (w.sk[i]) assert.equal(field(i % R, (i / R | 0) % R, i / R / R | 0), w.words[w.rank[i]] & 0xffffff);
    // Read and written again: the same bytes.
    assert.deepEqual(await writeVdag([{ keys: back.keys, root: back.root, D, name: 'b', colour: back.colour }]), file);
  }
});
test('a hollow world\'s skin is the shape: one back-reference', async () => {
  const w = bakedWorld(5, (x, y, z) => (x - 16) ** 2 + (y - 16) ** 2 + (z - 16) ** 2 < 150, () => true, mulberry(2));
  assert.equal(w.skin, w.root);
  const file = await writeVdag([inputOf(w, 'hollow')]), attr = sectionsIn(file).find(x => x.tag === 'ATTR').body;
  assert.equal(toHex(attr.subarray(0, 5)), '00 01 00 01 01', 'world 0, skin continues, stored, 1 byte: the 1st most recent level-5 node');
  assertBaked(w, (await readVdag(file)).worlds[0], 'hollow');
});
test('several baked worlds: each ATTR goes on from NODE alone, in any order', async () => {
  const rand = mulberry(23);
  const a = bakedWorld(5, (x, y, z) => x + y < 40 && z > 3, (x, y, z) => z === 4 || x + y > 30, rand);
  const b = bakedWorld(4, (x, y, z) => (x ^ y ^ z) & 1, () => rand() < 0.5, rand);
  const c = bakedWorld(5, (x, y, z) => x + y < 40 && z > 3, (x, y, z) => z > 20, rand);       // a's shape, another skin
  const l = (() => { const d = latticeDesc({ R: 5, n: [2, 1, 1] }), x = buildLattice(d); return { keys: keysOf(x.store), root: x.root, D: x.D, name: 'l', colour: { ...d, table: x.table } }; })();
  const input = [inputOf(a, 'a'), l, inputOf(b, 'b'), inputOf(c, 'c')];
  const file = await writeVdag(input, { colourOf }), { worlds } = await readVdag(file, { colourOf });
  assertBaked(a, worlds[0], 'a'); assertBaked(b, worlds[2], 'b'); assertBaked(c, worlds[3], 'c');
  assert.equal(worlds[1].colourStatus, 'same');
  // Each world is still pruned to itself: a's keys hold a's shape and skin and nothing of c's.
  const sv = storeView({ keys: worlds[0].keys });
  assert.equal(sv.size, storeView({ keys: (await readVdag(await writeVdag([input[0]]))).worlds[0].keys }).size);
  // The ATTR sections reversed, and moved in front of NODE: the same worlds.
  const secs = sectionsIn(file), attrs = secs.filter(x => x.tag === 'ATTR'), rest = secs.filter(x => x.tag !== 'ATTR');
  for (const order of [[...rest, ...attrs.slice().reverse()], [rest[0], ...attrs, ...rest.slice(1)]]){
    const back = (await readVdag(fileOf(order), { colourOf })).worlds;
    assertBaked(a, back[0], 'reordered a'); assertBaked(b, back[2], 'reordered b'); assertBaked(c, back[3], 'reordered c');
  }
  // Each one forgets its nodes: world 3's ATTR is the same bytes with world 0's colour gone.
  const plain = await writeVdag([{ ...input[0], colour: null }, l, inputOf(b, 'b'), inputOf(c, 'c')], { colourOf });
  const last = f => sectionsIn(f).filter(x => x.tag === 'ATTR').at(-1).body;
  assert.equal(toHex(last(plain)), toHex(last(file)));
  // c's skin shares a's shape, so it's smaller going on from the tables than on its own.
  const alone = encodeGraph(c.store, [c.skin], [5]).length, coder = graphEncoder(c.store);
  coder.encode([c.root], [5]);
  assert.ok(coder.aside([c.skin], [5]).length < alone);
});
test('the graph coders: aside forgets, and decodes what it encoded', () => {
  const w = bakedWorld(4, (x, y, z) => x < 10 || y > 3, (x, y, z) => x === 9 || y === 4 || z === 0, mulberry(4));
  const enc = graphEncoder(w.store), head = enc.encode([w.root], [4]), one = enc.aside([w.skin], [4]), two = enc.aside([w.skin], [4]);
  assert.equal(toHex(one), toHex(two), 'the second aside saw nothing of the first');
  const dec = graphDecoder();
  const [root] = dec.decode(head, [4]), [s1] = dec.aside(one, [4]), [s2] = dec.aside(two, [4]);
  assert.equal(s1, s2);
  assert.equal(dec.store.union(root, s1), root);
  assert.equal(createCounts(dec.store).of(s1), w.sk.reduce((a, v) => a + v, 0));
  // NODE made one level-4 node and each aside one more: 2 back is a forgotten one.
  assert.equal(dec.decode(hex('01'), [4])[0], root);
  assert.throws(() => dec.decode(hex('02'), [4]), /points 2 back at level 4, past the 1 nodes/);
});
test('baked lies: what the file says about its colours is held to them', async () => {
  const rand = mulberry(29), w = bakedWorld(4, (x, y, z) => x + y + z < 30, (x, y, z) => x + y + z > 20, rand);
  const plain = denseWorld(3, (x, y) => x < y);
  const file = await writeVdag([inputOf(w, 'w'), { keys: keysOf(plain.store), root: plain.root, D: 3, name: 'p' }]), secs = sectionsIn(file);
  const attr = secs.find(x => x.tag === 'ATTR'), others = secs.filter(x => x !== attr);
  const n = attr.body[3];   // the skin's length (one byte here)
  assert.ok(n < 128 && attr.body[4 + n] === 1 && attr.body[5 + n] === 0, 'a skin under 128 bytes and stored words, or the edits below miss');
  const head = attr.body.subarray(0, 6 + n), wordsAt = attr.body.subarray(6 + n);
  const withAttr = body => fileOf([...others, { tag: 'ATTR', body }]);
  const cat = (...bs) => { const o = new Uint8Array(bs.reduce((a, b) => a + b.length, 0)); let p = 0; for (const b of bs){ o.set(b, p); p += b.length; } return o; };
  assertBaked(w, (await readVdag(withAttr(attr.body))).worlds[0], 'as written');
  await assert.rejects(readVdag(fileOf(others)), /baked colours are missing/);
  await assert.rejects(readVdag(fileOf([...secs, attr])), /two ATTR sections/);
  // An empty skin and no words, which decode at any depth, for the plain world.
  await assert.rejects(readVdag(fileOf([...secs, { tag: 'ATTR', body: hex('01 01 00 02 00 00 01 00') }])), /doesn't mention/);
  await assert.rejects(readVdag(withAttr(cat(hex('05'), attr.body.subarray(1)))), /isn't there/);
  await assert.rejects(readVdag(withAttr(cat(hex('00 09'), attr.body.subarray(2)))), /skin encoding 9/);
  await assert.rejects(readVdag(withAttr(cat(head.subarray(0, 4 + n), hex('07 00'), wordsAt))), /word encoding 7/);
  await assert.rejects(readVdag(withAttr(cat(head, wordsAt.subarray(4)))), /baked words for/, 'a word short');
  await assert.rejects(readVdag(withAttr(cat(head, wordsAt.subarray(1)))), /whole 32-bit words/);
  await assert.rejects(readVdag(withAttr(cat(head, wordsAt.slice().reverse()))), /match their print/);
  await assert.rejects(readVdag(withAttr(cat(head.subarray(0, 3), hex('7f'), head.subarray(4)))), /ends early/);
  await assert.rejects(readVdag(fileOf(withDesc(secs, d => { d.worlds[0].skin.voxels++; return d; }))), /skin has .* not the/);
  await assert.rejects(readVdag(fileOf(withDesc(secs, d => { d.worlds[0].skin.nodes--; return d; }))), /skin has .* not the/);
  await assert.rejects(readVdag(fileOf(withDesc(secs, d => { delete d.worlds[0].skin; return d; }))), /baked colours/);
  await assert.rejects(readVdag(fileOf(withDesc(secs, d => { d.worlds[0].desc = { kind: 'kit' }; return d; }))), /baked colours/);
  await assert.rejects(readVdag(fileOf(withDesc(others, d => { d.worlds[1].skin = { voxels: 0, nodes: 0 }; return d; }))), /missing/);
  // A skin that isn't inside its shape, with every count beside it true: the writer doesn't look, the reader does.
  const out = bakedWorld(4, (x, y, z) => x + y + z < 30, () => true, rand), other = bakedWorld(4, (x, y, z) => x + y + z < 31, () => true, rand);
  const m = out.store.importKeys(keysOf(other.store));
  await assert.rejects(readVdag(await writeVdag([{ ...inputOf(out, 'o'), colour: { kind: 'baked', skin: m[other.skin], words: other.words } }])), /isn't inside its shape/);
  // A bare file can't have one.
  const bare = fileOf([{ tag: 'DESC', body: new TextEncoder().encode('{"kind":"one"}') }, { tag: 'ROOT', body: hex('01 03') }, { tag: 'NODE', body: cat(hex('01 00'), encodeGraph(plain.store, [plain.root], [3])) }]);
  assert.equal((await readVdag(bare)).worlds[0].voxels, plain.occ.reduce((a, v) => a + v, 0));
  await assert.rejects(readVdag(fileOf([...sectionsIn(bare), { tag: 'ATTR', body: hex('00') }])), /before world lists/);
});
test('the writer refuses a baked colour that isn\'t one', async () => {
  const w = bakedWorld(3, (x, y) => x < y, (x, y, z) => z < 4, mulberry(8));
  await assert.rejects(writeVdag([{ ...inputOf(w, 'w'), colour: { kind: 'baked', skin: w.skin, words: w.words.subarray(1) } }]), /words for/);
  await assert.rejects(writeVdag([{ ...inputOf(w, 'w'), colour: { kind: 'baked', skin: w.skin, words: [...w.words] } }]), /Uint32Array/);
  const lower = w.store.child(w.skin, 0) || w.store.child(w.skin, 1);
  await assert.rejects(writeVdag([{ ...inputOf(w, 'w'), colour: { kind: 'baked', skin: lower, words: w.words } }]), /level/);
});

/* ---- six bits a channel ------------------------------------------------------------------
   The rounding is written out here, not imported: to6 is round(v · 63 / 255)
   (attr-core.js), and a widened channel is round(q · 255 / 63). */
const six = v => Math.round(v * 63 / 255), wide = q => Math.round(q * 255 / 63);
const chan = (w, c) => w >>> 8 * c & 255;
test('six bits: every channel value, and the high byte kept whole', async () => {
  // D = 3, solid and its own skin: 512 words, each channel through all 256 values.
  const s = createStore(), root = s.solid(3), words = new Uint32Array(512);
  for (let i = 0; i < 512; i++) words[i] = ((i & 255) | (255 - (i & 255)) << 8 | (i * 37 & 255) << 16 | (i * 11 + 3 & 255) << 24) >>> 0;
  const input = { keys: keysOf(s), root, D: 3, name: 's', colour: { kind: 'baked', skin: root, words, bits: 6 } };
  const file = await writeVdag([input]), attr = sectionsIn(file).find(x => x.tag === 'ATTR').body;
  // world 0, skin continues, stored, 1 byte: the one back-reference; then the word encoding.
  assert.equal(toHex(attr.subarray(0, 5)), '00 01 00 01 01');
  assert.equal(attr[5], 2, 'word encoding 2: six bits');
  const { worlds: [w] } = await readVdag(file);
  assert.equal(w.colour.bits, 6);
  for (let i = 0; i < 512; i++){
    for (let c = 0; c < 3; c++){
      assert.equal(chan(w.colour.words[i], c), wide(six(chan(words[i], c))), `word ${i} channel ${c}`);
      assert.equal(six(chan(w.colour.words[i], c)), six(chan(words[i], c)), `word ${i} channel ${c}: another 6-bit value on screen`);
    }
    assert.equal(chan(w.colour.words[i], 3), chan(words[i], 3), `word ${i}: the high byte`);
  }
  assert.deepEqual([...sixBitWords(words)], [...w.colour.words]);
  // Again at six bits: the same bytes. At eight: the widened words, as they are.
  assert.deepEqual(await writeVdag([{ ...input, colour: w.colour }]), file);
  const eight = (await readVdag(await writeVdag([{ ...input, colour: { ...w.colour, bits: 8 } }]))).worlds[0];
  assert.equal(eight.colour.bits, 8);
  assert.deepEqual([...eight.colour.words], [...w.colour.words]);
  await assert.rejects(writeVdag([{ ...input, colour: { ...input.colour, bits: 7 } }]), /6 or 8 bits/);
});
test('six bits by hand: the stored bytes are each channel\'s 6-bit value', async () => {
  const s = createStore(), root = s.solid(2), rand = mulberry(41), words = Uint32Array.from({ length: 64 }, () => Math.floor(rand() * 2 ** 32));
  const file = await writeVdag([{ keys: keysOf(s), root, D: 2, name: 'h', colour: { kind: 'baked', skin: root, words, bits: 6 } }]);
  const attr = sectionsIn(file).find(x => x.tag === 'ATTR').body, want = new Uint8Array(256);
  for (let i = 0; i < 64; i++) for (let c = 0; c < 4; c++) want[4 * i + c] = c < 3 ? six(chan(words[i], c)) : chan(words[i], 3);
  assert.equal(toHex(attr.subarray(0, 6)), '00 01 00 01 01 02', 'world, skin continues, stored, 1 byte, the back-reference, six bits');
  const code = attr[6], body = attr.subarray(7);
  assert.equal(toHex(code ? gunzipSync(body) : body), toHex(want));
});
test('six bits through the job: lod 0 the same words, coarse lods at most a step off', async () => {
  const w = solidBaked(7, 61), counts = createCounts(w.store);
  const file = await writeVdag([{ keys: keysOf(w.store), root: w.root, D: 7, name: 'j', colour: { kind: 'baked', skin: w.skin, words: w.words, bits: 6 } }]);
  const { worlds: [b] } = await readVdag(file), v = storeView({ keys: b.keys }), vc = createCounts(v);
  const f8 = createBaked(w.store, w.skin, 7, w.words, { counts }), f6 = createBaked(v, b.colour.skin, 7, b.colour.words, { counts: vc });
  let coarse = 0, moved = 0;
  for (let lod = 0; lod <= 3; lod++){
    const n = 2 ** Math.max(0, 7 - lod - 6), lodRule = lod ? 'adaptive' : 'any';
    for (let cz = 0; cz < n; cz++) for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++){
      const k = { lod, cx, cy, cz };
      const a = expandChunk(w.store, w.root, 7, k, { counts, lodRule, seams: true, colour: f8 }), c = expandChunk(v, b.root, 7, k, { counts: vc, lodRule, seams: true, colour: f6 });
      assert.deepEqual(c.records, a.records);
      for (let i = 0; i < a.attrs.length; i++){
        if (lod === 0 && i < a.count){ assert.equal(c.attrs[i], a.attrs[i], `lod 0 record ${i}`); continue; }
        // A mean of widened channels is within half a 6-bit step of the 8-bit mean, so its 6-bit value within one.
        const p = attrRGB(a.attrs[i]), q = attrRGB(c.attrs[i]);
        for (let ch = 0; ch < 3; ch++) assert.ok(Math.abs(p[ch] - q[ch]) <= 1, `lod ${lod} record ${i}: ${p} against ${q}`);
        if (lod){ coarse++; if (c.attrs[i] !== a.attrs[i]) moved++; }
      }
    }
  }
  // Coarse words do move: otherwise the bound above held nothing.
  assert.ok(coarse > 1000 && moved > 0, `${moved} of ${coarse} coarse words moved`);
});
test('six bits: a stored channel past 63 is damage', async () => {
  // Random words at eight bits are stored as they are (gzip can't win); call them six.
  const rand = mulberry(43), w = bakedWorld(3, () => true, () => true, rand), file = await writeVdag([inputOf(w, 'x')]);
  const secs = sectionsIn(file), attr = secs.find(x => x.tag === 'ATTR');
  const at = 4 + attr.body[3];   // past the skin
  assert.equal(attr.body[at], 1); assert.equal(attr.body[at + 1], 0, 'stored, or the edit misses');
  const body = attr.body.slice(); body[at] = 2;
  await assert.rejects(readVdag(fileOf(secs.map(x => x === attr ? { tag: 'ATTR', body } : x))), /past 63/);
});

/* ---- files outlive code -----------------------------------------------------------------
   test/fixtures/vdag-core-541d9d6.js is the reader and writer every page had
   before ATTR, frozen. A baked file must open in it as its shape, with no
   colour and 'unknown'; a file with no baked world must be the bytes it
   writes, and anything it wrote must read here as it did there. */
const OLD = await import('./fixtures/vdag-core-541d9d6.js');
test('the reader before ATTR opens a baked file as its shape, with no colour', async () => {
  const rand = mulberry(47), w = bakedWorld(5, (x, y, z) => x * y < z * 20, (x, y, z) => (x + y) % 3 === 0, rand);
  const plain = denseWorld(4, (x, y) => x < y);
  for (const bits of [8, 6]){
    const file = await writeVdag([{ ...inputOf(w, 'old'), colour: { kind: 'baked', skin: w.skin, words: w.words, bits } }, { keys: keysOf(plain.store), root: plain.root, D: 4, name: 'p' }]);
    const { worlds: [o, p] } = await OLD.readVdag(file, { colourOf });
    assert.equal(o.colourStatus, 'unknown');
    assert.equal(p.colourStatus, 'none');
    assertSameWorld(plain, p.keys, p.root, 'the plain world beside it');
    assert.equal(o.colour, null);
    assertSameWorld(w, o.keys, o.root, `${bits} bits`);
    assert.equal(o.voxels, w.occ.reduce((a, v) => a + v, 0));
  }
});
/* Golden bytes. Worlds built here from dag-core alone, colour fields stubbed,
   so the bytes are a function of the format and nothing else: a change to
   them is a change to every reader's files. The named ones were checked
   against the writer before ATTR (the test above holds that every time). If
   one of these moves, the format moved: add a version or a section instead. */
const stubColour = () => (x, y, z) => (Math.floor(x) * 7 + Math.floor(y) * 13 + Math.floor(z) * 31) & 0xffffff;
/* What's pinned is the file with every compressed part unpacked and its
   compression byte left out: gzip's own bytes (and whether it won) belong to
   zlib's version, not the format. World numbers here are one byte. */
function canonical(file){
  const out = [file.subarray(0, 8)], un = (code, b) => code ? new Uint8Array(gunzipSync(b)) : b;
  for (const { tag, body: b } of sectionsIn(file)){
    let parts;
    if (tag === 'NODE') parts = [b.subarray(0, 1), un(b[1], b.subarray(2))];
    else if (tag === 'TBLE') parts = [b.subarray(0, 1), un(b[1], b.subarray(2))];
    else if (tag === 'ATTR'){
      const q = { p: 3 }; let n = 0, m = 1, x;
      do { x = b[q.p++]; n += (x & 127) * m; m *= 128; } while (x >= 128);
      parts = [b.subarray(0, 2), un(b[2], b.subarray(q.p, q.p + n)), b.subarray(q.p + n, q.p + n + 1), un(b[q.p + n + 1], b.subarray(q.p + n + 2))];
    } else parts = [b];
    out.push(new TextEncoder().encode(tag), ...parts.flatMap(p => [Uint8Array.of(p.length & 255, p.length >> 8 & 255, p.length >> 16 & 255, p.length >>> 24), p]));
  }
  const h = createHash('sha256');
  for (const p of out) h.update(p);
  return h.digest('hex').slice(0, 16);
}
function goldenWorlds(){
  const a = denseWorld(5, (x, y, z) => (x - 15) ** 2 + (y - 12) ** 2 + (z - 17) ** 2 < 120);
  const b = denseWorld(4, (x, y, z) => (x ^ y) & 2 || z > 12);
  const c = createStore(), solid = c.solid(6);
  const k = bakedWorld(5, (x, y, z) => x + y + z < 60 && x > 2, (x, y, z) => x + y + z > 50 || x === 3, mulberry(53));
  const h = bakedWorld(4, (x, y, z) => (x - 8) ** 2 + (y - 8) ** 2 + (z - 8) ** 2 < 40, () => true, mulberry(59));
  const view = { eye: [1.5, -2, 40], yaw: 0.5, pitch: -0.25 }, source = { world: 'shape:sphere', depth: 5, lattice: null, kit: null };
  return {
    named: { keys: keysOf(a.store), root: a.root, D: 5, name: 'named', colour: { kind: 'shape', name: 'sphere', D: 5 }, view, source },
    table: { keys: keysOf(b.store), root: b.root, D: 4, name: 'table', colour: { kind: 'lattice', R: 3, table: Int32Array.from({ length: 40 }, (_, i) => i * i - 300) } },
    plain: { keys: keysOf(c), root: solid, D: 6, name: 'plain' },
    baked8: inputOf(k, 'baked'),
    baked6: { ...inputOf(k, 'baked'), colour: { kind: 'baked', skin: k.skin, words: k.words, bits: 6 } },
    hollow: { ...inputOf(h, 'hollow'), colour: { kind: 'baked', skin: h.skin, words: h.words, bits: 6 } },
  };
}
// Files with no baked world: the writer before ATTR's bytes, and its files read here as there.
test('files without a baked world are the bytes the writer before ATTR makes', async () => {
  const g = goldenWorlds();
  for (const set of [['named'], ['table'], ['plain'], ['named', 'table', 'plain']]){
    const worlds = set.map(n => g[n]), now = await writeVdag(worlds, { colourOf: stubColour }), then = await OLD.writeVdag(worlds, { colourOf: stubColour });
    assert.equal(toHex(now), toHex(then), set.join('+'));
    const a = await readVdag(then, { colourOf: stubColour }), b = await OLD.readVdag(then, { colourOf: stubColour });
    assert.deepEqual(a.worlds.map(w => ({ ...w, keys: [...w.keys], colour: w.colour && { ...w.colour, table: w.colour.table && [...w.colour.table] } })),
                     b.worlds.map(w => ({ ...w, keys: [...w.keys], colour: w.colour && { ...w.colour, table: w.colour.table && [...w.colour.table] } })), set.join('+'));
  }
});
const GOLDEN = {
  named: 'c0157d6965046f41', table: 'a881093d94da6128', plain: 'a0027342fcac7c91', 'named+table+plain': 'b8cee4e462a6247c',
  baked8: 'd4e6ffbf63118d32', baked6: '31e6bd0c9d3a243b', hollow: 'e7a0f7e1fae221d0', 'baked8+named+hollow': '2558b63f2ed83d29',
};
test('golden bytes: the files of every kind of section are the bytes pinned', async () => {
  const g = goldenWorlds(), got = {};
  for (const name of Object.keys(GOLDEN)) got[name] = canonical(await writeVdag(name.split('+').map(n => g[n]), { colourOf: stubColour }));
  assert.deepEqual(got, GOLDEN);
  // And they read back as what they are.
  for (const name of Object.keys(GOLDEN)){
    const { worlds } = await readVdag(await writeVdag(name.split('+').map(n => g[n]), { colourOf: stubColour }), { colourOf: stubColour });
    worlds.forEach((w, i) => assert.equal(w.colourStatus, { named: 'same', table: 'same', plain: 'none' }[name.split('+')[i]] ?? 'baked', `${name} ${i}`));
  }
});

/* ---- the mutants ----------------------------------------------------------------------------
   Each is one string of vdag-core.js replaced, written to a numbered temp
   file, and this whole test file run against it in a child process
   (VDAG_CORE), so every test above is the oracle; the child skips this one.
   Every mutant must make the file fail. A mutant whose text no longer occurs
   exactly once fails here, so change the mutant along with the code.

   Not here, because they're equivalent: packed's gzip-only-where-it-wins
   (either choice reads back), the writer's own count checks against its
   input beyond what's listed (they guard callers, and a test of each is
   in 'the writer refuses'), and the phase messages. */
const MUTANTS = [
  ['graph: a reference past its table', 'if (d > t.length) throw', 'if (d > t.length + 1) throw'],
  ['graph: bytes after it allowed', "if (r.p !== bytes.length) throw damaged(`${bytes.length - r.p} bytes follow the graph`);", ''],
  ['graph: a zero mask allowed', "if (!m) throw damaged('a node has no children');", ''],
  ['graph: an empty root missed', 'bytes[r.p] === 0 && bytes[r.p + 1] === 0', 'bytes[r.p] === 0 && bytes[r.p + 1] === 1'],
  ['encoder: aside keeps its places', 'for (const id of added) where[id] = -1;', ''],
  ['encoder: aside keeps its counts', 'counts.set(saved);', ''],
  ['decoder: aside keeps its tables', 'finally { tables.forEach((t, l) => { t.length = lengths[l]; }); }', 'finally {}'],
  ['read: node counts unchecked', '(e.nodes !== nodes || e.voxels !== voxels)', '(e.voxels !== voxels)'],
  ['read: table words unchecked', "if (!bare && (e.tableWords ?? 0) !== (tableOf[i] ? tableOf[i].length : 0))", 'if (false)'],
  ['read: the skin outside its shape', 'if (bakedOf[i] && store.union(roots[i], bakedOf[i].skin) !== roots[i])', 'if (false)'],
  ['read: a missing ATTR allowed', "if (says !== !!bakedOf[i] || (says && !(e.skin && e.desc?.kind === 'baked')))", 'if (false)'],
  ['read: two ATTRs allowed', "if (bakedOf[i]) throw damaged(`world ${i + 1} has two ATTR sections`);", ''],
  ['read: skin counts unchecked', 'if (e.skin.voxels !== sv || e.skin.nodes !== sn)', 'if (false)'],
  ['read: word count unchecked', 'if (b.words.length !== sv)', 'if (false)'],
  ['read: the print unchecked', "if (e.print !== bakedPrint(view, skin, D, b.words))", 'if (false)'],
  ['read: a channel past 63 allowed', "if (w & 0xc0c0c0) throw damaged('a six-bit baked colour has a channel past 63');", ''],
  ['print: rank counts its own octant', 'for (let j = 0; j < o; j++){ const c = store.child(id, j);', 'for (let j = 0; j <= o && j < 8; j++){ const c = store.child(id, j);'],
  ['print: of the shape, not the words', 'colourPrint(store, skin, D, bakedWord(store, skin, D, words, undefined, as))', 'colourPrint(store, skin, D, () => 0)'],
  ['six: truncated, not rounded', 'const narrow6 = w => (to6(w & 255) | to6(w >> 8 & 255) << 8 | to6(w >> 16 & 255) << 16', 'const narrow6 = w => ((w & 255) >> 2 | (w >> 10 & 63) << 8 | (w >> 18 & 63) << 16'],
  ['six: widened by a shift', 'Math.round(q * 255 / 63)', 'q << 2'],
  ['six: the high byte lost', 'to6(w >> 16 & 255) << 16 | (w & 0xff000000)', 'to6(w >> 16 & 255) << 16'],
  ['six: the print of the 8-bit words', "print = bakedPrint(view, s, w.D, words, bits === 6 ? x => widen6(narrow6(x)) : undefined);", 'print = bakedPrint(view, s, w.D, words);'],
];
test('every mutant of vdag-core is caught', { skip: MUTANT ? 'running a mutant' : false, timeout: 600000 }, async t => {
  const src = readFileSync(new URL('../vdag-core.js', import.meta.url), 'utf8'), me = fileURLToPath(import.meta.url);
  const here = name => pathToFileURL(fileURLToPath(new URL(`../${name}`, import.meta.url))).href;
  const dir = mkdtempSync(join(tmpdir(), 'vdag-mutants-'));
  // Without NODE_TEST_CONTEXT: node --test sets it on the files it runs, and a
  // child that inherits it reports to a parent runner that isn't listening, and
  // exits 0 whatever failed (every mutant "survived" the first try).
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const run = file => new Promise(done => {
    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', me], { env: { ...env, VDAG_CORE: file }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.on('close', code => done({ code, failed: [...out.matchAll(/^not ok \d+ - (.*)$/gm)].map(m => m[1]) }));
  });
  try {
    const files = MUTANTS.map(([name, from, to], k) => {
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in vdag-core.js`);
      const file = join(dir, `${k}-${name.split(':')[0]}.mjs`);
      writeFileSync(file, src.replace(from, to).replace("from './dag-core.js'", `from '${here('dag-core.js')}'`).replace("from './attr-core.js'", `from '${here('attr-core.js')}'`));
      return file;
    });
    // A few at a time: each child is the whole file, about 3 s.
    const results = new Array(files.length), width = Math.max(2, Math.min(8, availableParallelism() >> 1));
    let next = 0;
    await Promise.all(Array.from({ length: width }, async () => { while (next < files.length){ const k = next++; results[k] = await run(files[k]); } }));
    for (const [k, [name]] of MUTANTS.entries()) if (results[k].code !== 0) t.diagnostic(`mutant ${name}: ${results[k].failed.slice(0, 2).join('; ') || `exit ${results[k].code}`}`);
    assert.deepEqual(MUTANTS.filter((_, k) => results[k].code === 0).map(([name]) => name), [], 'mutants that survived');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
