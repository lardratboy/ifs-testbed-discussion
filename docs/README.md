# Notes on the testbed work

Eight pieces of [ifsandwhats.md §8.5 / §11](../ifsandwhats.md) so far:

1. **The radix-4 port** (merged as PR #1), described below.
2. **The hash-cons experiment** (merged as PR #2, extended in step 2b with simple shapes and the testbed rows), in [Step 2](#step-2-the-hash-cons-experiment).
3. **`expand(chunk, lod)` into instance records**, in [Step 3](#step-3-expandchunk-lod-into-instance-records).
4. **Step 3b, which coarse cells to draw** (Q6), in [Step 3b](#step-3b-which-coarse-cells-to-draw-q6).
5. **Step 4, the chunk virtualiser**, in [Step 4](#step-4-the-chunk-virtualiser).
6. **Step 5, the ray path**, in [Step 5](#step-5-the-ray-path).
7. **Q13, the attribute word** (the decision), in [Q13](#q13-the-attribute-word).
8. **Step 6, attributes** (the word on screen, both paths), in [Step 6](#step-6-attributes).
9. **The ray fix** (each ray stops at the raster's depth; raster or ray per chunk, by density), in [The ray fix](#the-ray-fix) at the end.

**The scatter world** (2026-11-02): 1,024 unique block-showroom specimens on a terrain, each turned and resting on the ground, as one more world for the stream viewer. See [The scatter world](#the-scatter-world) at the end.

**The lattice world** (2026-11-02; to 128³ on 2026-11-03): specimens of any R from 5 to 64 on an nx × ny × nz grid, rebuilt live from the viewer's controls. See [The lattice world](#the-lattice-world) at the end. Under discussion: [nodesastuples.md](nodesastuples.md), the node graph as data (a file, and DataPrism's view of it), which led to repeat offsets (§8) and to candidate scene types (§9). Since 2026-11-03 the budget is per R, the scatter world is pruned, and the page's graft runs in a worker ([lattice3d-log.md](lattice3d-log.md) §7–8).

**The kit world** (planned 2026-11-03): nested 4³ assemblies of structural parts and specimen ornaments, chosen in [nodesastuples.md](nodesastuples.md) §9–10. A sketch ([experiments/kit-sketch.mjs](../experiments/kit-sketch.mjs)) builds 65,536³ in 7,749 nodes, and its turned copies cost nothing as Oh classes. See [kit-plan.md](kit-plan.md); not built yet. The same day, the build toast learned to show life: [lattice3d-log.md](lattice3d-log.md) §9.

**A gamepad** (2026-11-03): the stream viewer flies with a joypad too (left stick moves, right stick looks, triggers up/down). See [gamepad.md](gamepad.md).

Parked (2026-10-10), not started: **the lattice viewer**, block-showroom's *endless 2D* lattice rebuilt on the engine ([lattice-plan.md](lattice-plan.md)). It isn't the lattice world above.

# Step 1: the radix-4 port

Step 1 of [ifsandwhats.md §11](../ifsandwhats.md): port the tower contact sheet from base 3 to radix 4 (two binary levels per testbed level), keep every axis working, and keep `classifyCPU` in lockstep with the shader.

The port is [sol-v4-tower-contact-sheet.html](../sol-v4-tower-contact-sheet.html). [sol-v3-tower-contact-sheet.html](../sol-v3-tower-contact-sheet.html) is byte-for-byte unchanged, because ifsandwhats.md cites its line numbers.

## Reading order

| File | What it's for |
|---|---|
| [radix4-port-plan.md](radix4-port-plan.md) | The approved plan, ticked off. Decisions, and where the work departed from the plan and why |
| [radix4-addressing.md](radix4-addressing.md) | The arithmetic: Morton digits, centres, 64-bit masks, the `4S − A·e` recursion and its tail bound, bricks, uniform packing, permalinks |
| [radix4-axes.md](radix4-axes.md) | Each contact-sheet axis, what changed and the numbers it now produces |
| [lockstep-verification.md](lockstep-verification.md) | How `classifyCPU` and the shader are proven to agree, and how the CPU side is proven *right*. Mutation results |
| [tracer-cell-carry.md](tracer-cell-carry.md) | The one real tracer bug found on the way (a v3 bug), how it was found, and why the planned fix wouldn't have worked |
| [measurements.md](measurements.md) | Every number quoted anywhere, with the command that produced it |
| [port-log.md](port-log.md) | What happened, in order, including my own mistakes the tests caught |
| [follow-ups.md](follow-ups.md) | Open threads and questions worth asking |
| [images/](images/) | v3 and v4 screenshots of every axis (`v3-axisN.png`, `v4-axisN.png`) |

Also: [../CLAUDE.md](../CLAUDE.md) (commands and rules for this folder) and [../test/smoke.md](../test/smoke.md) (a 3-minute manual check in a real browser).

## The short version

- **Radix 4, Morton digits.** Each level splits a cell into 4×4×4. A cell's digit is `8·octant(q>>1) + octant(q&1)`, so each byte of a 64-bit rule is one octree child mask ([radix4-addressing.md](radix4-addressing.md)).
- **All six axes carry over.** Shells become 8/24/24/8 (still 15 rows), and Td keeps its 8 rows. Polyhedra are unchanged, and the planes are exact. The graph systems keep their recipes but their λ changes (computed now, not hard-coded). Groups, seed scan, depth modes and g48 all work ([radix4-axes.md](radix4-axes.md)).
- **Lockstep is proven three ways** ([lockstep-verification.md](lockstep-verification.md)):
  - **CPU invariants** check that the CPU side is right: 12 tests, 1.6 s.
  - **The GPU classify probe** checks that the shader agrees with the CPU *exactly*: 315M cells, 0 mismatches.
  - **The GPU trace probe** checks that rays hit the right cells: 5.1M rays, 0 bad, 0 truncated.
  - Every planted bug was caught by at least one of them.
- **A tracer bug was fixed on the way.** v3 re-derived the ray's cell from a rounded point, so rays could stall until the step budget ran out. At radix 4 that would have truncated 34% of rays at L=7. The cell is now carried as an integer ([tracer-cell-carry.md](tracer-cell-carry.md)).

## Commands

```
npm test                 # CPU invariants under Node (1.6 s)
npm run test:browser     # headless Chrome: lockstep (~75 s) + UI (~15 s)
TESTBED_QUICK=1 npm run test:browser       # short settings matrix (~20 s)
npm run serve            # then http://localhost:8000/sol-v4-tower-contact-sheet.html
                         #  ?selftest      quick probe in your real GPU's browser
                         #  ?selftest=full the whole matrix (~1 min)
```

# Step 2: the hash-cons experiment

Hash-cons block-showroom's specimens into a binary voxel DAG and count:

- how much plain deduplication gives;
- how much more Oh-labelled edges (SSVDAG) give;
- how full 4³, 8³ and 16³ bricks are.

This answers Q16 and puts a size on Q10.

| File | What it's for |
|---|---|
| [hashcons-plan.md](hashcons-plan.md) | Decisions, what gets built, and the verification list |
| [hashcons-findings.md](hashcons-findings.md) | **Start here for the answers**: the hand-written reading of the results, including step 2b (shapes, testbed rows) |
| [labels-and-bricks.md](labels-and-bricks.md) | What Oh edge labels cost in traversal, and how eight 8³ bricks fit a 64×64 tile under a 16³ page node |
| [hashcons-results.md](hashcons-results.md) | Generated tables (`npm run hashcons` overwrites this file) |
| [data/hashcons.json](data/hashcons.json) | Every per-specimen number behind the tables |
| [hashcons-log.md](hashcons-log.md) | What happened, in order: the design change, the test bugs, the mutation run, the empty specimens |

Code:

- [../dag-core.js](../dag-core.js): the pure module (DAG, classes, census);
- [../experiments/](../experiments/): the three corpora (block-showroom specimens, simple shapes, sol-v4's rows) and the experiment;
- [../test/dag-core.test.js](../test/dag-core.test.js): the independent checks.

```
npm test                                  # includes dag-core.test.js (~1 s)
node experiments/hashcons.mjs --quick     # R <= 64, prints only (~5 s)
npm run hashcons                          # full corpus, rewrites the results (~2 min, ~1.1 GB)
```

# Step 3: `expand(chunk, lod)` into instance records

A 64³ chunk of the DAG, at any lod, becomes 4-byte records: Morton cell, face mask, and the 8³ brick's Oh pose. A vertex shader rebuilds each cube from the record and two uniforms. block-showroom's `expandInstances` gives byte-identical meshes from its own record and from ours.

| File | What it's for |
|---|---|
| [expand-plan.md](expand-plan.md) | The decisions (record layout, Morton, lod, apron, raw WebGL2) and what gets built |
| [expand-findings.md](expand-findings.md) | **Start here for the answers**: what records cost, per-face against per-cube, borders, LOD bloat |
| [records-results.md](records-results.md) | Generated tables (`node experiments/records.mjs` overwrites this file) |
| [expand-log.md](expand-log.md) | What happened: the walk, the mutation runs and the two gaps they found, the exact decode probe |
| [images/](images/) | `chunk-*.png`, the viewer in pose, chunk and gamut colouring |

Code:

- [../chunk-core.js](../chunk-core.js): the pure module (`expandChunk`, `expandWorld`, record and Morton helpers);
- [../chunk-viewer.html](../chunk-viewer.html): the raw-WebGL2 viewer and its `chunkSelftest()` decode probe;
- [../test/chunk-core.test.js](../test/chunk-core.test.js) and [../test/browser/chunk.test.js](../test/browser/chunk.test.js): the checks;
- [../experiments/records.mjs](../experiments/records.mjs): the measurements.

```
npm test                                  # includes chunk-core.test.js (~4 s)
node --test test/browser/chunk.test.js    # the GPU decode probe (~15 s)
node experiments/records.mjs              # rewrites records-results.md (~1 min)
npm run serve                             # then http://localhost:8000/chunk-viewer.html
```

# Step 3b: which coarse cells to draw (Q6)

At lod l a coarse cell holds c of its 8^l voxels. "Any" draws it if c ≥ 1, which fills porous content in solid. dag-core now carries a voxel count per node, and `expandChunk` takes a `lodRule`. Five rules were measured on 218 worlds for volume, voxel error and slab coverage (how much light the coarse version blocks, against the true voxels).

| File | What it's for |
|---|---|
| [coverage-plan.md](coverage-plan.md) | The decisions: the rules, per-brick selection, the tie-break, the measures |
| [coverage-findings.md](coverage-findings.md) | **Start here for the answers**: why each simple rule fails, the exponent sweep, *adaptive*, sheets and lattice dust |
| [coverage-results.md](coverage-results.md) | Generated tables (`node experiments/coverage.mjs` overwrites this file) |
| [data/coverage.json](data/coverage.json) | Every per-world number behind the tables |
| [coverage-log.md](coverage-log.md) | What happened: the brick buffer bug, the mutation run and its one test gap, the claim the data didn't support |
| [images/](images/) | `chunk-{gyroid,shell}-lod3-<rule>.png`, each rule in the viewer |

Code:

- [../dag-core.js](../dag-core.js): `createCounts`;
- [../chunk-core.js](../chunk-core.js): `LOD_RULES`, `keepCount`, `adaptiveDepth`, `TIE_RANK`, and `expandChunk`'s `lodRule`, `counts`, `cells` and `rayDepth` options;
- [../test/chunk-core.test.js](../test/chunk-core.test.js) (the dense rule oracle) and [../test/dag-core.test.js](../test/dag-core.test.js) (counts);
- [../experiments/coverage.mjs](../experiments/coverage.mjs): the measurements.

```
npm test                                  # includes the LOD rule and count tests
node experiments/coverage.mjs --quick     # R = 128, prints only (~5 s)
node experiments/coverage.mjs             # rewrites coverage-results.md (~2 min, ~0.8 GB)
npm run serve                             # then http://localhost:8000/chunk-viewer.html?lod=3&rule=adaptive
```

# Step 4: the chunk virtualiser

Which `(chunk, lod)` pairs exist right now. The eye wants a distance-refined cut of the chunk octree (the clipmap of §8.4), module workers expand the missing chunks, results are admitted under block-showroom's per-frame budgets, and each region is drawn by the finest *complete* set of resident chunks until its replacement is whole. Lod transitions get a seam tail so they can't crack. Worlds are big: testbed rows to 65,536³ and shapes to 4,096³.

| File | What it's for |
|---|---|
| [stream-plan.md](stream-plan.md) | The decisions (the cut, the cover, the pool and budgets, seams, the content), including three added during the work |
| [stream-findings.md](stream-findings.md) | **Start here for the answers**: what a view costs, how flights degrade, what the whole cut and the tiny cache cost |
| [stream-results.md](stream-results.md) | Generated tables (`node experiments/stream.mjs` overwrites this file) |
| [data/stream.json](data/stream.json) | Every number behind the tables |
| [stream-log.md](stream-log.md) | What happened: the flight that changed what the streamer wants, a bound I got wrong, clock-dependent tests, the clearance bug, the buried-chunk shortcut, the mutation runs |
| [images/](images/) | `stream-*.png`, the viewer on rows and shapes, and seams on and off |

Code:

- [../stream-core.js](../stream-core.js): the pure streamer (`selectChunks`, `coverOf`, `createStreamer`, `createJobRunner`, `clearance`);
- [../stream-pool.js](../stream-pool.js), [../chunk-worker.js](../chunk-worker.js): the threads;
- [../stream-viewer.html](../stream-viewer.html): the viewer and `streamSelftest()`;
- [../chunk-core.js](../chunk-core.js) (`seams`, `shownMask`), [../chunk-glsl.js](../chunk-glsl.js) (`GLSL_DECODE`, now shared);
- [../dag-core.js](../dag-core.js) (`fromField`, `snapshot`, `storeView`), [../testbed-rows.js](../testbed-rows.js);
- [../test/stream-core.test.js](../test/stream-core.test.js), [../test/browser/stream.test.js](../test/browser/stream.test.js), and the seam tests in [../test/chunk-core.test.js](../test/chunk-core.test.js);
- [../experiments/stream-sim.mjs](../experiments/stream-sim.mjs) (the virtual-clock simulator) and [../experiments/stream.mjs](../experiments/stream.mjs) (the measurements).

```
npm test                                  # includes stream-core.test.js (~25 s)
node --test test/browser/stream.test.js   # real workers, scripted flights (~50 s)
node experiments/stream.mjs --quick       # small worlds, prints only (~20 s)
node experiments/stream.mjs               # rewrites stream-results.md (~5 min, idle machine)
npm run serve                             # then http://localhost:8000/stream-viewer.html
```

# Step 5: the ray path

Chunks at lod ≥ `rayLod` become **pages** instead of records: an 8³ grid of brick slots plus 8³ occupancy bricks, deduplicated by DAG node in a GPU atlas. One full-screen pass marches the cover from the eye (sol-v4's skip march, with a page lookup for `classify`) and composites with the raster by depth. A view costs 0.5–2.7 MB as pages; the densest porous row drops from 103 MB to 1.2 MB.

| File | What it's for |
|---|---|
| [ray-plan.md](ray-plan.md) | The decisions (hybrid by lod, the page format, brick dedup, the cover tree, the march, the checks), including three added during the work |
| [ray-findings.md](ray-findings.md) | **Start here for the answers**: bytes against records, dedup, the split, march steps |
| [ray-results.md](ray-results.md) | Generated tables (`node experiments/rays.mjs` overwrites this file) |
| [data/ray.json](data/ray.json) | Every number behind the tables |
| [ray-log.md](ray-log.md) | What happened: the texture the page count overwrote, the flush the workers didn't know about, and 3% of a porous view traced to sub-pixel snapping |
| [images/](images/) | `stream-ray-*.png`: rows traced from lod 0, the terrain split by path |

Code:

- [../ray-core.js](../ray-core.js): pages, the brick pool, the cover tree, and the CPU twin (`classifyPagesCPU`, `traceCPU`);
- [../ray-glsl.js](../ray-glsl.js): `GLSL_RAY`, the shader half;
- [../stream-viewer.html](../stream-viewer.html): the ray pass, `rayLod`, GPU timers, `raySelftest()`, `streamBench()` / `?bench`;
- [../test/ray-core.test.js](../test/ray-core.test.js), [../test/browser/ray.test.js](../test/browser/ray.test.js);
- [../experiments/rays.mjs](../experiments/rays.mjs): the measurements.

```
npm test                                  # includes ray-core.test.js (~25 s)
node --test test/browser/ray.test.js      # probes and raster against ray (~3 min)
node experiments/rays.mjs                 # rewrites ray-results.md (~80 s)
npm run serve                             # then http://localhost:8000/stream-viewer.html?bench
```

# Q13: the attribute word

Decided 2026-10-10: one 32-bit attribute word per voxel, 18 bits of RGB (6:6:6) and 14 reserved. Also decided: the bit layout (RGBA8 bytes, colour in the high 6 bits of each colour byte) and storing only shown voxels, since full 8³ tiles per brick slot would be 58–736 MB a view. [attributes-q13.md](attributes-q13.md) has the reasoning, the numbers from steps 2 and 5, and the coarse-lod reduction (mean colour, proposed).

# Step 6: attributes

Q13's word on screen. Every world names a colour field (`colours.js`); a job gives every shown cell a word (the field at a voxel, the count-weighted mean under a coarse cell, descending `meanDepth` = 1 level); raster chunks carry one word per record, and ray pages carry a run per brick (a shown mask, then the words) in a global heap. Both paths draw the same word on the same cell, exactly.

| File | What it's for |
|---|---|
| [attrs-plan.md](attrs-plan.md) | The decisions (colour fields, the word in one place, words in record order, the sampled mean, page runs and the heap) and the checks |
| [attrs-findings.md](attrs-findings.md) | **Start here for the answers**: mean accuracy, what colour costs a job, bytes per view on both paths |
| [attrs-results.md](attrs-results.md) | Generated tables (`node experiments/attrs.mjs` overwrites this file) |
| [data/attrs.json](data/attrs.json) | Every number behind the tables |
| [attrs-log.md](attrs-log.md) | What happened: the mutations, the slow flights, the test with no buried chunk, and 2.4% of pixels that were neighbouring cells |
| [images/](images/) | `chunk-attr-*.png` (every shape's colour, the terrain at lod 3 with mean depth 0, 1, 3) and `stream-attr-*.png` (raster and hybrid views) |

Code:

- [../attr-core.js](../attr-core.js): the word's layout;
- [../colours.js](../colours.js) and the `colour` of each shape in [../experiments/shapes.mjs](../experiments/shapes.mjs): the fields;
- [../chunk-core.js](../chunk-core.js): `expandChunk`'s `colour` / `meanDepth` and `cellAttr`;
- [../chunk-glsl.js](../chunk-glsl.js): `GLSL_ATTR`;
- [../ray-core.js](../ray-core.js): `pageAttrBlock`, `attrAtCPU`, `hitAttrCPU`, `createHeap`; [../ray-glsl.js](../ray-glsl.js): `GLSL_RAY_ATTR`;
- [../test/attrs.test.js](../test/attrs.test.js), and attribute tests in `ray-core.test.js`, `stream-core.test.js` and the three browser suites;
- [../experiments/attrs.mjs](../experiments/attrs.mjs): the measurements.

```
npm test                                  # includes attrs.test.js (~3 s)
node --test test/browser/ray.test.js      # attribute probe, raster against ray on words (~3 min)
node experiments/attrs.mjs                # rewrites attrs-results.md (~5 min)
npm run serve                             # then http://localhost:8000/stream-viewer.html (colour: attribute is the default)
```

# The ray fix

From your 2026-11-01 benches. Each ray now **stops at the raster's depth**: the raster draws offscreen into a depth texture, and the ray pass reads it as `tMax`, so a covered pixel no longer marches its whole ray. And the streamer picks **raster or ray per chunk, by density** (records per pixel of the chunk's footprint, with hysteresis; the threshold now falls with occupancy, from 0.27 for an empty chunk to 0.025 for a full one (0.26 and 0.015 until the scatter world's bench joined the fit)), switching a chunk without a blank frame. The viewer's default path is now "by density"; the canvas loses MSAA.

| File | What it's for |
|---|---|
| [ray-depth-plan.md](ray-depth-plan.md) | The decisions (the bound, the offscreen target, no MSAA, the density rule and its threshold, lazy switches, the invariants) |
| [ray-depth-findings.md](ray-depth-findings.md) | **Start here for the answers**: what the bound saves, what density picks on your three views, and why occupancy should join the rule |
| [ray-depth-log.md](ray-depth-log.md) | What happened: two holes in step 5's checks found by planted bugs, the checkerboard case, the streamer's mutants |
| [ray-results.md](ray-results.md) §3 | Generated: the density split and bounded steps |
| [path-occupancy.md](path-occupancy.md) | **The follow-up (question 3)**: the threshold by occupancy, fitted to your benches; the seam tail left out of the count; why the terrain needs question 2 first |
| [path-cost-results.md](path-cost-results.md) | Generated (`node experiments/path-cost.mjs`): the fit, and what each rule traces on your three views |
| [stencil-pass.md](stencil-pass.md) | **Question 2**: the ray pass only on the traced chunks' pixels (a stencil of their boxes, depth-tested by hand), the mask probe, the planted bugs, the terrain predicted, §6: your scatter bench, where the stencil saved nothing until the ray pass stopped discarding, §7: the rebench that confirmed it (density 2.86 ms against raster 2.98; the old pass 6.07), and §8: the terrain rebench, where the hybrid pays (1.53 ms against raster 1.74) |

Code: `traceCPU` / `traceRay`'s `tMax` ([../ray-core.js](../ray-core.js), [../ray-glsl.js](../ray-glsl.js)); §2b `chooseKinds` in [../stream-core.js](../stream-core.js); `rasterTarget`, `GLSL_RAY_BOUND`, `boundProbe`, `markTraced`, `maskProbe` and the path control in [../stream-viewer.html](../stream-viewer.html).

```
npm test                                  # includes the bounded trace and the path flights
node --test test/browser/ray.test.js      # four cases, the bound probe and the checkerboard (~6 min)
npm run serve                             # then http://localhost:8000/stream-viewer.html?bench
```


# The scatter world

Block-showroom specimens on a terrain: 1,024 of them at D = 12, every one a different shape however it's turned, each turned by one of the 24 rotations of the cube and resting on the ground's voxels. They are all grafted into one DAG, so the streamer, both paths and the stencil take it unchanged. In the viewer it's "specimens on hills".

| File | What it's for |
|---|---|
| [scatter-plan.md](scatter-plan.md) | The decisions, your answers to its four questions, the phases |
| [scatter-findings.md](scatter-findings.md) | **Start here for the answers**: what it costs to build and hold, and what the path and the stencil do with it |
| [scatter-log.md](scatter-log.md) | What happened, phase by phase: the port, the DAG operations, the fingerprint that had to be redone, the page's workers, the planted bugs |
| [scatter-results.md](scatter-results.md) | Generated (`node experiments/scatter.mjs`): the build, the world, the specimens |
| [ray-results.md](ray-results.md) | Generated: the scatter world is one of its worlds (raster against ray, the stencil) |

Code: [../specimen-core.js](../specimen-core.js) (the port), `union` / `graft` / `importKeys` in [../dag-core.js](../dag-core.js), `hills` in [../experiments/shapes.mjs](../experiments/shapes.mjs), [../scatter-core.js](../scatter-core.js), [../scatter-build.js](../scatter-build.js) + [../scatter-worker.js](../scatter-worker.js), the `'scatter'` kind in [../colours.js](../colours.js), and the world in [../stream-viewer.html](../stream-viewer.html).

```
npm test                                  # includes specimen-core, scatter-core and the scatter colour
node --test test/browser/ray.test.js      # five cases, the fifth the scatter world (~8 min)
node experiments/scatter.mjs              # rewrites scatter-results.md (~2 min)
npm run serve                             # then http://localhost:8000/stream-viewer.html?world=scatter:1&depth=12
```

# The lattice world

Block-showroom specimens on a 3D grid: nx × ny × nz of them (to 128 an axis), each in an R³ box, R anywhere from 5 to 64. They're upright or turned, every one different (random axes) or laid out by trait (group × density × field), and the pitch can be rounded up to a power of two, which puts each specimen in a block of its own. As with the scatter world, they're grafted into one DAG, pruned to what the root reaches, so the streamer, both paths and the stencil take it unchanged. In the viewer it's "specimen lattice". Its controls rebuild the world on release; a newer request supersedes the build in flight, and a toast shows progress.

| File | What it's for |
|---|---|
| [lattice3d-plan.md](lattice3d-plan.md) | The decisions (your defaults), what gets built, what's parked |
| [lattice3d-findings.md](lattice3d-findings.md) | **Start here for the answers**: what each R costs, how far the budget lets a lattice grow, where uniqueness runs out; 128³ (§7), the garbage graft left (§8), the power-of-two pitch (§9) |
| [lattice3d-log.md](lattice3d-log.md) | What happened, in order: the measurements before, the tests, the planted bugs, the page; to 128³ (§5) and pruning (§6) |
| [nodesastuples.md](nodesastuples.md) | **Discussion**: the node graph as data, a file format, and what DataPrism would show of it; your answers, and the first look (§6: `node experiments/tuples.mjs`, files in `worlds/`, previews `images/tuples-*.png`); other spatial structures (§7); repeat offsets, the world's autocorrelation read off the DAG (§8: `node experiments/offsets.mjs`) |
| [lattice3d-results.md](lattice3d-results.md) | Generated (`node experiments/lattice.mjs`) |
| [images/](images/) | `stream-lattice-*.png` |

Code: [../lattice-core.js](../lattice-core.js), `prune` in [../dag-core.js](../dag-core.js), `splitBlocks(…, B)` in [../scatter-core.js](../scatter-core.js), [../scatter-build.js](../scatter-build.js) + [../scatter-worker.js](../scatter-worker.js) (both worlds), the `'lattice'` kind in [../colours.js](../colours.js), and the world in [../stream-viewer.html](../stream-viewer.html).

```
npm test                                  # includes lattice-core and the lattice colour
node --test test/browser/stream.test.js   # the superseded build, and the page's lattice against Node's
node experiments/lattice.mjs              # rewrites lattice3d-results.md (~25 min, ~3 GB)
npm run serve                             # then http://localhost:8000/stream-viewer.html?world=lattice:1
```
