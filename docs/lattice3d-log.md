# The lattice world: log

What happened while building [lattice3d-plan.md](lattice3d-plan.md), in order, with the numbers as they came.

## 0. Before: what small R costs, and how unique it stays

You asked for R from 5 to 64. Two things were unknown: what a specimen costs at small R, and whether "every one different" survives there. A throwaway script (the port's `buildBlock`, prime-factor stacks, recipes 0–299 at each R, Node 22) gave the table in the plan's "facts". It also counted the distinct specimens among the first 8,000 recipes at the smallest R:

| R | first 1,000 | first 2,000 | first 4,000 | first 8,000 |
|---|---|---|---|---|
| 5 | 705 | 1,273 | 2,340 | 4,100 |
| 6 | 826 | 1,567 | 2,949 | 5,418 |
| 7 | 952 | 1,824 | 3,531 | 6,665 |
| 8 | 960 | 1,872 | 3,654 | 7,045 |

At R = 5 the yield falls from 70% to 44% per new recipe and keeps falling. A 5³ box with ~15% fill holds about 19 voxels, and the sampler's traits collapse there. So decision 6: a cap on pass A, and repeats past it.

## 1. `lattice-core.js`

Written as the scatter world's sibling. It reuses scatter-core's `rotateOcc`, `fingerprint`, `pickUnique`, `moreUntil` and `assignCells`, and its own pieces are the layout, the recipes (both modes), the cap, the budget and the colour.

**One change to scatter-core: `splitBlocks` takes a block side B.** The scatter world cut each 64³ box into blocks of side R = 64. A lattice box of R = 5 is cut into blocks of 8, and of R = 33 into blocks of 64. R ≤ B < 2R, so a box still meets at most two blocks an axis, and the table arithmetic is the same with B in place of R. The scatter world passes nothing, so B = R and its blocks are unchanged. All six scatter-core tests still pass, and so does the page's pinned scatter voxel count (§4).

**The first nodes-per-specimen measurement** (`buildLattice`, upright and turned, n = 12 for R ≤ 9, 6 to R = 32, 4 above):

| R | nodes / specimen | / R² | blocks / specimen | ms / specimen |
|---|---|---|---|---|
| 5 | 6 | 0.25 | 2.10 | 0.17 |
| 6 | 4 | 0.12 | 1.00 | 0.13 |
| 8 | 13 | 0.21 | 4.21 | 0.14 |
| 13 | 31 | 0.18 | 1.00 | 0.29 |
| 16 | 56 | 0.22 | 5.43 | 0.54 |
| 32 | 240 | 0.23 | 5.69 | 3.47 |
| 48 | 657 | 0.29 | 1.00 | 11.0 |
| 63 | 1,458 | 0.37 | 6.36 | 27.3 |
| 64 | 1,149 | 0.28 | 5.14 | 29.5 |

Turned is within 1–2% of upright everywhere. Three things stood out:

- **Small R shares a lot.** At R = 6, 1,728 specimens cost 4 nodes each. A 6³ specimen standing alone was 15 nodes, but its 2³ and 4³ nodes recur across specimens, so the lattice pays for few new ones.
- **When the pitch is a power of two, each box is exactly one block.** At R = 6 the default gap is 2, so the pitch is 8 = B, and every box sits inside one block of 8 (1.00 blocks a specimen). The same happens at R = 13 (pitch 16) and, by luck of n = 4, at R = 48.
- **R = 63 is the worst ratio, 0.37**, and R = 64 is 0.28. At R = 63 (7·3·3), the box is one short of the block in every axis, so each box is cut across six blocks.

`NODES_PER_R2` was set to **0.4**, above every ratio measured.

## 2. Tests (`test/lattice-core.test.js`, ~3 s)

- `stackOf` for every R from 5 to 64: the product is R, the radices are prime, and they come largest first;
- `latticeDesc`: D holds the lattice and is the smallest that does, and B is the power of two in [R, 2R). Bad R, size, gap and axes are refused;
- **the world, voxel for voxel**, against a dense grid. Each cell's specimen is rebuilt, turned by `applyG` on centred coordinates, and stamped at the corner the test computes itself (gap + index·pitch). Cases: R = 5 (3×2×4, turned), R = 7 (gap 0), R = 12 (traits, turned, seed 3), R = 33 (B = 64). The result must also be the canonical id;
- **the placement's promises**: boxes inside the world and never meeting, turns proper, and every specimen a different class under dag-core's `createClasses`. The first version padded specimens into a power-of-two box at the low corner, which breaks Oh symmetry: a turned copy of a specimen lands in a different corner, so its class differs. The test now uses R = 12 and 16, centred in a box of 16, so Oh about the box's centre is Oh about the specimen's;
- traits: the group by x, the density by y, the field by z;
- `pickCells`: the first N unique; below the cap, short (more wanted); at the cap, the unique ones repeated in order;
- 3 stores merged equal 1, upright-random and trait;
- the budget's promise (the estimate is above the nodes built, on five lattices from R = 5 to 64), and `maxCube` at the edge;
- the permalink round trip.

`test/attrs.test.js` gains two tests: the colour field (each specimen's voxels read their own-frame gamut colour, the gaps grey), and every word `expandChunk` emits over a turned R = 7 lattice against the dense oracle, at lod 0–2 and meanDepth 0–1.

### Planted bugs

| bug | caught by |
|---|---|
| `splitBlocks`' block edge off by one (`>` for `>=`) | the world; the budget (the estimate fell below) |
| the box corner ignores the gap on x | the world; the colour |
| turns ignored when placing | the world |
| traits: x and z swapped | traits |
| the colour not turned back | the colour |
| `NODES_PER_R2` = 0.2 | the budget |
| the stack smallest first | the stack |
| no repeats at the cap | `pickCells` |
| the world one gap too small | `latticeDesc` |
| the colour box's edge `>` for `>=` | nothing, rightly: colour is sampled at voxel centres, half-integers, which are never on the edge |

## 3. The page

**Supersede, not a scheduler.** You asked whether rebuilding on every change of R or size needs a scheduler. It doesn't: only the last request matters. `loadWorld` now bumps a generation counter and aborts the `AbortController` of the build in flight. `buildScatterInWorkers` takes the signal, races every wait against it, and terminates its workers in `finally`. A superseded build resolves `false`, and `buildWorld` checks the generation again before installing, for the worlds built without workers. This also closes an older race: two scatter builds could overlap, and the slower one installed last.

**Debounce.** The R slider only updates its label while dragging. On release, or when a number changes, a rebuild is scheduled 300 ms later, and a newer change clears the timer.

**The toast** shows the phase and a bar:
- pass A's unique count fills 60%;
- pass B's parts fill to 95%, as each worker's part lands;
- grafting.

It sits at the top centre. The HUD keeps reporting the world on screen, where it used to be replaced by the build's text.

**Controls**: R (slider, 5–64), size (three numbers), gap, turns, axes, and a line with the specimen count, the stack, D and the estimated nodes against the largest cube R allows. They replace "depth" for this world. A first screenshot showed "depth" still there with an empty select: `#ctl label{display:block}` beats the `hidden` attribute, so `#ctl [hidden]{display:none}` was added.

**Default view**: outside the lattice's low corner and above it, looking at its centre, at 1.15 × the diagonal. The lattice can be much smaller than the world's cube (R = 32 at 8³ is 264 voxels in a 512 world), so the view is set from the lattice's extent, not the world's.

### Headless Chrome (SwiftShader), 4 build threads

| lattice | specimens | built | nodes | notes |
|---|---|---|---|---|
| R = 32, 8³ (default) | 512 | 0.6 s | 115.7K (est. 0.21M) | 2,529 blocks |
| R = 5, 32³ | 32,768 | 2.9 s | 198.0K (est. 0.33M) | **30,286 unique, 2,482 cells repeat** (the cap at 131,136 recipes) |
| R = 64, 6³ turned | 216 | 1.8 s | 249.4K (est. 0.35M) | |
| R = 16, 10×12×16 traits | 1,920 | 0.3 s | 92.5K (est. 0.20M) | |

## 4. Browser tests

`streamSelftest` gains a fifth phase. It asks for an R = 64, 4³ lattice and, 150 ms later, for R = 11, 6×5×4, turned. `stream.test.js` requires:
- the first build to resolve `false` (superseded, never installed) and the second `true`;
- the second's voxels and nodes to be exactly Node's `buildLattice` (24,412 and 4,113);
- the build to run in workers, the toast to be gone after;
- every frame to keep the streamer's invariants, and the phase to converge.

First run: all of that held. The scatter phase's pinned count (55,656,241) held too, with `splitBlocks` changed underneath it.
