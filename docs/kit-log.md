# The kit world: log (2026-11-03)

What happened while building the kit world from [kit-plan.md](kit-plan.md), in order, including the mistakes the tests caught. The readings are in [kit-findings.md](kit-findings.md), and the numbers in [kit-results.md](kit-results.md).

Your answers to the plan's §5:
1. **The look:** structural parts with specimen ornaments.
2. **Ground and gravity:** on by default.
3. **The default size:** D = 14.
4. **Go ahead** with decisions 1–9 as written.

## 1. kit-core.js

The sketch's builder had every choice inline: the build drew its random numbers as it composed. The colour field (decision 6) has to make the same choices in each chunk worker without the DAG, so the choices moved into a function of their own, **`kitPlan(desc)`**. It returns typed arrays: per level, per entry, 64 slots of (child index, Oh turn), plus the mask's name and whether the entry is grounded. `buildKit` composes the plan, `kitColour` walks it, and the test stamps it. The plan costs 0.01–0.2 ms at the default sizes, and 1.4 ms with libraries of 1,024, 256, 64 and 16. So each worker rebuilds it from the descriptor for nothing, and nothing has to be shipped.

The draws come in a fixed order: the mask, then the skyline's heights if the mask is a skyline, then each filled slot's child and turn, slot by slot. Adding a draw anywhere moves every later choice, which is why CLAUDE.md pins the page's kit.

**The composition is the sketch's.** With the ground off, the D = 12 kit is the sketch's `struct` variant exactly: 6,273 nodes and 1,167,585,686 voxels. The only difference between the two is the masks the higher levels choose from.

**The ground** (decision 4, your answer 2) is built as nested floors:
- some entries of every level are *grounded*: their mask fills the whole bottom layer, and each bottom slot holds a grounded entry of the level below, turned only about y;
- level 0's grounded parts are the block, the slab and the step, which are all solid for y < 4;
- so a grounded world is solid for its bottom 4 voxels, edge to edge, at every D. Whatever stands on that floor stands on floors at every scale.

Half of each level's library (rounded up) is grounded, and the top entry always is. The top two levels place all their children upright, so the large structure stands up. Below that, every slot except the floors keeps all 24 turns, which is where the Oh classes fold the copies back.

**Two new masks** for the grounded top:
- **court:** a floor, a low wall round it, and a tower in the middle;
- **skyline:** a floor with a column of hashed height, 0 to 3 slots, on each of its 16 cells.

The skyline is the only mask drawn from the entry's hash. The grounded top picks among pillars, court and skyline. The level under it picks among tower, pillars, arches and frame: no cross, and no slabs, whose top ring would hang on air.

**Libraries go up to 1,024 per level, with a measured budget.** Plan decision 5 asked for "unique", every slot its own assembly, up to a node budget. Built literally, that's 32^(L−1) entries, past any budget at D ≥ 12. So the knob is the library size instead, from 1 (a pure IFS of parts) to 1,024, and the build throws past 4M nodes, checked after each entry.

It won't throw at any size the controls allow. A turned entry shares all its turned descendants with every other turn of them, because they're hash-consed. So the store is bounded by about 24 × (the parts' nodes + 9 per library entry). The largest measured kit, libraries 1,024, 256, 64 and 16, is 222,949 nodes, built in 0.5 s.

## 2. The floor bug the test caught

The first `kitPlan` marked a slot as a floor when `s < 16 && y === 0`. Slot s is x + 4y + 16z, so `s < 16` is the z = 0 row only. Only 4 of each grounded entry's 16 bottom slots were floors; the other 12 drew any child with any turn.

Two tests failed: the plan test ("floor slot 16 holds 5, not a floor") and the ground test (a hole in the ground). The dense stamp passed, because it stamps whatever the plan says. **This is the case the project's rule is about:** a stamp of the plan checks the composition, not the plan's promises, so the promises need tests of their own (CLAUDE.md, "a new kind of row needs an independent count or geometry check").

## 3. The tests, and five mutants

`test/kit-core.test.js` takes about 4 s. The oracle shares nothing with kit-core's composition, turns or colour walk. It composes affine maps from dag-core's `applyG` about each child's centre, plus the slot's corner, and uses them in both directions:
- **forward**, a dense stamp at D = 8 (three kits, ground on and off): voxel for voxel, the canonical id, and the colour of every solid voxel;
- **inverse**, 200,000 sampled points at D = 10 and 12 (half of them in the bottom sixteenth, where the ground is): the voxel and its colour.

The other tests cover the plan's floors and upright levels at every D, the solid y < 4, children-first ids, the prune (exactly what the root reaches), determinism, and the descriptor.

Five planted mutants, each caught:

| mutant | failing tests |
|---|---|
| octant bits swapped in `compose` | stamp, inverse walk, ground |
| the turn dropped (`below[c]` for `transform(below[c], e)`) | stamp, inverse walk |
| the colour's unturn without its flip | stamp, inverse walk |
| the colour walk stopping one level early | stamp, inverse walk |
| floors turned any of 24 ways | plan, ground |

## 4. The colour field's cost, and a frame cache

`kitColour` walks L − c levels per point. The first version read `plan.levels[l].child` inside the walk and took 141 ns per point on a 64³ run of voxel centres. The sphere's field takes 100 ns on the same run. With the per-level arrays hoisted it took 44 ns.

**That still made colour most of a kit job.** The first full run of `kit.mjs` put the median records job with colour at 30 ms at the D = 14 street. `stream.mjs`'s jobs, which carry no colour, take 6.4 ms there. Colour costs the sphere 1.4× ([attrs-results.md](attrs-results.md) §2); here it was almost 5×. The reason is density: the kit's chunks hold ~16,000 records each, and the mean behind a coarse record asks the field 8 points. Interactivity was your first criterion, so I fixed it rather than noting it.

**The fix is a frame cache.** Every slot of every level is aligned, and a turn about a child's centre maps its aligned cells to aligned cells. So level-c entries sit on a world-aligned grid of their own side, and each world cell of that side is one entry under one map, u = uq + M·(p − q):
- q is the cell's centre and uq is where the walk takes it;
- M is a signed permutation, read off the walks of q + x, q + y and q + z;
- the cache is direct-mapped with 4,096 lines. A miss walks 4 points; a hit is 9 multiply-adds;
- every value is an integer or a half, so the map gives exactly the walk's answer, and the test still compares colours exactly.

Three more mutants (a column of M negated, the cache key ignored, q off by half a cell) are each caught by the stamp and the inverse walk.

Results:
- the micro-benchmark went from 44 to 22 ns;
- the D = 14 street's median job went from 30 to 15.8 ms with colour, 6.3 ms without. The whole cut on one thread went from 15.6 to 9.0 s;
- the D = 16 street's median job is 21.0 ms with colour, 7.4 without.

What remains is mostly chunk-core's coarse mean (8 sub-cells per record, each with a count lookup and a call), which every world pays; the field is about 3 ms of a chunk now.

## 5. The viewer

- The world `kit:<seed>`, with depths 10 to 16. The plan offered 12, 14 and 16; I added 10 because the self-test needs a world SwiftShader converges on quickly.
- The kit's controls: library sizes (comma-separated, bottom up), ornaments, ground, and colour frame (the level whose frames the gamut is read in). They rebuild after 250 ms.
- **The eye stays put on a rebuild.** I added `loadWorld('keep')` for this, because the point of a live control is to see the change in place. A new depth is a new world size, so that one still resets the view.
- The permalink is `?kit=D,libs,ornaments,ground,colourLevel`, with the libraries joined by dots: `?kit=14,8.6.4.3,4,1,2` is the default.
- The build runs on the main thread (decision 1): 40–50 ms at D = 14 and 16.
- Poses (the pose colour mode) are computed for stores up to 300,000 nodes. The default kits have about 7,000.
- `streamSelftest` has a sixth phase: a D = 10 kit is built, streamed and converged. `stream.test.js` pins it to Node's 76,250,785 voxels, 3,092 nodes and 290 Oh classes, and requires colour words, which shows the workers rebuilt the field from the descriptor alone.

## 6. What the viewer showed (SwiftShader screenshots)

- **Street level is what the plan hoped for** ([stream-kit-street.png](images/stream-kit-street.png)): assemblies at every scale, each a patch of colour turning with it.
- **The default view (outside the corner) is coarse.** At D = 14 the cut from there is 17 leaves at lods 6–7, so the kit shows as 64-voxel cubes, and the level-2 colour frames average to confetti at that size.
- **At D = 16 the far view is grey** ([stream-kit-d16.png](images/stream-kit-d16.png)). Its coarse cells (lods 8–9, 256 and 512 voxels) are as big as the level-2 frames, and the mean of a whole gamut is grey. A grey sample in an empty slot (the field's value where there are no voxels, which a coarse mean's sub-cell centre can hit) pushes it further.

This is the gamut colour seen at a scale coarser than its frame, not a bug. The colour frame control fixes it by hand (level 4 from outside reads as large gradients: [stream-kit-default-level4.png](images/stream-kit-default-level4.png)). Whether the colour should do that by itself is a question for you, in [kit-findings.md](kit-findings.md).

## 7. A street eye inside a solid

The experiments' street view is a fixed fraction of the side, (0.02, 0.12, 0.02), and at D = 12 that point is inside a solid: the first run of `kit.mjs` reported a clearance of 0. `rays.mjs --quick` then had every pixel covered at t = 0, so its bounded numbers collapsed to nothing.

The three experiments now raise the eye a 256th of the side at a time until it's at least 16 voxels clear. At D = 14 and 16 the fraction was already clear (101 and 287 voxels).
