# The ray fix: findings

The reading of what [ray-depth-plan.md](ray-depth-plan.md) built: each ray stops at the raster's depth, and the streamer picks raster or ray per chunk by density. What happened along the way is in [ray-depth-log.md](ray-depth-log.md). The CPU numbers are in [ray-results.md](ray-results.md) §3 (`node experiments/rays.mjs`). The GPU numbers need your machine: `?bench` now runs a `density` row next to the other four.

## The short version

- **Both parts work and are verified.**
  - On the GPU, `boundProbe` checks that the raster's depth reads back as its own distance (to 1.6e-4) and that the bounded march equals `traceCPU`'s with the same `tMax`: 0 bad rays in 76,800 over four cases.
  - The new checkerboard case puts ray chunks in front of raster ones, which no lod split does. A bound only 2% short is caught there.
  - In Node, every simulated frame is held to the path rule written again, and a kind switch never shows a hole.
  - 12 planted bugs, all caught: 2 in `traceCPU`, 4 in the viewer's bound, 6 in the streamer. Four of them needed a check made stronger first: two old excuses, a by-hand test, and the checkerboard case.
- **The bound removes most of the march where raster covers the screen.** Mean steps per pixel, unbounded → bounded (CPU twin, 160 × 120):
  - terrain ray ≥ lod 3: 19.6 → 12.3;
  - terrain by density: 17.7 → 9.5;
  - half-space ray ≥ lod 3: 7.7 → 5.6;
  - the GPU probe's terrain: 12.5 → 9.1.
- **The path by density does what it should on two of your three views.** The seed row stays all raster (0 of 428 chunks traced: your 2.1 ms). The graph row goes 512 of 532 traced, from 47 ms of raster toward the ray's < 0.5 ms.
- **Two things are still in the way**, and both need a decision from you (questions 2 and 3):
  - **The ray pass still covers the whole screen.** With only 2 terrain chunks traced, every pixel still marches up to its raster surface or out of the world. My estimate puts the terrain view at ~5 ms by density against 2.6 ms raster only.
  - **Records per pixel can't separate the two rows on its own.** The graph row's nearest chunks (0.26) are less dense on screen than the seed row's densest (0.28). A chunk's occupancy separates them by 60×.
- **One visible cost: no MSAA.** Raster edges are now aliased, as ray edges always were (plan, decision 3).

## Your GPU (2026-11-01, after the fix)

**The terrain from low down** (`eye=1024,1090,300`, `pitch=-0.25`), Safari, wall clock, canvas **2560 × 1107**: 27% more pixels than the first bench's 2560 × 871.

| mode | before the fix (871 tall) | after (1107 tall) | cubes / traced chunks |
|---|---|---|---|
| raster | 2.6 ms | **1.83** | 511K / 0 |
| density > 0.2 | — | **1.83** | 511K / 0 |
| ray ≥ lod 3 | 7.4 (ray pass 5.4) | **4.86** (raster 1.49, ray pass ≈ 3.4; unbounded alone 6.86) | 410K / 14 |
| ray ≥ lod 1 | 7.7 | 7.71 (raster 0.52; unbounded ray alone 8.36) | 142K / 394 |
| ray only | 9.3 | 11.2 | 0 / 705 |

- **The bound halves the ray pass where raster covers the screen.** In ray ≥ lod 3, the pass costs 6.86 ms alone (no raster depth, so unbounded) and about 3.4 ms in the frame. The CPU twin predicted that ratio (19.6 → 12.3 mean steps, §1). Ray ≥ lod 1 saves only ~14% (8.36 → ~7.2), also as predicted (25.9 → 23.2).
- **Density chose the fastest mode**: at this canvas size no terrain chunk clears 0.3 records a pixel, so nothing is traced and there is no ray pass. My "~5 ms" in §2 was for the 871-tall canvas, where 2 chunks just cleared it. The margin is thin, and question 2 would remove the cost of crossing it.
- **Raster got faster: 2.6 → 1.83 ms, on 27% more pixels.** That fits losing MSAA (decision 3), which buys about 30% here, not just aliasing.
- **Ray only scales with pixels** (9.3 × 1.27 ≈ 11.8 against 11.2): the per-pixel cost is unchanged.
- **Hybrids still lose to raster on this view** (4.86 against 1.83 ms), because the ray pass still covers every pixel (question 2).

**The graph row ·FEV/OFEV**, same machine and canvas (2560 × 1107). The raster mode drew 69 of the cut's 532 chunks, against all 532 in the first graph bench. *(Later: it is the same view. The viewer's frustum leaves exactly 69 of the cut's leaves on screen here ([path-cost-results.md](path-cost-results.md)), so the first bench's 532 counted something else; I haven't found what.)* Compare within this run, not against the old 47 ms.

| mode | total | breakdown |
|---|---|---|
| raster | 3.55 ms | 1.17M cubes, 69 draws |
| **density > 0.2** | **1.21 ms** | raster 0.88 (291K cubes, 22 draws) + ray ≈ 0.33; 428 of 532 chunks traced |
| ray ≥ lod 3, ≥ lod 1, ray only | 0.84–0.86 ms | 532 traced |

- **By density is ~3× faster than raster and within 1.4× of ray only.** §2 predicted 1.5–2.5 ms and 4× off the best.
- **The bound is what makes this hybrid pay.** In density mode, the ray pass alone (no raster depth) costs 1.56 ms, *more* than tracing everything (0.86): the 104 chunks kept as cubes are empty to the ray, so unbounded rays fly through them to farther content. Bounded, it costs ~0.33 ms. Before the fix this mode would have cost ~2.4 ms.
- **The bigger canvas keeps more chunks as cubes**: 104 here against the 20 predicted for 871 rows of pixels. The rule is doing what it should (more pixels make the ray dearer against cubes), but these are the full near chunks of §2, which an occupancy term (question 3) would trace, closing most of the 0.35 ms gap.

**The seed row #42.0**, same machine and canvas: raster **1.35 ms** (364K cubes, 92 draws), by density **1.35** (0 traced: no ray pass), ray ≥ 3 / ≥ 1 / ray only 10.2–10.3 ms (428 traced).

**The three views together** (Safari 27, Apple GPU, 2560 × 1107, wall clock):

| view | raster | by density | ray only | fastest |
|---|---|---|---|---|
| seed row, inside | 1.35 | **1.35** (0 traced) | 10.2 | raster |
| terrain, low | 1.83 | **1.83** (0 traced) | 11.2 | raster |
| graph row | 3.55 | **1.21** (428 of 532 traced) | 0.86 | ray |

- **By density is the fastest mode on two views and within 0.35 ms of it on the third**, which no single `rayLod` could do. All three of §2's predictions held: the seed row and the terrain stay raster, and the graph row is mostly traced.
- **Raster got faster everywhere when MSAA went**: the seed row 2.1 → 1.35 ms (−36%), the terrain 2.6 → 1.83 (−30%), both on 27% more pixels. That settles question 4: losing MSAA costs some aliasing and buys about a third of the raster time.

## 1. The bound

From [ray-results.md](ray-results.md) §3, with *covered* the share of pixels whose nearest surface is rasterized:

| world | split | covered | mean steps unbounded → bounded | p95 |
|---|---|---|---|---|
| terrain D = 11 | ray ≥ lod 3 | 72% | 19.6 → 12.3 | 30 → 30 |
| terrain D = 11 | ray ≥ lod 1 | 60% | 25.9 → 23.2 | 69 → 69 |
| terrain D = 11 | by density | 76% | 17.7 → 9.5 | 22 → 17 |
| sphere D = 12 | ray ≥ lod 3 | 74% | 6.0 → 5.2 | 12 → 12 |
| half-space D = 12 | ray ≥ lod 3 | 100% | 7.7 → 5.6 | 12 → 8 |

- **Where raster covers a pixel, its march now ends at the raster's surface**, but it still crosses the empty space up to it, one step per raster chunk or empty octant. That is why the savings are about 40%, not 90%. Low over the terrain the rays graze, so they cross many chunks before reaching the ground.
- **Uncovered pixels (sky) still march out of the world.** With 24% sky on the terrain, they set the p95.
- **Your third bench, re-predicted.** Its ray pass cost about 0.28 ms per mean step on your GPU (ray ≥ lod 3: 5.4 ms at 19.6 steps; ray only: 9.3 ms at 37.5). At 12.3 steps, ray ≥ lod 3 should cost ~3.4 ms instead of 5.4, so ~5.8 ms in all against 7.4. That is still worse than raster only (2.6). The bound was necessary, but on this view it isn't enough (question 2).

## 2. The path by density

Converged, with every chunk switched from raster first, as `?bench` does it (0.2 records per footprint pixel, band 1.5, your 2560 × 871 canvas):

| view | raster / ray chunks | cubes left | bench before (raster / ray only) | expected by density |
|---|---|---|---|---|
| seed row #42.0, inside | 428 / 0 | 1.78M | 2.1 / 8.5 ms | **2.1 ms** (no ray pass at all) |
| graph row ·FEV/OFEV, inside | 20 / 512 | 351K | 47 / < 0.5 ms | **~1.5–2.5 ms** (351K cubes at 3–6 ns, plus the ray) |
| terrain D = 11, low | 717 / 2 | 1.33M | 2.6 / 9.3 ms | **~5 ms** (the full-screen ray pass for 2 chunks) |

These are estimates from your benches' per-cube and per-step costs, not measurements.

- **The seed row: right.** No chunk crosses 0.3 records a pixel, so nothing is traced and the frame has no ray pass.
- **The graph row: ~20× better than raster, ~4× worse than ray only.** The 20 chunks it keeps as cubes are its nearest ones, exactly 2 chunk sides from the eye. Their footprints are large, so their density is 0.26, inside the band. They arrived as records (raster first), so they stay records. They hold 351K cubes and 14.8 MB of the view's records and words.
- **The terrain: 2 chunks traced, and the full-screen ray pass that comes with them.** That is where the remaining cost lives (question 2).

### Records per pixel isn't enough on its own

The measured spread, per leaf, in records per footprint pixel:

| view | median | max | mean occupancy (kept cells / 64³) |
|---|---|---|---|
| seed row | 0.066 | **0.277** | **0.016** |
| graph row | 0.698 | 2.75 (its near chunks: **0.26**) | **0.97** |

On screen, a near graph-row chunk looks *less* dense than the seed row's densest chunk, so no single threshold traces one and not the other. The quantity that differs is how full the chunk is. Records predict raster's cost, but how quickly a ray hits depends on occupancy: in a 97%-full chunk a ray stops in 2–3 steps, and in a 1.6% one it crosses dust (your benches: 0.2 against 4 ns a pixel). The cost comparison per chunk is then:

    trace  ⇔  footprint · c_px(occupancy)  <  records · c_cube

and `rayDensity` becomes `c_px(occupancy) / c_cube` rather than a constant: about 0.05 for full chunks and about 1 for dust. Every job already reports `occupied`, so this is a change to `kindFor` and its two copies. It needs `c_px` at a few occupancies, which is what a `?bench` per view gives (question 3).

## 3. What this changes in ifsandwhats.md

- **Q9 (raster or ray first)**: both paths stay, chosen per chunk. Revision 13 records it.
- **§8.5 step 5's "composited by depth"**: now "the ray stops at the raster's depth". The depth test and `gl_FragDepth` are gone, and so is MSAA.

## Questions

1. **Run `?bench` on the three views again?** It now has five rows, including `density > 0.2`, and reports `baseMs` (clear and blit). Same links as before:
   - the seed row from inside: `?world=row:146&depth=8&eye=32768,40632,32768&yaw=2.4&pitch=-0.3&bench`;
   - the graph row: `?world=row:100&depth=8&eye=32768,40632,32768&yaw=2.4&pitch=-0.3&bench`;
   - the terrain from low down: `?world=shape:terrain&depth=11&eye=1024,1090,300&pitch=-0.25&bench`.

   That tests §2's estimates, and gives question 3 its numbers. While it runs, the HUD's last line shows its progress (mode, seconds converging); the report then stays there, selectable, and in the console as `streamBench {…}` ([ray-depth-log.md](ray-depth-log.md) §6).
2. *(Done: [stencil-pass.md](stencil-pass.md). The boxes are also depth-tested against the raster, which the plan below didn't have; on your terrain the default rule's traced chunks then mark 1% of the pixels.)* **Limit the ray pass to the pixels of traced chunks?** Draw the traced chunks' boxes into the stencil, then run the full-screen pass with a stencil test, so other pixels are rejected before the shader runs. The march could also start at the box's entry. With 2 traced chunks the pass would cost their screen area, not the screen. It's plain WebGL2, and the step after this one if you want hybrids to pay on the terrain.
3. *(Done: [path-occupancy.md](path-occupancy.md). The threshold now runs from 0.26 empty to 0.015 full, fitted to the benches above; the graph row is fully traced, but on the terrain it needs question 2 first.)* **Make the threshold depend on occupancy** (§2's cost comparison)? It's small in code. It needs your bench's per-pixel cost at two or three occupancies, which question 1's views give: dust (seed row), full (graph row) and a surface (terrain).
4. *(Answered by the benches above: raster is 30–36% faster without it.)* **Is losing MSAA acceptable?** The alternative is a depth resolve that cuts rays short at silhouettes, or tracing at sample rate. I'd keep it off unless the aliasing bothers you on your screen.
