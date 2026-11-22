# Actors: the build log

*Step by step, what was built for [actors.md](actors.md) §9, and what changed between the sketch and the core. Newest at the bottom.*

## Step 1: `actor-core.js`, pure (2026-11-07)

[actor-core.js](../actor-core.js) is the sketch's motion, grid and hashes, promoted to a module. [test/actor-core.test.js](../test/actor-core.test.js) is the sketch's oracle, promoted with it. Nothing draws an actor yet, and no existing file changed.

### What's in it

| piece | what it does |
|---|---|
| `dagWorld(store, root, D)` | the world as an actor asks it: `solid(lo, hi)`, "is anything solid in this box of voxels?", and `room`, the largest aligned empty node around a box. Outside the world counts as solid. |
| `createActors(N)` | a population as arrays: `alive`, `size` (per actor, per axis), `pos`, `vel` (1/256 voxel), `epoch` / `until` (the wander goal), `old` (last tick's positions), `room` (a cache), and the clock `t` |
| `spawnNear(world, A, i, size, seed, centre, radius)` | actor i somewhere clear near a point, from a hash of (seed, i, try); the slot stays dead if there's nowhere |
| `tickFliers(world, A, params, opts)` | one tick for everyone: wander, leash, soft pushes, three sweeps |
| `advanceFliers(world, A, n, …)` | the fast forward: n ticks |
| `buildGrid`, `pushOf` | who's near whom, from last tick; with no grid, the brute force |
| `restHits(world, A, i)` | is actor i's box in something solid? |
| `boxHits`, `mix`, `FLIER`, `FR`, `ONE`, `MAX_D` | the probe, the hash, the default flier, fixed point, and D ≤ 22 |

### What changed on the way from the sketch

- **No global switches.** The sketch broke itself on purpose through a global `MUT`, and it turned the room cache and the contact test on and off the same way. The core has neither. **The test makes the mutants from the core's text instead.** Each mutant is one string replaced, written to a temporary file, imported, and run through the suite, which must throw. Each mutant's text must occur exactly once in actor-core.js, so a refactor that moves the code fails the test loudly rather than quietly retiring a mutant.
- **Each actor has its own box.** You chose specimens of R = 3 to 11 (Q2, Q3), so one size per population no longer holds. The pushes follow: two actors push apart when their boxes, each grown by `sep/2`, overlap. The grid's cells are a power of two no smaller than the widest reach, `maxSize + sep`, so a neighbour is still never more than one cell away.
- **The wander eases toward a goal.** The sketch kicked each velocity at random every tick, which would buzz on screen. Now each flier has a goal velocity from a hash, for 64 to 191 ticks (1 to 3 s), and closes 1/8 of the gap each tick, so it flies in curves (Q2's "smooth"). When a sweep cuts a move short, it bounces at half speed. If its goal was what drove it into the wall, it picks a new goal next tick. That's the actor's own state, decided from its own move, so order still can't matter.
- **The leash (Q8).** On each axis where an actor's centre is more than `radius` voxels from `leash.at`, it gets a pull of one unit a tick per `2^shift` of overshoot, up to `max`. The leash is a box, not a ball, so it stays integer. `leash.at` is the eye's last position, the same for every actor in a tick. Within the box there's no pull, only the wander.
- **Slots can be dead.** A slot that's dead doesn't tick, push or get pushed. That's how a spawn with nowhere to go ends, and it's how the viewer can change N without rebuilding the arrays.
- **A new world drops the rooms.** The population keeps the world object its rooms came from, and a tick handed a different world clears them first. After an edit, the page makes a new `dagWorld` for the log's root (the aim's rule, actors.md §8), and that's enough. The test's `stale` mutant keeps the first world's rooms, and the edit test catches it on the fourth tick: a block placed in a room.

### Traps

- **`store.child(FULL, o)` is `undefined`.** FULL has no children. The sketch's `boxHits` asked for them anyway whenever a FULL node straddled the box. It got `undefined`, which isn't EMPTY either, so the walk went on treating it as solid and the answer came out right by accident. The core answers FULL before asking.
- **At D = 22, twice a centre passes 2³¹.** The grid works in doubled centres (`2p + size·256`), so that an odd size still has an integer centre. `>>` on those wraps negative at the far edge of a D = 22 world, so the cell is a division. The grid test has a case there.
- **Cells past D = 17.** The grid's key is exact (the sketch's XOR key once doubled a push), and an exact key needs base³ < 2⁵³. So past D = 17 the cells grow to at least 2^(D−17) voxels. Bigger cells only hand `pushOf` more candidates to reject. The test holds it to the brute force at D = 20 and 22.
- **Two mutants were harmless until the test got faster fliers and smaller boxes:**
  - **`dest`** ("test only where the move ends") survived the first version of the suite. A flier at 1.5 voxels a tick never moves farther than its own box is wide (3 or more). The swept box is then exactly the union of where the box starts and where it ends, and the start was already clear. So for slow fliers the mutant is right, and it took a flight at 16 voxels a tick to catch it. The sketch caught it only through a walker's drop from the sky. A flier fast enough to keep up with the camera would hit it for real, so the fast flight stays in the suite.
  - **`cells`** (cells smaller than the reach) survived too. With the largest boxes (11, so a reach of 13), 2^shift rounds up to 16 either way. A case with boxes of 3 to 6 catches it.

### The test

About 25 s. Section by section:

| test | what it holds | time |
|---|---|---:|
| moves | on kit, caves, hills and clay with ground at D = 8: the probe against the dense grid on 3,000 random boxes in and out of the world. 80 fliers for 200 ticks, every move replayed: the swept box was clear, a short move would have hit with 1/256 more, the box at rest is clear, and every room is an aligned empty cube holding its actor. Then a fast flight, and the same bytes five ways: in order, shuffled every tick, rooms off, the dense grid as the probe, and the brute force's pushes | 2.6 s |
| grid | pushes = brute force: 1,500 crowded actors at D = 8 (two size ranges), 800 at D = 20 across the middle planes, 800 at D = 22, and 400 at D = 22's far edge, with dead slots | 0.1 s |
| edits | clay and ground: every 4 ticks, up to six blocks of side 2 or 4 where actors are heading, never over one. Each batch is a new world, and the dense twin is filled by hand. The same checks as moves, with rooms on and off giving the same bytes | 9 s |
| spawn | clear, within reach, and dead when the only place is underground | 0.02 s |
| leash | 100 fliers spawned 500 voxels from a point in an empty D = 10 world come within reach in 900 ticks (≥ 95). Unleashed, at most 5 do | 0.3 s |
| fast forward | `advanceFliers(150)` gives the bytes of 150 ticks | 0.06 s |
| mutants | 13, each caught | 11 s |

The mutants, and what caught each one:

| mutant | caught by |
|---|---|
| hi: cover one voxel too many | kit: stopped short |
| top: the bisection keeps the hit | kit: moved through rock |
| contact: assume two clear | kit: moved through rock |
| dest: test only where it ends | caves, fast flight: moved through rock |
| order: read this tick's positions | kit: shuffled changed the bytes |
| room: ignore z | kit: a room doesn't hold its actor |
| straddle: never on x | kit: a room doesn't hold its actor |
| stale: keep the first world's rooms | edits: a room isn't empty |
| edge: one voxel past the world | kit: the probe disagrees with the dense grid |
| grid: own cell only | kit: the brute force's pushes changed the bytes |
| cells: smaller than the reach | grid: push ≠ brute force |
| spawn: in rock | kit: moved through rock at t = 0 |
| leash: pushes away | leash: none came |

### Not done, and open

- **What the core costs, roughly.** I timed it once, with a throwaway script that isn't committed. On one thread of the M2 Max: fliers with boxes of 3 to 11, leashed (radius 96) to a point in the air, 300 ticks after 60 to settle:

  | world | N = 100, rooms on | rooms off | µs an actor | probes an actor | N = 1,000, rooms on |
  |---|---:|---:|---:|---:|---:|
  | kit D=14 | 0.37 ms | 0.62 ms | 3.7 | 0.62 | 4.3 ms |
  | caves D=12 | 0.17 ms | 0.36 ms | 1.7 | 0.21 | 2.1 ms |
  | clay+ground D=20 | 0.52 ms | 1.08 ms | 5.2 | 0.66 | 6.6 ms |

  That's below the sketch's 6–10 µs with rooms (actors.md §5). The easing wander leaves rooms less often than the sketch's random kicks did, so a flier asks the world less than once a tick. **The worst case I found** was the leash point inside the clay ball, which had every flier pressed against rock: 16 µs an actor and 2.5 probes, with rooms no help (1.6 ms for 100). Either way, Q8's hundred fliers are well under a millisecond on the main thread when they're in the open.
- **A block placed over an actor.** An edit can put rock where an actor's box is (`restHits` says so). Then every sweep hits, and it can't move again. My suggestion is that edit mode refuse such a block, as it refuses one that would enclose the eye (`enclosesEye`). The other way is to respawn the actor nearby. The test places no block over an actor, and says so.
- **The sizes come in voxels, not from a specimen yet.** Step 3 (bodies) turns a specimen's occupancy into its box, padded into a 16³ node for `transform`. R = 3 and 4 still need a check against specimen-core (actors.md §10, Q2).

## Step 2: fliers in the stream viewer (2026-11-07)

`?actors=N`, or the **actors** control in the panel (none, 10, 100, 300, 1,000), puts N fliers in whatever world is open. They're ticked on the main thread by actor-core.js and drawn as boxes, one instance each. Bodies are step 3. The panel's **fast forward 10 s** button runs 600 ticks at once (Q6). With no actors, nothing about the frame changes.

![fliers by the clay block](images/actors-clay.png)
![fliers in the kit, D = 12](images/actors-kit.png)
![fliers in the caves, D = 10](images/actors-caves.png)

*(`node test/browser/actor-shots.mjs`; SwiftShader, so the frame rates in the corner mean nothing.)*

### How it's wired

- **Ticks are fixed, 60 a second**, whatever the display's rate. A long frame runs up to four ticks to catch up, and the rest is dropped, so a tab coming back doesn't fast-forward through the minutes it was hidden. Each flier is drawn between its last tick and this one (`old` and `pos`, which the core keeps anyway), so it moves as smoothly as the display refreshes, not in 60 Hz steps.
- **The world is the log's root**, as the aim's is in edit mode. A new root makes a new `dagWorld`, which drops the old rooms.
- **The leash** pulls each flier toward the eye once it's more than 48 voxels off on any axis, up to a voxel a tick. **The regather** (`regather`, new in the core) runs twice a second: anything more than 16 × 48 voxels away is spawned again near the eye, and a dead slot gets another try. So it acts after a jump, such as a link with `?eye` or a new world, or when you outfly them (shift is ×8), and otherwise they live where they've flown to.
- **Sizes and colours** come from hashes of the slot: a cube of R = 3 to 11 a side (Q3), and a colour.
- **The draw** is one instanced call of 36 vertices into the raster target. It comes after the occlusion queries and before the ray pass:
  - after the queries, so a flier can't hide a chunk from them, and the queries' answers stay what they were;
  - before the ray pass, so the ray march stops at a flier like any raster surface: a flier hides ray content behind it, and ray content in front of it draws over it.

  The shading is `shadeOut`, the same as the world's, so the fog and light match.

### Two problems on the way, and what holds them now

- **The near plane cut the first fliers.** The viewer sets the near plane at half the clearance, the distance to the nearest voxel, up to 64. In open air near the clay block that was about 26 voxels. A flier 20 voxels from the eye was sliced by it, and showed as a box with a wedge missing, the clay behind showing through. It happened in raster only and in ray only alike, which pointed at the draw rather than the ray pass. Now the clearance includes the nearest flier's box (`actorClearance`), and with no actors the line computes exactly what it did before. The selftest's `near` check would have caught it: one flier, a cube of 4 centred 8 voxels ahead, must be what the centre pixel shows, at the distance where the eye's ray enters it (8 − 2 / max |f|). With the fix taken out, that pixel shows nothing, and the test fails.
- **No fliers in a world opened from outside.** Rows, the lattice and the kit open with the eye outside the world, and every place `spawnNear` drew was off the world's edge, so all 100 slots stayed dead. Now a spawn's centre counts from the world's nearest voxel to it (`inside`), and so does the regather's. Otherwise, with the eye far outside, every flier would count as far, and they'd be respawned at the edge twice a second. They wait at the edge facing you and follow you in. Two new mutants, one for spawning and one for the regather, are both caught.

### The test

`actorSelftest()`, driven by `stream.test.js` ("actors: …"), on clay at D = 12 with the wireframe test's view, holds the frame loop while it runs, so nothing moves between steps:

| check | what it holds |
|---|---|
| frame | in raster only and in ray only: the frame drawn after 100 fliers come and go is, byte for byte, the frame drawn before any existed. The pass leaves nothing behind. |
| drawn | with them, the frame differs and some are in view (14 of 100) |
| ticks | over 60 ticks, no flier's box at rest is in rock, checked against the world it moved in, which is the log's root |
| leash | after a 10 s fast forward, 100 of 100 are within reach of the eye |
| twin | a population ticked by the core alone, beside the page's, with the same seed and eye, gives the page's bytes |
| near | as above |

Then `?actors=100` from a link must boot, tick, and show 100 in the control and the link. About 15 s.

Two mutants of the page:
- Leaving the population in place when set to none is caught: the "before" frame already holds them, so the frame "with" them doesn't differ.
- Leaving culling off after the pass is harmless, because every frame sets it again before drawing chunks.

### What it costs

The HUD's actors line shows the tick's time and probes. Under SwiftShader on the M2 Max, 100 fliers took **0.15 ms a tick on clay, 0.2–0.45 on the kit, 0.74 in the caves** (3.1 probes an actor there, where the fliers keep meeting walls). That's in line with step 1's Node numbers. The draw is one call of 100 instances, too small to show in the GPU timer.

### Not done, and open

- **Bodies (step 3).** These are boxes of the specimens' size, with no specimen in them yet. *Done in step 3.*
- **A block placed over a flier** still traps it (step 1's open question). In practice the leash makes it rare, and the regather doesn't free it, because it isn't far. *Done in step 3: it's spawned again nearby.*
- **Fliers don't avoid the eye.** You can fly through them; they're drawn, not felt. The player as an actor (Q9) is its own step.
- **No real-GPU numbers yet.** `?actors=1000` on your Mac would show what the main thread can take before the worker of step 5 is needed.

## Step 3: bodies, and trapped fliers (2026-11-07)

You asked for two things: "if a block is placed over a flier (or a flier is somehow completely surrounded or inside the boundary) it should respawn nearby", and step 3. Both are built. Fliers are now little block-showroom specimens, turned. A flier an edit traps is spawned again nearby on its next tick.

![fliers with bodies by the clay block](images/actors-bodies-clay.png)
![fliers with bodies in the kit, D = 12](images/actors-bodies-kit.png)
![fliers with bodies in the caves, D = 10](images/actors-bodies-caves.png)

*(`node test/browser/actor-shots.mjs`; SwiftShader, so the frame rates in the corner mean nothing.)* In the caves at D = 10 a tunnel is a few bodies wide, and the leash keeps all 100 within 48 voxels of you, so they crowd round the eye. In a cave world the leash's radius may want to follow the clearance rather than stay fixed.

### Trapped fliers

[actor-core.js](../actor-core.js) has the rule, and the page only calls it. A flier is **trapped** in one of two ways:

| way | what it means | what finds it |
|---|---|---|
| **rock** | its box at rest is in something solid: a block placed over it | `restHits`, one probe |
| **sealed** | the air it's in is closed. A flood of air from its box, through voxels sharing a face, never reaches the outer layer of its box grown by `reach` voxels (32 in the viewer) | `sealedAt` |

- **"Sealed" is read literally as "completely surrounded".** A room with a hole of one voxel isn't sealed, even if the flier can't fit through the hole. A closed room bigger than about 2 × reach (64 voxels) across isn't a trap either: it's somewhere to live, and the flood would cost too much to prove it closed.
- **Only an edit can trap a flier.** A tick never moves a box into rock, and every spawn now checks both ways (`spawnNear`'s new `trap` argument). So the check runs when the world changes, not every tick.
- **`rescue(world, A, params, { changed })`** spawns each trapped flier again. It tries within reach + its size of where it was, then twice and four times that, never into rock or a sealed pocket. If there's nowhere, the slot dies, and the regather tries again near the eye. It's per actor, from its own state, with the clock in the seed, so it's order-free like a tick.
- **`diffBox(store, a, b, D)`** is what an edit changed: the bounding box of every voxel where two roots differ. Hash-consing makes it cheap. Equal subtrees have equal ids, so the walk only goes down where they differ: the path to the block, and the block. Undo and redo are the same question. `rescue` skips every flier whose grown box doesn't touch it, since nothing that could trap it changed.
- **The page:** when `actorWorld()` sees a new root on the same store, it takes the diff and rescues. The HUD's actors line counts rescues and shows the last one's time.

**The flood is the slow part, so two exact shortcuts come first.** The whole grown box is empty (one probe). Or one of the six slabs from the box's faces straight out to the grown box's edge is empty (one probe each). Only a flier walled in on every side pays for a dense grid of the grown box and a breadth-first search over its air. I measured what the check costs on spawns, since every spawn now pays it. These are random spawns at R = 3 to 11 on one thread of the M2 Max:

| world | spawns | sealed | mean | worst |
|---|---:|---:|---:|---:|
| kit D=14 | 400 | 0 | 0.03 ms | 8 ms |
| caves D=12 | 214 | 0 | 0.9 ms | 20 ms |
| clay D=20 | 392 | 0 | 0.01 ms | 0.0 ms |

None of the 1,006 spawns landed sealed. The kit's millions of sealed pockets (computedags.md) are smaller than a flier. In the caves the shortcuts often fail in tunnels, so the flood runs: 100 spawns there cost about 90 ms when a world loads.

### Bodies

[body-core.js](../body-core.js) is new, pure, and decides everything about a body:

- **The library.** Body k has R = 3 + k % 9, so each R gets its share. It's the first recipe in its own run of the sampler that makes a **good body**: one that fills its R on every axis and is one piece, counting voxels that share a corner. There are 64 bodies, built lazily and the same for every world and seed. The seed picks which bodies the actors get, not what the bodies are, like the kit's ornament library.
- **Why the filter.** Most specimens make poor creatures at this size. On 400 recipes at each R:

  | R | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 |
  |---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
  | fill R on every axis | 137 | 82 | 115 | 105 | 122 | 119 | 152 | 126 | 160 |
  | one piece | 328 | 299 | 251 | 263 | 236 | 235 | 199 | 220 | 219 |
  | both (kept) | 106 | 31 | 43 | 57 | 55 | 46 | 48 | 60 | 74 |

  Without it, R = 3 specimens have a median of 3 voxels, and some at R = 4 are empty. With it, a body's box is R³ in every turn, so "a specimen of R" means what it says.
- **R = 3 and 4** (step 1's open check): specimen-core builds them with stacks [3] and [2, 2]. They pass the filter at 26% and 8%, so each body at those R takes about 4 and 13 tries of 0.1 ms.
- **The turn** is one of the 24 rotations (scatter-core's `PROPER`), fixed at spawn from a hash of the slot. `turnMap(e, R)` is the map on points of the R³ box that `rotateOcc` applies to voxels, and the test holds the two together. The actor's box is the turned body's tight box (`turnedBox`).
- **The draw.** Each body is padded into a 16³ world and expanded once at lod 0 by `expandChunk`, about 0.06 ms. The records and their attribute words go in one buffer, like a chunk's. The vertex shader turns each cube, and its normal, about the body's box (`uTurn`, `uShift`), so **one buffer holds all 24 turns**. Each actor in the frustum is one draw call. All 64 bodies take 90 ms to build, at 6 to 656 voxels and 6 to 576 cubes each.
- **The colour** is the scatter world's gamut in the body's own frame, lifted off black, so a body keeps its colours as it turns.
- **Collision is still the box's** (actors.md §6). For library bodies the box is R³, which is what step 2 already used. No question needs the body's voxels yet.
- **Turns don't change in flight.** A flier that turned to face where it's going would change its box. That needs a check that the new box fits, and a decision about how a turn is eased on screen (your "smooth movement", Q2). That's a behaviour, so it belongs to step 4.

### The tests

**Node:**
- **[test/body-core.test.js](../test/body-core.test.js)** (~0.2 s):
  - the library: each body fills its R and is one piece, by a flood of the test's own, and is its recipe's specimen;
  - the turns: `turnMap` against `rotateOcc` on six bodies in all 24 turns; the 24 are rotations and all different; the turned box is tight; a lopsided body takes all six axis orders;
  - the draw: on all 64 bodies and two made by hand, every record is a voxel with an empty neighbour, its mask is exactly its open faces, its word is the voxel's colour, and no shown voxel lacks a record;
  - an actor's body is a function of (seed, slot).
- **The trap suite in [test/actor-core.test.js](../test/actor-core.test.js)** (~1 s):
  - `sealedAt` against a plain flood that asks the dense twin one voxel at a time, on 160 air boxes in each of the four worlds, through both the DAG and the dense twin;
  - hollow shells at every gap from 0 to reach + 1: sealed exactly while the gap is under reach, and a hole in any one of the six faces opens them;
  - rescue after two edits, each told only its own change: the flier sealed in by the last voxel of a shell, an edit away from its box; one under a block; one in the open, which isn't moved;
  - spawns never land sealed;
  - `diffBox` against a dense diff after 80 random breaks and places on hills at D = 6.
- **The edit suite** now puts every fourth block on an actor, and rescues after each batch with the changed box alone. The replay still holds every box at rest clear of the twin's rock, and no rescued actor may land sealed.
- **Six new mutants**, all caught. That makes 22:

  | mutant | caught by |
  |---|---|
  | slab: stops a voxel short | a shell at gap 5: called open |
  | flood: never along z | a shell with a hole: called sealed |
  | sealed: rock only | trapped() is wrong after the edits |
  | diff: air to rock is no change | diffBox ≠ the dense diff |
  | changed: forgets the reach | the sealed flier isn't rescued |
  | spawn: into a sealed pocket | a spawn lands sealed |

**A trap in the mutation test itself.** Each mutant was written to a temporary file named after its name up to the colon. `spawn: in rock` and the new `spawn: into a sealed pocket` both became `spawn.mjs`, and Node's import cache handed the second the first one's module. So the second "was caught" by the first one's bug. The two `regather:` mutants of step 2 had shared a file the same way. Run separately, the second regather mutant is genuinely caught, with the same message. Files are now numbered. The sealed-spawn mutant then really survived: its test spawned in a radius where almost every first try landed outside the shell. The test now spawns inside a shell with a reach that seals all of it, so every slot must stay dead.

**In the browser**, `actorSelftest()` gains two checks (stream.test.js, "actors"):
- **turns:** a lopsided body (arms of 4, 3 and 2 voxels from one corner, so no turn looks like another) in each of the 24 turns, 12 voxels ahead. Every pixel's distance is checked against a CPU ray cast of `rotateOcc` at the actor's box. A pixel the cast hits must show its distance. One it misses must show the frame without the actor, byte for byte. **0 bad pixels in 21,857 covered.** 36 differ only on the cast's own silhouette, where the pixel centre grazes an edge.
- **trapped:** a block of 16 over one flier, and another sealed in by the 26 blocks of 16 round its cell, all through the edit log and `setRoot`, as clicks would. After the next tick both are alive and clear, and the sealed one has left its room. Then every block is undone.
- **The near check's flier** now has a solid cube of 4 as its body, so the centre pixel still meets its face.

Two mutants of the page, each caught: the turn handed to GL untransposed (the turns check) and no rescue on a new root ("only 0 rescued").

### Not done, and open

- **Turning in flight**, and easing it on screen (Q2). See above: it's step 4's.
- **One draw an actor.** 100 actors is 100 small draws. At 1,000 that may be the cost to watch. Instancing per body, with each actor's turn and place read from a texture, would make it one draw per body. No real-GPU numbers yet.
- **Rooms bigger than 2 × reach aren't traps.** A hollow house of 100 voxels built round a flier keeps it, pressed against the wall nearest you. Raising reach costs cubically, and only when the shortcuts fail.
- **Bodies don't collide as bodies** (§6's voxel test isn't wired in). For library bodies the box is the whole R³, so a flier can't slip a thin arm through a gap its box doesn't fit.

## Step 3b: personal space (2026-11-07)

Asked for: *"let the actors stay at a comfortable distance away from our view origin (like a force field pushing them or something). They want to be near the player but not overlap."*

The leash already did "near": a pull toward the eye past LEASH = 48 voxels, and nothing inside that. Now there's an inner edge too. Inside `leash.inner` voxels of the eye a flier is pushed away, so the leash's box becomes a shell: pulled in past 48, pushed out inside 16, free to wander in between. The viewer's constant is `SPACE = 16`.

### How it works (`spaceOf`, actor-core.js)

- **The distance** is from the eye (a point) to the actor's box. It is the largest gap on any axis, so it's a box like the leash, and integer (`gapTo`, in doubled fixed point like the grid's centres). A body's face is what has to keep away, not its centre: a body of 11 at 16 from the eye is as far off as one of 3.
- **The strength** grows by one unit a tick per 2^`innerShift` (1/256 voxel) of depth inside the space, up to `innerMax`. The viewer uses shift 2 and a cap of 192, so the cap is reached 3 voxels in.
- **The direction** is the eye-to-centre offset, scaled so its longest axis gets the whole push. A flier dead ahead backs straight off. A per-axis sign, like the leash's, would have sent it off at 45° whenever it was a fraction of a voxel off-axis (the `a sign per axis` mutant). An eye exactly on a centre pushes up.
- **It's a force, not a goal.** It's added to the velocity like the neighbours' pushes. The velocity eases toward its goal by an eighth a tick, so a goal takes about eight ticks to act, and an eye flying at a flier gets there first. A force held for a tick moves the balance by 2^ease = 8 times itself.
- **It's order-free**: it reads only the eye (the same for everyone in a tick) and the actor's own position.

**Spawns keep out of it**: `spawnNear` takes the leash as `away`, and so do `regather` and `rescue` (from `params.leash`). Only the first half of the tries refuse a place inside the space. In a tunnel narrower than the space, every place is inside it, and a dead slot is worse than a flier pushed out in a fifth of a second. Without this, about 7% of a fresh population (the space's share of the spawn box) would appear in the camera and be shoved out.

### Tuning (a scratch sim, empty world, 100 fliers)

The eye charges the nearest flier, re-aimed every half second, for 20 s. Overlaps are actor-ticks with the eye inside a box:

| inner | shift, max | 20 vox/s | 60 vox/s | 120 vox/s |
|---|---|---|---|---|
| none | — | 78 overlaps, min gap −1.7 | 111, −5.0 | 108, −4.2 |
| 12 | 4, 48 | 0, 8.9 | 0, 8.4 | 4, −0.8 |
| 12 | 2, 192 | 0, 10.8 | 0, 10.0 | 0, 4.6 |
| 16 | 3, 96 | 0, 13.9 | 0, 12.0 | 0, 4.4 |
| **16** | **2, 192** | **0, 14.7** | **0, 14.2** | **0, 8.1** |

120 voxels a second is faster than a flier's top speed (vmax, 90). With the eye still, the chosen setting let a flier inside 15 voxels for 3 actor-ticks in 13 s.

**Does a stiff field make them shudder?** Counting turns (the sign of velocity · offset changing) for fliers within 24 voxels of a still eye: 0.95 a second with no space, about 1.5 with each of the stiff settings. They bounce off it and turn away. There's no fast buzz, which would be tens a second.

### The tests

- `spaceSuite` (`test/actor-core.test.js`): a still eye with 100 fliers born outside the space, never closer than 8 in 600 ticks, and at least 95 still near. An eye charging at 2 voxels a tick overlaps 0 times, and at least 20 times without the space, so the test can tell. A flier dead ahead backs straight off, an eye on the centre pushes up, and one far off isn't pushed. With every place inside the space, a spawn still succeeds.
- The dense-replay flights now run with a small space (inner 6), so it goes through the rock replay, the shuffles, the rooms and the brute-force pushes too.
- **Four new mutants**, all caught (26 in all):

  | mutant | caught by |
  |---|---|
  | space: pulls in | a flier at −4.5 from a still eye |
  | space: a sign per axis | dead ahead pushed (192, 192, −192) |
  | space: spawn inside it | actor 9 spawned at gap 10.6 |
  | space: never spawn in a tunnel | the spawn with nowhere outside it fails |

- `actorSelftest()` passes unchanged in the browser: its twin spawns and regathers with the same leash, and the bytes agree. Its own placed fliers (the near check at 8, the turns at 12) are placed by hand and drawn without a tick, so the space never moves them.

### Open

- **The numbers are a sim's, not an eye's.** 16 voxels and the stiffness want a try on screen. Both are one constant in the viewer (`SPACE`, and `innerShift` / `innerMax` in `actorLeash`).
- **Against a wall** a flier can be pinned between the rock and an eye flying at it. It bounces a little, and the eye can reach it. The near plane (`actorClearance`) still keeps it drawn.
- **Edit mode's aim** doesn't know about fliers. A block placed where one hovers traps it and rescue moves it, as before.

## Step 4: explorers, vehicles, and actors across worlds (2026-11-19)

You asked: *"Let's make actors be able to move between worlds and have a couple new kinds of actor behaviors, I'm thinking explorers that follow the edges of the world they are in, and vehicles. The shapes of these can continue to be based on specimen like the actors are now, just the behavior changes."*

I asked two things back, and your answers decided them:
- **"The edges of the world" means surfaces.** An explorer crawls along any solid face (floor, wall or ceiling), turns at corners and goes over edges, like an ant. The other readings were the border of the world's tile, or the rims of roofs and cliffs.
- **Vehicles drive on the ground**, under gravity, steering by a heading. Not aircraft, and not both.

So there are three kinds now: the flier, the explorer and the vehicle. All of them have the same bodies, and the panel's **kinds** control (`?kinds=fliers|explorers|vehicles|mixed`) picks which one each slot is. "Mixed" gives a third of each: slot i is kind i % 3. They also live in universes now. In the nine-tile demo and in the endless lattice, a flier flies, an explorer crawls and a vehicle drives from one world onto the next, with nothing at the border.

![explorers on the caves' walls and ceiling, D = 10](images/actors-kinds-explorers-caves.png)
![vehicles on one of the city's streets, D = 9](images/actors-kinds-vehicles-city.png)
![vehicles crossing from the demo universe's flat ground onto city:1's road](images/actors-kinds-vehicles-universe.png)

*(`node test/browser/actor-shots.mjs`, headless Chrome on the GPU. The leash keeps every one within 48 voxels of the eye, so they crowd the camera.)*

### The explorer (actor-core's `explorerStep`)

A voxel world is unusually good for this (actors.md §2's "climber"), because every face is axis-aligned. The face an explorer holds is one of six directions, `down`. The way it crawls is another, `heading`, at right angles to it. Each tick:

| step | what happens |
|---|---|
| crawl | `crawl` (¼ voxel, 15 a second) along its heading, swept like any move |
| a wall | if the crawl is cut short, what's ahead is a surface too. Three ticks in four (by hash) it **climbs**: down becomes the heading, and the heading points away from the old face. Otherwise it turns to run along the wall's foot |
| press | otherwise it presses a voxel toward its face. If the press is cut short, that's contact: it **HOLDs** |
| an edge | a press that goes the whole way found nothing under it: it went over an edge. So it **ROUNDs** it: the face it was crawling away from becomes its face, and the way on is its old face's direction. Next tick it crawls round and presses back onto the far side |
| lost | a ROUND whose press finds nothing again **FALLs**, 1½ voxels a tick straight down, until it lands on its feet |

It goes up walls, over roofs, along ceilings upside down, and down the far side. In a universe, the surface carries on into the next world wherever two worlds meet.

**HOLD means contact, exactly**: the last move toward its face was cut short, so 1/256 voxel more would hit. The test holds every HOLD to that on a dense twin. Pushes from neighbours act before the crawl, and only along the face, never into it or off it, so the promise survives them.

**The eye**: past the leash's box, it crawls toward the eye along whichever axis of its face is farthest over. Inside the personal space it crawls away. So it climbs whatever is between it and you. It can't fly, so when you outrun it, the regather fetches it, as it does a flier.

### The vehicle (`vehicleStep`)

| step | what happens |
|---|---|
| steer | each epoch (1.5–5 s) its goal is a heading within three steps of the current one (a hash), so it drives in long, gentle curves. Past the leash on x or z, the goal is the heading toward the eye. Inside the personal space, it's the heading away. It turns one step of 22.5° toward the goal every 4 ticks, the short way round |
| speed | eases toward `cruise` (½ voxel a tick, 30 a second) by `accel`; half that in a sharp turn |
| gravity | swept. A fall cut short lands it |
| drive | its heading × its speed, x then z, swept. A move cut short on the ground tries a **step**: one voxel up, if that's clear and it can go on from up there, as the walker climbs a stair. After driving it **snaps down** up to a voxel, so it rolls down stairs instead of hopping off them |
| blocked | it **backs off**: speed reversed at half, a goal about the opposite way, and 90 ticks of ignoring the eye (`calm`). Without the calm, the leash would steer it straight back into the wall. The result looks like a three-point turn |

**The 16 headings are integers written out** (cos and sin × 256, rounded), never `Math.cos` in a tick. That's the dungeon's "integers only" rule, so a future GPU tick can match a JS one word for word. **On the ground means contact, exactly**, as an explorer's HOLD does, and the test holds it the same way.

### Spawning a ground kind

The first browser run caught this. The actors' test world is a floating block (`clay=12,64,block,0`), and explorers and vehicles spawned in the air above it were still falling after 120 ticks: the block is 2,000 voxels above the world's floor. So for the first three quarters of its tries, a ground kind only takes a place with something within `SPAWN_DROP` = 64 voxels below it (one probe: the box swept down). The last quarter take anywhere clear, so a world with nothing near the eye still gets its actors, falling. Fliers never ask. The regather and the rescue spawn through the same rule. Over the block, 96 of 100 explorers were on a surface within two seconds. Vehicles reached at most 63 of 100 on the ground at once, because they keep driving off the edge, which is what they should do there.

### The pose (body-core's `poseOf`)

The bodies are the same specimens (you asked to keep them). Only the behaviour changes, plus the pose it's drawn in:
- an explorer is drawn with its feet (−y) on its face and its front (+x) the way it crawls;
- a vehicle is drawn upright, facing its heading;
- a flier keeps its slot's turn alone.

The pose is a rotation of the body's box about its centre, on top of the slot's turn. Library bodies fill their R on every axis, so the box is a cube, and every quarter turn keeps it the same box. Collision is still the box's. Between quarters (a vehicle's 22.5° headings, and the easing), a corner of a body can poke outside the box by at most (√2 − 1)·R/2: 2.3 voxels for R = 11.

The core turns at once, and the page eases the drawn pose toward it: a quaternion per slot, slerped with a time constant of 50 ms (`easePoses`). A new slot's first pose is taken at once, so a vehicle spawned facing west doesn't swing round from east. A fast forward takes every pose at once, too.

### Across worlds

- **The world is universeWorld** (universe-core, step 4 of the universe plan): the instances as children of an empty parent, each asked in its own world's frame. It's what the walker walks on, and it already answers `solid`, `room` and `fill`, which is everything actor-core asks. So the move needed no new collision code, only the page's wiring (`actorWorld`).
- **The endless lattice** swaps its universe under one W. The population lives as long as the lattice does. When the origin rolls, `shiftOrigin` moves the actors along with everything else: actor-core's new `shiftActors` moves positions, last tick's positions and rooms by whole voxels. Nothing an actor decides depends on where it is, only on what's round it, so a population shifted with its world ticks to the shifted bytes (the test).
- **A world landing** where a park was can put rock where an actor is. So when a new window has instances the last one hadn't (named by world and absolute corner, `instanceName`), the actors within that box are rescued, as after an edit (`universeChange`).
- **Where they are**: twice a second, the HUD's actors line counts the worlds that hold an actor, and how often one has crossed from one instance to another (`whereActors`). An actor is in the instance whose cube holds the middle of its box's floor. A move of 128 voxels or more between two looks is a regather or a rescue, so it doesn't count as a crossing. In the shot above, after 11 s: 2 worlds, 145 crossings.
- **Not a crossing in the shot, but true:** vehicles get stuck in the kit, a maze to anything on the ground (actors.md §7 found 20% of walkers stuck). The Node test leads its crowd across from the flat ground beside the kit, for that reason. The page's regather fetches anything you leave behind.

### What it costs

From a scratch sim (100 actors, boxes of 5, leashed to a point, ticks 300–1,200, one thread of the M2 Max):

| world | kind | on something | ms a tick | probes an actor |
|---|---|---:|---:|---:|
| kit D=10 | explorer | 98% (47% on walls, 9% on ceilings) | 1.00 | 3.2 |
| kit D=10 | vehicle | 97% | 1.70 | 6.6 |
| hills D=9 | explorer | 97% | 1.86 | 4.2 |
| hills D=9 | vehicle | 96% | 2.29 | 6.0 |
| clay+ground D=9 | explorer | 90% (56% walls, 18% ceilings) | 1.21 | 3.3 |
| clay+ground D=9 | vehicle | 99.6% | 1.21 | 4.2 |

The page's HUD read 1.3–1.6 ms a tick for 100 (caves, city, the universe) while other tests were running. **An explorer or a vehicle costs 10–20 µs a tick, two to four times a flier**, because both always touch something, so the room cache rarely saves a probe (a walker's lesson, actors.md §4). A vehicle asks 4–7 probes a tick: gravity, x, z and the snap down, plus bisections on contact. At 100 that's under 2 ms on the main thread, and 1,000 would want the actor worker (§9 step 5).

### The tests

**Node.** [test/actor-core.test.js](../test/actor-core.test.js) gains these, all stated without the core's rules:

| test | what it holds |
|---|---|
| kinds | a mixed crowd on the four D = 8 worlds: every move replayed on the dense twin (swept box clear, a short move would have hit with 1/256 more), every HOLD and every grounded tick touching, an explorer never crawling into its face, a vehicle turning one heading at a time on its own beat. The same bytes shuffled, with rooms off, on the dense probe and with the brute force's pushes |
| climb | an explorer climbs a pillar onto its top; holds a roof's underside (down = +y) in the corner it climbs into; and goes down a cliff's face, holding it, to the floor |
| step | a vehicle drives up a step of one, is stopped by a wall of two (never on top of it), and backs at least 8 voxels off it before the leash brings it back |
| leash | 60 explorers and 60 vehicles leashed to a point 300 voxels across flat ground come within reach (≥ 54), and unleashed, ≤ 3 do |
| shift | a population shifted with its world (a translated wrapper of the clay world) ticks 200 ticks to the shifted bytes, every array |
| ground spawn | over a shelf's edge, every explorer and vehicle spawns over the shelf; fliers over the void too |

**18 new mutants, all caught (44 in all)**: an explorer that never climbs, never rounds an edge, presses away, lands facing anywhere, steers away past the leash, or never lands; a vehicle that steps two, never steps, steps unlogged, never snaps down, turns every tick, turns the long way, has no gravity, doesn't back off, or steers away past the leash; a shift that forgets last tick or the rooms; a ground kind spawned anywhere.

**Two survivors on the way, and what catches them now:**
- **"no edge rounded"** survived the pillar. Without rounding, an explorer at the top of a wall falls, and falling lands it on the top anyway, because its press had already moved it a voxel over. Only going *down* tells them apart: rounding holds the cliff's face on the way down, and falling never does. Hence the cliff.
- **"no back-off"** would have survived the step test as first written, which only counted blocks. Now the test measures how far the vehicle backs off.

[test/body-core.test.js](../test/body-core.test.js): the explorer's 24 poses and the vehicle's 16 are rotations, sending the body's front and feet where DIR6 and HEADINGS say, a quarter heading is a quarter turn, and every pose and turn goes to a quaternion and back.

[test/universe-core.test.js](../test/universe-core.test.js), **actors across worlds**: the walk test's plane (the D = 8 kit and the D = 9 city on two cells, with flat ground) and a crowd of 60 of all three kinds, led by a leash from the flat ground into the city over 40 s. The oracle is the bake again: the same population ticked on universeWorld and on the instances baked into one DAG must be the same bytes every 50 ticks, and never in the bake's rock. The vehicles must reach the city.

**Browser.** `actorSelftest()` gains:
- **poses**: the lopsided body as an explorer in all 24 quarter-turn poses and as a vehicle at the four quarter headings, against `rotateOcc` of the turn the pose makes of the slot's. 0 bad pixels in 26,213 covered;
- **kinds**: explorers, vehicles and a mix in turn, over the block's top. 120 ticks with no box in rock, most of them on something, the frame they leave the same as the one before them byte for byte, the twin's bytes after a fast forward, the mix's kinds what the control says, and ≥ 80% drawn within a few degrees of their kind's pose;
- `?kinds=mixed` from a link.

`universeSelftest()` replaces "actors refused" with a crossing: a mixed crowd of 60 at the walk's corridor, the eye drifting from flat ground into city:1. No box in rock, the core's twin the page's bytes, 107 crossings in 2 worlds. `endlessSelftest()` rolls the origin under 60 actors (a cell's jump, then `endlessTick` with no tick between). Every actor's absolute place is unchanged, and so is last tick's; then 120 frames tick in the new window, never in rock.

**Page mutants**, each caught:
- `ACTOR_MUTANTS` (stream.test.js, 8): step 3's two, which were hand runs until now (a body turned untransposed; no rescue on a new root), plus a pose transposed, no pose drawn, the pose about the box's corner, the pose never eased, every slot a flier, a mix of two;
- the universe's: the universe walked by actors as a plain world, no crossings counted, the twin made of fliers;
- the endless lattice's: the actors not shifted.

One of them, "the universe as a plain world", is caught by a TypeError (a plain dagWorld over a universe's null store), not by a message: it fails the run, as a mutant must, but a crash isn't a reason. Its predecessor, "actors in a universe", was caught the same way (universe-log.md step 3).

### Open

- **Vehicles in the kit.** It's a maze to them, as to walkers. The regather fetches the stuck ones, but they don't find streets on their own. That's navigation (computedags.md §7), or a spawn rule that picks streets.
- **Vehicles on roofs.** A spawn takes the first floor under a place, so in the city some land on roofs and drive about up there, and off the edge. A rule that prefers the lowest floor, or the plane's height in a universe, would keep them on the streets.
- **The explorer's climbing is 3 in 4 by hash.** It climbs most walls it meets, so explorers spend about half their time on walls in the kit and the clay. Say if they should keep to floors more, or follow walls' feet more, which is closer to "following edges" in the rim sense.
- ~~**They crowd the eye.**~~ Done: see "More room" below (LEASH 96, SPACE 32).
- **The speeds are guesses**: an explorer at 15 voxels a second, a vehicle at 30. Both are constants in actor-core (`EXPLORER`, `VEHICLE`).
- **Bodies poke out of their box between quarters**, by up to 2.3 voxels at R = 11, mid-turn or at a vehicle's diagonal headings. Collision is still the box's.

## More room (2026-11-21)

Asked for: *"the actors are crowding the player's view too often. Let's make them stay within a few dozen chunks but don't crowd the player's view: stay about a half a chunk away on average."*

Read as two numbers in the viewer, with actor-core unchanged:

- **LEASH 48 → 96**: no pull inside a box of 192 voxels round the eye, 3 × 3 × 3 = 27 chunks of 64 ("a few dozen chunks"). The regather is still 16 × LEASH, so 1,536 voxels now, and spawns are within LEASH of the eye, so a fresh population is spread over the wider box too.
- **SPACE 16 → 32**: the push away from the eye starts half a chunk out, with the same stiffness (shift 2, cap 192: full strength 3 voxels inside it). Explorers and vehicles read the same leash (`steerAlong`, `steerTo`), so all three kinds keep the new distance.

What it does, by `node experiments/actor-room.mjs` (~20 s): clay's flat ground at D = 10, 100 actors of each kind, the eye 40 above the ground looking 0.3 down, still or flying along z at 30 voxels a second, sampled from 10 to 30 s. The distance is from the eye to an actor's centre. "In view" means within 0.6 rad of the view's direction.

| leash, space | kind | eye | mean | median | nearest | in view | in view, < 32 |
|---|---|---|---|---|---|---|---|
| 48, 16 | fliers | still | 59 | 61 | 17 | 6.8% | 0.6% |
| 48, 16 | fliers | flying | 77 | 76 | 37 | 0% | 0% |
| 48, 16 | explorers | still | 52 | 52 | 35 | 6.6% | 0% |
| 48, 16 | vehicles | still | 51 | 50 | 35 | 8.2% | 0% |
| **96, 32** | fliers | still | 105 | 107 | 34 | 4.2% | 0% |
| **96, 32** | fliers | flying | 135 | 135 | 65 | 0% | 0% |
| **96, 32** | explorers | still | 87 | 89 | 37 | 18.5% | 0% |
| **96, 32** | vehicles | still | 80 | 81 | 37 | 14.6% | 0% |

Reading it:

- **The wander leaves them at the leash's face, not spread through the box.** A goal is held for 64 to 191 ticks at up to half a voxel a tick, which is farther than the box is wide, so a flier runs to the edge and is held there by the pull. So the mean distance follows LEASH more than SPACE. "Half a chunk" is the nearest any of them comes, not where they usually are.
- **More ground kinds "in view" isn't crowding.** With a wider leash more of them are on the ground ahead, 80 to 90 voxels off, where the camera, looking down, sees them. None comes within 32 in view.
- **Flying, they trail behind.** The leash pulls from behind, so none is in the cone ahead. Explorers crawl at 15 voxels a second, slower than this eye, and fall back to the regather.

The page's tests read `LEASH` and `SPACE` by name: `actorSelftest`'s leash check counts fliers within LEASH + 24, and the twins regather with LEASH, so they hold the new numbers as they held the old.

### Open

- **"On average" isn't what a leash does.** If what you want is a population *usually* half a chunk off, rather than *never nearer* than that, it needs a preferred distance (a pull toward a shell, not a box with no pull inside), which actor-core doesn't have yet. With 100 of them on a shell of 32, though, the view would be fuller than it is now.
- **Both are one constant** in stream-viewer.html (`LEASH`, `SPACE`). 128 would be a box of 4³ = 64 chunks.

