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

## 5. To 128³ (2026-11-03)

You asked: "GPUs just keep surprising, my M2 Max is 3 or 4 generations behind, so maybe we should allow up to 128³". You also said yes to the power-of-two pitch, that repeats at small R are expected, and that you'd run `?bench` yourself.

**The GPU isn't what limits a lattice; memory and build time are.** The streamer draws a 128³ lattice the way it draws an 8³ one: the cut and the cache don't grow with the world. What grows is the DAG. Every chunk worker gets a copy of the snapshot (44 bytes a node), and there are min(4, cores − 1) of them plus the main thread's store, so a node costs about 5 × 44 bytes. And the build runs every specimen through block-showroom's generator.

### What one thread does with 2M specimens

Trait lattices (every cell built; no pass A), default gap, one thread, Node 22:

| R | cube | nodes | nodes / specimen | blocks | pass B | resident |
|---|---|---|---|---|---|---|
| 5 | 64³ | 802,484 | 3.06 | 596,877 | 21.4 s | 337 MB |
| 6 | 64³ | 271,044 | 1.03 | 262,144 | 22.0 s | 381 MB |
| 8 | 64³ | 1,639,882 | 6.26 | 1,073,313 | 29.1 s | 569 MB |
| 16 | 32³ | 1,180,712 | 36.0 | 153,051 | 12.4 s | 419 MB |
| 16, gap 16 (pitch 32) | 32³ | 911,334 | 27.8 | 32,768 | 10.4 s | 428 MB |
| **5** | **128³** | **4,565,583** | **2.18** | 4,821,263 | 184 s | 1.9 GB |
| **6** | **128³** | **1,154,759** | **0.55** | 2,097,152 | 185 s | 1.8 GB |

The time is linear in specimens (84 µs each at R = 5), and the nodes a specimen fall as the lattice grows, because more of the small nodes are shared. At R = 6 the default pitch is 8 = B, so every specimen is one block and costs about half a node.

### What broke

- **`Math.max(...picked)`** in `pickStats` overflowed the stack at 262K cells (64³), and `prints.push(...range)` would have overflowed in pass A. They're now loops, and a test runs `pickStats` on 128³ picks.
- **Pass A's cap**, 4N + 64, would be 8.4M recipes at 128³: 45 minutes on one thread at R = 5, where 262K recipes hold only 46K different specimens. It's now `min(4N + 64, 2^18)`. Every lattice up to 40³ is under 2^18 already, so those build as they did. I expected 2^18 to be enough for R = 16's largest cube (227K cells) to be all different. It isn't: the full run found 165,929 different specimens, and 61,052 cells repeat ([results](lattice3d-results.md) §4). The yield at R = 16 falls below 1 in 2 by then.
- **The kept occupancies.** Pass A keeps every occupancy it builds, so pass B needn't build it again. At R = 16 and 2^18 recipes that would be 1 GB. A worker now keeps at most 2^26 voxels' worth (`KEEP_VOXELS`), and pass B builds the rest again.

### The estimate

The first try was to lower the estimate at small R, with 0.06·R³ nodes a specimen (7.5 at R = 5), so R = 5 could reach 128³ under a 16M budget. It held at the default gap but not at gap 0:

| R | gap | turned | cube | nodes / specimen | 0.4·R² |
|---|---|---|---|---|---|
| 5 | 2 | | 8³ | 7.43 | 10 |
| 5 | 0 | | 8³ | **10.03** | 10 |
| 5 | 0 | yes | 16³ | 9.19 | 10 |
| 5 | 0 | yes | 32³ | 8.83 | 10 |
| 5 | 0 | yes | 64³ | 8.08 | 10 |
| 5 | 0 | yes | 128³ | 7.14 | 10 |
| 5 | 2 | | 96³ | 4.50 | 10 |
| 6 | 0 | | 8³ | 11.11 | 14.4 |
| 6 | 0 | yes | 107³ | 8.33 | 14.4 |

**The old estimate was wrong too, at R = 5, gap 0, 8³**: 10.03 nodes a specimen against 0.4·R² = 10. No test had that case. A small lattice pays once for what every lattice shares (the 255 level-1 nodes, the common 4³ patterns), and has few specimens to spread it over. So the estimate is now 0.4·R² a specimen **plus `NODES_SHARED` = 65,536**. The budget test has those gap-0 cases.

**The budget is 24M estimated nodes**, so that R = 5 reaches 128³ (21.0M estimated). The real counts at the largest cubes are 4.6M (R = 5, gap 2), 15.0M (R = 5, gap 0, turned) and 11.7M (R = 64, 24³). The largest cube is now 128³ at R = 5, 118³ at 6, 97³ at 8, 74³ at 12, 61³ at 16, 38³ at 32 and 24³ at 63–64.

The world's depth stops at **D = 12** (4,096 voxels across), the deepest world the viewer has been tested with. At n = 128 that's a pitch of 31 at most: R = 5 with gap 64 is refused for that, not for its nodes.

### The page

The first 128³ build in headless Chrome (R = 5, gap 2) worked: **21.8 s on 8 threads, 8.49M nodes**. But Chrome reported 3.0 GB of JS heap, against a V8 heap that stops near 4 GB. After a forced GC it was 263 MB, plus 1.2 GB of typed arrays (the store, the snapshot and the table). So most of the 3 GB was garbage. The likely culprits are about 5.4M block objects held until every worker's part had landed, a copy of each made by `mergePart`, and 2M job objects. (`usedJSHeapSize` doesn't say which, and it seems to count typed arrays not yet collected too: the pruned R = 64 world below shows 3.2 GB with 3 MB of V8 objects after GC.) Three changes:

- **Pass B in slices** of 32,768 cells, so the toast counts "placed 1,015,808 of 2,097,152" instead of sitting at "placing" for a minute;
- **each slice merged as it lands**, in a fixed order (round r of every worker, then round r + 1);
- **`mergePart` remaps the block ids in place**, and each slice's job objects are made only when it's sent (`cellJobs`).

The merge order mattered for the node count, though not the voxels. `graft` unions every block that lands on one block position in list order, and the intermediate unions are interned too, so a different order leaves different unreachable nodes in the store. At 128³ the page's count, 8,499,070, differed from the first run's 8,494,231 for this reason. Those unreachable nodes turned out to be most of the store at small R. §6 removes them, and with them the dependence on order.

After the changes, sampled once a second during the build:

| lattice | build (8 threads) | nodes | peak JS heap | after GC |
|---|---|---|---|---|
| R = 5, 128³, gap 2 | 18.7 s | 8,499,070 | 2.2 GB | 263 MB + 1.2 GB arrays |
| R = 5, 128³, gap 0, turned | 27.3 s | 15,025,736 | 2.4 GB | 444 MB + 1.5 GB arrays |
| R = 64, 24³ | 76.4 s | 11,724,483 | 2.0 GB | 4 MB + 1.3 GB arrays |
| R = 6, 118³, aligned | 7.1 s | 325,691 | 1.3 GB | 135 MB + 0.2 GB arrays |

46,098 of the R = 5 lattice's 2,097,152 cells are different specimens; the rest repeat, as you expected. The build pool is now up to 8 threads (`min(8, cores − 1)`; the chunk workers stay at 4), since it's short-lived.

### align

**The power-of-two pitch needs no new layout.** Raise the gap until R + gap is a power of two. Every box then starts at (pitch − R) mod B = B − R inside its block and ends at the block's edge, so each specimen is exactly one block. The lattice already puts box i at gap + i·pitch. So `align` is a flag that rounds the gap up in `latticeDesc`:
- it is idempotent, so a permalink holding the rounded gap reads back the same;
- the permalink has an 8th field (`…,axes,align`), and 7-field links read as align 0;
- the gap may now reach 128, since an aligned gap at R = 60 can be 68.

The test checks, at six R:
- the pitch is a power of two;
- the gap is the least that makes it;
- the build has exactly one block a specimen.

On the page, align is a "pitch" control: "R + gap" or "a power of two (gap rounded up)". The budget line says "(one block each)" whenever the pitch is a power of two, with align or by luck.

## 6. Pruning: most of a small-R store was unreachable

While writing [nodesastuples.md](nodesastuples.md) I counted the nodes each lattice's root reaches, against the store's size:

| lattice | store | reachable | unreachable |
|---|---|---|---|
| R = 32, 8³ (the default) | 115,664 | 112,608 | 2.6% |
| R = 64, 4³ | 73,537 | 73,127 | 0.6% |
| R = 5, 32³ | 197,937 | 91,027 | **54.0%** |
| R = 5, 32³, gap 0 | 286,912 | 71,369 | **75.1%** |
| R = 6, 32³ (pitch 8) | 100,340 | 100,340 | 0 |

The unreachable nodes are pieces. At R = 5 the pitch is 7 and a block is 8, so up to 8 specimens' pieces land in one block. `splitBlocks` interns each piece as a block of its own, and `graft` unions them into the node that is really there, so each piece's top nodes (and any sub-nodes the union doesn't reuse) are left behind. With a power-of-two pitch every specimen is one whole block and nothing is unioned, hence 0.

That memory was paid five times over (every chunk worker gets the store), and it was what the budget counted. **`prune(keys, roots)`** (dag-core) keeps the nodes the roots reach, in order, renumbered from 2. Ids are children-first, so one sweep down the ids finds them all, with no stack: when a node is reached, every node that could keep it has already been seen. The result is children-first too, so a fresh store takes it with `importKeys` and the ids come out as prune numbered them. `pruneWorld` (lattice-core) does that after the graft, in Node and in the page.

The test (`dag-core.test.js`) checks prune against a plain depth-first walk from the roots:
- the same nodes are kept, in the same order;
- the voxels under each root are unchanged;
- the result is children-first;
- a fresh store hands the ids back unchanged.

It runs on a graft with blocks meeting at one position plus a specimen no root reaches. Three planted bugs (sweeping up the ids instead of down, FULL not mapped, the 8th child skipped) all fail it.

**Pruned, the node count no longer depends on how the build was split.** The reachable nodes are the world's canonical DAG, decided by its voxels alone. The selftest's lattice (`11,6,5,4,3,1,random`) is pinned at 3,184 nodes now (929 pruned), and Node and the page agree at any size.

The page again (headless Chrome, 8 threads):

| lattice | nodes before → after | typed arrays after GC | graft + prune | build |
|---|---|---|---|---|
| R = 5, 128³, gap 2 | 8,499,070 → **3,005,679** | 1,206 → 447 MB | 6.3 s | 20.8 s |
| R = 5, 128³, gap 0, turned | 15,025,736 → **4,211,749** | 1,480 → 674 MB | 12.3 s | 27.7 s |
| R = 64, 24³ | 11,724,483 → 11,641,285 | 1,294 → 1,290 MB | 4.1 s | 80.3 s |

The graft and the prune run on the main thread, so the old world stops drawing for those seconds at 128³ (the toast says "grafting"). The prune's part is the store's snapshot and the fresh store's interning.

The budget still counts 0.4·R² a specimen. Pruned, the real counts at small R are now far below it (R = 5 at 128³: 3.0–4.2M real against 21M estimated). A per-R estimate could let R = 6–8 reach 128³ too. I've left the estimate alone: it errs high everywhere, which is its promise.

The scatter world builds the same way (its boxes cross blocks of 64, and its ground is unioned in), so it may hold unreachable nodes too. It isn't pruned yet: its pinned counts would change, and it wasn't asked for.
