/* ================== ACTOR CORE (pure) ================================
   Several living things in a DAG world: step 1 of docs/actors.md §9.
   Promoted from experiments/actor-sketch.mjs, whose numbers are actors.md
   §5. What changed on the way is in docs/actors-log.md: the sketch's global
   switches (its mutants, the room cache, the contact test) are gone, so the
   oracle's mutants are now made from this file's text by the test; each
   actor has its own box, since bodies are specimens of R = 3 to 11 (§10, Q2,
   Q3); the wander eases toward a goal instead of jittering; and there's a
   leash to the eye (Q8).

   Four pieces:

     the world    one question, "is anything solid in this box?", asked of
                  the DAG (dagWorld) or of anything else that answers it
     motion       a box swept one axis at a time, the longest clear move by
                  bisection, exact in fixed point
     the grid     who is near whom, from last tick's positions
     the flier    wander, the leash, soft pushes: one tick for everyone

   **Order-free by construction**, which is what makes a GPU tick and a fast
   forward possible later. Anything about another actor comes from last tick
   (`A.old`). Every random choice is a hash of (seed, actor, what), never a
   draw from a stream. The world doesn't change during a tick. So the order
   actors are updated in can't change a byte, and the test shuffles it.

   Pure: imports only dag-core.js, and reads the store through `child` only,
   so a storeView (the page's worker-built worlds) can run it. */
import { EMPTY, FULL } from './dag-core.js';

/* ---- fixed point --------------------------------------------------------
   Positions and velocities are int32 in 1/256 of a voxel: smooth on screen
   (Q2), exact to test. A box's low corner is at p, and it covers voxels
   p >> 8 to (p + 256·s − 1) >> 8. At D = 22, 2²² · 256 = 2³⁰, which leaves
   room for a box and a move on top. D = 23 would not, the same wall as
   universekit.md §5.1. Clay goes to 20 in the viewer, the kit to 16. */
export const FR = 8, ONE = 1 << FR;
export const MAX_D = 22;

/* Every random choice is a hash of its reasons, not a draw from a stream: a
   stream would make the result depend on the order actors are updated in.
   Integer only (Math.imul), so a WGSL twin can match it word for word. */
export function mix(a, b, c = 0, d = 0){
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x27d4eb2d) ^ Math.imul(c + 0x165667b1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 13), 0x85ebca6b) ^ Math.imul(d + 0x61c88647, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/* ---- the world, as an actor asks it ---------------------------------------
   compute-sketch's boxHits: EMPTY is the only id that holds nothing, so a
   non-empty node wholly inside the box answers yes at once. No counts, so no
   float64 trap (CLAUDE.md's isFull rule never comes up). FULL is answered
   before asking for its children, which it hasn't got: the sketch asked
   anyway, got `undefined` back, and was right only because undefined isn't
   EMPTY either. 3–6 µs on the real worlds (actors.md §5), the whole cost of
   a tick. Not tried yet: starting at the box's enclosing node. */
export function boxHits(store, id, k, x, y, z, lo, hi){
  if (id === EMPTY) return false;
  const s = 2 ** k;
  if (x >= hi[0] || y >= hi[1] || z >= hi[2] || x + s <= lo[0] || y + s <= lo[1] || z + s <= lo[2]) return false;
  if (id === FULL) return true;
  if (x >= lo[0] && y >= lo[1] && z >= lo[2] && x + s <= hi[0] && y + s <= hi[1] && z + s <= hi[2]) return true;
  const h = s / 2;
  for (let o = 0; o < 8; o++)
    if (boxHits(store, store.child(id, o), k - 1, x + (o & 1) * h, y + (o >> 1 & 1) * h, z + (o >> 2) * h, lo, hi)) return true;
  return false;
}

/* A world is { D, side, solid(lo, hi) }, and optionally room(lo, hi, out, o).
   `solid` takes a box of voxels [lo, hi) and says whether anything in it is
   solid. Outside the world counts as solid: an actor can't leave. The test
   hands the same tick a dense grid instead, which is how it knows the DAG's
   answers are the grid's.

   `room` is the room cache's question. An actor remembers the largest aligned
   EMPTY node around its box; a swept box inside that is clear without asking
   the world. A room is a fact about the world, not about the actor, so it's
   right for any box, and it's only looked for again when the actor leaves
   it: one descent from the root. It cut fliers' cost by 20–70% (§5) and must
   change nothing: the test runs with it on and off and wants the same bytes.

   A world is one root. After an edit, make a new one: the population keeps
   the world its rooms came from and drops them when it's handed another. */
export function dagWorld(store, root, D){
  if (!(Number.isInteger(D) && D >= 1 && D <= MAX_D)) throw new RangeError(`actors: D ${D} is outside 1…${MAX_D}`);
  const side = 2 ** D;
  return {
    D, side, root,
    solid(lo, hi){
      for (let a = 0; a < 3; a++) if (lo[a] < 0 || hi[a] > side) return true;
      return boxHits(store, root, D, 0, 0, 0, lo, hi);
    },
    room(lo, hi, out, o){
      let id = root, x = 0, y = 0, z = 0, k = D;
      for (;;){
        if (id === EMPTY){
          const s = 2 ** k;
          out[o] = x; out[o + 1] = y; out[o + 2] = z; out[o + 3] = x + s; out[o + 4] = y + s; out[o + 5] = z + s;
          return;
        }
        if (id === FULL || k === 0) break;
        const h = 2 ** (k - 1), c0 = x + h, c1 = y + h, c2 = z + h;
        // The child that holds the whole box, or none if the box straddles one
        // of this node's mid-planes: then no node below holds it either.
        const o0 = lo[0] >= c0 ? 1 : hi[0] <= c0 ? 0 : -1;
        const o1 = lo[1] >= c1 ? 1 : hi[1] <= c1 ? 0 : -1;
        const o2 = lo[2] >= c2 ? 1 : hi[2] <= c2 ? 0 : -1;
        if (o0 < 0 || o1 < 0 || o2 < 0) break;
        id = store.child(id, o0 | o1 << 1 | o2 << 2);
        x += o0 * h; y += o1 * h; z += o2 * h; k--;
      }
      noRoom(out, o);
    },
  };
}
const noRoom = (out, o) => { out[o] = 1; out[o + 3] = 0; };     // lo > hi: holds nothing

/* ---- a population ----------------------------------------------------------
   Arrays per field, never an object per actor: faster in JS, and they are
   what a GPU buffer would hold (computedags.md §7, "One, two, N").

     alive   0 or 1: a dead slot doesn't tick, push or get pushed
     size    the box in voxels, per actor and per axis (a specimen's R³, Q3)
     pos     the box's low corner, 1/256 voxel; vel likewise, per tick
     epoch   which wander goal it's on; until, the tick that goal ends
     old     last tick's positions: all that other actors ever read
     room    the room cache, [lo, hi) in voxels; a cache, not state

   `t` is the population's clock. A tick reads it and adds one, so a fast
   forward (Q6) is ticks in a loop, and gives the bytes watching would. */
export function createActors(N){
  const A = {
    N, t: 0,
    alive: new Uint8Array(N), size: new Int32Array(3 * N),
    pos: new Int32Array(3 * N), vel: new Int32Array(3 * N),
    epoch: new Int32Array(N), until: new Int32Array(N),
    old: new Int32Array(3 * N),
    room: new Int32Array(6 * N), roomWorld: null,
  };
  for (let i = 0; i < N; i++) noRoom(A.room, 6 * i);
  return A;
}

/* ---- motion ------------------------------------------------------------------
   One axis at a time, testing the box *swept* along the move rather than the
   box where it ends, so nothing goes through a wall however fast it moves.
   The swept box only grows with the move's length, so the longest clear move
   is a bisection: one probe when the move is clear, which is most of them,
   and about log₂(move) when it isn't. Exact, not step-and-check. */
const LO = new Int32Array(3), HI = new Int32Array(3);

// The voxels of actor i's box, swept by m along axis a (m = 0: at rest).
function sweptBox(A, i, a, m, lo, hi){
  for (let b = 0; b < 3; b++){
    let p = A.pos[3 * i + b], q = p;
    if (b === a){ if (m < 0) p += m; else q += m; }
    lo[b] = p >> FR;
    hi[b] = ((q + A.size[3 * i + b] * ONE - 1) >> FR) + 1;
  }
}
function inRoom(A, i, lo, hi){
  const r = A.room, o = 6 * i;
  for (let b = 0; b < 3; b++) if (lo[b] < r[o + b] || hi[b] > r[o + 3 + b]) return false;
  return true;
}
function sweptHits(world, A, i, a, m, rooms, stats){
  sweptBox(A, i, a, m, LO, HI);
  if (rooms && inRoom(A, i, LO, HI)){ if (stats) stats.roomSaves++; return false; }
  if (stats) stats.probes++;
  return world.solid(LO, HI);
}

/* Move actor i by up to dv along axis a; returns how far it went. `log`, if
   given, gets (i, a, from, moved, wanted) per move, for the test's replay. */
function moveAxis(world, A, i, a, dv, rooms, log, stats){
  let m = dv;
  if (dv !== 0 && sweptHits(world, A, i, a, dv, rooms, stats)){
    const sg = dv < 0 ? -1 : 1;
    let got = 0, top = sg * dv;
    /* Contact first: an actor against a wall asks to go into it tick after
       tick, and the shortest move hitting means no move at all, one probe
       instead of a bisection's eight. Still the longest clear move, since
       the swept box only grows. It cut walkers' cost by a fifth to a half. */
    if (top > 1){ if (sweptHits(world, A, i, a, sg, rooms, stats)) top = 1; else got = 1; }
    while (top - got > 1){
      const mid = (got + top) >> 1;
      if (sweptHits(world, A, i, a, sg * mid, rooms, stats)) top = mid; else got = mid;
    }
    m = sg * got;
  }
  if (log) log.push(i, a, A.pos[3 * i + a], m, dv);
  A.pos[3 * i + a] += m;
  if (rooms && m !== 0){
    sweptBox(A, i, a, 0, LO, HI);
    if (!inRoom(A, i, LO, HI)){ world.room(LO, HI, A.room, 6 * i); if (stats) stats.roomFinds++; }
  }
  return m;
}

/* Is actor i's box at rest in something solid? Never, after a spawn or a
   tick in one world. An edit can put it there (a block placed over it), and
   then every sweep hits and it can't move: the viewer has to refuse such a
   block, as it refuses one over the eye, or move the actor out. */
export function restHits(world, A, i){
  sweptBox(A, i, 0, 0, LO, HI);
  return world.solid(LO, HI);
}

/* ---- the grid ------------------------------------------------------------------
   Who is near whom, from last tick's positions. Two actors push apart when
   their boxes, each grown by sep/2 voxels, overlap: on every axis
   |centre_i − centre_j| < (size_i + size_j)/2 + sep. A soft rule, so a push is
   a sum, and integer sums don't care about order. Hard blocking would (who
   moved first?), which is actors.md §8's claim-then-resolve, not built.

   The cells are a power of two no smaller than the widest reach, maxSize +
   sep, so a neighbour is never more than one cell away. The key is exact,
   not a hash: **the trap the sketch hit** was an XOR key under which two of
   the 27 neighbouring cells could share a key, so a list was visited twice
   and a push doubled. Exact keys need base³ < 2⁵³, so past D = 17 the cells
   grow: bigger cells only hand pushOf more candidates to reject. */
export function buildGrid(A, D, sep){
  let reach = 1;
  for (let i = 0; i < A.N; i++) if (A.alive[i]) for (let a = 0; a < 3; a++) reach = Math.max(reach, A.size[3 * i + a] + sep);
  let shift = Math.max(0, D - 17);
  while (2 ** shift < reach) shift++;
  const base = 2 ** (D - shift) + 3, cells = new Map(), o = A.old;
  for (let i = 0; i < A.N; i++){
    if (!A.alive[i]) continue;
    const k = cellKey(base, cellOf(o, A.size, i, 0, shift), cellOf(o, A.size, i, 1, shift), cellOf(o, A.size, i, 2, shift));
    const l = cells.get(k);
    if (l) l.push(i); else cells.set(k, [i]);
  }
  return { cells, shift, base };
}
// Centres are p + size·128 in fixed point, so twice the centre is an integer
// in 1/256 even for an odd size; the cell is the centre's voxel >> shift. A
// division, not >>: at D = 22 twice a centre passes 2³¹, and >> would wrap.
const centre2 = (o, size, i, a) => 2 * o[3 * i + a] + size[3 * i + a] * ONE;
const cellOf = (o, size, i, a, shift) => Math.floor(centre2(o, size, i, a) / 2 ** (FR + 1 + shift));
const cellKey = (base, x, y, z) => (x + 1) + base * ((y + 1) + base * (z + 1));

/* The push on actor i, into out[0..2], in 1/256 voxel per tick: `push` per
   axis from each neighbour, away from it (none on an axis where the centres
   are level). With grid null it's the brute force over everyone, which is
   what the test holds the grid to. */
export function pushOf(A, grid, i, sep, push, out){
  const o = A.old, sz = A.size;
  const cx = centre2(o, sz, i, 0), cy = centre2(o, sz, i, 1), cz = centre2(o, sz, i, 2);
  out[0] = out[1] = out[2] = 0;
  const visit = j => {
    if (j === i || !A.alive[j]) return;
    // Doubled, like the centres: (size_i + size_j) + 2·sep, in 1/256.
    const dx = cx - centre2(o, sz, j, 0), dy = cy - centre2(o, sz, j, 1), dz = cz - centre2(o, sz, j, 2);
    if (Math.abs(dx) >= (sz[3 * i] + sz[3 * j] + 2 * sep) * ONE) return;
    if (Math.abs(dy) >= (sz[3 * i + 1] + sz[3 * j + 1] + 2 * sep) * ONE) return;
    if (Math.abs(dz) >= (sz[3 * i + 2] + sz[3 * j + 2] + 2 * sep) * ONE) return;
    out[0] += Math.sign(dx) * push; out[1] += Math.sign(dy) * push; out[2] += Math.sign(dz) * push;
  };
  if (!grid){ for (let j = 0; j < A.N; j++) visit(j); return; }
  const { cells, shift, base } = grid, r = 1;
  const X = cellOf(o, sz, i, 0, shift), Y = cellOf(o, sz, i, 1, shift), Z = cellOf(o, sz, i, 2, shift);
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++){
    const l = cells.get(cellKey(base, X + a, Y + b, Z + c));
    if (l) for (const j of l) visit(j);
  }
}

/* ---- spawning ---------------------------------------------------------------------
   Actor i, with a box of `size` voxels, somewhere clear within `radius` voxels
   of `centre` (in voxels) on every axis and inside the world: up to `tries`
   places, each a hash of (seed, i, try), so one actor's spawn doesn't depend
   on another's. Returns whether it found one; if not, the slot stays dead.
   Actors may spawn overlapping each other: the pushes part them.

   A centre outside the world counts from the world's nearest voxel to it
   (`inside`). The viewer opens rows, the lattice and the kit with the eye
   outside, and the first version spawned nothing there: every place it drew
   was off the world's edge. Now they start at the edge facing the eye, and
   the leash brings them along when it comes in. */
export const inside = (world, centre) => centre.map(v => Math.max(0, Math.min(world.side - 1, Math.floor(v))));
export function spawnNear(world, A, i, size, seed, centre, radius, tries = 64){
  for (let a = 0; a < 3; a++) A.size[3 * i + a] = size[a];
  A.alive[i] = 0;
  const c = inside(world, centre);
  for (let k = 0; k < tries; k++){
    let ok = true;
    for (let a = 0; a < 3; a++){
      const lo = Math.max(0, c[a] - radius), hi = Math.min(world.side - size[a], c[a] + radius);
      if (hi < lo){ ok = false; break; }
      A.pos[3 * i + a] = lo * ONE + mix(seed, i, k, a) % ((hi - lo) * ONE + 1);
    }
    if (!ok) break;
    if (restHits(world, A, i)) continue;
    A.alive[i] = 1;
    A.old.set(A.pos.subarray(3 * i, 3 * i + 3), 3 * i);
    A.vel.fill(0, 3 * i, 3 * i + 3);
    A.epoch[i] = 0; A.until[i] = 0;                  // a goal at its first tick
    noRoom(A.room, 6 * i);
    return true;
  }
  return false;
}

/* ---- the flier ---------------------------------------------------------------------
   Q4's "wander, keeping outside the geometry". It has a goal velocity, a
   hash of (seed, actor, epoch, axis), for 64 to 191 ticks (1–3 s), and eases
   toward it by 1/2^ease of the difference a tick, so it flies in curves
   rather than the sketch's buzz (a random kick every tick). The sweeps keep
   it out of the rock; when one cuts a move short it bounces at half speed,
   and if the goal was what drove it into the wall it picks a new goal next
   tick, so it turns away instead of pressing on. That's its own state,
   decided from its own move, so it's still order-free.

   The leash (Q8): a pull toward `leash.at` (fixed point, the eye's position
   last frame, the same for everyone in a tick) on each axis where the
   actor's centre is farther than `radius` voxels from it, growing by one
   unit a tick per 2^shift of overshoot up to `max`. A box, not a ball, so it
   stays integer. Inside the box there's no pull at all, only the wander.

   All speeds are in 1/256 voxel a tick: vmax 384 is 1.5 voxels a tick, 90 a
   second at 60 Hz, and wander 128 is a goal of up to half a voxel a tick on
   each axis. These are the sketch's speeds; the viewer will tune them. */
export const FLIER = Object.freeze({ seed: 1, vmax: 384, wander: 128, ease: 3, spanMin: 64, spanMask: 127, push: 6, sep: 2, leash: null });

const PUSH_OUT = new Int32Array(3);
export function tickFliers(world, A, params = FLIER, { order = null, log = null, stats = null, rooms = true, grid = true } = {}){
  const P = params, t = A.t, L = P.leash;
  const useRooms = rooms && typeof world.room === 'function';
  if (useRooms && A.roomWorld !== world){
    for (let i = 0; i < A.N; i++) noRoom(A.room, 6 * i);
    A.roomWorld = world;
  }
  A.old.set(A.pos);
  const g = grid ? buildGrid(A, world.D, P.sep) : null, push = PUSH_OUT;
  const n = order ? order.length : A.N;
  for (let k = 0; k < n; k++){
    const i = order ? order[k] : k;
    if (!A.alive[i]) continue;
    if (t >= A.until[i]){
      A.epoch[i]++;
      A.until[i] = t + P.spanMin + (mix(P.seed, i, A.epoch[i], 1) & P.spanMask);
    }
    pushOf(A, g, i, P.sep, P.push, push);
    for (let a = 0; a < 3; a++){
      let goal = mix(P.seed, i, A.epoch[i], 2 + a) % (2 * P.wander + 1) - P.wander;
      if (L){
        const d = L.at[a] - (A.pos[3 * i + a] + A.size[3 * i + a] * (ONE >> 1)), over = Math.abs(d) - L.radius * ONE;
        if (over > 0) goal += Math.sign(d) * Math.min(L.max, Math.floor(over / 2 ** L.shift));
      }
      let v = A.vel[3 * i + a];
      v += (goal - v) >> P.ease;
      v += push[a];
      v = Math.max(-P.vmax, Math.min(P.vmax, v));
      const m = moveAxis(world, A, i, a, v, useRooms, log, stats);
      if (m !== v){
        if (goal !== 0 && (goal > 0) === (v > 0)) A.until[i] = t + 1;
        v = -(v >> 1);
      }
      A.vel[3 * i + a] = v;
    }
  }
  A.t = t + 1;
}

/* Regathering: the leash's backstop. The leash pulls at vmax at most, 90
   voxels a second, and the eye can go faster (shift is ×8), jump (a link
   with ?eye, a world switch), or start outside the world, where nothing can
   spawn. So every so often the page asks for the far ones back: an actor
   whose centre is more than `far` voxels from `centre` on any axis is
   spawned again within `radius` of it, and a dead slot is tried again. Set
   far well beyond the leash's radius (the page uses 16×), so it only acts
   after a jump, and fliers otherwise live where they've flown to (Q6).
   Distances are from the world's nearest voxel to `centre`, as spawns are,
   or with the eye far outside every flier would be far, and respawned at
   the edge every time it's asked.
   Per actor, from the eye and its own state: order-free like a tick. The
   seed takes the clock in, so a slot that failed tries new places next
   time. Returns how many it spawned. */
export function regather(world, A, seed, centre, radius, far, tries = 8){
  let n = 0;
  centre = inside(world, centre);
  for (let i = 0; i < A.N; i++){
    if (A.alive[i]){
      let out = false;
      for (let a = 0; a < 3 && !out; a++)
        out = Math.abs(A.pos[3 * i + a] + A.size[3 * i + a] * (ONE >> 1) - centre[a] * ONE) > far * ONE;
      if (!out) continue;
    }
    const size = [A.size[3 * i], A.size[3 * i + 1], A.size[3 * i + 2]];
    if (spawnNear(world, A, i, size, mix(seed, A.t, 0x5eed), centre, radius, tries)) n++;
  }
  return n;
}

/* Q6's fast forward: n ticks with the same leash. The same bytes as n calls,
   because it is n calls. */
export function advanceFliers(world, A, n, params = FLIER, opts = {}){
  for (let k = 0; k < n; k++) tickFliers(world, A, params, opts);
}
