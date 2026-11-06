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
     throw or give a world that really is what it says. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { createStore, createCounts, storeView, EMPTY, FULL, FIRST_NODE } from '../dag-core.js';
import { encodeGraph, decodeGraph, writeVdag, readVdag, printVoxels, colourPrint, resolveColour } from '../vdag-core.js';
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
const sample = async () => {
  const a = denseWorld(5, (x, y, z) => (x * 7 + y * 13 + z * 3) % 5 < 2), b = denseWorld(4, (x, y) => x < y);
  const d = latticeDesc({ R: 5, n: [1, 1, 1] }), l = buildLattice(d);
  const file = await writeVdag([{ keys: keysOf(a.store), root: a.root, D: 5, name: 'a' }, { keys: keysOf(b.store), root: b.root, D: 4, name: 'b' }, { keys: keysOf(l.store), root: l.root, D: l.D, name: 'l', colour: { ...d, table: l.table } }]);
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
});
