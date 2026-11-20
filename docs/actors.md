# Actors: several living things in a DAG world

*A discussion starter, 2026-11-07. You chose living worlds over faster ones, with several actors from the start ("once you go > 1 then you can handle any N"), and said types could come later. This opens the types talk with a default to argue with, plus a sketch that measures what it would cost.*

*Since then: §9 steps 1 to 3 are built, following your answers in §10. That's [actor-core.js](../actor-core.js) with its oracle as a test, fliers in the stream viewer (`?actors=N`), and their bodies, specimens of R = 3 to 11 ([body-core.js](../body-core.js)). A flier an edit traps is spawned again nearby. What changed from the sketch is in [actors-log.md](actors-log.md).*

*And since 2026-11-19 (actors-log step 4): two more kinds, **explorers** that crawl along any surface and **vehicles** that drive on the ground (`?kinds=`), with the same bodies, and all three move between the worlds of a universe.*

*When this was written, nothing in the engine had changed. [experiments/actor-sketch.mjs](../experiments/actor-sketch.mjs) checks every move against a dense grid before it measures anything. Speculation is marked as such. §10 is questions.*

## The short version

- **An actor here is five things:** a body, a state, a way of moving, senses and a brain. A *type* is one choice of each (§2).
- **The default to argue with is a flier.** It has a 16³ voxel body, turns in 90° steps, and can wander, follow or flee. It has no gravity and doesn't dig (§3). The sketch found walkers cheap enough to come soon after, but they need floors.
- **Exact, order-free motion works.** I ran fliers and walkers on four worlds, and every move matched a dense grid: never through rock, never short of where it could have gone. Shuffling the update order gives the same bytes, and so does turning on a cache. All six deliberately broken versions (mutants) were caught.
- **A flier costs 2–14 µs a tick on one thread, and a walker 15–32 µs.** In half a frame of one worker that's about **600–1,500 fliers or 250–500 walkers** in a crowd. This is **3–8× below computedags.md's guess of 5,000.** That guess priced probes as point queries at 100 ns, and an exact swept box costs 3–6 µs. I've noted the correction there.
- **Bodies are cheap to draw and to turn.** A 16³ body is 200–2,216 cubes. That count is the same in all 24 turns, so each type needs one record buffer. Voxel-exact collision costs 3–10× a bounding box. Near a surface, the box says "hit" when the body doesn't only 0–8% of the time. So the box should do the moving, and the body should answer the rare question that needs it.
- **The worlds look different to an actor than to the eye:**
  - in the kit, **20% of walkers were stuck** after ten seconds;
  - **the caves' sea is solid** to the DAG, so 7% of walkers end up standing on water;
  - in the kit, a flier can see only **18%** of the air points 512 voxels away.
- **The first real design question is whether actors block each other.** Pushes between neighbours are a sum, so order can't matter. Hard blocking needs a rule (§8).

## 1. What's already settled

From your answers, and from [computedags.md](computedags.md) §7:

- **Several actors from the first commit, through one code path.** Each character is an actor. The player can be one too.
- **Collision needs no chunks.** Every worker holds every node, so an actor can walk a kilometre behind a hill with nothing of its surroundings resident.
- **Geometry is shared, everything else isn't.** A node stands in millions of places, so where an actor is, what it's seen, or what it's carrying lives in the actor's own arrays, not on nodes.
- **Fixed point, read last tick and write the next.** That gives an exact oracle, and a JS tick and a future WGSL tick could match byte for byte.
- **There's a slot to draw them in.** In `renderView`, after the occlusion queries ([stream-viewer.html:2519](../stream-viewer.html#L2519)) and before `markTraced` ([:2536](../stream-viewer.html#L2536)), anything drawn into the raster target composites with raster and ray alike. With no actors, every frame stays byte for byte what it is today.
- **A cut for actors.** Near ones tick every frame and far ones rarely. Not built.

## 2. What an actor is, here

| part | what it is | the choices | what it asks of the engine |
|---|---|---|---|
| **Body** | its shape | a box; a small DAG (a kit part, a specimen, something new); several DAGs jointed | a store of its own, `transform` for turns, `expandChunk` once per shape |
| **State** | where it is and what it's doing | int32 arrays: position, velocity, heading, mode, target, timers | nothing; it's the actor's own |
| **Motion** | how it moves | fly, walk, climb, swim, dig | box sweeps against the world (§4) |
| **Senses** | what it knows | touch (box probes), sight (`pick`), nearness to others (the grid), clearance (a distance field) | `pick` from edit-core; a distance field from [dagconvolutions.md](dagconvolutions.md) if wanted |
| **Brain** | what it wants next | wander, follow, flee, flock, seek a goal, routines | navigation, past a few actors (computedags.md §7's layers) |

A **type** is one choice in each row. Here are the motions, since that's where the costs differ:

| motion | rule | needs | worlds it suits |
|---|---|---|---|
| **flier** | velocity, drag, no gravity | 3 sweeps a tick | all of them |
| **walker** | gravity, step up, a heading | 3 sweeps, contact, a floor | kit streets, hills, clay ground, cave floors |
| **climber** | walks on any face, "down" is the face it holds | which face it's on: a probe on each side | the kit's walls, cave walls. *A voxel world suits this unusually well, because every face is axis-aligned* |
| **swimmer** | moves in water, floats | **to know what's water**: the DAG doesn't (§7) | the caves' sea and pools |
| **digger** | breaks or places as it goes | the edit transaction rethought (computedags.md §8) | anywhere; it's realtimecsg's work |
| **swarm member** | steering from neighbours | the grid; the GPU past ~10K | open air |

## 3. A default to argue with

- **Fliers first.** Your edit mode flies, so a flier lives in the same world as you do: no gravity, and every world works, including empty clay.
- **A voxel body, 16³, from the kit's parts or block-showroom's specimens.** A specimen already looks like a small creature, and there are thousands of them.
- **Turns in 90° steps.** Then the body stays a DAG node (`store.transform`, memoized), and it looks like the world it's in. Free rotation is easy to draw (a matrix) but breaks voxel-exact collision and the look (§6).
- **Three behaviours: wander, follow, flee**, with the player as the thing to follow or flee. That's enough to tell whether it feels alive.
- **Soft pushes between actors, no hard blocking yet** (§8).
- **No gravity, no digging.** Walkers next: the sketch says they're affordable (§5). Diggers wait for the editor to come back.

## 4. How the sketch moves things

This is the same rule for every type. It's exact, and update order doesn't matter.

- **Positions are int32 in 1/256 of a voxel.** A box's low corner is at `p`, and it covers voxels `p >> 8` to `(p + 256·s − 1) >> 8`. At D = 20, `2²⁰ · 256 = 2²⁸` fits in an int32. At D = 24 and beyond it doesn't, which is the same wall universekit.md §5.1 hits.
- **A move goes one axis at a time, and tests the box swept along the move**, not the box where it ends. Nothing goes through a wall however fast it's moving. The swept box only grows with the move's length, so the longest clear move is a bisection. Most moves are clear and take one probe.
- **Contact first:** before bisecting, test the shortest move (1/256). A walker standing on a floor asks to fall every tick, and this makes that one probe instead of eight. It cut walkers' cost by a fifth to a half, and the result is still exact.
- **A probe is compute-sketch's `boxHits`:** is anything solid in this box? It needs no counts, since EMPTY is the only id holding nothing. Outside the world counts as solid.
- **Order-free by construction.** Anything about *other* actors comes from last tick's positions. Every random choice is a hash of (seed, actor, tick, what) rather than a draw from a stream, since a stream would depend on the update order. The world doesn't change during a tick.
- **Neighbours come from a grid of 32-voxel cells.** Each actor pushes away from any other within 8 voxels, and the pushes add up. **The trap I hit:** I first keyed the grid with an XOR hash, and two of the 27 neighbouring cells could share a key. The same list was then visited twice and a push doubled. The oracle caught it, and the key is now exact.
- **The room cache:** each actor remembers the largest aligned EMPTY node around its box, and a swept box inside it is clear without asking the world. A room is a fact about the world, not the actor, so it's correct for any box, and it's found again only when the actor leaves it. It cut fliers' cost by 20–70%. It doesn't help walkers, which always touch the floor, so their rooms are tiny.

**The oracle** runs 120 fliers and 120 walkers for 200 ticks on kit, caves, hills and clay with ground, all at D = 8. Every logged move, including the walkers' first drop from the sky, is replayed against a dense grid of prefix sums. The swept box must be clear. A move cut short must have hit on 1/256 more. The box at rest must be clear. A shuffled update order, the room cache and the DAG all give the dense twin's bytes, and the grid's pushes match a brute force over 2,000 crowded fliers. Six mutants, all caught:

| mutant | caught by |
|---|---|
| cover one voxel too many | stopped short |
| bisection keeps the hit | moved through rock |
| test only where the move ends | moved through rock (a walker's drop through a roof) |
| read this tick's positions | shuffled order changed the bytes |
| the room skips the moving axis | moved through rock |
| the grid looks in its own cell only | push ≠ brute force |

## 5. What it costs

All on one thread of the M2 Max, with fliers of 4³ voxels moving up to 1.5 voxels a tick on each axis. The "8 ms" column is half a frame of one worker, at the 1,000-actor row:

| world | nodes | flier µs | with rooms | probes | walker µs | walker probes | fliers in 8 ms | walkers in 8 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| kit D=14 | 6,261 | 13.4 | 9.8 | 1.65 | 30.2 | 6.7 | 814 | 265 |
| caves D=12 | 1,764,273 | 9.2 | 6.3 | 1.21 | 27.7 | 5.6 | 1,280 | 289 |
| hills D=12 | 228,490 | 10.5 | 6.9 | 1.26 | 20.4 | 4.4 | 1,159 | 392 |
| clay+ground D=20 | 12,985 | 13.3 | 9.0 | 1.34 | 15.0 | 2.0 | 886 | 533 |

Walkers are 1,000 for 600 ticks, and the rooms column is the faster of on and off. Across N = 1 to 10,000, a flier with rooms costs 2.2–13.6 µs. It grows 1.5–1.9× from 10 to 10,000, mostly because a crowd pushes more of them out of their rooms. From N = 10 up, the grid is at most 4% of a tick.

Reading it:

- **A probe costs 3–6 µs, and the probes are the whole cost.** It's `boxHits` from the root: 12 to 20 levels, and up to 8 children at each level when the box straddles a node boundary. The world's size barely shows: caves at 1.8M nodes are faster than the kit at 6K.
- **So computedags.md's 5,000 actors was 3–8× too high.** It priced a flier at 16 point queries of 100 ns. A point query is right for a point, but an exact box sweep is a box.
- **Not tried, and each should help:**
  - start the walk at the box's enclosing node, not the root;
  - an iterative walk;
  - four workers (4×);
  - a clearance field ([dagconvolutions.md](dagconvolutions.md) §5: a distance is a better room than an aligned empty node, and a fixed-size per-node field costs 0.6–1 µs to read);
  - the cut for actors, with far ones ticking every tenth frame.
- **For "several", none of that matters.** 100 fliers are 1 ms a tick on the main thread, and 100 walkers 2–3 ms. A worker is needed somewhere in the hundreds.
- **Spawning a walker is one sweep from the sky,** a bisection over the world's height: 83–105 µs.

## 6. Bodies

**Exact collision.** A body is its own 16³ DAG in its own store, turned by `transform`. Overlap is a walk down the body, asking the world about each body node's box. An empty box ends that branch; a full body node over anything solid is a hit. That's voxel against voxel, and it agreed with a dense test on 2,304 placements (16 bodies × 24 turns, at D = 8 on the kit and the caves). On the real worlds there were 6,000 placements each, straddling a surface:

| world | box µs | body µs | per-voxel queries µs | box says hit, body doesn't |
|---|---:|---:|---:|---:|
| kit D=14 | 4.5–5.2 | 29–50 | 20–67 | 0–5% |
| caves D=12 | 3.9–4.1 | 15–20 | 11–37 | 0–8% |
| clay+ground D=20 | 5.5–6.2 | 26–30 | 11–39 | 0–4% |

- **The box is 3–10× cheaper and rarely wrong at a surface.** The bodies that fool it most are ornaments with gaps (ornament 0: 4–8%). Solid parts never do. So **the box moves the actor, and the body answers questions that need voxels**: "is my arm in the wall", "do I fit through this window", "where exactly did the shot hit".
- **The body walk beats querying each voxel only when the body is big.** Against the shell (2,368 voxels), the body walk is 1.5–2.5× faster. Against the post (576 voxels), querying each voxel wins. A body walk that starts at the enclosing node would change that.
- *Speculation:* a walk down both DAGs at once, body and world, would be the hash-consed way. The world's alignment differs from the body's, though, so each body node meets up to 8 world nodes.

**Drawing.** These are the records `expandChunk` makes for each body, once per type:

| body | voxels | cubes drawn | bytes |
|---|---:|---:|---:|
| beam | 256 | 200 | 800 |
| post | 576 | 352 | 1,408 |
| window | 576 | 508 | 2,032 |
| frame | 640 | 632 | 2,528 |
| ornaments 0–7 | 320–1,988 | 320–1,648 | 1.3–6.6 KB |
| block | 4,096 | 1,352 | 5,408 |
| shell | 2,368 | 2,216 | 8,864 |

- **The count is the same in all 24 turns,** so one buffer per type holds every turn. An actor is an instance: a position, a turn and a colour. The decode stays `GLSL_DECODE`'s, with a model transform added.
- 100 actors of 1,000 cubes each are 100K instances, a few chunks' worth. A solid chunk's boundary shell alone is about 23K.
- **Free rotation** would only change the draw, to a matrix instead of an Oh pose. Collision and the voxel look are what would get harder, so a body would keep its 90° turns and only its drawn pose would be smooth. *Speculation*, and a question (§10, Q2).

## 7. What the worlds look like to an actor

1,000 walkers (4×8×4 voxels, stepping up to 4 voxels), dropped from the sky at random columns and left for 600 ticks (10 s at 60 Hz):

| world | on a floor at the end | moved < 8 voxels in the last 2 s | median distance from where they landed | standing on the sea |
|---|---:|---:|---:|---:|
| kit D=14 | 79% | **20%** | 59 | |
| caves D=12 | 65% | 2% | 77 | **7%** |
| hills D=12 | 89% | 2% | 81 | |
| clay+ground D=20 | 100% | 2% | 82 | |

(The farthest a walker can get in 600 ticks is about 225 voxels, so the medians mean heading changes, not walls. "Not on a floor" is mostly mid-step down a slope, or mid-fall off an edge.)

- **The kit is a maze for walkers.** One in five is stuck in a corner, a courtyard or a pit within ten seconds. computedags.md also found 4.9 million sealed air pockets in it, at D = 12. Dropping from the sky lands a walker on whatever is highest in its column. So walkers in the kit need navigation (computedags.md §7), or a spawn rule that picks streets.
- **The caves' sea is solid.** The occupancy DAG holds rock, sea and pools alike, and only the colour field (`voxelKind`) tells water from rock. A swimmer, a walker that shouldn't walk on water, or anything that drinks needs **material in the world**: a second DAG for water, or a material in the reserved bits of Q13's attribute word, read at a point. It's a real gap, and the first time a decision about the world comes from an actor rather than the eye.
- **Sight costs about a probe.** From a flier's centre to a random air point, `pick` with `tMax` costs 6–9 µs a ray:

| world | visible within 64 | within 512 |
|---|---:|---:|
| kit D=14 | 57% | **18%** |
| caves D=12 | 99% | 83% |
| hills D=12 | 100% | 99% |
| clay+ground D=20 | 100% | 80% |

  The kit hides most things, which suits hide-and-seek or chases, and argues for sight with a range and a cone, not "everyone sees everyone".

## 8. Order, blocking, and the player

**Soft pushes are free of order. Hard blocking isn't.** If two actors want the same spot, who gets it? The ways to keep "shuffled order, same bytes":

1. **Soft only.** Actors overlap a little and push apart, as in the sketch. Fine for fliers and swarms.
2. **Claim, then resolve.** Every actor proposes a move from last tick's state, and conflicts are settled by a rule that doesn't depend on update order (lowest id wins, or the one that was there first). This is two passes, and both are parallel. *(Recommended for walkers, once they can block each other.)*
3. **Sequential by id.** Simple and deterministic, but not parallel, and the GPU couldn't run it.

**The player as an actor.** Today the eye is a free camera with no body. As an actor it would get a box, and could be followed, fled from, bumped into, and stood in front of a window. A walk mode would make the player a walker. That's your call, and it changes edit mode's feel (realtimecsg.md §11.9 chose flying).

**Edits.** An actor should read the log's root as the aim does, so it can't stand on a floor already broken. A walker on a block you break falls through before the flip shows the hole, for a frame or two. I think that's fine.

## 9. How it could reach the screen (speculation, an order)

Each step leaves the world, the streamer and today's frames alone:

1. **`actor-core.js`, pure:** the sketch's motion, the grid and the hashes, with the oracle as `test/actor-core.test.js`. That's the dense replay, shuffle and rooms on and off, plus the mutants as a mutation check. **Done** ([actors-log.md](actors-log.md) step 1): with a box per actor, an easing wander, the leash and the fast forward from your answers, and 13 mutants made from the core's text.
2. **Fliers in the stream viewer, `?actors=N`:** ticked on the main thread at small N, and drawn in the raster slot. With no actors the frame must stay byte for byte today's: a case in `stream.test.js`, like occlusion's rule. **Done** ([actors-log.md](actors-log.md) step 2): as boxes, with a leash, a regather, and a fast-forward button.
3. **Bodies:** kit parts and specimens, turned, one buffer per type. **Done** ([actors-log.md](actors-log.md) step 3): 64 specimens of R = 3 to 11 that fill their R and are one piece, a fixed turn each, one buffer per body turned in the shader. With it, trapped fliers (under a block, or sealed in) are spawned again nearby.
4. **Behaviours:** follow and flee the eye, then flock. *Built differently* ([actors-log.md](actors-log.md) step 4, asked for 2026-11-19): kinds rather than moods. Explorers crawl along surfaces, vehicles drive on the ground, and all three kinds cross between a universe's worlds. Follow and flee are still only the leash and the personal space.
5. **An actor worker** when N passes a few hundred. Workers already get every node and every tail, so it's the chunk worker's plumbing.
6. **Walkers,** with claim-then-resolve, and navigation from computedags.md §7.

## 10. Questions for you

### Your answers (2026-11-07), and what I take from them

- **Q1:** fliers to start.
- **Q2, Q3: little block-showroom specimens, R = 3 to 11.** These are smaller than the sketch's 16³ parts.
  - A body is a specimen's occupancy, padded into a 16³ node so `transform` can turn it. Its box is R³, not 16³.
  - specimen-core.js builds any R, but the lattice's recipe sampler starts at R = 5, so R = 3 and 4 need a check. *Checked in step 3: they build, but most are dust, so bodies are filtered (actors-log.md step 3).*
- **Q2, smooth movement:** positions are already 1/256 of a voxel, so drawing each actor at its exact position gives smooth motion with no change to collision.
  - *My reading:* "smooth" is about moving, not turning. Turns stay 90° steps, and a turn could be eased on screen over a few frames while collision uses the new turn at once. Say if you meant smooth turning too.
- **Q4: wander, keeping outside the geometry.** That's the sketch's flier: the sweeps already keep it out.
- **Q5:** soft pushes. That's the sketch's rule, so no claim-then-resolve pass yet.
- **Q6: they live when you're not looking, or time can be advanced.**
  - So every actor ticks, at every distance. With 100 that's affordable at full rate (about 1 ms a tick).
  - "Advance time" means running many ticks at once, such as a fast-forward key. It's the same order-free tick in a loop. Ticks are exact, so a skip of 1,000 ticks gives the same bytes as watching them all.
- **Q7:** for now, staying outside the voxels is enough. Water stays solid, so fliers avoid it like rock.
- **Q8: 100, keeping themselves within viewing distance of the camera.** That's a new behaviour: wander with a leash, a pull toward the eye that grows with distance. The leash reads the camera's last position like any other neighbour, so order still can't matter. **Since 2026-11-07 it has an inner edge** too: a personal space of 16 voxels round the eye pushes them out, so they keep near without overlapping you ([actors-log.md](actors-log.md) step 3b).
- **Q9: an invisible actor in first-person mode, a specimen in third person.** So the eye gets a body and a box. First person is today's fly camera with collision. Third person is a new camera mode, with the eye behind and above the player's specimen. That's new viewer work: a camera that has to stay out of the geometry too.

### The questions

1. **Fly, walk, or both first?** I'd start with fliers, since they work in every world and match how you move. Walkers are affordable, but in the kit they need navigation or they get stuck.

[BPT: Fliers to start ]

2. **What are they?** Creatures, machines, little kit-built figures? Bodies from block-showroom's specimens, the kit's parts, or shapes designed for the job? Rigid, or several parts that move against each other (legs, wings)? Should a body keep 90° turns, or turn smoothly to look and stay 90° for collision?

[BPT: little R=[3 to 11] bimoblock specimen, smooth movement would be great and at 1/256 of a voxel sounds like we should be able to ]

3. **How big, against a kit part (16 voxels)?** The sketch used 4³ fliers and 4×8×4 walkers. A 16³ body is as big as a whole part, and it changes which kit gaps they fit through.

[ BPT: specimen R=[3 to 11] ]

4. **What do they do?** Wander, flock, follow you, flee you, gather, guard, build? That's the brain row, and it decides whether we need navigation early.

[BPT: I think wander keeping outside the geometry ]

5. **Do they block each other, and you?** Soft pushes are free. Hard blocking needs §8's rule.

[BPT: soft pushes ]

6. **Do they live when you're not looking?** Tick everything at full rate, or near ones often and far ones rarely? That's the cut for actors, and it decides whether N is a budget or a population.

[BPT: I think they should live even when you are not looking (or be able to advance time) ]

7. **Should the world know materials?** The caves' sea is solid to every actor today (§7). Swimmers, or walkers that shouldn't walk on water, need it.

[BPT: for now just stay outside of the voxel geometry is good enough ]

8. **How many is "several"?** 10, 100, 1,000? Up to a few hundred is one thread and no cleverness.

[BPT: I think a 100 that sort of keep themselves within viewing distance of the camera should work for now ]

9. **Are you an actor?** A body for the eye, and maybe a walk mode.

[BPT: an invisible actor in fps mode and a specimen when in 3rd person ]

## How far to trust this

| claim | how sure | why |
|---|---|---|
| Motion is exact and order-free | sure, at D = 8 | dense replay of every move, shuffle, rooms on and off, six mutants |
| The same holds on the big worlds | fairly | the DAG walk is the one checked at D = 8; on all four big worlds the room cache gave the same bytes on and off, and forward and reverse orders gave the same bytes on the kit at D = 14 |
| Costs | for this machine and this code | one M2 Max, Node, one thread; `boxHits` is plain and starts at the root |
| "3–8× below computedags.md" | sure | same machine; that was an estimate from point queries |
| Bodies: the box rarely lies | only near surfaces, as placed | placements were chosen to straddle a surface; in open air both say no |
| Walkers stuck in the kit | for this rule | a dumb walker: no navigation, no memory, heading by hash |
| Draw costs | estimates | no actor has been drawn; counts are `expandChunk`'s |
| Literature | none read for this | the motion is textbook swept-AABB; the oracle and the DAG parts are ours |

## Reproduce

`node experiments/actor-sketch.mjs` (~4 min) prints everything above: a, the oracle and its mutants; b, bodies; c, fliers; d, walkers; e, sight and records. `--only=ab` picks sections, and `--quick` runs smaller worlds and fewer actors (~45 s). It measures times, so run it on an idle machine. It's a measurement, not a start on the engine: nothing imports it, and it can be deleted once `actor-core.js` exists.
