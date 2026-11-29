# Scene graphs: worlds inside worlds, and side by side (a discussion starter, 2026-11-10)

You, after the actors and lod acne work: "Our actors test showed that we can do collision detection well (and reasonably fast), your comment about how a world could have another .vdag inside as a child or a sibling (how would that work?) … also in theory each .vdag could have its own collisions and actors?"

That remark came up in conversation and never made it into the notes, so this is it written down properly. It's a starting point, not a plan. It says what "a world inside a world" could mean here, what each meaning costs the renderer, the streamer, collision and the files, and what each world having its own actors would take. One number is measured (§3.1, [experiments/copy-offset.mjs](../experiments/copy-offset.mjs)). Everything else is reasoning from what's built, and marked as such where it's a guess. My recommendations are marked. §10 is questions.

**Round 2 (2026-11-10, later):** your answers are in §10, and what they decide is §11, with the sketch's numbers: the knight baked into the kit and collided with as an overlay ([experiments/scene-sketch.mjs](../experiments/scene-sketch.mjs)). §12 is the next questions.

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
- **A scene that contains itself.** A world whose placement points back at an ancestor is infinite. The reader should refuse it. But that's exactly what an IFS is: the testbed's cyclic rules are this, cut off at a depth ([ifsandwhats.md](ifsandwhats.md) §4). So "refuse it" is a choice for now, not a law.
- **Export as baked.** A static, aligned scene can always be written as one world, with §3.1's cost if it isn't aligned.
- **Edited worlds** still can't be exported (CLAUDE.md: `fileExport` is off while there are edits). A scene with an edited child inherits that until §11.8 step 9 of realtimecsg.

## 8. Where this meets the universe

universekit.md's recommended shape, a computed tree with whole worlds as regions, is a scene: siblings, linked, static, aligned at 2^16, with a top that's computed instead of stored. Its eleven questions are still open. Building the scene layer first would answer several of them on the way: layers (Q7), physics and entities (Q9), and gaps between regions (Q5) become "do sibling links touch". The universe then adds what a scene doesn't need: placement from a hash, lazy building and coarse-first. A universe that's mostly one deep kit (its reading A) is bake all the way down, and needs none of this.

## 9. A first sketch (proposed; built in round 2, see §11)

As for the kit, the caves and the actors: Node first, an oracle before any number, no viewer changes until the numbers say the shape holds. `experiments/scene-sketch.mjs`, as first proposed (what was built follows your answers instead: the knight in the kit, §11):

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

## 11. What your answers decide, and the sketch (round 2)

### 11.0 Decided

| | your answer | what it means here |
|---|---|---|
| Q1 | level design, the knight in the kit | the bake path first, with overlays for what's being placed or moves |
| Q2 | bake static children | a placed knight becomes part of the kit's DAG |
| Q3 | 1/256 and 24 turns | **my reading:** a baked child sits on whole voxels, since a DAG has no fractions of one. 1/256 is for overlays, which is what a child is while it moves: a knight being dragged into place, a ship. Dropping it bakes it at the nearest voxel. Collision at 1/256 needs actor-core to ask the world in fixed point (§11.4) |
| Q4 | powers of two | built both ways: up by lifting every node, down by the *any* rule (a parent voxel is solid if any child voxel under it is), which is the lod rule `'any'` |
| Q5 | union, if it's fast enough | measured in §11.2: overlay collision costs 1.3× baked |
| Q6 | actors changing worlds | wanted. Needs §11.4 first, and one question (§12 Q3) |
| Q7 | world against world in version 2 | not built: the walking knight goes through the kit's walls |
| Q8 | embed and reference, and `ACTR` | §11.5, not built yet |
| Q9 | raster-only overlays | the viewer's default is raster only already (since 2026-11-09) |
| Q10 | the sketch | [experiments/scene-sketch.mjs](../experiments/scene-sketch.mjs), below |

The sketch builds both ways of putting a child in a world, so each can check the other:

- **`bakeScene`** brings the child into the parent's store, lifts or coarsens it, turns it with `store.transform`, and places it top down. A parent node that lands exactly on a child node *is* that node, so an aligned copy shares everything below its alignment (§3.1). Only the nodes the offset cuts are new. Then `union`. The node it builds depends only on the child, the level and the corner relative to the child, so it's memoized on that: a second copy at the same alignment reads the first copy's nodes instead of building them again. Before the memo, 64 aligned knights took 4.5 s to bake; with it they take 0.2 s.
- **`compositeWorld`** leaves the parent's DAG untouched and answers actor-core's three questions (`solid`, `room`, `fill`) from the parent and from every child whose bounds meet the box, each in its own frame. A box maps into a child exactly: subtract `at`, divide by 2^scale (floor the low corner, ceil the high one), clip, and map back through the turn. A turn costs nothing here, because only the box is turned, never the child.

**The oracle** (section a, D = 8; it stops the run if anything fails):
- 28 scenes, each baked and held to a dense stamp by root id: the knight at scales ¼, ½ and 1 off the grid, then specimens and ornaments in all 24 turns at scales ¼ to 4, some hanging off the world's edges, and one scene of 40 overlapping children.
- The composite against the bake: 62,000 boxes, 5,235 fills and 23,627 rooms, each room empty in the bake and holding its box.
- Fliers on the composite, shuffled and with rooms off, move byte for byte as on the bake.
- Seven mutants, all caught: a lifted voxel a level too small, sharing a node aligned on two axes only, flooring a scaled box's high corner, the turn untransposed, a child's outside counted as solid (§2's trap), the parent's room kept across a child, and a fill that doesn't turn.
- Two mutants I wrote were equivalent, and the comments say why. The bake's "don't share a node the cube's edge cuts" can't happen: an aligned node is never cut. A smaller child's room rounded outward can't differ either: the room holds a whole number of parent voxels, so its corners already divide exactly.
- One check was hollow until a mutant showed it. Fills were only compared on boxes that were clear, because the room check's `continue` came first.

### 11.1 Baking the knight into the kit

The knight is the D = 8 file from test-3d-models/: 10,725 nodes, 134 × 236 × 230 voxels, its feet at y = 10 of its cube. The kit is `kitDesc({ D: 12 })`, 4,935 nodes. Flat ground (solid for y < 4, the kit's ground without the kit) is the control. **The first knight** costs its own nodes, once for each scale:

| scale | height | own nodes | new on flat ground | new in the kit | bake ms (flat, kit) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1/4 | 60 | 896 | 883 | 422 | 12, 10 |
| 1/2 | 118 | 3,085 | 3,096 | 2,708 | 95, 92 |
| 1 | 236 | 10,725 | 10,731 | 9,614 | 143, 118 |
| 2 | 472 | 10,726 | 10,735 | 11,096 | 19, 17 |
| 4 | 944 | 10,727 | 10,779 | 12,416 | 561, 537 |

- **Scaling up is free in nodes:** a knight four times taller costs one node more than the knight, because a lifted voxel is a solid node and solid nodes are shared. **Down** is the *any* rule's coarsening: ½ keeps 29% of the nodes, ¼ keeps 8%.
- **The bake's time follows how the knight lines up, not its size.** At scale 2 its cube sits at y = −16, a multiple of 16, so only the top levels are rebuilt: 19 ms. At scale 4 the cube is at y = −36, aligned to 4 only: 561 ms. Standing on the ground decides this. Feet at y = 10 put the cube at y = −6, which is aligned to 2 only.

**A second knight** beside the first, moved by Δ (at least 256, so the cubes don't overlap; a smaller Δ is overlap, and the union of two nearly equal shapes costs almost nothing for that reason, not for sharing):

| second knight | Δ (x, y, z) | turn | cost on flat ground | cost in the kit |
| --- | --- | ---: | ---: | ---: |
| x + 512 | 512, 0, 0 | 0 | 0.0% | 22% |
| x + 256 | 256, 0, 0 | 0 | 0.0% | 26% |
| x + 320 | 320, 0, 0 | 0 | 0.1% | 19% |
| x + 272 | 272, 0, 0 | 0 | 1.9% | 26% |
| x + 264 | 264, 0, 0 | 0 | 8.6% | 30% |
| x + 260 | 260, 0, 0 | 0 | 34% | 49% |
| x + 258 | 258, 0, 0 | 0 | 85% | 91% |
| x + 257 | 257, 0, 0 | 0 | 84% | 90% |
| x + 257, z + 1 | 257, 0, 1 | 0 | 84% | 90% |
| turned about y | 512, 0, 0 | 5 | 86% | 90% |
| turned about y | 512, 0, 0 | 41 | 87% | 90% |
| lying down | 512, 0, 0 | 10 | 86% | 91% |

**64 knights** standing at random places, each scene baked from scratch. The grid is relative to the first knight, because sharing depends on the offset *between* copies, not on where any one of them is:

| placed | new on flat ground | a knight | new in the kit | a knight | bake ms (flat, kit) |
| --- | ---: | ---: | ---: | ---: | ---: |
| on a 256 grid, upright | 10,789 | 1.6% | 21,019 | 3.4% | 182, 198 |
| on a 64 grid, upright | 15,052 | 2.2% | 44,527 | 7.2% | 190, 217 |
| on a 16 grid, upright | 20,006 | 2.9% | 63,294 | 10% | 206, 267 |
| anywhere, upright | 207,534 | 30% | 236,511 | 38% | 5,538, 5,868 |
| on a 256 grid, turned about y | 43,171 | 6.3% | 71,581 | 12% | 623, 672 |
| on a 256 grid, any of 24 turns | 183,732 | 27% | 215,065 | 35% | 4,000, 4,182 |

Reading them:
- **Alignment is relative.** The first knight's cube is at y = −6, which isn't aligned to anything, yet a second one 256 to the side costs nothing. Both cubes cut the grid the same way, so they cut the same nodes. §3.1 put this as "a multiple of 16", which is the same statement measured from one copy to the other. For level design this is the useful form: snap each placement to a grid *relative to the others of its kind*, not to the world.
- **Δ follows §3.1's rule, knight for specimen.** A copy shares every level below the largest power of two dividing Δ: 2 → 85%, 4 → 34%, 8 → 8.6%, 16 → 1.9%, 64 → 0.1%.
- **In the kit, contact costs.** Even a perfectly aligned second knight costs 20–26% in the kit, because each knight touches different kit nodes (a wall here, a step there) and every node where they meet is new. That's the floor for a statue in a real level, unless the ground under every copy is the same.
- **Many unaligned copies get cheaper as they come.** 64 knights anywhere cost 30% each, not 85%. A new copy shares with *any* earlier copy in the same residue class (its offset mod 2^j on x and z), and with 64 copies most classes mod 4 or 8 are taken. y is the same for all of them, since all stand on the ground.
- **Turns are the expensive freedom.** Each orientation pays most of a copy once, then is free on the grid: four turns about y over 64 knights cost 6.3% a knight; 24 turns cost 27%. Oh-labelled edges (§3.1, universekit §5.7) would remove this; nothing has them yet. *(2026-11-28: that holds for a child whose turned nodes the store has never held. A second copy of a D = 8 kit turned about y costs 8% of a copy, and nothing at levels 1–4, because a kit already holds its parts in all four turns about y; lying down it costs 69%: [dagskits-explainer.md](dagskits-explainer.md).)*
- **Bake time is level-editor time, not frame time.** A knight placed off the grid takes about 0.1 s in one JS thread, a giant one 0.5 s, an aligned repeat almost nothing. A drop could bake in a worker and flip like an edit does.

### 11.2 Colliding with overlays

Sixteen knights stand in the kit at scales ½, 1 and 2, turned about y, with 400 fliers spawned round them, for 300 ticks. The same scene baked gives the same bytes, shuffled, with rooms on and off. That's the D = 12 oracle again, at the size that matters.

| world | µs a flier a tick | probes a tick | room saves | room finds |
| --- | ---: | ---: | ---: | ---: |
| baked | 18.99 | 849 | 398 | 789 |
| overlay | 24.7 | 931 | 316 | 870 |
| baked, no rooms | 22.49 | 1,247 | 0 | 0 |
| overlay, no rooms | 28.43 | 1,247 | 0 | 0 |

80% of the overlay's probes touch one knight's bounds, 20% none, and none touch two.

Children in a flat list (knights standing at random, fliers round the first 16):

| children | µs a flier a tick | against 16 |
| ---: | ---: | ---: |
| 16 | 29.26 | 1× |
| 64 | 28.73 | 0.98× |
| 256 | 36.01 | 1.23× |
| 1,024 | 91.29 | 3.12× |

- **Q5, "as long as it is performant": 1.3× baked**, for fliers that spend most of their time inside a knight's bounds. Without rooms it's the same 1.3×: the cost is the second walk, the child's own, after the parent's.
- **Rooms needed one fix.** The first version only halved the parent's room away from children's bounds, so a flier among the knights saved 11 probes a tick of 298 (baked: 97 of 213). Now a flier inside a child's bounds takes the child's own room, mapped into the parent's frame, and intersects it with the parent's. That brought it to 316 of 931 against the bake's 398 of 849. A room doesn't have to be an aligned node, only an empty box holding the actor's box (`inRoom` tests nothing else), which is what lets the intersection work.
- **A flat list is fine to a few hundred.** At 1,024 it's 3×, the bounds test over every child on every probe. A grid of children's bounds (actor-core's `buildGrid` is one) is the fix when a level has that many separate overlays. Baked children cost nothing per probe however many there are.

### 11.3 A moving overlay

The knight walks along x a voxel every 4 ticks (15 voxels a second) for 149 steps, through 300 fliers spawned in its path. Each step is a new composite world, and `rescue` asks only the fliers its old and new bounds touch (`changed`, §4.1 case 2). Shuffled updates give the same bytes, and no flier is left inside the knight after a step.

| | standing knight | walking knight |
| --- | ---: | ---: |
| ms for the flight | 1,786 | 6,618 |
| probes a tick | 343 | 415 |
| room finds a tick | 324 | 395 |
| rescued | - | 187 (1.26 a step) |

- **3.7× a standing knight, and most of it is rescues.** Timed separately, `rescue` is 3.8 s of a 6.2 s flight: about 20 ms a rescue, nearly all of it the trap flood (`sealedAt`) that a respawn runs to avoid sealed pockets. The ticks themselves cost about 1.3× more, because every step is a new world and drops every flier's room.
- **Rebuilding the composite is free:** 149 of them take 15 ms.
- So a moving overlay that pushes fliers aside, instead of respawning them, would cost about what a standing one does. That's the "behaviour, not collision" of §4.1, and it belongs with actors' step 4.
- The flood got faster in the sketch already. The composite's `fill` first asked the child one voxel at a time, and the `--quick` flight (100 fliers, 240 ticks) took 12 s against 0.3 s standing. Now it walks the child's DAG and writes its solid nodes into the grid, mapped forward through the turn and scale.

### 11.4 What 1/256 needs (not built)

actor-core asks `world.solid` in whole voxels. `sweptBox` converts the 1/256 box to the voxels it touches before the world sees it, so a world whose child sits at a fraction of a voxel gets the wrong question. The fix is one optional method:

- **`solidFine(lo, hi)`**, the box in 1/256 voxel. `sweptHits` calls it when the world has it, and otherwise does what it does today. Child voxel v at offset A (in 1/256) covers [A + 256v, A + 256(v + 1)), so the box [p, q) touches child voxels [⌊(p − A)/256⌋, ⌈(q − A)/256⌉): integer, exact, no rounding to argue about. The parent's part is today's question.
- **Rooms in 1/256** too, or none near a fractional child. The oracle: on a world with no fractions, `solidFine` must give today's bytes, shuffled.
- **A crew rides its ship** by living in the ship's frame. Their world is the same composite seen from the ship: the ship at identity, and the parent placed at the inverse transform (offset −A, turn inverted). One new rule: in a frame that isn't the root, the frame's own cube edge isn't solid. Only the root's edge is (§2).
- **Changing worlds** is mapping a position through a placement: exact for 24 turns and 1/256 offsets, and exact for scaling up. Scaling down divides, which rounds, and it raises the question of what a flier's size means in a scaled world (§12 Q3).

This is the next sketch step if you want moving worlds and crews before the viewer.

### 11.5 Files: SCNE and ACTR (not built)

- **`SCNE`** as §7 proposed, a list of placements, with `world` either an index into the file's worlds (embedded, sharing NODE) or `{ ref, print }` (referenced). Your answer is both. Offsets are whole voxels for a baked placement and 1/256 for an overlay.
- **A baked scene keeps its recipe.** A file with a baked knight can hold the kit, the knight and the placement, plus the baked root as a cache. Then removing a baked child is a re-bake of the parent with the other placements, which is Q2's catch answered: a baked child can't be edited on its own, but it can be taken out. Re-baking the 64 aligned knights takes 0.2 s.
- **`ACTR`**: a population as its arrays (`alive`, `size`, `pos`, `vel`, `epoch`, `until`, the clock `t`), its parameters (`FLIER`'s fields and the seed), and the placement it lives in. Rooms are a cache and aren't saved. As §5 said, the bytes replay only on the code that wrote them, but the positions are right on any code.
- Both are new sections, so older readers skip them (vdag-core's rule) and see a shelf of worlds.

### 11.6 The viewer, when it comes

- **The kit is held as a `storeView`** (built in workers, read-only), and a bake interns. So a bake runs where a real store is: in the kit's kept assembler worker, which sends new keys back the way an edit's tail travels (`keysFrom`, `grow`), or on the main thread as clay does. A dropped knight is then an edit: `setRoot` and the flip, with undo as the root before.
- **Colour.** The knight's file can carry baked words (the lod-acne knight does), and the kit's colour is named. A voxel's colour in a baked scene is "the placement's colour, if the voxel is one of its, else the kit's", which is the edit table's rule (`editedField`) with placements for blocks. CLAUDE.md's warning applies: `editedField` drops a baked field's `mean`, so that has to change first (§12 Q2).
- **Overlays draw raster only** (Q9), with one more `uShift` and a turn in the raster's single vertex shader string, as bodies do.

## 12. Questions for round 3

1. **Next step: promote, or sketch further?** (a) `scene-core.js` (placements, `bakeScene`, `compositeWorld`, the oracle as a test with mutants made from its text), then "place a knight" in the viewer's kit: pick a world from the shelf, aim, drop, bake, undo. Or (b) the 1/256 question first (§11.4): crews riding a moving knight, fliers changing worlds. My recommendation is (a), since Q1 was level design.

[BPT: Let's place a knight (or any .vdag) in the kit world ]
2. **Colour first or shape first in the viewer?** A placed knight in the kit's gamut colours is one step. In its own baked colours it needs the placement table and `editedField` keeping `mean` (§11.6).

[BPT: I think we need the correct colors for the kit .vdag ]
3. **A flier's size across scales**: when a flier moves from the kit into a ½-scale world (a toy town on a table), does it keep its size in voxels (and so look twice as big there), or keep its size in the parent's units (and so become a fraction of a voxel, which the boxes can't hold)? Or do fliers change worlds only between worlds of the same scale?

[BPT: Gosh I think it needs to obey the parents scale ]
4. **Snapping when you drop a knight**: to the voxel, or to a grid relative to the other knights (16 is where a copy drops under 2%, §11.1), with the voxel snap on a modifier key?

[BPT: I think we need snap to voxel and snap to 16 ]
5. **Contact with the kit** costs a statue 20–26% of a copy however it's aligned (§11.1). Worth caring about, or fine?

[BPT: not sure we will find out ]

**Decided (round 3, 2026-11-10).** Next is placing a knight, or any `.vdag` from the shelf, in the viewer's kit world: `scene-core.js` promoted from the sketch with its oracle as a test, then aim, drop, bake and undo in the viewer. The placed world draws in its own colours (baked words or its named field), so the placement table and an `editedField` that keeps `mean` come with it. A flier keeps its size in the parent's units, so entering a ½-scale world doubles its size in that world's voxels. Into a ×2 world, a size that doesn't halve evenly is still open, and it waits for the 1/256 step. A drop snaps to the voxel or to 16, relative to the other copies of the same world, with both modes offered. Kit contact is left to be seen in use.

The plan for it is [scene-plan.md](scene-plan.md), and what's built is logged in [scene-log.md](scene-log.md).

## How far to trust this

- **Measured:** §3.1's table (six specimens of R = 48, one turn), and §11, on one asset (the knight at D = 8) in one kit (D = 12, seed 1), on one machine, in one JS thread. Other assets will differ in degree. The rules (alignment is relative, a turn pays once, contact costs) follow from how hash-consing works.
- **Held to an oracle:** every bake against a dense stamp by root id, and the composite against the bake (boxes, fills, rooms, fliers byte for byte, including at D = 12), with seven mutants caught.
- **Quoted:** the costs of actors, collision, files and the universe come from [actors.md](actors.md), [actors-log.md](actors-log.md), [computedags.md](computedags.md) §7, [binaryoutput.md](binaryoutput.md) and [universekit.md](universekit.md).
- **Reasoned, not run:** collision at 1/256 (§11.4), crews and frame changes, links (§3.3), DAG against DAG (§4.1), drawing overlays, SCNE and ACTR.
- **Exactness** rests on whole-voxel or 1/256 offsets and the 24 rotations, both now decided (Q3). Free rotation would still break it.

## Reproduce

```
node experiments/copy-offset.mjs                  # ~3 s; prints §3.1's table, writes nothing
node experiments/scene-sketch.mjs                 # ~2 min; prints §11's tables (the oracle first; it stops if anything fails)
node experiments/scene-sketch.mjs --quick         # fewer fliers and ticks
node experiments/scene-sketch.mjs --only=ab       # sections a–d
node experiments/scene-sketch.mjs --knight=x.vdag # another child (a specimen stands in without the knight's file)
```
