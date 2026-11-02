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

## Questions

1. **Re-run `?bench` on the terrain** (your third view, `stream-viewer.html?world=shape:terrain&depth=11&eye=1024,1090,300&yaw=0&pitch=-0.25&bench`). The rows to compare are *density* and *density, full-screen ray pass*. §4 predicts the first near 1.2–1.3 ms (below raster only, 1.83) and the second near 4 ms. If the stencil row is still above raster only, the per-pixel cost of the marking or of a rejected fragment is higher on your GPU than the model assumes, and the bench says by how much.
2. **The graph row and seed row** should be unchanged (their traced chunks cover the screen, or there are none). A bench there checks that the marking pass costs nothing noticeable.
