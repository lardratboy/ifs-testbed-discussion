# The voxel painter, faster at 256³

Asked 2026-11-29: *"I was doing some drawing in ./editor/ at 256^3 I found it surprisingly slow, the frame rate didn't feel smooth I'm wondering should spend some time optimizing it so it doesn't slow down the more voxels it draws - what are our options?"* Then: *"please move the bench into editor/ and write the findings up in docs/ alongside the change"*.

**What changed a decision.** The painter's frame cost was set by the **empty space** its rays crossed, not by its voxels, and the fix was to skip empty space with bricks. The plan was 8³ bricks (one level). That was the best size through open space, but on scattered dots it was *slower than no skip at all*, because nearly every 8³ brick holds a voxel. So the painter has **two levels, 16³ and 4³**: the ray asks the 16³ brick it's in, crosses it in one step if empty, and otherwise asks the 4³ brick. Of the options first offered, "cheaper steps" (option 2) wasn't built: after the skip, a frame's GPU time is about the size of the page's CPU time, so the step's cost no longer decides the frame. "Fewer pixels while moving" (option 3) wasn't built either: the user found painting smooth and kept the dots case as it is (§7). Triangles (option 5) stay declined. Frames are 3.3–17× faster, and every scene in the bench is under 9 ms on a 2× display, close up included (§4), except one: dots spread evenly through the whole cube, seen close up, at 22–31 ms (from 44–53 ms).

**What was built.** paint-core keeps a count of solid cells per brick at both levels, plus a byte per brick that is 255 when the count isn't 0. `writeCell` keeps them, so they're never rebuilt except by `recount`. The page uploads the bricks a stroke touched into two small R8 textures. The march (`RAY_FS`) and its CPU twin (`raycast`) leave an empty brick by its exit face, the way they enter the cube: the next cell is carried as an integer on the exit axis and clamped into the brick on the other two, so the ray can't stall at a face. The slice panel, redrawn on every hover, now allocates nothing per cell. Tests: 9 new mutants in Node (52 in all), 5 new page mutants (29), and a bench, `editor/test/browser/bench.mjs`, which compares each scene's pixels against a copy of the page with the skip turned off. The skip draws the same picture except at about 1 pixel in 6,000, all on voxel edges (§3).

## 1. Where the time went

Measured first, before changing anything (headless Chrome on the M2 Max's GPU, a 1300 × 820 window, 256³):

| scene | voxels | frame at 1× (948 × 792) | at 2× (1896 × 1584) |
|---|---|---|---|
| empty cube | 0 | 6.6 ms | 18.7 ms |
| 0.2% scattered voxels | 34k | 6.9 | **23.9** |
| 4-deep ground | 262k | 7.6 | 19.5 |
| two dotted shells | 225k | 4.5 | 14.0 |
| solid ball | 5.6M | 3.3 | 10.1 |

The JavaScript was small: a painting move with a 32-wide brush took 0.3 ms, and 3.4 ms at its worst (32 wide, 32 deep, mirrored), and a release took under 20 ms. So the cost was the ray march. Each pixel stepped a cell at a time until it hit a voxel or left the cube, up to 3 · 256 + 3 = 771 steps, against 195 at 64³. A solid scene was the cheapest, because its rays stop at once. An empty cube and sparse strokes were the dearest: most rays crossed the whole cube, and the hits added the corner-shading lookups. A 2× display has four times the pixels, which pushed every scene past 16.7 ms. It felt worse "the more you draw" because drawings spread through the cube, and more of the screen became long rays.

## 2. Bricks, and why two sizes

**One step an empty brick.** In a brick whose occupancy is 0, the ray leaves by the brick's exit face. That face is the least of the three faces' t, in the cell step's tie order, the same way the entry into the cube is found. The next cell is carried as an integer on the exit axis (one past the face) and clamped into the brick on the other two, as the entry cell is clamped into the cube. Re-deriving every axis from `floor(o + t·d)` is the trap in [tracer-cell-carry.md](tracer-cell-carry.md): at a face, rounding can land back in the brick just left, and the ray stalls. The Node mutant that does this misses voxels, and so does the page mutant.

**The sizes, measured** (2×, best of 5 batches of 10 frames, the same run for each column pair; frame ms):

| scene, view | 8³ | 4³ | 16³ then 4³ | no skip |
|---|---|---|---|---|
| empty, close | 4.4 | 9.4 | **3.3** | 48–58 |
| ground, close | 5.3 | 10.7 | **3.4** | 46–60 |
| shells, close | 5.6 | 7.3 | **4.9** | 32–43 |
| strokes, close | 9.3 | 9.3 | **8.1** | 28–42 |
| ball, close | 6.3 | 7.1 | **4.5** | 23–29 |
| dots, close | 49.3 | **22.6** | 31.0 | 44–53 |

(The no-skip column is the range over the three runs, which shows how much the machine's load moved things. Each row's ratio to its own run's no-skip is the steadier number.)

8³ crosses open space in half the steps 4³ needs. On dots, 0.2% of cells at random, an 8³ brick holds about one voxel on average (512 × 0.002), so 64% of bricks are occupied, nothing is skipped, and every step also pays for the occupancy read. A 4³ brick holds 0.13 on average, so 12% are occupied. Two levels get open space at the 16³ brick's pace and the gaps between dots at the 4³ brick's. On dots, in that run, they were slower than 4³ alone (31 against 23 ms) because each ray also reads the coarse level. The final run (§4) had 21.6 ms, so on this machine the difference is about the size of the noise. Reading a level's occupancy once per brick entered, not at every cell, made no difference that this machine's noise could show. It was kept, because it can only save reads.

**The ghost.** The tool's ghost voxels are in the overlay texture, not the grid, so a brick with a ghost in it can look empty. The bricks in the plane's layer, at each level, aren't skipped while a ghost is shown. The page mutant that skips them anyway is caught by the ghost check, but only once that check hides the plane, whose tint also shows the overlay's colours.

**Why the dots case is left.** 33k single voxels spread evenly through the whole cube, seen close up, is the worst case for any skip: almost every ray passes near a voxel at every scale. A painting looks like this only if you stipple the whole volume. If one ever does, option 3 (drawing at 1× while the camera or pointer moves) is the answer that doesn't depend on the scene.

## 3. Is the picture the same?

The bench compares 805 sample pixels in every scene, view and density with the copy of the page that never skips. At most one sample differed in any scene, always on an edge. Full frames at 2× (3.0M pixels) differ at 176 pixels in shells, 338 in strokes and 517 in dots, about 1 in 6,000.

All but one of those 1,031 pixels **straddle a voxel edge** by paint-core's own float64 rays: the rays through the pixel's centre and its four corners don't all hit the same cell and face, so either answer is right. In the one left, a sliver between two dots, the skip and all five CPU rays miss, and the plain march hits. The plain march adds `tN += tD` in float32 over hundreds of steps, while the skip recomputes `tN` exactly each time it leaves a brick. At the edges where they differ, the skip's answer is at least as good.

Against paint-core's raycast directly, 1-voxel dots disagree at about 1 sample in 20, the same on both pages. The CPU ray goes through the exact point, while the pixel read covers the area around it, and a dot is a pixel or two across. That's why the twin test (`editor.test.js`) samples only where the CPU answer is the same 2 pixels around.

## 4. After (the final run)

`node editor/test/browser/bench.mjs`, 2026-11-29 (load average 2.2 at the start, 4.1 at the end: VS Code and Chrome were busy beside it, so absolute times are a little high and move between runs; dots close up at 2× was 31.0 ms in the run before this one). "frame" is the page and "no skip" the copy without the skip, in the same run. "move + its frame's CPU" is a hover's JavaScript plus the next frame's CPU side. "samples ≠" counts the sample pixels that differ from the no-skip copy (§3).

| density | scene | view | voxels | frame | no skip | × | move + its frame's CPU | samples ≠ |
|---|---|---|---|---|---|---|---|---|
| 1× (948×792) | empty | whole | 0 | 0.37 | 5.27 | 14.2 | 1.04 | 0 |
| 1× (948×792) | empty | close | 0 | 0.87 | 14.36 | 16.5 | 0.76 | 0 |
| 1× (948×792) | dots | whole | 33,525 | 2.81 | 5.18 | 1.8 | 0.94 | 0 |
| 1× (948×792) | dots | close | 33,525 | 8.91 | 12.90 | 1.4 | 1.19 | 0 |
| 1× (948×792) | ground | whole | 262,144 | 0.39 | 5.11 | 13.1 | 0.64 | 0 |
| 1× (948×792) | ground | close | 262,144 | 0.93 | 15.82 | 17.0 | 0.75 | 0 |
| 1× (948×792) | shells | whole | 223,140 | 0.65 | 2.99 | 4.6 | 0.84 | 0 |
| 1× (948×792) | shells | close | 223,140 | 1.42 | 10.24 | 7.2 | 0.92 | 0 |
| 1× (948×792) | strokes | whole | 313,806 | 1.04 | 3.38 | 3.3 | 0.93 | 0 |
| 1× (948×792) | strokes | close | 313,806 | 2.59 | 9.46 | 3.7 | 0.92 | 0 |
| 1× (948×792) | ball | whole | 5,587,849 | 0.63 | 2.25 | 3.6 | 0.92 | 0 |
| 1× (948×792) | ball | close | 5,587,849 | 1.13 | 7.94 | 7.0 | 0.72 | 0 |
| 2× (1896×1584) | empty | whole | 0 | 0.85 | 11.46 | 13.5 | 0.79 | 0 |
| 2× (1896×1584) | empty | close | 0 | 3.06 | 44.15 | 14.4 | 0.85 | 0 |
| 2× (1896×1584) | dots | whole | 33,525 | 9.26 | 14.35 | 1.5 | 1.21 | 0 |
| 2× (1896×1584) | dots | close | 33,525 | 21.59 | 48.69 | 2.3 | 1.35 | 0 |
| 2× (1896×1584) | ground | whole | 262,144 | 0.95 | 14.51 | 15.3 | 0.57 | 0 |
| 2× (1896×1584) | ground | close | 262,144 | 3.64 | 58.05 | 15.9 | 0.73 | 0 |
| 2× (1896×1584) | shells | whole | 223,140 | 1.37 | 10.23 | 7.5 | 0.80 | 0 |
| 2× (1896×1584) | shells | close | 223,140 | 5.28 | 41.13 | 7.8 | 0.80 | 1 |
| 2× (1896×1584) | strokes | whole | 313,806 | 2.33 | 11.71 | 5.0 | 0.83 | 0 |
| 2× (1896×1584) | strokes | close | 313,806 | 8.34 | 33.45 | 4.0 | 1.11 | 0 |
| 2× (1896×1584) | ball | whole | 5,587,849 | 1.23 | 9.08 | 7.4 | 0.75 | 0 |
| 2× (1896×1584) | ball | close | 5,587,849 | 4.30 | 33.39 | 7.8 | 0.79 | 0 |

Without the dots, every scene is 3.3–17× faster, and the slowest frame at 2× close up is 8.3 ms (strokes). Dots are 1.4–2.3× faster, and close up at 2× they're still over a 60 fps frame (21.6 ms here). The cost now follows what the rays cross before they hit: open space costs little, and the dearest scenes are the ones whose rays pass near many voxels without stopping.

Painting at 2×, 80 pointer moves round a circle on the ground layer (move: the pointer move's JavaScript; frame: the frame after it, CPU and GPU; release: the stroke's end and its history entry):

| brush | depth | mirror | voxels | move | frame | release |
|---|---|---|---|---|---|---|
| 1 | 1 | — | 508 | 0.18 | 2.78 | 0.40 |
| 32 | 1 | — | 18,064 | 0.34 | 3.03 | 1.60 |
| 32 | 8 | u, v | 150,240 | 1.12 | 2.62 | 5.50 |
| 32 | 32 | u, v | 600,960 | 3.53 | 2.98 | 23.50 |

A drag's frame is about 3 ms whatever the brush. The cost that grows with the brush is the JavaScript: 3.5 ms a move and a 24 ms release for a 32-wide, 32-deep mirrored brush, which writes 600k cells.

## 5. The slice panel

Every hover redraws the slice panel, because the ghost is in it. At 256 that was 65k cells, each calling `planeIndex` (which builds an array) and `rgbOf` (which builds another). Now a cell's index comes from strides, and a solid cell with no ghost is written as its own word, which is already its R, G, B, 255 bytes. The blends use the same arithmetic as before. The panel is pixel for pixel what it was (compared with the page at HEAD on all three axes, with onion skin, a brush, a recolour, the eraser, a pick-up and a rectangle). A hover and its frame's CPU side fell from about 2.8 ms to 1.0 ms in that comparison, and the bench's column went from 1.4–2.5 ms to 0.6–1.4 ms. The rest is the overlay's upload, the HUD's text and drawing the panel at its size.

## 6. Tests

- **Node** (`editor/test/paint-core.test.js`, the `bricks` check): each level's counts and occupancy against counts by division after random strokes, undo and redo, and after `createGrid` over cells written by hand (with a solid block, so a coarse count is voxels, not bricks). The ray on sparse 64³ grids against the brute force, and against the same ray with every brick marked full (the plain march), which must hit the same cell. Rays through cell corners exactly, where the tie order can take a cell the ray only touches along an edge; there the oracle asks for a solid cell the ray touches, at its own entry t, with no cell crossed before it. Then step counts: an empty 256³ diagonal in at most 51 steps (766 without the skip), straight down an empty column in 16, and on dots under a step every two cells. **9 new mutants** (52 in all): the sizes, `brickOf`'s axis order, an emptied brick left marked, both recounts, the skip off, the coarse level alone, the exit face, the exit axis, the exit carry.
- **An equivalent mutant**: the exit's tie order (`<=` for `<`). Either way through an exact corner is a right answer, as with the cell step's. It was swapped for the exit axis taken wrong off a tie.
- **The page** (`editor/test/browser/editor.test.js`): the twin (about 2,300 sample pixels against `raycast`, with the cut-away and a partial upload) covers the skip, because the CPU now skips too. **5 new page mutants** (29 in all): the ghost's layer, the exit carry, the exit face, the occupancy upload's offset, and the coarse texture's unit. Not a mutant: the 4³ level turned off, which is only slower, and which the bench shows.
- **The bench** (`editor/test/browser/bench.mjs`), above. Its first version ran 10× fast because it wrote cells behind `writeCell`'s back, so every brick read empty and nothing was drawn. That's why it now builds through `newGrid(N, cells)` and checks every scene's pixels against the no-skip copy.

## 7. Questions

1. **Does it feel smooth now?** The bench is headless Chrome. Painting at 256³ in your own browser and window is the real test. If you paint in Safari, the repo's benches say it costs about half what Chrome does on the same GPU.
2. **The dots case** (§2): leave it, or build option 3 (1× while moving, full sharpness at rest) as a safety net? It's guaranteed 4× on a 2× display whatever the scene. The cost is a slightly soft view while you orbit or paint.
3. **512³?** Memory stopped 512³ (512 MB of cells) before, and still does. A frame's cost no longer grows with the cube's empty space, so if the grid ever grows, the march won't be what stops it.

**Answered 2026-11-30:** *"it feels much smoother now, leave dots as is"*. Q1: yes, painting at 256³ feels smooth in the user's own browser. Q2: the dots case stays as it is. Option 3 isn't built and isn't held in reserve for this case.
