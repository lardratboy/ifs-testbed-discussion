# Refreshing the LOD explainer

Asked for on 2026-11-28, after the colour explainer's refresh ([colorfields-refresh-plan.md](colorfields-refresh-plan.md), PR #165): "is the lod explainer out of date too?", then "yes, save the plan in docs and start". [lod-explainer.html](../lod-explainer.html) was written on 2026-11-09 (8323344, 13:15) and hasn't been touched since. Its notes are [lod-explainer.md](lod-explainer.md).

**What changed a decision:** the page is out of date at its centre. The shadow rule landed ten hours after it (9eedd26, 2026-11-09 23:19) and has been the viewer's default lod rule since 2026-11-10 ([lodacne.md](lodacne.md)). So §4–§7, "five rules", leave out the rule the viewer draws with, and §2–§3 measure the cut at detail K = 2, where the viewer opens at 4. The refresh starts there, not with the newer features round the edge (the locked lod, universes, occlusion, the preview's plan). The work is planned for a fresh session: this plan and the colour refresh's are what it needs.

## What's out of date

**Now false.**

1. **"Five rules"** (§4, §5, §6, §7, the reading order). chunk-core's `LOD_RULES` is `['any', 'majority', 'volume', 'opacity', 'adaptive', 'shadow']`, and `PER_BRICK` holds the last four. `shadow` is adaptive's count plus the brick's shadow (`addShadow`): see-through holes closed, fewer cells than `any`.
2. **The defaults.** stream-core's `DEFAULTS.detail` is 2, but the viewer opens at `detail` 4 (`stream-viewer.html`, `params.get('detail') || 4`) with lod rule `shadow`. lod-explainer.md's "at the default K = 2 … a leaf's cell is 3–7 px" describes a setting the viewer doesn't use.

**Missing.**

3. **Lod acne** (2026-11-09, [lodacne.md](lodacne.md), `experiments/lod-acne.mjs`, [lodacne-results.md](lodacne-results.md)): holes at coarse lods, why adaptive makes them, how shadow closes them. Also the decisions round it: assets built solid (`--hollow` dropped), the ARGS section (not built).
4. **The locked lod** (2026-11-20, [lod-locked.md](lod-locked.md)): a different cut, not a cell rule. stream-core's `lock` splits every chunk down to one lod, near or far, and the shadow cells are kept.
5. **One cut over a forest** (universes, 2026-11-19, [universe-log.md](universe-log.md)): `selectChunks` over many instances, and the endless lattice.
6. **Occlusion culling** ([occlusion.md](occlusion.md), `occlusion-core.js`): hidden chunks skipped without changing the cut; a skip must never change a frame at rest.
7. **The placement preview's lod plan** (gizmo-core's `previewPlan`): a lod is drawn only when all its chunks are made, "complete beats finer" in a second place.

**Probably stale numbers.** The ground crusts went 64 → 8 → 2 after the page (shapes.mjs `CRUST`, 2026-11-13 to 11-20), so §6's coverage measures on its ten worlds, §8's seam-cost table and §9's convergence count (444 chunks on terrain) likely moved. Not yet run.

**Unchanged, as far as read:** the DAG as the pyramid, the cut by distance over size, per-brick choice and `TIE_RANK`, seams (open side, tail, full test), the cover's exact / coarser / finer / hole, a coarse cell's colour (§10).

## Plan

0. **Smoke run.** Every section scrolled into view headless (`test/browser/harness.js`; set `document.documentElement.style.scrollBehavior = 'auto'` first, or only §1 initialises), exceptions, console errors and unresolved `.ref`s recorded. Note today's values of the numbers lod-explainer.md quotes.
1. **A sixth rule everywhere.** `shadow` in §4's 2D model (`rule2D`, with 2D's exponents, said to be a model), §5's curve and cases, §6's 3D comparison on its ten worlds, §7, the header and the reading order (`addShadow`).
2. **A new section: lod acne.** Adaptive's holes against shadow on a world that shows them (§6's foam or sheet, or a small asset-like world), the holes marked, with counts of kept cells for any, adaptive and shadow. Read lodacne.md and `experiments/lod-acne.mjs` first and reuse their measure.
3. **§2 and §3 at the viewer's defaults** (detail 4, shadow), with K = 2 kept as a chip and the reason both exist. A "locked at lod" control on the cut (`lock`), with lod-locked.md's point that it's a cut, not a cell rule.
4. **§2: one cut over several worlds.** A small universe through `selectChunks`, if it builds in a blink; else a paragraph and a picture.
5. **§9: occlusion and the preview's plan**, as notes beside the cover (no live occlusion: it needs GL queries the page doesn't run).
6. **Rules and reading order**: CLAUDE.md's lod rules ("a new `lodRule` needs its formula in `ruleDownsample`, the dense oracle, a sparse case and `fastChunk`'s masks"), the locked lod, occlusion's "a skip must never change a frame at rest", with their tests.
7. **Re-measure and write up.** lod-explainer.md refreshed, led by a two-paragraph summary of what changed; modules.md's entry; docs/README.md; the front page's thumbnail (`node test/browser/index-shots.mjs index lod-explainer`).

Done as for the colour explainer: one branch (`feature/lod-refresh`, which holds this plan), a commit per step, every new stage driven headless and screenshotted, a live check wherever the page claims the engine does something. One PR, merged by the user's say-so.

## Progress

0. **Smoke run** (2026-11-28): the old page ran clean in headless Chrome on the GPU at 1280 × 900, every section scrolled into view: 24 refs resolved, no exceptions, no console errors. Today's values of the notes' numbers, kit D = 14 from the default eye at K = 2: 427 leaves over 9 lods, at most 122 in one lod (the notes say 28–122); cells 3.00–7.0 px, median 4.18 (notes: 3–7, about 4.2); "K ≈ 17, 611× the chunks" (notes: about 600×); §9 converged at 427 chunks on the kit (the notes' 444 was terrain). The flat sheet's 26 of 64 and m = 1.61 are unchanged.
1. **A sixth rule everywhere.** `shadow` in §1's chips, §4's table and 2D model (`rule2D`: the best cell of each of a brick's 8 rows and 8 columns), §5's read-out (adaptive's count, plus columns it can't see), §6's 3D table (drawn by default), §7's sheet (a third layer, the real job under `shadow`: 4,096 of 4,096 cells), the header, the reading order (`addShadow`, the viewer's `cellRule`). §8's seam table and §9's streamer now run the viewer's rule (`VIEWER_RULE`: any at 0, shadow above) rather than `DEFAULTS.lodRuleOf`, which is still adaptive.
   - **A live check:** §6's verdict compares shadow's coverage with any's on every world and lod it measures, to six places. Equal on foam, sheet, gyroid, wires and lattice dust; the 2D model agrees too (walls 1.21 / 1.03 both).
   - **A wrong sentence found:** §6's lattice-dust verdict said "volume is exactly right". On this page's 3D lattice (one voxel every 16) volume keeps nothing at any lod, and adaptive nothing at lods 1–2, then 4× and 8× the coverage at lods 3–4. The claim was the 2D model's. The verdict now reads the numbers.
2. **A new §8, lod acne** (old §8–§11 are now §9–§12, every cross-reference moved with them). Four 256³ worlds built on the page in stores of their own: a hollow ball and a hollow foam (the solid ones' skin, the real `surfaceOf`, which is what `--hollow` builds), the solid ball as the control, and a tilted one-voxel sheet. `lod-acne.mjs`'s measure runs live on every chunk at one lod under all six rules: opaque columns, holes (pooled over the axes, and along the chosen one), kept cells against *any*'s, with *any*'s columns checked against the fine ones' column for column, as the experiment checks them. A cube view looking down the axis, and the axis's columns as a map with the holes in red. Then the fix (`addShadow`, and the "every column, not only the empty ones" story), the barbarian/knight table from lodacne-results.md marked as not run here, the cost (coverage = *any*'s), the decisions (shadow the viewer's, adaptive the streamer's, detail 4, solid assets, ARGS decided not built, oblique views open) and how to tell acne from other specks.
   - **Measured on the page:** hollow ball under *adaptive*, 14.2% / 36.8% / 67.0% / 79.8% of opaque columns are holes at lods 1–4 (0.51 → 0.11 of *any*'s cells); *shadow* 0 at every lod with 0.82 → 0.64. Solid ball: no holes under any rule but *majority*… which has none either; *adaptive* keeps 0.90 of *any*'s at lod 3. Hollow foam at lod 3: 1.24% under *adaptive*. Tilted sheet at lod 3: 55.6% under *adaptive*, 0 under *shadow*. The D = 8 ball is far worse than the D = 10 barbarian (14.5% at lod 3) because a cell is a larger share of it.
