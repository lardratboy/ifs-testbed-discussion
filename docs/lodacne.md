# Lod acne: holes at coarse lods

You saw small dark holes on the stylized barbarian (2026-11-09): in the cape, along the belt and rope, and round the axe hand, at two zooms. This note says what they are, measures them, and lists the dials that hide or remove them. The renderer's rules are unchanged; only the viewer's defaults moved (Decisions). The numbers come from `node experiments/lod-acne.mjs`, which writes [lodacne-results.md](lodacne-results.md). The fix is still open: questions at the end.

## Decisions (2026-11-09)

- **`--hollow` was deliberate, but it isn't worth it.** It saves 12% of the file (2.40 MB against 2.70 MB at D = 10) and doubles the acne at lods 3–4. Assets are built solid from now on, which is mesh-vdag's default. The barbarian files in `convert/` are still the hollow ones until they're rebuilt.
- **The measurement is an experiment now**: `experiments/lod-acne.mjs` (question 4).
- **The fix is A, keeping the brick's shadow** (question 2, your call). **Built on 2026-11-10 as the lod rule `shadow`** (§9). It's in the viewer's select and at `?rule=shadow`, and **it's the viewer's default since 2026-11-10** (question 5).
- **World options go in an ARGS section** (question 3, your idea): a generic block of string keys and string values, so a file can carry options such as its lod rule without a format change for each one. It's not built yet. What it raises is in §8.
- **The stream viewer's lod rule is *shadow*** (2026-11-10, question 5). You compared `?rule=shadow` with `?rule=any` on the barbarian and it looked good, and it draws fewer cells than *any*. The select lists it first; `?rule=any` brings back the day before.
- **The stream viewer's defaults (2026-11-09): lod rule *any*, path raster only.** You tried *any*, detail 4 and 4,096 chunks with raster only, and it looked better and felt snappier: faster, and quicker to follow the mouse. So the page opens with `rule: 'any'` and `path: 'off'`, and both selects list those first.
  - `?rule=adaptive` and `?ray=density` bring back the old defaults.
  - **Detail is 4 on the page**, also since 2026-11-09: it made the default view better, with no speed difference you could see. A coarse cell is drawn about 1–4 px wide instead of 2–7 (§4). The streamer's own default is still 2, and `?detail=2` brings it back.
  - Max chunks stays at 1,024.
  - The streamer's own default (`lodRuleOf` in stream-core.js) is still *adaptive*, and so are its tests. Only the page changed.
  - Benches from before ran under *adaptive* at detail 2: add `?rule=adaptive&detail=2` to compare a new one with them.
  - **Detail 4 can fill the ray path's attribute heap.** On the densest porous rows traced by rays from lod 0 (`?ray=0`), the cut is 2.6× as many chunks, and the words outgrow the 64 MB heap. Pages that miss out draw grey, and the HUD says *heap full*. On `raySelftest`'s row:146 (traced from inside, path 0), 179 pages had no words under *adaptive* and 578 under *any*, against none at detail 2. That's the heap's documented limit, which detail 2 happened to stay under; raster only, the default, never uses the heap. `raySelftest` now runs its cases at detail 2 (`opts.detail`), the cut they were made for, and puts the page's detail back afterwards, since it checks that words are exact, not how many fit.
  - The path rule's density thresholds were fitted to records counted under *adaptive* (path-occupancy.md). *any* draws more records, so `?ray=density` now traces somewhat more than it did.

**The short version.**

- **It's the adaptive lod rule thinning one-voxel content.** At a coarse lod, *adaptive* draws fewer coarse cells than are occupied. Where the content is one voxel thick, dropping a cell leaves nothing behind it, so you see through. This is coverage-findings §3's "sheets" failure and colororgeneralfields §9 Q7's speckle. It's the same problem, met here on a character.
- **This barbarian is the worst case twice over.** Its files in `test-3d-models/convert/` were written with `--hollow`, so the whole body is a one-voxel shell. The asset also has 50 surface-only components (§2), so even a solid build keeps thin parts.
- **At D = 10, *adaptive* opens see-through holes in 4.1% of the opaque columns at lod 2 and 14.5% at lod 3** (hollow file). A solid rebuild of the same asset halves that (2.9%, 7.4%). The closed knight has none at any lod, and *any* has none anywhere, by construction.
- **It shows because a coarse cell is several pixels on screen**, about 2 to 7 px at detail 2, the default until now (1–4 px at 4, the page's default since 2026-11-09). The rule was chosen assuming a cell covers about a pixel, where dropped cells read as slightly lighter pixels, not holes (§4).
- **Dials you have today:** the lod rule select (*any* removes it, and *shadow*, the default since 2026-11-10, removes it along the axes), the detail slider (hides it), and rebuilding without `--hollow` (halves it). The fix I'd lean towards needs code: keep the brick's shadow (§6).

## 1. What it is

A chunk at lod l draws level-l nodes as cubes. Each covers 2^l voxels on a side. At lod 0 every rule is *any*, so lod 0 never has acne (`lodRuleOf` in stream-core.js). From lod 1 the viewer used *adaptive* (Q6, decided 2026-10-10) until this note; it defaulted to *any* for a day and now to *shadow* (§9), and `?rule=adaptive` brings back what's described here. Per 8³ brick of coarse cells, it keeps the k fullest occupied cells, with k from the brick's density p and its share of occupied cells q (`keepCount`, `adaptiveDepth` in chunk-core.js; the formula is in coverage-findings §3).

Two facts make that a hole:

1. **The face masks follow the kept cells**, not the occupied ones. `expandChunk` marks kept cells in its grid and shows a face wherever the neighbour isn't kept. On a solid, a dropped surface cell exposes the cell behind it, which is drawn: you get a dent, not a hole.
2. **A one-voxel sheet has nothing behind it.** Seen from one coarse cell, a sheet is a thin slice (64 of a lod-2 brick's 512 cells, p = 1/32). *adaptive* reads it as about 4 independent samples per cell and keeps 26 of the 64 cells (`chunk-core.test.js` holds those numbers by hand). Each of the 38 dropped cells is a hole straight through the sheet.

In a **hollow** world the whole surface is a sheet. A dropped front cell shows the inside of the far wall, and where the far wall's cell was dropped too, the background shows. Both read as dark specks.

The holes don't come from anything else in the frame:

- **Not the seams:** the open sides and the seam tail cover lod boundaries (stream-plan decision 11), and the streamer tests hold them.
- **Not the path:** ray pages are built from the same kept cells (`createJobRunner` passes the same `lodRule`), so switching raster and ray changes nothing.
- **Not the colour:** colour is decided after the cells are, so no colour mode changes which cells are drawn.

## 2. Why this model

`node experiments/mesh-vdag.mjs test-3d-models/convert/stylized_barbarian.glb --D=8` prints the asset's components (run with `--out=` somewhere else, so your files weren't touched):

| | |
|---|---|
| triangles | 47,468 in 147 components |
| solid components | 97 (35,824 triangles) |
| surface-only | **50** (about 11,600 triangles) |
| largest surface piece | component 2: 2,336 triangles, 1,650 non-manifold edges, zero volume (likely the cape or a cloth layer) |
| caps too big to be solid | component 9: caps would be 23.65% of its area (the limit is 5%) |

Surface-only components voxelize one voxel thick in any build. Then the files:

| file (convert/) | voxels | shape |
|---|---:|---|
| stylized-barbarian-d8 | 113,161 | **hollow** (the shape is the skin) |
| stylized-barbarian-d10 | 2,024,248 | **hollow** |
| same asset rebuilt solid, D = 8 | 245,888 | solid |
| same asset rebuilt solid, D = 10 | 12,509,900 | solid |
| book, hover bike, wizard's chair, Grimley (d8, d10) | 0.6M–77M | solid |

Only the barbarian was written with `--hollow`. Seen from outside, `--hollow` gives the same lod-0 voxels (mesh-vdag's header says so). At coarse lods, though, it turns a solid body into the sheet case everywhere.

## 3. Measured

For each axis, a coarse column is 2^l × 2^l fine columns through the whole world. It's **opaque** if every fine column under it hits a voxel. It's a **hole** if it's opaque and no kept coarse cell lies in it: background shows through, along that axis, where lod 0 shows a wall. That's the strict count, and it's what dark specks on the background are. Kept cells are `expandChunk`'s `cells` over every chunk at one uniform lod, the job's own choice.

See-through holes, as a share of opaque columns (three axes pooled), D = 10. The experiment builds all three worlds from their `.glb` files into `worlds/lod-acne/` (gitignored); [lodacne-results.md](lodacne-results.md) has every rule, lod and count:

| lod | hollow barbarian, *adaptive* | solid barbarian, *adaptive* | knight (closed), *adaptive* | any file, *any* | any file, *opacity* |
|---:|---:|---:|---:|---:|---:|
| 1 | 0.32% | 0.30% | 0 | 0 | 0 |
| 2 | **4.10%** | 2.90% | 0 | 0 | 0 |
| 3 | **14.5%** | 7.35% | 0 | 0 | 0 |
| 4 | **26.9%** | 11.0% | 0 | 0 | 0 |

(*volume*, for reference, is worse: 14% / 37% / 57% on the hollow file at lods 2–4.)

What *any* costs, in kept cells, against *adaptive* (solid barbarian, D = 10): +17% at lod 2 (245,890 against 209,858), +37% at lod 3, +75% at lod 4. *opacity* keeps 95–99% of *any*'s cells and opens no holes: as coverage-findings §1 found, it almost never acts.

Readings:

- **The knight has no holes at any lod.** It's closed and solid, so its coarse cells are full. Its dents (the surface pulled in by two cells or more, the experiment's second measure) run 3–20%. On a solid that's the ordinary erosion *adaptive* trades for coverage, and it shows rock behind it, not background.
- **The solid barbarian's holes are its surface components.** That's an inference: the knight is the control, and nothing else in the barbarian is thin. A per-component split would confirm it.
- **Hollowing doubles them at lods 3–4.** Once the body itself is a sheet, the torso and limbs speckle too, not just the cape: hence the dots on the belly in your first picture.

## 4. Why it shows: a coarse cell is several pixels

coverage-findings §4 made the case for *adaptive* on this premise: *"A clipmap picks the lod so that a cell is about a pixel. At that size the eye sees mean coverage … and dither is invisible."* The cut doesn't do that. It splits a chunk while the eye is closer than `detail` chunk sides (`selectChunks`), so a cell's size on screen depends on `detail`, not on pixels:

- A chunk at lod l stays a leaf at distance ≥ detail · 64 · 2^l. Its cells are 2^l voxels. The viewer's vertical half-angle is 0.45 rad, so a cell spans at most h / (61.8 · detail) pixels, h being the window's height. That's the same at every lod.
- On a 900-px-tall window at `detail` = 2, that's about **7 px** at the near edge of each lod's band and about 2 px at its far edge. At `detail` = 4 (the slider's maximum, and the page's default since 2026-11-09) it's about 3.6 px to 1 px.

So *adaptive*'s dither, the property that makes its coverage right on average, is drawn at 2–7 px a cell. At that size a dropped cell isn't a slightly lighter pixel, it's a visible hole. That explains why the acne shows up whenever a coarse lod is on screen, not only far away. Both of your pictures fit: the far one is mostly coarse; in the near one, the chunks round the belt and the axe can still be at lod 1.

## 5. The dials you have today

| dial | where | effect on acne | cost |
|---|---|---|---|
| **lod rule → *any*** | the panel's *lod rule* select (H), or `?rule=any`; reloads the world. The default on 2026-11-09, then *shadow* (§9) | **gone**: every occupied coarse cell is drawn | over-coverage: thin content looks thicker and darker far away (1.05–1.24× coverage, coverage-findings §1); +17% (lod 2) to +75% (lod 4) kept cells here. Applies to every world in the tab, not one asset |
| **detail** | the *detail* slider (1–4), or `?detail=` (the URL isn't clamped to 4, but nothing above 4 has been tried) | **hidden, not removed**: each lod starts farther away, so cells are drawn smaller (§4) | more chunks and jobs; bounded by `max` |
| **max** | `?max=` (default 1,024) | matters only if the cut is capped (the HUD shows *capped n*): then detail is lost where it shows least | memory, upload |
| **don't use `--hollow`** | `mesh-vdag.mjs` | **halved** at lods 3–4 for this asset | the solid D = 10 file is 2.70 MB against the hollow one's 2.40 MB (+12%) |
| asset depth D | `mesh-vdag.mjs --D=` | **no help**: a sheet is one voxel thick at every D, and a coarse cell has the same size on screen | — |
| raster or ray | `?ray=` | **none**: pages hold the same kept cells | — |
| colour mode | the panel | **none** on the holes | — |

For looking at the barbarian today: rebuild it solid, and if the cape still speckles, switch the lod rule to *any*. For a world made of one asset, *any*'s cost doesn't matter.

**Tried, 2026-11-09:** lod rule *any*, detail 4 and max chunks 4,096 (raster only, occlusion off). You reported that it "helped a lot". As a link: `?rule=any&detail=4&max=4096`. Each setting does a different job:

- *any* removes the see-through holes outright (§3). With it on, any speck that's left isn't lod acne (§7).
- detail 4 halves a coarse cell's size on screen (§4). Under *any* that makes thin parts look less fat at a distance, and the blocks finer.
- 4,096 chunks is every lod-0 chunk a D = 10 world has (16³), so the cap can't bind on one asset. At 1,024 it would only matter if the HUD showed *capped*.

## 6. Fixes that need code

In the order I'd try them.

**A. Keep the brick's shadow** (my lean). After *adaptive* picks its k cells, add back the fewest cells needed for the brick's projection along x, y and z to equal its occupied cells' projection: wherever an occupied column of the brick has no kept cell, keep that column's fullest cell (ties by `TIE_RANK`).

- *What it guarantees:* a brick never opens an axis-aligned hole it didn't have, so neither does the world. A column through the world crosses several bricks, and each brick keeps its own columns.
- *What it costs where nothing is thin:* nothing. On a solid, the front cells already cover every column, so nothing is added and *adaptive*'s coverage on solids is unchanged.
- *What it does to a sheet:* every cell of the sheet is its own column, so a sheet keeps all of its cells (*any*, locally). The parked lattice dust (§5 there) would become *any* as well, and the dust isn't expected content.
- *It keeps the rules:* it's a function of the brick's node alone, so brick dedup, the per-node mask cache in `fastChunk` and the stamp all hold (CLAUDE.md's lod-rule rule).
- *Cost:* three 8×8 bit projections per brick, the price coverage-findings Q1 quoted.
- *What it doesn't guarantee:* oblique views. A tilted sheet can stack two cells in one column and keep only one. `lod-acne.mjs` measures axes only, and needs oblique projections before A can claim more.
- *To build it:* CLAUDE.md asks a new rule for its formula again in `ruleDownsample`, the dense oracle, and a sparse case; `fastChunk` must learn it, with its mutants.

**B. Anisotropic *adaptive*** (coverage-findings Q1, deferred). Measure correlation per axis instead of assuming it's the same in all directions. That fixes coverage *on average*, which is what A gives up, but it makes no promise about any one hole. At 2–7 px a cell, holes are what you notice. A could sit on top of B later.

**C. Make thin things thick at import** (colororgeneralfields §3's asset side). Thicken surface-only components to the coarsest lod they should survive, or loosen the solid test so a cloth with big openings still fills. It fixes this asset and gives actors something to stand on. It doesn't help procedural worlds or edits that make thin walls.

**D. Pick the lod by pixels.** `viewportOptions` already knows `pxPerRadian`. A cut that splits until a cell is about a pixel would make §4's premise true and the dither invisible. It costs far more chunks (detail ≈ 7–8 by §4's arithmetic) and changes every bench. It's a bigger decision than this bug.

**E. Partial coverage** (coverage-findings Q3, parked). A kept cell carries a coverage level in the record's 2 spare bits and draws as alpha or stochastic discard. It's the honest answer for content that really is partly transparent at a coarse lod. It doesn't make a missing cell come back.

## 7. Telling acne from other specks

- **It changes with the lod.** Lower `detail` and watch: acne holes move and change as chunks change lod. Fly up until the region is lod 0: if the speck stays, it isn't acne. Every rule is *any* at lod 0, and the conservative voxelization is held to a dense oracle at D = 8, so it would be a real gap in the mesh, or a dark texel baked into the colour.
- **Switching to *any* makes it vanish.** If it doesn't, it's something else.
- **The fine horizontal banding** on the cape and chest in the far picture is a different thing: voxel terraces at about a pixel each, the blocky look's stair-steps, not missing cells. That's my reading of the picture; I haven't measured it.

## How the numbers were made

`node experiments/lod-acne.mjs` (about 2 minutes the first time, when it builds the worlds; about 1 minute after) regenerates [lodacne-results.md](lodacne-results.md) and `data/lodacne.json`. `--print` prints only, `--quick` runs at D = 8, and any `.vdag` paths given are measured instead of the three worlds (printed).

- **The worlds:** built by `mesh-vdag.mjs` (a child process, with its own checks) from the barbarian's and the knight's `.glb` into `worlds/lod-acne/` (gitignored), kept between runs. It never reads or writes the `.vdag` files in `test-3d-models/`, so the table doesn't depend on how those were built. An asset that isn't on disk is skipped with a note.
- **The measure:** it takes lod 0's projection along each axis by a DAG walk. Then it runs `expandChunk` with `{ counts, lodRule, cells: true }` on every chunk at one uniform lod and compares the columns.
- **Self-checks, which stop the run if they fail:** *any*'s coarse projection must equal the fine one's, column for column, at every lod, so its zero holes are checked, not assumed. At D ≤ 8, the DAG walk's projection must equal that of `expandChunk`'s lod-0 cells.
- **Matches the first run:** the D = 8 quick run gives the hole counts the first scratch script gave, and D = 10 gives §3's table exactly.

| | |
|---|---|
| **Exact, repeatable** | holes, opaque columns and kept cells per file, lod and rule; voxel counts; which files are hollow |
| **Inferred** | that the solid barbarian's holes are its 50 surface components (the knight is the control, no per-component split); which file and lods your pictures show |
| **Arithmetic** | §4's pixel sizes (h / (61.8 · detail) at a band's near edge, from `selectChunks` and the 0.45 rad half-angle), not measured on screen |
| **Not built** | §6's fixes; oblique projections |

## 8. ARGS: options a file carries

Your answer to question 3: a section of string keys and string values instead of a field for each option. Notes for when it's built. It belongs to vdag-core.js alone, like every byte of the format.

- **A new tag, so old readers are fine.** Readers skip sections they don't know (vdag-core's header), so a file with ARGS still opens in today's reader, and the frozen pre-ATTR reader in `test/fixtures/` holds that. A new golden hash pins its bytes.
- **One ARGS a world, not a file.** A file holds several worlds sharing nodes. The barbarian and a level could sit in one file and want different rules. So I'd key each ARGS by its world index, as each ATTR is.
- **It's outside input.** The keys and values are length-prefixed UTF-8, with a cap on count and length. The viewer reads only the keys it knows, from an allow-list, each value parsed and range-checked as the URL's are. Anything shown in the HUD goes through `esc()`. An unknown key is kept, so a round trip doesn't lose it, but it's never acted on.
- **Precedence:** the link, then the file's ARGS, then the page's default. A file can then suggest `rule=any` without overriding what you asked for in the URL.
- **The first keys:** the ones the URL already has, spelled the same: `rule`, `detail`, `color`, perhaps `ray`. A file then says what a link would.
- **Writing them:** mesh-vdag gets `--args=rule=any,detail=4`, and the viewer's export writes the current settings, or only the ones changed from the defaults.

Two things to decide when it's built:

- Should the export write the current settings, or only what was set on purpose?
- Should ARGS also say what made the file (mesh-vdag's flags: `hollow`, `bits`), which is today only in its name?

## 9. Built: the shadow rule (2026-11-10)

`lodRule: 'shadow'` is *adaptive*, plus the best cell (most voxels, ties to the lower `TIE_RANK`) of every column of each 8³ brick, along x, y and z. It's one function, `addShadow` in chunk-core.js. `expandChunk`'s `brick()` calls it, and so does job-core's `makeMask`, so `fastChunk`'s cached masks pick the same cells.

**Simpler than §6 A first said.** The plan was the best cell of each column *in which adaptive keeps nothing*. The mutation run found that "refill every column" survived: it is the same rule. *adaptive* keeps a prefix of one order (count, then tie rank), and a column's best cell comes first in that order among its column. So a column with any kept cell already has its best one, and the condition can go. The code keeps every column's best cell. The test's oracle keeps the stated form, so the two are held equal on every case.

### What it does: D = 10, `node experiments/lod-acne.mjs`

| lod | hollow barbarian: holes, *adaptive* → *shadow* | cells over *any*'s | solid barbarian: holes | cells | knight: cells |
|---:|---|---|---|---|---|
| 1 | 0.32% → **0** | 0.65 → 0.75 | 0.30% → **0** | 0.94 → 0.96 | 0.99 → 0.99 |
| 2 | 4.10% → **0** | 0.43 → 0.65 | 2.90% → **0** | 0.85 → 0.91 | 0.96 → 0.97 |
| 3 | 14.48% → **0** | 0.30 → 0.62 | 7.35% → **0** | 0.73 → 0.85 | 0.92 → 0.95 |
| 4 | 26.92% → **0** | 0.20 → 0.62 | 11.00% → **0** | 0.57 → 0.80 | 0.84 → 0.90 |

- **No axis-aligned hole at any lod**, as promised.
- **Dents** (the surface two cells or more behind *any*'s) fall from 3–71% to 1.4–8.3%. They don't reach zero because a column's best cell is its fullest, which can lie a cell or two behind the front.
- **Solids get a little back too.** §6 A said that on a solid nothing would be added; that was wrong. *adaptive* also erodes bumps, and *shadow* restores some: the knight keeps 1–7% more cells than under *adaptive* at lods 2–4.

### What it costs: the coverage corpus

`node experiments/coverage.mjs` measured 219 worlds at R = 256. That's one more shape than on 2026-10-10, as shapes.mjs gained one since; the other rules' medians are unchanged. Its readings belong here as well as in coverage-findings, which now points here.

- **Slab coverage is *any*'s, exactly, in every class at every lod.** On smooth solids that's 1.01, 1.04 and 1.09 at lods 1–3; on the 1-voxel class, 1.11, 1.18 and 1.24. It has to be: slab coverage counts brick-deep segments along the axes that hit something, and that's the per-brick shadow this rule keeps. So *shadow* removes the holes by giving back *any*'s over-coverage, measured as light blocked along the axes. *adaptive*'s near-1.00 coverage (coverage-findings §3) was the dither that made the holes. Binary cells can't have both, and that's coverage-findings Q3, partial coverage, again.
- **Volume and records sit between *adaptive* and *any*.** At lod 3, the volume over the true volume is 1.08 on smooth solids (against *adaptive*'s 1.05 and *any*'s 1.16), 1.64 on porous specimens (1.37, 2.08) and 2.76 on testbed rows (1.80, 5.22). Records at lod 2 on porous specimens: 0.028 of lod 0, against 0.024 and 0.036.
- **Time:** 5–15% over *adaptive* per chunk in the reference job at lod 1 (7.6 against 7.1 ms on smooth solids, 11.0 against 9.9 on porous specimens). `fastChunk` caches each brick's mask by node, so the real job pays it once a brick node.

### Tests

- `test/chunk-core.test.js`:
  - `ruleDownsample` has the rule written again, on dense coordinates, in its stated form, and the rule cases gain two one-voxel worlds: a tilted sheet and a sphere's skin.
  - The flat sheet keeps all its cells, 64 a brick at lod 2 and 16 at lod 4.
  - The rule's promise is held on the job's own cells: every cell *adaptive* keeps is kept, every brick's projections equal its occupied cells', and the world's projection along each axis equals *any*'s at lods 1–3. The test also requires that *adaptive* opened holes in those cases, so it can't pass empty.
  - **9 mutants of chunk-core.js**, the job-core way, each held to the oracle: the tie order, the count order, an axis dropped, two axes sharing columns, x and z decoded wrong, the last cell never a best, the pass never called, and k taken as *opacity*'s. All are caught.
- `test/job-core.test.js`: `fastChunk` against `expandChunk` covers *shadow* wherever it covers every rule. Its mutant corpus gains a hollow world under *shadow*, since on solid terrain *shadow* rarely differs from *adaptive*. One new mutant ("shadow made as adaptive") makes 18, all caught.
- `npm test`: 278 of 278 pass.
- No browser suite runs *shadow*: the viewer only passes the rule to the job, which the Node tests hold.

## Questions

1. ~~**Rebuild the barbarian solid?**~~ *Decided: `--hollow` was on purpose, but 12% isn't worth doubling the acne; build solid* (Decisions, above).
2. ~~**Which fix do you want to pursue?**~~ *Decided: A* (Decisions, above). My lean was A, keeping the brick's shadow: it removes axis-aligned holes outright and costs nothing on solids. B fixes the average, C works on the assets, D changes the cut.

[BPT: I agree A, keep the brick's shadow ]

3. ~~**Should a world choose its own lod rule?**~~ *Decided: yes, through a generic ARGS section* (Decisions, §8). A file could carry *any* for an asset that's mostly sheets, so the select stops being per tab. That's one more field in the descriptor, so a vdag-core change.

[BPT: Our file will need a bunch of options, perhaps we should do a generic key/value section (strings for key and value) - perhaps call it the ARGS block ]

4. ~~**Land the script?**~~ *Done: `experiments/lod-acne.mjs`, writing [lodacne-results.md](lodacne-results.md). Oblique projections wait for fix A.*
5. ~~**Should *shadow* be the viewer's default, instead of *any*?**~~ *Decided: yes, since 2026-11-10. You compared the two on the barbarian and *shadow* looked good* (Decisions). It has no holes either, and draws fewer cells (62–97% of *any*'s on these assets; volume 1.08 against 1.16 on solids at lod 3). But it blocks exactly as much light along the axes as *any* (§9). The test was `?rule=shadow` against `?rule=any` on the barbarian: if they looked the same, *shadow* was cheaper.
6. **Oblique views.** *shadow* promises nothing for a ray at an angle: a tilted sheet can stack two cells in one column and keep only one. Measure it (oblique projections in lod-acne.mjs) before trusting it on levels full of sloped sheets?
