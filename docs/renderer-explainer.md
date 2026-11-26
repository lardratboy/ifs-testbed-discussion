# The renderer explainer

Asked for on 2026-11-06: "I have been looking over the code for about 30 minutes and I can't quite see the big picture yet." So [renderer-explainer.html](../renderer-explainer.html) puts the big picture first, in §1, and every later section hangs off it. It's the companion to [dagskits-explainer.html](../dagskits-explainer.html), which covers the DAG the renderer draws from. Serve the folder (`npm run serve`).

**The page matches the viewer at commit `3d7894a` (2026-11-26)**, and says so at the top and in its footer. That's a decision (2026-11-26, the refresh below): the page isn't kept in step with the viewer line by line. It's refreshed when the renderer changes a lot, and the commit it names moves then.

## The refresh, 2026-11-26

**What changed a decision.** The page now states which viewer commit it matches, instead of trying to stay in sync. Its cores are imported, so they're always current, and the reading order's line numbers are looked up live. But the lab's passes are a copy, and the prose describes the viewer at one moment. You chose "state it outright and refresh on major changes" over keeping it 100% in sync. Its demos also start at the viewer's defaults now: the shadow rule, detail 4, raster only. The first version used the streamer's own defaults (adaptive, 2, by density), and those had stopped being what you saw in the viewer.

**What it covers now.** A refresh on 2026-11-26 brought in what landed after the first version (2026-11-06):
- §4: `fastChunk`, what the workers run. The demo runs it cold and warm beside `expandChunk` and shows that the bytes are the same.
- §5: three faces a cube. The lab draws 18 indices, and §5's demo switches between three and six faces.
- §3: the locked lod, as a slider.
- §4: the shadow rule and lod acne.
- §1: the viewer's frame as it is now, and the map's cards and tours.
- §8 and §9: the ray path marked opt-in, with §9's cost model dated before three faces.
- §10: actors and the passes after `renderView`.
- §7: the flip fix and the one log.
- A new §11 on universes: the real `selectForest` on six instances of three kits, the cache keyed by world chunk, and the turned raster program's lines.

The reading order is §12 now.

## What's on it

| § | What it shows | What runs |
|---|---|---|
| 1 | The viewer's frame (the streamer's four lines, the endless lattice's tick, the edit flip, `draw()`), five facts, a map of every function by thread and rate, tours (a frame, a chunk's life, a pixel, a click), and what the current view costs | the streamer, live |
| 2 | Level, lod, voxel, cell, brick, chunk; one voxel's walk from the root, and its Morton address | `nodeAt`, `mortonOf`, the real store |
| 3 | The cut, in a slice through the eye, draggable, with detail, the locked lod and the cap; the same relative view at D = 10 to 16 | `selectChunks` through the streamer, `buildKit` |
| 4 | One chunk, layer by layer: kept, buried, tail, dropped, apron; a record's bits; five lod rules (shadow first); `fastChunk` cold and warm beside `expandChunk`, held to its bytes | `expandChunk`, `fastChunk`, `createJobCache` |
| 5 | That chunk as one instanced draw: three faces a cube or six, sent against exposed, open sides | `GLSL_DECODE`, its own small GL context |
| 6 | Why seams crack, and what the open side and the tail do | **a 2D model** |
| 7 | The streamer: how each region is drawn, the queue with reasons, the budgets; fly, flush, starve it | `createStreamer`, `StreamPool`, real workers |
| 8 | Real pages for the leaves crossing the eye's plane, classify's empty blocks as a picture, one ray's march, one brick's bits | `pageJob`, `createBrickPool`, `buildCoverTree`, `classifyPagesCPU`, `traceCPU` |
| 9 | The path rule as a chart, with its threshold line; the bench table | `chooseKinds`, `densityThreshold`; the benches are copied from the docs |
| 10 | The frame after each pass: raster, depth, stencil, ray, a heat map of march steps; bound, stencil and occlusion switches; what the viewer draws after `renderView` | the lab, below |
| 11 | A universe: six instances of three kits from above at the eye's height, the forest's leaves by lod, every copy of a world chunk on hover, and the turned draw's lines | `buildKit`, `createUniverse`, `selectForest` on this thread (nothing streamed) |
| 12 | A reading order, with line numbers looked up as the page loads (and the viewer's line count) | `fetch` of the sources |

## Decisions

1. **One world, one eye, one streamer.** A world picker in the nav bar sets it for every section, so what you do in one shows up in the others.
2. **Real workers, not a simulation.** The pool is `StreamPool`, and the jobs are `chunk-worker.js`. Its streamer is the real one behind a small wrapper (`gate`) that can cap `nextJob`. The throttle isn't in the viewer. It exists so a person can watch a world load, and the page says so.
3. **One lab canvas, moved around.** §7, §9 and §10 each have a host, and the one GL context's canvas moves to whichever is most in view. So there's one set of textures, and only one draw a frame.
4. **Line numbers are looked up, not written.** A `.ref` names a file and a string to find. Numbers typed into prose go stale; `CLAUDE.md` already protects sol-v3 for that reason.
5. **Nothing computed on the page is copied into the prose.** Numbers in sentences come from the docs, each named. Numbers in read-outs are measured there.
6. **The page names the viewer commit it matches** (2026-11-26). It's refreshed on major renderer changes, not kept in step. A refresh moves the commit in three places: the note under the header, §12's "what this page's lab leaves out", and the footer.
7. **The demos start at the viewer's defaults** (2026-11-26): lod 0 *any* and *shadow* above it, detail 4, raster only. The streamer is created with those options, because stream-core's own defaults (adaptive, 2) are still what its tests use.

## What isn't the repo's own code

- **The lab's passes.** `GLSL_DECODE`, `GLSL_ATTR`, `GLSL_RAY` and `GLSL_RAY_ATTR` are imported. The wrappers around them (`rasterVS`, `RASTER_FS`, `RAY_FS`, `BOX_FS`, `renderLab`) are a shortened copy of `stream-viewer.html`'s at `3d7894a`, because the viewer's live in its page script and can't be imported. **A change to the viewer's passes won't reach this page until a refresh.** `rasterVS` has the viewer's three-face choice and its `all` switch (six faces), but not `turned`: §11 shows that program's lines and draws the universe in 2D. It adds mode 11 (march steps as heat) and `uUnbound`, for §10.
- **§11's code blocks** are the viewer's lines, abridged (`selectForest`, the turned `rasterVS`, `frontFace`).
- **`logMarch`** in §8 is `traceCPU` with a log in it. The page runs `traceCPU` too and says whether they agree.
- **§6's picture** is a 2D model, and it says so.

## How it was checked

There's no test file. Like the dagskits page, it was checked with `test/browser/harness.js` and throwaway scripts: screenshots of every section, and synthetic pointer events on the maps, chips and sliders. What that covered:

- All six worlds load and cut with no error. The D = 16 kit reads 3.45 T voxels and 6,990 nodes, which matches the header's numbers and `kit-results.md`.
- On a D = 10 terrain, raster only and ray only draw the same picture by eye. That's a screenshot comparison, not the byte-for-byte check `raySelftest` does for the viewer.
- The stencil read back 100% with ray only, and mean march steps read back at 39 a pixel there.
- Flush, the throttle, the flight, a 1-byte cache (178 evictions, and 0 holes at the moment it was read), leaves only, changing the worker count, and jump all ran without error.

**The 2026-11-26 refresh** was checked the same way, with a throwaway script on `test/browser/harness.js`. Headless Chrome ran on the machine's GPU this time, not SwiftShader. What it covered:

- No exception or console error while loading, scrolling every section, and loading the terrain, the gyroid and the D = 16 kit. Every `.ref` resolved to a line.
- The streamer's options are the viewer's: detail 4, *any* and *shadow*, path off.
- `fastChunk` gave `expandChunk`'s bytes on 30 cases: six chunks of the D = 12 kit (lods 0 and 1) under each of the five rules. In the kit, with colour, the warm run was 1.1–2× faster than the reference here. `job-speed-log.md` measured 1.4–1.5× for the kit with colour, since colour is most of the job.
- §5's canvas was read back with three faces and with six on three views: 0 bytes differed. The lab sent exactly 6 triangles a cube.
- The lock slider at 1 left leaves at lods 1–3 only, and the cap refused 464 splits. `__renderer.uni`'s forest gave 431, 419, 24, 49, 47 and 54 leaves (1,024 in all, the cap binding), which is 862 world chunks. That's the same as a Node run of the same instances.
- Screenshots of §1, §3, §4, §5, §9 and §11 were read by eye. The front page's thumbnail was redrawn with `index-shots.mjs`.

**What wasn't checked: a real GPU.** (The refresh ran headless on the GPU, but nobody has flown it on screen yet.) Under SwiftShader a frame of the kit view takes 1 to 12 seconds, so a screenshot taken too soon shows a world still streaming and empty mask tabs, which looked like a bug at first. The timings it shows, and how it feels to fly, need a look on a real machine. Safari offers no GPU timers, so §10 says so there and points to the viewer's `?bench`.
