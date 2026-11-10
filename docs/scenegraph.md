# Scene graphs: worlds inside worlds, and side by side (a discussion starter, 2026-11-10)

You, after the actors and lod acne work: "Our actors test showed that we can do collision detection well (and reasonably fast), your comment about how a world could have another .vdag inside as a child or a sibling (how would that work?) … also in theory each .vdag could have its own collisions and actors?"

That remark came up in conversation and never made it into the notes, so this is it written down properly. It's a starting point, not a plan. It says what "a world inside a world" could mean here, what each meaning costs the renderer, the streamer, collision and the files, and what each world having its own actors would take. One number is measured (§3.1, [experiments/copy-offset.mjs](../experiments/copy-offset.mjs)). Everything else is reasoning from what's built, and marked as such where it's a guess. My recommendations are marked. §10 is questions.

## The short version

- **The DAG is already a scene graph, a strict one.** Every node is an instance: a kit part stands in thousands of places for the price of one. But the rules are tight. Copies sit only on the power-of-two grid, turn only by the 24 rotations (and a turned copy is a copy), and are frozen in place. The kit is a scene graph baked flat ([kit-core.js](../kit-core.js)'s `buildKit` composes 4³ slot grids with `store.transform` for turns).
- **So "a .vdag inside another" has three meanings**, and they differ in what the engine has to learn (§3):

  | | what it is | where it already exists | engine change |
  |---|---|---|---|
  | **bake** | the child's nodes merged into the parent's DAG (`graft`, `union`) | the scatter and lattice worlds; the kit | none |
  | **link** | a node of the parent that means "world W's root goes here" | proposed for universekit.md's regions | chunk jobs and the cut learn a second store |
  | **overlay** | the child placed in the parent's space with a transform, the parent's DAG untouched; it can move | **the actors' bodies**: a small DAG drawn with a turn and a shift | a forest of cuts, a draw transform, a composite world for collision |

- **Where you put a copy decides whether baking is free** (measured, §3.1). On block-showroom specimens of R = 48, a second copy at a multiple of 16 voxels costs 1–2% of the first's nodes, at a multiple of 8 3–7%, at 4 about 20%. One or two voxels off the grid costs a whole copy (76–114%). A turned copy costs 75–88%.
- **An actor is a small moving world, and a moving world is a big actor.** Bodies are overlays already, and universekit's regions are links. What separates them is size, motion, alignment, and how exactly they collide, not their kind. So I'd build one mechanism, not three.
- **Collision composes, and stays exact.** An actor asks its world three questions: `solid(lo, hi)`, `room` and `fill` (`dagWorld`, [actor-core.js](../actor-core.js)). A scene answers them by asking each child in its own frame. With offsets in the actors' fixed point (1/256 voxel) and turns from the 24 rotations, an axis-aligned box stays an axis-aligned box in every frame, so nothing is approximated (§4). That gives a strong oracle for free: **a scene of linked or overlaid worlds must behave byte for byte like the same scene baked.**
- **Each world can have its own actors** (§5). A population lives in a frame. A crew on a moving ship rides it for free, because its positions are relative to the ship. Leaving the ship is a change of frame, exact under the same transforms. The rule that actors are order-free carries over, provided a moving world's place is read from last tick like an actor's.
- **Drawing composites already** (§6). The frame's pass order draws anything rastered before the ray pass, bounded by the raster's depth, and the bodies proved it. Overlaid worlds would draw raster only at first. A moving world costs **no jobs**: its chunks don't change as it moves, only their transform.
- **What's new and hard:** a moving world that collides with the world it moves through (a ship against a cliff) is two DAGs walked against each other, which isn't built or measured. And a moving world can trap actors that aren't on it, the way an edit can.
- **Files** (§7): a new `SCNE` section listing placements (which world, parent, offset, turn, moving or not). Older readers skip it and see a shelf of worlds. Children are embedded (sharing nodes, as several worlds in one file already do) or referenced by name and print. A scene that contains itself is an IFS, and the reader should refuse it until we want one.
- **My recommendation:** bake whatever is static, aligned and repeated; overlay whatever moves or is edited on its own; build links when the universe needs lazy regions. First a Node sketch (§9) to measure composite collision and the bake-equals-overlay oracle, before the viewer changes.

## 1. Where nesting already happens

| | what's nested | how it's placed | moves? | how actors collide with it |
|---|---|---|---|---|
| scatter world | 1,024 specimens in a terrain | `graft` at level-6 blocks; each specimen voxelized at its offset | no | as the world (one DAG) |
| lattice world | specimens on a grid | `graft` with blocks of side B; `align` rounds the pitch to a power of two so each specimen is one block, shared | no | as the world |
| kit | parts in assemblies in assemblies | 4³ slot grids; turns by `store.transform` (memoized, but a copy) | no | as the world |
| actors' bodies | a specimen in any world | one record buffer a body; the vertex shader applies `uTurn` and `uShift` ([stream-viewer.html:2414](../stream-viewer.html#L2414)) | yes, at 1/256 voxel | by its box, against the world |
| universekit regions (proposed) | whole worlds in a computed tree | aligned at 2^16, named by descriptors | no | not designed |
| several worlds in one file ([binaryoutput.md](binaryoutput.md) §8) | eight kits sharing one NODE section | not placed at all: siblings on a shelf | — | — |

So both readings of your question exist in pieces. "A child" is what the scatter world bakes and the bodies overlay. "A sibling" is what a file's several worlds already are, minus a place to stand.

## 2. Child and sibling

A **scene** is a tree. Its root is a world, and every other node is a **placement**: a world (a store and root, a descriptor, or a file's world), a parent, and a transform into the parent's frame. A **child** lives in its parent's frame and moves with it. **Siblings** are children of the same parent. A placement can have children of its own, so a ship can carry a cabin that carries a crate.

Two questions every scene graph has to answer:

**Where siblings overlap.** For collision the natural rule is union: a voxel is solid if any world says so. For drawing, the depth buffer resolves it for free, with two costs. Faces where two worlds touch are drawn though hidden (overdraw, invisible). And coplanar faces of two worlds z-fight. Baking removes both, because the merged DAG culls the touching faces.
*My recommendation:* allow overlap, union for collision, the depth buffer for drawing, and bake where two worlds must meet seamlessly.

**Where a world ends.** Today outside the world counts as solid (`solidOutside` in actor-core), so nothing escapes. Inside a scene, outside a child is the parent's space, so that rule belongs to the root alone. It's a one-line change, and the trap is forgetting it: every child would become a solid box to everything around it.

## 3. Bake, link or overlay

### 3.1 What baking costs depends on where the copy lands

A copy moved by a multiple of 2^j lands its level-j nodes on level-j nodes, so it shares them and only the levels above j are new. A copy moved off the grid by one voxel cuts every node differently. [experiments/copy-offset.mjs](../experiments/copy-offset.mjs) (~3 s) puts six block-showroom specimens of R = 48 in a D = 8 world, then a second copy at x = 128 + s, and counts the second copy's new nodes against the first's:

| specimen | voxels | nodes | +64 | +32 | +16 | +8 | +4 | +2 | +1 | turned |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | 35,096 | 1,193 | 0% | 0% | 1% | 4% | 21% | 88% | 91% | 82% |
| 1 | 8,856 | 563 | 0% | 1% | 2% | 7% | 27% | 79% | 84% | 80% |
| 2 | 53,640 | 1,247 | 0% | 0% | 1% | 4% | 23% | 87% | 89% | 83% |
| 3 | 26,272 | 1,505 | 0% | 0% | 1% | 3% | 18% | 94% | 96% | 86% |
| 4 | 10,236 | 482 | 0% | 1% | 2% | 7% | 25% | 76% | 80% | 75% |
| 5 | 12,842 | 911 | 0% | 0% | 1% | 5% | 23% | 107% | 114% | 88% |

Reading it:
- **Aligned to 16 or more, a baked copy is close to free.** That's why the lattice's `align` works, and why the kit, which only ever places on its grid, is so small.
- **Off the grid by 1 or 2, it's a whole copy.** Specimen 5 costs more than a copy, because the shifted cut happens to break into more distinct nodes than the original's. So a level designer who drops a .vdag at an arbitrary voxel pays for it in full each time, in the DAG, in every worker, and in the file.
- **A turned copy costs most of a copy** (75–88%). What it shares is the specimen's own symmetry. This is the kit sketch's 8.8× again, at the scale of one object. Oh-labelled edges (SSVDAG, [universekit.md](universekit.md) §5.7) would make turns free, and nothing has them yet.
- **Scale** works the same way, and only by powers of two. A child of depth k placed at a parent node of level m is scaled by 2^(m−k). Larger is easy: each child voxel becomes a FULL node. Smaller than a parent voxel is detail below lod 0, which is universekit's "downwards too" (§4.3 there).

### 3.2 The three side by side

| | bake | link | overlay |
|---|---|---|---|
| placement | any; free only if aligned (§3.1) | aligned to a chunk (level ≥ 6), so a chunk lies wholly in one world | any offset in 1/256 voxel, any of 24 turns |
| moves | no (moving it is an edit of the parent) | no | yes, at no streaming cost |
| edited on its own | no: it's part of the parent | yes: its own store, its own root | yes |
| repeated N times | free if aligned: hash-consing | free: N links to one root | N cuts and N sets of draws: costly past a few dozen |
| the cut and LOD | one cut; far away, child and parent merge into the same coarse cells | one cut that crosses into the other store | a cut per world, in its own frame, sharing one budget |
| seams at the join | culled | drawn both sides at first (overdraw) | drawn both sides |
| collision | as now | the box walk crosses into the other store | a composite world (§4) |
| renderer change | none | chunk keys, stamps and brick keys gain a world | a draw transform, a forest of cuts, a snapshot per world |
| file | one world | the child's world embedded or referenced | the same, plus where it is |

*My recommendation:* bake by default, since it changes nothing and the DAG shares it. Overlay what moves, what's edited on its own, and anything placed off the grid or turned more than a few times. Links are what universekit's regions need, so they come with that work, not before.

### 3.3 Links in a little more detail (for the universe)

A link is a node id that means "world W, root r, here". At a link the cut steps into W's store and carries on. If links sit at level 6 or above, every chunk belongs to exactly one world, so `expandChunk` and `fastChunk` run unchanged on W's store with the chunk's coordinates shifted. What changes:
- **Stamps and brick keys** gain the world: a node id only means something in its store ([binaryoutput.md](binaryoutput.md) §4). The stamp rule (stream-core §2c) then reads "the seven (world, node) pairs a job reads".
- **Seams across a link** read a neighbour chunk in the other store. The simplest first version treats a chunk face on a link's boundary as open, which only overdraws.
- **Counts** at a link are the linked root's count. `isFull` and the lod rules read them unchanged.
- **Collision:** `boxHits` meeting a link continues in the other store.
- **A turned link** needs the job to apply the turn. Poses exist (`createClasses`), but nothing reads them that way yet.

This is universekit §3.2–3.3 under another name. The layered stores proposed there (a shared base plus a tail per region) and multidag-attributes §4's "several roots into one store" are the same mechanism.

## 4. Collision across worlds

Actors ask the world three things ([actor-core.js](../actor-core.js) `dagWorld`): `solid(lo, hi)` (is anything in this box?), `room` (the largest aligned empty node round a box, the cache that saves 20–70% of a flier's cost), and `fill` (a dense grid of a box, for the trap flood). A scene answers the same three, which is why the actor code wouldn't change.

**`solid`.** For each child whose bounds meet the box, move the box into the child's frame and ask the child. Positions are int32 in 1/256 voxel, so with an offset in the same units and a turn from the 24 rotations:
- a turn maps an axis-aligned box to an axis-aligned box, with no rounding;
- an offset in 1/256 maps a box in 1/256 to a box in 1/256, with no rounding;
- the child then covers the voxels the box touches, as the root does today.

So the composite is exact, not conservative. The answer is the union over the root and the children. A free rotation (any angle) would break this, because a box in one frame is a tilted box in the other. That's actors.md §6's argument against free turns, one level up.

**`room`.** A room is an empty node of one world. In a scene it's only a room if no other world's bounds meet it. The simplest correct rule: clip the room to exclude every child box that meets it, and if that leaves less than the actor's box, report no room. A moving child invalidates rooms near it every tick. The rule already says "after an edit, hand the tick a new `dagWorld`", and a world that moves is an edit of the scene, so the same discipline applies.

**`fill`.** The OR of each world's fill of the box, each in its own frame.

**Cost** (a guess, not measured): a probe costs the root's walk plus one walk per child it touches. Most probes touch none or one, so a scene should cost about what a world does, plus a bounds test per child. That's a flat list for a handful of children, and a grid (actor-core's `buildGrid` already is one) for hundreds. The sketch would measure it.

**The oracle.** For a static scene whose children are aligned and upright, bake it, run the same fliers on the baked world and on the composite, and demand the same bytes, shuffle and all. For unaligned and turned children, stamp the scene densely at D = 8 and use the test's own box arithmetic, as `test/actor-core.test.js` does today. Mutants would include: a child's outside counted as solid, a turn applied untransposed, a room kept across a child's move.

### 4.1 A moving world against everything else

Three cases, from easy to hard:

1. **An actor runs into a moving world.** Nothing new: the actor's sweep asks `solid`, and the world's place is last tick's.
2. **A moving world runs into an actor** (a ship sweeps through a flock). The ship moved, so the actors in its swept box may now be in rock. That's an edit's trap ([actors-log.md](actors-log.md) step 3): `diffBox` becomes the ship's swept box, and `rescue` respawns whoever's caught. Pushing them out of the way instead of respawning them is a behaviour, and belongs with step 4's behaviours.
3. **A moving world runs into a world** (the ship against a cliff). Box against DAG is what actors do. DAG against DAG is a walk of both at once: two nodes that overlap, recurse into the overlapping children, stop when either side is EMPTY, hit when a non-empty node meets a FULL one. Aligned, it's a pair walk memoizable like `union`. At an arbitrary offset each node of one world overlaps up to 8 of the other's per level, and its cost should follow the touching surface, not the volume. **Not measured.** The cheap version is to collide the ship's coarse cells (say its non-empty level-3 nodes, as boxes) against the world, which is exact for a ship whose collision shape is defined that way.

## 5. Each world with its own actors

Yes, and most of what that needs is already built.

- **A population lives in a frame.** Each placement can own a population (`createActors`), positions in its own coordinates. A ship's crew rides the ship for free: its positions don't change when the ship moves, only the frame does.
- **A tick asks the scene as seen from the population's frame.** The crew collides with the ship and, through the ship's transform, with the world around it. The composite of §4 seen from a child is the same composite with one more transform at the top.
- **Order-free across worlds.** Every tick reads last tick's state and writes the next. A moving world's place is state like an actor's, so it is read from last tick too, and the shuffle test extends to shuffling worlds. *A trap to expect:* if a ship moves before its crew within one tick, the crew sees the ship's new place and the old world, and replays stop matching. Two phases, worlds then actors, both reading last tick, avoid it.
- **Changing frames.** A flier that leaves the ship joins the parent's population: its position is mapped through the ship's transform, exactly under §4's rules. When is a choice. The innermost world whose bounds hold its box is the obvious rule, with a margin so a flier on the rail doesn't flip back and forth every tick.
- **The platform problem.** If a ship moves into a place where a rider would hit a cliff, either the ship is blocked or the rider is pushed or rescued. Every game engine picks one. I'd make the ship's collision include its riders' boxes, so riders never get crushed, and leave pushing for later.
- **Far worlds sleep.** Today every flier is leashed to the eye. A world's own population, off where you aren't, is computedags.md §7's "cut for actors": near worlds tick at 60 Hz, far ones rarely, and a world coming back into view is fast-forwarded (`advanceFliers` exists).
- **A population in a file.** Actor state is int32 arrays plus the name of their parameters, so it can be a section (`ACTR`, say) beside the world. The usual caveat applies: a file outlives the code, so a saved flock replayed by newer code goes somewhere else. The positions are still right.

The duality is worth stating plainly: **an actor is a world small enough that its box will do for collision; a moving world is an actor whose body has to be asked voxel by voxel.** The body library's 16³ specimens and a 4,096³ ship are one thing at two sizes, with the box giving way to §4.1's walk somewhere between.

## 6. Drawing several worlds

- **The raster.** Each chunk is drawn at an eye-relative origin (`uOrigin`). An overlaid world adds its offset to that origin, which is free, and its turn is a `mat3` in the vertex shader, as `BODY_VS` does. The root world draws with the identity and zero, which in float are exact, so today's frames stay byte for byte. CLAUDE.md's rule that the raster's vertex shader stays one string means the turn goes in that string, not a second copy.
- **The ray pass** traces one cover tree for one world. Overlaid worlds would draw raster only at first, as bodies do, and they'd still composite with the root world's ray pass. Anything rastered before the ray pass bounds it by depth, and `markTraced` reads that depth. A ray pass per world, each stencilled to its own traced boxes, is the later step. It's the two-level shape (top level of instances, bottom level of geometry) that hardware ray tracing uses.
- **The streamer.** One cut per world, each computed with the eye in that world's frame, under one budget: the 1,024-chunk cap and the byte budgets are shared, so a far world gets coarse chunks and a near one fine. Keys become `world:lod:x,y,z`. The pool holds a snapshot and tails per world. The edit transaction ("every frame draws one root") becomes one root per world, the tuple multidag-attributes §4 already anticipates for label DAGs.
- **Moving worlds cost no jobs.** The chunks are in the world's own frame, so while it moves only their transform changes, and the cache stays full. Only its cut can change, as the eye's distance to it changes.
- **Occlusion.** Boxes move with their world. A result for a box that moved since it was asked is stale, so to start with a moving world's chunks are always drawn (no skips), which can't change a frame.
- **Tiny far worlds.** A whole world smaller than a pixel still costs at least one chunk and one draw. Baked children don't have this problem, since they merge into coarse cells. Overlays need a floor: a world below some size on screen isn't drawn. It's the same decision the cut makes for chunks.
- **The far plane, the fog, the gamut** read `W.side` today. In a scene they read the root's.

## 7. Files

Today a `.vdag` holds one or more worlds, sharing nodes in one NODE section, each with a descriptor, table, view and source ([binaryoutput.md](binaryoutput.md) §4, §11). They're siblings with no positions.

Proposed: a **`SCNE` section**, a list of placements:

```
SCNE   JSON: { root: <world index>, placements: [
         { world: <index> | { ref: <name>, print }, parent: <placement or root>,
           offset: [x, y, z] (1/256 voxel), turn: 0..23, scale: <power of two>,
           bind: 'bake' | 'link' | 'overlay', moving: false } ] }
```

- **Old readers skip it** (vdag-core's rule: new bytes, new section). They see a shelf of worlds, which is the right fallback.
- **Embed or reference.** Embedded children share nodes with everything else in the file (eight kits in one file were 4× smaller than eight files). A reference names a world outside the file by descriptor or file name, with its print, so a stale or wrong child is caught as colour is today. The file is outside input, so a reference never fetches anything. It's resolved against what you've opened, or it shows as missing.
- **A scene that contains itself.** A world whose placement points back at an ancestor is infinite. The reader should refuse it. But that's exactly what an IFS is: the testbed's cyclic rules are this, cut off at a depth ([ifsandwhats.md](../ifsandwhats.md) §4). So "refuse it" is a choice for now, not a law.
- **Export as baked.** A static, aligned scene can always be written as one world, with §3.1's cost if it isn't aligned.
- **Edited worlds** still can't be exported (CLAUDE.md: `fileExport` is off while there are edits). A scene with an edited child inherits that until §11.8 step 9 of realtimecsg.

## 8. Where this meets the universe

universekit.md's recommended shape, a computed tree with whole worlds as regions, is a scene: siblings, linked, static, aligned at 2^16, with a top that's computed instead of stored. Its eleven questions are still open. Building the scene layer first would answer several of them on the way: layers (Q7), physics and entities (Q9), and gaps between regions (Q5) become "do sibling links touch". The universe then adds what a scene doesn't need: placement from a hash, lazy building and coarse-first. A universe that's mostly one deep kit (its reading A) is bake all the way down, and needs none of this.

## 9. A first sketch (proposed)

As for the kit, the caves and the actors: Node first, an oracle before any number, no viewer changes until the numbers say the shape holds. `experiments/scene-sketch.mjs`:

1. **A scene at D = 10**: clay ground; a D = 8 kit as an aligned upright child; three specimens as unaligned, turned children; one kit part as a moving "ship" crossing it.
2. **The oracle**: the static scene baked, and 100 fliers run on the composite and on the bake for 200 ticks, byte for byte, shuffled. The unaligned children held to a dense stamp. Mutants as in §4.
3. **Measure**:
   - composite probes against the baked world's, by the number of children a probe touches;
   - rooms near children: how much of the 20–70% saving survives;
   - the ship: a crew of 20 riding it, rescues of fliers in its path each tick, and a first DAG-against-DAG walk against the clay at aligned and unaligned offsets.
4. **Then**, if it holds: `scene-core.js` (pure: the placements, the composite world, `bakeScene` as the oracle), and in the viewer overlays drawn raster-only with a forest of cuts.

## 10. Questions for you

1. **What do you want a child world for first?** Level design (put the knight in the kit's square), something that moves (a ship, a platform, a vehicle you ride), or the universe's regions? They lead to bake, overlay and link respectively, and I'd build only the one you pick.

[BPT: Level design, knight in the kit world sounds awesome ]

2. **Bake by default for static children?** It's free if aligned (§3.1) and changes nothing. The catch is that a baked child can't be edited or removed on its own.

[BPT: bake for static children makes sense to me ]

3. **Placement: on the grid only, any voxel, or 1/256?** And turns from the 24 rotations only? My recommendation: 1/256 and 24 turns, which keeps collision exact (§4). Free rotation means no exact collision and voxels drawn at an angle, which looks like a different engine.

[BPT: 1/256 and 24 turns ]

4. **Scale by powers of two only?** A kit as a toy on a table, or a specimen as a mountain.

[BPT: Power of two scaling would be awesome ]

5. **Overlap**: union for collision, the depth buffer for drawing (§2)?

[BPT: yes, union for collision as long as it is performant ]

6. **Actors per world**: should a world's population ride it, and should fliers be able to change worlds (the innermost-bounds rule, §5)?

[BPT: It would be cool if actors could change worlds ]

7. **Moving worlds against the static world**: do ships need to stop at cliffs (DAG against DAG, §4.1), or is passing through acceptable for a first version, with only actors colliding?

[BPT: worlds to world collisions can wait til version 2 ]

8. **Files**: embed children, reference them, or both? And should a population be saved with its world (`ACTR`)?

[BPT: both, and yes `ACTR` block ]

9. **The ray pass**: are overlays raster-only acceptable to start (§6)?

[BPT: yes, I have found the raster-only seems faster than the hybrid ]

10. **Start with the sketch** (§9)?

[BPT: yes (§9) ]

## How far to trust this

- **Measured:** only §3.1's table, on six specimens at one size (R = 48) and one turn. Other shapes will differ in degree. The direction (aligned is nearly free, a voxel off is a full copy) follows from how hash-consing works.
- **Quoted:** the costs of actors, collision, files and the universe come from [actors.md](actors.md), [actors-log.md](actors-log.md), [computedags.md](computedags.md) §7, [binaryoutput.md](binaryoutput.md) and [universekit.md](universekit.md).
- **Reasoned, not run:** composite collision's cost, the claim that a moving world costs no jobs, rooms near children, and DAG-against-DAG collision. The sketch exists to check them.
- **Exactness** (§4) rests on two choices still open in §10: 1/256 offsets and turns from the 24 rotations. Change either and the oracle has to become approximate.

## Reproduce

```
node experiments/copy-offset.mjs     # ~3 s; prints §3.1's table, writes nothing
```
