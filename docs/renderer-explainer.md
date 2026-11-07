# The renderer explainer

Asked for on 2026-11-06: "I have been looking over the code for about 30 minutes and I can't quite see the big picture yet." So [renderer-explainer.html](../renderer-explainer.html) puts the big picture first, in §1, and every later section hangs off it. It's the companion to [dagskits-explainer.html](../dagskits-explainer.html), which covers the DAG the renderer draws from. Serve the folder (`npm run serve`).

## What's on it

| § | What it shows | What runs |
|---|---|---|
| 1 | The viewer's frame in four lines, five facts, a map of every function by thread and rate, tours (a frame, a chunk's life, a pixel, a click), and what the current view costs | the streamer, live |
| 2 | Level, lod, voxel, cell, brick, chunk; one voxel's walk from the root, and its Morton address | `nodeAt`, `mortonOf`, the real store |
| 3 | The cut, in a slice through the eye, draggable; the same relative view at D = 10 to 16 | `selectChunks`, `buildKit` |
| 4 | One chunk, layer by layer: kept, buried, tail, dropped, apron; a record's bits | `expandChunk` |
| 5 | That chunk as one instanced draw: sent against exposed, open sides | `GLSL_DECODE`, its own small GL context |
| 6 | Why seams crack, and what the open side and the tail do | **a 2D model** |
| 7 | The streamer: how each region is drawn, the queue with reasons, the budgets; fly, flush, starve it | `createStreamer`, `StreamPool`, real workers |
| 8 | Real pages for the leaves crossing the eye's plane, classify's empty blocks as a picture, one ray's march, one brick's bits | `pageJob`, `createBrickPool`, `buildCoverTree`, `classifyPagesCPU`, `traceCPU` |
| 9 | The path rule as a chart, with its threshold line; the bench table | `chooseKinds`, `densityThreshold`; the benches are copied from the docs |
| 10 | The frame after each pass: raster, depth, stencil, ray, a heat map of march steps; bound, stencil and occlusion switches | the lab, below |
| 11 | A reading order, with line numbers looked up as the page loads | `fetch` of the sources |

## Decisions

1. **One world, one eye, one streamer.** A world picker in the nav bar sets it for every section, so what you do in one shows up in the others.
2. **Real workers, not a simulation.** The pool is `StreamPool`, and the jobs are `chunk-worker.js`. Its streamer is the real one behind a small wrapper (`gate`) that can cap `nextJob`. The throttle isn't in the viewer. It exists so a person can watch a world load, and the page says so.
3. **One lab canvas, moved around.** §7, §9 and §10 each have a host, and the one GL context's canvas moves to whichever is most in view. So there's one set of textures, and only one draw a frame.
4. **Line numbers are looked up, not written.** A `.ref` names a file and a string to find. Numbers typed into prose go stale; `CLAUDE.md` already protects sol-v3 for that reason.
5. **Nothing computed on the page is copied into the prose.** Numbers in sentences come from the docs, each named. Numbers in read-outs are measured there.

## What isn't the repo's own code

- **The lab's passes.** `GLSL_DECODE`, `GLSL_ATTR`, `GLSL_RAY` and `GLSL_RAY_ATTR` are imported. The wrappers around them (`rasterVS`, `RASTER_FS`, `RAY_FS`, `BOX_FS`, `renderLab`) are a shortened copy of `stream-viewer.html`'s, because the viewer's live in its page script and can't be imported. **A change to the viewer's passes won't reach this page.** It adds mode 11 (march steps as heat) and `uUnbound`, for §10.
- **`logMarch`** in §8 is `traceCPU` with a log in it. The page runs `traceCPU` too and says whether they agree.
- **§6's picture** is a 2D model, and it says so.

## How it was checked

There's no test file. Like the dagskits page, it was checked with `test/browser/harness.js` and throwaway scripts: screenshots of every section, and synthetic pointer events on the maps, chips and sliders. What that covered:

- All six worlds load and cut with no error. The D = 16 kit reads 3.45 T voxels and 6,990 nodes, which matches the header's numbers and `kit-results.md`.
- On a D = 10 terrain, raster only and ray only draw the same picture by eye. That's a screenshot comparison, not the byte-for-byte check `raySelftest` does for the viewer.
- The stencil read back 100% with ray only, and mean march steps read back at 39 a pixel there.
- Flush, the throttle, the flight, a 1-byte cache (178 evictions, and 0 holes at the moment it was read), leaves only, changing the worker count, and jump all ran without error.

**What wasn't checked: a real GPU.** Under SwiftShader a frame of the kit view takes 1 to 12 seconds, so a screenshot taken too soon shows a world still streaming and empty mask tabs, which looked like a bug at first. The timings it shows, and how it feels to fly, need a look on a real machine. Safari offers no GPU timers, so §10 says so there and points to the viewer's `?bench`.
