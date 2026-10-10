# Step 3b: coverage-preserving LOD (Q6)

Step 3 measured what the "any" rule does at coarse lods ([expand-findings.md](expand-findings.md) §4): solid smooth shapes keep their volume within 2–19% at lod 2, but porous specimens bloat 1.2–6.8× and fill in solid. A clipmap's outer rings are all coarse lods, so this has to be settled before the virtualiser (step 4). It's the second of step 3's "Questions this raises", and Q6 in [ifsandwhats.md §11](../ifsandwhats.md).

block-showroom already has an answer for its own tier LOD: `siteTier()` (`src/core/bimoblock-core.js`). It counts the occupied voxels in each macro cell. Then it picks one threshold for the whole specimen, the largest one that still keeps about `1 − (1 − p)³` of the macro cells, where `p` is the specimen's density. `1 − (1 − p)³` is the chance that a ray crossing three fine cells of density `p` hits one. So `siteTier` preserves **opacity along a ray**, not volume.

## Decisions

Each of these is my default. Say if you want one changed.

| # | Decision | Why |
|---|---|---|
| 1 | **A voxel count per DAG node**, `createCounts(store)` in dag-core: a `Float64Array` over ids, filled children-first like `createClasses` | ifsandwhats.md §8.1 / expand-findings §4: "one word per node". Float64 because a rule row at L = 8 has 8^16 = 2^48 voxels under its root, which overflows a uint32 but is exact in a double. Incremental, like `createClasses`: call `update()` after interning more |
| 2 | **`expandChunk` takes `opts.lodRule`**: `'any'` (the default, so step 3's behaviour and tests don't change), `'majority'`, `'volume'` and `'opacity'` (and `'adaptive'`, decision 10) | Four rules span the space. *any* and *majority* are the two per-cell extremes. *volume* and *opacity* need to see more than one cell |
| 3 | ***majority***: keep a coarse cell if at least half its voxels are occupied (`2c ≥ 8^l`) | Per cell, so the decision is local. Among per-cell rules, it minimizes the voxels a coarse cell gets wrong (`min(c, 8^l − c)`). Expected to erase porous content |
| 4 | ***volume*** and ***opacity*** decide **per 8³ brick of coarse cells**: count the brick's voxels, work out how many cells `k` to keep, and keep the `k` with the most voxels | The 8³ brick is the pose brick (Q16), a node at level `lod + 3`. It nests inside a 64³ chunk, so the decision never straddles a chunk and the apron sees exactly what the neighbour draws. And a brick's coarse version is a function of its DAG node only, so it could be cached per node |
| 5 | ***volume***: `k = round(C / 8^l)`, where `C` is the brick's voxel count | The brick keeps its volume to within half a coarse cell |
| 6 | ***opacity***: `k = round(n · (1 − (1 − p)^(2^l)))`, where `n` is the brick's cell count (512) and `p = C / (n · 8^l)` is its density, capped at the brick's occupied cells | `siteTier`'s target, rewritten for binary. A coarse cell is 2^l fine cells deep, not 3. It is also made **local**, with `p` taken from the brick rather than from the whole world, because a streamed world has no meaningful global density. In theory it keeps a thin sheet's coverage (a 1-voxel wall at lod 2 keeps 61 of 64 cells, where *volume* keeps 16 and *majority* keeps 0). On solids it should behave like *any*, since there `k` exceeds the occupied cells |
| 7 | **Ties are broken by a fixed pseudo-random rank of the cell's Morton index inside its brick** (0–511, `TIE_RANK`) | Ties are common: every cell a flat sheet crosses has the same count. Breaking them by Morton order would always drop the brick's high corner, which leaves regular holes. A fixed rank depends only on the position inside the brick, so the choice stays a function of the node |
| 8 | **New measures**, in `experiments/coverage.mjs` → `docs/coverage-results.md`: volume ratio, **voxel error** `(FP + FN) / V` (exact, from the counts), **slab coverage** and records | Volume alone can be gamed: a rule that hits 1.00 can still put the volume in the wrong places. Voxel error catches that. *Slab coverage* asks what a viewer sees: along each axis, cut every column into segments one brick deep (8 coarse cells), and count the segments that hit something, coarse against fine. That is the opacity at the scale where the rule decides. A whole-world silhouette would saturate on most specimens |
| 9 | **The viewer gets a `rule` control** (`?rule=`), and `chunk-shots.mjs` gets shell and gyroid at lod 3 under each rule | The shell and the gyroid were meant as thin sheets, but at R = 256 their walls are 13 voxels thick, so they turned out to behave like solids. The real thin cases are decision 11's |
| 10 | *Added during the work:* **a fifth rule, *adaptive***, and `opts.rayDepth` for opacity's exponent | The first run showed that *volume* and *opacity* are one formula with exponent m = 1 and 2^l. A sweep of m found no single best value (coverage-findings §2). *adaptive* estimates m per brick from the brick's occupied share (coverage-findings §3). `rayDepth` exists so the experiment can sweep m |
| 11 | *Added during the work:* **three adversarial worlds in the experiment only** (a flat 1-voxel sheet, a tilted one, a wire lattice) | *adaptive* assumes correlation is the same along every axis, and these are the cases where it isn't. They're kept out of `shapes.mjs` because the hash-cons results read that file |

## What gets built

1. `dag-core.js`: `createCounts(store)`.
2. `chunk-core.js`: `opts.lodRule` and `opts.counts`, the per-brick selection, and `TIE_RANK`. `expandChunk` also returns `keptVoxels` (true voxels under the kept cells), and with `opts.cells` the kept cells themselves, buried ones included.
3. Tests, all independent of the DAG walk:
   - `dag-core.test.js`: counts equal a dense popcount of every node's block (random, slab, specimens), and for rule rows the census's voxel count at L = 8;
   - `chunk-core.test.js`:
     - each rule at lod 1 and 2 equals `instanceArrays` on a dense downsample. The downsample counts voxels by plain loops, groups cells into bricks by coordinates and applies the rule written out again, on porous, smooth and testbed-row content;
     - across chunk borders (an R=256 world at lod 1 is 2³ chunks);
     - at lod 0 every rule equals *any*;
     - *volume* holds each brick within half a cell.
4. `experiments/coverage.mjs` → `docs/coverage-results.md` (generated), read in `docs/coverage-findings.md`.
5. The viewer's `rule` control, and screenshots.
6. Notes: this plan, `docs/coverage-log.md`, `docs/coverage-findings.md`, and updates to `docs/README.md`, ifsandwhats.md §11 Q6 and CLAUDE.md.
