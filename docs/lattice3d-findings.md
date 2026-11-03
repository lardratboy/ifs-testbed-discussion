# The lattice world: findings

The reading of [lattice3d-results.md](lattice3d-results.md) (generated 2026-11-02, Node 22, one thread, idle machine). The plan is [lattice3d-plan.md](lattice3d-plan.md), the story [lattice3d-log.md](lattice3d-log.md).

## 1. Every R from 5 to 64 works, and the largest lattices build in seconds

At its largest cube the budget allows, every R builds in **5–28 s on one thread** (results §1). That's 32³ = 32,768 specimens at R ≤ 12, down to 10³ = 1,000 at R = 63–64. Over the page's workers that's about a quarter: in headless Chrome with 4 build threads, R = 5 at 32³ was built in 2.9 s, and R = 64 at 6³ (turned) in 1.8 s ([log](lattice3d-log.md) §3). The default, R = 32 at 8³, takes 0.6 s.

**Pass A is most of it** (55–97%): building every recipe and fingerprinting it, the fingerprint costing about as much as the build. Pass B (cutting and interning) is 2–45%, and the graft is under 150 ms everywhere.

## 2. The node budget is conservative; at small R the specimen cap binds first

The estimate (0.4·R² nodes a specimen) is above the real count everywhere, by 1.2× (R = 63) to 5.5× (R = 6). At its largest cube, no lattice reaches even 1.4M real nodes against the 2M budget. The snapshot is 4–56 MB a copy.

- **R ≤ 12: the 32,768-specimen cap binds**, not the nodes. R = 12 at 32³ is 1.0M nodes. R = 6 at 32³ is only **100K nodes**, 3 a specimen.
- **R ≥ 13: the node estimate binds**, and the real count is ~1.0M (half the budget).

So the budget could be loosened: a per-R ratio, or 0.34 (the worst measured, R = 63) instead of 0.4, would allow about 6% more per axis at large R. I've left it at 0.4: the page's memory is five copies of the snapshot, and SwiftShader and phones are the floor. Say if you want the bigger lattices.

## 3. A power-of-two pitch is worth ~45% of the nodes

The ratio of nodes per specimen to R² isn't smooth in R. It dips wherever the pitch (R + gap) is a power of two, because then every box sits inside exactly one block of B:

| R | gap | pitch | blocks / specimen | nodes / R² |
|---|---|---|---|---|
| 12 | 3 | 15 | 3.73 | 0.212 |
| **13** | **3** | **16** | **1.00** | **0.119** |
| 16 | 4 | 20 | 4.87 | 0.165 |
| **6** | **2** | **8** | **1.00** | **0.085** |
| 7 | 2 | 9 | 3.70 | 0.199 |

When a box is cut across blocks, each piece's nodes are new, and the cut edges recur nowhere else. Aligned, a specimen's DAG is its own DAG, and its sub-cubes line up with every other specimen's, so the hash-consing finds the shared small nodes. This is the "aligned pitch" item the plan parked, answered by accident. A gap control that snaps the pitch to the next power of two would roughly halve a lattice's nodes, at the cost of uneven gaps. Not built; worth a word from you.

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

## Open questions

1. **Loosen the budget?** Real nodes are at most 0.67 of it at the largest cubes (§2).
2. **Snap the pitch to a power of two** (§3)? About half the nodes, gaps no longer even.
3. **At small R, repeats or a smaller lattice?** Today the cells past the cap repeat, with a warning. The alternative is to refuse sizes past the unique supply (~11K at R = 5).
4. **A `?bench`** on the default lattice (`?world=lattice:1&bench`) would add the first content with no ground to the path rule's cost model, as the scatter world did.
