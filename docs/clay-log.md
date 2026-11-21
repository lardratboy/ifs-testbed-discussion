# Clay: a lump to carve, and flat ground (2026-11-05)

Step 1 of [realtimecsg.md §11.8](realtimecsg.md#118-the-order): worlds for block editing, **flying only**. Nothing can be edited yet. It's the first real look at a deep world in a browser, and it's what edit mode will start in.

You said, on the default block: *"Start with one and give the user some volume to play with and sculpt down from, think clay."* And on walking: *"Flying is what I was thinking."*

## 1. What's here

[clay-core.js](../clay-core.js) has one descriptor, `{ D, lump, shape, ground }`, for four worlds:

| lump | ground | what you get | at D = 20 |
|---:|---|---|---:|
| 256 (default) | no | a ball of clay floating at the centre | 12,985 nodes, 8.78M voxels |
| 256 | yes | the same, pressed onto flat ground | 12,276 nodes |
| 0 | yes | flat ground: a slab 64 deep under the centre plane (§7; it was the lower half of the world) | 20 nodes, 2⁴⁶ voxels |
| 0 | no | empty: nothing to draw | 0 nodes |

Open it from the world menu ("clay, flat ground or empty", under *to sculpt*), or with `?world=clay&clay=D,lump,shape,ground`. It has controls for lump size (64 to 1,024), ball or block, and ground, which rebuild in place. Depth rebuilds and resets the view, because the lump moves with the centre.

![the default lump](images/stream-clay-default.png)
![a block](images/stream-clay-block.png)
![the lump on flat ground](images/stream-clay-on-ground.png)
![flat ground alone](images/stream-clay-flat.png)

**Decisions, and why:**

- **A ball by default, not a cube.** You said to think clay. A ball reads as a lump, and it's the harder case for the view. The block is one menu item away, and it's far cheaper.
- **D = 20 by default, centred.** ±524,288 voxels in every direction, with nothing to manage. No growth, as §11.4 recommended.
- **Built on the main thread, not in workers.** The page ends up with a real store, with an interner, which is what edit mode adds to. Worker-built worlds arrive as read-only views.
- **No Oh classes.** `createClasses` is the slowest thing in an edit's path, and they only serve one debug colour mode (§4.2). The ball of side 256 saves 91 ms. That colour mode draws these worlds without poses.
- **The ball is pressed in on the ground**, by an eighth of its radius. Resting exactly, it'd stand on one voxel.
- **Colour from the descriptor alone**: clay above the centre plane, ground below it. Digging down will reveal the right material with no shape test. A small jitter per voxel shows you how big a voxel is, and the ground has a 16-voxel checker so you can judge speed when flying over it.

## 2. What it costs to build

On the M2 Max at load average about 17, at D = 20, median of 3:

| lump | ball ms | ball nodes | block ms | block nodes |
|---:|---:|---:|---:|---:|
| 64 | 4.7 | 1,235 | 0.3 | 118 |
| 128 | 4.2 | 4,010 | 0.3 | 111 |
| 256 | 16.2 | 12,985 | 0.3 | 104 |
| 512 | 66 | 36,730 | 0.2 | 97 |
| 1,024 | 265 | 107,041 | 0.2 | 90 |

A ball's cost goes with its surface: 4× for each doubling. A block's faces lie on the grid, so the walk stops before it reaches a voxel, and it gets *smaller* as it grows, since there are fewer levels above it. Flat ground is D nodes in about 0.1 ms.

## 3. Where depth stops working

[realtimecsg.md §11.4](realtimecsg.md#114-flat-and-empty-worlds-why-expanding-isnt-needed) worked out from the code that the ray pass's float32 eye should matter past about D = 20, without seeing it. So I measured it: the same view through each path alone, in headless Chrome with software GL, 320 × 240, at rest, in the default view ([experiments/clay-depth.mjs](../experiments/clay-depth.mjs), `rasterVsRay()`).

Pixels where raster and ray disagree: *hit by one path only*, then *colour differs by more than 8 of 255*.

| D | eye's x | ball 256 | block 256 | flat ground |
|---:|---:|---:|---:|---:|
| 12 | 2 thousand | 4, 145 | 6, 1 | 8, 471 |
| 16 | 32 thousand | 4, 146 | 6, 1 | 0, 1,008 |
| **20** | **524 thousand** | **4, 157** | **6, 3** | **0, 951** |
| 22 | 2.1 million | 10, 248 | 5, 3 | 0, 1,314 |
| 24 | 8.4 million | 34, 636 | 42, 22 | 0, 551 |
| 26 | 33.6 million | 285, 2,617 | 211, 111 | 0, 6,012 |
| 28 | 134 million | 886, 2,493 | 628, 430 | 0, 15,060 |

(Of about 14,700 lit pixels for the ball, 16,600 for the block and 54,400 for the ground.)

- **D = 20 looks the same as D = 12.** The small counts there are the grazes both paths always have, and they don't change with depth.
- **It starts at D = 22, it's plain by D = 24, and by D = 26 about 19% of the ball's pixels disagree.** That's where the estimate put it: at D = 26 the eye rounds to 4 voxels.
- **So the menu stops at 20**, and `?clay=` can go to 28 if you want to see it fail. Past that needs an eye-relative ray pass, which touches the GLSL and CPU twins. D = 22 might be fine; I'd want to fly it first.
- **One view, at rest, is a weak test.** A rounding eye would show as jitter while moving, and that may be visible before any of these counts move. This is something for you to look at on a real GPU, at D = 20: fly close to the lump and watch whether traced chunks swim against raster ones.

## 4. What I learned that wasn't in the plan

- **The flat ground caps the cut**, as the sketch said. 263 splits refused at D = 20, so the 1,024-chunk budget bends the far detail. The horizon has a few visible notches in the screenshot above, from coarse cells. It looks fine otherwise, and it costs 2.5M records and about 1,500 jobs to load. Under SwiftShader that's 427 frames to settle; on your GPU I don't know yet.
- **Most of a flat cut is traced.** The density rule picks ray for 344 of 1,165 chunks from the default view, so the ray pass's limit really is this world's limit.
- **The block is drawn mostly by ray.** From a closer view all 8 of its chunks went to the ray path, and from the default view 5 do, since a solid block's surface chunks have many cubes for their footprint. So the depth limit bites there too. That's the path rule doing its job, not a problem.
- **A trap the test caught.** I first put the empty world's eye at the world's centre. Asking for a lump in place keeps the eye, which buried it inside the new lump, and the frame went black. The empty world now opens where the default lump's view would be. `stream.test.js`'s "a lump from nothing" holds it.
- **`stream.test.js` needed one exemption**: its "the frame drew almost nothing" check would fail an empty world, which is meant to be blank. That one phase now has to be exactly blank instead.

## 5. Tests

- **[test/clay-core.test.js](../test/clay-core.test.js)**: every world against a dense stamp with its own arithmetic at D = 7 (and the ground worlds at D = 8, where there's air under the slab, §7), so a slip in clay-core has to be made twice to pass. `clayVoxel` is held to that, and the cell test's claims to `clayVoxel` at every level at D = 8. One node a level at any depth, the lump's surface at D = 20, the colour field, the permalink.
- **`stream.test.js`**: the page's default clay equals Node's (8,783,848 voxels, 12,985 nodes), and flat ground at D = 20 (2⁴⁶ voxels since §7, 20 nodes), both with colour words made in workers from the descriptor. The empty world draws nothing and has no chunks. Every frame is held to the streamer's invariants.
- **`file.test.js`**: clay on the ground at D = 20 through the real buttons, and reopened from a file, draws its original's frame **byte for byte**, raster only and ray only. `vdag-core.test.js` has a clay case as well.

## 6. What's next

§11.8 step 2, the pure core: `place`, `pick`, the colour table and its log, promoted from the sketch with dense oracles. Then `setRoot` and stamps in the streamer, then edit mode here, where you can first feel it.

**Please look at this on your GPU.** I've only seen it in software GL at 800 × 600. The questions only you can answer: does a traced chunk swim at D = 20 up close, how long does flat ground take to load, and does the lump feel like a good size? It's side 256 by default, and at one voxel a click that's a lot of clay to carve. Larger blocks arrive with edit mode.

## 7. The ground, 64 deep (2026-11-13)

You said the terrain, the hills and flat ground were too deep, and to make them about 64 deep. They were solid to the floor of the world: flat ground was the whole lower half (2¹⁹ voxels deep at D = 20), the terrain 35–65% of the world's height, the hills 35–47%. Now all three are a crust 64 voxels deep with air under it. **The surface hasn't moved, and neither has its colour**: from above, the worlds look as they did. You see the change from below, at the world's edge, and when you dig.

- **Flat ground** ([clay-core.js](../clay-core.js), `GROUND_DEPTH = 64`): solid for c − 64 ≤ y < c. Still one node a level at any depth, now 2⁴⁶ voxels at D = 20 (2²⁰ × 2²⁰ × 64). A ball on the ground sinks r/8, at most 1,024/16 = 64 for the largest lump, so a pressed ball never pokes out under the slab. The colour field didn't change: under the slab nothing is solid but placed blocks and drops, which take their colour from the edit table, not the field.
- **The terrain and the hills** ([experiments/shapes.mjs](../experiments/shapes.mjs), `crustOf`): each column is solid for H − 64 < j + ½ ≤ H, where H is the surface, so it follows the hills down. The two shapes gained a `height(x, z)`, and `crustOf(shape, D, depth)` makes a new shape from one: `inside` is y ≤ h and y > h − T, and the bound is max(y − h, h − T − y). The second term's gradient is the first's with y's sign flipped, so the Lipschitz constant stands. Only the stream viewer uses it (`CRUST = 64`). **`SHAPES` is unchanged**, so the experiments' corpus and the scatter's hills (whose voxels `stream.test.js` pins) are still solid to the floor. (The scatter's hills followed the same day: see the end of this section.)

**What it cost, and a trap.**

- **The crust doubles a heightfield's nodes**, because it has two surfaces: the D = 11 terrain went from 111,165 nodes to 221,241, the hills from 73,613 to 146,831. The voxels went from 4.3 billion to 2²⁸ (2²² columns × 64). 
- **What the view draws** (the cut at detail 4 from each world's default eye, every leaf through `expandChunk` with the shadow rule and seams, main records counted; a script in the scratchpad, not kept):

  | world | chunks before → after | full chunks | records before → after |
  |---|---:|---:|---:|
  | terrain, D = 11 | 731 → 349 | 436 → 0 | 1.79M → 1.47M |
  | hills, D = 11 | 791 → 317 | 602 → 0 | 1.99M → 1.54M |
  | hills, D = 9 | 256 → 128 | 192 → 0 | 0.95M → 0.65M |
  | flat ground, D = 20 | 1,019 → 1,024 | 1,019 → 96 | 1.89M → 6.29M |

  The heightfields got cheaper: the buried chunks are gone from the cut, and the solid worlds drew their floor and their sides at the world's edge, which a crust has far less of. **Flat ground draws 3.3× the cubes.** The old ground's top lay on a chunk boundary, so half its cut was buried full chunks drawing nothing, and 987 splits were refused. The slab's chunks all hold surface, the slab's top and bottom are 64 apart, inside one row of lod-0 chunks, and only 364 splits are refused, so the budget goes to detail. From above, the bottom faces point away from the eye, and the raster culls back faces (`CULL_FACE`), so they cost vertex work but no fragments. Occlusion can't skip them: they're in the same chunks as the top.
- **Reading the height once matters.** The first `crustOf` asked the old `f` and then the height, so it ran the noise twice a cell, and the D = 11 terrain took 22 s to build instead of 10. Reading h once brings it back to about the solid shape's time.
- **`fromField` can't build flat ground any more.** A slab whose bottom is off the coarse grid (c − 64 lies on the grid only up to level 6) has a row of straddling cells along the whole plane at every level above 6, and `fromField` has no memo, so it walks all 4^(D − 7) of them: most of a minute at D = 20, and D = 24 didn't finish. The old plane at c was on every level's grid, so no cell ever straddled it. `buildClay` now builds the slab itself, memoized on (level, y), since the slab is the same in every column: 0.1 ms at any depth. A lump is built by `fromField` with the ground left out (placed as on it) and joined by `union`; equal sets are equal ids, so the root is the one `fromField` would have made. The lump's nodes the ground covers stay in the store as garbage (13,026 in the store for the default ball on the ground, 12,276 reachable), which costs nothing. `clayCell` still says what the ground is, and the cell-claims test still holds it.

**Tests.** `clay-core.test.js`'s dense stamp writes the slab out as 64 layers with its own arithmetic and now runs the ground worlds at D = 8 as well, where there's air under the slab (at D = 7 the slab reaches the floor); the flat counts are 2^(2D + 6). `dag-core.test.js` holds each crust (depth 5, 16 and 64, R = 64 and 128) to `fromDense`, so the bound has to account for every voxel, and every column to the 64 voxels under the uncut shape's topmost one, found without `crustOf`'s arithmetic. `stream.test.js` pins flat ground at D = 20 to 2⁴⁶ voxels.

**The scatter's hills too (2026-11-13, later).** "Specimens on hills" still stood on hills solid to the floor, 35–47% of the world's height, so the user asked for them thin like the hills world. `scatter-core.js`'s `groundOf` now builds its `field` from `crustOf(shape, D, CRUST)`. `CRUST` moved into `shapes.mjs` as an export, so the viewer and the scatter read one number. The surface is the same, so `top` (which still reads the solid shape, because the guess needs its `f`), the resting heights, the table and every placement are unchanged. Only the voxels under the crust are gone.

- The D = 9 scatter went from 55,656,241 voxels to 17,596,293, and from 29,773 nodes to 36,368: the crust's underside is a second surface, as with the hills world. The pins moved with it (`stream.test.js`, `scene.test.js`'s `toolSelftest` checks, `vdag-core.test.js`'s scatter file, the page's `fileSelftest` cases).
- **`CRUST` = 8 (commit 5730d19, the user's, 2026-11-13).** The crust is 8 voxels deep now, "to reduce the absurd numbers of voxels in simple scenes": 64 deep, the underground was still dense enough that the occupied voxels in a simple scene were mostly rock nobody sees (the user, 2026-11-14). It moves the terrain, the hills and the scatter's ground; clay's flat ground is a slab of its own (`GROUND_DEPTH`) and is still 64. The path model's scatter view (benched 2026-11-02 on solid hills) was rebenched on the 8-voxel crust 2026-11-14 ([path-occupancy.md](path-occupancy.md) §9). The D = 9 scatter is 2,916,229 voxels and 35,295 nodes (Node's `buildScatter` and the page agree). The same pins were left at 64's numbers until 2026-11-14, when they moved on `feature/kit-d8` (kit-log §9).
- `scatter-core.test.js`'s dense stamp builds its ground with `crustOf`, so it shares that arithmetic. A second check doesn't share it: every column no specimen's box covers holds exactly the `CRUST` voxels under `groundOf`'s `top` and none below. Solid ground fails that check, because at D = 8 the hills' tops are 90–120 voxels up.
- `scene-core.test.js`'s "the scatter is hills plus one `bakeScene` placement a specimen" builds its hills from `groundOf(desc).field`, so it follows the crust by itself, and it still holds by root id.
- `docs/scatter-results.md` was measured on the solid ground and wasn't regenerated (it times jobs; `node experiments/scatter.mjs` on an idle machine).
- **`CRUST` = 2 (2026-11-20, asked for).** "nobody can dig on these worlds and the numbers are just hiding the real voxel count for objects, the hills just dominate the counts." At 8 the ground was 8·side² voxels (2,097,152 at D = 9), more than twice the math world's four objects (760,285) and most of the scatter's; at 2 it's 2·side² (524,288). It moves the terrain, the hills, the scatter's and the math world's ground, and the universes' flat ground (`FLAT_DEPTH` = 2, tied to `CRUST` by `universe-core.test.js`); clay's own worlds keep their 64. **Still closed**: no column stands more than 2 above a face neighbour (the hills step 1 at most, the terrain 2, at D = 9 to 12), so every step's side is solid and nothing opens into the hollow under the crust; `scatter-core.test.js` holds that at every depth now. What does show the hollow is a universe tile's edge standing more than 2 above the plane (the scatter's and the math world's datum is their lowest edge top, steps and all, universe-plan Q5): more of those steps are open than at 8. The pins: the D = 9 scatter 1,343,365 voxels and 31,748 nodes (2,916,229 and 35,295 at 8), the D = 9 math world 1,284,573 and 17,252 (2,857,437 and 21,109).
