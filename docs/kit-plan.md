# The kit world: a plan (2026-11-03)

**Status: built** (2026-11-03), with your answers to §5: structural parts with specimen ornaments, ground and gravity on, D = 14 by default, decisions 1–9 as written. What was built and how it departed from the plan: [kit-log.md](kit-log.md). Readings and new questions: [kit-findings.md](kit-findings.md). Numbers: [kit-results.md](kit-results.md).

[nodesastuples.md](nodesastuples.md) §9 proposed three new scene types. Your answers:
- **Q1, which first:** "A (kit world) - needs to be big and impressive to explore while remaining interactive";
- **Q2, the knobs:** "I want it to be interesting looking";
- **Q7, colour:** "I think object pos to color like gamut is good enough for now".

So the brief is **big, interesting to look at, and interactive**, with the knobs secondary. Before writing a plan I built a sketch, to see what nested instancing costs and what it looks like. The sketch is [experiments/kit-sketch.mjs](../experiments/kit-sketch.mjs): a builder and a CPU ray caster for previews, with no viewer, no colour field and no tests. Most of this plan comes from what it showed.

## 1. The sketch

**How it's built.** Everything is a 4³ arrangement of the level below:
- **level 0 is a library of 16³ parts.** Eight structural ones (block, slab, beam, post, frame, shell, window, step) and four block-showroom specimens as ornaments. Or, in the `specimens` variant, sixteen specimens and nothing else;
- **each level above is a small library of assemblies.** An assembly fills some of its 4³ slots, the ones a **mask** picks (frame, cross, pillars, tower, slabs, arches, stair, corners). Each filled slot holds a part from the library below, chosen by a hash and turned by one of the 24 rotations;
- **the world is the top library's single entry.** Levels of 4 make D = 4 + 2·levels: 4,096³ with 4 levels, 16,384³ with 5, 65,536³ with 6.

A 4³ grid of nodes is two binary levels: 8 interns and then 1, with no graft and no union. A turned part is `store.transform`, memoized. Every choice is a hash of (seed, level, entry), so a kit is its descriptor.

**What it costs** (`node experiments/kit-sketch.mjs --print`; nodes after pruning):

| variant | D | side | nodes | voxels | build |
|---|---|---|---|---|---|
| specimens (16 specimens; libraries 6, 4, 3, 1) | 12 | 4,096³ | 11,434 | 514,422,216 | 125 ms |
| **struct** (12 parts; libraries 8, 6, 4, 1) | 12 | 4,096³ | **6,273** | 1,167,585,686 | 55 ms |
| struct, no turns | 12 | 4,096³ | 715 | 1,248,075,422 | 5 ms |
| struct, libraries 24, 16, 12, 1 | 12 | 4,096³ | 11,580 | 1,116,351,581 | 73 ms |
| struct14 (one more level) | 14 | 16,384³ | 7,110 | 35,283,699,631 | 62 ms |
| struct16 (two more) | 16 | 65,536³ | **7,749** | **1,115,803,911,232** | 65 ms |

**A trillion voxels in 7,749 nodes, built in 65 ms.** For comparison, the scatter world is 1.6M nodes for 1,024 specimens, and the 128³ lattice is 3M.

**Turns are where the plain DAG pays.** Without turns the struct kit is 715 nodes; with them it's 6,273, 8.8× as many, because a turned part is a new node all the way down. The Oh-labelled classes (`createClasses`, step 2's experiment) fold them back:

| variant | nodes | Oh classes (48) | mirror classes (8, SSVDAG's) |
|---|---|---|---|
| struct, turned | 6,273 | **326** | 1,622 |
| struct, no turns | 715 | 325 | 392 |
| struct14 | 7,110 | 353 | 1,793 |
| specimens | 11,434 | 444 | 2,302 |

With all 48 transforms as edge labels, **turning the parts costs one class** (326 against 325). With SSVDAG's 8 mirrors it costs 4×. No world so far had shown this. The IFS rows are symmetric by construction, and the specimens are each turned only once, at the top. The kit turns parts at every level, which is how built content is made. (§9 of nodesastuples.md cited Q16 for this. That was the wrong number: Q16 is the brick size. The labelled-edge question is step 2's, [hashcons-findings.md](hashcons-findings.md).)

**What it looks like.** The colour is the gamut of each voxel's position inside a frame a quarter (far views) or a sixteenth (near views) of the world's side. That's a stand-in for the real colour field (decision 6), which turns with the part. Four samples a pixel; the remaining speckle is the parts' 1-voxel detail, which the viewer's coarse lods average away.

The struct kit, 4,096³, from outside, and from inside at a third of its height:

![struct, far](images/kit-sketch-struct-far.png)
![struct, near](images/kit-sketch-struct-near.png)

With one more level, 16,384³. The same libraries, so the same parts recur, a level further down:

![struct14, far](images/kit-sketch-struct14-far.png)
![struct14, near](images/kit-sketch-struct14-near.png)

Specimens only: at this distance they read as coral, not structure. Up close they'd look like the lattice.

![specimens, far](images/kit-sketch-specimens-far.png)

**My reading:**
- **Nodes are no longer the limit.** With libraries this size, every size the viewer handles (D to 16) fits in under 10,000 nodes. The limits are now the streamer's: how many chunks a view needs, and how fast the jobs expand them. That's the real test of "interactive".
- **The structural parts are what make it read.** Specimens at the bottom of a kit give texture but no shape. Slabs, posts and frames give silhouettes at every scale, and each level's mask repeats them a level up.
- **It's mostly air.** At D = 12 the struct kit fills 1.7% of its cube (the frame mask keeps 32 of 64 slots, and every level multiplies). There's room to fly through it, which a lattice of solid specimens didn't have.
- **It's a cube of structure, not a landscape.** Nothing stands on anything, and the top-level frame makes the whole world a frame. A ground, and keeping the top levels upright, would make it read as built (decision 4).

## 2. Proposed decisions

| # | decision | why |
|---|---|---|
| 1 | **`kit-core.js`, pure**, imports `dag-core.js`, `specimen-core.js` and the parts. `kitDesc(over)` fills a descriptor, `buildKit(desc)` builds it by direct composition. No workers, no passes. | 65 ms at D = 16 is less than one frame at the scatter world's install. The page builds it on the main thread, like a shape. |
| 2 | **Level 0: the eight structural parts plus specimen ornaments**, `ornaments` from 0 to 16. Parts are 16³, so a kit with L levels is D = 4 + 2L. | The sketch: structure reads, specimens alone don't. The ornaments keep block-showroom in the world and give the close-up detail. |
| 3 | **Masks by level.** Small levels use the detailed masks (frame, cross, arches, pillars, slabs); middle levels the tall ones (tower, pillars, frame, arches); the top the open ones (frame, pillars, cross), so there's room to fly in. Each entry picks a mask from its level's family by hash. | It's what the sketch's struct variants do. A level's family is the main control on the look. |
| 4 | **A ground and gravity, optional, on by default:** the top level's assemblies sit on a floor (`pillars`- and `slabs`-like masks with y = 0 always filled), and the top two levels are upright (turns only about y). | This is the step from "a cube of structure" toward "built". The lower levels keep all 24 turns, which is where the Oh-class saving shows. |
| 5 | **Libraries, a size per level** (default 8, 6, 4, 3, …, 1), from 1 (one assembly per level, a pure IFS of parts) to "unique" (every slot its own assembly, up to a node budget). | This is the knob between the two extremes measured so far, all shared and nothing shared. "Unique" at D = 16 would be millions of nodes, so it needs a budget like the lattice's. |
| 6 | **Colour: the gamut of the voxel's position in its part's frame**, at a chosen level (default 2, the 256³ assemblies), turned with the part: a turned copy shows the same colours turned. The colour field (`kitColour`) walks the kit's choices top-down from the descriptor, so workers rebuild it rather than receive it (colours are named, not shipped). | Your Q7 answer, and the scatter world's `scatterColour` one level up. Repeats then show as repeated colour, which is what the uniqueness mode would have shown, so that mode is dropped. |
| 7 | **The viewer: world `kit:<seed>`**, with depth 12, 14 or 16 (default 14) and live controls like the lattice's (levels' library sizes, ornaments, ground, colour level), rebuilt on change, debounced. Permalink `?kit=…`. | Builds take tens of milliseconds, so the controls can be truly live. |
| 8 | **Tests:** `test/kit-core.test.js` holds a small kit (2 levels, D = 8) to a dense stamp of the same choices; checks ids children-first, the colour field against a dense oracle, and the prune; and `stream.test.js` pins the page's kit to Node's voxel and node counts, as the scatter and the lattice are. | The project's rule: an independent count for a new kind of world. |
| 9 | **Experiments:** `experiments/kit.mjs`, nodes, classes and voxels over the knobs; the kit as a world in `stream.mjs` (jobs per second, chunks per view at D = 16) and `rays.mjs`; a `?bench` view for your GPU. | Interactivity at D = 16 is the open risk, and these measure it. |

## 3. Risks

- **The streamer at D = 16 with content at every scale.** The testbed rows already run at D = 16, but the kit has surfaces in many more chunks. If a view needs more jobs than the workers can expand, flying will show holes until they fill. `stream.mjs` will say how many chunks a view needs; the fix, if one is needed, is in the job runner (a buried-chunk shortcut exists; a repeated-chunk cache keyed by node and lod would suit a kit, since most chunks are copies).
- **Repeats are visible.** With small libraries, the same assembly recurs every few hundred voxels. That's the point, and the colour makes it visible on purpose, but it may look tiled. The library sizes are the remedy.
- **Turned parts in the viewer's poses.** The pose colour mode uses `createClasses` on the whole store. The kit is small enough to have it (6,273 nodes), unlike the scatter and lattice worlds.

## 4. The other §9 answers

- **Q3 (a repeat's block in pass B):** "a progress spinner or something to show life". Done on this branch ([lattice3d-log.md](lattice3d-log.md) §9): the toast moves within each pass, a spinner turns even while the main thread is held, and the seconds count up. At R = 13, 128³ its longest still stretch went from 9.1 s to 0.6 s.
- **Q4 (how often):** paused, "much later".
- **Q5 (an atlas of the uniform rows):** "what are the other dimensions of the atlas?" Answered in [nodesastuples.md](nodesastuples.md) §10.
- **Q6 (shuffle the lattice's repeats):** not answered. With the kit, repeats are the subject, so I'd leave the lattice as it is.
- **Q7 (the uniqueness colour mode):** dropped; decision 6 instead.

## 5. Questions

1. **The look:** structural parts with specimen ornaments (my pick, the struct pictures), specimens only, or something else, a material or a style you have in mind?
2. **Ground and gravity** (decision 4): on by default, or should the first version be the floating megastructure of the pictures?
3. **The default size:** D = 14 (16,384³) to start, with 12 and 16 offered?
4. **Go ahead** with decisions 1–9 as written, or change any first?
