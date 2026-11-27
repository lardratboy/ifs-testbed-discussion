# The scatter world: findings

The reading of [scatter-results.md](scatter-results.md) and the scatter rows of [ray-results.md](ray-results.md). The decisions are in [scatter-plan.md](scatter-plan.md), and what happened on the way is in [scatter-log.md](scatter-log.md).

## Re-run, 2026-11-27: the crust took away what the stencil was built for

**The scatter is no longer the stencil's showcase.** [scatter-results.md](scatter-results.md) and the scatter rows of [ray-results.md](ray-results.md) were regenerated on 2026-11-27 ([maintenance.md](maintenance.md) §5). Since 2026-11-20 `hills` is a 2-voxel crust, not a deep slab. The full chunks under the field, which the rule by occupancy traced (134 of 607 on the default view, below), are gone: the rule now traces **1 chunk of 208**, the stencil marks 0% of the pixels, and the view is 1.40M record cubes in 6.4 MB (1.39M in 7.7 MB on the 2026-11-04 run). Raster only is 208 chunks and 1.43M cubes (607 and 2.02M). No decision rests on it: the viewer has drawn raster only by default since 2026-11-09, and §5's benches stay what they measured, on the old world.

**The specimens are the same and the ground got bigger, not smaller.** D = 12 still holds 1,024 specimens at 1,382 nodes each. The voxels fell from 28.1 billion to 77 million (at D = 10, 441M → 4.7M), because the ground's inside is gone. But the ground's nodes rose from 228K to **273K** (16% of the world, from 13%), and it builds in 7.1 s, not 5.2. A crust has two surfaces, its top and its underside, where a deep slab had one surface over a single full node a level. The snapshot is 70.8 MB (68.9). The rest of this doc is the 2026-11-02/04 reading, kept as written.

| D | voxels | nodes | ground nodes | snapshot MB | ground s | total s |
|---|---|---|---|---|---|---|
| 10 | 441M → 4.7M | 113,004 → 118,232 | 22,543 → 27,796 | 4.7 → 5.0 | 0.3 → 0.4 | 2.5 → 2.6 |
| 11 | 3.5G → 19.0M | 432,230 → 447,849 | 73,613 → 89,158 | 18.1 → 18.8 | 1.2 → 1.8 | 8.8 → 9.2 |
| 12 | 28.1G → 77.2M | 1,643,104 → 1,688,222 | 228,490 → 273,235 | 68.9 → 70.8 | 5.2 → 7.1 | 34.6 → 35.6 |

The default view at D = 12 (`rays.mjs`, the CPU twin at 160 × 120), then → now:

| split | raster / ray chunks | cubes | MB | marked | steps, full → stencilled |
|---|---|---|---|---|---|
| raster only | 607 / 0 → 208 / 0 | 2.02M → 1.43M | 9.8 → 6.4 | – | – |
| density > 0.2 | 606 / 1 → 204 / 4 | 2.00M → 1.35M | 9.8 → 6.2 | 0% → 5% | 8.4 → 0.0, now 8.9 → 0.7 |
| **density by occupancy** | **473 / 134 → 207 / 1** | 1.39M → 1.40M | 7.7 → 6.4 | 6% → 0% | 8.8 → 0.8, now 8.5 → 0.0 |
| ray ≥ lod 3 | 475 / 132 → 171 / 37 | 1.43M → 1.31M | 7.2 → 6.3 | 29% → 30% | 16.0 → 10.9, now 16.2 → 11.2 |
| ray only | 0 / 607 → 0 / 208 | 0 | 2.9 → 2.1 | 84% | 34.4 → 33.2, now 34.9 → 33.6 |

## The short version

- **It's built and it streams.** `stream-viewer.html?world=scatter:1&depth=12` holds **1,024 block-showroom specimens on `hills`**. Every one is a different shape however it's turned (4 recipes skipped as repeats), each is turned by one of the 24 rotations of the cube, and each rests on the ground's voxels: none buried, at least one standing on it. It is one DAG, so the streamer, both paths, the attribute words and the stencil take it unchanged. `stream-core.js` didn't change.
- **Building it costs ~35 s of work, ~11 s on the page.** On one thread, 21.7 s goes to building and fingerprinting the specimens, 8.3 s to turning, resting and cutting them, and 5.2 s to the ground. The page spreads that over workers: **10.8 s** at D = 12 on 3 threads under SwiftShader.
- **Holding it costs ~60 KB per specimen.** That's 1,381 DAG nodes per placed specimen, and 1.64M nodes or **69 MB of snapshot** at D = 12 (pruned since 2026-11-03; 1,437, 1.70M and 71 MB before, [lattice3d-log.md](lattice3d-log.md) §8), copied to each chunk worker. Unique content is the DAG's worst case: a raw 64³ bitmask would be 32 KB.
- **The stencil does what it was built for here.** On the default view, the rule by occupancy traces 134 of 607 chunks and leaves 1.28M cubes of 2.02M. Their traced pixels are **6%** of the screen, and the march falls from 8.8 steps a pixel to **0.8**. The CPU twin predicted ~4.6 ms on your GPU, against ~7 ms raster only and ~7 ms with the full-screen pass. **Your bench (2026-11-02) said otherwise**: raster only 2.95 ms (my cube count wasn't culled to the frustum), by density 5.98, full-screen 5.88. The stencil saved nothing, most likely because the ray shader's `discard` makes Metal run the march before the stencil test. The pass no longer discards, and **the rebench confirms it**: by density **2.86 ms**, under raster only (2.98), with the ray pass on 1% of the pixels; the old discarding pass, same cut, 6.07. [stencil-pass.md](stencil-pass.md) §6–7 has both benches and the reasoning.

## 1. Building it

One thread, Node 22, idle machine ([scatter-results.md](scatter-results.md) §1):

| D | specimens | ground | pass A (build + fingerprint) | pass B (turn, rest, cut) | graft + counts | total |
|---|---|---|---|---|---|---|
| 10 | 64 | 0.3 s | 1.8 s | 0.5 s | 12 ms | 2.7 s |
| 11 | 256 | 1.3 s | 5.6 s | 2.0 s | 35 ms | 9.0 s |
| 12 | 1,024 | 5.2 s | 21.7 s | 8.3 s | 135 ms | 35.3 s |

- **Pass A is two builds per specimen**: block-showroom's own (9.7 ms median at R = 64) and the fingerprint (8.8 ms). The fingerprint is the price of "unique up to rotation". The cheap version, one pass over each voxel's orbit, merged two pairs of different shapes ([log](scatter-log.md) §3).
- **Pass B is mostly `fromDense`.** A specimen at a random offset straddles 6.6 of the world's 64³ blocks on average, and each is interned from a dense grid.
- **The graft is nothing**: 29 ms for 6,713 blocks at D = 12.
- **On the page** (headless Chrome, SwiftShader, 3 build threads), D = 12 builds in 10.8 s (pass A 7.9, pass B 2.9, the ground in parallel) and converges 7 s later. Your machine should do better with 4 threads and no SwiftShader in the way of the main thread.

## 2. Holding it

Pruned (2026-11-03; the unpruned counts were 3–4% higher):

| D | nodes | ground | per specimen | snapshot | per specimen |
|---|---|---|---|---|---|
| 10 | 113,004 | 22,543 | 1,413 | 4.7 MB | 61 KB |
| 11 | 432,230 | 73,613 | 1,401 | 18.1 MB | 60 KB |
| 12 | 1,643,104 | 228,490 | 1,381 | 68.9 MB | 59 KB |

- **The world is the sum of its specimens.** The ground is 13% of the nodes at D = 12. Specimens share almost nothing: they are unique, and at random offsets even their small subtrees land on different alignments.
- **The DAG costs about twice a bitmask here.** A placed specimen is ~60 KB of snapshot (44 bytes a node: 9 key words and a count); its 64³ box as raw bits is 32 KB. This is [hashcons-findings.md](hashcons-findings.md)'s result seen from the other side: specimens are porous, 14% full, and noise-like below 8³. The DAG pays where content doesn't repeat, and gets it back on ground, sky and anything that does.
- **Five copies.** The main thread and each chunk worker hold one, so ~360 MB at D = 12 with 4 workers. That's fine for 1,024 specimens. D = 13 (4,096 specimens, ~285 MB a copy) would want the shared snapshot that the plan parks.

## 3. Resting on the ground

A specimen rests on contact: the lowest offset at which no voxel is in the ground. How far its footprint's lowest ground lies below it ([scatter-results.md](scatter-results.md) §3):

| D | median | p90 | max |
|---|---|---|---|
| 12 | 8 voxels | 19 | 46 |

The median overhang is 8 voxels on a 64-voxel specimen, which reads as standing on a gentle slope. The worst tenth hang 19 or more over a dip, and one hangs 46. `hills` did its job: on the old terrain (2.5× steeper) the median would have been about 20. If the worst cases look wrong in the viewer, bedding (sinking each one to its footprint's mean ground) is a small change in `restingY` and its test.

## 4. Unique, and how

- **4 repeats in the first 1,028 recipes, all exact copies.** The `p:` and `t:` fields ignore the 64-bit seed, so the same traits and density give the same specimen. One pair even differed in its lift. No pair was a rotation or mirror of another, but the fingerprint would have caught one.
- **The fingerprint is checked against dag-core's classes**: over 1,040 recipes, 1,036 distinct fingerprints against 1,036 distinct classes, both ways.
- **Every placed pair is checked distinct** on the 64-specimen test world by `createClasses`.

## 5. The views

The CPU twin over the viewer's default view at D = 12, 160 × 120 (`node experiments/rays.mjs`, [ray-results.md](ray-results.md) §1 and §3). *cubes* are the drawn chunks' records, not culled to the frustum, so they overstate what raster draws on screen.

| split | raster / ray chunks | cubes | MB | pixels the ray pass runs on | steps a pixel, full screen → stencilled |
|---|---|---|---|---|---|
| raster only | 607 / 0 | 2.02M | 9.8 | – | – |
| density > 0.2 (the first rule) | 606 / 1 | 2.00M | 9.8 | 0% | 8.4 → 0.0 |
| **density by occupancy (the default)** | **473 / 134** | **1.28M** | 7.2 | **6%** | **8.8 → 0.8** |
| ray ≥ lod 3 | 475 / 132 | 1.43M | 7.2 | 29% | 16.0 → 10.9 |
| ray only | 0 / 607 | 0 | 2.9 | 84% | 34.4 → 33.2 |

- **The rule by occupancy traces the full chunks under the field**: ground below the surface, buried under raster chunks that hold the surface and the specimens. Their cubes leave the raster (−37%), and the stencil sees almost nothing of them.
- **Measured, 2026-11-02** (your bench, 2560 × 1357): raster only **2.95 ms** (895K cubes on screen, not 2.02M), by density **5.98**, full-screen pass **5.88**, ray only 14.49. The table below was wrong in both directions: raster far cheaper, and the stencil saving nothing. See [stencil-pass.md](stencil-pass.md) §6.
- **Rebenched, 2026-11-02**, with the pass that no longer discards: raster only **2.98 ms**, by density **2.86** (67 traced, the pass on 1% of the pixels), the old discarding pass 6.07, full-screen 5.90, ray ≥ lod 3 6.33, ray only 14.37. `path-cost.mjs` gives 2.87 for the density row. See [stencil-pass.md](stencil-pass.md) §7.
- **What I predicted** (c_cube 3.44 ns, ~0.29 ms a mean step at 2560 × 1107, both from your benches), kept for the record:

  | | raster | ray pass | frame |
  |---|---|---|---|
  | raster only | ~6.9 ms | – | ~6.9 ms |
  | by occupancy, full-screen pass | ~4.4 ms | ~2.6 ms | ~7.0 ms |
  | **by occupancy, stencilled** | ~4.4 ms | ~0.2 ms | **~4.6 ms** |

  Without the stencil the rule would have bought nothing on this view; with it, about a third off. The cube counts aren't frustum-culled, so all three raster figures are high by the same factor.
- **On SwiftShader at D = 10** (`raySelftest`'s fifth case, a 160 × 120 view): 136 chunks traced and 132 raster; the stencil marked 46.8% of the pixels, and the march fell from 12.0 to 9.8 steps a pixel. The D = 10 view is closer to the specimens than the D = 12 one, so they fill more of it.

## 6. What's verified

- **The port** equals block-showroom's `buildBlock` byte for byte on 216 builds, held by 16 goldens without the sibling.
- **`union`, `graft`, `importKeys`** against dense OR, stamping and import, canonical ids, children-first.
- **The world** equals a dense ground with every specimen rebuilt, turned by `applyG` and stamped, voxel for voxel at D = 8 (4 and 9 specimens).
- **The placement's promises** on 64 specimens: nothing buried, everything standing, no boxes meeting, proper rotations, all different classes.
- **The page's world** at D = 9 holds exactly Node's voxels (55,656,241), built in its own workers. At D = 12 it held exactly Node's node count.
- **The colour**: the field against `applyG` on specimen voxels and on the ground, and every `expandChunk` word against the dense oracle.
- **The streamer**: a simulated flight over a scatter world through `frameChecker`, and a `streamSelftest` phase in the browser.
- **Both paths**: `raySelftest`'s scatter case through every probe (classify, trace, attributes, bound, mask with the eye outside and inside a traced box, raster against ray, words), with no failures.
- **Planted bugs**: 4 in the DAG operations, 9 in `scatter-core`, 2 in the colour, 1 in the port. Every one that changes the result was caught. The rest change nothing: the solid shortcut (only slower) and a guard against float rounding in the ground's height that never fires.

## Questions

1. *(Done 2026-11-02: §5 and [stencil-pass.md](stencil-pass.md) §6. It's now a fourth view in `experiments/path-cost.mjs`.)* **Bench the scatter world** again, with the ray pass that no longer discards: `stream-viewer.html?world=scatter:1&depth=12&bench`.
2. **How does it look and feel?** In particular the overhangs (§3: median 8 voxels, the worst 46), the gamut colours in the field, and the ~11 s build.
3. **Poses** (decision 9) are off, so the "pose" colour mode is grey here. Worth computing in a worker after the first frame?
