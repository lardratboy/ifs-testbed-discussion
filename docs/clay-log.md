# Clay: a lump to carve, and flat ground (2026-11-05)

Step 1 of [realtimecsg.md §11.8](realtimecsg.md#118-the-order): worlds for block editing, **flying only**. Nothing can be edited yet. It's the first real look at a deep world in a browser, and it's what edit mode will start in.

You said, on the default block: *"Start with one and give the user some volume to play with and sculpt down from, think clay."* And on walking: *"Flying is what I was thinking."*

## 1. What's here

[clay-core.js](../clay-core.js) has one descriptor, `{ D, lump, shape, ground }`, for four worlds:

| lump | ground | what you get | at D = 20 |
|---:|---|---|---:|
| 256 (default) | no | a ball of clay floating at the centre | 12,985 nodes, 8.78M voxels |
| 256 | yes | the same, pressed onto flat ground | 12,276 nodes |
| 0 | yes | flat ground: the lower half of the world is solid | 20 nodes, 2⁵⁹ voxels |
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

- **[test/clay-core.test.js](../test/clay-core.test.js)**: every world against a dense stamp with its own arithmetic at D = 7, so a slip in clay-core has to be made twice to pass. `clayVoxel` is held to that, and the cell test's claims to `clayVoxel` at every level at D = 8. One node a level at any depth, the lump's surface at D = 20, the colour field, the permalink.
- **`stream.test.js`**: the page's default clay equals Node's (8,783,848 voxels, 12,985 nodes), and flat ground at D = 20 (2⁵⁹ voxels, 20 nodes), both with colour words made in workers from the descriptor. The empty world draws nothing and has no chunks. Every frame is held to the streamer's invariants.
- **`file.test.js`**: clay on the ground at D = 20 through the real buttons, and reopened from a file, draws its original's frame **byte for byte**, raster only and ray only. `vdag-core.test.js` has a clay case as well.

## 6. What's next

§11.8 step 2, the pure core: `place`, `pick`, the colour table and its log, promoted from the sketch with dense oracles. Then `setRoot` and stamps in the streamer, then edit mode here, where you can first feel it.

**Please look at this on your GPU.** I've only seen it in software GL at 800 × 600. The questions only you can answer: does a traced chunk swim at D = 20 up close, how long does flat ground take to load, and does the lump feel like a good size? It's side 256 by default, and at one voxel a click that's a lot of clay to carve. Larger blocks arrive with edit mode.
