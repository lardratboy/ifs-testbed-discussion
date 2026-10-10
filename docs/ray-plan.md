# Step 5: the ray path

Step 5 of [ifsandwhats.md §8.5](../ifsandwhats.md): "ray path for the far field and porous content. The same DAG and the same worker jobs, emitting brick pages instead of instance records." Step 4 ([stream-findings.md](stream-findings.md)) measured why: a view of the densest porous row is 15M cubes and 103 MB of records, and the raster path can't keep up with it. A page of the same chunk is at most a 2 KB brick grid plus its 8³ bricks, and a ray pays per pixel, not per voxel.

## Your answers so far (2026-10-10)

- **Frame time on your GPU: about 14 ms.** The HUD's number is the interval between `requestAnimationFrame` callbacks, which a 60–75 Hz display holds at 13–17 ms whatever the GPU does. The default view draws about 21K cubes. So I read 14 ms as "keeps up with the display", not as the cost of drawing. This step adds a GPU timer (decision 9), so the next number will be the draw itself.
- **Step 5 is next.**

## Decisions

Each of these is my default. Say if you want one changed.

| # | Decision | Why |
|---|---|---|
| 1 | **Hybrid by lod: a chunk at lod ≥ `rayLod` is traced, the rest are rasterized.** `rayLod = 0` traces everything, `rayLod = ∞` is step 4. The default is 3, until your GPU says otherwise | §8.5: raster near, ray for the far field. The cut already gives every chunk a lod, and the far rings are the coarse lods. A per-chunk "porous" switch would need the job's result before the job is chosen, so it waits for timings |
| 2 | **A page is a chunk at its lod as an 8³ grid of brick slots** (512 words, one row of an `R32UI` texture), **plus its non-empty 8³ bricks** (512 bits = 16 words = 4 `RGBA32UI` texels each, in a brick atlas). Both grids are Morton-ordered, so a brick's grid index is a record's cell index `>> 9` | Q16's 8³ brick and [labels-and-bricks.md](labels-and-bricks.md). Two levels of fixed grids are the cheapest structure to trace. A page is at most 2 KB + 512 × 64 B, whatever the content: 34 KB against the dense graph row's ~170 KB of records per chunk |
| 3 | **Bricks are deduplicated by (DAG node, lod).** The worker returns each brick's node id; the main thread keeps one atlas slot per (id, lod), counted by the pages that use it | CLAUDE.md requires every per-brick lod rule to be a function of the brick's node only, so equal nodes give equal bricks at a lod. This is the DAG paying off on the GPU: a testbed row has under 250 nodes, so its far field should need a handful of distinct bricks. Tested as a property (equal key, equal bits) |
| 4 | **Same jobs, same streamer.** A job carries `kind: 'records' \| 'page'`; the runner builds a page from the same `expandChunk(…, { cells: true })` kept cells, so the ray draws exactly the cells the raster would | One cut, one cover, one cache, one set of budgets (§4: "one cache and one page table"). Changing `rayLod` flushes the cache, as a world change does |
| 5 | **The ray sees the cover as an octree**: the drawn chunks and their ancestors, rebuilt when the cover changes (a few hundred nodes, 12 words each, in an `RGBA32UI` texture). A node is split, a ray page, a raster chunk, or nothing. The ray treats raster chunks and undrawn regions as empty | The cover is a partition, so a ray page and a raster chunk never overlap, and the depth test composes them (decision 7). There's no page table to index: the world is up to 1,024³ chunks, and the cover is ~1,000 |
| 6 | **The trace is sol-v4's skip march** (`traceTower`), with `classify` swapped for a lookup in the cover tree: 0 for an occupied cell of a page, else the size of the aligned empty block holding the voxel (an empty octant, a raster chunk, an empty brick, an empty cell). It works in voxel units, and **carries the cell as an integer** across faces | That loop is already proven against a float64 twin, and its integer carry fixed a real bug (`docs/tracer-cell-carry.md`). Only `classify` changes, and blocks are aligned by construction |
| 7 | **Raster first, then one full-screen ray pass** writing `gl_FragDepth` from the same view-projection, with the depth test on | The nearer of the two wins per pixel, and neither path knows about the other |
| 8 | **Verification follows sol-v4's three-way bar**: a CPU twin (`ray-core.js`: `classifyPagesCPU`, `traceCPU` in float64) checked against dense brute force; a GPU classify probe that must agree exactly; a GPU trace probe whose mismatches must all be grazes; plus **raster against ray**: the same converged view drawn both ways must agree in depth, except at silhouettes | Agreement alone passes bugs both sides share (`docs/lockstep-verification.md`). Raster against ray is the end-to-end check that the two paths draw the same voxels |
| 9 | **A GPU timer** (`EXT_disjoint_timer_query_webgl2`) for each pass in the HUD, and **`?bench`**, a fixed fly-through that reports raster, ray and hybrid GPU ms for you to run | Question 1 of step 4, done properly. SwiftShader can't answer it |
| 10 | **No GPU feedback buffer** (§5.2) in this step | The cut is computed on the CPU from the eye, which already says what is wanted. Feedback earns its place when visibility, not distance, should decide, and that needs WebGPU to be cheap |
| 11 | *Added during the work:* **the ray starts at the near plane** (`tMin = near / (d · forward)`) | Both paths should clip the same scene. It was my first (wrong) explanation for a raster/ray difference, but it is right on its own ([ray-log.md](ray-log.md) §5) |
| 12 | *Added during the work:* **workers check a world epoch, not the streamer's revision** | A `rayLod` change flushes the streamer and bumps its revision, and the workers refused every job after it ([ray-log.md](ray-log.md) §4) |
| 13 | *Added during the work:* **raster against ray excuses sub-pixel grazes** (0.05 px), as sol-v4's trace probe excuses float grazes | The rasterizer snaps vertices to a sub-pixel grid, the ray samples the exact centre, and porous content is all edges: 3% of the seed row's pixels differed, every one within 0.025 px of a cube edge ([ray-log.md](ray-log.md) §6) |

## What gets built

1. `ray-core.js` (new, pure): page packing, brick bits, the brick pool (dedup, slots, reference counts), the cover tree, `classifyPagesCPU`, `traceCPU`.
2. `stream-core.js`: `kind` on jobs and `rayLod` in the streamer; the runner builds pages.
3. `ray-glsl.js` (new): `GLSL_RAY`, the one source of the ray classify and trace.
4. `stream-viewer.html`: the ray pass, `rayLod`, GPU timers, `?bench`, and `raySelftest()` (classify probe, trace probe, raster against ray).
5. Tests: `test/ray-core.test.js` (Node), `test/browser/ray.test.js`.
6. `experiments/rays.mjs` → `docs/ray-results.md`: page bytes against record bytes, brick dedup, uploads, and the CPU trace's step counts as a proxy for GPU cost.
7. Notes: this plan, `docs/ray-log.md`, `docs/ray-findings.md`, and updates to README, CLAUDE.md and ifsandwhats.md.
