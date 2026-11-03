# The lattice viewer: block-showroom's endless lattice on the engine

*Not to be confused with the **lattice world** ([lattice3d-plan.md](lattice3d-plan.md), built 2026-11-02): a finite 3D grid of specimens, one more world for the stream viewer. It took the name `lattice-core.js`, so the modules this plan proposes would need another name (`endless-core.js`, say).*

*Proposed 2026-10-10, then **parked** the same day: worth doing one day, not now. Nothing is built. The four [questions at the end](#questions-for-you) are still open, and the numbers it cites are from the code as of commit 4f37818.*

block-showroom lays procedural bimoblock specimens on an endless 2D lattice. It builds one specimen per cell and draws each one as a single mesh. This plan rebuilds that lattice **inside this repository, on the engine steps 2–6 made**: the DAG (`dag-core.js`), chunk records (`chunk-core.js`), the streamer (`stream-core.js`), the ray path and the attribute word. block-showroom is used only for **parts and reference**. Its generator is ported into a pure module here, its recipe logic and its rig/floor/inspector ideas are copied, and its own code serves only as the oracle the port is checked against. Nothing here imports `../block-showroom` at run time.

This reopens [ifsandwhats.md](../ifsandwhats.md) §11 Q12 ("is the showroom lattice itself a streaming test case?"). It was answered "differently" in step 4, because big single worlds made better first tests. A lattice tests what those worlds don't:

- a world with **no root**;
- content that **arrives in pieces** and can't be built top-down;
- **many small worlds** sharing one cut.

## The two facts that shape everything

1. **A specimen can only be built whole.** `buildBlock` ([bimoblock-core.js](../../block-showroom/src/core/bimoblock-core.js)) evaluates a field over the specimen's envelope, then keeps the `density · n` highest values (`quickSelect` over the whole envelope). One voxel's occupancy depends on every other voxel's value. So there's no top-down build (`fromField`) and no per-chunk build. A specimen is a dense R³ job: 0.7–2.9 s at R = 256 on this machine ([hashcons-log.md](hashcons-log.md) §3), and up to ~250 MB of scratch arrays at that size. **Every specimen in view has to be built once**, however far away it is. The horizon costs builds, and nothing else in this plan changes that.

2. **`expandChunk` at lod L only needs voxel counts, and only down to level L − 1** (with `meanDepth` = 1), apart from the pose bits. The per-brick rules read the counts of a brick's cells and of the brick. Face masks and aprons read whether a cell is occupied. The buried shortcut and the seam tail read whether a node is full. The colour mean reads counts one level down ([chunk-core.js](../chunk-core.js) `brick`, `cellAttr`, `meanUnder`). So a far block can be drawn exactly from a **small count grid per specimen**, without that specimen's DAG ([the note below](#why-a-count-grid-draws-far-blocks-exactly-decision-7)). The near field needs real DAGs; the far field needs only summaries.

## Decisions

Each of these is my default. Say if you want one changed. The [questions at the end](#questions-for-you) are the ones I can't settle alone.

| # | Decision | Why |
|---|---|---|
| 1 | **Port the generator into `specimen-core.js`**: pure, no imports. It keeps groups and closure, envelopes, fields (legacy and tier), lifts, `tierFolder`, and the occupancy-and-orbit half of `buildBlock`. It **leaves out** `instanceArrays`, `expandInstances`, `meshArrays` and `tierAxisLayout`, because `chunk-core.js` already does that job. `buildSpecimen(recipe, levels)` returns `{ occ, orbit, R, filled }` | The repository must stand alone. The port is checked byte for byte against block-showroom's `buildBlock` when the sibling is present, and against goldens recorded here when it isn't (decision 16). `experiments/showroom-corpus.mjs` switches to the port, so the hash-cons experiment no longer needs the sibling either |
| 2 | **Recipes come from `lattice-core.js`** (pure): `cellRecipe(i, j, lattice)`, ported from `cellParams` in [recipe.js](../../block-showroom/src/lattice/recipe.js). Axis roles, filters, the generation and the density come from an explicit **lattice descriptor** `{ R, levels, gen, axes: { x, y }, filter, density }`, not from module state | The showroom's `cellParams` reads `Axis`, `Filter` and `Mint` from `state.js`. A worker can't share those globals, but it can receive a descriptor, the same way snapshots carry a colour descriptor. Same hashes and trait ranges, so the same address with the same settings gives the same specimen as the showroom |
| 3 | **Binary level stacks only, R ∈ {64, 128, 256}**: radix 2 or 4 per level, any mix whose product is R. That's the corpus stacks `bin6`, `quad3`, `bin7`, `bin8` and `quad4`. **R defaults to 64** until phase 1 measures builds | The DAG is binary (Q5). Below 64, a specimen is smaller than a 64³ chunk, so one near chunk would span several cells and the summary level `k − 5` would go negative. That rules out the showroom's own `tower4` and `n4` (R = 16) unless near chunks learn to span cells (parked). R = 64 is the showroom's `MAX_R` and costs ~4 MB of build scratch. R = 256 costs ~250 MB per worker, which suits the experiments, not four browser workers. The default should come from measured builds per second against the horizon (decision 15), not from me |
| 4 | **No tier gaps.** Cells sit on the uniform voxel grid | Gaps are draw-time layout (`tierAxisLayout`); occupancy never sees them. A uniform grid is what the records, the DAG and the ray march assume. Raster could get gaps back later with a per-level offset in `GLSL_DECODE` (a Morton digit is per level). The ray march couldn't without traversal that knows about gaps. Parked |
| 5 | **Lattice geometry: pitch 2R, specimen in the low corner.** Cell (i, j) is the cube `[2R·u, 2R·u + 2R) × [0, 2R) × [2R·v, …)`, with `u = i + 2^(M−1)` and `v = j + 2^(M−1)`. Its specimen fills the low octant `[0, R)³` of it, standing on the floor y = 0 | With a power-of-two pitch, **a cell is a DAG node one level above its specimen** (one child, octant 0), and a 2^m × 2^m block of cells is a node m levels higher, whose upper-y children are empty. The lattice becomes a quadtree embedded in the octree, so the chunk cut, keys and lods all carry over. The pitch-to-specimen ratio is 2.0; the showroom's `CELL / BLOCK_S` is 2.2 |
| 6 | **"Infinite" means 2^M × 2^M cells, with M = 20** (i, j ∈ [−524,288, 524,288)). The camera clamps at the edge | That's a million cells per axis: at R = 64 it's 2^27 voxels, still exact in f64 and still an int32 voxel coordinate. The showroom is bounded too, by `hash32`'s `| 0`. A torus would remove the edge, but every distance in the cut, the tests and the sims would then have to wrap. Not worth it at this size |
| 7 | **The far field is drawn from count grids.** Each built specimen leaves a **summary**: a 32³ grid of voxel counts at level `s = k − 5` (Uint8 to R = 128, Uint16 at 256; 32–64 KB). A far chunk's job assembles its specimens' grids (downsampled to what its lod needs), turns each cell into a canonical **proxy node** holding the same count, and runs plain `expandChunk` on that proxy DAG | Fact 2. The proxies are hash-consed (at most 8^s + 1 distinct ones per level, shared by every specimen), so the job's store stays small. The lods that need it are exactly the lods far blocks use ([note](#why-a-count-grid-draws-far-blocks-exactly-decision-7)). **Far records carry pose 0**, since a proxy keeps counts, not structure |
| 8 | **Two scales of chunk.** *Near:* a cell is always split into its specimen's own chunk tree (lod 0 … k − 6), each chunk expanded from the real DAG. *Far:* a block of 2^m × 2^m cells, m ≥ 1, is one 64³ chunk at lod k − 5 + m, expanded from summaries. A cell node (m = 0) is never drawn itself | The cell node's lod is below what the summary supports (L ≥ s + 1 = k − 4), and splitting it costs nothing, since it has one child. Near chunks are what the showroom shows up close; far blocks are what it can't show: hundreds of specimens in a few dozen draws |
| 9 | **Generalise `stream-core`'s world to a forest with hooks**: `roots(eye)`, `childrenOf(c)` and `nodeAt(lod, x, y, z)` (the open-side and full tests). Keep the optional pinned root. Today's single-DAG world becomes one implementation of the hooks, and **its tests must pass unchanged**. The lattice world is the second implementation | The cut, the cover, job order, admission and eviction stay the tested code. Only where children come from changes. The coupling is small: `world.store.child`, `world.root`, `world.top` and `chunkNode` in the open-side test |
| 10 | **The lattice world's tree is virtual above the cell and arrives in pieces below it.** Its roots are the top blocks that meet the horizon disc. A block's children are computed from (m, bi, bj) and never interned. A cell's children come from its summary: non-empty chunks, and which ones are full. A cell **without** a summary is a leaf that wants a build. Nodes wholly beyond the horizon aren't wanted at all | This is the new decision the streamer makes: content it doesn't have yet is a demand, not an empty region. The main thread keeps **summaries only**, never a specimen's DAG |
| 11 | **Distance is measured to a chunk's content slab** (y ∈ [0, R)), not its cube | A block's cube is as tall as it is wide, and almost all of it is empty sky. Measured to the cube, an eye 10R above the floor would sit "inside" every big block and split them all |
| 12 | **No pinned root. Holes are allowed only where nothing resident could cover** | An infinite world has no top chunk to fall back on. After a teleport, specimens appear as they're built, like the showroom. The floor tile under a pending cell is marked. The invariant becomes: never a hole where a resident chunk could cover, and none at all once converged. Step 4's tiny-cache test still applies to everything already built |
| 13 | **Three job kinds** on the existing pool: `summary(i, j)` builds a specimen and returns its summary. `chunk(i, j, lod, x, y, z)` expands a near chunk. `far(lod, x, y, z, grids)` expands a block. Workers keep a small **LRU of built specimens** (DAG, counts, classes), and the pool prefers the worker that last built a cell (affinity). A far job is admitted only when every one of its specimens has a summary | A near chunk needs the real DAG, which only exists after a build. Rebuilding per chunk is exact but wasteful at R ≥ 128. Affinity is purely an optimisation: any worker can rebuild exactly, because an address fully determines its content. The ordering falls out of `dist / size`: summaries are wanted before the far jobs that read them |
| 14 | **A new budget: `SUMMARY_BYTES`** (default 64 MB, ~2,000 specimens at R ≤ 128), LRU, never evicting a summary that a wanted cell or an un-admitted far job needs | Summaries are what keeps a revisited region from paying its builds twice. They're 32–64 KB each, so the cache can hold ten times what's drawn |
| 15 | **The horizon is a radius in cells** (`horizon`, default 24), with `maxChunks` still capping the cut | Fact 1 makes the horizon a build budget: about π·H² specimens to fill from cold, and a strip of about 2H+1 new ones per cell walked. Phase 1's builds per second turn that into a walking speed. That trade (R against horizon against speed) is Q2's "what massive means" for this content |
| 16 | **Oracles stay independent of the port.** `specimen-core` is checked against the sibling's `buildBlock` (occupancy and orbit, byte for byte) over every group, archetype, field and lift, with and without `tierSymmetry`, on radix-2 and radix-4 stacks. Goldens (FNV hashes) recorded here let the test run without the sibling. `cellRecipe` is checked against the sibling's own `recipe.js`, loaded in Node through a loader hook that resolves `'three'` to a stub | A port checked against itself proves nothing. The loader hook avoids a hand copy of `cellParams` (what [showroom-corpus.mjs](../experiments/showroom-corpus.mjs) does today), which could drift without anyone noticing |
| 17 | **Colour: a `{ kind: 'lattice', lattice }` descriptor** in `colours.js`. It resolves to a field over global voxels: find the cell, take its recipe (cached), then the showroom's gamut colour (local position + 0.5) or its orbit hue (`orbitColor` of the fold element that wins at that voxel). The orbit index is computed from position and group, not stored | Step 6's rule: colour fields are named, not shipped. The orbit index is a pure function of position, group and tier folder, so it's a field like any other. The oracle is `buildBlock`'s `orbit` array on every occupied voxel |
| 18 | **The page is `lattice-viewer.html`**, raw WebGL2 like `stream-viewer.html`. Parts taken from the showroom: the floor-plane rig (rewritten without three.js), the floor shader (ported to raw GLSL, evaluated in cell-relative coordinates), the `#i,j,height,gen` permalink, the axis-role and generation controls, and an inspector showing the recipe of the cell under the cursor. Raster first; the ray path for far blocks in phase 8. `latticeSelftest()` and `invariants()` as in the stream viewer | At 2^27 voxels, f32 world positions are meaningless, so chunk origins and the floor are camera- or cell-relative, as in step 4's decision 15. Marks, OBJ export and the district pin are left out of the first version |

### Why a count grid draws far blocks exactly (decision 7)

Take a specimen of side R = 2^k and its true DAG T. Pick a level s, and build a DAG P from T by replacing every node at level s with a proxy node `π(c)`: a canonical subtree holding the same number of voxels c (say, the first c voxels in Morton order). Then:

- **Counts agree at every level ≥ s.** A node's count is the sum of its children's. The proxies match at level s, so every ancestor matches too.
- **`expandChunk` at lod L reads only counts at levels ≥ L − 1.** It reads:
  - a cell's count (level L) and its brick's count (level L + 3), for the rule (`keepCount`, the `TIE_RANK` tie-break);
  - whether a cell is occupied (count > 0), for face masks and aprons;
  - whether a node is full (count = 8^level), for the buried shortcut and the seam tail;
  - for colour, `meanUnder` down to level L − `meanDepth`: each node's count times the field at its centre.

  With `meanDepth` = 1, all of these are at levels ≥ L − 1. So **for L ≥ s + 1, P and T give the same records and the same attribute words.**
- **Except the pose bits.** A record's pose is the class pose of its 8³ brick (`createClasses`). That depends on the brick's structure, which the proxy doesn't keep. Far records carry pose 0.
- **The far lods are exactly the valid ones.** Take s = k − 5. A block of 2^m × 2^m cells is a node at level k + 1 + m, so as a 64³ chunk its lod is L = k − 5 + m. For m ≥ 1, that gives L ≥ k − 4 = s + 1. A cell (m = 0) would be L = k − 5 = s, one level short, which is why decision 8 always splits it.
- **Summaries are 32³ at every R.** A level-(k − 5) grid has 2^5 = 32 cells a side. Each entry is at most 8^(k−5): 8 at R = 64, 64 at R = 128 (both Uint8) and 512 at R = 256 (Uint16).
- **A block at lod L needs each specimen's grid only down to level L − 1**, so its job input shrinks as m grows: 4^m · (2^(6−m))³ = 2^(18−m) entries per block. That's 128K at m = 1 and 8K at m = 5.

If `meanDepth` is ever raised to 2, s drops to k − 6 and summaries grow 8× (64³). The proxy property is the first thing the tests prove (decision 16's partner below). If some read turns out to look deeper than this list, the summary level drops and the sizes above change. Nothing else does.

### Why lattice chunks need no seams across cells

A specimen fills the low octant of its cell, so across any cell boundary, one side is a specimen face and the other side is the neighbour's empty gap (at least R wide). So **an open side never crosses a cell boundary**. Far block chunks have no open sides at all, and near chunks only have the internal seams step 4 already handles, within a specimen. This also means the 2:1 lod balance the seam argument relies on ([stream-plan.md](stream-plan.md), the decision 11 note) only matters inside a specimen. Across the lattice, a far block can sit next to a near cell several lods finer without cracking.

## What gets built

1. `specimen-core.js` (new, pure, no imports): the generator, ported. `buildSpecimen`, `GROUPS`, `ARCH_NAMES`, `FIELD_NAMES`, `LIFT_NAMES`, `orbitAt`, `orbitColor`.
2. `lattice-core.js` (new, pure; imports `dag-core.js` and `specimen-core.js`):
   - the descriptor;
   - `cellRecipe`;
   - geometry (cell ↔ voxel ↔ chunk);
   - `summaryOf(occ, R)` (the 32³ count grid);
   - `downsampleGrid`;
   - `proxyStore(grids, block)` (the far job's DAG);
   - `cellChildren(summary, lod, x, y, z)` (emptiness and fullness for the cut).
3. `stream-core.js`:
   - the world hooks (decision 9), with `createWorld(store, root, D)` as the single-root implementation;
   - `createLatticeWorld(lattice, summaries, horizon)`;
   - slab distance (decision 11);
   - no pinned root (decision 12);
   - job kinds and the far-job admission rule (decision 13);
   - `SUMMARY_BYTES` (decision 14).

   It stays pure.
4. `lattice-worker.js` (new): the three job kinds over `createJobRunner`, plus the worker-side specimen LRU.
5. `stream-pool.js`: job kinds, and an affinity hint (the pool's only new behaviour; the streamer decides nothing about it).
6. `colours.js`: the `'lattice'` kind.
7. `lattice-viewer.html` (new): the rig, the floor, the HUD and inspector, the permalink, the controls, `invariants()` and `latticeSelftest()`.
8. Tests:
   - `test/specimen-core.test.js`: the port against the sibling's `buildBlock` (skips without it) and against the goldens (always runs); `orbitAt` against `buildBlock`'s orbit on every occupied voxel;
   - `test/lattice-core.test.js`:
     - `cellRecipe` against the sibling's `recipe.js` through the loader hook, across axis roles, filters and generations;
     - **the proxy property**, twice:
       - on random and slab occupancy at every s (no specimens, so it's quick and independent of the port);
       - on 2×2 and 4×4 specimen blocks at R = 64, and 2×2 at R = 128: build the true composite DAG eagerly, and require `expandChunk` on the proxy DAG to equal it record for record (pose bits masked) and word for word, for every lod ≥ s + 1, under *any* and *adaptive*;
     - plus a mutant that reads one level deeper (`meanDepth` = 2), which must fail;
   - `test/stream-core.test.js`:
     - every existing test, unchanged, on the hook-based world;
     - the lattice cut against a brute force over every block and chunk within the horizon (partition of the disc, slab distance, the cap);
     - simulated walks and teleports with simulated build and expand times (`cost: TEST_COST`, never measured), and `frameChecker` extended with: no hole that a resident chunk could cover, no far job before its summaries, no summary evicted while needed, convergence when the camera stops;
   - `test/browser/lattice.test.js`: `latticeSelftest()` with real workers, a scripted walk and a teleport, every frame held to `invariants()`, and a decode check that far records (pose 0) draw like near ones.
9. `experiments/lattice.mjs` → `docs/lattice-results.md` and `docs/data/lattice.json`:
   - build time and scratch memory per R and stack, per field;
   - summary sizes;
   - bytes and draws per view, near against far;
   - simulated time to fill after a teleport, and the fastest walk with no holes, per R and horizon.

   It measures job times, so **run it on an idle machine**.
10. Notes: this plan, `docs/lattice-log.md`, `docs/lattice-findings.md`, and updates to `docs/README.md`, CLAUDE.md, and [ifsandwhats.md](../ifsandwhats.md) (§8.5 as a new step, §11 Q12 reopened).

## Phases

Each phase ends green and visible, in this order:

1. **The port.** `specimen-core.js`, the oracle, the goldens, and build times per R. *This sets decision 3's default and decision 15's horizon, so it goes first.*
2. **Lattice core.** The descriptor, recipes with the loader-hook oracle, geometry, summaries, the proxy store, and the proxy property test.
3. **The forest streamer.** The hooks with every old test green, then the lattice world, slab distance, job kinds, `SUMMARY_BYTES` and the sims.
4. **Threads.** `lattice-worker.js`, job kinds and affinity in the pool.
5. **The page, raster only.** Floor, rig, HUD, inspector, permalink, controls, invariants and the browser test.
6. **Colour.** The `'lattice'` descriptor (gamut and orbit) and its oracle.
7. **Measure** (`experiments/lattice.mjs`) and write the findings.
8. **The ray path for far blocks.** Watch for this trap: brick dedup is keyed by DAG node id, and ids from different stores collide (each far job and each specimen has its own store). The key has to become (store, id) or a content hash before two jobs' pages share an atlas.

## Parked

- **Tier gaps** on the raster path (decision 4).
- **Non-binary presets** (`tower3`, `hetero`, `n5`, `classic`), and **specimens below R = 64** (`tower4`, `n4`), which need near chunks that span several cells.
- **Marks, OBJ export, the district pin.**
- **Summaries kept across sessions** (IndexedDB) so a revisited region costs no builds at all. Browser storage can vanish, so this would be a cache, never the source.
- **A far field without builds**: an approximate count grid from the recipe alone (envelope × density). Not exact, so it would need its own oracle and a decision that inexact far content is acceptable.
- **Shared instance buffers / multi-draw**, if draws (one per chunk, up to `maxChunks`) turn out to be the limit.

## Questions for you

1. **Is losing tier gaps acceptable?** They're the showroom's most visible feature (decision 4).
2. **Is binary-only, R ≥ 64 acceptable?** That rules out the radix-3, radix-5 and radix-9 presets, and the showroom's small binary ones (R = 16) (decision 3).
3. **How far and how fast?** A horizon in cells and a walking speed, or a frame and memory budget, set the default R. Phase 1's build times turn them into numbers (decisions 3, 15; Q2).
4. **Is pose 0 acceptable in the far field?** Colour-by-pose would show nothing past the near ring. Carrying real poses means shipping per-brick class poses in the summary for blocks with m ≤ 2 (where a brick still lies inside one specimen); past that, a pose has no meaning anyway (decision 7).
