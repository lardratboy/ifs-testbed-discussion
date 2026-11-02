# The stencil-limited ray pass

[ray-depth-findings.md](ray-depth-findings.md) question 2, asked for on 2026-11-01 as the step before the scatter world (block-showroom specimens on a terrain, planned on its own branch): **run the ray pass only on the pixels of the traced chunks.** [path-occupancy.md](path-occupancy.md) made it urgent. The rule by occupancy is the first rule to trace chunks on the terrain (27 full chunks at the surface), and with a full-screen ray pass those 27 cost about 2 ms more than they save. Branch `feature/stencil-ray-pass`.

## The short version

- **Each traced chunk's box is drawn into a stencil, and the full-screen ray pass is stencil-tested.** A pixel whose ray meets no traced chunk never runs the march.
- **The boxes are depth-tested against the raster, by hand.** The box shader finds where the pixel's ray enters the box, and drops the fragment if the raster's surface comes first. The first version marked every box whole, and on the checkerboard that marked 99.5% of the pixels for a 1% saving. With the test it marks 81%.
- **Nothing is lost.** Only a traced chunk can stop a ray (raster chunks and undrawn regions are empty to it), and a ray that reaches the raster first can't hit anything the ray pass draws. A new probe, `maskProbe`, holds the mask to the boxes and the raster's depth in float64, both ways. In all four of `raySelftest`'s cases, no pixel was missed and none marked needlessly.
- **What it saves (SwiftShader, 160 × 120, the real shader's bounded steps):**

  | case | traced chunks | pixels marked | steps per view pixel, full screen → stencilled |
  |---|---|---|---|
  | seed row, ray only | 400 | 99.8% | 13.5 → 13.5 |
  | sphere, ray only | 166 | 100% | 15.6 → 15.6 |
  | seed row, checkerboard | 217 | 81% | 10.0 → 9.1 |
  | terrain, ray ≥ lod 1 | 16 | **39%** | 9.1 → **6.7** |

  Ray-only views gain nothing, as expected. The pass now costs what the traced chunks show, so it pays on views where they are few or hidden. **On your terrain bench the default rule's traced chunks are almost all hidden under the raster surface: 1% of the pixels marked, and the march's work falls from 9.6 steps a pixel to 0.1** (§4). The predicted frame is ~1.2–1.3 ms, against 1.83 raster only and ~4 with the full-screen pass.
- **`?bench` has a sixth row**: by density with the full-screen pass (`?stencil=0` for the whole page), right after the density row and on the same converged cut, so one run gives the comparison.

## 1. How it works

`renderView` (stream-viewer.html) now runs in this order:

1. The raster pass, into `rasterTarget(w, h)`: colour and a depth texture, as before.
2. **`markTraced`**: the traced chunks' boxes into a stencil, 1 where marked.
3. The ray pass, full screen, with the stencil test `EQUAL 1`.
4. The colour blitted out. It used to be blitted between 1 and 3, with the ray pass drawing straight into the output.

### Why a second framebuffer

The stencil can't simply be added to the raster's framebuffer. When depth and stencil are both attached, WebGL2 wants them in one image, and that image is the depth texture the ray pass samples. Sampling a texture attached to the framebuffer being drawn is a feedback loop, an `INVALID_OPERATION` whatever the depth mask says. So each raster target has a second framebuffer, `rayFb`. It shares the same colour renderbuffer and has a `STENCIL_INDEX8` renderbuffer of its own, but no depth. The ray pass draws there, then the colour goes out.

### Which pixels a box marks

Every face of each box is drawn, with no culling. A pixel is then marked when its ray, from the near plane on, meets the box. Faces only, no caps: where the near plane cuts a box, a ray through the cut enters the box there and leaves through a face beyond the near plane, and that face is drawn. So the eye inside a box needs no special case (its back faces mark the screen).

Each box is grown by one of its cells (size / 64) all round. That way a ray grazing an edge, where float32 and the rasterizer's snapping disagree about the pixel centre, is still marked.

### The depth test, by hand

The box shader (`BOX_FS`) takes its box as a flat varying, makes the pixel's ray with the ray pass's own `rayDirAt`, and slab-tests it. The eye is at the origin, since positions are eye-relative. It then discards the fragment if

    max(tIn, tNear) ≥ rasterTMax(pixel)

`rasterTMax` is the ray pass's own bound, now split out of `GLSL_RAY_BOUND` as `GLSL_RASTER_TMAX` so both shaders use one text. rayFb has no depth buffer to test against, but the shader can still sample the raster's depth texture, because it isn't attached to rayFb.

A discard in the marking shader stops that fragment's stencil write. The marking pass is cheap (boxes, one texel fetch), and the expensive pass, the march, has a read-only stencil test, which GPUs can apply before the shader runs.

## 2. The probe

`maskProbe(w, h)` renders the view with `passes = 'mask'`. That is the real ray pass, stencil state and all, in colour mode 10, which writes white and returns before marching. Then it reads the raster's depth back (the bound probe's `depth` program) and checks every pixel in float64:

- **missed**: the ray, past the near plane, goes into a traced box (shrunk by the graze) at least 0.1% before the raster's surface, but the pixel isn't marked. The ray pass would never run there, so a hit could be lost.
- **extra**: the pixel is marked, but even against every box grown by twice the pad, and the raster 0.1% further away, it shouldn't be. Then the stencil isn't limiting the pass.

It also reports `hidden`: pixels whose ray meets a traced box only behind the raster, which the depth test exists to skip. And it sums the bounded march's steps over the marked pixels against all of them. `raySelftest` runs it in every case, and `ray.test.js` requires missed = 0 and extra = 0 everywhere. In the hybrid cases it also requires hidden > 0 with under 99% of pixels marked.

The first version of the probe drew a separate flat program after `markTraced`. That tested the marks, but not the ray pass's own stencil state, so a planted bug that switched the test off before the march would have passed (§3).

## 3. Planted bugs

Each was planted in a copy of the page and run through `raySelftest()` (all four cases):

| bug | caught by |
|---|---|
| no depth test (every box marked whole) | mask *extra*: 3,197 pixels on the checkerboard, 11,626 on the terrain |
| the box's exit taken for its entry | mask *missed* (422 on the checkerboard), and raster against ray (237 bad pixels) |
| the ray pass ignores the stencil (marks drawn, test switched off) | mask *extra*, since the mask is drawn by the ray pass itself. The probe's first version drew a separate flat program and would have passed this |
| the stencil never cleared | mask *extra*: the last frame's marks stay |
| boxes not grown (pad 0) | mask *missed*: 4 pixels on the checkerboard, at box edges |
| back faces culled | **nothing, at first.** From outside a box, its front faces alone cover what its back faces cover, so only the eye inside a traced box shows it, and no case put it there. Now each case also runs the probe with the eye at the centre of its smallest traced chunk: on the checkerboard (eye inside a traced lod-0 chunk with raster neighbours) it misses 4,316 pixels. In the ray-only views every neighbour is traced too, so there it changes nothing |
| lod-0 boxes left out | **nothing, and rightly.** In all four views every lod-0 traced box has other traced boxes behind it, so the mask, and the image, come out the same. A box left out matters only where nothing traced lies behind it. Leaving out lod-1 boxes on the terrain, where the 16 traced chunks stand alone: mask *missed* 7,486 pixels (every marked one), and raster against ray 1,052 bad pixels |

## 4. Your terrain, predicted

From `node experiments/rays.mjs` (§3 of [ray-results.md](ray-results.md), new columns *marked* and *stencilled*), the CPU twin over your terrain view at 160 × 120:

| split | raster / ray chunks | mean steps, full screen (bounded) | pixels marked | steps a view pixel, stencilled |
|---|---|---|---|---|
| density > 0.26…0.015 (the default) | 588 / 131 | 9.6 | **1%** | **0.1** |
| ray ≥ lod 3 | 705 / 14 | 12.3 | 28% | 7.1 |
| ray ≥ lod 1 | 327 / 392 | 23.2 | 40% | 19.6 |
| ray only | 0 / 719 | 37.5 | 100% | 37.5 |

**The default rule's traced chunks are nearly all hidden.** They are full chunks (occupancy 1.00), and a full chunk lies under the surface: the raster chunks holding the surface are in front of it. path-occupancy.md called them "at the surface, where a ray stops at once". In fact only 1% of the pixels reach one before the raster does. With the full-screen pass, every pixel still marched up to the raster: 9.6 steps a pixel, which is where the ~2.8 ms came from. With the stencil the march is about 0.1 steps a pixel of the view.

On your GPU a mean step over the whole canvas cost about 0.29 ms ([path-occupancy.md](path-occupancy.md) §3). So, as a prediction:

| split | ray pass, full screen | ray pass, stencilled | frame, stencilled |
|---|---|---|---|
| by density (the default) | ~2.8 ms | **~0.03 ms**, plus the marking (131 boxes) | **~1.2–1.3 ms**, against 1.83 raster only and ~4 with the full-screen pass |
| ray ≥ lod 3 | ~3.6 ms | ~2.1 ms | raster's share plus ~2.1 ms |

The default's frame is then the raster of the 340K cubes it leaves (1.17 ms at 3.44 ns a cube) plus almost nothing. That is path-cost's model frame of 1.30 ms, which assumed exactly this pass. It also says the occupancy rule's traced terrain chunks were a win only because the stencil makes them nearly free. Their real saving is the cubes they take off the raster.

The 160 × 120 view is the CPU twin's, with the eye a few cells off the bench's (as in path-occupancy.md). The 0.29 ms a step comes from wall-clock rows that include the clear and the blit. Your bench will say how far off this is.

## 5. The code

- `stream-viewer.html`:
  - `rasterTarget` gains `rayFb` and a stencil renderbuffer;
  - `BOX_VS` / `BOX_FS` / `markTraced` are new, and `GLSL_RASTER_TMAX` is split out of `GLSL_RAY_BOUND`;
  - `renderView`: blit after the ray pass, `passes = 'mask'`, colour mode 10 in `RAY_FS`;
  - `maskProbe`, called from `raySelftest`;
  - `state.stencil` (`?stencil=0`), and the HUD's "stencil N boxes";
  - the bench's `density/full` row.
- `test/browser/ray.test.js`: the mask assertions, and the bench's six rows.
- `experiments/rays.mjs`: *marked* and *stencilled* in §3.

Nothing in the pure cores changed: no march, no path rule, no streamer decision. The lockstep rules (`traceRay` / `traceCPU`, `rasterTMax` / `boundProbe`) are untouched; `rasterTMax`'s text only moved.

## 6. Your scatter bench (2026-11-02), and the `discard` that defeated it

Your bench of the scatter world's default view (Safari, Apple GPU, 2560 × 1357, wall clock), against what [scatter-findings.md](scatter-findings.md) §5 predicted:

| row | predicted | measured | cubes | traced |
|---|---|---|---|---|
| raster only | ~6.9 ms | **2.95** | 895K | 0 |
| by density, stencil | ~4.6 ms | **5.98** (raster 2.58) | 773K | 109 |
| by density, full-screen ray pass | ~7.0 ms | **5.88** (raster 2.64) | 773K | 109 |
| ray ≥ lod 3 | | 8.35 | 644K | 132 |
| ray only | | 14.49 | 0 | 607 |

Two things were wrong.

- **The raster prediction.** My 2.02M cubes counted every chunk of the cut, not those inside the frustum. `experiments/path-cost.mjs`, which culls as the viewer does, finds 880K on this view; at 3.3 ns a cube that is your 2.95 ms. scatter-findings.md said the counts were high "by the same factor" in all three rows. True, but it hid how far off the absolute numbers were.
- **The stencil saved nothing: 5.98 ms against 5.88.** The ray pass costs ~3.3 ms either way. That is the *full-screen* march: 8.8 bounded steps a pixel at ~0.29 ms a step, scaled to your taller canvas, is ~3.1 ms. And `path-cost.mjs`'s model, with your bench as a fourth view, gives the stencilled frame as 2.83 ms, where you measured 5.98. So on your GPU, every pixel ran the march.

### Why, as far as I can tell

The ray shader ended a miss with `discard`. Safari draws WebGL through Metal (ANGLE), and in Metal a fragment function that can discard runs before the depth and stencil tests, unless it is marked for early fragment tests. GLSL ES 3.0 has no way to ask for that. So the stencil test ran after the march and threw the result away. SwiftShader can't show this: it was 870 ms either way on its bench, but its raster dominates, and on its D = 10 scatter view the mask covers 61% of the screen anyway.

That's a hypothesis, not a measurement, so the next bench tests it directly.

### The fix

A miss now writes transparent black, and the ray pass blends over the raster (`ONE, ONE_MINUS_SRC_ALPHA`). Every hit writes alpha exactly 1 (all colour modes, and the distance encoding), so a hit replaces the pixel exactly and a miss leaves it. That's the same image as before, and `raySelftest` (every probe, five cases) passes unchanged. Without a `discard`, nothing stops the stencil test from running first.

### The bench now answers it

- A new row, **`density, misses discarded (the old pass)`**, sits between *density* and *full-screen*: the same cut and kinds, with the old program. If the hypothesis is right, *density* drops toward raster-plus-a-little while the old pass stays at the full-screen time.
- Every row with traced chunks reports **the share of the canvas the ray pass runs on**, from its own mask read back at canvas size. That tells "the stencil rejects nothing" apart from "the mask covers the screen".
- The header gives **the eye**, so a bench says where it was taken.
- `?raymiss=discard` keeps the old pass for the whole page.

### The fit, with your bench

Your scatter bench joins `experiments/path-cost.mjs`'s `VIEWS` as a fourth view (with its own canvas size; the rest stay at 2560 × 1107). The re-fit: c_px(o) = 0.917 − 0.831·o ns a footprint pixel, c_cube 3.41 ns, so the threshold runs **0.269 → 0.025** (it was 0.262 → 0.015). The scatter view lies 19% above the line (0.477 against 0.400 ns a footprint pixel). The viewer's default is now **0.27…0.025**. On the four views it traces the same chunks, except 42 fewer full chunks under the scatter field (67 of 607 against 109), and the model's frames stay within 0.03 ms. The model reproduces your bench's 109 traced chunks exactly, and its cubes within 2% (761K against 773K).

## 7. The rebench (2026-11-02): it was the `discard`

Your rebench of the same view (`stream-viewer.html?world=scatter:1&depth=12&bench`, Safari, Apple GPU, 2560 × 1357, wall clock, eye 2048,1863,123 yaw 0 pitch −0.16):

| row | total | raster part | ray alone (unbounded) | cubes | traced | ray pass on |
|---|---|---|---|---|---|---|
| raster only | **2.98 ms** | 3.03 | | 895K | 0 | |
| by density, 0.27…0.025 | **2.86** | 2.77 | 3.93 | 819K | 67 | **1%** |
| by density, misses discarded (old pass) | **6.07** | 2.81 | 6.81 | 819K | 67 | 1% |
| by density, full-screen ray pass | **5.90** | 2.80 | 6.88 | 819K | 67 | 100% |
| ray ≥ lod 3 | 6.33 | 2.15 | 9.10 | 644K | 132 | 32% |
| ray ≥ lod 1 | 11.96 | 0.98 | 12.49 | 315K | 433 | 72% |
| ray only | 14.37 | | 14.37 | 0 | 607 | 86% |

**The hypothesis holds.** The same cut, the same 67 traced chunks and the same 1% mask cost 2.86 ms without `discard` and 6.07 with it. The discarding pass costs what the unstencilled one does (6.07 against 5.90), so with `discard` the stencil test ran after the march, and its result was thrown away. Without it, the pass runs on the 1% and costs about 0.1 ms (2.86 total against 2.77 for its raster part).

What else it says:

- **By density now beats raster only**, by 0.12 ms (4%). It's small because the scatter view has little to trace: 67 chunks, 9 of them inside the frustum, almost all hidden under the raster surface. It's the first bench where the rule's frame is below raster only on a view that has both kinds.
- **The model was right this time.** `path-cost.mjs` predicted 2.83 ms for the stencilled frame before the fix (§6), and the refit gives **2.87** for the default rule against your **2.86**. Its cubes left are 804K against your 819K (2% under, as before).
- **The stencil pays for the mixed rows too.** Ray ≥ lod 3 fell from 8.35 to 6.33 ms with a 32% mask, and ray only from 14.49 to 14.37 with 86%. Ray only marks 86%, not 100%: the sky above the hills meets no chunk.
- **The mask shares match the CPU twin.** [scatter-findings.md](scatter-findings.md) §5 predicted 84% for ray only and 29% for ray ≥ lod 3 (at 160 × 120); your GPU's masks, read back at canvas size, are 86% and 32%.
- **The *ray* column is not the ray pass's share of the frame.** It is ray alone, with no raster depth to stop the march (the bench's comment says so), so it can exceed the total. The pass's share is the total less the raster part.
- **The fit doesn't move.** The rebench replaces the scatter view's times in `VIEWS` (raster 2.95 → 2.98, ray only 14.49 → 14.37). c_px(o) = 0.917 − 0.832·o, c_cube 3.41 ns, so the threshold stays **0.269 → 0.025** and the viewer's default stays 0.27…0.025.

## 8. The terrain rebench (2026-11-02): the hybrid pays

Your bench of the terrain from low down (`stream-viewer.html?world=shape:terrain&depth=11&eye=1024,1090,300&yaw=0&pitch=-0.25&bench`, Safari, Apple GPU, wall clock), now on a **2560 × 1357** canvas (2026-11-01's was 2560 × 1107):

| row | total | raster part | ray alone (unbounded) | cubes | traced | ray pass on | §4 predicted the mask |
|---|---|---|---|---|---|---|---|
| raster only | **1.74 ms** | 1.78 | | 474K | 0 | | |
| by density, 0.27…0.025 | **1.53** | 1.38 | 5.79 | 354K | 82 | **0%** | 1% |
| by density, misses discarded (old pass) | **5.50** | 1.40 | 8.56 | 354K | 82 | 0% | |
| by density, full-screen ray pass | **5.32** | 1.40 | 8.30 | 354K | 82 | 100% | |
| ray ≥ lod 3 | 4.14 | 1.48 | 8.94 | 373K | 14 | 25% | 28% |
| ray ≥ lod 1 | 9.72 | 0.55 | 12.21 | 142K | 394 | 41% | 40% |
| ray only | 16.75 | | 16.90 | 0 | 705 | 100% | 100% |

- **By density beats raster only by 0.21 ms (12%).** That's the first time on the terrain. On 2026-11-01 the rule traced nothing there, and without the stencil the 82 chunks it traces now would have cost 5.32 ms. The saving is the 120K cubes those chunks take off the raster; the pass that draws them costs **0.15 ms** (1.53 total against its 1.38 raster part), marking 82 boxes included. All of them are hidden under the raster surface: the mask rounds to 0% of the canvas.
- **The `discard` result repeats.** On the same cut, the discarding pass (5.50) costs what the full-screen one does (5.32), as on the scatter view (§7). Two views, two cuts, the same finding.
- **The CPU twin's masks hold**: 25% / 41% / 100% against the 28% / 40% / 100% §4 predicted at 160 × 120. The ray ≥ lod 3 row is §4's "raster's share plus ~2.1 ms" scaled to this canvas (×1.23): ~2.6 ms predicted, 2.66 measured (4.14 − 1.48).
- **The default's frame came in above §4's 1.2–1.3 ms**, partly because of the taller canvas. At this canvas `path-cost.mjs` says **1.41**, against 1.53 measured, and it traces exactly your 82 chunks. Its error is in the raster, not the rays: it charges the mean c_cube (3.44 ns), and this frame's raster ran at 3.90 ns a cube (1.38 ms over 354K). The model's ray term (0.23 ms) was above the measured 0.15.
- **Ray only costs 0.396 ns a footprint pixel**, against 0.359 on 2026-11-01 (10% more). That bench had no marking pass, and with every chunk traced the boxes are marked whole and overlap. That's a guess; I haven't measured the marking alone.

### The fit, with the terrain rebench

The terrain view in `path-cost.mjs`'s `VIEWS` now has this bench's times and canvas (raster 1.74, 473.6K cubes, ray only 16.75, 2560 × 1357). The re-fit: c_px(o) = 0.928 − 0.830·o ns a footprint pixel, c_cube 3.44 ns, so the threshold runs **0.270 → 0.029** (it was 0.269 → 0.025).

**The viewer's default stays 0.27…0.025.** At 0.03 the model traces fewer chunks (55 instead of 82 on the terrain, 47 instead of 67 on the scatter view), and no view gets faster: the terrain goes from 1.41 to 1.45 ms, the scatter view from 2.90 to 2.91, and the seed and graph rows don't change. Your bench also found the traced chunks cheaper than the model does, which favours tracing more, not fewer. The difference between 0.025 and 0.029 is smaller than the fit's own scatter: the views lie from 12% below the line (the graph row) to 15% above it (the scatter view).

## Questions

1. ~~**Re-run `?bench` on the scatter world**~~ Done 2026-11-02 (§7): *density* 2.86 ms, the old pass 6.07. Metal ran the march before the stencil test.
2. ~~**Re-run `?bench` on the terrain**~~ Done 2026-11-02 (§8): *density* 1.53 ms against raster only 1.74, the old pass 5.50. The hybrid pays on the terrain.
3. **The graph row and seed row** should be unchanged (their traced chunks cover the screen, or there are none). A bench there, on the 2560 × 1357 canvas the last two used, checks that the marking pass costs nothing noticeable, and would put all four views of the fit on one canvas and one pass. The graph row is the one to watch: every chunk is traced, so if marking overlapping boxes costs something (the 10% in §8), it shows there.
4. **Measure the marking alone?** A bench row that marks the boxes and skips the march would settle the 10% in §8. It's a few lines in `streamBench`, if the graph row's bench suggests it matters.
