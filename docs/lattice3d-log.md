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

## 7. A per-R estimate (2026-11-03)

You said yes to a per-R estimate (nodesastuples.md §8 Q6), "as long as it is easy and doesn't take away from our flexibilities". So the rule I held it to: **no lattice may get less room than the flat 0.4·R² gave**, and every estimate must stay above the real, pruned count.

### What a specimen costs, pruned

Every R in {5, …, 12, 14, 16, 20, 24, 28, 32, 40, 48, 56, 63, 64}, at n = 4, 8, 16 (small R) or 3, 5 (large R), each with the default gap, gap 0, gap 0 turned, turned, and traits: the worst nodes / (N·R²) at each R.

| R | 5 | 6 | 7 | 8 | 12 | 16 | 20 | 24 | 28 | 32 | 40 | 48 | 56 | 63 | 64 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| worst | 0.236 | 0.199 | 0.255 | 0.226 | 0.241 | 0.214 | 0.260 | 0.267 | 0.274 | 0.247 | 0.338 | 0.307 | 0.349 | 0.375 | 0.312 |
| ramp | 0.265 | 0.268 | 0.271 | 0.274 | 0.286 | 0.298 | 0.310 | 0.322 | 0.334 | 0.346 | 0.370 | 0.394 | 0.4 | 0.4 | 0.4 |

The worst is always at the smallest n, where the least is shared; at 128³, R = 5 costs 0.057–0.080. The ramp **`nodesPerR2(R) = min(0.4, 0.25 + 0.003·R)`** is above every one, and it's the old 0.4 from R = 50 up, so large R is exactly where it was.

That alone gains small R about 1.5×. Not enough for 128³ at R = 7–8.

### Repeats are free when B divides the pitch

The bigger gain is structural. When the block side B divides the pitch, every specimen sits at the same offset in a block of its own (x0 mod B = B − R). A specimen placed again in the same turn is then the same block, and hash-consing makes it free. Pass A stops at recipeCap(N) ≤ 2^18 recipes, so such a lattice has at most 2^18 different specimens (× 24 if turned). Bound 2 charges those at the ramp's rate, plus the tree above the blocks in full: every cell from 2B up to the world counted as a node of its own (`upperTree`). The estimate is the smaller of the two bounds.

**Only when B divides the pitch.** With any other pitch, neighbours share blocks, and graft's unions make nodes that belong to one place, which bound 2 doesn't count. (It never gained there anyway: a pitch of 12 against blocks of 8 already has 8 offsets, so 8 × 2^18 = 2M.) A planted bug, bound 2 at every pitch, fails the test.

### What it allows

| R | default | aligned | turned |
|---|---|---|---|
| 5 | 128³ | 128³ | 128³ |
| 6 | 118 → **128³** | 118 → 128³ | 118 → 128³ |
| 7 | 106 → 121³ | 106 → **128³** | 106 → 121³ |
| 8 | 97 → 110³ | 97 → **128³** | 97 → 110³ |
| 12 | 74 → 83³ | 74 → **128³** | 74 → 83³ |
| 13 | 70 → **128³** (pitch 16) | 128³ | 70 → 78³ |
| 16 | 61 → 67³ | 61 → 127³ (D = 12 stops it) | 61 → 67³ |
| 32 | 38 → 40³ | 38 → 40³ | 38 → 40³ |
| 48–64 | unchanged | unchanged | unchanged |

### Real builds at the new edges (Node, one thread)

| lattice | estimate | real, pruned | real / estimate | build | of which pass B |
|---|---|---|---|---|---|
| R = 6, 128³ (pitch 8) | 2,911,067 | 343,025 | 0.12 | 39 s | 14 s |
| R = 8, 128³, aligned (pitch 16) | 7,125,548 | 787,955 | 0.11 | 98 s | 65 s |
| R = 7, 121³ (pitch 9) | 23,590,095 | 6,887,521 | 0.29 | 89 s | 46 s |
| R = 13, 128³ (pitch 16) | 13,185,277 | 2,802,198 | 0.21 | **468 s** | **399 s** |

All are well inside. The one surprise is **R = 13's pass B: 6.6 minutes on one thread** (about 50 s on the page's 8). 1.94M of its 2.1M cells repeat, and each repeat is cut into its block again from scratch: hash-consing makes it free in memory but not in time. In a one-block lattice a repeat could reuse its block's node instead. That needs a worker's store kept across its slices (only new keys sent), which is more than "easy", so it's a question (findings Q7).

### Tests

`lattice-core.test.js`:
- the budget test gains the worst cases above (R = 5 turned at 4³, R = 28 at 4³, R = 63 turned at 3³, R = 6 at 12³);
- **no lattice loses room**: every R from 5 to 64, six variants, five sizes, estimate ≤ the flat one; and R = 6–8 aligned and R = 13 reach 128³;
- **bound 2's premise**, on worlds with repeats built by hand (pass B with our own picks, since a real lattice repeats only past 2^18 recipes): every placement is one block, the same recipe and turn give the same node, and the pruned world is within bound 2 *without* NODES_SHARED. Real against bound: 4,375 / 12,261 (R = 6, 24³, 1,000 recipes), 6,214 / 25,643 (turned, 100 recipes), 5,957 / 19,690 (R = 12, 12³, aligned and turned, 20 recipes);
- and with a pitch of 9 against blocks of 8, specimens straddle, and bound 1 alone applies.

## 8. The scatter world pruned, and the graft off the main thread (2026-11-03)

**The scatter world, pruned** (nodesastuples.md §8 Q7: "keeping things tidy is probably better than ignoring loose data"). Measured first:

| D | nodes | reachable | dropped |
|---|---|---|---|
| 9 | 31,157 | 29,773 | 4.4% |
| 10 | 116,858 | 113,004 | 3.3% |
| 12 | 1,699,608 | 1,643,104 | 3.3% |

Small, as expected: its specimens are R = 64 in blocks of 64, so only the ground's union with each box leaves pieces. `pruneWorld` moved from lattice-core to dag-core (lattice-core re-exports it), so `buildScatter` prunes too; prune itself costs 62 ms at D = 12. `stream.test.js` now pins the page's D = 9 scatter at 29,773 nodes as well as its 55,656,241 voxels.

**The graft off the main thread** (Q8: "workers have shown to improve things"). The page used to merge every worker's part, graft and prune on the main thread. Now one more worker, the **assembler**, does it:
- each builder gets a MessageChannel to the assembler, and its tagged parts (the ground, each pass B slice) go straight down it, never through the main thread;
- the assembler merges them in the fixed order as soon as the next one is in, then grafts and prunes when asked to `finish`;
- it sends back prune's keys (transferred, not copied) and the table. It skips the fresh store: the main thread holds the world as a `storeView` of the keys, which now has `snapshot`, the one thing the streamer needed that a view didn't have.

So the main thread never imports, grafts or prunes; the world's unpruned store lives and dies in the assembler.

**A bug the first version had:** the scatter's ground is sent as soon as it's built, during pass A, and `assemble` only after pass A (it carries the prints). The assembler had nowhere to put the ground, the error handler threw too, and the build sat at "grafting and pruning" for ever. The selftest caught it by timing out. Parts that come early are now held until `assemble`. And a worker that has failed now fails every later ask, so a lost part can't hang a build again.

**Measured** (headless Chrome, R = 32 4³ swapped for R = 5 128³ from the controls, the old world drawing meanwhile; the longest gap between frames during the build):

| | longest frame | next | nodes | graft (where) |
|---|---|---|---|---|
| main | **6,633 ms** | 1,117 ms | 3,005,679 | 6.2 s, main thread |
| this branch | **1,100 ms** | 900 ms | 3,005,679 | 5.3 s, assembler |

The 1.1 s left is what SwiftShader frames cost while 8 workers share the CPU, plus installing the world (counts, snapshot, copies to the chunk workers).

## 9. Signs of life during a build (2026-11-03)

nodesastuples.md §9 Q3 asked whether to reuse a repeat's block in pass B, to cut R = 13's 128³ build. Your answer: "It is taking a noticable amount of time maybe we need a progress spinner or something to show life/occasional progress". So this is about the wait, not the speed: the build is the same build.

**What was wrong with the toast.** It had a bar, but:
- **the bar moved only between asks.** Pass A's first round at 128³ is 2^18 recipes split over 8 workers, one ask each, so the toast sat on "2,097,152 specimens on 8 threads" until every worker had finished. Pass B moved once a 32,768-cell slice, and the workers finish their slices at about the same moment, so it jumped and then sat;
- **the busy bar slid by `margin-left`**, a layout property. It stopped dead whenever the main thread was held (a shape's `fromField`, the counts and snapshot after a build), which is when it was shown;
- after the assembler answered, the main thread's counts and snapshot ran under the last phase's text ("grafting and pruning").

**What changed:**
- **progress from inside a range.** `scatter-worker.js` runs `prints` and `place` in batches of 64 (the core's own loop, a piece at a time, into the same store, so the same blocks in the same order), and between batches posts `{ id, progress }` at most every 150 ms. `scatter-build.js`'s `ask` takes an `onProgress`, and both builds turn the notes into the toast: pass A as "fingerprinting recipes k of n, ~u of N unique" (u guessed from the yield so far, and the bar never moves back), pass B as cells placed. `lattice-core.js` and `scatter-core.js` are untouched;
- **a spinner and the seconds so far** in the toast. Both the spinner and the busy bar animate `transform` only, which the compositor runs on its own thread, so they keep moving while the main thread is held. The seconds count once a second, from `setInterval`, so they stop only when the main thread does;
- **"preparing N nodes for the chunk workers"** for the counts and snapshot, with a frame's wait so it paints. `buildMs` stops before that wait.

**Measured** (headless Chrome, `?world=lattice:1&lattice=13,128,128,128,3,0,random,0`, 8 threads; every change to the toast's text or bar recorded, the seconds not counted):

| | toast updates | longest still | while | build | nodes |
|---|---|---|---|---|---|
| main | 71 | **9.1 s** | "2,097,152 specimens on 8 threads" (pass A's first round) | 30.5 s | 2,802,198 |
| this branch | 1,269 | **0.6 s** | "grafting and pruning" | 31.4 s | 2,802,198 |

The batches cost nothing measurable (30.5 s against 31.4 s is run-to-run noise on this machine), and the world is the same. `stream.test.js` still pins the page's scatter at 55,656,241 voxels and 29,773 nodes, and the lattice at 24,412 and 3,184, through the batched workers.

Reusing a repeat's block (findings Q7) is still open. It would make the build shorter, but nobody asked for that.
