# Occlusion culling: skipping the chunks behind the walls

Asked for on 2026-11-04: "use WebGL2 occlusion queries so the viewer can find and skip the chunks hidden behind walls". It's [path-occupancy.md](path-occupancy.md) question 5, from the caves bench (§8 there): from the start chamber, the best row won only because tracing hid chunks behind the walls, and nothing in the viewer knew which chunks those were. Branch `feature/occlusion-queries`.

## The short version

- **Each raster chunk's box is tested against the frame's depth, and a chunk whose box showed nothing is skipped.** After the raster pass, the viewer draws each candidate chunk's box, grown by one of its cells, inside an occlusion query (`ANY_SAMPLES_PASSED_CONSERVATIVE`), depth-tested with every write off. If no sample passed, none of the chunk's cubes could have shown. Later frames skip its cubes and keep querying its box, so the chunk comes back once something stops hiding it.
- **At rest it never changes a frame.** `occlusionSelftest()` holds every frame drawn with hidden chunks skipped to the frame drawn without, byte for byte: 3 views × 2 settings × 10 frames, **0 pixels differ**.
- **In the caves it skips most of the frame's cubes.** At D = 10 from the start chamber, raster only, at 160 × 120: **68 chunks skipped, 244,685 of 262,767 cubes (93%)**. Under SwiftShader the frame falls from 2,778 ms to 231 ms (timer clock), and from 3,031 to 222 ms (wall clock). SwiftShader's times aren't your GPU's; the share of cubes is the point.
- **By density it skips less, because the rule already traces most hidden chunks:** 15 chunks, 16,183 of 36,812 cubes. On a terrain from low over the hills: 26 chunks, 126K of 234K cubes.
- **The price is a frame.** A result describes a past frame, so a chunk revealed by the eye's move is missing until a query asked after the reveal lands. Through the chamber's wall, with a task between frames, exactly one frame was wrong (every lit pixel), then right. With results L frames late it can be up to 2L − 1 frames (§1).
- **It's on by default.** The panel's *occlusion* control, or `?occlusion=0`, turns it off. `?bench` has three new rows (§3) to show what it's worth on your GPU.
- **It's not a streamer decision.** `stream-core.js` is unchanged: what's resident, at which lod and of which kind, is decided as before. Occlusion filters what's drawn, as the frustum test does. The decisions live in a new pure file, `occlusion-core.js`, tested in Node with a fake GPU.

## 1. How it works

### A frame

`renderView` (stream-viewer.html), with the screen's query runner:

1. **The results that have landed.** Queries finish in the order they were asked, so `poll` reads the queue from the front and stops at the first that isn't ready.
2. **The raster pass**, sorted near to far as before. A raster chunk in the frustum with cubes is a *candidate*, unless the eye is too near its box (below). For each candidate the tracker says whether to draw it and whether to query it. A skipped chunk is counted (`view.occluded`, `view.occludedCubes`) and not drawn.
3. **The queries**, after the whole raster pass, so each box is tested against everything drawn. One draw call of 36 vertices a box, with `LEQUAL`, back faces culled, and colour and depth writes off. A query can't span an instanced draw (it would count all the boxes together), so it's one draw a chunk. A box behind a wall fails the depth test on every fragment, which GPUs reject before shading.
4. **The traced chunks, the stencil and the ray pass**, as before. A skipped chunk changes nothing for them: it was behind the raster's depth, so the raster's depth is the same without it.

### The tracker's rules (`occlusion-core.js`)

- **No result, drawn.** A result belongs to the cache entry it measured. A new job result is a new entry (stream-core installs one object a job), and its cubes may differ, so it starts over.
- **Off the list, forgotten.** A chunk that stops being a candidate (out of the frustum, out of the cover, near the eye, no cubes) loses its result, so it comes back drawn. Otherwise a chunk culled for a while would return with a "hidden" measured from somewhere else.
- **One query in flight per chunk.** Asking again while one is pending would starve it: with results a frame late, the newest query would never be the ready one.
- **Hidden chunks are asked again as soon as their query lands**, since that's the answer that brings them back. Visible ones only every `revisit` frames (4 by default), staggered by arrival, since their answer only saves time. In the caves most candidates are hidden, so revisit 4 asks about 69 boxes a frame where revisit 1 asks 71.
- **A missed page frame forgets everything.** The tracker counts renders, so if the page's frames go on without rendering (streamSelftest's flights, the bench converging, a `?quiet` start), an old result would look current with the eye somewhere else. The page passes its frame count, and a gap clears the tracker. My first version measured the gap in milliseconds (250). Under SwiftShader a frame is longer than that, so it would have forgotten every frame, and a slow GPU is where culling matters most.

### The eye near a box

The query box is drawn with back faces culled, so only its front faces can pass. That's wrong when the near plane cuts the box: a ray through the cut enters the box behind the near plane, and the front face it entered by is clipped away. With the eye inside a box, every face is a back face, the query passes nothing, and the chunk you're standing in would vanish. So a box within the near rectangle's corner distance of the eye, `near · √(1 + tan²(fov/2)·(1 + aspect²))`, is always drawn and never queried (`nearEye`). Outside that ball, every ray from the eye through the screen passes the near rectangle before it reaches the box. The HUD counts these (`near the eye`). In the caves it's the chamber's own chunk, one a frame.

### Results a frame late, and the pop-in

WebGL2 never makes a query's result available before the page returns to the event loop (the spec does this on purpose, so pages can't stall on the GPU). So a result describes the depth of a past frame. If a chunk is revealed at frame r, the query in flight then was asked at frame r − 1 or earlier and says hidden. The next query is asked when that one lands, and its answer brings the chunk back. With results L frames late, the chunk is missing for up to 2L − 1 frames. The Node flight checks exactly that bound with L = 3: a chunk truly visible for 2L frames running is drawn on the last of them.

What it looks like: a hole for a frame or two where something should have appeared, rounding a corner or leaving a tunnel. It's what every query-based culler pays (CHC, Bittner et al. 2004). I haven't seen it on a real GPU; that's question 2.

## 2. Why skipping never changes a frame at rest

A cube inside a box grown by one cell is at least a cell behind the box's front faces along every ray through it. So wherever the cube would pass the depth test, the box's front face, nearer on the same ray, passes too. If the box passes nowhere, no cube of the chunk could win a pixel, and leaving them out changes nothing, the depth included. So the ray pass's bound and the stencil's marks are the same too. The test runs both ways: the frame drawn without skipping is the oracle, and the probe compares every byte.

The query is conservative in two ways:
- `ANY_SAMPLES_PASSED_CONSERVATIVE` may say "passed" when nothing did. That only costs a draw.
- **It only knows the raster's depth.** The ray pass draws after the queries and writes no depth, so traced content doesn't hide anything from them. Under density, a raster chunk behind traced rock is drawn anyway. The through-the-wall probe shows it: by density, the frame after the move was already right (0 pixels differed) though 7 chunks came back, because traced content stood in front of them. That's question 3.

## 3. The bench

`?bench` now has ten rows. Three are new, each right after its base row, on the same converged cut:

| row | is |
|---|---|
| raster | as before, occlusion off |
| **raster, hidden chunks skipped (occlusion)** | new |
| density > 0.27…0.025 by occupancy | as before, occlusion off |
| **density, hidden chunks skipped (occlusion)** | new |
| density, misses discarded / full-screen ray pass | as before |
| ray ≥ lod 3 | as before |
| **ray ≥ lod 3, hidden chunks skipped (occlusion)** | new |
| ray ≥ lod 1, ray | as before |

The rows without occlusion run with it off, as every bench before did, so your earlier numbers stay comparable.

**An occlusion row times its view twice, off then on, the same way**, and reports both: `X ms (…, N chunks skipped (K cubes), Q queried; Y ms without, timed the same way)`. That's because the wall clock (Safari's) has to time them differently. The other rows render the view back to back, four at a time, then wait for the GPU. Done that way, every query would still be in flight at the second view, no box would be asked again, and the row would time a culler that never queries. So an occlusion row renders one view, waits for the GPU, yields to the event loop (not timed), and renders the next. That includes a sync per view that the four-at-a-time rows don't pay. So read an occlusion row against its own *without*, not against the base row. On the timer clock (Chrome) both are 120 real frames.

Before timing the *on* half, the bench draws 12 frames so the tracker finds what's hidden. The counts in the row are from the timed frames.

Under SwiftShader, on the caves at D = 10 (occlusion.test.js):

| clock | raster | raster, occlusion | without, timed the same way | cubes drawn |
|---|---|---|---|---|
| timer | 2,790 ms | **231 ms** | 2,778 ms | 18,082 of 262,767 |
| wall | 2,930 ms | **222 ms** | 3,031 ms | 18,082 of 262,767 |

## 4. Tests

### In Node: `test/occlusion-core.test.js` (instant)

- The rules by hand: drawn until hidden, skipped, asked again; revisit and its stagger (8 chunks over 4 phases, 2 each); a new entry starts over; a frame off the list forgets; a stale result is ignored; a missed page frame forgets; `nearEye` at the ball's edge, at a corner diagonal, and the near rectangle's corners inside the radius.
- **A simulated flight**, 3,000 frames of 60 chunks for each revisit of 1, 4 and 7. Chunks come and go from the list, get new entries, and turn visible or hidden in runs. A fake GPU answers each query with the truth at the frame it was asked, 1 to 3 frames later, in order. It checks every frame: a skip only on the latest result for this entry and this stay, and only if it said hidden; never on a stay's first frame; never two queries in flight; the 2L − 1 bound; and that a steady hidden chunk really is skipped (more than 30% of its frames).

Planted bugs, each in a copy of `occlusion-core.js`:

| bug | caught by |
|---|---|
| asking again while a query is pending | the by-hand test, the flight ("asked twice") |
| the entry ignored (a result outlives its job) | the entry test, the flight |
| an unknown chunk skipped | three tests, the flight |
| hidden chunks asked only on their revisit turn | the by-hand test, the flight (the 2L − 1 bound) |
| chunks off the list kept | the entry test, the flight |

### In Chrome: `test/browser/occlusion.test.js` (~6 min under SwiftShader)

`occlusionSelftest()`, on three views: a terrain from low over the hills (raster only), and the caves at D = 10 from the start chamber, raster only and by density. Each at revisit 1 and 4, with a probe runner of its own (the screen's isn't touched):
- **same**: 10 frames, a task apart so the queries land as in flight, each equal to the frame drawn without occlusion, byte for byte, in the attribute colours;
- **skips**: in the caves, something is skipped, and raster only, most of the cubes;
- **near**: in the caves, a chunk near the eye is drawn unasked;
- **reveal**: in the caves, with the cut frozen, the eye goes through the wall in front (the raster's distance at the screen's centre, plus 8 voxels, into the rock). The last 3 of 10 frames must equal the plain frame there, and a chunk skipped before must be drawn again.

Two bench rows (raster, raster with occlusion) on each clock: the pair reported, drawn and skipped cubes adding up to the base row's, and occlusion given back afterwards.

Planted bugs, each in a copy of the page (`STREAM_PAGE`):

| bug | caught by |
|---|---|
| no near-eye test | *same* on the terrain: 11,775 pixels differ from the second frame on (the eye's own chunk vanishes) |
| skipped chunks never asked again | *reveal*: the frame never comes back (11,885 pixels, every frame) |
| the query boxes write depth | *same* on the terrain: 786 pixels. Boxes that pass write their depth, and chunks seen through a visible chunk's gaps are then called hidden |
| the results inverted | *same* on the terrain: 888 pixels |
| boxes not grown (pad 0) | **nothing.** On the terrain it skips *more*, 32 chunks against 26, and every frame is still equal. See question 4 |

## 5. The code

- `occlusion-core.js` (new, pure, no imports): `createOcclusion` (the tracker), `nearEye` and `nearRadius`, `OCCLUSION.REVISIT`.
- `stream-viewer.html`:
  - `QBOX_VS` / `QBOX_FS` and `queryRunner(tracker)`: the query pass and the results queue, with query objects recycled;
  - `renderView` takes a runner as its last argument; `draw()` and the bench's `wallTime` pass the screen's (`occlusionOf()`), and the probes pass none (or their own);
  - `state.occlusion` (`?occlusion=0`, or n to re-ask visible chunks every n frames), the panel's control, `setOcclusion`;
  - the HUD's *occlusion* line: chunks skipped and their cubes, boxes queried, queries in flight, chunks near the eye;
  - `frameTick`, the page's frame count, for the tracker's pauses;
  - the bench: `BENCH_MODES`, the occlusion rows, `wallTime(passes, minMs, oneAtATime)` (async now) and `nextTask`;
  - `occlusionProbe` and `occlusionSelftest()` (`?occlusiontest` runs it at load); `window.__occlusion` for the console.
- `test/browser/ray.test.js` asks the bench for its seven older rows by name and finds them by mode. With all ten, each occlusion row timed twice and warmed for 12 frames, its two bench tests passed their 15-minute timeout under SwiftShader. `occlusion.test.js` checks the occlusion pair instead, on the caves, where it skips something.

Unchanged: `stream-core.js` and every streamer decision, the path rule, the ray pass, the stencil, the cut. Every row of the bench that existed before runs as it did.

## Questions

1. **Bench it on your Mac.** `?world=caves:1&depth=12&bench` from the start chamber, the view of path-occupancy.md §8. That's where it should pay most. Then a view where it shouldn't: the terrain from high, or the kit's street, where little hides anything and the queries are pure cost. What I can't measure here is a query's cost on Safari's Metal: at D = 12 the cut holds up to 1,024 chunks, so a frame could ask several hundred boxes. If the *without* column ever wins, the default should be off, or hierarchical (question 6).
2. **Does the pop-in show?** Fly the caves with shift (×8) round a corner or out of a tunnel, and look for a hole that flashes for a frame. If it does, a cheap softening is to treat a chunk as visible for a few frames after the eye has moved more than some distance since its query was asked. It costs culling only while flying fast.
3. **Traced content as an occluder?** The queries test the raster's depth, which the ray pass doesn't write to, so under density a raster chunk behind traced rock is drawn. Writing depth from the ray pass (`gl_FragDepth`) and querying afterwards would let traced walls hide raster chunks. But a shader that writes depth loses early depth rejection, the same trap as the `discard` (stencil-pass.md §6). The caves by density skip 15 chunks today against 68 raster only, so there's something to win, but your density row may already get most of it by tracing.
4. **The pad.** Boxes are grown by one cell, like `markTraced`'s, so a box face is never coplanar with a cube face, where float rounding would decide which wins. The pad-0 mutant passed every image check and culled more (32 against 26 chunks on the terrain): the grown box peeks over a hill's crest where the cubes don't. Keep a cell (my preference: it's the argument's margin), or try half?
5. **Should the streamer know?** Hidden chunks still get jobs, memory and the cut's detail. Coarsening them, or putting their jobs last, would save work in the caves, where most of the cut is behind rock. But that's a streamer decision (the three places, like path-occupancy question 4), and a revealed chunk would then wait for a job, not a frame. Worth it only if jobs, not drawing, turn out to limit the caves.
6. **Hierarchical queries, if the query count costs.** Today it's one query a candidate. A box over a group of hidden chunks (a parent in the cut, or neighbours) could stand for all of them, asking about each only when the group shows. That's the "hierarchical" in CHC, and it's worth building only if question 1 says queries cost.
