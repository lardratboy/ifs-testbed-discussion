# The LOD explainer

Asked for on 2026-11-09: "a new explainer page (like the dagskits and renderer explainers) … concentrate on how the LOD system works in detail, plenty of interactive bits". So [lod-explainer.html](../lod-explainer.html) takes the engine's level of detail apart. In the code it is five decisions in four files, and the page takes them one at a time. It's a sibling of [renderer-explainer.html](../renderer-explainer.html), whose §3 (the cut) and §6 (seams) it goes deeper on. Serve the folder (`npm run serve`).

## What's on it

| § | What it shows | What runs |
|---|---|---|
| 1 | The DAG is the pyramid: a coarse cell is a node, and nothing is stored for a lod. A 256³ world at lods 0–5 in 3D, a census ladder of tree and DAG nodes per level, and the float64 count trap as a calculator | `expandWorld`, `census`, `GLSL_DECODE` in a small GL view of the page's own |
| 2 | The cut in a slice through the eye: drag the eye; K (down to 0.5, so it can break), maxChunks, minLod; leaves per lod; red outlines on face neighbours two lods apart | `selectChunks` on kits D = 12–16, terrain and sphere D = 10 |
| 3 | Pixels a cell: every leaf of §2's cut against distance, each lod's curve, and the ceiling pxPerRadian / 64(K + ½); screen height chips | `chunkFootprint` |
| 4 | The five lod rules on a paintable 128² plane: kept cells, volume, voxel error, slab coverage per axis; the brick under the pointer with p, q, s, m, k; ties by shuffle or Morton | **a 2D model** (`rule2D`) |
| 5 | Adaptive's formula as a plaything: lod, density and occupied cells; the keep curve over m with volume, adaptive and opacity marked; five cases (the flat sheet's 26 of 64) | `keepCount`, `adaptiveDepth` |
| 6 | The five rules on ten 256³ worlds in 3D, with the coverage experiment's measures | `expandWorld` with `cells`, coverage as `coverage.mjs` measures it |
| 7 | Why per brick; `TIE_RANK` as eight slices; a flat sheet's kept layer at lod 2, real against Morton-order ties | `expandChunk`; the Morton layer is the page's |
| 8 | Seams: open side, tail and full test, each switchable; right half at lod 0, 1 or 2; cracks in red. A table of what seams cost on §6's world | **a 2D model** (`smModel`); the table is `expandWorld` with seams and with `border: 'closed'` |
| 9 | The cover live: exact, coarser, finer and hole, open sides, while jobs arrive; pause, fly, jump, leaves only, flush | `createStreamer` + `createJobRunner` on the main thread |
| 10 | A coarse cell's colour: a slice at meanDepth d against the exact mean and their difference in 6-bit steps; a cell's eight children; rounding at every level against rounding once | `cellAttr`; "rounded at every lod" (`q6Up`) is the page's |
| 11 | A reading order, with line numbers looked up as the page loads | `fetch` of the sources |

## Decisions

1. **Five decisions, in the order a frame meets them.** Where (§2–3), what (§4–7), seams (§8), when (§9), colour (§10). §1 comes first because the rest assumes "a coarse cell is a node".
2. **Two sets of worlds.** Deep worlds (kits, D = 10 shapes) for the cut and the cover, which need many lods. 256³ worlds for anything that expands every chunk or measures coverage against dense voxels. Five of those are shapes; five are built on the page to break a rule each: foam (porous, lumpy), a flat 1-voxel sheet, a wire lattice, 2% dust and lattice dust (coverage-plan decision 11's adversarial worlds, plus dust).
3. **The 2D models are said to be models.** §4 follows `keepCount` with 2D's exponents: a cell holds 4^l pixels, and adaptive's m is √s, since a ray crosses √s of s samples in 2D. §8 uses per-cell rules only (any, majority), since a 2D brick doesn't fit a 32-wide chunk.
4. **§9 runs on the main thread.** The real streamer and runner, throttled to a chosen number of jobs a frame and 14 ms, so a person can watch the transitions. The page says the viewer runs the same jobs on workers.
5. **Sections start when first seen.** The 256³ worlds take 0.1–1 s each, and building them all at load would make the page feel stuck. §2's deep world builds at load, because §3 and §9 read it.
6. **One eye, shared by §2, §3 and §9.** §9's fly moves it 60 times a second, so §2 and §3 redraw only while they're on screen and catch up when they come back (`lazy`).

## Numbers it surfaced

- **At the default K = 2 and 1080 lines, a leaf's cell is 3–7 px, median about 4.2** (kit D = 14, default eye). The ceiling is pxPerRadian / 64(K + ½) = 7.0 px. One pixel a cell would need K ≈ 17, about 600× the chunks per ring. `coverage-findings.md` §4 argued that at one pixel a cell a rule's dither is invisible; at the default it's a few pixels, so some of it can show.
- **The kit D = 14's cut holds 28–122 leaves per lod from the default eye**, not "about the same number": the ring argument holds for uniformly filled space, and content spreads the leaves unevenly. The page's prose says so now (my first draft didn't).
- **The flat sheet reproduces coverage-findings §3 exactly**: C = 1,024, 64 occupied cells, s = 4.21, m = 1.61, adaptive keeps 26 of 64 and opacity 61.
- **§8's model agrees with the full-test proof.** With every fix on and the right half one lod coarser, 0 of 80 random grounds cracked (40 grounds, any and majority alternating). Two lods coarser, 2 of 80 cracked, both under majority. That is the case the proof excludes: the full test looks one level up, and majority can drop a two-level-coarser cell that isn't full.
- **Coarse colour depends on the feature against the cell, not on the lod.** `attrs-findings.md` §1 measured the gyroid at D = 10: 84.4% of words within one step at lod 4. The page's gyroid is D = 8, whose sheet is a quarter as thick in voxels. A scratch check over 4,000 random cells gave 11.0% within a step at lod 3 and 0.0% at lod 4 there, against 88.5% and 84.6% at D = 10, the latter matching the doc. The page's §10 says this rather than quoting the D = 10 numbers alone.
- **Rounding to 6 bits at every level, rather than once, drifts by at most a step** on the slices tried (terrain lod 3, gyroid lod 4), but only about two thirds of its words come out equal to the exact mean (65% on the gyroid's lod-4 slice). That is decision 6's reason, measured. My first draft compared it against meanDepth 1, which reads far fewer voxels. That comparison was unfair, and its verdict was wrong.

## What isn't the repo's own code

- `rule2D` (§4) and `smModel` (§8), the 2D models.
- §7's Morton-order layer: the real kept counts per brick, taken in Morton order instead of `TIE_RANK`'s.
- `q6Up` (§10), rounding at every level, which the engine avoids.
- The cube view's shaders around `GLSL_DECODE` and `GLSL_ATTR`. They add cell edges from the cube's own 0–1 coordinates, faded out when cells are a few pixels across. They have no open sides, fog or tail colour, and they aren't the viewer's `rasterVS`.
- `denseOf` fills the dense grid from the DAG using `isFull`, as §1's aside says a full test must be done.

## How it was checked

There's no test file. As with the other two explainers, it was checked with `test/browser/harness.js` and throwaway scripts in headless Chrome (SwiftShader), at 1280 × 900:

- every section scrolled into view and screenshotted, with no exceptions or console errors;
- every `.ref` resolved to a line (24 of them);
- driven controls: §1's world, lod and rule; §2's K at 0.5 (3 jumps reported), the cap at 64 (49 refused, 3 jumps), minLod 2, the world switch to terrain; §4's presets, a painted stroke through DevTools mouse events, and the brick read-out; §8's toggles and 40 random grounds at lods 1 and 2; §9 to convergence (444 chunks on terrain), then paused jumps (fallbacks 5–6 lods up, no holes), leaves only and flush; §10 at lod 4 and meanDepth 4, and the cell hover.

**Not checked: a real GPU, and Safari or Firefox.** The 3D views are small instanced draws, so they should be light, but §9 runs jobs on the main thread, and how that feels at "as many as fit" needs a real machine.
