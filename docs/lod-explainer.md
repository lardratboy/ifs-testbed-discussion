# The LOD explainer

**Refreshed 2026-11-28** ([lod-refresh-plan.md](lod-refresh-plan.md), branch `feature/lod-refresh`). **What changed a claim:** at the viewer's defaults the cut is capped on big worlds, and with a fine **locked lod** the cap can break the one-lod promise the seam fix rests on. `selectChunks`' cap isn't a distance threshold. A split whose children don't fit is refused, and a later chunk with fewer non-empty children may still split. Unlocked, that is harmless, because every split is under K · size. Locked, nothing bounds it: on the kit D = 14 locked at 2, 1 or 0 with 1,024 chunks, 2–3 lod-6 leaves had a face neighbour two lods finer, which is where the tail's full test can crack. lod-locked.md says a locked cut's neighbours are "the same lod"; that holds only uncapped, and `checkLocked` doesn't look at neighbours. The page now says so live, and the engine is unchanged: you decided to leave it, since locking is a viewing aid (Open 1, below). The refresh also found one sentence of the old page wrong: §6 said "volume is exactly right" on lattice dust. That was the 2D model's result; in 3D, on this page's lattice, volume keeps nothing at any lod.

The page was out of date at its centre. It showed "five rules", while the viewer has drawn with a sixth, *shadow*, since the day after the page was written, and it measured the cut at K = 2 when the viewer opens at 4. Now *shadow* runs in every rule section, and a new §8 measures lod acne live: `lod-acne.mjs`'s hole count, on hollow worlds made by the real `surfaceOf`. §2 and §3 start at K = 4, with K = 2 as a chip, a "locked at lod" slider, and one cut over a six-instance universe held key for key to `selectChunks`. Notes on occlusion and the preview's plan sit beside the cover, and §12 lists fourteen rules with the tests that hold them. §8–§11 moved up one to make room. Every number below was re-measured on 2026-11-28 in headless Chrome on the GPU.

---

Asked for on 2026-11-09: "a new explainer page (like the dagskits and renderer explainers) … concentrate on how the LOD system works in detail, plenty of interactive bits". So [lod-explainer.html](../lod-explainer.html) takes the engine's level of detail apart. In the code it is five decisions in four files, and the page takes them one at a time. It's a sibling of [renderer-explainer.html](../renderer-explainer.html), whose §3 (the cut) and §6 (seams) it goes deeper on. Serve the folder (`npm run serve`).

## What's on it

| § | What it shows | What runs |
|---|---|---|
| 1 | The DAG is the pyramid: a coarse cell is a node, and nothing is stored for a lod. A 256³ world at lods 0–5 in 3D under any, adaptive or shadow, a census ladder of tree and DAG nodes per level, and the float64 count trap as a calculator | `expandWorld`, `census`, `GLSL_DECODE` in a small GL view of the page's own |
| 2 | The cut in a slice through the eye: drag the eye; K (0.5–4, starting at the viewer's 4, with chips for 4 and the streamer's 2), maxChunks, minLod, and a "locked at lod" slider; leaves per lod; red outlines on face neighbours two lods apart. Then one cut over a universe of six instances: each tree's leaves by lod, held key for key to `selectChunks` alone | `selectChunks` with `lock` on kits D = 12–16, terrain and sphere D = 10; `selectForest` on three kits |
| 3 | Pixels a cell: every leaf of §2's cut against distance, each lod's curve, and the ceiling pxPerRadian / 64(K + ½), dropped when locked; screen height chips | `chunkFootprint` |
| 4 | The six lod rules on a paintable 128² plane: kept cells, volume, voxel error, slab coverage per axis; the brick under the pointer with p, q, s, m, k and shadow's added cells; ties by shuffle or Morton | **a 2D model** (`rule2D`) |
| 5 | Adaptive's formula as a plaything: lod, density and occupied cells; the keep curve over m; five cases (the flat sheet's 26 of 64); shadow's count is adaptive's plus columns the curve can't see | `keepCount`, `adaptiveDepth` |
| 6 | The six rules on ten 256³ worlds in 3D (shadow drawn by default), with the coverage experiment's measures; the verdict checks shadow's coverage equals any's | `expandWorld` with `cells`, coverage as `coverage.mjs` measures it |
| 7 | Why per brick; `TIE_RANK` as eight slices; a flat sheet's kept layer at lod 2 under adaptive (real against Morton-order ties) and under shadow (whole) | `expandChunk`; the Morton layer is the page's |
| 8 | **Lod acne.** A hollow ball, a hollow foam, the solid ball and a tilted sheet: holes per rule, pooled and along an axis, a cube view down the axis and the axis's columns as a map; then the fix, the barbarian table (not run here), the cost and the decisions | `surfaceOf`, `expandWorld` with `cells`, `lod-acne.mjs`'s measure |
| 9 | Seams: open side, tail and full test, each switchable; right half at lod 0, 1 or 2; cracks in red. A table of what seams cost on §6's world, under the viewer's rules | **a 2D model** (`smModel`); the table is `expandWorld` with seams and with `border: 'closed'` |
| 10 | The cover live: exact, coarser, finer and hole, open sides, while jobs arrive; pause, fly, jump, leaves only, flush; follows §2's lock. Occlusion and the preview's plan as notes | `createStreamer` + `createJobRunner` on the main thread, `lodRuleOf` the viewer's |
| 11 | A coarse cell's colour: a slice at meanDepth d against the exact mean and their difference in 6-bit steps; a cell's eight children; rounding at every level against rounding once | `cellAttr`; "rounded at every lod" (`q6Up`) is the page's |
| 12 | Fourteen rules with their why and the test that holds each, a reading order with line numbers looked up as the page loads, and what the page leaves out | `fetch` of the sources |

## Decisions

1. **Five decisions, in the order a frame meets them.** Where (§2–3), what (§4–8), seams (§9), when (§10), colour (§11). §1 comes first because the rest assumes "a coarse cell is a node".
2. **Two sets of worlds.** Deep worlds (kits, D = 10 shapes) for the cut and the cover, which need many lods. 256³ worlds for anything that expands every chunk or measures coverage against dense voxels. Five of those are shapes; five are built on the page to break a rule each: foam (porous, lumpy), a flat 1-voxel sheet, a wire lattice, 2% dust and lattice dust (coverage-plan decision 11's adversarial worlds, plus dust). §8 adds four of its own, each in its own store so §6's node counts don't depend on which section was seen first.
3. **The 2D models are said to be models.** §4 follows `keepCount` with 2D's exponents: a cell holds 4^l pixels, and adaptive's m is √s, since a ray crosses √s of s samples in 2D. Its *shadow* keeps the best of a brick's 8 rows and 8 columns, two axes, not three. §9 uses per-cell rules only (any, majority), since a 2D brick doesn't fit a 32-wide chunk.
4. **§10 runs on the main thread.** The real streamer and runner, throttled to a chosen number of jobs a frame and 14 ms, so a person can watch the transitions. The page says the viewer runs the same jobs on workers.
5. **Sections start when first seen.** The 256³ worlds take 0.1–1 s each, and building them all at load would make the page feel stuck. §2's deep world builds at load, because §3 and §10 read it. The universe builds when its table is first seen (43 ms).
6. **One eye, shared by §2, §3 and §10.** §10's fly moves it 60 times a second, so §2 and §3 redraw only while they're on screen and catch up when they come back (`lazy`).
7. **The page draws what the viewer draws** (2026-11-28). K starts at 4, and §9's table and §10's jobs run the viewer's cell rule (`VIEWER_RULE`: *any* at lod 0, *shadow* above), not `DEFAULTS.lodRuleOf`, which is still *adaptive* and is what the streamer's tests run. Both are named where they differ.
8. **Acne gets its own section, after the bricks** (2026-11-28). *shadow*'s columns are a brick's, so §7 comes first. Old §8–§11 moved to §9–§12, and every cross-reference moved with them.
9. **The universe is a table, not a map** (2026-11-28). The renderer explainer's §11 already draws these six instances from above. This page shows the lod side of the same thing: leaves by lod per tree, and the live check against `selectChunks` alone. It links there for the picture.
10. **Occlusion and the preview are notes, not live.** Occlusion needs GL queries the page doesn't run, and the preview is the gizmo's. Each has its ref and its rule.

## Numbers it surfaced

Re-measured 2026-11-28 (headless Chrome on the GPU, 1280 × 900), unless marked as from the first version.

- **At the viewer's K = 4 and 1080 lines, a leaf's cell is 2.02–3.9 px, median 2.75** (kit D = 14, default eye). The ceiling is 3.88 px. At K = 2 it is 3.00–7.0 px, median 4.18, ceiling 6.99, as the first version had it. One pixel a cell would need K ≈ 17, 76× the chunks per ring from K = 4 (611× from K = 2).
- **At K = 4 the cap binds from the default eye** on every deep world tried: 1,024 leaves and 129 splits refused on the kit D = 14, 47 on terrain D = 10, 367 on the kit D = 16. At K = 2 none: 427, 444 and 682 leaves. No two-lod jump at K = 4: by the one-lod proof a jump needs a refused chunk nearer than (K + 1)/2 sides, 2.5, and the kit's refusals start at 3.15.
- **A fine lock under the cap does make jumps.** Kit D = 14 at 1,024 chunks: locked at 2, 2 leaves; at 1 and at 0, 3 each, all lod-6 chunks refused at dist/size 3.5–4.1 while splits elsewhere ran to 7.7–8.2. Locked at 3, no jump. The cap refused 512 splits at lock 3, 832 at lock 1 and 952 at lock 0, so most leaves sit coarser than the lock. Locked at 1, cells run from 1.02 px far away to 13.5 px by the eye.
- **§10 converges at 1,024 chunks after 1,542 jobs** at K = 4 (427 after 518 at K = 2), and at 1,024 after 1,286 jobs locked at 2.
- **The forest equals each world alone wherever the cap doesn't bind**, 6 of 6 trees key for key: K = 2 from the low eye (521 leaves, 443 world chunks), K = 4 from high (115, 98), K = 4 with 16K chunks (1,669, 1,246), locked at 3 (304, 280). At K = 4 from the low eye the cap binds (148 refused), and the two instances by the eye take 431 and 419 of the 1,024 leaves while the far mirrored copy takes 24. Locked at 3, the D = 12 kit at ¼ draws 264 chunks to a D = 10 kit's 8: a lock is a lod of each world, not a size in the universe.
- **Shadow's slab coverage equals any's on all 30 (world, lod) pairs** of §6's ten worlds at lods 1–3, to every digit. It draws 0.59–1.00 of any's cells on the shapes and foam, 1.00 on the sheet (adaptive 0.25–0.63), 0.39–1.00 on the wires, 0.31–0.90 on dust. Adaptive's coverage stays at 0.99–1.04 on the shapes and foam. The 2D model agrees: on the walls shadow's coverage is any's (1.21 → and 1.03 ↓).
- **Lattice dust, re-read.** One voxel every 16 in 256³: volume keeps nothing at lods 1–4, adaptive nothing at lods 1–2 and 4× / 8× the coverage at lods 3–4 (64 and 16 cells), shadow and any 4 / 16 / 64 / 256. The old verdict's "volume is exactly right" was the 2D model's; it now reads the numbers.
- **Acne on the page** (§8, lod 3 unless said): hollow ball under adaptive, 14.2%, 36.8%, 67.0% and 79.8% of its opaque columns are holes at lods 1–4, keeping 0.51 → 0.11 of any's cells; shadow has none, keeping 0.82 → 0.64. The solid ball has no hole under any rule, adaptive keeping 0.90 of any's cells. Hollow foam: 1.24% under adaptive (0.27 of any's cells), 0 under shadow (0.42). Tilted sheet: 55.6% under adaptive, 0 under shadow (0.78). *any*'s columns equal the fine ones' on every world, checked live. The D = 8 ball is far worse than the D = 10 hollow barbarian (14.5% at lod 3, lodacne-results.md) because a cell is a larger share of it.
- **§9's seam table on the foam, under the viewer's rules**: lod 0 (any) 646,994 records, 23,890 in the tail, 100,433 dropped by the full test (3.7%); lod 1 (shadow) 155,335 records, 7,206 in the tail (4.6%). Under adaptive at lod 1 it was 146,510 and 6,497 (4.4%).
- **Unchanged since the first version:** the flat sheet's C = 1,024, 64 occupied cells, s = 4.21, m = 1.61, adaptive 26 of 64, opacity 61; §1's sphere, 108,768 cubes at lod 0 of 4.50 M voxels; §11 on terrain lod 3, 99.8% of words within a step at meanDepth 1 and 72.7% exact rounding at every level.
- **From the first version, not re-run:** §9's model agreed with the full-test proof (0 of 80 random grounds cracked one lod apart, 2 of 80 two lods apart, both under majority); coarse colour depends on the feature against the cell, not the lod (gyroid D = 8: 11.0% within a step at lod 3 and 0.0% at lod 4, against 88.5% and 84.6% at D = 10); rounding at every level drifts by at most a step, but only about two thirds of its words equal the exact mean. Neither model nor colour code changed.

## What isn't the repo's own code

- `rule2D` (§4, now with *shadow*'s rows and columns) and `smModel` (§9), the 2D models.
- §7's Morton-order layer: the real kept counts per brick, taken in Morton order instead of `TIE_RANK`'s.
- §8's hole measure is `lod-acne.mjs`'s written again on the page (the fine projection from the dense grid, the kept cells from `expandWorld`), with the same *any* check. Its worlds are the real `surfaceOf` of shapes.mjs's sphere and the page's foam, and a tilted sheet of the page's.
- `q6Up` (§11), rounding at every level, which the engine avoids.
- The cube view's shaders around `GLSL_DECODE` and `GLSL_ATTR`. They add cell edges from the cube's own 0–1 coordinates, faded out when cells are a few pixels across. They have no open sides, fog or tail colour, and they aren't the viewer's `rasterVS`.
- `denseOf` fills the dense grid from the DAG using `isFull`, as §1's aside says a full test must be done.

## How it was checked

There's no test file. As with the other explainers, it was checked with `test/browser/harness.js` and throwaway scripts in headless Chrome, on the GPU this time (the first version ran under SwiftShader), at 1280 × 900:

- every section scrolled into view and screenshotted, with no exceptions or console errors, before the refresh and after each step;
- every `.ref` resolved to a line (38 of them; 24 before);
- driven controls: §2's K chips, the lock at 3, 1, 0 and past the top, the three other deep worlds at K = 4 and 2; the universe's three eyes, K = 2, maxChunks 16K, a lock; §3 locked; §4's presets and the brick read-out under shadow; §6's worlds lattice dust, sheet, gyroid and wires, and the lattice at lods 2–4; §7's shadow layer; §8's four worlds, a rule row, lods 1–4 on the hollow ball; §10 converging at K = 4 and locked at 2.

**Not checked: Safari or Firefox**, and no person has looked at the refresh yet. §10 runs jobs on the main thread, and at K = 4 it runs 1,542 of them to converge on the kit, three times the old count.

## Open

1. ~~**A fine lock on a capped world can put face neighbours two lods apart**~~ *Decided 2026-11-28: leave it, since locking is a viewing aid. The page keeps reporting it.* (above). Three ways out, for you to choose: leave it (locking is a viewing aid, and a crack is visible only where it happens), make `selectChunks` stop at the first refused split when locked (a strict threshold, which can't jump, at the price of fewer leaves), or add a frame invariant and a test that a locked cut is one lod apart and see how often the viewer's worlds fail it. Not done: the page only reports it.

[BPT: leave it locking is a viewing aid ]

2. ~~**The streamer's default rule is still *adaptive***~~ *Decided 2026-11-28: it stays adaptive, as the tests' reference; the viewer hands the streamer shadow.* The streamer's default is still *adaptive* and the viewer's is *shadow*. The page names both. Should `DEFAULTS.lodRuleOf` follow the viewer (it moves the streamer tests' and benches' numbers), or stay as the tests' reference?

[BPT: stay as the tests' reference ]
