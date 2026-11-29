# The DAGs & Kits explainer

**Refreshed 2026-11-28** ([dagskits-refresh-plan.md](dagskits-refresh-plan.md), branch `feature/dagskits-refresh`). **What changed a claim:** the page's last section showed a universe that was never built. Its §9 drew universekit.md's proposed universe tree (computed top levels, whole worlds as leaves at level 16, one DAG over a shared base) and called it "a discussion starter, not a plan". The engine took the other road on 2026-11-19: each world keeps its own DAG and is drawn as an instance. So §10 now shows the universe as built, with a live map of the endless lattice from universe-core's own `cellOf`. A new §9 measures, with the real `bakeScene`, the reason instances won. Measuring it changed a second claim. scenegraph.md §11 says "a turn pays most of a copy" (86–87% for the knight). For a kit placed beside a kit, a turn about y costs **8%**, and nothing at levels 1–4, because the kit already holds its parts in all four turns about y. Lying down it costs 69%, mirrored 56%. The rule is "a turn pays for every node the store doesn't already hold in that turn". The knight was the case that holds none. Two sentences were plain wrong: the ruler's "counts are Float64 … nothing needs them exact" (`isFull` exists because a job did), and "the kit default" for D = 14 (kitDesc's; the viewer has opened at D = 8 since 2026-11-14).

The rest of the page held up. Its live numbers (6,261 nodes and 353 Oh classes for the D = 14 kit, §7's four variants, §3's 45 → 11) came out as the notes give them. kit-core's plan code is unchanged since the ornament library (7d289fd), and two-scale colour (c) is still decided and unbuilt. Besides the two new sections, the refresh adds D = 6 and 8 to the lab, with a street eye that's raised out of solid rock as the experiments raise theirs. §2 gets a paragraph on the store under edits: append-only ids, undo as an old root, tails on the jobs' port. §11 adds the rules with the tests that hold them, and a reading order whose 19 line numbers are looked up as the page loads. Every number below was measured on 2026-11-28 in headless Chrome on the GPU.

---

Asked for on 2026-11-04, after the octree §10 "Radix Array" companion: "a dagskits-explainer.html (high quality and informative)". So [dagskits-explainer.html](../dagskits-explainer.html) explains the DAG and the kit world in that page's style: dark, mono headings, canvas demos. Its numbers come from the real cores, built in the tab. It's the companion of [renderer-explainer.html](../renderer-explainer.html) (what the renderer does with a DAG) and [lod-explainer.html](../lod-explainer.html). Serve the folder (`npm run serve`). It had no notes doc until this refresh.

## What's on it

| § | What it shows | What runs |
|---|---|---|
| 1 | Hash-consing: paint a 32×32 grid, watch the store of unique nodes and how often each is used | **a 2D model** (quadtree) |
| 2 | The store only grows: every id in order, dead ones hollow, prune; children-first ids; the store under edits (one log, tails, where prune runs now) | **a 2D model** |
| 3 | Turned copies: sixteen copies of a motif, nodes per level plain, under mirrors and under the full group; the label arithmetic | **a 2D model** (D4 for Oh) |
| 4 | Two binary levels make a 4³ slot grid: hover a slot, see its intern; Morton digits | the page's drawing |
| 5 | The library: kit-core's `PARTS`, ornaments (`ornamentOcc`), `MASKS`; which masks each level may pick; the ground; D = 4 + 2L, D = 6 one level, which D each place uses | kit-core's own tables |
| 6 | The kit lab: a real kit at D = 6–16, any seed, libraries, ornaments, ground and colour level, ray-cast on the CPU and coloured by `kitColour`; the plan walk under the pointer | `kitDesc`, `kitPlan`, `buildKit`, `kitColour`, `createCounts`, `createClasses` |
| 7 | What a kit costs: the lab's kit rebuilt four ways with nodes and classes; kit-results.md's library chart; why a cache of copies wouldn't pay | `buildKit`, `createClasses` (OH48, MIRROR8) |
| 8 | Colour frames, and why far views go grey; two-scale (c) as decided-not-built | **a 2D model** |
| 9 | **Placed copies.** Two copies of `kit:1` (D = 8) baked into an empty D = 10 world: nodes by level, the first copy on or off the grid, Δx 256–512, five turns; the same copy as an instance (0 nodes, its `turnMatrix`); a live check of the alignment rule | `bakeScene`, `frameOf`, `turnMatrix` |
| 10 | **Universes as built.** Instances in a picture; a live map of the endless lattice (districts, kinds, a world's other cells on hover, the window outlined, a click builds the world); the rolling origin; the depth ruler with the engine's marks | `endlessOf`, `districtOf`, `cellOf`, `cellsAround`, `buildTile`, `tileGrounds` |
| 11 | Eleven rules with their why and the test that holds each; a reading order with line numbers looked up as the page loads; what the page leaves out | `fetch` of the sources |

## Decisions

1. **The DAG first, then the kit.** §1–4 are about any hash-consed DAG and teach in 2D. §5–8 are the kit, a way of making content that gives the DAG almost nothing new. §9–10 are what happens when worlds are put together.
2. **The 2D models say they're models.** §1–4 and §8 are the same algorithms with 4 children instead of 8 and D4 instead of Oh. They run in a plain script with no imports, so they work opened from disk; the rest needs the folder served, and says so if it isn't.
3. **D = 14 stays the lab's opening kit** (2026-11-28). It's kitDesc's default, kit-results.md's and the experiments', and every number in §7 and the header is about it. The viewer's D = 8 is a chip marked "the viewer's", and picking it drops the colour level to 1, as the viewer opens.
4. **§9 bakes in one store** (2026-11-28). The first copy alone, the second alone and both are baked into one store, so equal content is an equal id and "not in the first copy" is a set difference by level. The percentage is of the second copy's own nodes: off the grid a copy has more nodes than the world it copies (2,983–3,222 against the kit's 963), so a percentage of the first would pass 100%.
5. **The universe is a map of the lattice, not a fly-through** (2026-11-28). Drawing instances is the renderer explainer's §11, and the cut over a forest is the LOD explainer's §2; both are linked. This page shows the DAG side: which worlds the cells name, how often a world repeats, and what one costs to build.
6. **Sections start when first seen.** The lab builds at load (the page opens on it soon), §9 and §10 when they come near the screen (`whenSeen`).

## Numbers it surfaced

Measured 2026-11-28 (headless Chrome on the M2 Max's GPU, 1280 × 900), unless marked.

- **The lab, unchanged since the first version:** the D = 14 kit is 6,261 nodes (6,270 built, 9 pruned), 353 Oh classes, 86.00 G voxels (1.96%), built in 36–37 ms. §7: no turns 741 nodes and 351 classes, ground off 7,110, no ornaments 3,449; SSVDAG's mirrors 417 → 1,574. §3's motif: 45 nodes plain → 16 under mirrors → 11 under the full group.
- **The small kits:** D = 6 is 357 nodes (555 built, 198 pruned), 77 classes, 56.2 K voxels (21.4%); D = 8 is 963 nodes (988 built), 223 classes, 1.73 M voxels (10.3%), built in 3–4 ms. D = 10 is the pinned 3,092 nodes and 76,250,785 voxels, 290 classes.
- **The alignment rule held in all 20 upright cases** (ten Δ from 256 to 512, the first copy at 0 or 5). With the first copy on the grid, the share of the second copy's nodes that aren't the first's: Δ = 257 84.8%, 258 82.4%, 260 50.7%, 264 35.6%, 272 20.6%, 288 5.5%, 320 1.5%, 384 0.5%, 512 0.1% (the root). The knight's, on flat ground (scenegraph §11): 257 84%, 258 85%, 260 34%, 264 8.6%, 272 1.9%, 320 0.1%, 512 0.0%. The kit's fall more slowly from 260 on. They aren't the same measure: here the share is of the placed second copy's own nodes, which grow off the grid (1,421 at Δ = 260 against 965 aligned), and there it was of the knight's. Read both for the rule, not for the size.
- **Off the grid a copy grows:** the kit's 963 nodes are 2,983–3,222 placed at (5, 0, 5) or (5 + Δ, 0, 5), and the second copy's shares follow the same rule (87.9% at Δ = 257, 11.1% at 272).
- **Contact:** at (5, 0, 5) and Δ = 256 the two copies touch. The second has 3 nodes of its own, but 303 are new in the scene, where the copies meet. On the grid at Δ = 256 they touch too, but along a level-8 face, which cuts no node below it: the 2 new nodes are the level-9 node holding both and the root.
- **Turns, at Δ = 256:** about y 77 of 965 nodes (8.0%), the other y turn 61 (6.3%), none at levels 1–4; lying down 663 (68.7%); mirrored in x 539 (55.9%). Upright, 2.
- **The endless lattice, seed 1:** 200 × 200 cells round (0, 0) draw on 5,156 distinct worlds, 6.6 cells a world: kits 12,236, cities 10,398, dungeons 4,971, the scatter 3,428, math 3,233, parks 5,734. 40,000 `cellOf` calls take 18–23 ms. The universe log's 40,000 cells → 5,179 worlds (step 5) predate the math world joining the lattice. In view (2,075 cells), 291 worlds; the window, 69 cells and 15 worlds.
- **Built by a click:** `kit:18340` 996 nodes in 4 ms; `scatter:3` 32,339 nodes in 910 ms, its ground at y = 195.

## What isn't the repo's own code

- The 2D models (§1–4, §8), and §4's slot drawing.
- The lab's CPU ray caster: `experiments/kit-sketch.mjs`'s tracer, without allocations. It draws one ray a pixel at full detail, where the viewer would draw coarse lods; far views sparkle for that reason.
- `emptyBox` and `clearStreet`, the lab's street eye raised out of solid rock as `kit.mjs` raises its own (there with stream-core's `clearance`).
- §9's counting by level (`byLevel`, one sweep down the ids from the root) and the turned copy's "levels held" read-out. The bakes are the real `bakeScene`.
- §10's map drawing and its 200 × 200 tally. Each cell is the real `cellOf`; the window is the real `cellsAround`; the build is the real `buildTile`.
- §10's ruler marks, written from their sources: `KIT_LIMITS.D`, the viewer's `KIT_OPENING`, `COUNT_EXACT_LEVEL`, `CLAY_LIMITS.D` and the clay menu, clay-log.md §3's measured float32 eye, `universeWorld`'s 2^22, ivec3. A change to any of those doesn't reach the ruler.

## How it was checked

There's no test file. As with the other explainers, it was checked with `test/browser/harness.js` and throwaway scripts in headless Chrome on the GPU, at 1280 × 900:

- every section scrolled into view and screenshotted, with no exceptions or console errors, before the refresh and after each step;
- every `.ref` resolved to a line (19 of them; the old page had none);
- driven controls: the lab at D = 6, 8 and 10 in the street and outside views; §9's ten Δ with the first copy at 0 and at 5, and its five turns at Δ = 256, 258 and 512; §10's map hovered and clicked (a kit and the scatter built), the seed, and the ruler at D = 8, 17, 18, 23 and 30.

**Safari:** you ran the refreshed page in Safari on 2026-11-28 and it worked. **Not checked: Firefox.** A scatter or math cell takes about a second to build on the main thread when clicked, and the page doesn't say so until the tooltip does.

## Open

Nothing needs a decision. One note for the record: scenegraph.md §11's "turns are the expensive freedom" holds for a child the parent has never seen turned. A world that already holds its parts in the turn you place it in (any kit about y) pays only for what's above them.
