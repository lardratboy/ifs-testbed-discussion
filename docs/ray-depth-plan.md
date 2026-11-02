# The ray fix: a depth-bounded march, then raster or ray per chunk

The follow-up to step 5 that your three benches asked for (2026-11-01, [ray-findings.md](ray-findings.md)), in two parts, in this order:

1. **Stop each ray at the raster's depth** (ray-findings question 6). The ray pass wrote `gl_FragDepth` and let the depth test pick the nearer path. That turned off early depth testing, and nothing bounded `traceRay`, so every pixel marched its whole ray, even where a nearer cube already covered it. On the terrain from low down, tracing 14 far chunks cost 5.4 ms, more than half of tracing all 705. Every hybrid paid that fixed full-screen cost, so no split could beat raster only.
2. **Choose raster or ray per chunk, by density** (question 5). The seed row drew 4× faster as cubes (2.1 against 8.5 ms) and the dense graph row ~100× faster traced (47 against < 0.5 ms). A single `rayLod` can't pick both, because both rows put every leaf at lod 3 or above. Raster costs per cube and a ray costs per pixel, so the choice wants each chunk's cubes against its size on screen.

The bound comes first because without it a per-chunk choice only makes hybrids, and every hybrid paid the fixed cost.

What happened is in [ray-depth-log.md](ray-depth-log.md), and what it means is in [ray-depth-findings.md](ray-depth-findings.md).

## Decisions

Each of these is my default. Say if you want one changed.

| # | Decision | Why |
|---|---|---|
| 1 | **`traceRay` and `traceCPU` take a `tMax`**, changed together line for line. A cell entered at t ≥ tMax is never a hit, and the march stops there | The march loop already stopped at the world's exit, `tExit`. It now stops at `min(tExit, tMax)`, one more comparison. A Node test holds the bounded `traceCPU` to the DDA: exactly the DDA's hit before the bound, nothing after it, and never more steps than unbounded |
| 2 | **The raster pass draws into an offscreen target whose depth is a texture.** Its colour is blitted to the canvas; the ray pass reads the depth, turns it into a distance along its ray (`rasterTMax`), and stops there. A ray hit is then always nearer than the raster's, so it simply overwrites it: **no depth test, no `gl_FragDepth`** | A framebuffer's depth can't be sampled while it is the depth attachment, and the canvas's can't be read at all. So the raster needs its own target. The conversion is `n·f / (f(1 − z) + z·n)`, the inverse of `viewProj`'s projection, over `d · forward`; written so that float32 keeps the far end |
| 3 | **The canvas loses MSAA** (`antialias: false`). Raster and ray both sample the pixel centre and nothing else | A blit can't write into a multisampled framebuffer. Keeping MSAA would mean resolving its depth for the bound, and a depth resolve picks an implementation-defined value between the pixel's samples. Where it picked the near one at a silhouette, the ray would stop short of what shows through the other samples: a dark fringe around raster edges in front of ray content. **This is the one visible cost of the fix**: raster edges are aliased now, as ray edges always were |
| 4 | **Verified on the GPU by `boundProbe`**, in `raySelftest`. (a) The depth texture, read back as float bits and converted in float64, must be the raster's own distance (colour mode 5) at every covered pixel, and the clear (1) everywhere else. (b) The ray pass's own march (`traceBounded`, the one GLSL function both use) must equal `traceCPU` with the same `tMax`, ray for ray, with the trace probe's graze excuses plus "a hit within float32 of the bound" | (a) checks the conversion against something it doesn't share. (b) is the lockstep of decision 1 on the real textures. A fourth case, a **checkerboard of kinds**, puts ray content in front of raster content: the lod split never does (far is traced, near isn't), and a bound cut too short is invisible without it |
| 5 | **A chunk below `rayLod` is traced when its records per pixel of its footprint exceed `rayDensity`** (0.2 in the viewer), with **hysteresis** (`densityBand` 1.5): records turn into a page above 0.3, a page turns back into records below 0.133 | From your benches: raster costs 3–6 ns a cube; a ray costs 4 ns a pixel through sparse content and 0.2 ns through dense content (rays hit at once). Fitting the per-pixel cost against density, cubes and pixels break even near 0.2 records a pixel. The measured densities (§Measured) put every seed-row chunk below 0.3 and nearly every graph-row chunk above it. The band stops a chunk near the line flipping back and forth, since each flip is a job |
| 6 | **The footprint is a square of side `pxPerRadian · size / (dist + size/2)`**, capped at the screen. The viewer sets `pxPerRadian` and the screen size from its canvas | The box's angular size from about its centre. Inside the clipmap this is nearly constant for a leaf at lod ≥ 1 (its distance is between `detail` and `2·detail` sides), so the rule mostly asks "how many cubes does this chunk have". It is the lod-0 chunks near the eye whose footprint grows, and a dense one there goes back to cubes, which is right: up close, a few big cubes are cheap |
| 7 | **Every job reports `recordCount`**, the records the chunk would draw as cubes, whichever kind it was expanded as. **A chunk with no count yet takes its parent's kind** | A page job already runs `expandChunk` with seams for its words, so it knows the count. Without a count, the parent (one lod coarser, loaded first) is the best guess for self-similar content. A wrong guess costs one extra job |
| 8 | **A switch of kind is lazy**: the chunk stays drawn in its old kind until the new result is admitted, which disposes the old one. Switches are queued after every missing chunk. **A change of `rayLod` or density no longer flushes the cache** | Step 5 flushed the cache on a `rayLod` change, so the view went blank and reloaded. The cache is keyed by chunk, so "both kinds resident during the switch" (ray-findings q5) is just "keep the old entry until the new one replaces it". A chunk resident in the wrong kind already draws correctly, so switching it is an optimisation and waits behind real holes |
| 9 | **The viewer's default path is "by density"**. The control (`?ray=`) is now `density`, `off` (raster only), a lod `n`, or `checker`; `?density=` sets the threshold. `?bench` gains a `density` row | It is the point of the work. Raster only stays one click away, and the bench measures density against the other four modes on your GPU |
| 10 | **New frame invariants** in `frameChecker` and the page's `invariants()`: every chunk of the cut wants the kind the rule gives it (the rule written again in both, sharing no code with `chooseKinds`); the cache's byte count equals its entries'; every switch disposed the entry it replaced. **Convergence now includes kinds** | CLAUDE.md: a new streamer decision needs a frame invariant in both places. A by-hand `chooseKinds` test covers the band's four edges, unknown counts, inheritance and the overrides |

## Measured before choosing 0.2

Records per footprint pixel for every leaf of your three bench views (the same eyes, detail 2), on your 2560 × 871 canvas:

| view | leaves | q10 | median | q90 | max |
|---|---|---|---|---|---|
| seed row #42.0, inside | 428 | 0.029 | 0.066 | 0.148 | 0.277 |
| graph row ·FEV/OFEV, inside | 532 | 0.315 | 0.698 | 1.52 | 2.75 |
| terrain D = 11, low | 705 | 0.000 | 0.001 | 0.114 | 0.362 |

With 0.2 and the band, a raster-first switch (the bench's order) traces nearly all of the graph row, none of the seed row, and a handful of terrain chunks.

## What gets built

1. `ray-core.js` / `ray-glsl.js`: `tMax` in `traceCPU` / `traceRay`. `pageJob` reports `recordCount` and `occupied`.
2. `stream-core.js`: §2b, `chunkFootprint`, `chooseKinds`; per-chunk kinds in the streamer (lazy switches, no flush), `recordCount` on records jobs.
3. `stream-viewer.html`: the raster target, `GLSL_RAY_BOUND` (`rasterTMax`, `traceBounded`), the path control, `boundProbe`, the checkerboard case, the bench's density row, the page's new invariants.
4. Tests: the bounded `traceCPU` against the DDA, `chooseKinds` by hand, two simulated flights with the path (`test/stream-core.test.js`), and `ray.test.js`'s bound and checkerboard.
5. `experiments/rays.mjs`: a density split and bounded march steps in `docs/ray-results.md`.
6. Notes: this plan, [ray-depth-log.md](ray-depth-log.md), [ray-depth-findings.md](ray-depth-findings.md), and updates to README, CLAUDE.md and ifsandwhats.md.
