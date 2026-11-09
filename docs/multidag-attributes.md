# Many DAGs, and what a voxel carries (a research discussion, 2026-11-08)

Your answers to [colororgeneralfields.md](colororgeneralfields.md) §9 sent four questions here:

- how to store baked colour and attributes efficiently (2);
- K = 1's flat patches (3);
- a second DAG for materials (5);
- the holes coarse lods make in thin content (7).

You added: "I've been thinking a lot about multiple DAGs per scene", and "if we figure out generalized 3D attribute fields". This doc starts that discussion. It began with no new measurements; E1 and E3 have since run (§11). It lays out the shapes, what each would change, and the experiments that would decide between them. My recommendations are marked; everything else is a question.

## The short version

- **"Many DAGs" means two different things.**
  - *Side by side*, DAGs that tile space: regions of a universe, items placed in a world. [universekit.md](universekit.md) is about that.
  - *Stacked*, DAGs over the same voxels, each holding a different field: shape, what fills a volume, colour. This doc is about that.

  Both need the engine to hold more than one root at a time, so a scene of several roots should be designed once.
- **Different fields share differently**, and that's the argument for stacking.
  - Shape shares wherever geometry repeats.
  - A material label shares across large regions: the caves' sea is one label over millions of voxels.
  - A baked colour shares almost nowhere.

  A DAG over (shape, material) together has a node for every combination that occurs. Separate DAGs pay each pattern once. **My recommendation: keep occupancy a bit DAG** (everything rests on it) **and put each other field in a DAG of its own over the same space**, with the store machinery generalized to label leaves (§3).
- **A label DAG makes exact coarse reductions free.** A node's histogram of labels is a function of the node, so it shares like the node does. That makes the most common material under any coarse cell exact, at any lod (§6). That's the exact rule question 1 hoped for, for every material that comes from a label DAG. For baked per-place words it stays hard. Finding the most common value in a range of an array is a known hard problem; the prefix sums of colororgeneralfields §4 can't do it.
- **The word's material byte and the label DAG meet.** The word (version 2, RGB888 + Material8) has a material only for shown voxels. A label DAG has one for every voxel. Where a world has a label DAG, the job can fill A from it, and the renderer's material and the actors' material are then the same thing (§4).
- **The holes in thin content are a known weakness, now met in real content.** coverage-findings §3 measured it: *adaptive* keeps 0.45–0.49 of a 1-voxel sheet's coverage at lod 3. It parked per-axis *adaptive* "if the custom fields turn out to have such features", and the level and the pack's tree have them. Three fixes, on different sides of the engine (§7).
- **Five experiments would settle most of this** (§8). Each is a CPU sketch over worlds and assets we already have.

---

## 1. What one DAG gives today

| piece | what it assumes | where |
|---|---|---|
| the store | leaves are bits: EMPTY, FULL, and nodes of 8 children, interned children first | `dag-core.js` |
| a world | one store, one root, one depth | `createWorld`, `worldSnapshot` |
| colour | a named field per world (`colourOf(desc)`), or a word per shown voxel by rank (baked, not built) | `colours.js`, colororgeneralfields §4 |
| the word | 32 bits per shown voxel; version 2 (decided, not built) is RGB888 + a material byte | `attr-core.js`, attributes-q13 §3 |
| a job | reads seven nodes of one root, its stamp | stream-core §2c |
| an edit | one new root, installed in one frame (the flip) | stream-core §3 |
| an actor | `dagWorld(store, root, D)`: solid or not, nothing else | `actor-core.js` |
| a file | a graph of one or more worlds, one root each | `vdag-core.js` |

Everything that isn't shape is either computed from a name or doesn't exist. That's why the caves' sea is solid to every actor ([actors.md](actors.md) §7). The DAG only knows "something is here", and only the colour field knows it's water.

## 2. What a voxel might carry

| field | varies | shares across places? | coarse reduction | who reads it |
|---|---|---|---|---|
| **shape** | anywhere | yes, wherever geometry repeats | count (have); the per-brick rules | everything |
| **volume material**: rock, water, lava, air kinds | in large regions | yes, very well | the most common, or "any liquid" | actors, the renderer, edits |
| **surface appearance**: colour, render material | per texel (baked), smoothly (named) | baked: almost never; named: computed | colour: the mean; material: the most common | the renderer |
| **continuous fields**: distance, density, temperature | smoothly | sometimes (dagconvolutions §5: per-node fields share perfectly in the kit) | min, mean, max | actors, effects, CSG |
| **annotations**: ownership, damage | in patches, changing | when they're uniform | depends | game logic, edits |
| **items**: placed subtrees | per placement | the item does, the placement doesn't | n/a (shape is grafted) | the build |

Three things in this table decide the design:

1. **Whether a field is a function of the place or of the node.** A label is constant over a region, so equal regions get equal nodes and sharing survives. Baked colour belongs to a place, so it gets words by rank (colororgeneralfields §4).
2. **Whether its coarse reduction is a sum.** Means, counts and histograms are sums, so a node can carry them and a coarse cell adds its children's (§6).
3. **Who reads it, and where.** The renderer reads shown voxels only. Actors and edits read any voxel, inside a volume too.

## 3. Several DAGs over one space: four shapes

**A. One DAG with label leaves** (a multi-valued DAG). Leaves are labels 0–255, 0 meaning empty, and occupancy is "label ≠ 0". One walk answers both. But a boulder of stone and the same boulder of moss become two subtrees all the way up. Every node pays for the product of the shape's patterns and the label's patterns. And the whole engine (counts, the per-brick rules, brick dedup, poses, `isFull`, the tests) is written for bits. Williams' *Moxel DAGs* is this shape.

**B. A bit DAG for shape, and a label DAG per field over the same space.** Each DAG shares what it shares. A label DAG over a region of one material stops at the top: one node a level, like flat ground. A job walks both in lockstep and reads the label DAG only where it needs a label. The cost is a second walk, and a second root everywhere a root goes now.

**C. Words attached to the shape DAG by rank** (Dado et al.; colororgeneralfields §4). For per-place data with no sharing, this is the right shape: a flat array in Morton order, found by a rank walk, with exact means from prefix sums. It's not a DAG, so it doesn't share, and it isn't meant to.

**D. Attribute subtrees hash-consed beside the shape** (pairs). Each occupancy node points to an attribute node as well, and (shape, attribute) pairs are hash-consed together. It shares when both repeat together, like a kit part with its paint. It's A's product problem again, one level removed.

**My recommendation: B for labels, C for baked colour, named fields where they're computed.** *Decided: B (§10).*

- B keeps every existing invariant, since occupancy stays exactly what it is. Labels get the sharing they're good at. The second walk only happens in jobs that ask for labels.
- What has to be built:
  - `dag-core`'s interning, generalized to typed leaves. A label leaf is an id, and a label node is 8 child ids, as now.
  - A per-node label histogram, for §6.
  - `fromField` with label answers. The caves' `caveCell` already knows rock, sea and pool, so it would become the first label build.

One open choice inside B: **one store or two.** One store with typed leaves keeps one id space and one snapshot, so the tailers, prune and the files change least. Two stores keep each DAG's counts and classes simple. I'd try one store first.

## 4. What each part of the engine needs from a stack

| part | today | with a stack |
|---|---|---|
| a job | a stamp of seven nodes | seven nodes per DAG it reads. Brick dedup's key becomes (shape node, label node, lod) for pages whose words read labels |
| the word's A byte | (version 2) baked, or from a named field | **from the label DAG at the shown voxel**, where the world has one. The renderer's material and the actors' material are then the same fact |
| actors | `solid(lo, hi)` | `passable(lo, hi, kind)`: a swimmer passes water, a walker doesn't stand on it. The caves' 7% of walkers on the sea (actors.md) is the test |
| edits | a new root, one flip | a new root *tuple*: place writes shape and label together, undo keeps tuples, and the flip installs both. "Every frame draws one root" becomes "one tuple" |
| files | a ROOT and a NODE section | a root per DAG per world. Labels need a new section, which older readers skip (vdag-core's rule: new bytes, new section) |
| streaming | one snapshot and its tails | one snapshot of the shared store, or one per store, with tails for each |
| side by side (universekit §3.3) | | a region carries its stack. universekit's layers (a shared base plus a tail per region) and this are the same mechanism: several roots into one store |

The transaction rule is the one to watch. CLAUDE.md: "every frame draws one root". A stack makes that a tuple, and `frameChecker`'s `oneRoot` would check the tuple.

## 5. Storing baked attributes efficiently (questions 2 and 3)

Where colororgeneralfields left it (§4 there):

- K = 1 blocks cost 1.1–2.9 words per shown voxel.
- K = 1 shows 0.3–9% of shown voxels on a shared word: flat patches, mostly on boxy assets.
- About 80–240 MB per item at D = 12, extrapolated.
- The per-occurrence shown index, estimated at about 1.2 words per shown voxel, isn't built.

Five ways to make it smaller, roughly from least to most invasive:

1. **The exact shown index** (strawman step 2). One word per shown voxel and no flat patches. It costs a shown mask per occurrence, which is what attributes-q13 §6 decided for pages anyway.
2. **Compress the rank-ordered words.** Morton order keeps neighbours near each other in the array, so runs and small palettes per block of 64–256 words compress well. That's the idea of Dolonius et al. Colour can be lossy; the material byte can't (attributes-q13 §3).
3. **Colour as labels, when an asset's colours are few.** The Halloween pack paints from 27 swatches of a gradient atlas. Quantize each voxel to its swatch (or the swatch's few shades), and the colour becomes a label DAG, which shares like one. This only fits stylized assets, but those are what the pack and Tripo's characters are.
4. **Colour coarser than shape.** One word per 2³ of shape halves the shape's resolution in colour and divides the words by up to 8. That's K = 1's flat patches made deliberate: blocky shape, blockier paint.
5. **Item resolution matched to the texture** (colororgeneralfields §4's guideline): D = 8–10 for most items. That's the cheapest of all.

What I don't know is how 2 and 3 compare on real assets. That's E2 in §8.

## 6. Generalized attribute fields, with exact coarse reductions

When is a coarse value exact for free? When the field's reduction is a **sum** (a monoid, formally): a coarse cell's value is the sum of its children's, so a node can carry its own and the sum shares as the node does.

| field | what a node carries | coarse value | exact? |
|---|---|---|---|
| occupancy count | the count | the count | yes (have: `createCounts`) |
| colour, named | (Σ colour × count, count) per node | the mean | yes, but a named field is evaluated, not stored |
| colour, baked by rank | prefix sums over the words | the mean, in two reads | yes (colororgeneralfields §4) |
| **material, label DAG** | **a histogram of labels**, sparse: a node of one material has one entry | **the most common**, read off the histogram | **yes**, and it shares |
| material, baked by rank | | the most common over a range of words | no cheap exact method: finding the mode of an array range is a known hard problem. Sampling, as decided, or a histogram per block |
| distance | dagconvolutions §5: a field per node; the value is a min over neighbours | min | yes, but it needs neighbours, not just children |

So the exact rule for the material byte exists wherever the material comes from a label DAG. A histogram per unique node is small: most nodes hold one or two labels, and the histogram can be kept as the top few entries. The approximate rule (the most common among the sampled points) stays for baked-only materials. Experiment E3 measures how often the two disagree.

"Generalized 3D attribute fields" might then mean **a field is a DAG whose leaves are values and whose nodes carry a summary under a sum**. Labels with histograms, counts and colour sums are three instances. Distance is the one that needs neighbours as well (dagconvolutions).

## 7. Holes at coarse lods in thin content (question 7)

This is what the level and the pack's tree showed (colororgeneralfields §3). It was measured long before: *adaptive* keeps 0.45–0.49 of a 1-voxel sheet's coverage at lod 3 (coverage-findings §3, "Where it breaks: sheets"). Its cube root assumes correlation is equal on every axis, and a sheet's isn't. coverage-findings deferred the fix "if the custom fields turn out to have such features". Real assets have them.

Three fixes, on different sides of the engine:

| fix | where | what it costs | what it changes |
|---|---|---|---|
| **solidify on import**: fill below an upward ground sheet; thicken other sheets to a few voxels | the importer (`mesh-vdag.mjs`) | an import-time rule, and choosing which sheets | the asset: ground becomes solid, which actors want too. A thin sign stays thin |
| **per-axis *adaptive*** | `chunk-core.js`'s per-brick rule | a rule written four times (CLAUDE.md: `ruleDownsample`, the dense oracle, a sparse case, and `fastChunk`'s masks) | every world's coarse lods, for the better on sheets. coverage-findings has its design |
| **partial coverage** in the record's 2 spare bits | the record, the shaders | the record layout (`GLSL_DECODE`, `chunk.test.js`) | a coarse cell drawn smaller or dithered. That's Q6's parked question 3, and the last 2 spare bits now that the word's are spoken for |

These aren't exclusive. **My lean: solidify on import first**, since it's local, cheap, and helps actors. Then per-axis *adaptive*, because sheets will come from more than meshes (edits make walls one block thick).

## 8. Experiments that would decide this

Each is a CPU sketch, like the mesh sketch, over worlds and assets we already have.

| # | question | the sketch | what it decides |
|---|---|---|---|
| E1 *(run, §11)* | how well labels share | label DAGs for the caves (rock, sea, lava, air, from `cavePlan`) and the Halloween pack's swatches at D = 8–12: shapes A and B side by side (§3) | B over A, and whether colour-as-labels (§5.3) is real |
| E2 | baked storage | on the five assets at D = 10: K = 1, the exact shown index, and block palettes, in bytes | the baked format (questions 2 and 3) |
| E3 *(run, §11)* | the material's coarse rule | exact plurality from label histograms against the sampled approximation, lods 1–4, on E1's worlds | whether the approximation is good enough where labels exist |
| E4 | holes in thin content | the level and the pack: coverage under *any*, *adaptive*, *opacity* and a per-axis *adaptive*, and with ground solidified on import | which of §7's fixes first |
| E5 | two roots in the streamer | `stream-sim.mjs` with a (shape, label) tuple: stamps, flips, frame invariants | whether the transaction model holds for a stack |

## 9. Questions for you

1. **One design for both kinds?** Stacked fields (here) and side-by-side regions (universekit): design "a scene of several roots" once, or take the stack first?

[BPT: stacked first, this will build a lot of the scalfolding we need for both ]

2. **Labels: B or A** (§3)? My recommendation: B, a label DAG beside the bit DAG, in one store with typed leaves.

[BPT: B ]

3. **Which labels first?** The caves' water and lava (actors swim, walkers stop standing on the sea), or render materials for the word's A byte?

[BPT: caves' water and lava first ]

4. **Should the word's material come from the label DAG** where there is one (§4)? That makes it one fact for the renderer and the actors.

[BPT: single source of truth, one fact for two consumers sounds right ]

5. **Baked colour: exact index or compression first** (§5)? Or colour-as-labels for stylized assets?

[BPT: for our imported .glb files exact seems necessary ]

6. **Thin content: solidify on import first** (§7)? Then per-axis *adaptive*?

[BPT: solidify on import first ]

7. **Which experiment first?** My recommendation: E1 and E3 together (labels and their exact reduction), then E4.

[BPT: agree E1 + E3, then E4 ]

## 10. Decisions, 2026-11-08

Your answers to §9 (inline above):

| # | decision |
|---:|---|
| 1 | **The stack first.** It builds most of the scaffolding side-by-side regions need too: several roots into one store, root tuples in jobs, edits and files |
| 2 | **Shape B:** a bit DAG for shape, and a label DAG beside it per field, in one store with typed leaves |
| 3 | **The caves' water and lava first.** Swimmers swim, and walkers stop standing on the sea |
| 4 | **One fact, two consumers.** Where a world has a label DAG, the word's material byte comes from it |
| 5 | **The exact shown index for imported assets.** One word per shown voxel, no flat patches; compression and colour-as-labels later, if at all |
| 6 | **Solidify on import first** (§7). Per-axis *adaptive* waits |
| 7 | **E1 + E3 first, then E4** (§8) |

What follows from them:

- **The next step is E1 + E3 on the caves.**
  - Build a label DAG (rock, sea, lava, air) from `cavePlan` beside the occupancy DAG, at D = 8–12, as shapes A and B side by side.
  - Give each unique node a label histogram.
  - Compare the exact most-common material at lods 1–4 with the sampled approximation.
  - Also try the Halloween pack's swatches, if E1's code makes it cheap: a stylized asset as a second kind of label content.
- **E4 then tries solidifying on import:** fill below upward ground sheets in `mesh-vdag.mjs`, and measure the level's and the pack's coverage before and after, under *adaptive*.
- **Strawman step 2 of colororgeneralfields §8 (the exact shown index) is now the baked format's first build**, not a measurement against K = 1.
- **E5 (root tuples in `stream-sim.mjs`) comes before any label reaches the viewer.**
- **The other changes, on that path:** `dag-core`'s typed leaves, label `fromField`, and the word's A byte from the label DAG.

## 11. E1 + E3, run 2026-11-08

On the caves, D = 8 to 12. The full note is [labels-log.md](labels-log.md), and the numbers are in [labels-results.md](labels-results.md) (`node experiments/label-sketch.mjs`). In short:

- **§3's B needs air as "don't care" in the label DAG.** With air as a label, the label DAG is A itself, and B costs the shape twice (1.95× A). Masked, B is within 1.1% of A.
- **Labels are cheap in the caves either way**: 6–10% over the shape DAG. The caves have no product problem: nothing repeats in two materials, so E1 there can't show B beating A by size, only matching it.
- **Histograms are small**: 98% of nodes hold one material plus air. Under masked B only the (shape, mixed label) pairs need one, 6.4% of A's nodes at D = 12.
- **The sampled material rule fails on the surface.** It reads sub-cell centres, which are often air in a partial cell. At meanDepth 1, 14–25% of partial cells get no material, while wrong answers are under 0.02% of cells. So the exact rule is needed where labels exist, and baked-only materials should be sampled at occupied voxels.

Your answers are labels-log.md §8: masked B; materials come from a label DAG (exact) or from baked words (sampled at occupied voxels), never from a named field read at a point; and **E1b next** (the kit with materials per part, slot and assembly, then the Halloween pack), before typed leaves and E4.

## 12. E1b on the kit, run 2026-11-08

The full note is [labels-kit-log.md](labels-kit-log.md), and the numbers are in [labels-kit-results.md](labels-kit-results.md) (`node experiments/label-kit.mjs`). The kit painted four ways: a material per part, per assembly, per slot, and per placed assembly.

- **§3's argument holds where there is a product.** With materials per slot or per placement, A is 2.7–6.2× the shape at 8 materials and keeps growing with more (347,074 nodes at 255). Masked B adds 6–53% to the shape whatever the count. At D = 12–16 and 8 materials, B is 0.18–0.57 of A.
- **Where labels follow the parts (one material per part), B is 1.25–1.73× A.** A label DAG costs about the shape's nodes above the scale where labels are uniform. In the kit that is the arrangement, which the label DAG copies node for node from level 6 or 7 up. The caves had almost none above that scale.
- **Histograms:** a few thousand pairs, but up to 38% of A's nodes hold five or more materials. A top-three histogram would lose here.
- **Coarse rules:** cells mix from the part's scale up and close to ties. The centre rule names nothing in 4–48% of cells at meanDepth 1, and the first-voxel (baked) rule is wrong in 70–88% of mixed cells once its sub-cells are bigger than a part. The exact rule is the one to use.

Decided (labels-kit-log §6): **B stays**, its cost where labels follow the parts accepted for the bit DAG's sake. **Per-voxel values are the default and the easiest path, and the kit keeps its savings** (decision 2, as confirmed): colour is RGB words per shown voxel, labels are for materials, and worlds built from parts keep their named colour, with a label on the reference (child, turn, material) as a later compression in the label layer, never on the bit DAG's own references. **The Halloween pack is next**: a mesh label classifier (nearest triangle's swatch) and a rule for closed shells' insides.

## 13. E1b on a mesh asset, run 2026-11-08

The full note is [labels-mesh-log.md](labels-mesh-log.md), and the numbers are in [labels-mesh-results.md](labels-mesh-results.md) (`node experiments/label-mesh.mjs`). The Halloween pack's 27 atlas swatches stand in for materials.

- **The classifier is exact**: each voxel takes its nearest triangle's swatch, found top down by candidate lists, and agrees with an independent oracle everywhere it was checked.
- **No product, so B ≈ A**: 0.84–0.96 of A with the nearest-swatch fill, 1.04–1.10 with an INTERIOR label.
- **Closed shells' insides are 87% of the occupied voxels at D = 12.** Filling them with the nearest swatch costs half the label nodes of an INTERIOR label. Its coarse plurality stays within 1.4% of the skin's up to lod 6. An INTERIOR label would be the plurality of 37–78% of cells unless every reduction skips it.
- **The baked first-voxel rule does well here**, as predicted for imported assets: wrong in 11–20% of mixed cells at meanDepth 1, losing under 2% of voxels up to lod 6.

## References

From memory, to be checked before anything leans on them:

- Kämpe, Sintorn, Assarsson. *High Resolution Sparse Voxel DAGs.* ACM TOG (SIGGRAPH) 2013. The DAG itself, geometry only.
- Villanueva, Marton, Gobbetti. *SSVDAGs: Symmetry-aware Sparse Voxel DAGs.* I3D 2016. The Oh-labelled sharing dag-core uses.
- Dado, Kol, Bauszat, Thiery, Eisemann. *Geometry and Attribute Compression for Voxel Scenes.* Eurographics 2016. Attributes decoupled from the DAG, in an array addressed by a rank walk: shape C.
- Dolonius, Sintorn, Kämpe, Assarsson. *Compressing Color Data for Voxelized Surface Geometry.* I3D 2017. Compressing that array by blocks and palettes: §5.2.
- Williams. *Moxel DAGs: Connecting Material Information to High Resolution Sparse Voxel DAGs.* Master's thesis, 2015. Materials in the DAG's leaves: shape A.
- Careil, Billeter, Eisemann. *Interactively Modifying Compressed Sparse Voxel Representations (HashDAG).* Eurographics 2020. Editing a DAG in place.
- Molenaar, Eisemann. *Editing Compressed High-resolution Voxel Scenes with Attributes.* Eurographics 2023. Edits that keep attributes.

## How far to trust this

| | |
|---|---|
| **Quoted, measured earlier** | *adaptive* on sheets (coverage-findings §3); K = 1's words and patches, and the prefix sums (colororgeneralfields §4); the kit's per-node fields (dagconvolutions §5); the sea under walkers (actors.md) |
| **Measured since (§11)** | label histograms being small (§6); separate DAGs costing no more than combined ones, on the caves |
| **Measured since (§12)** | separate DAGs sharing better than combined ones where a shape repeats in several materials (§3), on the kit; and worse where labels follow the shape's parts |
| **Measured since (§13)** | the same on a mesh asset: about even, since nothing repeats in two materials; the cost of a closed shell's inside under two rules |
| **Reasoned, not measured** | colour-as-labels on stylized assets (§5.3) |
| **From memory** | the references; "the mode of an array range is hard" (true in general, with sub-linear but not constant-time structures) |
| **Not built** | everything in §3–§8 but E1 and E3's sketch and the caves' label classifier |
