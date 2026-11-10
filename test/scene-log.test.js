/* The scene log and its follower (scene-core.js's createSceneLog and
   createSceneTable; docs/scene-plan.md step 3, docs/scene-log.md §3).

   The log is a drop's truth on the main thread, the table a worker's copy of
   it. This file holds each to things it computes its own way:

   - **The root is the live drops baked from scratch**, through random drops,
     undos and redos, against a list this file keeps with its own undo and
     redo stacks (never the log's `placements`, which is checked against the
     same list).
   - **Paint covers every placed voxel, and no more than the bounds.** Each
     drop is baked alone into an empty world and walked down to its level-6
     blocks with nothing but `child`: every block holding a voxel must be
     painted, every painted block must be in the world, and a drop whose cube
     lies wholly inside the world paints exactly the box of its blocks. A drop
     with no voxel in the world isn't an op (null, the redo branch kept), and
     one whose cube misses the world must be null. Undo and redo paint what
     the drop did.
   - **A follower fed deltas at random moments, as a tailer sends them, ends
     with the list this file expects**: T as prepared(store, p).id, the turn,
     scale and corner, and one field a world. Its scene field equals one built
     from that list with fields of its own, at sampled cells of every
     placement at levels 0–3, which is what catches a baked skin left in the
     child's ids. A world's words cross once.
   - **The sync rules**: a gap in the drops or the worlds throws, a new epoch
     must start at drop 0, and undo then a different drop (the same count) is
     a new epoch that rebuilds.
   - **Refusals**: a storeView parent, a second store, a baked colour whose
     skin isn't the world's, a child larger than its parent.

   Then 18 mutants made from the log's and the table's text, the
   scene-core.test.js way: one replaced string each, written to a numbered
   temp file, imported and run through every suite above, which must throw.
   A mutant whose text no longer occurs exactly once fails here, so change it
   with the code. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as core from '../scene-core.js';
import { createStore, createCounts, storeView, EMPTY } from '../dag-core.js';
import { createBaked } from '../baked-core.js';
import { PROPER } from '../scatter-core.js';
import { colourOf } from '../colours.js';
import { SHAPES, fieldOf as shapeField } from '../experiments/shapes.mjs';
import { solidBaked, mulberry } from './baked-worlds.js';

const D = 8, N = 2 ** D, BASE = { kind: 'shape', name: 'sphere', D };

/* Three children, built once (their stores are never written to): a baked
   one, a named one (a shape's colour in its own frame) and one with none. */
let KIDS = null;
function kids(){
  if (KIDS) return KIDS;
  const b = solidBaked(5, 3), n = solidBaked(5, 17), p = solidBaked(4, 29);
  return KIDS = [
    { store: b.store, root: b.root, D: 5, skin: b.skin, colour: { kind: 'baked', skin: b.skin, words: b.words } },
    { store: n.store, root: n.root, D: 5, colour: { kind: 'shape', name: 'torus', D: 5 } },
    { store: p.store, root: p.root, D: 4, colour: null },
  ];
}
const ball = () => {
  const store = createStore();
  return { store, root: store.fromField(D, shapeField(SHAPES.find(s => s.name === 'sphere'), D)).root };
};
/* A random drop: mostly the baked child, the 24 proper turns and now and then
   a mirror, scales −1 to +1, the cube wholly inside the world, hanging off an
   edge, or (rarely) missing the world altogether. */
function randomDrop(rand){
  const K = kids(), r = rand(), world = r < 0.5 ? K[0] : r < 0.8 ? K[1] : K[2];
  const scale = [-1, 0, 0, 1][Math.floor(rand() * 4)], side = 2 ** (world.D + scale);
  const turn = rand() < 0.9 ? PROPER[Math.floor(rand() * 24)] : Math.floor(rand() * 48);
  const how = rand(), at = [0, 0, 0];
  for (let i = 0; i < 3; i++){
    at[i] = how < 0.5 ? Math.floor(rand() * (N - side + 1))
          : how < 0.92 ? (i === 0 ? (rand() < 0.5 ? -Math.floor(rand() * (side - 1)) - 1 : N - side + 1 + Math.floor(rand() * (side - 1)))
                                  : Math.floor(rand() * (N + side - 1)) - side + 1)
          : (i === 0 ? (rand() < 0.5 ? -side - Math.floor(rand() * 9) : N + Math.floor(rand() * 9)) : Math.floor(rand() * N));
    if (rand() < 0.2) at[i] -= at[i] % 16;   // the 16 snap's repeats, aligned paths shared
  }
  return { world, at, turn, scale, inside: at.every(v => v >= 0 && v + side <= N), misses: at.some(v => v + side <= 0 || v >= N) };
}
const placementOf = d => ({ world: d.world, at: d.at, turn: d.turn, scale: d.scale });

/* A list kept by this file: drops pushed, undone and redone on stacks of its own. */
function ownList(){
  const live = [], redo = [];
  return { live, drop(p){ live.push(p); redo.length = 0; }, undo(){ redo.push(live.pop()); }, redo(){ live.push(redo.pop()); } };
}

/* ---- the suites, run on the core and on every mutant ------------------------------ */
function suiteRoots(M){
  const { store, root } = ball(), log = M.createSceneLog(root), own = ownList(), rand = mulberry(7);
  let drops = 0, nulls = 0;
  for (let step = 0; step < 70; step++){
    const r = rand();
    if (r < 0.15){ const u = log.undo(); assert.equal(!!u, own.live.length > 0, `step ${step}: undo`); if (u) own.undo(); }
    else if (r < 0.25){ const can = log.canRedo, u = log.redo(); assert.equal(!!u, can, `step ${step}: redo`); if (u) own.redo(); }
    else {
      const d = randomDrop(rand), canRedo = log.canRedo, count = log.count, out = log.drop(store, D, placementOf(d));
      if (out){ own.drop(placementOf(d)); drops++; }
      else { nulls++; assert.equal(log.count, count, 'a null drop changed the count'); assert.equal(log.canRedo, canRedo, 'a null drop ended the redo branch'); }
    }
    assert.equal(log.count, own.live.length, `step ${step}: count`);
    assert.equal(log.root, core.bakeScene(store, root, D, own.live), `step ${step}: the root isn't the live drops baked from scratch`);
    const got = log.placements();
    assert.equal(got.length, own.live.length);
    got.forEach((p, i) => {
      const q = own.live[i];
      assert.ok(p.world === q.world, `step ${step}: drop ${i}'s world`);
      assert.deepEqual([p.at, p.turn, p.scale], [q.at, q.turn ?? 0, q.scale ?? 0], `step ${step}: drop ${i}`);
    });
    assert.equal(log.rootAt(0), root);
    assert.equal(log.rootAt(log.count), log.root);
  }
  assert.ok(drops > 30 && nulls > 0, `${drops} drops, ${nulls} null`);
}

// The level-6 blocks holding a voxel of `id` (a level-D root), by child() alone.
function occupiedBlocks(store, id){
  const out = new Set();
  const walk = (n, k, X, Y, Z) => {
    if (n === EMPTY) return;
    if (k === 6){ out.add(`${X},${Y},${Z}`); return; }
    for (let o = 0; o < 8; o++) walk(store.child(n, o), k - 1, 2 * X + (o & 1), 2 * Y + (o >> 1 & 1), 2 * Z + (o >> 2));
  };
  walk(id, D, 0, 0, 0);
  return out;
}
function suitePaint(M){
  const { store, root } = ball(), log = M.createSceneLog(root), rand = mulberry(11), B = N / 64;
  let inside = 0, hanging = 0, empty = 0;
  for (let step = 0; step < 60; step++){
    const d = randomDrop(rand), p = placementOf(d), alone = occupiedBlocks(store, core.bakeScene(store, EMPTY, D, [p]));
    const out = log.drop(store, D, p);
    if (d.misses) assert.equal(out, null, `drop ${step} misses the world and is an op`);
    if (!out){ assert.equal(alone.size, 0, `drop ${step} has voxels in the world and was refused`); empty++; continue; }
    const keys = out.paint.map(b => `${b.X},${b.Y},${b.Z}`), set = new Set(keys);
    assert.equal(set.size, keys.length, `drop ${step}: a block painted twice`);
    for (const b of out.paint){
      assert.equal(b.level, 6);
      assert.ok([b.X, b.Y, b.Z].every(v => Number.isInteger(v) && v >= 0 && v < B), `drop ${step}: block ${b.X},${b.Y},${b.Z} isn't in the world`);
    }
    for (const k of alone) assert.ok(set.has(k), `drop ${step}: block ${k} holds a placed voxel and isn't painted`);
    if (d.inside){
      // Wholly inside, the content's bounds are the placed voxels' bounds.
      const xyz = [...alone].map(k => k.split(',').map(Number)), want = new Set();
      const lo = [0, 1, 2].map(i => Math.min(...xyz.map(v => v[i]))), hi = [0, 1, 2].map(i => Math.max(...xyz.map(v => v[i])));
      for (let Z = lo[2]; Z <= hi[2]; Z++) for (let Y = lo[1]; Y <= hi[1]; Y++) for (let X = lo[0]; X <= hi[0]; X++) want.add(`${X},${Y},${Z}`);
      assert.deepEqual([...set].sort(), [...want].sort(), `drop ${step}: inside the world, the paint is the box of its blocks`);
      inside++;
    } else hanging++;
    // Undo and redo paint what the drop did.
    assert.deepEqual(log.undo().paint, out.paint, `drop ${step}: undo's paint`);
    assert.deepEqual(log.redo().paint, out.paint, `drop ${step}: redo's paint`);
  }
  assert.ok(inside > 20 && hanging > 10 && empty > 0, `${inside} inside, ${hanging} hanging, ${empty} empty`);
}

// A follower that takes deltas as stream-core's tailer does: by epoch, count and worlds.
function follower(M, store){
  let e = 0, s = 0, w = 0, words = 0, deltas = 0;
  const made = [];
  const table = M.createSceneTable(store, (desc, Dc) => { made.push(desc); return colourOf(desc, { store, counts: createCounts(store), D: Dc }); });
  return {
    table, made,
    take(log){
      if (log.epoch === e && log.count === s && log.worldCount === w) return;
      const d = log.delta(e, s, w);
      e = d.epoch; s = d.count; w += d.worlds.length; deltas++;
      for (const x of d.worlds) if (x.colour?.words) words++;
      table.sync(structuredClone(d));        // as a worker gets it
    },
    get words(){ return words; }, get deltas(){ return deltas; },
  };
}
function suiteFollow(M){
  const { store, root } = ball(), log = M.createSceneLog(root), own = ownList(), rand = mulberry(23), f = follower(M, store);
  for (let step = 0; step < 90; step++){
    const r = rand();
    if (r < 0.15){ if (log.undo()) own.undo(); }
    else if (r < 0.22){ if (log.redo()) own.redo(); }
    else { const p = placementOf(randomDrop(rand)); if (log.drop(store, D, p)) own.drop(p); }
    if (rand() < 0.3) f.take(log);
  }
  // Undo, then a different drop: the same count, and the follower must see the new one.
  f.take(log);
  const count = log.count;
  assert.ok(log.undo()); own.undo();
  const p = { world: kids()[1], at: [97, 33, 150], turn: PROPER[7], scale: 0 };
  assert.ok(log.drop(store, D, p)); own.drop(p);
  assert.equal(log.count, count);
  f.take(log);
  assert.ok(f.deltas > 10, `${f.deltas} deltas`);

  // The list, as this file expects it.
  const K = kids(), want = own.live.map(q => ({ T: core.prepared(store, q).id, D: q.world.D, at: q.at, turn: q.turn ?? 0, scale: q.scale ?? 0 }));
  const got = f.table.list;
  assert.deepEqual(got.map(({ T, D, at, turn, scale }) => ({ T, D, at, turn, scale })), want, 'the follower\'s drops');
  // One field a world, and a world's words crossed once.
  const byWorld = new Map();
  own.live.forEach((q, i) => {
    const c = got[i].colour;
    if (q.world.colour === null) assert.equal(c, null);
    else if (byWorld.has(q.world)) assert.ok(byWorld.get(q.world) === c, 'two fields for one world');
    else byWorld.set(q.world, c);
  });
  assert.equal(f.table.worldCount, 3);
  assert.equal(f.words, 1, `the baked words crossed ${f.words} times`);
  assert.equal(f.made.filter(d => d.kind === 'baked').length, 1);
  const bakedDesc = f.made.find(d => d.kind === 'baked');
  assert.equal(bakedDesc.skin, core.importWorld(store, K[0]).skin, 'the baked skin is the parent\'s id');

  // Its field against one built here, from the expected list and fields of this file's own.
  const counts = createCounts(store), base = colourOf(BASE);
  const fieldOf = w => w.colour === null ? null : w.colour.kind === 'baked'
    ? createBaked(store, core.importWorld(store, w).skin, w.D, w.colour.words, { counts }) : colourOf(w.colour);
  const fields = new Map(K.map(w => [w, fieldOf(w)]));
  const mine = core.sceneField(store, base, own.live.map((q, i) => ({ ...want[i], colour: fields.get(q.world) }))), theirs = f.table.field(base);
  let asked = 0, owned = 0;
  for (const q of own.live){
    const side = 2 ** (q.world.D + (q.scale ?? 0));
    for (let i = 0; i < 60; i++){
      const l = Math.floor(rand() * 4), s = 2 ** l, c = [0, 1, 2].map(a => Math.floor((q.at[a] + rand() * side) / s));
      if (c.some(v => v < 0 || v >= N / s)) continue;
      const x = (c[0] + 0.5) * s, y = (c[1] + 0.5) * s, z = (c[2] + 0.5) * s, a = theirs(x, y, z, l), b = mine(x, y, z, l);
      assert.equal(a, b, `cell ${c} at level ${l}: the follower's colour`);
      asked++; if (b !== base(x, y, z, l)) owned++;
    }
  }
  assert.ok(asked > 1000 && owned > 300, `${asked} cells asked, ${owned} in a child's colour`);
}

function suiteRules(M){
  const { store, root } = ball(), log = M.createSceneLog(root), K = kids();
  const fresh = () => M.createSceneTable(store, (desc, Dc) => colourOf(desc, { store, counts: createCounts(store), D: Dc }));
  const drop = (i, at) => assert.ok(log.drop(store, D, { world: K[i], at, turn: PROPER[i + 3], scale: 0 }));
  drop(0, [40, 40, 40]); drop(1, [120, 60, 30]);
  const t = fresh(), a = log.delta(0, 0, 0);
  t.sync(a);
  assert.deepEqual([t.seen, t.worldCount, t.list.length], [2, 2, 2]);
  drop(0, [10, 150, 10]);
  const b = log.delta(0, 2, 2);
  assert.deepEqual([b.from, b.count, b.worlds.length], [2, 3, 0]);
  drop(2, [200, 20, 90]);
  const c = log.delta(0, 3, 2);
  assert.equal(c.worlds.length, 1);
  assert.throws(() => fresh().sync(c), /worlds, the delta starts at 2/, 'a world list with a gap');
  assert.throws(() => t.sync(c), /this table has 2 drops, the delta starts at 3/, 'a lost delta');
  t.sync(b); t.sync(c);
  assert.equal(t.list.length, 4);
  // Undo: a new epoch, whole from drop 0, worlds still from where they were.
  assert.ok(log.undo());
  const d = log.delta(0, 4, 3);
  assert.deepEqual([d.epoch, d.from, d.count, d.worldsFrom, d.worlds.length], [1, 0, 3, 3, 0]);
  assert.throws(() => t.sync({ ...d, from: 1, ops: d.ops.slice(7) }), /a new epoch has to start at drop 0/);
  t.sync(d);
  assert.equal(t.list.length, 3);
  // A drop naming a world nobody sent.
  const bad = { ...log.delta(-1, 0, 3) };
  bad.ops = bad.ops.slice(); bad.ops[0] = 9;
  assert.throws(() => fresh().sync({ ...bad, worldsFrom: 0, worlds: log.delta(-1, 0, 0).worlds }), /names world 9/);
}

function suiteRefusals(M){
  const { store, root } = ball(), K = kids();
  const view = storeView(store.snapshot());
  assert.throws(() => M.createSceneLog(root).drop(view, D, { world: K[0], at: [0, 0, 0] }), /must intern/);
  const log = M.createSceneLog(root);
  assert.ok(log.drop(store, D, { world: K[1], at: [30, 30, 30], turn: 0, scale: 0 }));
  const other = ball();
  assert.throws(() => log.drop(other.store, D, { world: K[1], at: [30, 30, 30] }), /one parent store a log/);
  const liar = { ...K[0], colour: { ...K[0].colour, skin: K[0].root } };
  assert.throws(() => log.drop(store, D, { world: liar, at: [0, 0, 0] }), /skin/);
  assert.throws(() => log.drop(store, D, { world: K[0], at: [0, 0, 0], scale: 4 }), /larger than its parent/);
  assert.throws(() => log.drop(store, D, { world: K[0], at: [0, 0, 0], turn: 48 }), /48/);
  assert.equal(log.count, 1, 'a refused drop left something in the log');
}

const SUITES = { roots: suiteRoots, paint: suitePaint, follow: suiteFollow, rules: suiteRules, refusals: suiteRefusals };
test('the log\'s root is the live drops baked from scratch, through drops, undos and redos', () => suiteRoots(core));
test('paint covers every placed voxel\'s block, stays in the world, and is the bounds\' box inside it', () => suitePaint(core));
test('a follower fed deltas at random has the expected drops, one field a world, and the same colours', () => suiteFollow(core));
test('the follower\'s rules: gaps throw, a new epoch starts at drop 0, worlds never start over', () => suiteRules(core));
test('refusals: a storeView parent, a second store, a lying skin, a child too large', () => suiteRefusals(core));

/* Each mutant: [name, the text, what replaces it]. */
const MUTANTS = [
  ['undo: no new epoch', 'undo(){ if (!n) return null; n--; epoch++;', 'undo(){ if (!n) return null; n--;'],
  ['undo: the wrong paint', 'epoch++; return { paint: paints[n] };', 'epoch++; return { paint: paints[n - 1] ?? [] };'],
  ['redo: the wrong paint', 'n++; return { paint: paints[n - 1] };', 'n++; return { paint: paints[n] ?? [] };'],
  ['delta: by count alone', 'const from = seenEpoch === epoch ? seen : 0;', 'const from = seen;'],
  ['delta: every world every time', 'worlds: worlds.slice(seenWorlds).map(', 'worlds: worlds.slice(0).map('],
  ['register: a world a drop', 'if (i !== undefined) return i;', 'if (false) return i;'],
  ['register: the skin left in the child\'s ids', 'colour = { ...colour, skin: importWorld(store, world).skin };', 'colour = { ...colour };'],
  ['paint: the high corner floored', 'hi[i] = Math.min(n, Math.ceil((box.hi[i] + at[i]) / side));', 'hi[i] = Math.min(n, Math.floor((box.hi[i] + at[i]) / side));'],
  ['paint: not moved by at', 'lo[i] = Math.max(0, Math.floor((box.lo[i] + at[i]) / side));', 'lo[i] = Math.max(0, Math.floor(box.lo[i] / side));'],
  ['paint: not clipped to the world', 'hi[i] = Math.min(n, Math.ceil(', 'hi[i] = (Math.ceil('],
  ['paint: a block a drop', 'if (lo[i] >= hi[i]) return [];', 'if (lo[i] >= hi[i]) return []; hi[i] = lo[i] + 1;'],
  ['drop: off the world is an op', 'if (!paint.length) return null;', ''],
  ['drop: on the first root', 'bakeScene(store, roots[n], D, [p])', 'bakeScene(store, roots[0], D, [p])'],
  ['drop: T is the unturned child', 'push(root, register(store, p.world), p, c.id, paint);', 'push(root, register(store, p.world), p, importWorld(store, p.world).root, paint);'],
  ['drop: a second store let in', 'if (parent && store !== parent) throw', 'if (false) throw'],
  ['table: a gap let through', '} else if (from !== seen) throw new Error(`scene table: this table has', '} else if (false) throw new Error(`scene table: this table has'],
  ['table: a new epoch keeps its list', 'list = []; epoch = e;', 'epoch = e;'],
  ['table: turn and scale swapped', 'turn: ops[j + 4], scale: ops[j + 5], colour: w.colour', 'turn: ops[j + 5], scale: ops[j + 4], colour: w.colour'],
];
test('every mutant of the log and the table is caught', async t => {
  const src = readFileSync(new URL('../scene-core.js', import.meta.url), 'utf8');
  const href = f => pathToFileURL(new URL(`../${f}`, import.meta.url).pathname).href;
  const dir = mkdtempSync(join(tmpdir(), 'scene-log-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in scene-core.js`);
      const file = join(dir, `${k}-${name.split(':')[0]}.mjs`);
      writeFileSync(file, src.replace(from, to).replace(/from '\.\/([a-z-]+\.js)'/g, (_, f) => `from '${href(f)}'`));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      for (const [suite, run] of Object.entries(SUITES)){
        try { run(M); } catch (e){ caught = `${suite}: ${e.message.split('\n')[0]}`; break; }
      }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
