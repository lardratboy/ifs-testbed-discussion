# The lattice world: block-showroom specimens on a 3D grid

*Asked for 2026-11-02 ("a 3d lattice of specimen, user selectable R from 5 to 64, the lattice dim a setting as well"). Discussed the same day, and you took every default below ("your defaults"). You also asked that changing R or the size rebuild the world, and whether that needs a scheduler and a progress display: decisions 9 and 10. **Built 2026-11-02**: the story is in [lattice3d-log.md](lattice3d-log.md), the readings in [lattice3d-findings.md](lattice3d-findings.md). **Grown 2026-11-03**: you asked for 128³ and the power-of-two pitch (decisions 4, 5, 12 and 13 changed or added; [log](lattice3d-log.md) §5–6).*

**What this is.** A finite 3D grid of specimens, nx × ny × nz of them, each in an R³ box, R anywhere from 5 to 64. Everything is grafted into one DAG and streamed by the stream viewer as one more world, "specimen lattice".

**What it isn't.** It's not the parked [lattice viewer](lattice-plan.md). That one is block-showroom's *endless 2D* lattice, which has no root, needs a forest streamer, and builds in pieces. This one is the [scatter world](scatter-plan.md) with a different layout: finite, built once, one (store, root, D). So `stream-core`, `chunk-core`, the ray path, the stencil and colour all run on it unchanged. The name `lattice-core.js` is now this world's; if the endless lattice is ever picked up, its modules need another name.

## The facts that shape it

Measured before the build (Node 22, recipes 0–299 per R, prime-factor stacks, a throwaway script):

| R | stack | build | distinct of 300 | nodes per specimen (alone) |
|---|---|---|---|---|
| 5 | 5 | 0.13 ms | 246 | 9 |
| 8 | 2·2·2 | 0.12 ms | 295 | 26 |
| 16 | 2⁴ | 0.27 ms | 300 | 106 |
| 27 | 3·3·3 | 0.95 ms | 300 | 313 |
| 37 | 37 | 2.1 ms | 300 | 493 |
| 64 | 2⁶ | 11.8 ms | 300 | 1,437 |

1. **R needn't be a power of two.** The generator takes any stack of radices whose product is R. The DAG doesn't mind either: a specimen sits in an R³ box at some offset, cut into blocks of the next power of two up, B. The scatter world already places boxes off the DAG's grid.
2. **The world's size is set by nodes, at about 0.35·R² a specimen** (a specimen's surface). Every chunk worker gets a copy of the world, so the budget is the scatter world's: about 2M nodes, ~80 MB a copy.
3. **Uniqueness runs thin at small R.** At R = 5, 8,000 recipes hold 4,100 different specimens (up to rotation and mirror), and the yield keeps falling. A 32³ lattice at R = 5 can't be all unique.

## Decisions

| # | Decision | Why |
|---|---|---|
| 1 | **The stack is R's prime factors, largest outermost**: 12 → 3·2·2, 27 → 3·3·3, 64 → 2⁶ (`stackOf`) | For an ordinary recipe the stack only matters through R (foldedAxis is linear in u). Only the six `t:` fields and `tierSymmetry` read the digits. A prime R is one level, so a `t:` field has no tiers to work with: block-showroom's `classic` (R = 9, one level) does the same |
| 2 | **Two axis modes.** `random` (the default): recipe n of the corpus sampler, and cell c gets the c-th whose Oh fingerprint is new, as in the scatter world. `traits`: x is the symmetry group (10), y the density (12 steps), z the field (16), each wrapping, with archetype, lift and seed hashed per cell. Trait cells aren't fingerprinted | Random is the "all different" lattice. Traits is block-showroom's axis roles in 3D: fly along an axis and one trait changes |
| 3 | **Upright by default; turns optional** (`rotate`: one of the 24 proper rotations per cell, hashed) | A lattice reads like the showroom's when every specimen stands the same way up. The scatter world's turns are a toggle away |
| 4 | **Size nx × ny × nz, each 1–128** (64 until 2026-11-03), and a **gap** between boxes (default R/4, at least 2; 0 allowed; at most 128). Box (i, j, k) starts at gap + (i, j, k)·(R + gap), so the world starts and ends with a gap. D is the smallest that holds it (at least 6, one chunk) | Separate axes make slabs and rods possible as well as cubes |
| 5 | **A budget**: at most 24M estimated nodes (0.4·R² a specimen + 65,536 shared) and D ≤ 12. It was 2M nodes and 32,768 specimens until 2026-11-03, when you asked for 128³. The page refuses anything over it. A new R that breaks it clamps each axis to the largest cube that fits (`maxCube`) | Fact 2. The estimate errs high, and the test holds it above the real count. 24M lets R = 5 reach 128³ |
| 6 | **Repeats past a cap.** Pass A stops at 4N + 64 recipes, and at 2^18 at most (since 2026-11-03). If fewer than N unique specimens turned up by then, the remaining cells repeat the unique ones in order, and the HUD says how many | Fact 3. Searching on would cost unbounded builds for diminishing yield |
| 7 | **The scatter world's machinery, reused**: `rotateOcc`, `fingerprint`, `pickUnique`, `assignCells`, and `splitBlocks` with a block side B ≥ R (a new parameter; the scatter world passes B = R and is unchanged). The page builds in `scatter-worker.js`, which dispatches on `desc.kind` | One build path, already tested. The scatter world's pinned voxel count (55,656,241) guards the change |
| 8 | **Colour: block-showroom's gamut colour** in each specimen's own frame (`{ kind: 'lattice', … }` in `colours.js`); grey between boxes, which only a coarse mean can sample | The scatter world's colour, without the ground |
| 9 | **Rebuilds supersede, they don't queue.** Each load bumps a generation counter and aborts the build in flight (an `AbortSignal` into `scatter-build.js`, which terminates its workers). A superseded build resolves `false` and never installs. The R slider rebuilds on release, a number on change, after a 300 ms pause | Your question: no scheduler needed. "The last one asked for wins" is the whole policy. This also fixes an older race: two scatter builds could overlap, and the slower one installed last |
| 10 | **A progress toast**: the build's phase and a bar (pass A's unique count, then pass B's parts), while the old world keeps drawing and the HUD keeps reporting it | The HUD used to be replaced by the build's text. With live rebuilds, the old world's numbers stay useful |
| 11 | **No poses** (no `createClasses`), as in the scatter world | 2M nodes would hold the main thread for seconds, and poses only feed the pose colour mode |
| 12 | **`align`** (2026-11-03): the gap rounded up so the pitch is a power of two, which puts every specimen in one block. A flag on the descriptor, the 8th permalink field, and the viewer's "pitch" control | Findings §3 found ~45% fewer nodes where the pitch happened to be a power of two. It needs no new layout, only the gap |
| 13 | **The world is pruned** (2026-11-03): after the graft, only the nodes the root reaches are kept (dag-core's `prune`) | `graft` left the pieces it unioned behind: 54–75% of the store at R = 5, copied to every chunk worker |

## What gets built

1. `lattice-core.js` (pure; imports `dag-core`, `specimen-core`, `scatter-core`):
   - `latticeDesc`, `stackOf`, the layout;
   - `recipeOf` (both modes), and passes A and B (`printRange`, `pickCells`, `placeRange`, `mergePart`);
   - `buildLattice` (one thread), the budget (`budgetOf`, `maxCube`), `latticeColour`, and the permalink (`?lattice=R,nx,ny,nz,gap,turns,axes`).
2. `scatter-core.js`: `splitBlocks(…, B)`, `unturn` exported.
3. `scatter-build.js` / `scatter-worker.js`: the lattice kind, `signal`, and progress fractions.
4. `colours.js`: the `'lattice'` kind.
5. `stream-viewer.html`:
   - the world and its controls (they replace "depth" for this world);
   - the budget line, debounce, supersede and the toast;
   - the default view (outside the low corner, looking at the centre), a HUD line, `window.__stream.world.lattice`, and a selftest phase.
6. Tests:
   - `test/lattice-core.test.js`: the world against a dense stamp at R = 5, 7, 12 and 33, with gap 0 and with turns. Also the placement's promises (classes, on specimens centred in a box of 16), traits, the cap, the merge, the budget's promise, the stack and the permalink;
   - `test/attrs.test.js`: the colour, and every word against the dense oracle;
   - `stream.test.js`: a lattice build superseded before it lands, then one equal to Node's, voxel for voxel.
7. `experiments/lattice.mjs` → `docs/lattice3d-results.md`, `docs/data/lattice.json`.
8. Screenshots: `stream-lattice-*.png` (`stream-shots.mjs`).

## Parked

- **Specimens of mixed R** in one lattice.
- **A trait cube that skips duplicates**, and a lattice whose repeats are allowed on purpose (`unique: false`).
- **Tier gaps**: as in both earlier plans, the voxel grid has none.
