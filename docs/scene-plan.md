# Placing a world in the kit: the plan (2026-11-10)

**The goal** (yours, scenegraph.md §12, round 3): pick any `.vdag` from the shelf, aim at the kit world in the stream viewer, drop it, and see it in its own colours. A drop snaps to the voxel or to 16. Undo takes it out.

**What's decided that this rests on** (scenegraph.md §11.0 and §12):

- **A dropped world is baked** into the kit's DAG (Q2). It sits on whole voxels. 1/256 is for overlays that move, which aren't part of this goal.
- **Turns are the 24 rotations, scales are powers of two** (Q3, Q4). The sketch builds both directions of scale: up by lifting every node, down by the *any* rule.
- **The placed world draws in its own colours** (round 3, Q2): its baked words, or its named field.
- **Snapping is to the voxel or to 16, relative to the other copies of the same world** (round 3, Q4). Both modes are offered.
- **Kit contact is left to be seen in use** (round 3, Q5). Contact costs a statue 20–26% of a copy.

**Where things stand.**

- `experiments/scene-sketch.mjs` has `bakeScene` and `compositeWorld`, held to a dense stamp and to each other, with 7 mutants as switches. Nothing imports it.
- The kit is built in workers and held on the main thread as a `storeView`, which can't intern. Edit mode needs a real store, so it works on clay and flat ground only (`W.edit`, built only for clay).
- The edit transaction (`setRoot` with `{ paint }`, the flip, tails to the workers) is built and tested for blocks. A placement can travel the same road.
- `editedField` wraps a field without its `mean`. CLAUDE.md warns that this matters for an edited *baked* world. Here the parent is the kit, whose field is named, and the baked field is the child's, so the warning doesn't bite (§1.6).
- The knight files in `test-3d-models/` predate the bake and carry no colour (`colour: null`, checked today). `mesh-vdag.mjs` bakes by default now, so step 5 regenerates them.

## 1. The design

### 1.1 The kit gets a real store

A bake interns nodes, so the world it lands in needs an interning store on the thread that bakes.

- **Recommended: the main thread, as clay does.** When the kit is installed, import its pruned keys into a fresh `createStore()`. Pruned keys are unique and children-first, so the import gives every node its old id: the map is the identity. The test asserts it, so the chunk workers' snapshot stays as it is.
- The cost is one hash-cons per node. That's 6,261 nodes for the default D = 14 kit, and a few hundred thousand with a large ornament library. Measure it in step 4, and build the store only on entering place mode if it shows.
- **Not recommended for the first version: a bake worker.** It would need a mirror of the kit's store, and it would have to be the only thread that interns. Anything the main thread interned meanwhile would shift every id after it. That includes a query that interns a solid node (`store.solid`). The bake is level-editor time, not frame time (§11.1: 0.1 s for a knight off the grid, near nothing for an aligned repeat, 0.5 s for a giant). So the main thread with a toast is the first version, and a worker comes later if the hitch shows.

### 1.2 A placement

```
{ world, at: [x, y, z], turn, scale }
```

- `world` is a shelf entry: its keys, root, D and colour.
- `at` is the child's cube corner, in whole parent voxels. It can hang off the parent's edge.
- `turn` is one of the 24 proper rotations, dag-core's Oh encoding.
- `scale` is 2^scale parent voxels a child voxel. It must satisfy D_child + scale ≤ D_kit.

This is the sketch's placement unchanged.

**The child is imported once per world, not once per drop.** The sketch prunes the child's keys and imports them on every bake. scene-core memoizes the import per (parent store, child store, root), so the tenth knight costs nothing to import. It imports the skin's root along with the shape's root, so a baked child's colour nodes sit in the parent's store too, under the parent's ids (§1.6).

### 1.3 Aim, ghost and snap

- **Aim** is edit mode's `aimAt` against the log's root. The hit voxel and its face give a plane.
- **Where the box lands.** The child's content box (`contentBox`, turned and scaled) is put against that plane on the hit's open side, centred on the hit in the other two axes. On a floor, it stands on the floor.
- **The ghost** is the content box's twelve edges, drawn the way the block outline is (`boxEdges`, after the blit, so `renderView`'s frames don't hold it).
- **Snap to 16.** The first copy of a (world, turn, scale) snaps to the voxel. Every later copy of the same triple snaps along the plane's two axes to the first one's corner plus a multiple of 16. It stays exact along the normal, so it still stands on the surface.
  - Relative, because §11.1 measured that alignment *between* copies is what's shared: 1.9% a copy at Δ = 16, 85% at Δ = 2.
  - Per (world, turn, scale), because copies of different turns or scales share almost nothing anyway (§11.1: 86–90%).
- **Snap to the voxel** is the other mode, on a key. I'd make 16 the default, since it's what makes repeats cheap.

### 1.4 The drop is an edit

A drop is `bakeScene(store, root, D, [placement])` against the current root, then a step of a log, then `setRoot(root, { paint })`: the same transaction, flip and undo as a block.

- **The log.** A scene log in scene-core with createEditLog's shape. Each undo step is a root and a placement count. An epoch moves on every undo, and `delta` gives what a worker hasn't seen. A placement is a fixed number of int32 words: world index, `at`, turn, scale.
- **Paint.** Ids can't see colour. If a kit voxel was already solid where the knight lands, the union leaves its node as it was, but its colour is now the knight's. So the step's `paint` is the placement's bounds covered by level-6 blocks, the chunk's side at lod 0. `createPaint.touch` marks each one, exactly as for a block. A knight is about 4 × 5 × 5 blocks, and a ×4 giant 16³. Undo and redo paint the same cover.
- **Blocks in the kit** (break and place) would need the same log, because "the latest op wins" orders blocks and placements together. That's not this goal. See §4 Q3.

### 1.5 The tail carries the scene

`createTailer` gains a `scene` field beside `edits`:

- the placements the worker hasn't seen (`delta`, by epoch and count, never count alone, the colour table's rule);
- and, the first time a placement names a world, that world's colour:
  - a named world: its descriptor;
  - a baked world: its skin id in the parent's store, and its words.

Words travel once a world, not once a drop. The new nodes, the child's and its skin's included, travel as any tail's keys do. So a worker has everything a job reads before any job names the new root: CLAUDE.md's ordering rule, unchanged.

`createJobRunner`'s `tail` builds the scene field over its base field the first time a `scene` arrives, as it builds `editedField` today.

### 1.6 Colour: the scene field

`sceneField(base, scene)` is a field like any other. At a point:

1. **Find the owner.** Take the latest placement whose *placed* shape is solid at the point. That's a point query of the prepared child (turned, scaled) at `point − at`, at most D_child steps. If none is solid there, the base field answers (the kit's).
   - Bounds alone would be wrong. A kit voxel inside the knight's box but outside the knight would take the knight's colour.
2. **Map the point** into the child's own frame: subtract `at`, divide by 2^scale, then back through the turn. That's the sketch's `toChild`, on a point.
3. **Ask the child's field** there:
   - **baked:** `createBaked` over the parent's store (the skin's nodes are there, §1.2), asked for its exact mean at the child level that matches the sample;
   - **named:** its descriptor's field, at the point.

**The sample's level.** `cellAttr` samples a field without `mean` at sub-cell centres, `meanDepth` levels down, and passes only the point. A parent cell of level l is a child cell of level l − scale. To ask a baked child's exact mean there, the field needs l.

- **Recommended:** `meanUnder` passes the sample's level as a fourth argument, `colour(x, y, z, level)`. Lod 0 passes 0.
- Every field today takes three arguments and ignores a fourth, so every existing world emits the same bytes. attrs.test, job-core.test and stream-core.test hold that.
- With it, a placed baked knight at lod 0 and scale 0 gives its own words exactly, and at scale −1 the exact mean of the skin under each parent voxel. At coarse lods it gives the exact skin mean of each sub-cell, weighted by the parent's counts, as named fields are.
- Without it, a coarse cell of a placed knight would sample one voxel per sub-cell, often an inside voxel that takes the fallback.

**The scene field has no `mean` of its own.** A field with `mean` is asked it at every lod, and the kit's named field has none to give. A cell that is half kit and half knight is sampled, like everything else named.

**Why the stamp rule still holds** ("a word reads only inside its own chunk's box", stream-core §2c):

- The rule exists so that a chunk's stamp and colour revision determine its bytes.
- A word for a cell the placement owns reads the child's data, which never changes, and the prepared child's nodes, which never change either.
- That cell lies in the placement's bounds, so its chunk is in the placement's paint. A later placement that takes it over paints it again.
- The baked field's fallback can climb outside the parent's chunk box in the child's frame, but only into the same immutable child.
- The test in step 3 is the one that settles it: "same stamp, same bytes" with placements.

**A child with no colour** (a shape-only file, like today's knights) takes the base field: it draws in the kit's colours. Step 5 replaces the knights with baked files. A gamut fallback in the child's frame is possible later.

**The ray path** reads the job's words (step 6's attribute heap), so it should need nothing. Check it in step 4's byte-for-byte frames, raster only and ray only.

### 1.7 What's not in this goal

- Overlays that move, 1/256 offsets, crews (§11.3, §11.4).
- Saving a scene. A `SCNE` section (§11.5) is the way, and until it exists, export and "add this world" are off while placements exist, as they are for edits (`fillShelf`).
- Colliding the fliers with a placement. They collide with the baked root already, through `actorWorld`'s rescue after a flip, since a drop is an edit.
- A grid for many overlays: baked children cost nothing per probe.

## 2. The steps

Each step ends tested.

1. **scene-core.js** (this session). The sketch's `bakeScene`, `prepared`, `placeRoot`, `lift`, `coarsen`, `compositeWorld`, `contentBox`, `childFrame` and `isSolidId`, promoted to a pure module. It imports `dag-core.js` and `actor-core.js` only. Its oracle is `test/scene-core.test.js`:
   - every bake against a dense stamp by root id, at D = 8;
   - the composite against the bake (boxes, fills, rooms);
   - fliers byte for byte, shuffled and with rooms off;
   - a storeView child, as a shelf world is;
   - the import's identity on a pruned store (§1.1);
   - mutants made from scene-core.js's text, each of which must be caught, with its text occurring exactly once.

   The sketch then imports scene-core and drops its copies and its `MUT` switches. Its tables must come out unchanged, nodes and probes; times move.
2. **The scene field.** `sceneField`, the point map, and `meanUnder`'s level argument. Every voxel's word through `expandChunk` and `fastChunk`, held to a dense oracle at D = 8, lods 0–3: a kit with placed children, baked and named, at scales −1 to +1 and several turns. Every existing world's bytes unchanged.
3. **The scene log, the tail and the runner.** `createSceneLog` in scene-core, `createTailer`'s `scene` field, and `run.tail` building `sceneField`. In `test/stream-core.test.js`: same stamp, same bytes with placements, random drops and undos on a moving eye resting equal to a world built from scratch byte for byte, and no frame mixing two roots.
4. **The viewer.**
   - The kit's real store (§1.1).
   - Place mode, with the ghost, the snap, the drop, undo and redo.
   - A world picker over the shelf.
   - Export off while placements exist.
   - `sceneSelftest()` in `test/browser/`:
     - drops on a D = 10 kit through real workers;
     - the frame byte for byte against a twin baked from scratch in its own store, raster only and ray only;
     - undo back to the kit's own frame;
     - one worker killed part way;
     - a baked child (the D = 6 sphere of `bakedStep`, whose baked colours are the named sphere's) drawing the named sphere's colours in place.
5. **Try it.** Regenerate the knight's D = 8 and D = 10 files with colour. Drop knights in the D = 14 kit, at both snaps, turned, at ½ and ×2. Screenshots into `docs/images/scene-*.png`, and readings in `docs/scene-log.md`: bake ms, nodes a copy, the flip's chunks and ms against §11.1's Node numbers, and what contact looks like. Then your real GPU.

## 3. Traps to watch

- **A store with two writers.** On the main thread, everything that interns runs in order, and the tailer ships what's new. A second thread interning would break the ids, which is why §1.1 keeps the bake here.
- **`isSolidId` on a real store calls `store.solid(level)`, which interns a solid node if there isn't one.** That's harmless: the tailer ships it like any new node. But it means a query can grow the store.
- **The place memo keeps growing.** `placeRoot`'s memo is keyed per store by (T, level, corner relative to the child), and it's what makes the 64 aligned knights 0.2 s instead of 4.5 s. It's never cleared, so it grows with every distinct cut. Count it in step 5. A held memo is harmless to correctness, since ids never change meaning.
- **Undo doesn't free nodes**, as for blocks: nothing prunes a live store.
- **Paint by bounds, not by shape.** Over-painting repaints chunks that didn't change. That costs jobs, never correctness. Under-painting would leave a kit colour on a knight voxel until something else repainted the chunk. So the cover is the bounds, rounded out to level-6 blocks.
- **The 16 snap is relative**, so the first copy decides the grid for its (world, turn, scale). Undoing the first copy shouldn't move the grid of the others: the grid's reference is the first copy still placed.
- **`D_child + scale ≤ D_kit`.** The sketch never baked a child larger than its parent. The viewer refuses one.

## 4. Questions

**Answered 2026-11-10** (your notes below each). Decided for step 4:

- Edit mode (`B`) on the kit, `Tab` between *block* and *world*. With *world*: left drops, right undoes, the wheel sets the scale (−2 to +2), `Q` / `E` turn about y, `G` toggles the snap between 16 and the voxel, and a "place:" picker over the shelf. **Only the four turns about y** to start.
- The box lands **against the face you aim at, centred on the hit** (§1.3).
- **Blocks in the kit wait** until after this goal.
- **Export stays off** while placements exist, until `SCNE`.

1. **Controls.** I'd put this inside edit mode (`B`) on the kit, with `Tab` switching the tool between *block* and *world*.
   - With *world*: left drops, right undoes, the wheel sets the scale (−2 to +2), and `Q` / `E` turn about y. `G` toggles the snap between 16 and the voxel.
   - The world comes from a "place:" picker over the shelf.
   - All 24 turns behind a modifier, or only the four about y to start?

[BPT: you recommendation sounds good, the four about the y axes is fine at first ]

2. **Where the box lands.** Against the face you aim at, centred on the hit, as §1.3 says. Or always on the ground under the crosshair (statues only)?

[BPT: I think it is best centered on the hit, I could be wrong but we have to pick one so I pick centered ]

3. **Blocks in the kit.** Once the kit has a real store, block editing there is nearly free. But the order between blocks and placements needs one log for both. I'd leave it for after this goal. Is that right?

[BPT: yes leave it until after this goal ]

4. **Saving.** Export stays off while placements exist, until `SCNE`. Is that fine for now, or is saving a placed knight wanted soon? Baking the root into a plain world file would be possible today, but without the knight's colours.

[BPT: fine we will wait until `SCNE` ]

*Overtaken 2026-11-27 (open-questions.md §1): a world with placements saves flattened, as a baked world, with no `SCNE`. Built: [save-edits-log.md](save-edits-log.md).*

## 5. Step 1, as built

See [scene-log.md](scene-log.md) §1. Step 2, the scene field, is §2 there, and step 3, the log, the tail and the runner, is §3. Step 4, the viewer, is §4: the landing and the snap went into scene-core (`dropAt`, `snapRef`, `Y_TURNS`) so Node holds them, and one tool a world (clay blocks, the kit worlds) until Q3's one log. Step 5, the try, is §5: the knight with colour in the D = 14 kit, pictures, what a drop costs in the page and in Node against §11.1, the place memo counted and given a floor and a cap, and four questions. One choice the plan left open: when `at` doesn't divide a coarse cell's side, a parent cell straddles child cells, and it takes the child cell holding its centre (exact at lod 0 and wherever the snap aligns).
