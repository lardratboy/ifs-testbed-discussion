# Universe log: worlds as instances

The working log for [universe-plan.md](universe-plan.md). Newest step last.

## Step 1: universe-core.js and the forest cut (2026-11-19, Node only)

**What's built:**
- **`universe-core.js`**, pure, importing only scene-core's checks and boxes:
  - an instance's frame (`frameOf`, `toLocal`, `toUniverse`, `boxToUniverse`, `cubeOf`), and `turnMatrix`, the column-major mat3 the vertex shader will take in step 3;
  - `createUniverse(worlds, instances)`, which checks each placement and refuses overlaps;
  - `planeOf`, the layout on the plane with the flat ground filled in;
  - `instanceAt`, for the HUD.
- **A datum in each core:** `kitGround` (4, or null without the ground), `cityGround` (8, the road's top) and `scatterGround` (one above the lowest ground top along the edge, as you answered).
- **stream-core §1b:**
  - `selectForest`: one heap over every instance's root, each tree cut at the eye mapped into its world (`toLocal`);
  - `coverForest`: `coverOf` per tree, asked by world key;
  - `forestKey`, which names a world chunk;
  - the streamer's `setUniverse`: the cache keyed by world chunk, a pinned top chunk for each world, every job naming its world, no edits, no ray path.
- **`experiments/stream-sim.mjs`** flies a universe too (`universe`, `snaps`), each job run by its own world's runner.

**What holds it:**
- **`test/universe-core.test.js`**, about 4 s:
  - frames against scatter-core's `rotateOcc` stamped densely, and against scene-core's `childFrame`, in all 48 turns and five scales;
  - the matrix against the map, written out as GLSL's multiplies;
  - the universe's refusals: a gap of zero is allowed, one voxel of overlap isn't;
  - the plane against a coverage map of the test's own: every 256 square covered once, flat ground under worlds with no ground and never under grounded ones, each flat tile the largest square the quadtree allows, every ground at Y, every instance at y ≥ 0;
  - flat ground against `clayVoxel` and its DAG;
  - each datum against its world's own voxels;
  - then **23 mutants** of universe-core.js's text.
- **`test/stream-core.test.js`**, about 10 s more:
  - one identity instance is `selectChunks` key for key, under caps too;
  - turned, mirrored and scaled instances: each tree is `selectChunks` at an eye the test maps itself (applyG about the centre and `INV`, never `toLocal`);
  - a world chunk two copies want carries the nearer copy's distance, measured in the universe from its turned box;
  - under a cap, a slow frontier over the whole forest ranked in universe voxels;
  - the cover per tree over random residency, open sides by brute force;
  - a universe at rest: each tree draws its leaves, and the cache holds each world chunk once;
  - a flight through five instances, every frame checked by `frameChecker`, which now checks a forest tree by tree, then a tiny cache;
  - then **10 mutants** of the forest's text in stream-core.js.

`frameChecker` changed in three ways. A forest's cover is checked per tree (`checkForestCover`). Any pinned chunk counts, not only `S.pinned`. Each entry's stamp is walked in its own world. All 53 of the stream suite's existing tests passed before the test file changed, and they pass after.

### Numbers

These are counts, not times (selectChunks and selectForest weren't timed). The universe is the demo's kind:
- nine tiles on a 3 × 3 plane of 512 cells: the D = 8 kit at seeds 1–3, the D = 9 city at seeds 1 and 2, the D = 9 scatter, one kit at ×2, and some tiles repeated at other turns about y;
- 12 flat tiles of 256, all of them copies of one D = 8 flat world.

| eye | trees' leaves | trees' chunks | world chunks | capped |
|---|---|---|---|---|
| a street in the first kit | 127 | 157 | 106 | 0 |
| over the first city | 283 | 339 | 292 | 0 |
| between a kit and a city | 171 | 207 | 160 | 0 |
| 1,500 above the plane | 24 | 25 | 11 | 0 |

- **"World chunks" is what the cache holds**, against what the trees ask for. The flat ground is most of the saving: every flat tile wants the same 16 chunks of its one world. Two copies of a city, or of a kit, share less, because a copy far away wants coarser chunks than the near one.
- **A view of nine worlds is a few hundred chunks.** One world's view is about the same size, nowhere near the 1,024 cap.

### What went wrong on the way

- **The smallest flat tile is 256, not the plan's 128.** Clay's descriptor starts at D = 8, so `planeOf` refuses a unit under 256 when it fills the plane. The plan's §4 is corrected.
- **The first height of the plane was a bound, not a fact.** It cleared every flat tile the plane could ever hold, so a kit alone sat 256 up. Now the flat tiles are laid out first, and Y is the highest of the grounds and flat tiles actually used.
- **The first flight never fell back**, because the test universe was too small: its 75 world chunks were all in before the flight started, and slower workers didn't change that. The flight test has a universe of its own, about five times as many chunks, and falls back as it flies. The cut tests keep the small one, since the mutants run them ten times.
- **`−0`.** A flip of zero is −0, and `assert.equal` is `Object.is`, so the frame test normalises both sides.

### What the scatter's datum looks like

Your answer was "the hills, lined up at their lowest edge height, steps and all". At D = 9 that height is y = 195, for every seed: the hills are a fixed shape, and the seed only moves the specimens.
- **The steps are large.** 1,574 of the 2,044 edge columns stand more than 8 voxels above that lowest point, and the crust is 8 deep. So along most of the scatter's edge you'd see under the crust, onto the flat ground or a neighbour's ground 8 or more voxels below.
- **It also sets the plane's height.** 195 is far above the kit's 4 and the city's 8, so every other world is set down to meet it.

Neither is wrong, but you'll see both in step 3.

### Next

Step 2: many worlds in `stream-pool.js` and `chunk-worker.js`, each snapshot posted once, a job naming its world, and a restarted worker given every snapshot. `stream.test.js`'s real workers will hold it, on a universe of two worlds with one worker killed part way.

## Step 2: many worlds in the pool and the workers (2026-11-19)

**What's built:**
- **`stream-pool.js`** has `setUniverse(snaps, revision)` beside `setWorld`. It posts each world's snapshot to every worker once, as a `'world'` message carrying the world's key (`id`), and every job message names the world it reads (`id: job.world`, the streamer's key; null for a plain world).
  - A restarted worker gets every snapshot again, the same way a plain world's worker gets its tails.
  - On the main thread (no workers, or all of them dead) the pool builds one runner a world, lazily (`_runnerOf`).
  - A universe doesn't edit, so `tail()` throws in one.
- **`chunk-worker.js`** keeps a runner a world (`runners`, by id). A `'world'` message of a new revision forgets every runner; one of the same revision adds a world. A plain world is the id null, so `setWorld`'s messages are byte for byte what they were, and so are the colour explainer's hand-posted ones.
- **`poolSelftest()`** in the stream viewer, with real threads and nothing drawn (the page draws a universe in step 3). It builds a universe of the demo's kinds on the plane: the D = 8 kit twice (the second turned about y), the D = 9 city between them, and the flat ground round them (`planeOf`). That's three worlds, three colour descriptors (kit, city, clay) and nine instances. The test gives it its own streamer (`keepRecords`, no GPU) and its own pool of two workers.

**What holds it** (`test/browser/stream.test.js`, about 9 s, plus about 75 s of mutants):
- **A flight** from over the first kit, across the city, to the turned kit, with one worker killed halfway. Every frame, every chunk drawn is resident and its entry belongs to its own world.
- **At rest:**
  - every entry's records and words equal what a main-thread `createJobRunner` of *its own world's* snapshot makes of the same job, word for word. A job run in the wrong world can't pass this.
  - The killed worker restarted once, is alive, and did jobs after it came back.
  - There was no failure but the kill's.
  - Some world chunk is drawn by two copies.
- **The same flight on a pool of no workers** rests to the same bytes, with one runner a world.
- **On the same workers:** a plain world after the universe, one revision on, then the universe again, each resting to the same bytes.
- **A tail is refused** in a universe.
- **Then 7 mutants**, each a copy written beside the files (`mutant-pool-<k>.js`, and `mutant-worker-<k>.js` when the mutant is in the worker) and imported by the selftest in place of the pool (`opts.pool`). The selftest stops at the first error (`opts.bail`). Each mutant must be caught, and its text must occur exactly once:
  - only the first snapshot posted;
  - the job naming no world;
  - a restarted worker given no snapshots;
  - the main thread running every job in the first world;
  - the main thread keeping one runner;
  - the worker keeping one world;
  - the worker running every job in the first world.

  All seven were caught the first time:
  - the three that lose a world (one snapshot posted, no world named, one world kept) never converge, since their jobs fail twice and give up;
  - the three that run the wrong world (both of the main thread's, the worker's) fail on the bytes, at the first city chunk;
  - the restart one leaves its worker dead after its second restart.

### Numbers

From the selftest on the M2 Max's GPU in headless Chrome, two workers:

| run | frames | entries at rest | chunks drawn | distinct world chunks |
|---|---|---|---|---|
| workers, one killed | 151 | 149 | 83 | 57 |
| main thread | 151 | 136 | 83 | 57 |
| a plain world (the city) | 151 | 174 | 145 | 145 |
| the universe again | 151 | 193 | 83 | 57 |

The whole selftest is 7.7 s. Each run converges as soon as its 150-frame flight ends.

**What a worker holds.** Every worker holds every world's snapshot. The keys, counts and colour table for each world, in Node:

| world | nodes | snapshot |
|---|---|---|
| the kit, D = 8 | 963 | 41 KB |
| the kit, D = 14 | 6,261 | 269 KB |
| the city, D = 9 | 3,525 | 152 KB |
| the city, D = 11 | 23,857 | 1.0 MB |
| flat ground, D = 8 | 8 | 0.4 KB |

So a demo universe of a few kits and cities is a few MB a worker, and holding every world in every worker costs nothing worth saving yet. The scatter is the large one (35,295 nodes pruned at D = 9, by stream.test.js's pin). Step 3 will see what it costs.

### What went wrong on the way

- **Step 1 broke the render film's `selectChunks` panel.** `renderanim/check.mjs` found its anchor, `  while (heap.length){`, twice: `selectForest` has a heap loop of its own. Step 1's checks didn't run the film's. The anchor is now the line before the loop, `  let count = 1;`, which only `selectChunks` has. `check.mjs` passes again.
- **The film's `setWorld` panel shows 13 lines** from `setWorld`, through `_sendWorld`'s tail loop. So `setUniverse` sits after `_sendWorld`, not between the two.
- **A restarted slot keeps its old revision.** `_restartWorker` doesn't reset `slot.revision`, so only the `ready` handler's `_sendWorld` gives a restarted worker its worlds. Without it, the dispatch's revision check wouldn't notice. This was already true of a plain world. The third mutant is that line.

### Next

Step 3: the page draws a fixed universe, `?world=universe:<seed>`. It needs `renderView`'s raster loop to draw each tree's chunks with the instance's turn (`turnMatrix`), the eye mapped per instance, the universe's far plane, and the HUD naming the world the eye is in. Then `universeSelftest()` holds one identity instance to today's frame and instances to their bake.

## Step 3: the page draws a universe (2026-11-19)

**The demo you asked for:** `?world=universe:1`, or "universe" at the bottom of the world menu. Fly from a kit to a city to the scatter without a load. The seed control works as it does for every seeded world: `[` and `]` step the seed, and the eye stays where it is.

**What's built:**
- **The demo's layout** is a pure function: universe-core's `demoUniverse(seed, files)`, nine tiles on a 3 × 3 plane of 512 cells:
  - the D = 8 kit at seeds s, s + 1 and s + 2;
  - the D = 9 city at s and s + 1;
  - the D = 9 scatter at s;
  - three repeats: the first kit at ×2, and the first kit and the first city again at a quarter turn about y (which quarter is a hash of the seed, never the first copy's own turn).

  The worlds are named by the page's own ids (`kit:2`, `city:1`, `scatter:1`), so the HUD reads as the world menu does. The flat ground fills the rest: twelve copies of one D = 8 flat world.
- **Building it** (`buildUniverse`): each world is built the way the page builds it alone. The kits and the cities are built on the main thread (about 45 and 80 ms for the three and the two, in Node), the scatter in the workers with the toast. Then `installUniverse` does the rest:
  - lays the worlds out with `planeOf`;
  - adds clay's flat worlds;
  - makes one snapshot a world;
  - hands the universe to step 1's `streamer.setUniverse` and step 2's `pool.setUniverse`.

  The whole build is about 460 ms on the M2 Max, most of it the scatter.
- **Drawing it** (universe-plan §5):
  - **A turned twin of the raster shader** (`rasterVS(…, turned)`):
    - the records stay in their world's frame;
    - `uOrigin` is the chunk's corner less the eye mapped into that frame (`toLocal`), so the "three faces a cube" choice is made where it's right;
    - `uTurn` (`turnMatrix`) takes the point and the normal to the universe.
  - **A plain world still draws with the shader as it was.** The turned one is a second program, so no frame of any other test can move.
  - **The raster loop** finds where each chunk is in the universe (`placeChunk`) for culling, sorting and occlusion. When the loop moves to another instance, `instanceUniforms` sets that instance's uniforms.
  - **A mirrored instance flips `frontFace`:** a mirror reverses every face's winding, and CULL_FACE would otherwise cull the front faces.
  - **Occlusion** keys a drawn chunk by instance and chunk (`3|kit:1/0:1,0,2`), since two copies are two boxes on screen. It's off by default here, as everywhere but the caves and the kit.
  - **The wireframe** draws turned too (`wireDrawU`).
  - **The ray path is off**, as the plan said: every chunk is records.
- **The tint** (Q8), `tintOf` and `tintAt` in universe-core:
  - a hue a kind: the kits orange, the cities blue, the scatter green, flat ground grey, a shelf world violet;
  - moved a little by the world's key, so two kits differ;
  - mixed in from lod 2 at 0.15 a lod, up to 0.45.

  None at lods 0 and 1, where you're close and the world's own colours are what matter. `?tint=0` turns it off.
- **The HUD** has a universe line:
  - where the eye is: `in city:1, copy 2 of 2 (city, seed 1)`, or "between worlds";
  - how many instances and worlds are in view;
  - the plane's height and size.
- **The eye's clearance** (`universeClearance`) is clearanceOf in each instance's own frame, nearest cube first. It stops at the first cube farther than the best so far, so a frame asks one or two instances, not 21.
- **The orbit camera's target** (`pickUniverse`) is edit-core's `pick` in every instance, with the ray mapped in by `toLocal` and the new `dirToLocal`, so each hit's t is the universe's.
- **The shelf's "to the universe"**: the shelf world on screen joins the universe as a tile after the nine, upright on the plane, and the universe opens. A link can't hold it, as it can't hold a file.
- **What a universe refuses, each saying why:**
  - edit mode (`B`): an edit would change every copy;
  - walking (`C`): step 4;
  - actors;
  - exporting it, or putting it on the shelf.

**What holds it:**
- **`test/universe-core.test.js`** has more checks and **9 more mutants** (32 now):
  - `dirToLocal` as toLocal's linear part, and the matrix taking it back, in all 48 turns and five scales;
  - `demoUniverse` for twelve seeds: the six worlds, three repeats never at the first copy's turn and scale, one at ×2, laid out by `planeOf` with each core's own datum, the plane at the scatter's;
  - files as tiles after the nine;
  - the tint: none below lod 2, rising to its cap, a hue a kind.
- **`universeSelftest()`**, in a new **`test/browser/universe.test.js`**: about 4 s, raster only, two workers, every frame held to `invariants()`. That function now checks a universe the way `frameChecker` does: per instance, nothing drawn under its own ancestor, every entry its own world's, a pin a world drawn, every chunk records. The selftest holds:
  - **One identity instance is the plain world's frame, byte for byte.** The D = 8 kit, three eyes, five colour modes (attribute, gamut, distance, words, lod): 0 pixels differ, so the turned shader multiplying by the identity changes nothing.
  - **Instances against their bake.** Kits, spheres and tori of D = 6 are placed one to an octant of a D = 8 box, off the chunk grid:
    - at the four turns about y, turns off y, and two mirrors;
    - baked into one DAG by a one log in a store of its own (twinWorld's road), then drawn as instances;
    - at lod 0, from four eyes exact in float32.

    The words and the shading are equal **byte for byte**. The distances differ by at most 168 steps of the 24-bit depth (0.02 voxel), where two triangulations of one face interpolate differently; the test allows 256.
  - **The same at ×2**, which can't be byte for byte; see below.
  - **The clearance and 280 picks** against the bake's own (stream-core's `clearance` and edit-core's `pick` on the baked DAG), to 1e-9.
  - **The HUD** at every instance's centre names that instance, its copy and the count.
  - **A kit drawn by three instances** is resident once.
  - **Occlusion by queries** changes no frame at rest.
  - **The wireframe** draws turned, with no GL error.
  - **The demo** through `loadWorld`:
    - 21 instances of 7 worlds, every instance's ground at the plane's height (each core's datum, worked out in the test), the plane at 195;
    - converged with no holes, all 21 in the opening view;
    - the tint changing the far frame;
    - edit mode, walking and actors refused, and export and the shelf off.
  - **"To the universe"**: a D = 7 sphere put on the shelf, then in the universe, drawn there.
- **Then 17 mutants of the page's wiring** (`UNIVERSE_MUTANTS`), all caught the first time (about 75 s):
  - the turn, the normal or the mirror's winding left out, mirrors the wrong way round, the matrix transposed;
  - the origin in the universe's frame;
  - the clearance unmapped or unscaled, a pick's direction unturned;
  - the HUD's copy counted from 0;
  - no colour to the workers;
  - the scatter with no ground, no tint, no instance counted in view;
  - walking or actors let in;
  - the shelf world left out.

### Numbers

From the M2 Max's GPU in headless Chrome, 1000 × 680, the demo at seed 1 (21 instances: 9 tiles, 12 flat):

| eye | in view | cut (leaves) | resident | drawn | cubes | raster |
|---|---|---|---|---|---|---|
| the opening view, over the low corner | 21 of 21 | 53 (lods 1, 2) | 59 chunks, 7.3 MB | 79 | 1.29M | 3.9 ms |
| a street, looking into city:1 | 10 | 294 (lods 0–2) | 351, 47.5 MB | 162 | 3.66M | 8.8 ms |
| 800 up, looking straight down | 9 | 165 (lods 0, 1) | 193, 27.8 MB | 80 | 1.48M | 4.1 ms |

- **"Drawn" is above "resident" in the opening view**, because copies draw one world chunk more than once: 79 draws from 59 entries.
- **A view of nine worlds costs about what one world's does.** The opening view's 53 leaves are well under the 1,024 cap, as step 1's numbers said.
- **The street view is the most**, because a city close up is.

### What went wrong on the way

- **×2 can't be byte for byte, for two reasons.**
  - **Rasterisation.** A world voxel at ×2 is one cube of side 2 drawn as instances, and eight unit cubes in the bake. They're rasterised from different vertices, so a pixel exactly on an edge can go either way, sometimes showing a pixel of a voxel behind at a corner.
  - **The bake's colour.** The bake asks a *named* child's colour field at the parent voxel's centre. At ×2 that is a quarter voxel off the child voxel's own centre, and the kit's colour moved a 6-bit step there in a few pixels.

  So the ×2 case uses a **baked** sphere (a word a voxel, the same wherever it's asked) and compares only the words. They may differ only at pixels on an edge in one frame or the other, and under 0.2% of the lit pixels. It's 5 to 8 pixels of about 7,400. My first rule (the differing value found within a pixel or two in the other frame) failed on exactly those corner pixels.
- **The first bake layout overlapped,** and `createUniverse` refused it, as it should. The test now puts one placement to an octant.
- **A universe smaller than 256 has a different fog.** The fog and the depth scale follow `W.side`, the power of two round the universe, so a test universe must reach the bake's far corner. One placement alone gave a universe of 128 and shading that differed everywhere.
- **Fog is the universe's, not each world's.** The plan said gamut colour *and fog* would be per world. Gamut is per world: a turned copy has its gamut turned with it. Per-world fog would make a small world near you foggier than a large one at the same distance, so there is one fog for the whole view.
- **The page's pin check counted worlds no instance named:** the bake test hands `installUniverse` all its children, and only the drawn ones get pins. `installUniverse` now keeps only the worlds an instance names, and the check counts those.
- **The render film's code panels** quoted the draw loop and `rasterVS` lines this step changed. `renderanim/check.mjs` caught all twelve. The loop's per-instance uniforms moved into `instanceUniforms`, so the panel still shows the plain loop with one line added, and the film's anchors, highlights and caption follow `RD.tris`.

### What you'll see

- **The scatter sets the plane's height** (195, as step 1 said), and its hills stand up to 60 voxels above its neighbours along most of its edge. With the crust 8 deep you see under them from the side: this is the "steps and all" you chose.
- **The road meets the flat ground.** A city's ground is its road's top, a step below its sidewalks, so the flat ground beside it is level with the road.
- **The tint is faint.** At the opening view's lods 1 and 2 only lod 2 gets 0.15 of it. From farther off it's more. Say if you want it stronger, or from a nearer lod.

### Next

Step 4: walking across worlds. `compositeWorld` over the universe as the walker's world, the dungeon's secret doors as holes turned into the universe, and the walker following the eye across a border.

## Step 4: walking across worlds (2026-11-19)

`C` walks in a universe now. You can walk off a kit onto the flat ground and onto a city's road, and climb the city with shift held. The HUD's "you are in" follows you across each border. There's nothing at a border: no load, no seam, no step.

**What was built:**
- **`universeWorld(u, side)`** in universe-core.js is the walker's world. It is scene-core's `compositeWorld` with the instances as its children, in an empty parent of the universe's side. A box of universe voxels is mapped into each world it meets, turned and scaled (down by the *any* rule's outward rounding), and asked there by `boxHits`. A box on a border meets both worlds and asks both. The grounds meet flush because `planeOf` put them at one height (step 1).
  - The parent is EMPTY: `boxHits`, `room` and `fill` all stop at EMPTY before they ask a store, so it needs only a side.
  - It throws unless the side is a power of two of at most 2^22 (actor-core's limit, universekit §6) and every instance's cube lies inside it. Content outside would be drawn and walked through.
- **`universeHoles(u, holesOf)`** turns each world's holes (walk-core's `withHoles`, the dungeon's secret doors) into the universe, for every copy, by `boxToUniverse`. It asks once a world. A copy at ×2 has doors twice the size, as it has walls.
- **The page**: in a universe, `walkWorld` is `openWorld(withHoles(universeWorld(…).solid, universeHoles(…)), W.side)`. A world's doors come from its colour descriptor's table (`doorsOf`, the plain world's old line moved out), so a dungeon put in the universe from the shelf keeps its doors. Walking carries on as a universe is installed, where it used to be turned off. `setWalk` says why if `universeWorld` refuses one.
- **Nothing else moved.** The walker is in universe coordinates because the eye is, so "following the eye across a border" needed nothing. walk-core, scene-core and the draw are unchanged.

**What holds it:**
- **`test/universe-core.test.js`**: the oracle is the same instances baked by `bakeScene` into one DAG in a store of its own. `compositeWorld` and the bake share only `boxHits`.
  - On a 256 box of turned, mirrored, ×2 and ½ worlds (kits, balls, the lopsided 16³), and on a plane of the D = 8 kit, the D = 9 city and flat ground (1024 a side), 20,000 random boxes answer as the bake's.
  - A walker steered round the instances, with the run held so it climbs what it meets, takes **the bake's steps, frame for frame**: position, velocity, lift, ground and climbing, all `===`. On the plane that is 4,333 frames from the kit over flat ground to the city and back, never inside the bake, through three instances at least.
  - On the plane, three crossings (kit to flat ground along x and along z, flat ground to the city along x), at corridors read off each world's own DAG. The walker stands at the plane's height **every frame** there and back: the datums meet flush.
  - The D = 8 dungeon turned about y, and a mirrored copy at ×2. A box of its voxels (each door, and boxes around each) taken to the universe corner by corner answers as the plain dungeon with its holes answers it. 2 × 30 doors are solid and passed.
  - Then **6 more mutants** (38 now): the turns or the scales left out, worlds outside the side allowed, holes unturned, holes for the first copy only, y and z swapped.
- **`universeSelftest()`**:
  - The page's own `walkStep`, with its keys and yaw, walks round four of step 3's turned instances on the bake, then on the instances. Every frame is the same numbers (1,981 frames). Walking stays on as the universe comes in, the walker is never inside the bake, and the HUD saw three instances.
  - In the demo: from flat ground onto city:1's road and back, at a corridor read off the two worlds' own DAGs, standing at 195 every frame. The HUD said flat:8, city:1, flat:8.
  - A D = 9 dungeon goes on the shelf and into the universe with the sphere. Its 30 secret doors are 30 holes where it stands, each solid to the eye and clear to the walker.
  - **4 more page mutants** (21 now): walking refused again, the plain world's walker in a universe, the universe walked unturned, no doors in a universe, walking stopped by a universe. The old "walking in a universe" mutant went with the refusal. walk.test.js's "no secret doors" mutant follows the line to `doorsOf`.

### Numbers

In Node on the M2 Max, the plane of the kit, the city and three flat tiles (1024 a side, 5 instances):
- the bake for the oracle: 104 ms and 7,270 nodes;
- 20,000 random boxes against both worlds: 30 ms, so a probe costs about a microsecond;
- the 4,333-frame walk from the kit to the city and back: 44 ms on the instances and 54 ms on the bake, about 10 µs a frame.

So walking a universe costs about what walking one world does. Each probe tests every instance's content box first (compositeWorld's `near`), which is nothing at 21 instances. Step 5's lattice of thousands needs a grid over them first.

### What went wrong on the way

- **My first check of the small walk wanted five instances visited.** One ball hovers 9 voxels up, and the walker passed under its cube, never in it. The check now asks for three different instances. The frame-for-frame match had passed: the walk was right and the count was wrong.
- **One mutant (holes for every world taken from the first's) was caught by a crash, not an answer.** It's now "holes for the first copy only", which gives wrong answers and is caught by the count.
- **One page mutant, "actors in a universe", is caught by a TypeError, not by the refusal's message.** With the refusal gone, actors read `W.store`, which a universe hasn't got. It fails the run, as a mutant must, but a crash isn't a reason. It can get a message when actors come to universes (Q9).

### What you'll see

- **Press `C` in `universe:1`.** From the opening view you fall a long way (about 4 s) onto whatever is under you. Walk off a kit's edge and the flat ground is level with it. The city's road is level with the flat ground, a step below its sidewalks.
- **The kit at ×2** has two-voxel steps, so its stairs want a jump. This is the same world scaled, not a different world.
- **The scatter's hills stand up from their neighbours** ("steps and all", step 3): walking onto it is a climb, which shift does.

### Next

Step 5: the lattice by hash. `universe:<seed>` without a fixed list, worlds built as the eye comes near and dropped when it leaves, the eye's origin rolling with it. The walker will need `universeWorld` to find its instances through a grid, and positions to become relative past 2^22.

## Step 5: the endless lattice (2026-11-19)

`?world=endless:1`, or "endless" at the bottom of the world menu. Fly in any direction for as long as you like: the cells round you are built as you come near, and the ones you leave are let go. The seed control works as for every seeded world, and keeps the eye where it is.

**One change from the plan.** The plan gave the lattice `universe:<seed>`. That link is the nine-tile demo, and step 3's and step 4's tests and your old links open it, so the lattice has an id of its own, `endless:<seed>`, and the demo stays where it was.

**What's built:**
- **The lattice is a function** (universe-core's new section). The plane is cut into cells of 512, numbered (i, j) over all the integers, and `cellOf(L, i, j)` says which world a cell holds from the seed, i and j alone:
  - **districts from a slow field** (`districtOf`): a jittered grid of district centres, one every 4 cells each way, each cell in the district of the nearest centre (integer squared distances, ties by hash, so every engine agrees);
  - a district's kind by weight: kits 7, cities 6, dungeons 3, the scatter 2, a park 1, and the shelf's files 4 when there are any (question 4: "let it pick from the shelf too");
  - **a pool of seeds a district**: its cells draw their worlds from three kits, two cities, two dungeons, so a district repeats its worlds, each turned about y at random. That's instancing earning its keep: one world built, many cells drawing it;
  - one cell in ten is a park; one kit in four is at ×2 (which fills its cell);
  - the scatter, the costly one (0.9 s to build in Node, 36,000 nodes), has three seeds in the whole universe.
- **The plane's height is fixed for the whole lattice** (`endlessOf`): the highest ground any cell could bring, so a cell laid out alone always meets its neighbours, and a world arriving never moves the others. With the scatter that's 195, as in the demo.
- **The dungeon has a datum now** (`dungeonGround`, 16 × floors): its slab's top, which every edge column reaches, so the D = 9 dungeon of three floors sits sunk into the plane with its roofless top floor open below you, like a ruin. The datum test holds it at every edge column of three dungeons.
- **The window** (`endlessWindow`) is the cells within 4 of a centre cell, a disc of 69 cells, each laid out by `planeOf` alone (which takes a fixed `Y` and a largest flat tile, `flatMax`, now). Flat ground is one world, flat:8, in tiles of 256, so one 8-node world fills every gap of the endless plane. A cell whose world hasn't landed yet is a park until it does.
- **The origin rolls** (universe-plan §7 step 5): a window's coordinates start at its low corner cell, 4 cells below its centre on x and z. When the eye goes more than 64 voxels past the centre cell's edge (`recentre`; the margin stops an eye on a border re-centring every frame), the window re-centres, and the page moves every position it holds by the same whole number of voxels (`shiftOrigin`: the eye, the walker, the orbit camera's note). Whole numbers are exact in float64, so nothing on screen moves, and no coordinate the page holds is ever more than 4,608 across, however far you fly. The walker's universeWorld, whose side stops at 2^22, always holds the window.
- **The link holds the eye absolute** (`absoluteEye`), so a link made anywhere opens there.
- **No flush, ever.** A window that moves, or a world that lands, is a new universe handed over in place:
  - the streamer's `setUniverse(u, { keep: true })`: a world under the same key with the same store keeps every entry, its jobs out and its results waiting; every other world's entries go at once, and its jobs out are forgotten, so a result for it is dropped when it lands, even if the key comes back as another world;
  - the pool's `updateUniverse(snaps)`: only the snapshots new to the workers go to them, and a `drop` for each world the window lost, under the same revision, so the workers keep their runners for the rest.
- **Worlds are built in two world workers** (`world-worker.js`, driven by `endless-build.js`): each kind by its own core (`tile-worlds.js`'s `buildTile`, the same build as the page's own), nearest first, the queue being exactly what the window wants and nobody holds, so a cell you've flown past is never started. Without workers it builds on the page's thread, one world a task.
- **Worlds held** (`worldsToDrop`): built worlds stay on the main thread under 96 MB (keys, counts and snapshot, about 48 bytes a node), every one the window wants kept and the rest let go least recently wanted first, so flying back finds them built. A new seed keeps them all: a key names everything that makes its world (`kit:5` is the D = 8 kit at seed 5 in any lattice).
- **The far view**: the fog is the horizon's (0.7 × 4 cells), so the window's edge fades out rather than stopping; the far plane has no eye term, so a frame doesn't change when the origin does. The dungeon has a tint of its own (red).
- **The HUD** has an endless line: the cell you're over and its district's kind, the window (built, parks, to come), the worlds held and their bytes, building and queued, and how often the origin has rolled.

**What holds it:**
- **`test/universe-core.test.js`**, 23 more mutants (63 now):
  - the plane's height, each term the highest in turn (flat ground, each kind, the kit at ×2, a floating file);
  - every cell's district against a brute force over the centres three squares round, written in floats (the core searches one round: with districts of 4 cells, the own square's centre is at most √18 away and a centre two squares off at least 5, which the core's comment works out and `endlessOf` refuses districts over 5);
  - 6,400 cells either side of zero for two seeds: every tile its district's kind or a park, named as the page names it, turned about y, at ×2 only if a kit, three scatters at most, worlds repeating (under one a four tiles), parks 5–15%;
  - the disc against a brute force;
  - six windows (one half built, one at cell 40,000, −70,000): every cell once, nearest first, every 256 square of every cell under exactly one ground, flat ground under a file, every ground at Y, every cube inside [0, side), no overlaps, an unbuilt cell four flat tiles, the wanted worlds each once, nearest first;
  - **the rolling origin**: a cell's instances in absolute voxels are the same in every window that holds it, and the walker's world answers 3,000 random boxes the same in two windows;
  - re-centring against its rule written out, at the margin and a voxel past it; the held worlds' drops against theirs (400 random cases).
- **`test/stream-core.test.js`**:
  - **the kept universe by hand**: a kept world keeps every entry, the same objects; a world changed under its key and one gone lose theirs at once; a terrain job out and a terrain result waiting are both dropped, though the key comes straight back as another world; one revision; the new tops pinned; resting to the new forest's leaves; without `keep`, a flush as before;
  - **a flight across endless windows** (radius 2 for speed): out four cells and back, worlds landing 40 frames after a window first wants them, the eye in each window's coordinates, every frame held by frameChecker, every swap keeping its kept worlds' entries and never holding an entry of a world it hasn't got, resting at the end (6+ re-centres, 10+ landings);
  - **7 mutants** of the swap (`KEEP_MUTANTS`): a flush anyway, every world made again, a changed world kept, gone worlds' entries, jobs or results kept, the old pins.
- **`endlessSelftest()`**, in `test/browser/universe.test.js`, about 17 s, every frame held to `invariants()` (which now also refuses an entry of a world the universe hasn't got):
  - endless:1 through the menu's road: every cell of the opening window built in the world workers and drawn, every ground at 195, and a kit, a city and a dungeon from the workers the same keys and root as `buildTile` makes on the page;
  - a flight of 700 frames by dyadic steps across x and z: re-centred 4 times, the absolute eye exactly the steps' sum every frame, one revision throughout, every entry still resident the same object;
  - **a frame unchanged by the origin**: the same absolute eye, looking down, with windows centred on two different cells, byte for byte in colour and in distance;
  - the link absolute, and the lattice opened at it from clay with the eye kept, centred on its cell;
  - a new seed keeping the eye and every world it held;
  - walking across a re-centre at a run, over two parks side by side: on the plane every frame, moving on under half a voxel a frame, and the walker's world afterwards the window's (4,000 boxes against a world made afresh);
  - a budget of 0: every world the window doesn't want let go, none it does.
- **Then 10 mutants of the page's wiring** (`ENDLESS_MUTANTS`): the walker not shifted, the origin shifted the wrong way, the link in the window's coordinates, a new seed reading the eye as absolute, a flush every window, the pool told nothing, a world landing never drawn, a new seed forgetting its worlds, the budget letting wanted worlds go, the walker's world made once.

### Numbers

In Node, seed 1 (`endlessOf` with the cores' own datums):
- **40,000 cells** (200 × 200): kits 13,280, cities 11,596, dungeons 5,508, the scatter 3,728, parks 5,888. They draw on **5,179 distinct worlds** (2,750 kits, 1,637 cities, 789 dungeons, 3 scatters), so a world is drawn by about 7 cells on average.
- **A window** is 69 cells, 13 to 19 worlds, and 141 to 168 instances with every world built (a kit at ×1 is one instance and three flat tiles).
- **Moving one cell along x** brings 1.7 worlds the window hasn't seen, on average over 40 moves.
- **Builds**: a kit 3–23 ms (about 1,000 nodes), a dungeon 60–90 ms (1,200), the scatter 0.9 s (36,000). A city was 27–56 ms in step 3's numbers.

In the page, the M2 Max's GPU in headless Chrome, two world workers:
- **The opening window**: 64 cells built (5 parks) in 1.37 s from nothing, 19 worlds, 147 instances.
- **The opening view** (1200 × 750, `?hud=1`): 247 leaves, 251 chunks resident (41 MB), 189 drawn, 3.23 million cubes, raster 7.9 ms, the cut 0.70 ms and the cover 0.50 ms.
- **The selftest's flight**: 700 frames, 4 re-centres, 22 worlds held at the end.
- **The held worlds**: 76 after the whole selftest (about 4.4 MB for 18 at the opening). A budget of 0 let 57 go and kept the 19 the window wanted.

### What went wrong on the way

- **I thought the district search needed the squares two round, and it doesn't.** A centre two squares off can beat its neighbours only when √2·(G − 1) > G + 1, which needs districts of 6 or more cells. With 4, the 3 × 3 search is exact. The oracle (searching three round, in floats) agrees on every cell it checks, and `endlessOf` refuses districts over 5.
- **Three of step 3's page mutants stopped matching.** Two now occurred twice, because the endless code had the same line (a snapshot's colour, walking carried on after an install). One no longer occurred, because the walker's world is now keyed by the universe, not W. The new lines are written differently, and the third mutant follows the moved line.
- **The walker's world was keyed by W**, and the endless lattice keeps one W while its universe changes underneath. Keyed by W, a walker would have kept the first window's world after the origin rolled. It's keyed by `W.universe` now.
  - A walk over two parks can't tell the two windows apart: a window one cell over answers the same there.
  - So the selftest also asks the walker's world 4,000 boxes all over the window, against a world made fresh from the universe on screen. The mutant that keeps the old world is caught by that.
- **The first walk ran out of frames.** At 12 voxels a second it covered 180 in 900 frames. It now runs (21 a second), over a single border and past the margin.
- **One mutant made the selftest take ten minutes.** "A world landing never drawn" waits out every 90-second settle. The mutants now stop at their first error (`bail`).

### What you'll see

![endless:1 from 1,500 up: kits, a dungeon district and a scatter on one plane](images/endless-above.png)

![endless:1's opening view: a park, a dungeon district sunk into the plane, the scatter and kits beyond](images/endless-opening.png)

- **Worlds arrive as you fly.** A cell at the window's edge, about 2,000 voxels off, is flat ground until its world lands, a fraction of a second for a kit or a city and about a second for a scatter. Fly faster than they build and you'll see flat ground near you for a moment.
- **The fog is thicker than in the other worlds**: its distance is 0.7 of the horizon (about 1,430 voxels), so the window's edge fades out rather than stopping. Say if it's too much. The horizon could be wider (radius 5) for about 40% more instances.
- **The dungeons are ruins in the ground.** The top floor is roofless, so you look down into its rooms from the plane, and walking in, you go down.
- **The scatter's hills stand up from their neighbours**, as in the demo ("steps and all").
- **The HUD's endless line** names the cell you're over and its district's kind, says how much of the window is built, and counts the worlds held, building and queued, and how often the origin has rolled.
- **A link holds the absolute eye**, so it opens where you were. Like any link, it can't hold the shelf's files, so a lattice with files reopens without them.

### Next

All five of the plan's steps are built. What comes after them is yours to pick (universe-plan §7):
- **layers** (Q7): worlds of several seeds sharing parts;
- **entities moving between worlds** (Q9);
- **a universe in a file** (the parked `SCNE` section);
- **overlaps**;
- **bigger worlds in the lattice**, such as the caves or a city at D = 10, which need cells of 1,024 or worlds spanning several cells.

## After step 5: flat ground as thick as the hills (2026-11-19)

You asked for the green checkerboard between worlds to have the hills' crust thickness, in both the nine-tile demo and the endless lattice. It was clay's flat ground, a slab 64 deep (`GROUND_DEPTH`). Now it's 8, the hills' `CRUST`.

- **clay-core**: the descriptor takes an optional `depth`, the slab's depth. At 64 it's left out of the descriptor, so every clay descriptor before it is the same object: clay's own worlds, links, and world files with vdag's golden hashes. One read from a file without it is 64 deep. The page's clay worlds never set it.
- **universe-core**: `flatDesc(k)` is the universes' flat ground, `FLAT_DEPTH` = 8 deep. Every place that builds a universe's flat ground uses it: the demo, the endless lattice, `poolSelftest`, and the Node tests.
- **Nothing else moves.** The datum is the slab's top, so the plane's height and every ground on it are where they were.

What holds it:
- clay-core.test.js stamps slabs 1, 8 and 13 deep, and a ball pressed through a slab 3 deep, with its own arithmetic. It also checks the descriptor's refusals, and that 64 is the default and left out.
- universe-core.test.js holds the flat ground 8 deep by clayVoxel and the DAG, and `FLAT_DEPTH` to shapes.mjs's `CRUST`. That test is now one of the suites the mutants run, with 2 more mutants (65 now): clay's 64 back, and a crust of 16.

![the demo plane's edge: the flat ground's crust beside the city's ground layer](images/universe-flat-crust.png)

## After step 5: actors across worlds (2026-11-19)

Q9's "entities moving between worlds" has begun. Actors are in universes now: the nine-tile demo and the endless lattice both. Their world is `universeWorld`, the walker's, so a flier, an explorer (new, crawls along surfaces) or a vehicle (new, drives on the ground) moves from one world onto the next with nothing at the border. `shiftOrigin` moves them when the origin rolls, and a world that lands where a park was rescues anyone its rock took. The refusal of step 3 ("no actors in a universe yet") is gone, and so is its page mutant, which a TypeError used to catch (above). The full account is [actors-log.md](actors-log.md) step 4.
