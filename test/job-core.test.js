/* job-core.js's fastChunk against chunk-core's expandChunk (with seams), the
   reference every dense oracle holds. Byte for byte: records, words, the
   seam tail, quads and open quads, occupied. On every chunk of small worlds
   at every lod, on the streamer's cut of big ones (D = 12 to 20, where
   counts are float64 and isFull walks), under all five lod rules, with
   poses and colour, with one cache shared across a world's jobs as a runner
   shares it, and after edits.

   The worlds are picked for the three shortcuts (docs/job-speed-log.md):
   terrain and flat ground for full nodes and their shells, the holed solid
   world for a full node with one cell missing, porous rows and the gyroid
   for per-brick masks, and every world for the seam test. And baked worlds
   (docs/glb-colour-plan.md step 3), whose field answers `mean` itself, so
   cellAttr takes another road: a solid shape with its skin and the skin
   alone (hollow) at D = 8, and a ball's shell at D = 20 in the streamer's
   cut. baked-core.test.js holds expandChunk's words for them to a dense
   oracle; here fastChunk is held to expandChunk. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createStore, createCounts, createClasses, OH48, EMPTY } from '../dag-core.js';
import { expandChunk, LOD_RULES } from '../chunk-core.js';
import { fastChunk, createJobCache } from '../job-core.js';
import { createWorld, selectChunks } from '../stream-core.js';
import { colourOf } from '../colours.js';
import { SHAPES, fieldOf } from '../experiments/shapes.mjs';
import { loadTestbed, rowsOf, automatonOf } from '../experiments/testbed-corpus.mjs';
import { buildKit, kitDesc } from '../kit-core.js';
import { buildCaves, caveDesc } from '../cave-core.js';
import { buildClay, clayDesc } from '../clay-core.js';
import { place } from '../edit-core.js';
import { createBaked } from '../baked-core.js';
import { solidBaked, shellBaked } from './baked-worlds.js';

const lodRuleOf = lod => lod === 0 ? 'any' : 'adaptive';     // the streamer's (stream-core DEFAULTS)

function shapeWorld(name, D){
  const s = createStore(), { root } = s.fromField(D, fieldOf(SHAPES.find(x => x.name === name), D));
  return { label: `${name} D=${D}`, store: s, root, D, colour: { kind: 'shape', name, D } };
}
const tb = loadTestbed(), ROWS = rowsOf(tb);
function rowWorld(row, L){
  const s = createStore(), a = automatonOf(tb, row.cfgFor(L));
  const { root, D } = s.fromRadix4(L, a.start, a.step, a.accept, a.keyOf);
  return { label: `row ${row.label} L=${L}`, store: s, root, D, colour: { kind: 'row', D } };
}
function holedWorld(){
  const s = createStore(), H = [100, 77, 140];
  const { root } = s.fromField(8, (k, x, y, z) => {
    const S = 2 ** k, inside = [x, y, z].every((v, a) => H[a] >= v * S && H[a] < (v + 1) * S);
    return !inside ? 1 : k === 0 ? 0 : -1;
  });
  return { label: 'solid with one hole D=8', store: s, root, D: 8, colour: null };
}
const kitWorld = D => { const desc = kitDesc({ D }), k = buildKit(desc); return { label: `kit D=${D}`, store: k.store, root: k.root, D, colour: desc }; };
const caveWorld = (D, G) => { const desc = caveDesc({ D, G }), c = buildCaves(desc); return { label: `caves D=${D}`, store: c.store, root: c.root, D, colour: desc }; };
/* A baked world carries its field (`field`), not a descriptor: a baked
   field is data (CLAUDE.md's colour rule). Solid draws the shape with the
   skin's words; hollow draws the skin itself (mesh-vdag's --hollow). */
function bakedWorld(b, label, hollow = false){
  const root = hollow ? b.skin : b.root;
  return { label, store: b.store, root, D: b.D, colour: null, field: createBaked(b.store, b.skin, b.D, b.words) };
}
const clayWorld = over => { const desc = clayDesc(over), c = buildClay(desc); return { label: `clay ${JSON.stringify(over)}`, store: c.store, root: c.root, D: desc.D, colour: desc }; };

/* Every chunk at every lod, or for a big world the leaves of the cut from a
   few eyes, which is what the streamer asks for. */
function chunksOf(w, eyes){
  const out = [];
  if (!eyes){
    for (let lod = 0; lod <= Math.max(0, w.D - 6); lod++){
      const g = Math.max(1, 2 ** (w.D - lod - 6));
      for (let z = 0; z < g; z++) for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) out.push({ lod, cx: x, cy: y, cz: z });
    }
    return out;
  }
  const world = createWorld(w.store, w.root, w.D), seen = new Set();
  for (const e of eyes){
    for (const c of selectChunks(world, e.map(v => v * world.side), {}).leaves){
      if (c.id === EMPTY || seen.has(c.key)) continue;
      seen.add(c.key); out.push({ lod: c.lod, cx: c.x, cy: c.y, cz: c.z });
    }
  }
  return out;
}

const same = (a, b, at) => {
  assert.deepEqual(Array.from(a.records), Array.from(b.records), `${at}: records`);
  if (b.attrs) assert.deepEqual(Array.from(a.attrs), Array.from(b.attrs), `${at}: words`);
  else assert.equal(a.attrs, null, `${at}: no words`);
  for (const f of ['count', 'borderStart', 'borderCount', 'quads', 'occupied', 'buried']) assert.equal(a[f], b[f], `${at}: ${f}`);
  assert.deepEqual(a.openQuads, b.openQuads, `${at}: openQuads`);
};

/* One world: the streamer's rules with poses and colour through one cache, and
   optionally every rule without. Returns how much of the walk was skipped. */
function check(w, { eyes = null, rules = false, every = 1, meanDepth = 1 } = {}){
  const counts = createCounts(w.store), classes = createClasses(w.store, OH48), colour = w.field || colourOf(w.colour);
  const cache = createJobCache(), chunks = chunksOf(w, eyes);
  let listed = 0, occupied = 0, records = 0;
  for (const [i, c] of chunks.entries()){
    const at = `${w.label} lod ${c.lod} chunk ${c.cx},${c.cy},${c.cz}`, lodRule = lodRuleOf(c.lod);
    const b = expandChunk(w.store, w.root, w.D, c, { classes, counts, lodRule, seams: true, colour, meanDepth });
    const a = fastChunk(w.store, w.root, w.D, c, { classes, counts, lodRule, colour, meanDepth, cache });
    same(a, b, at);
    occupied += b.occupied; records += b.records.length;
    if (rules && c.lod > 0 && i % every === 0) for (const r of LOD_RULES){
      // A fresh cache for each rule as well as the shared one, so a mask
      // made under one rule can't hide a wrong one under another.
      const opts = { counts, lodRule: r };
      const ref = expandChunk(w.store, w.root, w.D, c, { ...opts, seams: true });
      same(fastChunk(w.store, w.root, w.D, c, { ...opts, cache }), ref, `${at} rule ${r}`);
      same(fastChunk(w.store, w.root, w.D, c, opts), ref, `${at} rule ${r}, no cache`);
    }
  }
  return { chunks: chunks.length, occupied, records, cache: cache.stats };
}

test('small worlds, every chunk at every lod, the streamer\'s rules with poses and colour, and every rule', () => {
  const worlds = [shapeWorld('terrain', 8), shapeWorld('hills', 8), shapeWorld('gyroid', 8), shapeWorld('sphere', 7),
                  shapeWorld('box', 8), holedWorld(), rowWorld(ROWS.find(r => r.axis === 5), 4), rowWorld(ROWS.find(r => r.axis === 3), 4)];
  for (const w of worlds) check(w, { rules: true });
});

test('baked worlds: solid and hollow at D = 8 (every chunk, every rule), a ball\'s shell at D = 20 in the streamer\'s cut', () => {
  const b = solidBaked(8, 41);
  for (const w of [bakedWorld(b, 'baked solid D=8'), bakedWorld(b, 'baked hollow D=8', true)]){
    check(w, { rules: true });
    // The field's `mean` was asked: the road the named fields never take.
    // On the solid world some cells climbed (the seam tail's insides).
    assert.ok(w.field.stats.means > 0, `${w.label}: no means asked`);
  }
  // A ball of radius 100 (307,168 skin voxels) seen from 150 to 6,000 voxels
  // off its centre: the cut draws it at lods 0, 1, 3, 4 and 5, and the
  // adaptive rule exposes coarse cells with no skin, which climb.
  const s = bakedWorld(shellBaked(20, 100, 2.5, createCounts), 'baked shell D=20'), at = d => 0.5 + d / 2 ** 20;
  const r = check(s, { eyes: [[at(150), 0.5, 0.5], [0.5, at(400), 0.5], [0.5, 0.5, at(2000)], [at(6000), 0.5, 0.5]] });
  assert.ok(r.records > 100000 && s.field.stats.climbed > 0, JSON.stringify({ r, stats: s.field.stats }));
});

test('a D = 9 terrain at meanDepth 0 and 2; a second pass makes no new masks', () => {
  const w = shapeWorld('terrain', 9), counts = createCounts(w.store), cache = createJobCache();
  for (const meanDepth of [0, 2]) check(w, { meanDepth });
  const pass = () => { for (const c of chunksOf(w)) fastChunk(w.store, w.root, w.D, c, { counts, lodRule: lodRuleOf(c.lod), cache }); return { ...cache.stats }; };
  const one = pass(), two = pass();
  assert.ok(one.misses > 0 && two.misses === one.misses && two.hits > one.hits, `masks: ${JSON.stringify([one, two])}`);
});

test('the kit at D = 10 and the caves at D = 9, every chunk', () => {
  check(kitWorld(10), { rules: true, every: 4 });
  check(caveWorld(9, 48));
});

test('the streamer\'s cut of big worlds: terrain at D = 12, the kit at D = 14, clay and flat ground at D = 20', () => {
  check(shapeWorld('hills', 12), { eyes: [[0.5, 0.75, 0.5]] });
  check(kitWorld(14), { eyes: [[0.02, 0.12, 0.02]] });
  check(clayWorld({ D: 20 }), { eyes: [[0.5, 0.5002, 0.5]] });
  check(clayWorld({ D: 20, lump: 0, ground: true }), { eyes: [[0.1, 0.5001, 0.3]], rules: true, every: 16 });
});

/* Edits leave new ids beside the old: blocks of every size broken into flat
   ground and placed on it, so full nodes lose a voxel, shells meet holes and
   masks are made for bricks the cache has never seen, with the cache kept
   across the edits as a runner keeps it. */
test('after edits: holes and blocks in flat ground at D = 12, one cache across them', () => {
  const desc = clayDesc({ D: 12, lump: 0, ground: true });
  let { store, root } = buildClay(desc);
  const counts = createCounts(store), classes = createClasses(store, OH48), cache = createJobCache(), colour = colourOf(desc);
  // [x, y, z] in voxels, the block's level, and whether it fills or breaks.
  const c = 2 ** 11, edits = [[c, c - 1, c, 0, 0], [c + 7, c - 8, c - 3, 3, 0], [c - 64, c - 64, c - 64, 6, 0], [c + 100, c, c + 100, 2, 1], [c - 3, c - 16, c + 40, 4, 0]];
  for (const [x, y, z, level, fill] of edits){
    root = place(store, root, 12, level, x >> level, y >> level, z >> level, fill ? store.solid(level) : EMPTY);
    counts.update(); classes.update();
    // The chunk holding the edit at every lod, and its six neighbours.
    const near = [];
    for (let lod = 0; lod <= 6; lod++){
      const s = 64 << lod, [X, Y, Z] = [x, y, z].map(v => Math.floor(v / s));
      for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) near.push({ lod, cx: X + dx, cy: Y + dy, cz: Z + dz });
    }
    for (const k of near){
      const lodRule = lodRuleOf(k.lod);
      same(fastChunk(store, root, 12, k, { classes, counts, lodRule, colour, cache }),
           expandChunk(store, root, 12, k, { classes, counts, lodRule, seams: true, colour }), `edit ${x},${y},${z} level ${level}: lod ${k.lod} chunk ${k.cx},${k.cy},${k.cz}`);
    }
  }
});

/* ---- the mutants ---------------------------------------------------------------
   Each is one string of job-core.js replaced, written to a numbered temp file,
   imported and run against a corpus whose references are computed once: small
   worlds under every rule, the holed solid, a porous row, the kit's lods, flat
   ground's cut at D = 20 (counts past level 17) and the edited ground. Every
   mutant must be caught. A mutant whose text no longer occurs exactly once fails
   the test, so change the mutant along with the code.

   Not here, because they're equivalent (slower, never wrong): a full node in an
   apron walked instead of filled, a coarse answer recomputed instead of cached,
   SHELL_MIN 1, a full brick sent through a mask (it comes back ALL), the
   masked walk's own test of a cell's bit (its parent tested the same bit as a
   range of one; only a brick of one cell, lod = D, needs it), masks keyed
   without the lod (a node's id fixes its level, so its lod), and the shell
   forgetting a pose: a full brick is fixed by all 48 transforms, so its
   stabilizer is the whole group, and createClasses stores the smallest element
   of the coset, 0. The shell reads it anyway, so a pose that isn't 0 can't
   slip past. */
const MUTANTS = [
  ['shell: drops its faces', 'if (x > fx0 && x + h < fx1', 'if (x >= fx0 && x + h < fx1'],
  ['shell: interior miscounted', 'interior += h * h * h;', 'interior += h * h;'],
  ['shell: fill without the shell', 'shell(id, k, X0, Y0, Z0, index, pose, X0, Y0, Z0, X0 + s, Y0 + s, Z0 + s);', 'interior += s * s * s;'],
  ['occupied: interior left out', 'const occupied = n + interior;', 'const occupied = n;'],
  ['fill: a row short', 'for (let y = y0; y <= y1; y++){', 'for (let y = y0; y < y1; y++){'],
  ['apron: fill unclipped', 'Math.min(X0 + s - 1, hi[0])', 'X0 + s - 1'],
  ['mask: a range checks one word', 'for (const end = w + (span >> 5); w < end; w++)', 'for (const end = w + (span >> 6); w < end; w++)'],
  ['mask: an octet checks four', 'mask[a >> 5] >>> (a & 31) & 255', 'mask[a >> 5] >>> (a & 31) & 15'],
  ['mask: one cell too many', 'for (let i = 0; i < keep; i++){ const l', 'for (let i = 0; i <= keep; i++){ const l'],
  ['mask: ties by Morton index', '|| TIE_RANK[B_LOCAL[a]] - TIE_RANK[B_LOCAL[b]]', '|| B_LOCAL[a] - B_LOCAL[b]'],
  ['mask: apron unclipped', 'if (lo && (cx > hi[0] ||', 'if (false && (cx > hi[0] ||'],
  ['mask: one mask for every rule', "const k = rule + ':' + lod;", "const k = '' + lod;"],
  ['seam: keys collide', '((x >> 1) + 1) + 34 * (((y >> 1) + 1)', '((x >> 1) + 1) + 33 * (((y >> 1) + 1)'],
  ['seam: a level short', 'for (let b = CHUNK_LEVELS - 2; b >= 0', 'for (let b = CHUNK_LEVELS - 2; b > 0'],
  ['seam: the wrong neighbour', 'const s = x > 63 ? 0 : x < 0 ? 1', 'const s = x > 63 ? 1 : x < 0 ? 0'],
  ['seam: cached answers inverted', 'if (f !== 2) return f === 1;', 'if (f !== 2) return f === 0;'],
  ['mask: shadow made as adaptive', "if (rule === 'shadow'){", 'if (false){'],
  ['walk: the brick pose not read', 'if (classes && id >= FIRST_NODE) pose = classes.pose(id);\n      if (perBrick', 'if (perBrick'],
];
function mutantCorpus(){
  const groups = [];
  const add = (w, chunks, ruleSets) => {
    const counts = createCounts(w.store), classes = createClasses(w.store, OH48), colour = w.field || colourOf(w.colour);
    // One cache for the world, rules interleaved chunk by chunk, so a mask
    // made under one rule is there when another asks.
    const cases = [];
    for (const c of chunks) for (const rules of ruleSets){
      const opts = rules === 'streamer' ? { classes, counts, lodRule: lodRuleOf(c.lod), colour } : { counts, lodRule: rules };
      cases.push({ c, opts, ref: expandChunk(w.store, w.root, w.D, c, { ...opts, seams: true }) });
    }
    groups.push({ w, cases });
  };
  const coarse = chunks => chunks.filter(c => c.lod > 0);
  const t8 = shapeWorld('terrain', 8), g8 = shapeWorld('gyroid', 8);
  add(t8, chunksOf(t8), ['streamer']);
  add(shapeWorld('terrain', 8), coarse(chunksOf(t8)), LOD_RULES);
  add(g8, coarse(chunksOf(g8)), ['adaptive', 'volume']);
  const h = holedWorld(); add(h, chunksOf(h), ['streamer']);
  const r = rowWorld(ROWS.find(x => x.axis === 5), 4); add(r, chunksOf(r), ['streamer']);
  const k = kitWorld(10); add(k, coarse(chunksOf(k)), ['streamer']);
  const sb = solidBaked(7, 43), bk = bakedWorld(sb, 'baked solid D=7'); add(bk, chunksOf(bk), ['streamer']);
  // A one-voxel shell, the content shadow adds cells to (docs/lodacne.md):
  // on solid terrain shadow is adaptive, and its mask's mutant would hide.
  const hb = bakedWorld(sb, 'baked hollow D=7', true); add(hb, coarse(chunksOf(hb)), ['shadow']);
  const f = clayWorld({ D: 20, lump: 0, ground: true }); add(f, chunksOf(f, [[0.1, 0.5001, 0.3]]).filter((_, i) => i % 8 === 0), ['streamer']);
  return groups;
}
function runCorpus(groups, M){
  for (const { w, cases } of groups){
    const cache = M.createJobCache();
    for (const { c, opts, ref } of cases) same(M.fastChunk(w.store, w.root, w.D, c, { ...opts, cache }), ref, `${w.label} lod ${c.lod} chunk ${c.cx},${c.cy},${c.cz} ${opts.lodRule}`);
  }
}
test('every mutant of job-core is caught', async t => {
  const src = readFileSync(new URL('../job-core.js', import.meta.url), 'utf8');
  const here = name => pathToFileURL(new URL(`../${name}`, import.meta.url).pathname).href;
  const groups = mutantCorpus();
  runCorpus(groups, { fastChunk, createJobCache });           // the corpus passes on the real one
  const dir = mkdtempSync(join(tmpdir(), 'job-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in job-core.js`);
      const file = join(dir, `${k}-${name.split(':')[0]}.mjs`);
      writeFileSync(file, src.replace(from, to).replace("from './dag-core.js'", `from '${here('dag-core.js')}'`).replace("from './chunk-core.js'", `from '${here('chunk-core.js')}'`));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { runCorpus(groups, M); } catch (e) { caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
