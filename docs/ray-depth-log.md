# The ray fix: log

What happened, in order. The plan is [ray-depth-plan.md](ray-depth-plan.md), and the reading of the numbers is in [ray-depth-findings.md](ray-depth-findings.md). Branch `feature/ray-depth-density`.

## 1. The bound, on the CPU

`traceCPU` takes `tMax` and stops at `min(tExit, tMax)`; `traceRay` does the same, line for line. The DDA in `test/ray-core.test.js` now also reports the distance at which it enters its hit voxel, so the new test can draw `tMax` around each ray's real hit (between half and 1.5 times it). About half the hits then fall behind the bound. On five worlds and two eyes each, the bounded march hit exactly what the DDA hits before `tMax`, nothing behind it, and never took more steps than unbounded.

Two planted bugs were both caught: the loop testing `tExit` instead of the bound, and a bound one voxel too far (`tMax + 1`).

## 2. The bound, on the GPU, and two holes in the old checks

The raster pass now draws into `rasterTarget(w, h)`, a colour renderbuffer and a `DEPTH_COMPONENT24` texture. `renderView` blits the colour to wherever the frame is going, and the ray pass reads the depth through `rasterTMax`. The three self-test renders (distances, words, who-drew) share one helper now, `renderPixels`, and pass their framebuffer as `out`.

`boundProbe` passed on the first run. On the hybrid terrain:
- 11,714 of 19,200 pixels were covered by raster;
- the depth read back within 1.6e-4 of the raster's own distance;
- the bounded GPU march equalled `traceCPU` with the same `tMax` on all 19,200 rays;
- every covered pixel had a ray hit behind the raster, which the bound now cuts;
- mean steps fell from 12.5 to 9.1.

Then the planted bugs, each run on the terrain case with a small runner script:

| bug | before the fixes below | after |
|---|---|---|
| the depth→distance formula drops `/ d·forward` | passed | passed (the view has no ray content in front of raster; see §4) |
| the GLSL loop ignores the bound | `boundProbe` 0 bad; raster-vs-ray 0 bad, at **39% agreement** | 11,714 bad rays; 8,524 bad pixels |
| `renderView` never binds the raster depth | only the GL error (1282); raster-vs-ray 0 bad at 92% agreement | 1,052 bad pixels, and the GL error |

So both checks had holes:

- **`boundProbe` excused hits the bound should cut.** The trace probe's "near" excuse passes a GPU hit when the exact ray really passes through that voxel, which assumes a CPU miss means the ray missed the geometry. With a bound, the CPU can miss because of the bound. Now a GPU hit that the bound cuts on the CPU is excused only when it lies within float32 of the bound.
- **Raster against ray excused squarely hit cubes.** Its "the raster's cube is a near miss" test asked only that the ray pass through the cube grown by the 0.05 px pad. That is also true of a ray that hits the cube squarely. The depth test had hidden this since step 5, because a ray hit behind the raster could never win a pixel. Now, when the raster shows the nearer surface (or the ray shows nothing), the ray must pass through the grown cube but not the shrunk one, so a real edge graze. When the ray's hit is nearer, only its own cell is judged, as before.

The tightened excuse first flagged 8 pixels on the unmutated terrain. All 8 had the ray nearer, and the raster-only image showed a cube squarely behind a near cell the ray only clipped: the rasterizer had snapped past the near cell. The first fix had applied the cube test to every disagreement, including these. Asking it only when the raster is the nearer side gave 0 bad on the control, with both bugs still caught.

`PROBE_BOUND_FS` first repeated the ray pass's `traceRay(...)` line. Both now call one GLSL function, `traceBounded`, so the probe tests the line the ray pass runs.

## 3. The path, in the streamer

`chooseKinds` and the lazy switch are in [stream-core.js](../stream-core.js) §2b. Every job reports `recordCount`, records or page.

Things the tests found on the way:

- **A replaced entry looked like an eviction.** The sim records every `dispose` as an eviction, and `frameChecker` refuses the eviction of a wanted chunk. A switch disposes the entry it replaces, so the first density flight failed at frame 20. The sim now reports a disposed key that is still resident at frame end as `replaced`, not `evicted`.
- **The sim's dispose hook was only wired when `fly` made the streamer.** The switching test flies one streamer through five phases, so it saw no disposals at all. `createSim` now offers `makeStreamer()`, wired to the same list.
- **The graph row at L = 6 came out 80% traced**, not the "over 80%" I had guessed. A band of lod-3 chunks arrived as records before their parents had become pages, and their densities (0.13–0.3) fall inside the band, so they stay records. That is the band doing its job; those chunks are near break-even either way. The test's bar is 70%, and the seed row's 25% (it measured 6%).

Six planted bugs:

| bug | caught by |
|---|---|
| no hysteresis on the page side | the frame invariant (the rule written again) |
| a child doesn't inherit its parent's kind | **nothing, at first**: the flights never reach it, since a parent becomes a page only after its children have loaded. Now the by-hand `chooseKinds` test |
| a switch doesn't return the old entry's bytes | the new byte-count invariant |
| a switch doesn't dispose the old entry | the new switches = disposals invariant |
| `nextJob` skips a resident chunk of the wrong kind | never converges |
| `rayLod` off by one (`>` for `≥`) | the frame invariant |

## 4. The viewer, and a checkerboard

The control is now **path**: by density (the default), raster only, ray from lod n, and a checkerboard. `setPath` replaces `setRayLod` and no longer flushes. The bench runs five modes (raster, density, ray ≥ 3, ray ≥ 1, ray). The page's `invariants()` carries the same three new checks as `frameChecker`, and `isConverged` now waits for kinds.

`raySelftest` has a fourth case, the seed row with a checkerboard of kinds (by chunk and lod parity). A lod split puts the traced chunks far and the rasterized ones near, so the bound only ever cuts ray hits that lie *behind* the raster. A bound cut too short only hides ray hits *in front* of the raster, which is why the first planted bug of §2 passed. The checkerboard has both, side by side, at every lod.

The four cases on SwiftShader (`ray.test.js`, all passing):

| case | traced / raster chunks | pixels covered by raster | ray hits the bound hides | mean steps unbounded → bounded | bad rays / bad pixels |
|---|---|---|---|---|---|
| seed row, ray only | 400 / 0 | 0 | 0 | 13.5 → 13.5 | 0 / 0 |
| sphere, ray only | 166 / 0 | 0 | 0 | 15.7 → 15.6 | 0 / 0 |
| terrain, ray ≥ lod 1 | 16 / 200 | 11,714 | 11,714 | 12.5 → 9.1 | 0 / 0 |
| seed row, checkerboard | 217 / 183 | 13,997 | 4,435 | 12.7 → 10.0 | 0 / 0 |

On the checkerboard, the bug that had passed in §2 (the formula without `/ d·forward`) gives 172 bad rays and 111 bad pixels. A bound only 2% short gives 17 bad rays and 9 bad pixels.

`streamSelftest` (`stream.test.js`) now flies under the default path, by density, with the page's new invariants on every frame: 452 frames, 0 violations.

## 5. Numbers

`experiments/rays.mjs` gained a density split and bounded steps ([ray-results.md](ray-results.md) §3). Two readings changed the findings:

- **On the terrain, density traces 2 chunks**, and the full-screen ray pass that comes with them still averages 9.5 steps a pixel (from 17.7). The bound helps, but the pass still covers every pixel.
- **The graph row keeps its 20 nearest chunks as cubes** (351K cubes). Their density is 0.26, inside the band, so they stay raster after a raster-first start. That is less dense on screen than the seed row's densest chunk (0.277), while their occupancy is 0.97 against the seed row's 0.016. So records per footprint pixel alone can't separate the two rows; occupancy can ([ray-depth-findings.md](ray-depth-findings.md) §2).

## 6. "It never produced a report"

You tried several `?bench` links (2026-11-01) and none gave a report. Two things in the page could each do that, and the first one dates from step 5:

- **The report was on screen for about 100 ms.** `boot()` appended it to the HUD once. The bench then handed the frame loop back, and the loop rewrites the HUD from scratch every 6 frames, so the next refresh wiped it. Only the console's `streamBench {…}` line kept it.
- **An error inside the bench was silent.** The bench pauses the loop's HUD while it runs. If anything threw, the promise rejected with no message and the HUD stayed paused.

What I ruled out:
- **The new lazy switching.** I replayed the bench's mode changes (density, off, density, ≥ 3, ≥ 1, ray) on your three views at 2560 × 871 in the Node sim, and every mode converged, in 0–12 s of simulated time.
- **A hang in headless Chrome.** Its bench was only slow: Chrome has the GPU timer, so it draws 130 frames per mode, at seconds a frame under SwiftShader.

What changed:
- While the bench runs, the HUD shows a progress line: the mode, how long it has waited to converge, and how many chunks are missing or still switching.
- The report stays in the HUD afterwards, selectable for copying, and marks any mode that didn't converge.
- An error goes to the HUD with the loop restored (`try` / `finally`).
- `?bench=wall` forces the wall clock, the path Safari takes, so it can be tried in Chrome too.
- `window.__streamer` exposes the streamer to the console.

What actually stopped your runs isn't known yet. If it happens again, the HUD now says where (a mode stuck converging) or why (the error).
