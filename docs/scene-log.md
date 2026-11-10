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
