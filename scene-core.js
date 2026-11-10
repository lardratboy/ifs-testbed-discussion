/* =====================================================================
   SCENE CORE: worlds placed in a world (docs/scenegraph.md §11,
   docs/scene-plan.md). Pure: imports dag-core.js and actor-core.js only,
   no DOM, no gl, so it runs in Node, a worker or the page.

   Promoted from experiments/scene-sketch.mjs (round 3, 2026-11-10: "place
   a knight, or any .vdag, in the kit world"). The sketch's code, minus its
   mutant switches; test/scene-core.test.js is its oracle, and breaks this
   file's text for the mutants instead.

   A *placement* puts a child world ({ store, root, D }) into a parent:
     at      the child's cube corner, in whole parent voxels. Any integer,
             so it may hang off the parent's edge. Whole voxels because a
             baked child is part of a DAG, which has no fraction of a
             voxel; 1/256 is for overlays that move (scenegraph §11.4).
     turn    one of dag-core's Oh elements (e >> 3 the permutation, e & 7
             the flips), the turn store.transform and rotateOcc make. The
             viewer offers the 24 proper ones.
     scale   2^scale parent voxels a child voxel. Up lifts every node;
             down is the *any* rule (a parent voxel is solid if any child
             voxel under it is), which is the lod rule 'any'.
   Order: turn the child's cube about its centre, scale it, then move it.
   Turns and scales commute, so those two can go either way.

   Two ways to put a placement in a world, which must agree:
     bakeScene       the child merged into the parent's DAG (§11.0 Q2:
                     static children are baked). What the viewer's drop is.
     compositeWorld  the parent's DAG untouched, actor-core's three
                     questions (solid, room, fill) answered by the parent
                     and every child whose bounds meet the box, each in its
                     own frame. What an overlay that moves will be.
   They share nothing but boxHits and the store's child(), so each holds the
   other: fliers on the composite must move byte for byte as on the bake,
   and the bake must be a dense stamp's root id.

   What this costs (§11.1, the knight at D = 8 in the D = 12 kit, one JS
   thread): a knight off the grid bakes in about 0.1 s, a ×4 giant in 0.5 s,
   and an aligned repeat almost nothing, because of the place memo below.
   Collision through the composite is 1.3× the baked world (§11.2).
   ===================================================================== */
import { prune, EMPTY, FULL, FIRST_NODE } from './dag-core.js';
import { dagWorld, boxHits, fillBox } from './actor-core.js';

/* ---- the Oh encoding, read for boxes --------------------------------------
   dag-core's: a turned child's axis i is its source's axis P[i], flipped
   about the cube's centre if bit i of e is set (rotateOcc's map). */
const PERM = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

/* ---- solid nodes ----------------------------------------------------------
   A solid node has eight equal children, each solid, down to FULL. A store
   that interns can be asked directly. **The trap:** store.solid(level)
   interns the solid node if there isn't one yet, so asking a real store
   can grow it. That's harmless, since a tail ships it like any new node, but
   it means nothing here is read-only on a real store. A storeView (a file's
   world, a shelf world) can't intern, so it's walked, memoized: dag-core's
   isFull, minus the count. */
const solidMemo = new WeakMap();
export function isSolidId(store, id){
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

/* The box [lo, hi) holding every solid voxel of a world, or null if it's
   empty. A node already inside the box found so far is skipped, so this
   reads the content's outer layer, not all of it. */
export function contentBox(store, root, D){
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const walk = (id, k, x, y, z) => {
    if (id === EMPTY) return;
    const s = 2 ** k;
    if (x >= lo[0] && y >= lo[1] && z >= lo[2] && x + s <= hi[0] && y + s <= hi[1] && z + s <= hi[2]) return;
    if (isSolidId(store, id)){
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

/* ---- checks ---------------------------------------------------------------- */
function checkPlacement(p, D, needAt = true){
  const w = p.world;
  if (!w || !Number.isInteger(w.D) || w.D < 0) throw new Error('scene: a placement needs a world { store, root, D }');
  const s = p.scale ?? 0, e = p.turn ?? 0;
  if (!Number.isInteger(s) || -s > w.D) throw new RangeError(`scene: scale ${s} for a world of D = ${w.D} (at least −${w.D})`);
  if (D !== undefined && w.D + s > D) throw new RangeError(`scene: a child of D = ${w.D} at scale ${s} is larger than its parent (D = ${D})`);
  if (!Number.isInteger(e) || e < 0 || e > 47) throw new RangeError(`scene: turn ${e} isn't one of the 48 (dag-core's Oh encoding)`);
  if (needAt && !(Array.isArray(p.at) && p.at.length === 3 && p.at.every(Number.isInteger))) throw new RangeError(`scene: at ${p.at} isn't three whole voxels`);
}

/* ---- bake -------------------------------------------------------------------
   The child's nodes in the parent's store: its own keys, pruned to what its
   root (and its skin's root, if it has baked colour) reaches, then imported.
   Memoized per (parent store, child store, root). The sketch pruned and
   imported on every bake, which was O(the child's nodes) each time a knight
   was dropped; now the tenth knight costs nothing to import. Returns
   { root, skin }, both as the parent's ids (skin EMPTY when there's none). */
const importMemo = new WeakMap();
export function importWorld(store, world){
  let byStore = importMemo.get(store);
  if (!byStore) importMemo.set(store, byStore = new WeakMap());
  let m = byStore.get(world.store);
  if (!m) byStore.set(world.store, m = new Map());
  const skin = world.skin ?? EMPTY, key = world.root * 67108864 + skin;
  const hit = m.get(key);
  if (hit) return hit;
  const { keys, map } = prune(world.store.snapshot().keys, skin === EMPTY ? [world.root] : [world.root, skin]);
  const ids = store.importKeys(keys), out = { root: ids[map[world.root]], skin: skin === EMPTY ? EMPTY : ids[map[skin]] };
  m.set(key, out);
  return out;
}

/* Scaled up by 2^s: every node s levels higher, every voxel a solid level-s
   node. Memoized per node, so it costs the child's node count. The result
   is hash-consed like anything else: a lifted solid is solid(k + s), which
   is why a knight four times taller costs one node more than the knight
   (§11.1). */
function lift(store, id, s, memo){
  if (id === EMPTY) return EMPTY;
  if (id === FULL) return store.solid(s);
  let r = memo.get(id);
  if (r !== undefined) return r;
  const ch = new Uint32Array(8);
  for (let o = 0; o < 8; o++) ch[o] = lift(store, store.child(id, o), s, memo);
  r = store.intern(store.levelOf(id) + s, ch);
  memo.set(id, r);
  return r;
}
/* Scaled down by 2^t, by the *any* rule: a node t levels above the voxels
   becomes one voxel, solid if anything is under it. chunk-core's 'any' at
   lod t, as a DAG. ½ keeps 29% of the knight's nodes, ¼ keeps 8%. */
function coarsen(store, id, l, t, memo){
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
   `at`, as a level-Dp root. Top down over the parent's nodes:
     - a node the child's cube doesn't reach is EMPTY;
     - one that lands exactly on a child node (inside the cube, its corner a
       multiple of its side from `at`) *is* that node, which is the whole of
       §3.1's sharing;
     - one the child has nothing in is EMPTY, one it fills is solid;
     - anything else is split.
   At level 0 every voxel is the second case, so nothing is left undecided.

   No "not clipped" test on the aligned case: a node aligned to its side
   from `at`, at a level no higher than the child's, can't be cut by the
   cube's edge, since the cube's side is a multiple of its side. The sketch
   had the test, and its mutant was the one nothing caught.

   **The place memo.** A node's answer depends only on (T, its level, its
   corner relative to the child), never on the parent, so it's memoized on
   that, per store: 64 knights 256 apart cut the same nodes, and the second
   one reads them all. Without it, 64 aligned knights took 4.5 s to bake,
   70 ms each, all of it rebuilding what the first had made; with it, 0.2 s.
   It's never cleared, and it grows with every distinct cut. That's harmless
   to correctness, since an id never changes meaning, but a long session of
   drops should count it (docs/scene-plan.md §3). */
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
    if (k <= Dc && P[0] % s === 0 && P[1] % s === 0 && P[2] % s === 0) return nodeAt(store, T, Dc, P, k);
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

/* The child, scaled and turned, in the parent's store: what placeRoot takes.
   Memoized per (store, imported root, scale, turn), so a repeat drop of the
   same world the same way lifts or coarsens nothing. */
const preparedMemo = new WeakMap();
export function prepared(store, p){
  checkPlacement(p, undefined, false);      // no `at`: the prepared child doesn't depend on it
  const { root } = importWorld(store, p.world), D = p.world.D, s = p.scale ?? 0, e = p.turn ?? 0;
  let m = preparedMemo.get(store);
  if (!m) preparedMemo.set(store, m = new Map());
  const key = `${root}|${s}|${e}`, hit = m.get(key);
  if (hit) return hit;
  let id = root;
  if (s > 0) id = lift(store, id, s, new Map());
  if (s < 0) id = coarsen(store, id, D, -s, new Map());
  const out = { id: store.transform(id, e), D: D + s };
  m.set(key, out);
  return out;
}

/* The scene as one world: `root` (level D, in `store`, which must intern)
   with every placement unioned in, in order. Returns the new root. A
   placement that adds nothing (inside solid rock) gives the root back. */
export function bakeScene(store, root, D, placements){
  if (typeof store.intern !== 'function') throw new Error('bakeScene: the parent\'s store must intern (a storeView can\'t: import its keys into a createStore first)');
  for (const p of placements){
    checkPlacement(p, D);
    const c = prepared(store, p);
    root = store.union(root, placeRoot(store, c.id, c.D, p.at, D));
  }
  return root;
}

/* ---- overlay: the composite world ---------------------------------------------
   actor-core's world, { D, side, solid, room, fill }, made of a parent and
   children asked in their own frames. A box of parent voxels maps to the
   child's voxels exactly:
     1. minus `at`;
     2. divided by 2^scale (floor the low corner, ceil the high one, since a
        child voxel covers 2^scale parent voxels and the box touches every
        one it overlaps), or multiplied by 2^−scale;
     3. clipped to the child's cube;
     4. back through the turn (axis i of the turned box is the source's axis
        P[i], flipped about the centre if bit i is set).
   Every step is integer, so nothing is approximated, and a turn costs
   nothing: only the box is turned, never the child.

   **Outside a child is the parent's space**: only the parent's edge is
   solid (scenegraph §2's trap; its mutant is in the test). Each child is
   tested by its content's bounds in the parent's frame first, a flat list:
   fine to a few hundred children, 3× at 1,024 (§11.2), where a grid of
   bounds (actor-core's buildGrid is one) would be the fix. */
export function childFrame(p){
  checkPlacement(p);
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
    let q = c.s >= 0 ? Math.ceil(b / 2 ** c.s) : b * 2 ** -c.s;
    p = Math.max(0, p); q = Math.min(c.R, q);
    if (p >= q) return false;
    TLO[i] = p; THI[i] = q;
  }
  for (let i = 0; i < 3; i++){
    const j = c.P[i], k = i;
    if (c.fl[k]){ clo[j] = c.R - THI[k]; chi[j] = c.R - TLO[k]; } else { clo[j] = TLO[k]; chi[j] = THI[k]; }
  }
  return true;
}
/* parent   { store, root, D }, the world the children are placed in
   stats    { touch: [none, one, more] }, counted per solid() probe */
export function compositeWorld(parent, placements, { stats = null } = {}){
  const base = dagWorld(parent.store, parent.root, parent.D), side = base.side;
  const kids = placements.map(childFrame);
  const clo = [0, 0, 0], chi = [0, 0, 0];
  const hitsChild = (c, lo, hi) => toChild(c, lo, hi, clo, chi) && boxHits(c.store, c.root, c.D, 0, 0, 0, clo, chi);
  const near = (lo, hi) => {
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
    if (out[o] > out[o + 3]) return;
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
     (Its mutant, rounding out, was the second one nothing caught in the
     sketch: it's equivalent, so it isn't in the test.) */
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
            const src = v0[c.P[i]];
            let p = c.fl[i] ? c.R - (src + s) : src, q = c.fl[i] ? c.R - src : src + s;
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
