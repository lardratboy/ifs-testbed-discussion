# The scatter world: block-showroom specimens on a terrain

*Proposed 2026-11-01; **approved 2026-11-02**, with every question answered ([below](#questions)): 1,024 specimens at D = 12, the 24 rotations, resting on contact, on `hills`. **Built 2026-11-02**, all six phases: the answers are in [scatter-findings.md](scatter-findings.md), the story in [scatter-log.md](scatter-log.md). Two departures, both logged: the fingerprint's cheap version had to go (log §3), and the page builds in workers of its own, not the chunk pool's (log §5). The plan's numbers come from a throwaway prototype (the sibling's `buildBlock`, this repo's `dag-core.js`), noted in [§ The prototype](#the-prototype).*

You asked for: **block-showroom specimens on a terrain, thousands of them, every one unique, each turned by a random rotation, sitting at true ground height.** This plan builds that as **one more world for `stream-viewer.html`**: a single DAG holding the terrain and every specimen, streamed, rastered and traced by the engine as it stands.

That is the difference from the parked [lattice plan](lattice-plan.md). The lattice is endless and rootless, its content arrives in pieces, and it needs a forest streamer, count-grid summaries and three job kinds. The scatter world is finite and static. It is built once, and then everything downstream (`stream-core`, the workers, records, pages, the path rule, the stencil) runs unchanged and already tested. The only shared part is the lattice plan's phase 1, **the port of block-showroom's generator**, which this plan does first, so the lattice would start one phase ahead if it's ever picked up.

It also tests what neither the rows nor the shapes do:

- **unique content.** A testbed row is a few hundred nodes for 65,536³ voxels, and a shape's surface repeats itself. A thousand unique specimens don't share much, so this is the DAG's worst case: about 1,400 nodes, ~62 KB of snapshot, per specimen. A raw 64³ bitmask is 32 KB;
- **small sparse objects on a dense surface**, the case the path rule and the [stencil](stencil-pass.md) were built for: specimens are 14.5% full (median), and the ground under them is solid.

## The facts that shape it

1. **A specimen is built whole, as a dense 64³ job** ([lattice-plan.md](lattice-plan.md), "the two facts"). `buildBlock` keeps the `density · n` highest field values over the whole envelope. At R = 64 that takes **12.4 ms median, 15.9 mean, 70 max** in Node on this machine, so 1,024 specimens are ~16 s of one core.
2. **Arbitrary positions don't align with the DAG.** A specimen at a random offset straddles up to 8 of the world's 64³ nodes (6.3 on average, measured). Its nodes can't be reused from a standalone build: the world has to intern it again at its offset. That costs **~1,390 nodes per placed specimen**, against 1,300 standing alone.
3. **Uniqueness isn't free.** Recipes 0–1,023 of the corpus sampler give only **1,020 distinct specimens**. Four pairs are identical, because the `p:` and `t:` fields ignore the 64-bit seed: same traits and density, same specimen. One pair even differs in its lift (`extrude` against `weighted` on `t:cross`). So "every one unique" needs a check, not just distinct recipe numbers.
4. **The 24 rotations of the cube are exact on the voxel grid**, and they keep a 64³ box a 64³ box. Any other angle would resample the voxels.
5. **Everything is one snapshot per worker.** The pool posts the DAG to each worker by structured clone, at ~45 B a node (keys, counts, poses). At 1,024 specimens on a D = 12 terrain that's **1.83M nodes, ~79 MB per copy**, five copies with the main thread's.

## Decisions

| # | Decision | Why |
|---|---|---|
| 1 | **Port the generator into `specimen-core.js`** (pure, no imports): the [lattice plan](lattice-plan.md)'s decision 1, occupancy only (no orbit, no meshes). It is checked byte for byte against the sibling's `buildBlock`, with FNV goldens recorded here for runs without the sibling (its decision 16). The corpus sampler (`sampleRecipe`, `hash32` verbatim from `recipe.js`) moves in beside it | You ruled earlier that block-showroom is parts and oracle only, never imported at run time. The page's workers must build specimens themselves |
| 2 | **Unique means unique up to rotation and mirror.** Recipes are taken in order n = 0, 1, 2, …; a specimen whose **Oh fingerprint** matches an earlier one is skipped. The fingerprint is the minimum, over the 48 elements of Oh, of an order-free 64-bit hash of the transformed voxel set (8.8 ms a specimen, measured; a cheaper orbit-histogram fingerprint was tried and merged different shapes, [log](scatter-log.md) §3) | With rotations in play, "unique" has to mean no two placed specimens are the same shape however they're turned. Classes from `createClasses` would say this exactly, but class ids are local to a store, and the specimens are built in different workers. The fingerprint is store-free. Its oracle is `createClasses` in Node: equal fingerprints ⇔ equal classes, on a sample that includes the four known duplicate pairs |
| 3 | **Rotation: one of the 24 proper rotations** (Oh elements with determinant +1), uniform, from the placement's hash | Fact 4. Mirror images aren't rotations, and other angles aren't exact ([question 2](#questions)) |
| 4 | **Placement: a jittered grid.** Cells of pitch P = 128 voxels in x and z; one specimen per cell, its 64³ box at a random offset in [4, P − R − 4] on each axis. At D = 12 that is **32 × 32 = 1,024 specimens**; at D = 11, 256; at D = 13, 4,096 | No two boxes overlap (a gap of at least 8 voxels), with no rejection sampling. A voxel's cell is `floor(x / P), floor(z / P)`, so the colour field finds the specimen over a voxel in O(1). Specimens per world follow D; `?pitch=` can make it denser (P ≥ 72) |
| 5 | **Ground height: resting on contact.** After rotation, for each occupied column of the specimen, its lowest voxel must sit above the terrain's top voxel in that world column. The offset is the smallest one that satisfies every column, so **no voxel is buried and at least one voxel stands directly on the ground**. The terrain's top voxel per column comes from the shape's own `inside()` at voxel centres, the expression `fromField` decides voxels with, by binary search up the column | "True ground height", read literally: the specimen sits on the voxels the DAG really has, not on a smooth surface or a 64-grid snap. On a slope the downhill side overhangs ([question 3](#questions)) |
| 6 | **A gentler terrain: a new shape, `hills`**, in `experiments/shapes.mjs`. It's the terrain's fbm and colour ramp with the height scaled by 0.4, so the median slope is ~0.18 voxels a voxel, not 0.46, with its own Lipschitz bound (√(1 + 2·1.35²) ≈ 2.2) | The terrain's slope doesn't change with D: sampled at 20,000 points, its median is **0.46** voxels a voxel, its 90th percentile 0.86 and its maximum 1.8. A 64-wide specimen resting on the median slope overhangs its downhill edge by ~30 voxels, half its height. On `hills` that's ~12. As a shape, `hills` gets `dag-core.test.js`'s dense check for free, and it can be viewed alone ([question 4](#questions)) |
| 7 | **The world is one DAG: terrain ∪ specimens.** Three new `dag-core` operations: `union(a, b)` (memoized, hash-consed: `EMPTY ∪ x = x`, `FULL ∪ x = FULL`), `graft(root, D, k, blocks)` (rebuilds only the paths down to the level-k positions in `blocks`, unioning each block in), and `importKeys(keys, roots)` (interns another store's nodes, in id order, so ids stay children-first). Each specimen becomes ≤ 8 level-6 blocks. The prototype grafts 6,423 blocks onto the terrain in **37 ms** | `stream-core`, `chunk-core`, `ray-core` and the viewer all take a single (store, root, D). With one DAG they need no change, and every test they have still covers this world. `union` is also the general tool a later "place" or "edit" step will want |
| 8 | **Specimens are built in the pool's workers; the main thread only merges.** A new worker message `specimen` takes a range of recipe numbers and the world descriptor, and for each recipe builds, fingerprints, rotates, finds the contact, splits into blocks and interns them in a worker-local store. It returns the store's keys, the blocks' roots, and each specimen's fingerprint and offset. The main thread imports (`importKeys`), drops duplicates **in recipe order** (so the world doesn't depend on which worker finished first), grafts, and counts | On one core in the prototype: builds 15 s, splitting and `fromDense` 6.7 s, rotation and contact 3.3 s, on a contended machine. Over four workers that is roughly 6–7 s; the merge is about 1 s. The target is **under 10 s to the first frame at D = 12**, with a progress line in the HUD. Workers over-build ~1% of recipes to cover the skipped duplicates |
| 9 | **No poses for the scatter world** (`classes` skipped; records carry pose 0, so colour by pose is grey) | `createClasses` took 6–11 s on 1–2M nodes, on the main thread. Poses only feed the pose colour mode, a debugging view. Parked: compute them in a worker after the first frame |
| 10 | **Colour: a `{ kind: 'scatter', … }` descriptor** in `colours.js`, carrying the placement table (per cell: recipe n, rotation, offset; ~20 KB at 1,024). The field is the `hills` colour, except inside a specimen's box and above the ground, where it is **block-showroom's gamut colour**: the voxel's position in the specimen's own unrotated frame, over R, as RGB, so the colour turns with the specimen | Step 6's rule: colour fields are named, not shipped. The gamut colour is the showroom's own default look, and it's a pure function of the placement, so the field needs no occupancy. Its oracle is a dense one in `test/attrs.test.js`, as for the shapes |
| 11 | **The viewer: a world `scatter:<seed>`** with depth 10–12 (64 to 1,024 specimens, 13 if [question 1](#questions) allows) and a default eye a few specimen-heights over the field. The default path stays **by density** with the stencil | It's the view the stencil was built for: near specimens drawn as cubes, far mixed chunks traced where the rule says so, and the ray pass only on their pixels |
| 12 | **`stream-core.js` doesn't change** | The scatter world is one more (store, root, D). If it needs a streamer change, that's a finding |

## What gets built

1. `specimen-core.js` (pure, no imports): `buildSpecimen(recipe, levels)` → `{ occ, R, filled }`, `sampleRecipe`, `GROUPS`, `ARCH_NAMES`, `FIELD_NAMES`, `LIFT_NAMES`.
2. `dag-core.js`: `union`, `graft`, `importKeys`.
3. `experiments/shapes.mjs`: the `hills` shape.
4. `scatter-core.js` (pure; imports `dag-core.js`, `specimen-core.js`, the shapes):
   - the descriptor `{ seed, D, pitch, R }` → cells and their rotations and x/z offsets;
   - `rotateOcc`, `fingerprint`, `contactOffset`, `splitBlocks`;
   - `specimenJob(desc, n)`, what a worker runs for one recipe;
   - `buildScatter(desc, { jobs })`, the whole build on one thread (Node, tests, the pool's fallback).
5. `colours.js`: the `'scatter'` kind.
6. `chunk-worker.js` / `stream-pool.js`: the `specimen` message, run before the world is posted. The pool only moves messages; the merge order is decided in `scatter-core`.
7. `stream-viewer.html`: the world entry, the build progress line, the default view.
8. Tests:
   - `test/specimen-core.test.js`: the port against the sibling's `buildBlock`, byte for byte, over a sample of every group, archetype, field and lift (it skips without `../block-showroom`), and against goldens (always runs);
   - `test/dag-core.test.js`:
     - `union` against a dense OR, on random pairs at levels 1–6 and with `EMPTY` / `FULL` / solid nodes;
     - `graft` against dense stamping;
     - `importKeys`: the same voxels, ids still children-first;
   - `test/scatter-core.test.js`:
     - **the world against a dense brute force**, voxel for voxel, on small worlds (D = 8 and 9, a handful of specimens): the terrain's `inside()` plus every rotated specimen stamped at its offset;
     - **the placement's promises** on the default D = 12 world: no specimen voxel inside the terrain; every specimen with a voxel directly on the ground; no two boxes overlapping; every rotation proper; every fingerprint distinct;
     - the fingerprint against `createClasses`, with the four known duplicate pairs as positive cases;
     - the merge's order independence: one worker against three (partitions in a different order) give the same root id;
   - `test/attrs.test.js`: the scatter colour's words against a dense oracle;
   - `test/stream-core.test.js`: a simulated flight over a small scatter world, every frame through `frameChecker`;
   - browser: `stream.test.js` switches to a scatter world (real workers, the `specimen` jobs, convergence), and `ray.test.js` gets a fifth case, scatter by density, through every probe including `maskProbe`.
9. `experiments/scatter.mjs` → `docs/scatter-results.md` and `docs/data/scatter.json`, run on an idle machine:
   - build time per phase and per D;
   - nodes and snapshot bytes per specimen and per world;
   - duplicates skipped;
   - on the default views: what the path rule traces, records and pages, and the stencil's marked share and steps.
10. Notes: this plan, `docs/scatter-log.md`, `docs/scatter-findings.md`, `docs/README.md`, CLAUDE.md.

## Phases

Each ends green:

1. **The port** (`specimen-core.js`, oracle, goldens) and build times at R = 64. This is the lattice plan's phase 1 too.
2. **`union`, `graft`, `importKeys`**, each with its dense oracle.
3. **`hills` and `scatter-core`** in Node on one thread: placement, fingerprints, rotation, contact, split, graft; the dense world oracle and the placement's promises. Then the first real numbers: nodes, bytes and time at D = 10–12.
4. **Colour**: the `'scatter'` descriptor and its oracle.
5. **The page**: the `specimen` jobs in the workers, the merge, the world entry, progress, both browser suites.
6. **Measure** (`experiments/scatter.mjs`), write the findings, and ask you for a `?bench` on the default view.

## The prototype

`buildBlock` from the sibling, specimens 0 … N − 1 of the corpus sampler at R = 64 (`bin6`), a random proper rotation each, dropped on the existing terrain shape at D = 12 on a jittered grid, split into level-6 blocks, `fromDense` each, unioned and grafted onto the terrain. Node 22 on this machine. A headless-Chrome test suite was running at the same time, so the times are upper bounds; the counts aren't affected. The prototype isn't kept: phase 3's `scatter-core` and `experiments/scatter.mjs` replace it.

| N | terrain nodes | specimen nodes | total | snapshot (45 B a node) | blocks |
|---|---|---|---|---|---|
| 300 (pitch 227) | 371,336 | 416,366 | 800,167 | 34 MB | 1,897 |
| 1,024 (pitch 128) | 371,336 | 1,423,411 | 1,833,833 | 79 MB | 6,423 |

At N = 1,024, single-threaded (ms): terrain 10,887; builds 15,177; rotation 1,842; contact 1,427; split and `fromDense` 6,726; graft 37; counts 105; classes 11,162. Uniqueness, separately: 1,024 standalone specimens, 1.07M nodes, 1,020 distinct roots and 1,020 distinct Oh classes; classes took 6.1 s.

## Parked

- **Poses** for the scatter world, computed in a worker after the first frame (decision 9).
- **A shared snapshot** (`SharedArrayBuffer`), so that five copies become one. It needs cross-origin isolation (COOP/COEP headers from `serve.py`), and it's the lever if you want D = 13 ([question 1](#questions)).
- **Orbit colour** (the showroom's other mode), which needs the port's orbit half.
- **Mirror images and free yaw** (decision 3).
- **Specimens at other sizes** (R = 32 or 128), or several sizes mixed. R = 64 is the showroom's `MAX_R`.

## Questions

*Answered 2026-11-02: (1) 1,024 is fine ("might even be overkill"); (2) the 24 rotations; (3) left to me: resting on contact, as decision 5 has it, since it buries nothing and `hills` keeps the overhang to ~12 voxels; (4) `hills`.*

1. **How many, against memory?** The default is D = 12: 1,024 specimens, ~79 MB of snapshot in each of five copies (~400 MB), and a ~10 s build. D = 13 would be 4,096 specimens, ~300 MB a copy: that needs the shared snapshot (Parked) and ~30 s of build. Is 1,024 "thousands" enough for a first version?
2. **Rotations: the 24 proper ones only?** Adding mirror images (all 48 of Oh) doubles the variety but isn't a rotation. A free yaw angle would resample each specimen's voxels, so it wouldn't be the same specimen any more.
3. **On a slope, rest or bed?** Resting (decision 5) buries nothing, and the downhill side overhangs, by ~12 voxels across a 64-wide specimen on `hills`' median slope. Bedding would sink each specimen to its footprint's mean ground, burying the uphill side. Or flatten a pad under each one.
4. **`hills` or the existing terrain?** The existing one is 2.5 times steeper, so resting specimens would overhang by ~30 voxels on its median slope and ~55 on its steep tenth (decision 6).
