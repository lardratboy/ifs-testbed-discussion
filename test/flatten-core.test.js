/* A saved edited world (flatten-core.js, and dag-core's surfaceOf under it;
   docs/open-questions.md §1, road 2; docs/save-edits-log.md).

   Held to things that compute it their own way:

   - **The skin is the voxels that can show.** surfaceOf on random worlds
     (D = 3 to 6, noise over a slab, so the edge and buried bulk are both
     there) against a dense grid asking each voxel's six neighbours, outside
     the world empty. On D = 20 ground, where nothing dense fits, against the
     slab's closed form.
   - **The skin is what the chunks draw.** On an edited clay world (blocks
     placed and broken, a named child and a baked child dropped, through
     log-core's one log), the skin's voxel count is the sum of every lod-0
     chunk's main records, as expandChunk counts them with seams.
   - **The file is the session at lod 0.** Every lod-0 chunk of the flattened
     world, its baked field built by colours.js, has the session's records
     (tail included) and the session's attribute words for every main record,
     the session's field being the workers' (createOneTable over the log).
     Then the same after writeVdag at six bits and readVdag: the words the
     job quantizes to are the eight-bit ones' (vdag-core's ATTR note).
   - **Prune.** The flattened world's shape is the session's root alone: its
     pruned keys are the session's pruned to the root, word for word, while
     the session's store holds an undone edit's nodes too.
   - **Refusals**: a skin over `max` throws before any word is sampled (the
     field is never called), and a world with no field throws.
   - **Saved, edited again, saved again** (docs/edit-saved-plan.md §6, §8):
     the first file, read back at six bits, imported as itself, and edited
     through a one log of its own (blocks, breaks under the old hole, into
     the lump and deep into the ground, a baked and a named drop, a break
     into the drop), its field sceneField over the baked base, with `mean`.
     The second file draws that session's lod 0 word for word, before and
     after six bits. The trap §6 names is asserted present: voxels the
     breaks exposed whose point-road word (rgb8, then six bits) isn't the
     word the job draws from the mean.

   Then mutants of dag-core.js's surfaceOf and of flatten-core.js (the
   one-log.test.js way: one replaced string each, written to a temp file with
   its imports rewritten, run through the suites, which must throw). A mutant
   whose text no longer occurs exactly once fails here, so change it with the
   code. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as dag from '../dag-core.js';
import * as flat from '../flatten-core.js';
import { createStore, createCounts, prune, storeView, EMPTY } from '../dag-core.js';
import { expandChunk, mortonXYZ, cellOf } from '../chunk-core.js';
import { createOneLog, createOneTable } from '../log-core.js';
import { PALETTE } from '../edit-core.js';
import { PROPER } from '../scatter-core.js';
import { buildClay, clayDesc } from '../clay-core.js';
import { colourOf } from '../colours.js';
import { writeVdag, readVdag, sixBitWords } from '../vdag-core.js';
import { attrOf8 } from '../attr-core.js';
import { SHAPES, fieldOf as shapeFieldOf } from '../experiments/shapes.mjs';
import { solidBaked, mulberry } from './baked-worlds.js';

// The first place two lists differ, or −1 (CLAUDE.md: never deepEqual a long list a mutant can break).
function firstDiff(a, b){
  if (a.length !== b.length) return Math.min(a.length, b.length);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return i;
  return -1;
}
const same = (a, b, what) => { const i = firstDiff(a, b); assert.equal(i, -1, `${what}: first differs at ${i} (${a[i]} against ${b[i]}; lengths ${a.length}, ${b.length})`); };

/* ---- the skin against a dense grid ---------------------------------------------- */
function randomWorld(t){
  const D = 3 + t % 4, R = 2 ** D, occ = new Uint8Array(R ** 3), rand = mulberry(9973 * t + 1), p = rand();
  for (let i = 0; i < occ.length; i++){
    const y = (i / R | 0) % R;
    // Every third: a slab over the bottom half with noise above, so there's buried bulk.
    occ[i] = t % 3 === 0 ? (y < R / 2 || rand() < 0.1 ? 1 : 0) : rand() < p ? 1 : 0;
  }
  return { D, R, occ };
}
function surfaceSuite(M){
  for (let t = 0; t < 24; t++){
    const { D, R, occ } = randomWorld(t), st = createStore(), root = st.fromDense(occ, R).root, sk = M.surfaceOf(st, root, D);
    const at = (x, y, z) => x < 0 || y < 0 || z < 0 || x >= R || y >= R || z >= R ? 0 : occ[x + R * (y + R * z)];
    const want = new Uint8Array(R ** 3);
    for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
      want[x + R * (y + R * z)] = at(x, y, z) && !(at(x + 1, y, z) && at(x - 1, y, z) && at(x, y + 1, z) && at(x, y - 1, z) && at(x, y, z + 1) && at(x, y, z - 1)) ? 1 : 0;
    assert.equal(sk, st.fromDense(want, R).root, `world ${t} (D = ${D}): the skin isn't the dense grid's (equal sets are equal ids)`);
  }
}
test('the skin is every solid voxel with an empty face neighbour, the edge empty', () => surfaceSuite({ surfaceOf: dag.surfaceOf }));

test('the skin of D = 20 ground is its closed form, counted and not walked', () => {
  // Ground 64 deep across the whole world: top and bottom faces, and the ring
  // round the sides less its top and bottom rows, 4(S − 1) columns of g − 2
  // (clay-core's ground with no lump).
  const d = clayDesc({ D: 20, ground: true, lump: 0 }), w = buildClay(d), S = 2 ** 20, g = 64;
  const t0 = performance.now(), sk = dag.surfaceOf(w.store, w.root, 20), ms = performance.now() - t0;
  assert.equal(createCounts(w.store).of(sk), 2 * S * S + 4 * (S - 1) * (g - 2));
  assert.ok(ms < 1000, `${ms.toFixed(0)} ms: a slab is a neighbourhood a level`);
});

/* ---- an edited world ---------------------------------------------------------------
   Clay at D = 8 on its ground (a 64 ball on a slab 64 deep), with a baked
   child (baked-worlds.js's balls) and a named one (the torus) dropped, blocks
   placed in the air and on the lump, a block broken out of the ground, and
   one place undone, so the session's store holds nodes the root doesn't. */
const D = 8, N = 2 ** D;
let EDITED = null;
function edited(){
  if (EDITED) return EDITED;
  const desc = clayDesc({ D, lump: 64, ground: true }), store = createStore(), { root } = buildClay(desc, store);
  const b = solidBaked(5, 3), t = createStore(), torus = { kind: 'shape', name: 'torus', D: 5 };
  const kids = [
    { store: b.store, root: b.root, D: 5, skin: b.skin, colour: { kind: 'baked', skin: b.skin, words: b.words }, name: 'balls' },
    { store: t, root: t.fromField(5, fieldOfShape('torus', 5)).root, D: 5, colour: torus, name: 'torus' },
  ];
  const log = createOneLog(root);
  assert.ok(log.drop(store, D, { world: kids[0], at: [100, 120, 90], turn: PROPER[3], scale: 0 }));
  assert.ok(log.place(store, D, { level: 2, X: 10, Y: 50, Z: 10 }, PALETTE[1]));        // in the air
  assert.ok(log.drop(store, D, { world: kids[1], at: [140, 118, 130], turn: PROPER[7], scale: 1 }));
  assert.ok(log.place(store, D, { level: 1, X: 64, Y: 96, Z: 64 }, PALETTE[2]));        // on top of the lump
  assert.ok(log.erase(store, D, { level: 3, X: 4, Y: 15, Z: 20 }));                       // a hole in the ground
  assert.ok(log.place(store, D, { level: 0, X: 3, Y: 200, Z: 3 }, PALETTE[4]));
  assert.ok(log.undo());                                                                   // its node stays in the store
  assert.ok(log.place(store, D, { level: 0, X: 255, Y: 128, Z: 0 }, PALETTE[5]));        // on the world's edge
  const counts = createCounts(store);
  const table = createOneTable(store, (c, Dc) => colourOf(c, { store, counts: createCounts(store), D: Dc }));
  table.sync(log.delta());
  counts.update();
  const field = table.field(colourOf(desc, { store, counts, D }));
  return EDITED = { desc, store, root: log.root, counts, field, log };
}
function fieldOfShape(name, Ds){ return shapeFieldOf(SHAPES.find(s => s.name === name), Ds); }

// Every lod-0 chunk of a world, as a chunk job makes it (seams on).
function chunks(store, root, counts, colour){
  const out = [], n = N / 64;
  for (let cz = 0; cz < n; cz++) for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++)
    out.push(expandChunk(store, root, D, { lod: 0, cx, cy, cz }, { seams: true, counts, colour }));
  return out;
}
function sameFrames(a, b, what){
  for (let i = 0; i < a.length; i++){
    same(a[i].records, b[i].records, `${what}, chunk ${i}: records`);
    assert.equal(a[i].borderStart, b[i].borderStart, `${what}, chunk ${i}: where the tail starts`);
    same(a[i].attrs.subarray(0, a[i].borderStart), b[i].attrs.subarray(0, b[i].borderStart), `${what}, chunk ${i}: the main records' words`);
  }
}
let SESSION = null;
const session = () => SESSION ??= (() => { const E = edited(); return chunks(E.store, E.root, E.counts, E.field); })();

function flattenSuite(M){
  const E = edited(), f = M.flatten(E.store, E.root, D, E.field), fs = storeView({ keys: f.keys }), fc = createCounts(fs);
  // Prune: the shape is the root's nodes and nothing else.
  same(prune(f.keys, [f.root]).keys, prune(E.store.snapshot().keys, [E.root]).keys, 'the flattened shape against the session\'s root, pruned');
  assert.equal(prune(f.keys, [f.root, f.skin]).keys.length, f.keys.length, 'the flattened keys hold the root and the skin and nothing else');
  assert.equal(f.voxels, E.counts.of(E.root));
  // The skin is what the chunks draw.
  const S = session();
  assert.equal(f.skinVoxels, S.reduce((a, c) => a + c.borderStart, 0), 'the skin against the lod-0 main records');
  assert.equal(f.words.length, f.skinVoxels);
  // The file is the session at lod 0, before and after the file.
  sameFrames(chunks(fs, f.root, fc, colourOf({ kind: 'baked', skin: f.skin, words: f.words }, { store: fs, counts: fc, D })), S, 'flattened');
  return f;
}
test('a flattened edited world draws the session\'s lod 0, record for record and word for word', () => {
  const E = edited();
  assert.ok(E.store.size > prune(E.store.snapshot().keys, [E.root]).keys.length / 9, 'the session holds nodes its root doesn\'t (the undone place)');
  flattenSuite(flat);
});

test('and so does its file, written at six bits and read back', async () => {
  const f = flat.flatten(edited().store, edited().root, D, edited().field);
  const bytes = await writeVdag([flat.flatWorld(f, { name: 'clay, edited', view: { eye: [1, 2, 3], yaw: 0.5, pitch: -0.25 } })]);
  const { worlds: [w] } = await readVdag(bytes);
  assert.equal(w.colourStatus, 'baked');
  assert.equal(w.name, 'clay, edited');
  const vs = storeView({ keys: w.keys }), vc = createCounts(vs);
  sameFrames(chunks(vs, w.root, vc, colourOf(w.colour, { store: vs, counts: vc, D })), session(), 'read back');
});

test('the steps: prune, skin, then words, and the same world run straight through', () => {
  const E = edited(), steps = flat.flattenSteps(E.store, E.root, D, E.field), phases = [];
  let r;
  while (!(r = steps.next()).done) phases.push(r.value.phase);
  assert.deepEqual(phases.slice(0, 2), ['prune', 'skin']);
  assert.ok(phases.length > 3 && phases.slice(2).every(p => p === 'words'), 'words a block at a time');
  same(r.value.words, flat.flatten(E.store, E.root, D, E.field).words, 'the words, stepped and straight');
});

test('refusals: a skin over the limit before any word, and a world with no colour', () => {
  const E = edited();
  let asked = 0;
  const counting = (...a) => { asked++; return E.field(...a); };
  assert.throws(() => flat.flatten(E.store, E.root, D, counting, { max: 1000 }), /can't be saved: [\d,.]+ (million )?voxels can show/);
  assert.equal(asked, 0, 'no word sampled before the refusal');
  assert.throws(() => flat.flatten(E.store, E.root, D, null), /needs the world's colour field/);
  // An empty world flattens to nothing at all.
  const e = flat.flatten(createStore(), EMPTY, D, E.field);
  assert.equal(e.skinVoxels, 0); assert.equal(e.words.length, 0);
});

/* ---- saved, edited again, saved again (docs/edit-saved-plan.md §6, §8) ------------
   The first file as the page holds it: written at six bits and read back (the
   writer numbers the keys its own way, so ids are the file's, not the
   flatten's), its keys imported into a real store id for id (the page's
   check). Then a one log over it and the session's field as the workers
   build it. Made once, awaited before any suite asks for it (againReady). */
let AGAIN = null;
const readBack = async f => (await readVdag(await writeVdag([flat.flatWorld(f, { name: 'clay, edited' })]))).worlds[0];
async function againReady(){
  if (AGAIN) return AGAIN;
  const E = edited(), f1 = flat.flatten(E.store, E.root, D, E.field), w1 = await readBack(f1);
  const store = createStore(), ids = store.importKeys(w1.keys);
  assert.ok(ids.every((v, i) => v === i), 'the first file doesn\'t import as itself');
  const log = createOneLog(w1.root), b = solidBaked(5, 11), t = createStore();
  const kids = [
    { store: b.store, root: b.root, D: 5, skin: b.skin, colour: { kind: 'baked', skin: b.skin, words: b.words }, name: 'balls' },
    { store: t, root: t.fromField(5, fieldOfShape('torus', 5)).root, D: 5, colour: { kind: 'shape', name: 'torus', D: 5 }, name: 'torus' },
  ];
  assert.ok(log.erase(store, D, { level: 3, X: 4, Y: 14, Z: 20 }));                       // under the first file's hole
  assert.ok(log.erase(store, D, { level: 2, X: 39, Y: 39, Z: 32 }));                      // into the lump's side
  assert.ok(log.erase(store, D, { level: 4, X: 12, Y: 7, Z: 3 }));                        // deep into the ground
  assert.ok(log.place(store, D, { level: 1, X: 64, Y: 94, Z: 64 }, PALETTE[6]));         // on top of the lump
  assert.ok(log.drop(store, D, { world: kids[0], at: [60, 100, 60], turn: PROPER[9], scale: 0 }));   // half buried
  assert.ok(log.drop(store, D, { world: kids[1], at: [180, 120, 180], turn: PROPER[2], scale: 0 }));
  assert.ok(log.erase(store, D, { level: 2, X: 19, Y: 28, Z: 19 }));                      // into the baked drop
  assert.ok(log.place(store, D, { level: 0, X: 66, Y: 140, Z: 66 }, PALETTE[2]));
  const counts = createCounts(store), table = createOneTable(store, (c, Dc) => colourOf(c, { store, counts: createCounts(store), D: Dc }));
  table.sync(log.delta());
  counts.update();
  const field = table.field(colourOf(w1.colour, { store, counts, D }));
  return AGAIN = { store, root: log.root, counts, field, f1, w1 };
}
const again = () => { if (!AGAIN) throw new Error('again(): await againReady() first'); return AGAIN; };
let SESSION2 = null;
const session2 = () => SESSION2 ??= (() => { const A = again(); return chunks(A.store, A.root, A.counts, A.field); })();
function againSuite(M){
  const A = again(), f = M.flatten(A.store, A.root, D, A.field), fs = storeView({ keys: f.keys }), fc = createCounts(fs), S = session2();
  assert.equal(f.voxels, A.counts.of(A.root));
  assert.equal(f.skinVoxels, S.reduce((a, c) => a + c.borderStart, 0), 'the second skin against the lod-0 main records');
  sameFrames(chunks(fs, f.root, fc, colourOf({ kind: 'baked', skin: f.skin, words: f.words }, { store: fs, counts: fc, D })), S, 'saved again');
  return f;
}
test('a saved world edited and saved again draws the second session\'s lod 0, word for word', async () => {
  const A = await againReady();
  assert.equal(typeof A.field.mean, 'function', 'the scene over a baked world has no mean');
  // §6's trap is here: exposed insides whose rounded point word draws another word.
  const S = session2(), N0 = 2 ** D / 64;
  let trap = 0;
  S.forEach((c, i) => {
    const o = [i % N0, Math.floor(i / N0) % N0, Math.floor(i / (N0 * N0))].map(v => 64 * v);
    for (let j = 0; j < c.borderStart; j++){
      const [x, y, z] = mortonXYZ(cellOf(c.records[j])), w = A.field(o[0] + x + 0.5, o[1] + y + 0.5, o[2] + z + 0.5, 0);
      if (attrOf8(w & 255, w >> 8 & 255, w >> 16 & 255) !== c.attrs[j]) trap++;
    }
  });
  assert.ok(trap > 20, `only ${trap} voxels where the point road's word isn't the job's: the trap isn't tested`);
  againSuite(flat);
});
test('and so does the second file, read back from six bits', async () => {
  const A = await againReady();
  // The first file came back with the words a six-bit file gives (vdag-core's sixBitWords).
  same(A.w1.colour.words, sixBitWords(A.f1.words), 'the first file\'s words read back');
  const w2 = await readBack(flat.flatten(A.store, A.root, D, A.field)), vs = storeView({ keys: w2.keys }), vc = createCounts(vs);
  sameFrames(chunks(vs, w2.root, vc, colourOf(w2.colour, { store: vs, counts: vc, D })), session2(), 'the second file read back');
});

/* ---- mutants -------------------------------------------------------------------- */
const SUITES = { surface: surfaceSuite, flatten: flattenSuite, again: againSuite };
const MUTANTS = [
  ['dag', 'surface: the edge counts as solid', 'return rec(D, root, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY);', 'const W = store.solid(D); return rec(D, root, W, W, W, W, W, W);'],
  ['dag', 'surface: +x across the wrong face', 'bx ? ch(px, o ^ 1) : ch(n, o | 1)', 'bx ? ch(px, o) : ch(n, o | 1)'],
  ['dag', 'surface: −z from the wrong neighbour', 'bz ? ch(n, o ^ 4) : ch(mz, o | 4)', 'bz ? ch(n, o ^ 4) : ch(pz, o | 4)'],
  ['dag', 'surface: buried by five sides', 'pz === S && mz === S) return EMPTY;', 'pz === S) return EMPTY;'],
  ['dag', 'surface: the memo blind to −z', 'key[6] = mz;', 'key[6] = 0;'],
  ['dag', 'surface: a voxel needs every face open', 'px && mx && py && my && pz && mz ? EMPTY : FULL', 'px || mx || py || my || pz || mz ? EMPTY : FULL'],
  ['flat', 'words: sampled at the corner', 'field(x + 0.5, y + 0.5, z + 0.5, 0)', 'field(x, y, z, 0)'],
  ['flat', 'words: y and z swapped', 'walk(flat.child(id, o), level - 1, 2 * x + (o & 1), 2 * y + (o >> 1 & 1), 2 * z + (o >> 2))', 'walk(flat.child(id, o), level - 1, 2 * x + (o & 1), 2 * y + (o >> 2), 2 * z + (o >> 1 & 1))'],
  ['flat', 'words: the point road\'s rounded word for a field with mean', 'const mean = field.mean, acc', 'const mean = null, acc'],
  ['flat', 'words: the mean not quantized before it\'s stored', 'wide = v => Math.round(to6(v) * 255 / 63)', 'wide = v => Math.round(v)'],
  ['flat', 'refuse: the limit ignored', 'if (skinVoxels > max) throw', 'if (false) throw'],
  ['flat', 'prune: the solid nodes kept', 'const out = prune(flat.snapshot().keys, [r, skin]);', 'const out = { keys: flat.snapshot().keys, map: { [r]: r, [skin]: skin } };'],
];
test('every mutant of the skin and the flatten is caught', async t => {
  const FILES = { dag: 'dag-core.js', flat: 'flatten-core.js' };
  const src = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')]));
  const href = f => pathToFileURL(new URL(`../${f}`, import.meta.url).pathname).href;
  const dir = mkdtempSync(join(tmpdir(), 'flatten-mutants-'));
  // The refusal mutant is caught by the refusal test's own check, run here as a suite.
  const refusal = M => { const E = edited(); assert.throws(() => M.flatten(E.store, E.root, D, E.field, { max: 1000 }), /can't be saved/); };
  await againReady();
  try {
    for (const [k, [which, name, from, to]] of MUTANTS.entries()){
      assert.equal(src[which].split(from).length, 2, `mutant ${name}: its text must occur exactly once in ${FILES[which]}`);
      // The mutated file, and a flatten-core that imports it (for dag-core).
      const mutant = join(dir, `${k}-${which}.mjs`);
      writeFileSync(mutant, src[which].replace(from, to).replace(/from '\.\/([a-z-]+\.js)'/g, (_, f) => `from '${href(f)}'`));
      let entry = mutant;
      if (which === 'dag'){
        entry = join(dir, `${k}-flat.mjs`);
        writeFileSync(entry, src.flat.replace(/from '\.\/([a-z-]+\.js)'/g, (_, f) => `from '${f === FILES.dag ? pathToFileURL(mutant).href : href(f)}'`));
      }
      const F = await import(pathToFileURL(entry).href), G = which === 'dag' ? await import(pathToFileURL(mutant).href) : dag;
      const M = { surfaceOf: G.surfaceOf, flatten: F.flatten };
      let caught = null;
      for (const [suite, run] of Object.entries({ ...SUITES, refusal })){
        try { run(M); } catch (e){ caught = `${suite}: ${e.message.split('\n')[0]}`; break; }
      }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
