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
