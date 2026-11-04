# The lattice world: findings

The reading of [lattice3d-results.md](lattice3d-results.md) (Node 22, one thread, idle machine). The plan is [lattice3d-plan.md](lattice3d-plan.md), the story [lattice3d-log.md](lattice3d-log.md). §1–6 are from the first build (2026-11-02, a 2M-node budget and 32³ at most); §7–9 are from 2026-11-03, when the limits went to 128³ ([log](lattice3d-log.md) §5–6). Results §1 still measures at the first budget's cubes, but its node counts are now pruned (§8). §1–6 read the counts before pruning, which are results §1's "nodes" plus "pruned away" (R = 12: 693,462 + 305,190 = 998,652).

## 1. Every R from 5 to 64 works, and the largest lattices build in seconds

At its largest cube the budget allows, every R builds in **5–28 s on one thread** (results §1). That's 32³ = 32,768 specimens at R ≤ 12, down to 10³ = 1,000 at R = 63–64. Over the page's workers that's about a quarter: in headless Chrome with 4 build threads, R = 5 at 32³ was built in 2.9 s, and R = 64 at 6³ (turned) in 1.8 s ([log](lattice3d-log.md) §3). The default, R = 32 at 8³, takes 0.6 s.

**Pass A is most of it** (55–97%): building every recipe and fingerprinting it, the fingerprint costing about as much as the build. Pass B (cutting and interning) is 2–45%, and the graft is under 150 ms everywhere.

## 2. The node budget is conservative; at small R the specimen cap binds first

The estimate (0.4·R² nodes a specimen) is above the real count everywhere, by 1.2× (R = 63) to 5.5× (R = 6). At its largest cube, no lattice reaches even 1.4M real nodes against the 2M budget. The snapshot is 4–56 MB a copy.

- **R ≤ 12: the 32,768-specimen cap binds**, not the nodes. R = 12 at 32³ is 1.0M nodes. R = 6 at 32³ is only **100K nodes**, 3 a specimen.
- **R ≥ 13: the node estimate binds**, and the real count is ~1.0M (half the budget).

So the budget could be loosened: a per-R ratio, or 0.34 (the worst measured, R = 63) instead of 0.4, would allow about 6% more per axis at large R. I've left it at 0.4: the page's memory is five copies of the snapshot, and SwiftShader and phones are the floor. Say if you want the bigger lattices. *(You did: §7.)*

## 3. A power-of-two pitch is worth ~45% of the nodes

The ratio of nodes per specimen to R² isn't smooth in R. It dips wherever the pitch (R + gap) is a power of two, because then every box sits inside exactly one block of B:

| R | gap | pitch | blocks / specimen | nodes / R² |
|---|---|---|---|---|
| 12 | 3 | 15 | 3.73 | 0.212 |
| **13** | **3** | **16** | **1.00** | **0.119** |
| 16 | 4 | 20 | 4.87 | 0.165 |
| **6** | **2** | **8** | **1.00** | **0.085** |
| 7 | 2 | 9 | 3.70 | 0.199 |

When a box is cut across blocks, each piece's nodes are new, and the cut edges recur nowhere else. Aligned, a specimen's DAG is its own DAG, and its sub-cubes line up with every other specimen's, so the hash-consing finds the shared small nodes. This is the "aligned pitch" item the plan parked, answered by accident. A gap control that snaps the pitch to the next power of two would roughly halve a lattice's nodes, at the cost of uneven gaps. Not built; worth a word from you. *(Built: §9.)*

## 4. Uniqueness runs out below R ≈ 10

Distinct specimens among the first k recipes (results §3):

| R | first 4,000 | first 32,000 |
|---|---|---|
| 5 | 2,340 (59%) | 11,734 (37%) |
| 7 | 3,531 (88%) | 22,552 (70%) |
| 9 | 3,869 (97%) | 27,079 (85%) |

At R = 5, 32³ needs 32,768 unique specimens. Pass A reached its cap (131,136 recipes, 11 s) with 30,286 found, and **2,482 cells repeat** (the HUD says so in amber). At R = 6 the same cube needed 70,564 recipes and didn't hit the cap; from R = 7 up, fewer than 1.6 recipes a cell.

Most of the loss is the sampler's, not the box's: at R = 5 a specimen is ~22 voxels, and the `p:` and `t:` fields ignore the seed (the scatter world's fact 3), so recipes with the same traits collapse. A sampler that spread traits deliberately (the trait axes already do) would find more.

## 5. Turns cost 1–2%; trait lattices are cheaper and ~40% faster

Turned against upright (results §2): +1.4% nodes at R = 8, +1.0% at 16, +2.0% at 32, +1.9% at 64. Blocks per specimen are unchanged, since a box's cut doesn't depend on what's in it.

Trait lattices skip the fingerprints, so they build in 0.6× the time. They also have 5–17% fewer nodes: neighbouring cells share their group and density along two axes, so neighbouring specimens are more alike.

## 6. The engine took it unchanged

Nothing in `stream-core`, `chunk-core`, the ray path or the stencil changed. The page's lattice equals Node's voxel for voxel (24,412 voxels, 4,113 nodes), every frame keeps the streamer's invariants, and the scatter world's pinned count still holds with `splitBlocks` changed underneath it. The views in `images/stream-lattice-*.png` converged with the default path tracing most chunks: an 8³ lattice of 15%-full specimens is the sparse, deep content the density rule and the stencil were built for.

## 7. To 128³: the GPU was never the limit

You asked for 128³ because the M2 Max draws more than expected. The drawing was never the constraint: the streamer's cut and cache don't grow with the world, so a 128³ lattice is drawn like an 8³ one. What grows is the DAG, copied into every chunk worker and the main thread (5 copies at 44 bytes a node), and the build, which runs every specimen through block-showroom's generator.

So the size control now goes to 128 an axis, and the budget is **24M estimated nodes**, set so that R = 5 reaches 128³. The largest cube at each R is now 128³ at R = 5, 97³ at 8, 61³ at 16, 38³ at 32 and 24³ at 64 (it was 32³, 32³, 26³, 16³ and 10³). In headless Chrome with 8 build threads (log §6):

| lattice | build | nodes | typed arrays |
|---|---|---|---|
| R = 5, 128³ (2,097,152 specimens) | 20.8 s | 3.0M | 447 MB |
| R = 5, 128³, gap 0, turned | 27.7 s | 4.2M | 674 MB |
| R = 64, 24³ (13,824 specimens) | 80.3 s | 11.6M | 1.3 GB |
| R = 6, 118³, aligned | 7.1 s | 0.33M | 0.2 GB |

The small-R lattices are cheap because **uniqueness runs out**: 2^18 recipes (pass A's new ceiling) hold 46,098 different R = 5 specimens, so 2.05M of the 2.1M cells repeat, as you expected. The ceiling binds further up than I expected: at R = 16, 61³, 61,052 of 226,981 cells repeat (results §4). From about R = 24 the largest cube is small enough to be all different. Pass B reuses pass A's occupancies, and repeats share their nodes. The large-R lattices are expensive because every specimen is new and big: R = 64 at 24³ is the slowest lattice the budget allows, at 80 s.

Four things broke on the way, all fixed and tested (log §5):
- a `Math.max(...)` over 262K picks overflowed the stack;
- pass A's cap would have meant 8M recipes;
- the kept occupancies would have been 1 GB at R = 16;
- the page's heap peaked at 3 GB of block objects.

The old estimate was also wrong for small lattices at R = 5 with gap 0: 10.03 nodes a specimen against 10. It now has a constant for the nodes every lattice shares.

## 8. Most of a small-R store was garbage

Counting the nodes each root reaches showed that `graft` leaves the pieces it unions behind. At R = 5 (pitch 7, blocks of 8, so up to 8 specimens' pieces share a block) that was **54% of the store at gap 2 and 75% at gap 0**, every byte of it copied to every chunk worker. At large R it's under 3%, and with a power-of-two pitch it's none. `prune` (dag-core) now drops it after every lattice build: the 128³ R = 5 lattice went from 8.5M nodes to 3.0M, and the gap-0 turned one from 15.0M to 4.2M (log §6).

A side effect: pruned, the node count is the canonical DAG's, which the voxels decide. It no longer depends on how the build was split into workers and slices, so the selftest's pin (now 3,184 nodes) holds whatever the thread count.

The budget still estimates 0.4·R² a specimen, now far above the pruned counts at small R (3.0–4.2M real against 21M estimated at R = 5, 128³). A per-R estimate would let R = 6–8 reach 128³ too.

## 9. The power-of-two pitch

It needed no new layout (log §5). Raising the gap until R + gap is a power of two puts every box at the same offset in a block of its own, so each specimen is exactly one block. On the page, "pitch: a power of two (gap rounded up)" sets it, and the permalink has an 8th field for it.

Against the pruned worlds the saving is smaller than §3's ~45%, because part of what §3 saw was garbage that pruning now removes anyway (results §5, same R and cube):

| R | cube | pitch → aligned | nodes | saved | build |
|---|---|---|---|---|---|
| 5 | 24³ | 7 → 8 | 41,050 → 30,390 | 26% | 3.50 → 3.43 s |
| 12 | 16³ | 15 → 16 | 96,916 → 79,769 | 18% | 1.23 → 0.99 s |
| 24 | 10³ | 30 → 32 | 131,002 → 111,931 | 15% | 1.71 → 1.36 s |
| 33 | 8³ | 41 → 64 | 143,854 → 130,424 | 9% | 2.93 → 1.98 s |
| 48 | 6³ | 60 → 64 | 136,655 → 130,518 | 4% | 2.41 → 2.20 s |

It saves most at small R, where a specimen is a few blocks' worth of pieces. The build is faster everywhere (there's nothing to union and nothing to prune), and the world is wider, since the gap grows (R = 33's doubles the pitch). The largest R = 6 lattice is aligned by default (pitch 8): 1.6M specimens in 0.33M nodes, 0.2 a specimen.

## 10. A per-R estimate (2026-11-03)

[Log §7](lattice3d-log.md). Two bounds, the smaller taken:
- **per specimen**, `min(0.4, 0.25 + 0.003·R)·R²`, above the worst pruned ratio measured at every R (0.236 at R = 5 to 0.375 at R = 63), and the old 0.4 from R = 50 up;
- **by repeats**, when B divides the pitch: at most 2^18 different specimens (× 24 if turned), each a block of its own, plus the tree above the blocks counted in full.

No lattice gets less room than before, which the test checks for every R. **R = 6–12 aligned, and R = 6 and 13 at their default gap, now reach 128³**; unaligned R = 7 and 8 reach 121³ and 110³. Real builds at those edges are 11–29% of their estimates.

## 11. The scatter world pruned; the graft in a worker (2026-11-03)

[Log §8](lattice3d-log.md). Pruning the scatter world drops 3–4% (1,699,608 → 1,643,104 nodes at D = 12). The page's build now ends in an **assembler** worker: the builders send their parts straight to it, and it merges, grafts and prunes. The main thread gets the pruned keys and reads them through a `storeView`. At R = 5, 128³ the longest frame during the build went from **6.6 s to 1.1 s**, with the same 3,005,679 nodes.

## Open questions

1. ~~Loosen the budget?~~ Done: 24M nodes, 128³ (§7). ~~Should the estimate be per R?~~ Done (§10): a ramp per R, and free repeats when B divides the pitch. No lattice lost room.
2. ~~Snap the pitch to a power of two?~~ Built (§9).
3. ~~At small R, repeats or a smaller lattice?~~ Repeats, as you said.
4. ~~A `?bench` on the lattice?~~ Done 2026-11-03, in Chrome (R = 64, 10³): the rule picks raster, 1.31 ms, which is the best row, and the view's own costs put the threshold at 0.254 against the rule's 0.255 ([path-occupancy.md](path-occupancy.md) §6).
5. ~~Prune the scatter world too?~~ Done (§11): 3–4% of it.
6. ~~The main thread holds still for 6–12 s at R = 5, 128³.~~ Done (§11): the assembler worker grafts and prunes; the longest frame went from 6.6 s to 1.1 s.
7. **Reuse a repeat's block in pass B?** R = 13 at 128³ (newly allowed) spends 6.6 minutes on one thread (~50 s on the page's 8) cutting 1.94M repeated specimens into blocks that hash-consing then finds it already has. In a one-block lattice the repeat's node could be reused, if each worker kept its store across slices and sent only new keys. Worth it, or is a minute's build at the very edge fine? *(Your answer, nodesastuples.md §9: show life rather than speed it up. The toast now moves within each pass and counts the seconds; its longest still stretch at R = 13, 128³ went from 9.1 s to 0.6 s (lattice3d-log.md §9). The build, 31 s in headless Chrome, is unchanged; the reuse stays open.)*
