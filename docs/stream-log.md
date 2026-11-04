# Step 4 log: the chunk virtualiser

What happened, in order. The plan is [stream-plan.md](stream-plan.md), and the reading of the numbers is in [stream-findings.md](stream-findings.md).

## 1. Big worlds: `fromField`, the snapshot and the view

`store.fromField(D, cell)` builds top-down: the classifier says empty, full or "split it" for a node's box, and only undecided nodes are split. Each shape in `shapes.mjs` got a bound `f` (with `f ≤ 0` exactly where `inside` holds) and a Lipschitz constant. Most are distances (constant 1); the terrain's 4.9 and the gyroid's 15.4 are worked out in the file's header. `fieldOf(shape, D)` turns that into a classifier: a box is decided when `|f(centre)|` beats `lip` times the half-diagonal of its voxel centres, and a voxel is decided by `inside` itself, the expression `denseShape` uses.

**The check is root-id equality.** `fromField` and `fromDense` intern into one store, so equal voxel sets get equal ids. Every shape matched at R = 32, 64 and 128 on the first run. A full world is `solid(D)`, which is what `fromDense` makes of a solid block, so that matches too.

Build times in Node:

| shape | D = 10 | D = 11 | D = 12 |
|---|---|---|---|
| sphere | 0.14 s, 76K nodes | 0.55 s, 221K | 2.2 s, 724K |
| terrain | 0.94 s, 35K | 3.8 s, 111K | 15 s, 371K |
| half-space | 0.10 s, 54 | 0.39 s, 60 | 1.8 s, 71 |
| gyroid | 5.4 s, 35K | 21 s, 100K | – |

A smooth solid costs its surface, about 4× per level. The half-space, a plane at slope 1:2:3, hash-conses to 54–71 nodes at any depth, because its cross-sections repeat.

`store.snapshot()` copies the node keys (9 words a node) and `storeView(snapshot)` reads them back: `child`, `levelOf`, `query`, `maxId`. `createCounts` and `createClasses` only ever use those three, so they run on a view unchanged, and the test checks that every count, class and pose agrees with the store's.

## 2. The testbed rows in a page

`rowsOf` and `automatonOf` lived in `experiments/testbed-corpus.mjs`, which imports `test/load-core.js`, which imports `node:fs`. They moved to a new pure module, `testbed-rows.js`, together with `sliceCore(html)` (the marker slice that `load-core.js` did). `testbed-corpus.mjs` re-exports them and `load-core.js` calls `sliceCore`, so every experiment and test reads as before. All 39 Node tests passed unchanged after the move. The viewer `fetch()`es sol-v4's HTML and slices the core out of it, as `load-core.js` does with `fs`.

## 3. Seams

The tail and `shownMask` went into `chunk-core.js`, and the decode moved to `chunk-glsl.js` with `uOpenSides` and `recShown`. The decode probe in `chunk-viewer.html` now runs every Morton index under nine `uOpenSides` values, and the real chunks with their tails under three: **3,938,135 records, 0 mismatches**.

The CPU oracle (`seamOracle` in `chunk-core.test.js`) works on dense grids only. It takes the rule's kept cells, hides a face when a kept neighbour exists anywhere in the world, and counts voxels under each coarse cell for the full test. From those it names every main record and every tail cell of every chunk. With all six sides open, `shownMask` must equal the `border: 'closed'` expansion cell for cell, except for the buried boundary cells that the full test drops. A second test checks the lemma the full test rests on, that a completely full coarse cell is kept by every rule at every lod, on the dense oracle over four worlds and five rules.

Both passed on the first run, so I planted five bugs before trusting them: no full test, a wrong boundary bit, an unshifted parent coordinate, a missing −Z face, and the wrong full count. **All five were caught.**

## 4. The cut, and a bound I got wrong

`selectChunks` is checked against a brute force that visits every chunk of every lod and decides each one alone: non-empty, unsplit, and every ancestor split. It matched on four worlds, five eyes, four values of K and two values of minLod. The leaves' voxel counts sum to the root's, which proves the partition.

The plan claimed that neighbouring leaves differ by at most one lod when K > √3, and the test was written to show that the bound is tight, with some eye breaking 2:1 at K = 1. None did. √3 is the bound for boxes that only touch at a corner. For face neighbours, the split chunk lies within S/2 of the face, so the bound is K ≥ 1. Seams only meet across faces. The test now checks K ∈ {1, 1.5, 2, 3} for balance and finds breaks at K = 0.5 and 0.75. The plan, the code comment and the test all say K ≥ 1 now.

## 5. The flight that changed what the streamer wants

The first streamer asked only for the cut's leaves. In the first simulated flight (the seed row at L = 8, 4 workers), the HUD's numbers read `drawn 1, up 469` for most of the flight: **the pinned top chunk alone stood in for the whole world**. The reason was the cover's rule. A split chunk falls back to itself when its children are incomplete, but only if it is resident, and split chunks were never asked for. With the workers behind, some leaf was always missing, so the incompleteness climbed to the first resident ancestor, which was the top chunk.

The fix is what a VT does: keep the mip chain. Now every chunk of the cut is wanted and protected, split ones included, and jobs go out in order of `dist / size`. A split chunk ranks below K and most leaves rank at or above it, so this loads coarse to fine. A missing leaf now falls back one lod, and a merge is instant because the parent is already there. The cost is the split chunks' bytes (stream-findings §1). The first rule is kept as `splitsResident: false`, so the experiment can show the difference (stream-findings §4).

**The simulator was also wrong.** It gave each worker at most one job per frame, but the page's pool dispatches on every worker message (block-showroom's "refill idle workers on completion"). With jobs of a few ms, that undercounted throughput about 4×. Slots now chain jobs within a frame, starting each one when the last finished but no earlier than the frame's update.

## 6. Tests that depended on the clock

The simulated tests passed, then failed one run in three. The simulator used each job's measured time, so the schedule changed from run to run. Two fixes:

- the tests pass `cost: TEST_COST`, a deterministic model of a job's time (0.5 ms plus 0.2 µs per occupied cell), so every run has the same schedule. The experiment still uses measured times;
- "no jobs after convergence" was checked from the converging frame itself, but a short job can start, finish and be admitted inside that frame. It's checked from the next frame now.

Three runs in a row then passed. The file took 68 s at first; sharing each world's job results across tests (one memo per world) and using slightly smaller worlds brought it to about 25 s.

## 7. The eye's clearance

The first viewer screenshots showed `clear 0` with the eye in open air above the terrain. The clearance was the distance to the walls of the empty DAG node around the eye. The default eye sat at x = 512 in a 1,024 world, on the root's middle plane, so it read 0 however empty both sides were. It is now a best-first search over DAG nodes by box distance: the first voxel popped is the nearest. Under a node budget it returns the distance at the head of the queue, which is still a lower bound. The test compares it with a brute force over every voxel of three dense worlds, with eyes on the middle plane included, and checks that a budgeted answer is never above the truth.

## 8. The underground cut, and the buried-chunk shortcut

A screenshot with the eye just under the terrain's surface showed a black frame and `capped 27`. Every chunk around the eye was solid and non-empty, so the cut filled its 1,024 slots with chunks that draw nothing, and each of those jobs walked 262,144 cells to find that out. That is step 3's question 3 (a solid-subtree shortcut) with a reason to do it now.

The job runner now checks first whether the chunk node and all six same-lod neighbours are completely full, by their voxel counts. If they are, every cell is buried and every tail cell's coarser neighbour is full, so the result is empty, and it returns that without a walk. It is in the runner, not in `expandChunk`, so the dense oracles don't move. The test runs the runner against `expandChunk` on every chunk of four worlds and requires the shortcut to fire.

Two mutants: skipping the neighbour check was caught. Treating 99% full as full survived, because no test world had a chunk that was nearly but not completely full. I added one, a solid D = 8 world with a single empty voxel, and then it was caught.

## 9. In the browser

`stream-viewer.html` passed `streamSelftest()` on its first run in headless Chrome: a seed row at L = 6 (converge, fly, stop), the same flight with a 1-byte cache, then a switch to a D = 9 sphere with jobs in flight. 336 frames, 1,746 jobs on two module workers, 5 stale results discarded, 0 violations, 0 gl errors, and every phase converged and drew. The frames in the test don't draw, because SwiftShader takes about 100 ms to draw a few hundred thousand cubes. One draw at the end of each phase must light the middle of the screen.

## 10. Mutation run

I planted 20 bugs in `stream-core.js`, one at a time, and ran `test/stream-core.test.js` against each. **15 were caught at once.** Of the 5 that survived, 2 are equivalent and 3 were real gaps in the tests, now closed:

| mutant | first run | why, and what changed |
|---|---|---|
| split at minLod; distance ignores z; cap off by one | caught | the brute-force cut, and the cap test |
| **splits ranked by distance, not distance / size** | survived | Without a binding cap, order doesn't matter, and nothing checked the order under one. New test: the cut under a cap equals an independent greedy that rescans the frontier for the smallest `dist / size` each step |
| **a leaf with *some* resident children counts as complete** | survived | That stops its parent from standing in, so a hole appears under a resident ancestor. The random-residency test checked consistency, not that rule. New property in every cover check: a hole never has a resident ancestor |
| no split fallback; finer beats complete; open sides ignore the drawn neighbour; open sides ignore an empty neighbour | caught | the by-hand cover cases, random residency, the brute-force open sides, and the flights |
| open sides: grid bound off by one | survived, **equivalent** | A neighbour one past the grid edge is outside the world, and `chunkNode` answers EMPTY for it, which closes the side anyway |
| **drawn chunks not protected from eviction** | survived | With split chunks resident, a merge never falls back to children (the parent is already there), so everything drawn is also in the cut. New: the tiny-cache test also flies leaves-only, where merges do fall back to children that only "drawn" protects, and requires that one did |
| LRU backwards | caught | the new LRU test (A, then B, then C; all of A's cold chunks go before any of B's) |
| first result not always admitted | caught | a 1-byte upload budget never converges |
| stale revision accepted | survived, **equivalent** | `setWorld` clears `pending`, and `complete` also requires the job to be the pending one, so the revision check is a second guard |
| everything demanded; failures retried forever; no result limit; no byte reservation; holes not first; top not pinned first | caught | the stale/unwanted/failure test, the new limit and reservation assertions in every frame, the first-jobs check, and the flights |

With the three new checks, the three gaps were each caught on a rerun. Together with the five seam mutants (§3), the two shortcut mutants (§8), and two planted in `chunk-glsl.js` (a wrong `boundaryBits` bit: 17,970 mismatches; open sides ignored: 114,530), every non-equivalent bug planted in this step is caught: 29 in all.

## 11. Voxels in view (2026-11-04)

The HUD gave the world's size two ways (the cube, `D=… (side³)`, and for the kit, the occupied voxels) but not how much of it the view stands for. Its `voxels` line now gives three numbers: **in view**, then the world's **occupied** voxels (`counts.of(root)`, always computed but shown before only on the kit line), then the **cells in the cube** (side³).

"In view" adds `counts.of(d.id)` over every cover entry the frustum keeps, raster or traced. Each cover entry carries its DAG node, so that is one lookup a chunk, a few hundred a frame. The count is of full-resolution voxels whatever lod draws them: a lod-3 chunk's 27K cubes still stand for the millions of voxels under them. A chunk counts whole and occlusion is ignored, so the number is an upper bound on what is actually on screen. It is not the cube count, which the `drawn` line already gives.

Read under SwiftShader: both default eyes (row 146 at D = 6, the D = 10 kit) look at the whole world, so in view = occupied, 100%. From inside the kit (`eye=500,40,500`), the frustum culls 197 of 372 cover chunks and the line reads 16.9K of 287.85M (0.0059%). That is why the percentage keeps two significant figures below 10%. `k()` learned G and T, since a D = 16 world's cube is 2.8·10^14 cells. `window.__stream.view.voxels` carries the number for scripts.
