# Refreshing the DAGs & Kits explainer

Asked for on 2026-11-28, after the LOD explainer's refresh ([lod-refresh-plan.md](lod-refresh-plan.md), PR #167): "is the dagskits explainer out of date too?", then "yes, refresh it like the LOD one". [dagskits-explainer.html](../dagskits-explainer.html) was written on 2026-11-04 (4451bd3). It was touched once, the next day, for the ornament library (7d289fd), and not since. It has no notes doc of its own yet. The LOD, renderer and colour explainers each have one.

**What changed a decision:** the page's last section describes a universe that was never built. §9 shows universekit.md's *proposal*: a universe tree whose top levels are computed from a hash, region roots at level 16, and real DAGs below them. It calls this "a discussion starter, not a plan", and says "today a world is one store, one root and one depth". What was built (universe-plan.md, PRs #117–121, 2026-11-19) is the other road: each world is its own DAG, drawn as an **instance** with a transform, never baked into one universe DAG. One cut runs over the forest. The endless lattice is a function of (seed, i, j), with a rolling origin. So the refresh rewrites §9 around instances. It also adds the DAG-side reason instances won: a placement baked into a DAG pays for every level its offset or turn cuts (scenegraph.md §11). That is §3's turned copies again, at the scale of a whole world. Two sentences are also wrong now. §9's verdict says float64 counts are "not exact here, but nothing needs them exact". `isFull` exists because a job did need them exact (edit-log.md §2, the day after the page). And the page's "kit default" D = 14 is kitDesc's, while the viewer has opened the kit at D = 8 in level-1 frames since 2026-11-14.

## What's out of date

**Now false.**

1. **§9's universe tree** (the SVG, the "layers" paragraph, "today a world is one store", the ruler's "universe, proposed" at D = 24 and "D = 32 universe"). Built instead: instances (`universe-core.js`), `selectForest`, the nine-tile demo `universe:<seed>`, the endless lattice `endless:<seed>`, worlds built in world workers, a rolling origin that keeps every coordinate under 4,608. Layers (Q7) are still unbuilt.
2. **§9's verdict past D = 29**: "Counts are Float64, so not exact here, but nothing needs them exact." Past level 17 a count can't tell a full node (`isFull`, `COUNT_EXACT_LEVEL`).
3. **The kit's default.** The lab, the header and §9's ruler call D = 14 "the kit default". It is kitDesc's and the experiments', but the viewer opens at D = 8 with colour level 1 (`KIT_OPENING`), the endless lattice's kits are D = 8 (`ENDLESS_KINDS`), and the menu offers D = 6 and 8 (`KIT_LIMITS.D` starts at 6, kit-log §9). The lab only offers 10–16.
4. **"`stream.test.js` pins the D = 10 kit"** (§6): it's `test/browser/stream.test.js` and `test/kit-core.test.js` (and `vdag-core.test.js`'s fixture).

**Missing.**

5. **Placed copies** (scene-core's `bakeScene`, scenegraph.md §11, the one log's drops). A copy shares every level below the largest power of two dividing its offset; a turn pays most of a copy once; contact costs. That is what decided instances for universes (universe-plan §1's table).
6. **The store under edits** (§2): edits and drops intern new nodes into the live store, which only grows. The snapshot and tailer carry them to workers, and `prune` is what a save or an import does (`flattenThis`, `importSteps`). §2's "every chunk worker gets a copy of the store" is now "a snapshot and its tail".
7. **Where to read**: no source references, no rules table, no reading order, and no named commit. The LOD and colour explainers each end with one (`.ref`s looked up as the page loads).

**Unchanged, as far as read:** §1's hash-consing, §3's turned copies and labels (the DAG the workers walk is still plain; `createClasses` only measures), §4's slot grids and Morton digits, §5's parts, masks and grounds (kit-core's plan code is unchanged since 7d289fd; only the D = 6 limit and `kitGround` were added), §7's costs, §8's colour frames (two-scale colour (c) is still decided and unbuilt: open-questions.md).

## Plan

0. **Smoke run.** Every section scrolled into view headless, exceptions, console errors, the read-outs and verdicts recorded.
1. **The kit's depths and defaults.** D = 6 and 8 chips in the lab; the viewer's opening kit (D = 8, level 1) named beside kitDesc's D = 14; the pins named where they are.
2. **A new §9: placed copies.** Live: a D = 8 kit (an endless-lattice cell's world) baked twice into an empty world by the real `bakeScene`, the second copy moved by Δ and turned. Read out the nodes the second copy adds, level by level, against the first copy's own. **A live check:** below the largest power of two dividing Δ, the second copy adds no node at any level (scenegraph §11's rule). Then the instance: the same copy as a transform, zero nodes, its `turnMatrix`. Old §9 becomes §10.
3. **§10 rewritten: the universe as built.** A new picture (worlds as instances on a plane, the chunk cache keyed by world and chunk), and a live map of the endless lattice from universe-core's own `endlessOf`, `districtOf` and `cellOf`: districts, kinds, parks, a hovered cell's world key, turn and scale, and cells against distinct worlds over a large square (the log's 40,000 cells → 5,179 worlds, re-measured). Click a kit, city or dungeon cell to build its world with `buildTile` and read its nodes and time. The ruler's marks redone: the kit's 6–16, level 17 (`isFull`), the ray path's float32 eye near D = 20, the walker's world at 2^22, ivec3 at 30, and the endless lattice off the ruler (no coordinate grows). Its verdicts corrected.
4. **§2: the store under edits**, a paragraph and a ref: the one log, snapshot and tailer, and where `prune` runs now.
5. **A new §11: the rules and where to read** (as the LOD explainer's §12): each rule with its why and the test that holds it, a reading order with line numbers looked up as the page loads, and what the page leaves out. The footer names the commit.
6. **Re-measure and write up.** A new [dagskits-explainer.md](dagskits-explainer.md), led by a two-paragraph summary of what changed; modules.md's entry; docs/README.md; CLAUDE.md's "(the last three have a docs/*-explainer.md)"; the front page's card text and thumbnail (`node test/browser/index-shots.mjs index dagskits`).

Done as for the LOD explainer: one branch (`feature/dagskits-refresh`, which holds this plan), a commit per step, every new stage driven headless and screenshotted, a live check wherever the page claims the engine does something. One PR, merged by the user's say-so.

## Progress

0. **Smoke run** (2026-11-28): the old page ran clean in headless Chrome on the GPU at 1280 × 900, every section scrolled into view: no exceptions, no console errors, no refs (it has none). Its live numbers match its prose: the lab's D = 14 kit 6,261 nodes (6,270 built, 9 pruned), 353 Oh classes, 86.00 G voxels, built in 37 ms; §7's no-turns 741 nodes and 351 classes, ground off 7,110, no ornaments 3,449; §3's motif 45 → 11.
