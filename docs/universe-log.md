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
