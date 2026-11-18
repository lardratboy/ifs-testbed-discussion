# What a D = 13 city frame costs

Asked for 2026-11-18: "D=13 city is a bit slower than I expected (below 60 fps), let's investigate. My guess is that it's all the internal structure in the buildings? Itemize our rendering and scene prep costs."

**Short answer.** The frame is bound by the GPU's raster pass, and that pass is bound by geometry, not pixels. It costs about 4.5 ms per million cubes on the M2 Max in Chrome. Down among the buildings a D = 13 view draws 5–6.5 million cubes, which comes to 20–31 ms. The guess is right: **the buildings' insides are 55–62% of those cubes** (72–76% of the triangles). A second, independent cost is that **every cube runs 36 indices (24 vertices, 12 triangles) however few of its faces show**. Drawing only the three faces that can face the eye gives the same frame byte for byte and halves the pass. The main thread costs 1–4 ms a frame and isn't the problem.

The numbers come from three scratch scripts (§6). Three faces a cube was then built (§8); the insides stay as they are (§7).

## 1. Where the frame goes

Headless Chrome on the machine's GPU (ANGLE's Metal renderer, M2 Max), 2560×1600, the page's own `streamBench` on the wall clock with raster only (the viewer's default), converged first. "Page frame" is the main thread's time inside each rAF callback (move, cut, cover, service, the GL calls), measured over 3 s of each.

| view (D = 13, seed 1) | cut leaves | cubes drawn | triangles shown | raster GPU | occlusion queries on | page frame at rest | page frame flying (p50 / p95) |
|---|---|---|---|---|---|---|---|
| opening (over the skyline, 1,366 up) | 218 | 1.76M | 7.24M | 6.4–11 ms | nothing hidden | 0.6 ms | 2.4 / 3.2 ms |
| mid (600 up, eye 3000,600,3000) | 1,022 | 6.48M | 26.9M | 26–31 ms | 0.52M skipped: 26–30 ms | 0.9 ms | 4.2 / 6.1 ms |
| low (200 up, eye 4100,200,3900) | 1,024 | 5.66M | 20.7M | 24–27 ms | 2.93M skipped: **16.8 ms** | 0.9 ms | 3.3 / 4.2 ms |
| street (22 up, eye 4096,22,3700) | 1,024 | 4.90M | 19.0M | 20–22 ms | 2.70M skipped: **13.7 ms** | 0.9 ms | 3.2 / 4.3 ms |

For scale, the same bench elsewhere: city D = 11's opening view 2.85M cubes, 9.9 ms; D = 12's 3.01M, 10.6 ms; the D = 14 kit's opening view 1.60M cubes, 5.8 ms. **D = 13's opening view is cheaper than D = 11's.** The slow frames come once the eye comes down into the city, where the cut fills with lod 1 and 2 chunks of buildings.

The main thread never spent more than 8 ms on a frame in any of these runs. Flying, its largest items are `coverOf` (40–150 ms over 3 s), `selectChunks` (35–75 ms), the cover tree's rebuild (`buildCoverTree` + `syncCoverTree`, 30–85 ms), garbage collection (~50 ms) and `recover`. That's a few ms a frame. Uploads (`install`, `bufferData`) are about 10 ms over 3 s. At rest `renderView`'s GL calls are about 0.3 ms a frame.

The machine wasn't idle (load average 1.6–4.5 across the runs), and the same view timed 6.4, 8.0, 11.2 ms in three runs. Read the table to ±30%. Safari has been about half Chrome's cost on this GPU in earlier benches (path-occupancy.md), so these are the pessimistic browser's numbers.

## 2. Geometry, not pixels

The same two views at three sizes (device pixels):

| view | 1280×800 (1.0 Mpx) | 2560×1600 (4.1 Mpx) | 3456×2234 (7.7 Mpx) |
|---|---|---|---|
| mid | 30.9 ms | 26.7 ms | 28.8 ms |
| low | 25.9 ms | 26.4 ms | 31.0 ms |

Flat. Fill rate and overdraw don't decide the frame; the vertex and triangle work does. So a smaller window won't help, and what helps is fewer cubes or less work per cube.

## 3. Per cube, not per face

The raster pass draws each record as `drawElementsInstanced(TRIANGLES, 36, …)`: 24 vertex-shader runs and 12 triangles a cube. A face the record's mask hides is thrown off screen in the vertex shader (`gl_Position = vec4(2, 2, 2, 1)`), so its triangles are dropped cheaply but its vertices are still shaded. That's why the cost follows cubes, not shown faces. The kit shows 6.8 triangles a cube and the city 4.1, and both cost about 3.6–4.5 ms per million cubes.

**At most three faces of a cube can face the eye**, and which three is the sign of the cube's centre relative to the eye on each axis: the +x face can only be front-facing if the centre is at negative x from the eye. A copy of the page (a gitignored `mutant-*.html`, removed after) drew 18 indices a cube (12 vertices), choosing face `2k + (centre[k] < 0 ? 0 : 1)` for axis k, with culling on as now. When the eye is inside a cube's slab on an axis, both of that axis's faces are back-facing, so it doesn't matter which one is chosen: it's culled either way.

Same page, same converged view, drawn both ways by `renderPixels` and compared byte for byte, in the attribute colours and in colour mode 5 (distance as 24 bits): **0 bytes differ** on all six views tried (city D = 13 opening, mid, low, street; the D = 14 kit; the caves).

| view | 36 indices | 18 indices |
|---|---|---|
| city D = 13 opening | 6.4–11 ms | 4.2 ms |
| city D = 13 mid | 26–31 ms | **15.0 ms** |
| city D = 13 low | 25.7–26.6 ms | **12.8 ms** |
| city D = 13 street | 21.8 ms | **11.1 ms** |
| kit D = 14 opening | 5.8–8.8 ms | 3.9 ms |

This is a change to `rasterVS` and one draw call, and every world gains from it. The body, preview and wireframe shaders draw cubes the same way and could follow.

## 4. The insides

A second D = 13 city was built in Node with buildCity's own code and every room and stair-core tile (kinds `K_ROOM`, `K_CORE`) made solid. That keeps the facades, roofs, landmarks and ground, and fills the open windows and doors. Then both cities were cut from each view at detail 4, every leaf run as a records job (lod 0 *any*, coarser *shadow*, as the viewer), counting what lies in the view's frustum. The model agrees with the page: 1.79M cubes and 7.32M triangles from the opening view against the page's 1.76M and 7.24M.

| view | as built: cubes / triangles in view | insides solid | share from insides (cubes / triangles) |
|---|---|---|---|
| opening | 1.79M / 7.32M | 1.39M / 4.09M | 22% / 44% |
| mid | 6.77M / 28.07M | 2.72M / 6.82M | **60% / 76%** |
| low | 5.79M / 21.14M | 2.18M / 5.27M | **62% / 75%** |
| street | 5.18M / 20.02M | 2.34M / 5.70M | **55% / 72%** |

The city as built shows about 2 faces a cube against the shell's 1.2. Its walls are one voxel thick and show both sides, and floors are seen from above and ceilings from below. In the mid view, lod 1 carries 7.1M of the 14.0M quads in view (as built) against 1.2M solid, and lod 2 4.0M against 1.1M. So most of the insides are drawn at lods where a cell is 2–4 voxels and a room is 2–4 cells across: barely legible, and mostly behind facades.

The shell DAG is 57,359 nodes against 292,878 and builds in 0.43 s against 1.3 s. Most of the city's distinct nodes are its insides.

Both changes together would bring the mid view from ~28 ms to something like 2.7M cubes at ~2.3 ms a million, **~6 ms**. That's an estimate from the two measurements, not a measurement.

## 5. Scene prep

Node, one thread, M2 Max:

| step | cost | where |
|---|---|---|
| `cityPlan` | 150 ms | main thread, at load and on a new seed |
| `buildCity` | 0.9–1.3 s (292,878 nodes) | main thread: **a stall of about a second** when the world opens or the seed changes |
| `createCounts` | 15 ms | main thread |
| `worldSnapshot` | 3 ms (10.1 MB of keys, cloned to each worker) | main thread |
| the colour's plan, rebuilt in each worker | 18–24 ms (the first job) | each worker, once a world |

The chunk jobs (cut and split, as the streamer asks for them):

| view | jobs | no colour, one thread | with the city's colour, one thread | ~ on 4 workers |
|---|---|---|---|---|
| opening | 288 | 0.94 s (median 2.7 ms) | 4.4 s (median 14.6 ms) | 1.1 s |
| mid | 1,290 | 5.0 s (median 3.2 ms) | 24.6 s (median 16.1, p95 45.7 ms) | 6.2 s |
| street | 1,272 | 4.1 s (median 2.1 ms) | 19.7 s (median 10.1, p95 45.0 ms) | 4.9 s |

Colour is 80% of a job, the most at lods 1 and 2 (22–30 ms a job with colour, against 4–7 ms without). That's how long a view takes to fill, not what a frame costs: jobs run in the workers, and the page only installs their results.

## 6. How it was measured

Three scripts in the session's scratchpad, not in `experiments/`:
- **city-frame.mjs**: headless Chrome on the GPU through `test/browser/harness.js`. It runs `streamBench` on views given by link (`&eye=&yaw=&pitch=`), CPU-profiles the main thread over 3 s at rest, flying (W held) and turning (← held), records each rAF callback's time (rAF wrapped before the page loads), and optionally compares 36 against 18 indices in one page.
- **city-shell.mjs**: the solid-insides city and the per-view counts of §4.
- **city-prep.mjs**: §5's table.

If one of the fixes is taken up, its script should come into `experiments/` with it, and the byte-for-byte check of §3 should become a test.

## 7. Questions, answered

Answered 2026-11-18:

1. **Three faces a cube: built** (§8).
2. **The insides at coarse lods: no.** "Let's not play with lods for the building interiors." The insides stay at every lod.
3. **The build's second on the main thread: fine for now.**

## 8. Three faces a cube, built

`rasterVS` (stream-viewer.html) takes `k = gl_VertexID / 4` as an axis and draws the face `2k + (c[k] < 0 ? 0 : 1)` on the eye's side of it, `c` the cube's eye-relative centre; the raster's draw is 18 indices (`RASTER_DRAW.tris`), the first three faces of `cubeIndex`. The wireframe shares the shader (`rasterVS(hideAlso)`), so it draws the first three faces' lines, 30 of the 60. `cubeIndex` itself is unchanged: the preview's and the bodies' shaders turn their cubes and still draw all six. The wireframe's "sent" count is 6 triangles a cube now.

**The reference stays in the page.** `rasterVS('', true)` is the six faces of before (`ALL_SIX`, 36 indices), linked only by `facesSelftest()`, which draws each view with it and with the page's program and wants the same bytes: raster only, in the world's colours and as distance (mode 5), at the world's eye and at two eyes a few voxels off its surface (on a face plane, and in a cube's middle, where the cubes beside the eye sit in its slab), each looking six ways. `stream.test.js` runs it on the kit, the D = 9 city, the sphere at detail 1 (open sides) and a clay block, then **4 mutants of the page** (`FACES_MUTANTS`): the far side chosen, one axis deciding for all three, two faces (12 indices), the wireframe's two faces (`wireSelftest`). One more was tried and dropped. The wireframe drawing all 60 lines sends vertex ids past 11, which index past the three-face shader's arrays. GLSL leaves that undefined, ANGLE clamps it, and the lines landed on lines already drawn.

**What it bought**, the page itself afterwards, the same bench and views as §1 (load average about 3):

| view | before: raster / with occlusion queries (the city's default) | after: raster / with queries |
|---|---|---|
| city D = 13 opening | 6.4–11 ms / no gain | 4.2 / 5.0 ms |
| city D = 13 mid | 26–31 / 26–30 ms | 14.7 / 15.6 ms |
| city D = 13 low | 24–27 / 16.8 ms | 12.9 / **7.3 ms** |
| city D = 13 street | 20–22 / 13.7 ms | 11.1 / **5.8 ms** |
| city D = 11 opening | 9.9 ms | 6.6 / 7.5 ms |
| kit D = 14 opening | 5.8–8.8 ms | 3.9 / 4.7 ms |

The 600-up view, which occlusion barely helps (0.5M of 6.5M cubes hidden), is the slowest left, at ~15 ms in Chrome.

The render film (renderanim/) shows the viewer's shader and draw call in its code panels; they and the narration of chapters 12–14 say three faces now, and `check.mjs` holds the new lines. The film's own shader keeps six faces, since its knobs show the faces the viewer never draws. The renderer explainer's copy of the pass draws six, and its §5 says so.
