# Placing a world in the kit: the log

The plan is [scene-plan.md](scene-plan.md). This log records what was built, step by step.

## 1. scene-core.js (2026-11-10)

**What moved.** The sketch's bake and composite are now [scene-core.js](../scene-core.js), a pure module that imports `dag-core.js` and `actor-core.js` only.

- **Exported:** `bakeScene`, `compositeWorld`, `prepared`, `importWorld`, `childFrame`, `contentBox`, `isSolidId`.
- **Private:** `placeRoot`, `lift`, `coarsen`, `boxFull`, `nodeAt`, `enclosing`, `toChild`.
- **Shared:** actor-core's `fillBox` is exported now, in place of the sketch's copy. The two were the same function; the sketch's extra `x0 >= x1` guard was a no-op for `fill`.
- **Unchanged:** [experiments/scene-sketch.mjs](../experiments/scene-sketch.mjs) imports all of it, and keeps its tables and its own dense stamp.

**What's new in the core**, beyond the sketch:

- **The child is imported once a world.** `importWorld` memoizes on (parent store, child store, root). The sketch pruned and imported on every bake, O(the child's nodes) for every knight dropped.
  - It imports the skin's root along with the shape's root when the world has one (`world.skin`), for step 2's colour.
  - The memo tells roots of one store apart. Its mutant ("one import a store, whatever the root") is caught, because the test's specimens and ornament share a store.
- **The preparation is memoized** per (store, imported root, scale, turn). A second drop of the same world, the same way, lifts, coarsens and turns nothing.
- **Placements are checked:**
  - a world with a D;
  - a whole scale with D + scale ≥ 0, and a child no larger than its parent;
  - a turn from 0 to 47;
  - `at` as three integers.

  `bakeScene` also refuses a parent store that can't intern, a `storeView`, with a message saying to import its keys into a `createStore` first. That's what the viewer will do (plan §1.1).

**The test** is [test/scene-core.test.js](../test/scene-core.test.js), ~18 s, in `npm test`:

- **The oracle is the sketch's section a.** 27 scenes at D = 8 in the kit, plus one of 40 overlapping children:
  - every bake against a dense stamp by root id;
  - the composite's solid, fill and room against the bake on random boxes;
  - fliers byte for byte, shuffled and with rooms off, on 8 of the scenes.
- **Its own arithmetic.** The stamp shares nothing with the core but scatter-core's `rotateOcc`. Its expand has a solid test of its own; the sketch's used the sketch's `isSolidId`.
- **No knight file needed.** A R = 64 specimen stands in for it, held as a `storeView` of pruned keys, the way a shelf world is held. It bakes to the same id as the same specimen in a real store.
- **The kit's pruned keys import into a fresh store as the identity**, at D = 8, at D = 10 with 32 ornaments, and at D = 14. That's plan §1.1's premise: the viewer can swap the kit's view for a real store and keep the workers' snapshot as it is.
- **Repeats.** A second knight 256 over adds nothing reachable, and interns only the path above level 8 (8 nodes in a D = 10 world). One voxel over adds 2,580 of the first one's 3,000.
  - My first assertion expected a few new nodes, and got 0. It was wrong: both copies land on the same level-8 node, and the new path above replaces the old one.
  - The numbers, by Δ: 256 adds 0, 64 adds 63, 16 adds 48, 8 adds 138, 2 adds 2,592, 1 adds 2,580.
- **Refusals:** a `storeView` parent, a child larger than its parent, a scale below −D, turn 48, and a fractional `at`.

**15 mutants**, each one replaced string written to a numbered temp file and run through the first eight scenes and the 40-child scene. All are caught.

- **The sketch's seven:** lift, misaligned, scale-floor, untransposed, outside-solid, room-unclipped, fill-unturned.
- **Eight new:**
  - the place memo forgetting z;
  - a node the cube's edge cuts taken as solid (`!clipped` dropped);
  - coarsening by the *all* rule;
  - `enclosing` descending through a z straddle;
  - a flipped axis's bounds keeping their low corner;
  - one import a store;
  - the preparation memo forgetting the turn;
  - a child's room not scaled up.

**One mutant lived at first**: the bounds one. Bounds that are too wide are only a looser filter, and both specimens in the sketch's scenes are nearly centred in their cubes, so the wrong bounds still held the content. A third child, an R = 24 specimen well off centre in its 64 cube, catches it: the room check finds a room that isn't empty.

The sketch's two equivalent mutants stay out of the test, with comments saying why:

- **Sharing a node the cube's edge cuts:** an aligned node is never cut.
- **Rounding a smaller child's room outward:** the room's corners already divide exactly.

### 1.1 The sketch after the move

`node experiments/scene-sketch.mjs`, run before the move and after it, on the same machine with the knight's D = 8 file. **Every count is the same**: nodes, new nodes and costs in §11.1's three tables, and probes, room saves and room finds in §11.2 and §11.3. Times moved, as they do from run to run (±10%), with one exception:

| 64 knights, upright | before (ms, flat / kit) | after |
| --- | ---: | ---: |
| on a 256 grid | 176, 198 | 121, 132 |
| on a 64 grid | 198, 216 | 131, 158 |
| on a 16 grid | 219, 249 | 149, 190 |

That's the import memo. The sketch pruned and imported the knight's 10,725 nodes for every one of the 64 placements, and that was a third of an aligned scene's bake. Unaligned and turned scenes are dominated by the cut itself, so they didn't move.

Section a prints a line pointing to the test where its mutants' table was.

## 2. The scene field (2026-11-10)

**What it is.** `sceneField(store, base, list)` in [scene-core.js](../scene-core.js): a colour field over a baked scene. Each entry of `list` is a placement as the bake left it:

- `T`, the prepared child (`prepared(store, p).id`, turned and scaled, level D + scale) in the parent's store;
- `D`, `at`, `turn`, `scale`;
- `colour`, the child's field in its own frame, or null for a child with no colour.

A baked child's field is `createBaked` over the **parent's** store, with the skin's id from `importWorld` (step 1 imports the skin alongside the shape for this).

**How a sample is answered.** For the centre of a level-l parent cell:

1. **The owner** is the latest placement with a solid voxel of its placed shape in the cell. Content bounds first, then `boxHits` on T at `at`. At l = 0 that's "solid at this voxel".
2. **The child's cell.** A level-l parent cell is a level l − scale child cell, clamped between a voxel and the whole child. When the cell's side doesn't divide `at`, the parent cell straddles child cells, and it takes the one holding its centre on the placed child's grid, clamped into the cube. Then back through the turn. Cells map to cells under all 48 elements, so that part is exact.
3. **The child answers for that cell.** A baked child gives its exact skin mean (`mean`, with its own fallback). A named child gives its field at the cell's centre, with the child's level, so a scene could be a child of a scene.

No owner: the base field, at the point, with the level. A colourless owner also takes the base, and hides whatever is under it.

**The sample's level** is new in chunk-core: `meanUnder` asks `colour(x, y, z, level)` and lod 0 asks with 0. Every field before this one takes three arguments, so nothing else moved: attrs, job-core, baked-core and stream-core's tests all pass unchanged. `editedField` passes the level through to its base.

**What it refuses.**

- **A parent with `mean`** (a baked parent). The scene field has no `mean` of its own: a field with one is asked it at every lod, and a named parent has none to give. Forwarding a rounded mean would draw the parent's unplaced cells unlike the world alone. No baked world can be placed into yet, so it's refused rather than half done.
- **A colourless parent.**
- **A `T` whose level isn't D + scale.**

An empty list hands the base back, so undoing every drop draws the parent's own bytes.

**What's exact.** At scale 0 and lod 0, a placed baked child gives its own words: the test compares the aligned copy with the child drawn alone, voxel by voxel. Coarse and scaled-down cells get the child cell's exact skin mean, rounded to 8 bits, because a field returns rgb8. That's half an 8-bit step at most before cellAttr's mean and its one 6-bit quantization. The oracle rounds the same way, so the test compares words exactly.

### 2.1 The test

[test/scene-field.test.js](../test/scene-field.test.js), ~21 s, in `npm test`. The scene is the D = 8 kit with nine children:

- a baked child (`solidBaked`, D = 5) at scales −3, −1, 0 and +1, turned and off the grid, one aligned to 64, one hanging off the low edge with a mirror turn;
- a named child whose field folds in the level it's asked at, so a level that doesn't arrive shows; one copy hangs off the high edge at scale +1;
- a child with no colour, over two of the others.

The base is the kit's field with the level folded into blue, for the same reason.

**The oracle** shares only rgb8, attrOf8 and `rotateOcc` with the field:

- each placement is stamped on its own grid, and a cell's owner is found by brute force over the cell's voxels;
- the turn's map on cells is read off `rotateOcc` by four probes and inverted by listing every source cell, where the field reads PERM and the flip bits;
- the child's cell comes from integer arithmetic on doubled coordinates;
- baked means are baked-worlds.js's `oracleMean`;
- a word is a sum over the dense union's sub-cells, weighted by a count pyramid.

The union is held to the bake by root id first.

**Checked:**

- every word `expandChunk` emits, at lods 0–3, meanDepth 0–3, under any, shadow and adaptive (over 300,000 words);
- the field itself at sampled cells of every placement at levels 0–8, where the walk alone never asks (above level 6 a cell is larger than the block list's 64 block, §2.2);
- `fastChunk` against `expandChunk`, byte for byte, on every chunk;
- the placed child's own words at lod 0, against the child drawn alone;
- the level reaching every field, `editedField` passing it on, the empty list, the refusals.

**19 mutants**, 18 of scene-core.js's text and one of chunk-core.js's (`meanUnder` without the level). Each runs the sampled cells and four of the word cases. All are caught.

**Two traps on the way:**

- **Shared fields made four mutants look caught.** The first version built the baked fields once and reused them across every mutant's run. A baked field keeps its last walk (the path memo), and the "K not clamped" mutant asked it outside its cube, which left the walk wrong for the next run. Four later mutants (named: no level, base: no level, bounds not moved, meanUnder: no level) then failed at the same cell with word 0, not for their own reasons. Each run now builds fresh fields, and each mutant fails at its own cell.
- **One mutant lived:** bounds with only the low corner left unmoved. Bounds that are too wide are only a looser filter, as in step 1's test. The mutant now leaves both corners unmoved, which narrows them, and it's caught.

- **The block list's coarse-cell mutant lived at first.** None of the word cases asks above level 6, so the sampled cells now go to level 8, and every mutant runs them.

### 2.2 What it costs

`node experiments/scene-cost.mjs` (~1.5 min) runs the D = 10 kit with 1 and 16 baked stand-ins for the knight (`solidBaked`, D = 6, scales −1 to +1, turned) dropped near the middle. It runs every chunk of the world's cut at lods 0–2 through `fastChunk` (shadow, meanDepth 1), coloured by the kit's field alone and by the scene field. These are whole-world totals, one JS thread, on an idle machine.

| placements | lod | chunks | kit field (ms) | scene field (ms) | first version |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 0 | 1,368 | 4,990 | 5,105 (×1.02) | ×1.00 |
| 1 | 1 | 320 | 3,207 | 3,846 (×1.20) | ×1.22 |
| 1 | 2 | 40 | 687 | 875 (×1.27) | ×1.10 |
| 16 | 0 | 1,413 | 6,898 | 7,959 (×1.15) | ×1.51 |
| 16 | 1 | 320 | 3,522 | 5,164 (×1.47) | ×1.96 |
| 16 | 2 | 40 | 709 | 1,059 (×1.49) | ×1.88 |

- **The first version** tested every placement's bounds for every sample, so 16 placements cost 1.5–2× over the whole world, most of it in chunks no placement touches.
- **Now** the placements whose bounds meet the sample's 64-voxel block are kept, latest first, and rebuilt only when a sample lands in another block. A cell up to level 6 lies in one block, so the list is exact for it; a coarser cell takes the whole list. Two mutants hold this: a stale list, and the level cut-off moved to 9.
- **What's left with one placement** (×1.0–1.3) is mostly the wrapper's own cost per sample: copying the point, the block test, the call to the base. The kit's field is cheap, so a few tenths of a µs a sample shows.
- Run-to-run noise in the kit-field column is about ±15%: the 16-placement world's kit column took 6.9 s here against 6.5 s in the first run.
- The bake of 16 stand-ins took 0.5 s, all off the grid, so it's §11.1's "a knight off the grid" sixteen times over.

## 3. The scene log, the tail and the runner (2026-11-10)

**What it is.** The road a drop takes from the main thread to the chunk workers, built the way blocks travel (docs/edit-stream-log.md). Nothing on screen yet: that's step 4.

- **`createSceneLog(base)`** in [scene-core.js](../scene-core.js), with createEditLog's shape. `drop(store, D, { world, at, turn, scale })` bakes the child into the current root and returns `{ paint }` for `setRoot`, or null. `undo`, `redo`, `root`, `count`, `epoch`, `rootAt`, `placements()`, `delta()`.
- **`createSceneTable(store, fieldOf)`**, the worker's copy: `sync(delta)` and `field(base)`, which is `sceneField` over the live drops.
- **stream-core**: `createTailer(store, { …, scene })` adds `scene`, the log's delta, to every tail that has one. `createJobRunner`'s `tail` gives it to a table and rebuilds the colour from it. The pool and the worker needed no change, since a tail is posted whole.

**A drop is seven int32 words**: the world's index in the log, `at` (three words), the turn, the scale, and **T**, the prepared child's id in the parent's store. T is there because a worker can't compute it: `prepared` interns, and a worker holds a storeView. Its nodes are in the same tail's keys, ahead of it, so CLAUDE.md's ordering rule holds unchanged.

**Choices the plan didn't settle:**

- **A drop into solid rock is an op.** For a block, "changes no voxel" means "changes nothing", so it isn't an op. A child in rock leaves every node as it was but recolours what's under it. So a drop is an op unless it has no voxel in the world: an empty child, or one dropped wholly off the edge. That case returns null and keeps the redo steps, as a click that changes nothing does. The streamer already handles "same root, with paint" (stream-core §3: a root alone can't see colour), and a test drops a child wholly inside flat ground to hold it: the root doesn't move, the surface over it changes colour, and undo puts the ground's colours back.
- **Paint** is the child's content bounds, placed and clipped to the world, rounded out to level-6 blocks (plan §1.4). Inside the world that's exactly the box of the blocks holding the child's voxels. Off the edge it can be wider, since the bounds belong to the whole child: more jobs, never a wrong colour.
- **Worlds are registered on their first drop and never removed.** Undo takes the drop out, not the world. A delta carries the worlds a follower hasn't seen, and the epoch never restarts them, so a baked child's words cross once a world (plan §1.5). The log rewrites a baked child's `skin` to its id in the parent's store, since that's the store a worker's field reads.
- **One parent store a log.** T and the skin are ids in it, so a drop into another store is refused.
- **Blocks and drops in one world are refused by the runner.** "The latest op wins" needs one log for both, which is plan §4 Q3, still open. Wrapping either table around the other would make one of them wrong somewhere.
- **One field a world.** Every placement of a world shares its field. A baked field's path memo is right in any order of asks (baked-core.test holds that); it's only slower when asks jump between copies.

**One fix on the way.** `drop` checked the store could intern only inside `bakeScene`, after `prepared` had already tried to import into it. So a storeView parent failed with "store.importKeys is not a function". `drop` now checks first, with bakeScene's message.

### 3.1 The tests

[test/scene-log.test.js](../test/scene-log.test.js), ~14 s, in `npm test`. A D = 8 sphere and three children: `solidBaked(5)` with its words, a D = 5 child coloured by the torus's field, and a D = 4 child with no colour. Drops take the 24 proper turns (now and then a mirror), scales −1 to +1, and corners inside the world, hanging off an edge, or missing it.

- **The root** after every one of 70 random drops, undos and redos is the live drops baked from scratch. The live list is the file's own, on its own undo and redo stacks, and `placements()` is checked against it too.
- **Paint.** Each drop is also baked alone into an empty world and walked down to its level-6 blocks with `child` alone. Every block holding a voxel is painted, every painted block is in the world, and no block is painted twice. Inside the world the paint is the box of those blocks exactly. A drop that misses the world must be null, and a null drop must have no voxel in it. Undo and redo hand back the drop's paint.
- **The follower** takes deltas at random moments, as the tailer does (by epoch, count and worlds), structured-cloned as a worker would get them. Its list must be the expected one: T as `prepared(store, p).id`, D, `at`, turn and scale, with one field object a world. The baked words cross once. Its scene field is compared with one built from the expected list and fields of the file's own, at 1,000-plus sampled cells of every placement at levels 0–3, 300-plus of them in a child's colour.
- **The rules.** A lost delta throws, and so does a gap in the worlds. A new epoch has to start at drop 0. A drop naming a world nobody sent throws. Undo then a different drop leaves the same count, and the follower must end with the new drop.
- **Refusals:** a storeView parent, a second store, a baked colour whose skin isn't the world's, a child larger than its parent, turn 48.

**18 mutants** of the log's and the table's text, each run through all five suites, are all caught, each for its own reason:

- the epoch, undo's paint, redo's paint;
- the delta by count alone, every world in every delta, a world registered on every drop, the skin left in the child's ids;
- paint's high corner floored, not moved by `at`, not clipped to the world, one block a drop;
- an off-world drop made an op, a drop baked on the first root, T as the unturned import, a second store let in;
- the table letting a gap through, keeping its list across an epoch, swapping turn and scale.

**One mutant looked caught for the wrong reason at first.** The paint suite wanted more than five drops hanging off an edge. The generator picked each axis over the whole range in its "hanging" mode, so most of those drops landed inside anyway, and the suite failed on the core itself. That made every mutant "caught" by the same count. The hanging mode now puts the x axis over an edge, and each mutant fails at its own assertion.

[test/stream-core.test.js](../test/stream-core.test.js) gains seven tests, about 1 min of its run:

- **Tails against a fresh snapshot.** A runner fed tails at random through 60 drops, undos and redos is compared with a runner given the whole delta at once over a fresh snapshot. Records, pages and words are compared at lods 0–2, and more than 20 chunks must really draw a child's colour.
- **Same stamp, same bytes** with drops, on the terrain at lods 0–2, both kinds. At least one drop has to leave the root as it was, so paint alone is tested.
- **A drop into solid ground**, as above.
- **The twin.** Random drops, undos and redos on a flying eye with checkerboard kinds, on the ball and the terrain. Every frame keeps the invariants. At rest every chunk of the cut is byte for byte a scene baked from scratch in a store of its own, coloured by a scene field over fields of its own. The bake and the field have their own dense oracles in steps 1 and 2, so this one holds the road between: the log, the tails, the follower, paint and the flip. A drop the log refuses must bake to EMPTY alone.
- **One root a frame**, through a burst of drops on a still eye, and every flip a root the log held.
- **Blocks and drops in one world** throw.
- **6 mutants of the road** (stream-core.js's text: drops ignored by the runner, its first scene field kept, a child's field built at the parent's depth, the tailer not counting worlds, following by count alone, always asking from epoch 0). Each runs a quick fed-against-fresh check with an undo and a different drop between two tails, and all are caught.

**What isn't tested here:** real workers and the pool replaying tails to a restarted worker. Step 4's `sceneSelftest()` kills one part way, as `editSelftest()` does for blocks.

**Next: step 4**, the viewer (scene-plan §2). §4's questions are answered (2026-11-10): the recommended controls with only the four turns about y, the box centred on the hit, blocks in the kit after this goal, export off until `SCNE`.

## 4. The viewer (2026-11-10)

**What it is.** Edit mode in the kit: pick a world from the shelf, aim, left-click, and it's baked into the kit through the same transaction a block takes on clay. §4 of the plan settled the controls.

- **`B`** enters edit mode on the kit as on clay. The tool is the world's: clay takes blocks, the kit takes worlds (`W.edit.kind`, 'blocks' or 'scene'). `Tab` says why the other one isn't there: blocks in the kit wait for one log ordering both (plan §4 Q3).
- **Left** drops, **right** undoes, `Z` / shift-`Z` undo and redo.
- **The wheel**, or `-` `=`, sets the scale: ¼, ½, ×1, ×2, ×4, clamped to what fits (D_child + scale ≤ D_kit).
- **`Q` / `E`** turn a quarter about y (`Y_TURNS`, below). In the world tool they turn and don't fly; `WASD`, the arrows and the mouse still move and look.
- **`G`** toggles the snap between 16 and the voxel. 16 is the default.
- **Which world:** the "place" picker in the panel, beside the edit button, or `1`–`8` for the shelf's first eight.
- **The ghost** is the dropped world's content box where it would land, pale blue, drawn after the blit like the block outline. Orange when it can't land: on the eye.
- **The bar** says what a click drops, the turn, the scale and the snap (and whether it's snapping to a first copy), how many drops, and that they aren't saved.
- **The HUD's edit line** adds the bake's time for a drop: everything the log did on the main thread, the import, the preparation and the union.
- **No repeat.** A held button doesn't repeat in the world tool: it would drop a world every few frames.

### 4.1 Where a drop lands, in scene-core

The page aims; the decisions are pure and tested in Node, as edit-core's are for a block.

- **`dropAt(hit, box, { grid, ref })`.** `box` is the placed child's content box with its corner at 0, turned and scaled (childFrame's bounds for at = 0). Along the hit face's axis, the box's near side is the face, from the open side: on a floor it stands, on a wall it hangs, under a ceiling it hangs down. Along the other two its centre is the hit voxel's centre, rounded to a whole voxel, a half rounded up so the same hit always gives the same corner.
- **The snap to 16 is relative to `ref`**, the first live copy of the same (world, turn, scale) (`snapRef`), and moves only the two axes along the face, to the nearest ref + 16k. Along the face's axis nothing moves, so the copy still stands on the surface. Undoing the first copy hands the grid to the next one, which is on it already, so no copy moves (plan §3's trap). With no copy yet, or `G` off, it's the voxel snap.
- **`Y_TURNS = [0, 41, 5, 44]`** in dag-core's Oh encoding: the identity, x and z swapped with x flipped (x goes to z, z to −x), both flipped, then the other quarter. Each fixes y and is proper, so a statue stays upright.
- **Refused:** an eye inside the voxel it hit (no face, aimAt's rule), a box that would hold the eye (as a block on the player), an empty child, and a child too big at ¼. A drop with no voxel in the world is the log's null, and the bar says so.

[test/scene-drop.test.js](../test/scene-drop.test.js), instant, states each promise without the arithmetic (the nearest corner by `floor(v + 1 − mid)`, the snap as "≡ ref mod 16 and within (−8, 8] of the voxel snap") and checks 20,000 random hits, boxes, grids and references, then `snapRef` on a list with copies of other worlds, turns and scales, then the turns by `applyG` against `PROPER`. **7 mutants** of that text are caught: the box through the face, the snap along the face's axis too, the snap by floor, centred on the low corner, the last copy as reference, a reference that forgets the scale, and a turn that tilts y.

### 4.2 In the page

- **The kit's real store** (plan §1.1). On install, the assembler's pruned keys are imported into a `createStore()`. The import must give every node its own id, and the page checks it and throws if not, since a renumbered store would make every tail name the wrong nodes. The workers' snapshot is unchanged. The HUD's kit line says what it cost.
- **A shelf entry becomes a child once** (`childOf`): a `storeView` over its keys, with a baked entry's skin from its colour. The scene log registers worlds by identity and scene-core memoizes the import and the preparation by the child's store, so the second drop of a world imports nothing.
- **Aiming interns nothing.** The ghost's box is `childFrame` with the corner at 0, which walks the child's outer layer in its own store, memoized per (world, turn, scale). Only a drop grows the kit's store.
- **Aim is any distance.** A block's reach exists so what you click is drawn at lod 0; a world is seen from where it's dropped, so the world tool picks the first voxel the crosshair meets, however far.
- **The tailer carries poses** for the kit (it has them, for the pose colour mode), so new nodes have theirs.
- **Export and "add this world" are off** while drops exist (`hasEdits`), until `SCNE` (§4 Q4).

### 4.3 The tests

[test/browser/scene.test.js](../test/browser/scene.test.js) drives `sceneSelftest()`. Its children are made in the page and put on the shelf as an opened file's are: a sphere with its named colour (D = 6), the same sphere with those colours baked into its skin (bakedStep's), a torus (D = 7) and a blob with no colour.

- **Drops on a D = 10 kit** through `editStep('drop')`, the click's own path, from an eye 90 voxels over the topmost surface: random worlds, the four turns, ½ to ×2, either snap, with undos and redos between (a drop right after an undo is the epoch's trap) and no frames between some of them. A worker is killed half way. Every frame keeps `invariants()` with one root, and every root shown is one the log held.
- **A second copy snaps to the first**: the sphere twice, 0.2 rad apart, lands a multiple of 16 away along the face, and not on the first.
- **Byte for byte, raster only and ray only:** every drop undone is the kit's own frame (and its root and voxels, with export back on); every drop redone is the frame before; a **twin**, the live drops baked from scratch from the kit's keys in a store of its own and handed to fresh workers in one tail, is that frame too, and its root is `bakeScene` of the live list.
- **The baked sphere draws the named sphere's colours in place**: the named sphere dropped a quarter turned, its frame kept, then undone, and the baked one dropped at the same corner with every worker killed as it draws. The restarted workers must replay every tail, the baked words among them. The chunks round it must be lod 0, where a baked word and the named field at the voxel's centre are the same number.
- **On the main thread** (`?workers=0`), the same without the baked step.
- **Real input**: `B` in the kit, `Q` `E` `G` `-` `=` the wheel `2` `Tab`, a left click to drop, the right to undo, `Z` and shift-`Z`, the picker, `Esc`. `Q` and `E` don't move the eye.

### 4.4 What the runs said (headless Chrome, SwiftShader)

- **Every comparison is zero pixels**, raster and ray, with workers and on the main thread: undone against the kit, redone against edited, the twin against edited, the baked sphere against the named one (whose chunks were all lod 0, and which changed 3,734 of 19,200 pixels, so the comparison sees it). No invariant broke in about 13,000 frames a run.
- **The kit's real store costs 0.4–0.6 ms** at D = 10 (3,092 nodes) in the page.
- **The snap:** the second sphere, 0.2 rad over, landed (0, 16, −48) from the first. It hit a wall, so the face's axis was z, and x and y moved by multiples of 16.
- **Refusals are common in the D = 10 kit.** From 90 voxels over the lowest column, 10 of 22 aims in a run were "too close: it would land on the eye". The kit has no open ground at that size (the flattest patch 256 across still rises 240), so the crosshair often meets a wall near the eye, and a box hung off it reaches back to the eye. The refusal is right. Whether a drop on a wall should hang off it at all is a question of feel for step 5.
- **The test's own traps, all mine:**
  - The first spot, (300, 300), was a tower 943 high, so the eye stood over the world and most drops landed wholly outside it.
  - The drop loop moved the camera and didn't put it back, so "undone" was compared from another view (18,453 pixels off, with the root and voxels equal).
  - Killing every worker for the baked step killed the one already restarted, and a slot restarts once (stream-pool.js): one worker short at the end. The baked step now kills only those that can come back.
  - The HUD's bake line was read after an undo, which has none.
  - Random world choice dropped only two of the four children in one run. Each landed drop now moves on to the next world.
- **Two mutant pages**, both caught: the kit's tailer without the scene (the workers never hear of a drop), and the snap without its reference.
- **Times:** the workers test about 4 min, the main thread about 4.5 min, the input test about 2.5 min.

**Next: step 5** (plan §2): regenerate the knight's D = 8 and D = 10 files with colour, drop knights in the D = 14 kit at both snaps, turned, at ½ and ×2, screenshots, the bake's ms and nodes a copy against §11.1, what contact looks like, then your real GPU.
