# Refreshing the colour fields explainer

Asked for on 2026-11-28: "our color-explainer.html is a little bit out of date, please [find the] missing pieces and present a plan of action to update". [colorfields-explainer.html](../colorfields-explainer.html) was written on 2026-11-10 ([colorfields-explainer.md](colorfields-explainer.md)). Since then the only change to it was 49d38bd, which reworded §1's and §9's cards and rows for the one log. Everything else that moved colour since then (the one log, editing a saved world, saving an edited world, A″, three new world kinds, universes) isn't on it.

**What changed a decision:** §7 and §8 are not just incomplete, they say things that are now false. They run on the old edit and scene logs (kept only as `one-log.test.js`'s oracles), and their bullets say a baked world can't be edited, nothing can be dropped into one, and blocks and drops can't share a world. All three stopped being true between 2026-11-12 and 2026-11-27. So the refresh starts with those two sections rather than adding new ones round them. Two choices were put on 2026-11-28. On `editedField`, the plan first proposed dropping it from §7. Then the edit-saved plan's Q5 turned up: answered the day before, it keeps `editedField` as this page's teaching wrapper. So §7 shows it as the idea and runs its stage on the one log, with the two held equal live. The dungeon, the city and math were to be table rows unless cheap to build, and all three build in 10–80 ms, so they're lab worlds too.

## What's out of date

**Now false.**

1. §7 runs on `createEditLog` + `editedField`. The engine colours blocks through log-core's `createOneTable` → `sceneField(base, list, blocks)`. `editedField` is now only this page's. "No baked world can be edited today (files open as views)" is false since PRs #162 and #163.
2. §8 runs on `createSceneLog` / `createSceneTable`, and says:
   - "the scene field has no mean, and refuses a parent that has one … nothing can be dropped into a baked world yet". False since option A: `sceneField` keeps the base's `mean` (docs/edit-saved-plan.md);
   - "blocks and drops in one world are refused … the runner throws". False since the one log (docs/onelog-plan.md): both kinds are ordered by `seq` in one log, and the latest wins across kinds;
   - "anything that wraps it has to pass it on (editedField does)".
3. §13: "a table follows the log by epoch and count" names `scene-log.test.js` where it should name `one-log.test.js`. Reading-order row 6 points at `createEditLog`, not log-core's `createOneLog` / `createOneTable`.

**Missing.**

4. The one log: 8-int32 ops, `BLOCK` and `DROP`, `seq`; a break colours nothing; "latest" counts from op 0 on both sides.
5. Who owns a coarse cell. A: a drop owns by any voxel in the cell, a block by the cell's centre. A″ (2026-11-27): a block owns as a drop does, through the block table's `latestIn`. The row of 2³ blocks that went brown at lod 2 is the picture (edit-saved-log §5).
6. Editing a baked world: a chunk no op painted keeps the base's bytes; a named child dropped into a baked world is asked once per coarse cell, so its bands jump at lod 3 (A′ not built).
7. Saving an edited world (`flatten-core.js`): sampled from the one log's table over the base, 6 bits (`FLAT_BITS`), a skin of at most 2²⁶ (`FLAT_MAX`), no undo across the save. The point road stays for the eyedropper.
8. §4's table has no `dungeon`, `city` or `math` row.
9. Universes: each instance has its own field, and from lod 2 the shader mixes in a tint for each world (`tintOf`, `uTint`, applied before the shade). §10 doesn't have it.
10. Where else baked words come from: `convert/` (.ply vertex colours, the .vox palette) and `vdb/`, and export's gamut and 8-bit .glb the other way. "What this page leaves out" names only mesh-asset.

**Stale numbers.** Every figure in colorfields-explainer.md is from one run on 2026-11-10. The ground crust has moved since (shapes.mjs `CRUST` 64 → 8 → 2), so the trap's ids (1067 → 1072), the drop into rock (2804), the ns per field call and §12's timings all need another run.

**Still current, checked.** §10's shade copy: `GLSL_SHADE` gained only `uTint` (which a plain world never sets). §5's `walkTrace` is checked live against `cellAttr`. §10's colour-mode table matches the viewer's menu.

## Plan

0. **Smoke run.** Every section scrolled into view headless (`test/browser/harness.js`, `scroll-behavior: auto` first), exceptions, console errors and unresolved `.ref`s recorded.
1. **§7 and §8 move to the one log.** `createOneLog` + `createOneTable` in place of the old logs and `editedField`. The log table gets a `seq` column. The trap (red, break, blue) stays with real ids. Blocks and drops share one world, so "latest wins across kinds" can be clicked. The false bullets are rewritten.
2. **A new stage: who owns a coarse cell.** A lod control and a "centre / any voxel" switch (A against A″) on a row of small blocks: the brown row made and fixed on screen.
3. **A new section: edit a baked world, then save it.** §6's ball as the base. Place and drop, with a live check that every unpainted chunk's bytes equal the base's. Then `flatten` → `writeVdag` → `readVdag` → edit again.
4. **§4:** rows for dungeon, city and math (chips only if one builds in under a second at the lab's size).
5. **§10:** the universe tint in the shade arithmetic.
6. **§11:** a flattened world's file in the file table.
7. **§13:** the new rules with their tests (the one log, a drop is an edit, a follower throws, a baked base keeps its mean, A″), test names, reading order (log-core, flatten-core, scene-core's A″ comment).
8. **What the page leaves out:** convert/, vdb/, export.
9. **Re-measure and write up.** The numbers again, colorfields-explainer.md refreshed (led by a two-paragraph summary of what changed), modules.md's entry, the front page's thumbnail (`index-shots.mjs`).

One branch, `feature/colorfields-refresh`, one PR.

## Progress

All steps done 2026-11-28, on `feature/colorfields-refresh`:

0. **Smoke run**: the old page ran clean (53 refs, no errors); the trap's root had moved from 1067 to 1151, so the notes' numbers were stale as expected.
1. **§7 and §8 on the one log** (0da2745). §7: `createOneLog` + `createOneTable`, the eight words an op shown, `editedField` held to the engine's field (0 voxels apart on four slices after places, a break, an undo and a new place). §8: drop, block or break; the owner read-out is one more `sceneField` with every op coloured by its number; starts with a block and a drop over its corner (212 voxels the block's, 44 the later drop's).
2. and 3. **§12, a baked world edited and saved** (9d23073). Option A is the real `sceneField` with a table whose `latestIn` asks the centre. A row of blocks side by side didn't show A's bug, since every 4³ cell held an odd block, and the odd one holds the centre. Spaced one to a cell, it shows. The save check first compared every word and failed on the seam tails (225 of 371). flatten-core promises lod 0's records and the skin's words, not the tails', so that's what it checks now.
4. **Dungeon, city, math** (2a71b66): table rows and lab worlds; the city at 512³ with its slice where the buildings stand.
5. and 6. **Tint and a flattened file** (f12e651). The flattened unedited ball is the six-bit baked file to the byte.
7. and 8. **Rules, reading order, what's left out** (309065e): fifteen rules; log-core, `ownerOf`, flatten-core in the reading order; convert/, vdb/ and export/ named.
9. **Numbers and notes**: [colorfields-explainer.md](colorfields-explainer.md) re-measured and rewritten, modules.md's entry, docs/README.md, the front page's thumbnail.
