# Step 5 log: the ray path

What happened, in order. The plan is [ray-plan.md](ray-plan.md), and the reading of the numbers is in [ray-findings.md](ray-findings.md).

## 1. ray-core and its CPU checks

`ray-core.js` holds the page format, the brick pool, the cover tree, and the CPU twin of the shader (`classifyPagesCPU`, `traceCPU`). Every structure is laid out word for word as the textures hold it, so the CPU twin reads exactly what the GPU reads. The checks, all in `test/ray-core.test.js`:

- **pages**: on five worlds (sphere, terrain, two testbed rows, a solid world with one hole), every chunk at lods 0–2. A page's bricks, read back cell by cell, are exactly `expandChunk`'s kept cells (which chunk-core.test.js holds to a dense oracle). Equal (node, lod) gives equal bits; that held across 50+ shared bricks;
- **the brick pool**: reference counts, slot reuse, an overflow, and `installPage`/`releasePage` leaving the pool empty;
- **classify**: 60,000 random voxels per scene against a dense grid of what the ray should see. 0 must be exactly the occupied voxels, and every block it names must be empty, checked against an "any occupied" pyramid;
- **trace**: 1,500 rays per scene against a plain voxel DDA (Amanatides–Woo) over the same dense grid. They must hit the same first voxel, ray for ray, including rays starting inside solids.

All four passed on the first run, so I planted seven bugs before trusting them: a swapped brick bit order, an empty brick reported twice too big, an off-by-one split test, swapped tree octants, wrong full-page bits, a pool that always reports "fresh", and the integer cell carry removed. **All seven were caught.** The carry mutant was caught only by the trace test, as you'd expect.

## 2. The shader, and a bug the probe found in one step

`ray-glsl.js` is `classifyPages` and `traceRay`, written line for line against the CPU twin. The first frame drew nothing. The CPU twin, run in the page on the centre pixel's ray, hit. So I wrote the GPU probes from the plan rather than guess.

The classify probe answered at once. The GPU said 128 where the CPU said 16: it found the page in the tree (lod 4) but read an empty brick slot (`8 << 4`). So the page texture read as zeros, and `gl.getError()` was INVALID_OPERATION. The cause was mine: the viewer's `ray` object declared `pages` twice, once as the page texture and once as the page count, so the count replaced the texture. Every page upload went to an unbound texture. After renaming the count, classify agreed exactly (16,384 cells) and the trace probe found 3,071 of 3,072 rays the same and 1 graze.

## 3. GPU mutants

Two bugs planted in `ray-glsl.js`: y and z swapped in `morton3`, and two texel components swapped in `brickWord`. The probes caught them with 3,137 and 210 classify mismatches out of 16,384 (and 2,081 and 1,460 bad rays).

## 4. A flush the workers didn't know about

`raySelftest` renders each view raster-only and then traced. On the seed row, the raster pass never converged, though the same view converged in 15 s on its own. The streamer's stats showed 8 failed jobs.

Changing `rayLod` flushes the streamer, which bumps its revision. But the workers checked each job's revision against the revision their world arrived with, so every job after a flush was refused ("no world for revision"). A chunk that fails twice is never asked for again, so those chunks never arrived. The two revisions mean different things: the streamer's says "results from before this are stale", and the worker's should say "which world I hold". The pool now tags jobs with its own world epoch. The self-test went from 157 s to 19 s, with no failed jobs. Step 4 never hit this, because only a world change bumped the revision there, and the pool was told about that.

## 5. A guess that was wrong

With convergence fixed, the sphere's raster and ray renderings agreed on every pixel, the terrain's on 99.95%, but the seed row's only on 97.2%. My first guess was the near plane: the raster clips everything nearer than `near`, and the ray clipped nothing. The ray now starts at the near plane's distance along its direction (`tMin`), which is right in any case, since both paths should clip the same. But the numbers didn't move, so that wasn't it.

## 6. 3% of a porous view, traced to sub-pixel snapping

The steps that narrowed it down:

1. **The CPU twin sided with the ray** on all 559 disagreeing pixels.
2. **The DAG sided with the ray**: `expandChunk` on the main thread's own store said the ray's hit cell was kept every time, and the raster's often wasn't.
3. **Seams, frustum culling, face culling and batching the instanced draws** changed nothing. Not one pixel.
4. **The records were right**: the workers' records equalled the main thread's `expandChunk` for all 400 chunks.
5. **A CPU model of the raster**, intersecting each pixel's ray with the shown faces of the same records, **also agreed with the ray**. So the GPU's raster differed from its own data.
6. A debug colour mode that writes (draw, instance) per pixel identified the record behind each wrong pixel. Then the margin between the pixel's ray and that cube came out as **at most 0.025 px, median 0.0003 px**. Half the time the ray touches the cube; the rest it misses by a hair.

So it isn't a bug. Both paths sample the pixel centre, but the rasterizer snaps vertices to a sub-pixel grid (SwiftShader's is coarse), so an edge within a few hundredths of a pixel of the centre can go either way. A view of porous content is almost all edges: a lod-1 cell 400 voxels away is two thirds of a pixel at this resolution. A sphere that fills the frame has no silhouettes, which is why it agreed exactly.

The raster-against-ray check now uses sol-v4's graze excuse, in pixels. A disagreement passes only if the raster's cube is within 0.05 px of the pixel's ray, and the ray's own hit (when it's the nearer one) only clips its cell within 0.05 px. Result: 0 bad on all three worlds (541 grazes on the seed row, 10 on the terrain, 0 on the sphere). The debugging hooks are gone, except the who-drew-this-pixel mode, which the check uses.

## 7. In the browser

`test/browser/ray.test.js` drives `raySelftest()`: three worlds, the classify probe (65,536 cells a world, 0 mismatches), the trace probe (6,912 rays a world, 0 bad, 0 truncated), and raster against ray (0 bad). It also checks that `streamBench()` reports every mode. Step 4's `stream.test.js` now runs with the ray on from lod 3, the viewer's default, so its flights, tiny cache and world switch exercise the hybrid too. It passed unchanged.

## 8. Your GPU, and a faster march (branch feature/ray-speed)

Your first two screenshots (2026-10-10) gave real numbers:

- **The default view** (the Oh row from outside, everything traced at `rayLod = 3`): **62 ms** of GPU time for the ray pass, and a 33 ms frame interval. Raster had drawn the same view as ~21K cubes, well under a millisecond.
- **A terrain view, raster only**: 263K cubes in **1.43 ms**, about 5 ns a cube. Its "ray 4.75 ms" was stale: no ray pass ran that frame, and the HUD kept the last smoothed value. It now clears.

Counted on the CPU twin for that view at 320 × 200: 75% of pixels send a ray into the world, only 22% hit, and a ray in the world takes 42.5 steps on average. **72% of the steps advanced one empty lod-8 cell**: at that scale the Oh row is sparse dust, and rays crawled cell by cell through bricks holding a few cells. Each step also walked the cover tree from the root (2.8 nodes, 3 texels each) before reading the page and the brick, so about 11 dependent texture reads a step and ~450 a ray.

Two changes, in `ray-core.js` and `ray-glsl.js` together:

1. **Larger empty blocks inside a brick.** An empty cell reports the largest empty aligned 4³ or 2³ block around it. In Morton order those are two whole words or one byte of the brick's bits, so the test costs one or two more word reads. Steps on the Oh view: mean 42.5 → 22.2, p95 126 → 57.
2. **The march remembers its ray page** and skips the walk from the root while the ray stays in that chunk (§5.3's option 1). Root walks drop to 0.19 per step.

Together: **~124 texture reads a ray instead of ~450** on your view, about 3.6× less work. Across the experiment's worlds, ray-only mean steps fell by 15–25% and maxima by 30–48% (the Oh row's view from inside: 28.7 → 22.4 mean, 116 → 77 max). The GPU probes still agree exactly. A unit test pins each block size on a hand-made brick, and three planted bugs in the new code (the 4³ words, the 2³ byte, the leaf bound) were all caught.

**The viewer now defaults to raster only** (`?ray=` or the control turns tracing on). On your GPU, raster is cheap where content is sparse, and the ray only pays where cubes run into the millions. `?bench` decides where the line is.


## 9. A bench without the GPU clock (branch feature/bench-fallback)

Your first `?bench` (2026-11-01) answered `EXT_disjoint_timer_query_webgl2 is not available in this browser`. Safari never offers the extension, and Firefox and some Chrome builds hide it, because a precise GPU clock helps timing attacks. The test suite hadn't noticed: `ray.test.js` returned early on that error, so the bench was only ever exercised where the extension existed.

`streamBench` now falls back to the wall clock (`wallTime` in `stream-viewer.html`):

- it draws the converged view back to back for ~300 ms, forcing the GPU to finish with a 1-pixel `readPixels` every 4 draws;
- it does that for each pass alone (`raster`, `ray`) and both together, and subtracts a clear-only draw, so the clear and the sync drop out;
- it reports `submitMs`, the JS time spent issuing one view's calls, so a frame bound by submission rather than by the GPU shows up ([webgpuquest.md](../webgpuquest.md) §2 asked about that).

It measures whichever of CPU and GPU is slower, which is what a frame costs, not the GPU alone. Headless Chrome's SwiftShader *does* have the extension, so the two clocks could be compared on the same views: raster only 2,128 ms (wall) against 2,057 (timer), and ray only 164.9 against 165.2. **The fallback reads within 3–4% of the GPU clock.** `ray.test.js` now runs the bench on both clocks, and the wall clock must report every mode, a positive `submitMs`, and a positive time for each pass.

The report also carries `clock`, the unmasked GPU name where the browser gives it (`WEBGL_debug_renderer_info`), and the user agent, so a pasted result says what it was measured on.
