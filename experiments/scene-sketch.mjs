/* A sketch for docs/scenegraph.md §9 and §11: worlds placed in a world, the
   knight in the kit (§10 Q1, "level design, knight in the kit world sounds
   awesome"). Not an engine change: no core file is touched, nothing imports
   this, nothing is drawn.

   A *placement* is a child world (a store, a root, a depth) put into a
   parent: `at` (whole voxels of the parent, any integer, so it may hang off
   the parent's edge), `turn` (one of the 24 rotations, dag-core's Oh
   encoding, the turn rotateOcc and store.transform make), and `scale` (a
   power of two, 2^scale parent voxels a child voxel; negative is smaller,
   by the *any* rule: a parent voxel is solid when any child voxel under it
   is). Order: turn the child's cube about its centre, scale it, then move
   it. Turns and scales commute, so the order of those two doesn't matter.

   Two ways to put a placement in a world, which must agree:
     bake       the child's voxels merged into the parent's DAG (§10 Q2:
                static children are baked). bakeScene imports the child into
                the parent's store, lifts or coarsens it, turns it with
                store.transform, then places it top-down: a parent node that
                lands exactly on a child node *is* that node (so an aligned
                copy shares everything below its alignment, §3.1), and only
                the nodes cut by the offset are new. Then `union`.
     overlay    the parent's DAG untouched, the child asked in its own frame
                (compositeWorld): actor-core's three questions, solid, room
                and fill, answered by the parent and every child whose
                bounds meet the box. The turn costs nothing here: a box is
                mapped back through it, never the child through the turn.
   They share nothing but boxHits and the store's child(), so each holds the
   other: a baked scene must be the dense stamp's root id, and fliers on the
   overlay must move byte for byte as on the bake.

   Sections:
     a. the oracle, D = 8: bakes against a dense stamp by root id (the
        knight, specimens and kit parts, every scale from −2 to +2, all 24
        turns, offsets that hang off every edge); the composite's solid and
        fill against the bake's on random boxes, its rooms empty in the bake;
        fliers on the composite (shuffled, rooms on and off) against the
        bake, byte for byte. Then mutants, each of which must be caught.
     b. baking the knight into the kit, D = 12: what one knight costs by
        where it lands (alignment, turn, scale), then 64 of them.
     c. colliding with overlays, D = 12: fliers round 16 knights, overlaid
        against baked (the same bytes, held again), µs a tick, probes by how
        many children they touch, the rooms' saving; then 256 children.
     d. a moving overlay: a knight walking through a flock a voxel at a
        time (§4.1 cases 1 and 2), rescues in its path, rooms lost.
   Not here: crews riding a moving world and fliers changing worlds (§10
   Q6), which need the world asked in 1/256 voxel (§11.4), and world against
   world (Q7, version 2).

   node experiments/scene-sketch.mjs                 everything (~2 min)
   node experiments/scene-sketch.mjs --only=ab       only those sections
   node experiments/scene-sketch.mjs --quick         fewer fliers and ticks (~1.5 min)
   node experiments/scene-sketch.mjs --knight=<file> another child world (a .vdag)
   The knight is test-3d-models/armored-knight-character's D = 8 file
   (gitignored: mesh-vdag.mjs makes it from the asset); without it a
   block-showroom specimen of R = 64 stands in, and the tables say so.
   Prints only. It measures times, so run it on an idle machine. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore, prune, storeView, EMPTY, FULL, FIRST_NODE } from '../dag-core.js';
import { kitDesc, buildKit, ornamentOcc, PART, Y_TURNS } from '../kit-core.js';
import { buildRecipe } from '../lattice-core.js';
import { rotateOcc, PROPER } from '../scatter-core.js';
import { dagWorld, boxHits, createActors, spawnNear, tickFliers, restHits, rescue, FLIER, mix, ONE } from '../actor-core.js';
import { readVdag } from '../vdag-core.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.dirname(HERE);
const arg = (name, d) => { const a = process.argv.find(x => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : d; };
const only = arg('only', 'abcd'), quick = process.argv.includes('--quick');
const KNIGHT = arg('knight', path.join(ROOT, 'test-3d-models/armored-knight-character/armored-knight-character-d8.vdag'));
const fmt = (x, d = 2) => Number.isFinite(x) ? x.toLocaleString('en-US', { maximumFractionDigits: d }) : '-';
const pct = x => `${(100 * x).toFixed(x < 0.1 ? 1 : 0)}%`;
const say = s => console.log(s);
const row = cells => say('| ' + cells.join(' | ') + ' |');
const now = () => performance.now();
const rng = seed => () => (seed = mix(seed, 0x51ce)) / 2 ** 32;

/* The sketch's mutants are switches, as actor-sketch's were. Each one is a
   mistake §4 expects someone to make; section a must catch every one. */
let MUT = null;

/* ---- the Oh encoding, read for boxes --------------------------------------
   dag-core's: e >> 3 picks the permutation, e & 7 the flips. A turned
   child's axis i is its source's axis P[i], flipped about the cube's
   centre if bit i is set (rotateOcc's map). */
const PERM = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

/* ---- worlds ---------------------------------------------------------------- */
function contentBox(store, root, D){
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const walk = (id, k, x, y, z) => {
    if (id === EMPTY) return;
    const s = 2 ** k;
    if (x >= lo[0] && y >= lo[1] && z >= lo[2] && x + s <= hi[0] && y + s <= hi[1] && z + s <= hi[2]) return;
    if (id === FULL || isSolidId(store, id)){
      lo[0] = Math.min(lo[0], x); lo[1] = Math.min(lo[1], y); lo[2] = Math.min(lo[2], z);
      hi[0] = Math.max(hi[0], x + s); hi[1] = Math.max(hi[1], y + s); hi[2] = Math.max(hi[2], z + s);
      return;
    }
    const h = s / 2;
    for (let o = 0; o < 8; o++) walk(store.child(id, o), k - 1, x + (o & 1) * h, y + (o >> 1 & 1) * h, z + (o >> 2) * h);
  };
  walk(root, D, 0, 0, 0);
  return lo[0] <= hi[0] ? { lo, hi } : null;
}
/* A solid node has eight equal children, each solid, down to FULL. A store
   that interns can be asked directly; a storeView (a file's world) can't,
   so it's walked, memoized: dag-core's isFull, minus the count. */
const solidMemo = new WeakMap();
function isSolidId(store, id){
  if (id === FULL) return true;
  if (id === EMPTY) return false;
  if (store.solid) return store.solid(store.levelOf(id)) === id;
  let m = solidMemo.get(store);
  if (!m) solidMemo.set(store, m = new Map());
  let r = m.get(id);
  if (r !== undefined) return r;
  const c = store.child(id, 0);
  r = true;
  for (let o = 1; o < 8 && r; o++) if (store.child(id, o) !== c) r = false;
  r = r && isSolidId(store, c);
  m.set(id, r);
  return r;
}
const nodesOf = (store, root) => prune(store.snapshot().keys, [root]).keys.length / 9;

/* ---- bake ------------------------------------------------------------------- */
// The child's nodes in `store`: its own store's keys, pruned to what its root reaches.
function importChild(store, child){
  const { keys, map } = prune(child.store.snapshot().keys, [child.root]);
  return store.importKeys(keys)[map[child.root]];
}
/* Scaled up by 2^s: every node s levels higher, every voxel a solid level-s
   node. Memoized per node, so it costs the child's node count, and the
   result is hash-consed like anything else: a lifted solid is solid(k+s). */
function lift(store, id, s, memo = new Map()){
  if (id === EMPTY) return EMPTY;
  if (id === FULL) return store.solid(MUT === 'lift' ? s - 1 : s);
  let r = memo.get(id);
  if (r !== undefined) return r;
  const ch = new Uint32Array(8);
  for (let o = 0; o < 8; o++) ch[o] = lift(store, store.child(id, o), s, memo);
  r = store.intern(store.levelOf(id) + s, ch);
  memo.set(id, r);
  return r;
}
/* Scaled down by 2^t, by the *any* rule: a node t levels above the voxels
   becomes one voxel, solid if anything is under it. The lod rule *any*
   at lod t, as a DAG (chunk-core's 'any', which keeps a coarse cell with
   any voxel in it). */
function coarsen(store, id, l, t, memo = new Map()){
  if (id === EMPTY) return EMPTY;
  if (l === t) return FULL;
  let r = memo.get(id);
  if (r !== undefined) return r;
  const ch = new Uint32Array(8);
  for (let o = 0; o < 8; o++) ch[o] = coarsen(store, store.child(id, o), l - 1, t, memo);
  r = store.intern(l - t, ch);
  memo.set(id, r);
  return r;
}
// Every voxel of node ∩ box solid (the box's part outside the node doesn't count).
function boxFull(store, id, k, x, y, z, lo, hi){
  const s = 2 ** k;
  if (x >= hi[0] || y >= hi[1] || z >= hi[2] || x + s <= lo[0] || y + s <= lo[1] || z + s <= lo[2]) return true;
  if (id === EMPTY) return false;
  if (isSolidId(store, id)) return true;
  const h = s / 2;
  for (let o = 0; o < 8; o++)
    if (!boxFull(store, store.child(id, o), k - 1, x + (o & 1) * h, y + (o >> 1 & 1) * h, z + (o >> 2) * h, lo, hi)) return false;
  return true;
}
// The level-k node of T (level Dc) whose corner is P.
function nodeAt(store, T, Dc, P, k){
  let id = T;
  for (let l = Dc; l > k && id >= FIRST_NODE; l--){
    const b = l - 1;
    id = store.child(id, (P[0] >> b & 1) | (P[1] >> b & 1) << 1 | (P[2] >> b & 1) << 2);
  }
  return id;
}
// The smallest node of T holding the box [lo, hi) (inside T's cube), and its corner.
const ENC = { id: 0, k: 0, x: 0, y: 0, z: 0 };
function enclosing(store, T, Dc, lo, hi){
  let id = T, k = Dc, x = 0, y = 0, z = 0;
  while (k > 0 && id >= FIRST_NODE && !isSolidId(store, id)){
    const h = 2 ** (k - 1), c0 = x + h, c1 = y + h, c2 = z + h;
    const o0 = lo[0] >= c0 ? 1 : hi[0] <= c0 ? 0 : -1, o1 = lo[1] >= c1 ? 1 : hi[1] <= c1 ? 0 : -1, o2 = lo[2] >= c2 ? 1 : hi[2] <= c2 ? 0 : -1;
    if (o0 < 0 || o1 < 0 || o2 < 0) break;
    id = store.child(id, o0 | o1 << 1 | o2 << 2);
    x += o0 * h; y += o1 * h; z += o2 * h; k--;
  }
  ENC.id = id; ENC.k = k; ENC.x = x; ENC.y = y; ENC.z = z;
  return ENC;
}
/* T (level Dc, already turned and scaled, in `store`) with its corner at
   `at`, as a level-Dp root. Top down over the parent's nodes. A node the
   child's cube doesn't reach is EMPTY; one that lands exactly on a child
   node (inside the cube, its corner a multiple of its side from `at`) is
   that node, which is the whole of §3.1's sharing; one the child has
   nothing in is EMPTY, one it fills is solid; anything else is split. At
   level 0 every voxel is the second case, so nothing is left undecided. */
/* A node's answer depends only on (T, its level, its corner relative to the
   child), never on the parent, so it's memoized on that, per store: 64
   knights 256 apart cut the same nodes, and the second one reads them all.
   (Without it, 64 aligned knights took 4.5 s to bake, 70 ms each, all of it
   rebuilding what the first had made.) */
const placeMemo = new WeakMap();
function placeRoot(store, T, Dc, at, Dp){
  const side = 2 ** Dc, lo = [0, 0, 0], hi = [0, 0, 0], P = [0, 0, 0];
  let memo = placeMemo.get(store);
  if (!memo) placeMemo.set(store, memo = new Map());
  const rec = (k, x, y, z) => {
    const s = 2 ** k;
    P[0] = x - at[0]; P[1] = y - at[1]; P[2] = z - at[2];
    const key = `${T}|${k}|${P[0]}|${P[1]}|${P[2]}`, hit = memo.get(key);
    if (hit !== undefined) return hit;
    const r = recNode(k, x, y, z, s);
    memo.set(key, r);
    return r;
  };
  const recNode = (k, x, y, z, s) => {
    let clipped = false;
    for (let a = 0; a < 3; a++){
      lo[a] = Math.max(0, P[a]); hi[a] = Math.min(side, P[a] + s);
      if (lo[a] >= hi[a]) return EMPTY;
      if (lo[a] !== P[a] || hi[a] !== P[a] + s) clipped = true;
    }
    /* No `!clipped` here: a node aligned to its side from `at`, at a level
       no higher than the child's, can't be cut by the cube's edge (the cube's
       side is a multiple of its side). The sketch had the test, and its mutant
       was the one nothing caught. */
    if (k <= Dc && P[0] % s === 0 && P[1] % s === 0 && (MUT === 'misaligned' || P[2] % s === 0)) return nodeAt(store, T, Dc, P, k);
    // Both probes start at the smallest child node holding the box, not at
    // the root: that cut the 64 unaligned knights' bake from 26 s to 16 s
    // (the memo above took it to 6).
    const e = enclosing(store, T, Dc, lo, hi);
    if (!boxHits(store, e.id, e.k, e.x, e.y, e.z, lo, hi)) return EMPTY;
    if (!clipped && boxFull(store, e.id, e.k, e.x, e.y, e.z, lo, hi)) return store.solid(k);
    const h = s / 2, ch = new Uint32Array(8);
    for (let o = 0; o < 8; o++) ch[o] = rec(k - 1, x + (o & 1) * h, y + (o >> 1 & 1) * h, z + (o >> 2) * h);
    return store.intern(k, ch);
  };
  return rec(Dp, 0, 0, 0);
}
/* The child, scaled and turned, in the parent's store: what placeRoot takes. */
function prepared(store, p){
  let id = importChild(store, p.world), D = p.world.D;
  const s = p.scale ?? 0;
  if (s > 0) id = lift(store, id, s);
  if (s < 0) id = coarsen(store, id, D, -s);
  return { id: store.transform(id, p.turn ?? 0), D: D + s };
}
/* The scene as one world, in `store` (which holds the parent). */
function bakeScene(store, root, D, placements){
  for (const p of placements){
    const c = prepared(store, p);
    root = store.union(root, placeRoot(store, c.id, c.D, p.at, D));
  }
  return root;
}

/* ---- overlay: the composite world ---------------------------------------------
   actor-core's world, { D, side, solid, room, fill }, made of a parent and
   children asked in their own frames. A box of parent voxels maps to the
   child's voxels exactly: minus `at`; divided by 2^scale (floor the low
   corner, ceil the high one, since a child voxel covers 2^scale parent
   voxels and the box touches every one it overlaps) or multiplied by
   2^−scale; clipped to the child's cube; then back through the turn (axis
   i of the turned box is the source's axis P[i], flipped about the centre
   if bit i is set). Every step is integer, so nothing is approximated.

   Outside a child is the parent's space: only the parent's edge is solid.
   Each child is tested by its content's bounds in the parent's frame first,
   a flat list here (§4 suggests a grid past a few hundred; part c times a
   flat 256). */
function childFrame(p){
  const { store, root, D } = p.world, s = p.scale ?? 0, e = p.turn ?? 0, R = 2 ** D;
  const P = PERM[e >> 3], fl = [e & 1, e >> 1 & 1, e >> 2 & 1];
  const box = contentBox(store, root, D);
  const lo = [0, 0, 0], hi = [0, 0, 0];
  if (box) for (let i = 0; i < 3; i++){
    // The content's box, turned, scaled, moved: the bounds every probe tests first.
    const a = fl[i] ? R - box.hi[P[i]] : box.lo[P[i]], b = fl[i] ? R - box.lo[P[i]] : box.hi[P[i]];
    lo[i] = p.at[i] + (s >= 0 ? a * 2 ** s : Math.floor(a / 2 ** -s));
    hi[i] = p.at[i] + (s >= 0 ? b * 2 ** s : Math.ceil(b / 2 ** -s));
  }
  const cube = [0, 1, 2].map(i => [p.at[i], p.at[i] + 2 ** (D + s)]);
  return { store, root, D, R, s, P, fl, at: p.at, lo, hi, cube, empty: !box, world: dagWorld(store, root, D) };
}
const meets = (c, lo, hi) => !c.empty && lo[0] < c.hi[0] && hi[0] > c.lo[0] && lo[1] < c.hi[1] && hi[1] > c.lo[1] && lo[2] < c.hi[2] && hi[2] > c.lo[2];
// The parent box [lo, hi) in child c's own voxels, into clo/chi; false if it misses the cube.
const TLO = [0, 0, 0], THI = [0, 0, 0];
function toChild(c, lo, hi, clo, chi){
  for (let i = 0; i < 3; i++){
    const a = lo[i] - c.at[i], b = hi[i] - c.at[i];
    let p = c.s >= 0 ? Math.floor(a / 2 ** c.s) : a * 2 ** -c.s;
    let q = c.s >= 0 ? (MUT === 'scale-floor' ? Math.floor(b / 2 ** c.s) : Math.ceil(b / 2 ** c.s)) : b * 2 ** -c.s;
    p = Math.max(0, p); q = Math.min(c.R, q);
    if (p >= q) return false;
    TLO[i] = p; THI[i] = q;
  }
  for (let i = 0; i < 3; i++){
    const j = MUT === 'untransposed' ? i : c.P[i], k = MUT === 'untransposed' ? c.P[i] : i;
    if (c.fl[k]){ clo[j] = c.R - THI[k]; chi[j] = c.R - TLO[k]; } else { clo[j] = TLO[k]; chi[j] = THI[k]; }
  }
  return true;
}
function compositeWorld(parent, placements, { stats = null } = {}){
  const base = dagWorld(parent.store, parent.root, parent.D), side = base.side;
  const kids = placements.map(childFrame);
  const clo = [0, 0, 0], chi = [0, 0, 0];
  const hitsChild = (c, lo, hi) => {
    if (MUT === 'outside-solid'){
      // The trap §2 names: a child's outside counted as solid, as the root's is.
      for (let i = 0; i < 3; i++) if (lo[i] < c.cube[i][0] || hi[i] > c.cube[i][1]) return true;
    }
    return toChild(c, lo, hi, clo, chi) && boxHits(c.store, c.root, c.D, 0, 0, 0, clo, chi);
  };
  const near = (lo, hi) => {
    if (MUT === 'outside-solid') return kids.filter(c => lo[0] < c.cube[0][1] && hi[0] > c.cube[0][0] && lo[1] < c.cube[1][1] && hi[1] > c.cube[1][0] && lo[2] < c.cube[2][1] && hi[2] > c.cube[2][0]);
    const out = [];
    for (const c of kids) if (meets(c, lo, hi)) out.push(c);
    return out;
  };
  function solid(lo, hi){
    for (let a = 0; a < 3; a++) if (lo[a] < 0 || hi[a] > side) return true;
    const touch = near(lo, hi);
    if (stats) stats.touch[Math.min(2, touch.length)]++;
    if (boxHits(parent.store, parent.root, parent.D, 0, 0, 0, lo, hi)) return true;
    for (const c of touch) if (hitsChild(c, lo, hi)) return true;
    return false;
  }
  /* The parent's room, cut by the children it meets. A room needn't be an
     aligned node, only an empty box holding the actor's (actor-core's inRoom
     tests containment and nothing else), so:
       - a child whose bounds the actor's box is in gives its own room round
         the box, mapped into the parent's frame (child-frame rooms are where
         a flier among the knights lives), and the room is the intersection;
       - a child whose bounds miss the box is cut off at the face of its
         bounds that keeps the most of the room.
     The room only ever shrinks, so a child passed over early never meets it
     later. The first version only halved the parent's room away from the
     children's bounds: fliers round the knights saved 11 probes a tick of
     298 that way, against 97 of 213 baked (§11.2). */
  const rl = [0, 0, 0], rh = [0, 0, 0], ml = [0, 0, 0], mh = [0, 0, 0];
  const none = (out, o) => { out[o] = 1; out[o + 3] = 0; };
  function room(lo, hi, out, o){
    base.room(lo, hi, out, o);
    if (MUT === 'room-unclipped' || out[o] > out[o + 3]) return;
    for (let a = 0; a < 3; a++){ rl[a] = out[o + a]; rh[a] = out[o + 3 + a]; }
    for (const c of kids){
      if (!meets(c, rl, rh)) continue;
      if (meets(c, lo, hi)){
        if (!childRoom(c, lo, hi, ml, mh)) return none(out, o);
        for (let a = 0; a < 3; a++){ rl[a] = Math.max(rl[a], ml[a]); rh[a] = Math.min(rh[a], mh[a]); }
        continue;
      }
      let best = -1, ax = 0, up = 0;
      for (let a = 0; a < 3; a++){
        const keep = (rh[0] - rl[0]) * (rh[1] - rl[1]) * (rh[2] - rl[2]) / (rh[a] - rl[a]);
        if (hi[a] <= c.lo[a] && keep * (c.lo[a] - rl[a]) > best){ best = keep * (c.lo[a] - rl[a]); ax = a; up = 0; }
        if (lo[a] >= c.hi[a] && keep * (rh[a] - c.hi[a]) > best){ best = keep * (rh[a] - c.hi[a]); ax = a; up = 1; }
      }
      if (up) rl[ax] = c.hi[ax]; else rh[ax] = c.lo[ax];
    }
    for (let a = 0; a < 3; a++){ out[o + a] = rl[a]; out[o + 3 + a] = rh[a]; }
  }
  /* Child c's room round the parent box [lo, hi), in parent voxels, into
     ml/mh; false if there's none (the box sticks out of the child's cube, or
     the child has no empty node round it). The child's room is an empty node
     of its own; forward through the turn, then scaled. Down, it's rounded
     *in*, since a parent voxel is solid if any child voxel under it is, but
     the rounding never moves anything: the room holds the box, which is a
     whole number of parent voxels, 2^t child voxels each, so the room, an
     aligned node, is at least 2^t on a side and its corners divide exactly.
     (Its mutant, rounding out, was the second one nothing caught.) */
  const CR = new Int32Array(6);
  function childRoom(c, lo, hi, ml, mh){
    for (let i = 0; i < 3; i++) if (lo[i] < c.cube[i][0] || hi[i] > c.cube[i][1]) return false;
    if (!toChild(c, lo, hi, clo, chi)) return false;
    c.world.room(clo, chi, CR, 0);
    if (CR[0] > CR[3]) return false;
    for (let i = 0; i < 3; i++){
      const j = c.P[i];
      let a = c.fl[i] ? c.R - CR[3 + j] : CR[j], b = c.fl[i] ? c.R - CR[j] : CR[3 + j];
      if (c.s >= 0){ a *= 2 ** c.s; b *= 2 ** c.s; }
      else { a = Math.ceil(a / 2 ** -c.s); b = Math.floor(b / 2 ** -c.s); }
      ml[i] = a + c.at[i]; mh[i] = b + c.at[i];
    }
    return true;
  }
  /* The parent's fill, then each child's solid nodes inside the box, walked
     in the child's own frame and mapped forward (turned, scaled with the
     *any* rule's outward rounding, moved) into the grid. The first version
     asked the child one voxel at a time, and the walking knight's trap
     floods took 12 s of a --quick flight that takes 0.3 s standing (§11.3). */
  function fill(lo, hi){
    const out = base.fill(lo, hi), a = [0, 0, 0], b = [0, 0, 0];
    for (const c of near(lo, hi)){
      if (!toChild(c, lo, hi, clo, chi)) continue;
      const cl = clo.slice(), ch = chi.slice();
      const walk = (id, k, x, y, z) => {
        if (id === EMPTY) return;
        const s = 2 ** k;
        if (x >= ch[0] || y >= ch[1] || z >= ch[2] || x + s <= cl[0] || y + s <= cl[1] || z + s <= cl[2]) return;
        if (isSolidId(c.store, id)){
          const v0 = [x, y, z];
          for (let i = 0; i < 3; i++){
            const j = MUT === 'fill-unturned' ? i : c.P[i];
            let p = c.fl[i] ? c.R - (v0[j] + s) : v0[j], q = c.fl[i] ? c.R - v0[j] : v0[j] + s;
            if (c.s >= 0){ p *= 2 ** c.s; q *= 2 ** c.s; } else { p = Math.floor(p / 2 ** -c.s); q = Math.ceil(q / 2 ** -c.s); }
            a[i] = p + c.at[i]; b[i] = q + c.at[i];
          }
          fillBox(out, lo, hi, a, b);
          return;
        }
        const h = s / 2;
        for (let o = 0; o < 8; o++) walk(c.store.child(id, o), k - 1, x + (o & 1) * h, y + (o >> 1 & 1) * h, z + (o >> 2) * h);
      };
      walk(c.root, c.D, 0, 0, 0);
    }
    return out;
  }
  return { D: parent.D, side, root: parent.root, solid, room, fill, kids };
}

// Set the part of [a, b) inside the grid's box [lo, hi) (actor-core's, which it doesn't export).
function fillBox(out, lo, hi, a, b){
  const n0 = hi[0] - lo[0], n1 = hi[1] - lo[1];
  const x0 = Math.max(a[0], lo[0]) - lo[0], x1 = Math.min(b[0], hi[0]) - lo[0];
  if (x0 >= x1) return;
  for (let z = Math.max(a[2], lo[2]); z < Math.min(b[2], hi[2]); z++)
    for (let y = Math.max(a[1], lo[1]); y < Math.min(b[1], hi[1]); y++){
      const row = n0 * (y - lo[1] + n1 * (z - lo[2]));
      out.fill(1, row + x0, row + x1);
    }
}

/* ---- the dense stamp ------------------------------------------------------------
   The oracle's own arithmetic, sharing nothing with the bake but rotateOcc:
   expand the child, turn it, scale it (repeat each voxel, or OR blocks for
   *any*), and OR it in at `at`, clipped. fromDense in the bake's store must
   then give the bake's root id. */
function expandOf(store, root, D){
  const R = 2 ** D, occ = new Uint8Array(R * R * R);
  const walk = (id, k, x, y, z) => {
    if (id === EMPTY) return;
    const s = 2 ** k;
    if (isSolidId(store, id)){
      for (let c = z; c < z + s; c++) for (let b = y; b < y + s; b++) occ.fill(1, x + R * (b + R * c), x + s + R * (b + R * c));
      return;
    }
    const h = s / 2;
    for (let o = 0; o < 8; o++) walk(store.child(id, o), k - 1, x + (o & 1) * h, y + (o >> 1 & 1) * h, z + (o >> 2) * h);
  };
  walk(root, D, 0, 0, 0);
  return occ;
}
function stampDense(occ, N, p){
  const { store, root, D } = p.world, s = p.scale ?? 0;
  let R = 2 ** D, c = rotateOcc(expandOf(store, root, D), R, p.turn ?? 0);
  if (s !== 0){
    const R2 = s > 0 ? R << s : R >> -s, c2 = new Uint8Array(R2 * R2 * R2);
    if (s > 0){ for (let z = 0; z < R2; z++) for (let y = 0; y < R2; y++) for (let x = 0; x < R2; x++) c2[x + R2 * (y + R2 * z)] = c[(x >> s) + R * ((y >> s) + R * (z >> s))]; }
    else { const t = -s; for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) if (c[x + R * (y + R * z)]) c2[(x >> t) + R2 * ((y >> t) + R2 * (z >> t))] = 1; }
    c = c2; R = R2;
  }
  for (let z = 0; z < R; z++){
    const Z = z + p.at[2]; if (Z < 0 || Z >= N) continue;
    for (let y = 0; y < R; y++){
      const Y = y + p.at[1]; if (Y < 0 || Y >= N) continue;
      for (let x = 0; x < R; x++){
        const X = x + p.at[0];
        if (X >= 0 && X < N && c[x + R * (y + R * z)]) occ[X + N * (Y + N * Z)] = 1;
      }
    }
  }
}

/* ---- fliers -------------------------------------------------------------------- */
const sizeOf = i => [2 + i % 5, 2 + (i >> 2) % 5, 2 + (i >> 4) % 5];
/* N fliers spawned round the given centres (one each, in turn), then T
   ticks; the order shuffled by `shuffle` (a seed) or in slot order. Returns
   a hash of every tick's bytes and the stats. */
function flight(world, centres, { N, T, radius = 48, shuffle = 0, rooms = true, stats = null, each = null }){
  const A = createActors(N), params = { ...FLIER, seed: 7 };
  for (let i = 0; i < N; i++) spawnNear(world, A, i, sizeOf(i), mix(3, i), centres[i % centres.length], radius, 64, 0);
  let h = 0;
  const order = Int32Array.from({ length: N }, (_, i) => i);
  for (let t = 0; t < T; t++){
    if (each) each(A, t);
    if (shuffle) for (let i = N - 1; i > 0; i--){ const j = mix(shuffle, t, i) % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    tickFliers(each?.world ?? world, A, params, { order: shuffle ? order : null, rooms, stats });
    for (const arr of [A.pos, A.vel, A.epoch, A.until, A.alive]) for (let i = 0; i < arr.length; i++) h = mix(h, arr[i]);
  }
  return { hash: h, A };
}

/* ---- the child worlds ---------------------------------------------------------- */
async function knightWorld(){
  if (fs.existsSync(KNIGHT)){
    const { worlds: [w] } = await readVdag(fs.readFileSync(KNIGHT));
    return { name: 'knight', store: storeView({ keys: w.keys }), root: w.root, D: w.D };
  }
  const store = createStore(), occ = buildRecipe({ R: 64, seed: 1, axes: 'random' }, 0);
  return { name: 'specimen R = 64 (no knight file)', store, root: store.fromDense(occ, 64).root, D: 6 };
}
function denseChild(name, occ, R){
  const store = createStore();
  return { name, store, root: store.fromDense(occ, R).root, D: Math.log2(R) };
}
// R = 48 padded into 64, so its cube has a margin: the clip and the bounds differ.
function padded(occ, R, N){
  const out = new Uint8Array(N * N * N);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) out[(x + 5) + N * ((y + 3) + N * (z + 7))] = occ[x + R * (y + R * z)];
  return out;
}

/* ================================================================================
   a. the oracle */
async function sectionA(knight){
  say('## a. The oracle (D = 8)\n');
  const t0 = now(), D = 8, N = 256;
  const spec = denseChild('specimen R = 48', padded(buildRecipe({ R: 48, seed: 1, axes: 'random' }, 2), 48, 64), 64);
  const orn = denseChild('ornament 16³', ornamentOcc(3), PART);
  const kn = knight.D <= 8 ? knight : null;
  const kit = buildKit(kitDesc({ D }));
  const r = rng(11);
  const randAt = (side, margin) => [0, 1, 2].map(() => Math.floor(r() * (N + 2 * margin - side)) - margin);
  const scenes = [];
  // The knight at every scale that fits, turned and off the grid.
  if (kn) for (const scale of [-2, -1, 0]) scenes.push([{ world: kn, at: scale === 0 ? [0, -6, 0] : randAt(2 ** (kn.D + scale), 8), turn: PROPER[(scale + 7) * 3 % 24], scale }]);
  // Every turn, specimens and ornaments at random scales and offsets, some off the world's edges.
  for (let k = 0; k < 24; k++){
    const list = [];
    for (let j = 0; j < 3; j++){
      const w = (k + j) % 2 ? spec : orn, scale = Math.floor(r() * 5) - 2, scaled = 2 ** (w.D + scale);
      if (scaled > N) continue;
      list.push({ world: w, at: randAt(scaled, scaled / 2), turn: PROPER[(k + 7 * j) % 24], scale });
    }
    // One aligned copy each time: the shared case.
    list.push({ world: orn, at: [64 * (k % 4), 128, 16 * (k % 16)], turn: PROPER[k], scale: 0 });
    scenes.push(list);
  }
  let bakes = 0, boxes = 0, fills = 0, rooms = 0;
  const failures = [];
  const checkScene = (placements, label, deep) => {
    const store = createStore(), base = store.importKeys(prune(kit.store.snapshot().keys, [kit.root]).keys)[kit.root];
    const baked = bakeScene(store, base, D, placements);
    const occ = expandOf(store, base, D);
    for (const p of placements) stampDense(occ, N, p);
    if (store.fromDense(occ, N).root !== baked){ failures.push(`${label}: the bake isn't the dense stamp`); return; }
    bakes++;
    const B = dagWorld(store, baked, D), C = compositeWorld({ store, root: base, D }, placements);
    const q = rng(mix(5, bakes)), lo = [0, 0, 0], hi = [0, 0, 0], out = new Int32Array(6);
    // Boxes round each child's bounds, half of them small, some off the world.
    for (let n = 0; n < (deep ? 4000 : 1500); n++){
      const c = C.kids[n % C.kids.length], big = q() < 0.5 ? 2 : 24;
      for (let a = 0; a < 3; a++){
        lo[a] = Math.floor(c.lo[a] - 8 + q() * (c.hi[a] - c.lo[a] + 16)) - (q() < 0.02 ? 300 : 0);
        hi[a] = lo[a] + 1 + Math.floor(q() * big);
      }
      if (C.solid(lo, hi) !== B.solid(lo, hi)){ failures.push(`${label}: solid(${lo}, ${hi}) differs`); return; }
      boxes++;
      // Fills before the rooms' `continue`: the first version had them after
      // it, so only clear boxes were filled, and the fill-unturned mutant lived.
      if (n % 10 === 0 && lo.every(v => v >= -4) && hi.every(v => v <= N + 4)){
        const f1 = C.fill(lo, hi), f2 = B.fill(lo, hi);
        if (f1.some((v, i) => v !== f2[i])){ failures.push(`${label}: fill differs`); return; }
        fills++;
      }
      // Rooms are asked for clear boxes inside the world, as a tick asks them.
      if (lo.some(v => v < 0) || hi.some(v => v > N) || B.solid(lo, hi)) continue;
      C.room(lo, hi, out, 0);
      if (out[0] <= out[3]){
        const rl = [out[0], out[1], out[2]], rh = [out[3], out[4], out[5]];
        if (B.solid(rl, rh) || lo.some((v, a) => v < rl[a] || hi[a] > rh[a])){ failures.push(`${label}: a room isn't empty, or doesn't hold its box (${lo}, ${hi} in ${rl}, ${rh})`); return; }
        rooms++;
      }
    }
    if (!deep) return;
    // Fliers: composite shuffled, rooms on and off, against the bake in slot order.
    const centres = C.kids.map(c => c.lo.map((v, a) => (v + c.hi[a]) >> 1));
    const F = { N: quick ? 40 : 100, T: quick ? 80 : 200 };
    const ref = flight(B, centres, F).hash;
    for (const [name, o] of [['shuffled', { shuffle: 9 }], ['no rooms', { rooms: false }], ['shuffled, no rooms', { shuffle: 4, rooms: false }]])
      if (flight(C, centres, { ...F, ...o }).hash !== ref){ failures.push(`${label}: fliers on the composite (${name}) differ from the bake`); return; }
  };
  scenes.forEach((s, i) => checkScene(s, `scene ${i}`, i < (kn ? 3 : 0) + 4));
  // The whole set in one scene: overlapping children, union for collision (§10 Q5).
  checkScene(scenes.flat().slice(0, 40), 'all at once', true);
  if (failures.length) throw new Error('scene sketch: the oracle failed:\n  ' + failures.join('\n  '));
  say(`Every bake equals the dense stamp by root id (${bakes} scenes: ${kn ? 'the knight at scales −2, −1 and 0 off the grid, ' : ''}specimens and ornaments in all 24 turns at scales −2 to +2, some hanging off the world's edges, and one scene of ${Math.min(40, scenes.flat().length)} overlapping children). ` +
      `The composite's answers equal the bake's on ${fmt(boxes)} boxes, ${fmt(fills)} fills and ${fmt(rooms)} rooms (each empty in the bake and holding its box). ` +
      `Fliers on the composite, shuffled and with rooms off, move byte for byte as on the bake. ${fmt((now() - t0) / 1000, 1)} s.\n`);

  // Mutants: each must be caught by the same checks, on the first scenes only.
  const MUTANTS = ['lift', 'misaligned', 'scale-floor', 'untransposed', 'outside-solid', 'room-unclipped', 'fill-unturned'];
  row(['mutant', 'what it gets wrong', 'caught by']); row(['---', '---', '---']);
  const WHAT = {
    'lift': 'a lifted voxel one level too small',
    'misaligned': 'shares a child node aligned on x and y only',
    'scale-floor': 'floors a scaled box\'s high corner',
    'untransposed': 'maps a box through the turn untransposed',
    'outside-solid': 'counts a child\'s outside as solid (§2\'s trap)',
    'room-unclipped': 'keeps the parent\'s room across a child',
    'fill-unturned': 'fills a child\'s nodes without turning them',
  };
  for (const m of MUTANTS){
    MUT = m; failures.length = 0;
    try { scenes.slice(0, 8).forEach((s, i) => { if (!failures.length) checkScene(s, `scene ${i}`, i === 0 || i === 4); }); }
    catch (e){ failures.push('threw: ' + e.message); }
    MUT = null;
    if (!failures.length) throw new Error(`scene sketch: mutant ${m} wasn't caught`);
    row([m, WHAT[m], failures[0].replace(/^scene \d+: /, '').replace(/\(.*?\)/, '').trim()]);
  }
  say('');
}

/* ================================================================================
   b. the knight baked into the kit */
/* Flat ground at depth D, solid for y < 4: the kit's ground without the kit,
   so a row there counts the knight's nodes and the ground's contact only. */
function flatGround(D){
  const store = createStore();
  const { root } = store.fromField(D, (k, x, y, z) => (y + 1) * 2 ** k <= 4 ? 1 : y * 2 ** k >= 4 ? 0 : -1);
  return { store, root, D };
}
function sectionB(knight, kit){
  const D = kit.D, side = 2 ** D;
  say(`## b. Baking the ${knight.name} into the kit (D = ${D})\n`);
  const kb = contentBox(knight.store, knight.root, knight.D), kNodes = nodesOf(knight.store, knight.root);
  const grounds = [['flat ground', flatGround(D)], ['the kit', kit]];
  const baseNodes = grounds.map(([, g]) => nodesOf(g.store, g.root));
  say(`The kit (\`kitDesc({ D: ${D} })\`) has ${fmt(baseNodes[1])} nodes, and flat ground (solid for y < 4, the kit's own ground without the kit) ${fmt(baseNodes[0])}. ` +
      `The ${knight.name} is D = ${knight.D}, ${fmt(kNodes)} nodes, ${kb.hi[0] - kb.lo[0]} × ${kb.hi[1] - kb.lo[1]} × ${kb.hi[2] - kb.lo[2]} voxels, its feet at y = ${kb.lo[1]} of its cube, so standing on the ground puts the cube at y = ${4 - kb.lo[1]}. ` +
      `Every bake starts from a fresh copy of the ground; *new nodes* are the pruned scene's count less the ground's.\n`);
  const fresh = g => {
    const store = createStore();
    return { store, root: store.importKeys(prune(g.store.snapshot().keys, [g.root]).keys)[g.root] };
  };
  const bake = (g, gi, list) => {
    const { store, root } = fresh(g), t = now();
    const r = bakeScene(store, root, D, list);
    return { ms: now() - t, added: nodesOf(store, r) - baseNodes[gi] };
  };
  const both = list => grounds.map(([, g], gi) => bake(g, gi, list));
  const footOf = s => s >= 0 ? kb.lo[1] * 2 ** s : Math.floor(kb.lo[1] / 2 ** -s);
  const A0 = [side / 2 - 640, 4 - footOf(0), side / 2 - 640];

  // The first knight: the library's cost, paid once a scale.
  say(`**The first knight**, standing at x = z = ${A0[0]}, at each scale. *Own* is the child's node count at that scale, alone in its own store (lifting adds a solid node a level, coarsening merges).\n`);
  row(['scale', 'height', 'own nodes', 'new on flat ground', 'new in the kit', 'bake ms (flat, kit)']); row(['---:', '---:', '---:', '---:', '---:', '---:']);
  const firsts = new Map();
  for (const s of [-2, -1, 0, 1, 2]){
    const st = createStore(), c = prepared(st, { world: knight, scale: s }), own = nodesOf(st, c.id);
    const at = [A0[0], 4 - footOf(s), A0[2]], r = both([{ world: knight, at, scale: s }]);
    firsts.set(s, r);
    const h = s >= 0 ? (kb.hi[1] - kb.lo[1]) * 2 ** s : Math.ceil(kb.hi[1] / 2 ** -s) - footOf(s);
    row([s === 0 ? '1' : s > 0 ? `${2 ** s}` : `1/${2 ** -s}`, h, fmt(own), fmt(r[0].added), fmt(r[1].added), `${fmt(r[0].ms, 0)}, ${fmt(r[1].ms, 0)}`]);
  }
  say('');

  // A second knight beside the first: what §3.1 measured for specimens, here.
  say(`**A second knight** beside the first (scale 1), moved by Δ from it. *Cost* is its new nodes over the first's on the same ground. §3.1's rule: the copies share every level below the largest power of two dividing Δ, and nothing where either touches the ground's or the kit's nodes differently.\n`);
  row(['second knight', 'Δ (x, y, z)', 'turn', 'cost on flat ground', 'cost in the kit']); row(['---', '---', '---:', '---:', '---:']);
  const first = { world: knight, at: A0 };
  const second = (name, d, turn = 0) => {
    const r = both([first, { world: knight, at: A0.map((v, a) => v + d[a]), turn }]);
    const f = firsts.get(0);
    row([name, d.join(', '), turn, pct((r[0].added - f[0].added) / f[0].added), pct((r[1].added - f[1].added) / f[1].added)]);
  };
  // Δ of 256 at least: the cubes side by side, so the copies never overlap
  // (the knight is 134 wide). A smaller Δ is overlap, and the union of two
  // nearly equal shapes costs nearly nothing for that reason, not sharing.
  for (const d of [512, 256, 320, 272, 264, 260, 258, 257]) second(`x + ${d}`, [d, 0, 0]);
  second('x + 257, z + 1', [257, 0, 1]);
  second('turned about y', [512, 0, 0], Y_TURNS[1]);
  second('turned about y', [512, 0, 0], Y_TURNS[2]);
  second('lying down', [512, 0, 0], PROPER[5]);
  say('');

  // Many knights.
  const M = 64, r = rng(21);
  const spots = Array.from({ length: M }, () => [Math.floor(r() * (side - 512)), 0, Math.floor(r() * (side - 512))]);
  say(`**${M} knights** standing at random places, each scene baked from scratch. The grid is relative to the first knight's place, since sharing depends on the offset between copies. *A knight* is the scene's new nodes over ${M}, against the first knight's cost.\n`);
  row(['placed', 'new on flat ground', 'a knight', 'new in the kit', 'a knight', 'bake ms (flat, kit)']); row(['---', '---:', '---:', '---:', '---:', '---:']);
  const snap = (p, g) => [A0[0] + Math.floor((p[0] - A0[0]) / g) * g, A0[1], A0[2] + Math.floor((p[2] - A0[2]) / g) * g];
  for (const [name, f] of [
    ['on a 256 grid, upright', p => ({ at: snap(p, 256), turn: 0 })],
    ['on a 64 grid, upright', p => ({ at: snap(p, 64), turn: 0 })],
    ['on a 16 grid, upright', p => ({ at: snap(p, 16), turn: 0 })],
    ['anywhere, upright', p => ({ at: snap(p, 1), turn: 0 })],
    ['on a 256 grid, turned about y', (p, i) => ({ at: snap(p, 256), turn: Y_TURNS[i % 4] })],
    ['on a 256 grid, any of 24 turns', (p, i) => ({ at: snap(p, 256), turn: PROPER[i % 24] })],
  ]){
    const res = both(spots.map((p, i) => ({ world: knight, ...f(p, i) })));
    row([name, fmt(res[0].added), pct(res[0].added / M / firsts.get(0)[0].added), fmt(res[1].added), pct(res[1].added / M / firsts.get(0)[1].added), `${fmt(res[0].ms, 0)}, ${fmt(res[1].ms, 0)}`]);
  }
  say('');
}

/* ================================================================================
   c. colliding with overlays */
function scenePlacements(knight, D, K, seed, { ground = true } = {}){
  const r = rng(seed), out = [], kb = contentBox(knight.store, knight.root, knight.D);
  for (let i = 0; i < K; i++){
    const scale = [0, 0, -1, 1][i % 4], side = 2 ** (knight.D + scale);
    const at = [Math.floor(r() * (2 ** D - side)), 0, Math.floor(r() * (2 ** D - side))];
    // Standing on the ground (y = 4), upright or turned about y only: a statue, as a level designer would place it.
    at[1] = ground ? 4 - (scale >= 0 ? kb.lo[1] * 2 ** scale : Math.floor(kb.lo[1] / 2 ** -scale)) : Math.floor(r() * (2 ** D - side));
    out.push({ world: knight, at, turn: Y_TURNS[i % 4], scale });
  }
  return out;
}
function sectionC(knight, kit){
  const D = kit.D;
  say(`## c. Colliding with overlays (D = ${D})\n`);
  const K = 16, placements = scenePlacements(knight, D, K, 31);
  const store = createStore(), base = store.importKeys(prune(kit.store.snapshot().keys, [kit.root]).keys)[kit.root];
  const t0 = now(), baked = bakeScene(store, base, D, placements), bakeMs = now() - t0;
  const B = dagWorld(store, baked, D), touch = [0, 0, 0];
  const C = compositeWorld({ store, root: base, D }, placements, { stats: { touch } });
  const centres = C.kids.map(c => [(c.lo[0] + c.hi[0]) >> 1, c.lo[1] + 8, (c.lo[2] + c.hi[2]) >> 1]);
  const N = quick ? 100 : 400, T = quick ? 100 : 300;
  const run = (world, o = {}) => {
    const stats = { probes: 0, roomSaves: 0, roomFinds: 0 }, t = now();
    const f = flight(world, centres, { N, T, radius: 64, stats, ...o });
    return { ...f, stats, us: (now() - t) * 1000 / (N * T) };
  };
  // Warm both, then time.
  run(B); run(C);
  touch.fill(0);
  const rows = [['baked', run(B)], ['overlay', run(C, { shuffle: 5 })], ['baked, no rooms', run(B, { rooms: false })], ['overlay, no rooms', run(C, { rooms: false })]];
  for (const [, x] of rows) if (x.hash !== rows[0][1].hash) throw new Error('scene sketch: fliers on the overlay differ from the bake at D = 12');
  say(`${K} knights standing in the kit, at scales ½, 1 and 2 and turned about y, ${N} fliers spawned round them, ${T} ticks. Overlaid and baked give the same bytes (held, shuffled, rooms on and off). The bake took ${fmt(bakeMs, 0)} ms.\n`);
  row(['world', 'µs a flier a tick', 'probes a tick', 'room saves', 'room finds']); row(['---', '---:', '---:', '---:', '---:']);
  for (const [name, x] of rows) row([name, fmt(x.us), fmt(x.stats.probes / T, 0), fmt(x.stats.roomSaves / T, 0), fmt(x.stats.roomFinds / T, 0)]);
  const all = touch[0] + touch[1] + touch[2];
  say(`\nThe overlay's probes (both overlay runs): ${pct(touch[0] / all)} touch no knight's bounds, ${pct(touch[1] / all)} one, ${pct(touch[2] / all)} two or more.\n`);

  // Many children: a flat list's price.
  say('Children in a flat list, probe cost by how many there are (knights standing at random, fliers round the first 16, overlay only):\n');
  row(['children', 'µs a flier a tick', 'against 16']); row(['---:', '---:', '---:']);
  let ref = 0;
  for (const k of [16, 64, 256, 1024]){
    const W = compositeWorld({ store: kit.store, root: kit.root, D }, scenePlacements(knight, D, k, 31));
    const cs = W.kids.slice(0, 16).map(c => [(c.lo[0] + c.hi[0]) >> 1, c.lo[1] + 8, (c.lo[2] + c.hi[2]) >> 1]);
    flight(W, cs, { N: 50, T: 30, radius: 64 });
    const t = now(); flight(W, cs, { N, T: T / 2, radius: 64 });
    const us = (now() - t) * 1000 / (N * T / 2);
    if (k === 16) ref = us;
    row([k, fmt(us), `${fmt(us / ref)}×`]);
  }
  say('');
}

/* ================================================================================
   d. a moving overlay */
function sectionD(knight, kit){
  const D = kit.D;
  say(`## d. A moving overlay (D = ${D})\n`);
  const kb = contentBox(knight.store, knight.root, knight.D), c0 = 2 ** D / 2;
  const start = [c0 - 600, 4 - kb.lo[1], c0 - 128], step = 4, T = quick ? 240 : 600;
  const placeAt = t => [{ world: knight, at: [start[0] + Math.floor(t / step), start[1], start[2]] }];
  const N = quick ? 100 : 300;
  const centres = Array.from({ length: 8 }, (_, i) => [start[0] + 128 + 80 * i, start[1] + 140, start[2] + 128]);
  const run = shuffle => {
    let world = compositeWorld({ store: kit.store, root: kit.root, D }, placeAt(0)), moves = 0, rescued = 0, trappedAfter = 0;
    const stats = { probes: 0, roomSaves: 0, roomFinds: 0 }, t = now();
    const each = (A, tick) => {
      if (tick === 0 || tick % step) return;
      const was = world.kids[0];
      world = compositeWorld({ store: kit.store, root: kit.root, D }, placeAt(tick));
      const now_ = world.kids[0];
      moves++;
      // The knight moved: whoever its old or new bounds touch may be in it now (§4.1 case 2).
      const changed = { lo: was.lo.map((v, a) => Math.min(v, now_.lo[a])), hi: was.hi.map((v, a) => Math.max(v, now_.hi[a])) };
      rescued += rescue(world, A, { ...FLIER, seed: 7 }, { changed }).length;
      for (let i = 0; i < A.N; i++) if (A.alive[i] && restHits(world, A, i)) trappedAfter++;
      each.world = world;
    };
    each.world = world;
    const f = flight(world, centres, { N, T, radius: 72, shuffle, stats, each });
    return { ...f, moves, rescued, trappedAfter, stats, ms: now() - t };
  };
  const a = run(0), b = run(13);
  if (a.hash !== b.hash) throw new Error('scene sketch: the moving knight\'s flock depends on the update order');
  if (a.trappedAfter) throw new Error(`scene sketch: ${a.trappedAfter} fliers were left in the moving knight`);
  const still = (() => { const stats = { probes: 0, roomSaves: 0, roomFinds: 0 }; const W = compositeWorld({ store: kit.store, root: kit.root, D }, placeAt(0)); const t = now(); flight(W, centres, { N, T, radius: 72, stats }); return { stats, ms: now() - t }; })();
  say(`The ${knight.name} walks along x a voxel every ${step} ticks (${fmt(60 / step, 0)} voxels a second at 60 Hz), ${a.moves} steps, through ${N} fliers spawned in its path; each step is a new composite world, and \`rescue\` asks only the fliers its old and new bounds touch (\`changed\`). No world-to-world collision (§10 Q7): it walks through the kit's walls. The same bytes shuffled; nobody left inside it after a step.\n`);
  row(['', 'standing knight', 'walking knight']); row(['---', '---:', '---:']);
  row(['ms for the flight', fmt(still.ms, 0), fmt(a.ms, 0)]);
  row(['probes a tick', fmt(still.stats.probes / T, 0), fmt(a.stats.probes / T, 0)]);
  row(['room finds a tick', fmt(still.stats.roomFinds / T, 1), fmt(a.stats.roomFinds / T, 1)]);
  row(['rescued', '-', `${fmt(a.rescued)} (${fmt(a.rescued / a.moves)} a step)`]);
  say('');
}

/* ================================================================================ */
const t0 = now();
const knight = await knightWorld();
say(`# Scene sketch\n\n\`node experiments/scene-sketch.mjs${process.argv.slice(2).length ? ' ' + process.argv.slice(2).join(' ') : ''}\`. Child: ${knight.name}.\n`);
if (only.includes('a')) await sectionA(knight);
const kit = (only.includes('b') || only.includes('c') || only.includes('d')) ? buildKit(kitDesc({ D: 12 })) : null;
if (only.includes('b')) sectionB(knight, kit);
if (only.includes('c')) sectionC(knight, kit);
if (only.includes('d')) sectionD(knight, kit);
say(`(${fmt((now() - t0) / 1000, 1)} s)`);
