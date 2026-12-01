# What's ours: the engine against TSVDAG and the published DAG work (2026-11-30)

*You asked whether anything in our implementation is unique: which parts advance the state of the art and which are only implementation details, and how we stack up. "TSVDAG" here means the paper: Molenaar & Eisemann, [*Transform-Aware Sparse Voxel Directed Acyclic Graphs*](https://doi.org/10.1145/3728301), Proc. ACM CGIT 8(1), article 11, May 2025 (i3D 2025, best paper; CC BY 4.0). I read it in full (the TU Delft repository copy). OpenAI's tsvdag code, which builds on it, was reviewed on 2026-11-28 in [astravdag.md](astravdag.md). Everything else is held against the papers our docs already cite: Kämpe et al. 2013 (SVDAG), Villanueva et al. 2016 (SSVDAG), Dado et al. 2016, Dolonius et al. 2017, Careil et al. 2020 (HashDAG), and Molenaar & Eisemann 2023 and 2024. **This isn't a literature survey.** "New" below means "not in those papers". I haven't searched the rest of the field (game engines, GigaVoxels-style streamers, recent i3D/HPG work), so treat every candidate as a candidate.*

**Answered 2026-11-30: a learning excursion, nothing claimed and nothing built.** You read this as a study of a field that was new to you, and you don't hold anything here to be *new*: "I don't feel we have anything that I would call `new` except for my new knowledge in a topic I knew little about at the start." So §4.1's candidates stay notes, not claims, and no survey follows (Q2). Labels stay out of the engine and out of the file. They would mean a new `.vdag` encoding, which we resist for now (Q1). Both questions are closed.

**Nothing changes a decision, but one claim in our own notes needs a correction.** TSVDAG's practical transform set is mirrors combined with axis permutations ("S+A"), "the symmetry group of the cube and the octahedron". That is exactly Oh, the 48 elements `createClasses` counts. So **full Oh labels aren't ours.** They were published in May 2025, 17 months before our hash-cons experiment (2026-10-09). ifsandwhats.md §1 and hashcons-findings §1 compare Oh with SSVDAG's 8 mirrors as if that were the frontier, and it wasn't. Our construction differs from theirs (§2) and has their fix to SSVDAG built in, but it's the same idea, reached independently. On the thing TSVDAG is about, compressing a static DAG, it is ahead of us: it stores the labels, encodes them in a pointer scheme a GPU can traverse, adds translations, and traces 64K³ scans. We count classes and store a plain DAG (§5).

**What does look new is everything TSVDAG declares out of scope.** It is static (its translation search takes hours), geometry only, with no lod, no streaming, no editing and no colour, and it runs in CUDA. Our candidate advancements are at the level of the system, not the encoding. (1) Derived GPU data is keyed by DAG content: a rule that a brick's cells are a function of its node and lod, plus seven-node stamps, makes the chunk cache and the ray brick atlas content-addressed. (2) Lod rules are chosen per 8³ brick so that property holds, and they were measured against content. (3) The hash-consed store is replicated to workers by an ordered tail of interns, with edits as one-log transactions. (4) A cost model picks raster or ray per chunk. Two measured findings also complement TSVDAG's results. On content made by folding and turning, Oh labels are worth 8.8–47×, against TSVDAG's 16–22% on scans. And for content we generate, aligning it at build time does what their translation search does, at no cost. §4 itemizes everything; §6 compares the two side by side.

## 1. TSVDAG in one page

What the paper does, in its own terms:

- **Scope.** "Static Sparse Voxel Directed Acyclic Graphs", binary occupancy, 4³ leaves as 64 bits. Attributes are left to the decoupled schemes (Dado, Dolonius, Molenaar 2023).
- **A fix to SSVDAG** (§3.4). SSVDAG keeps a 3-bit invariance mask (x, y, z) and assumes the three are independent. A grid can be invariant under xy without being invariant under x or y, so SSVDAG misses some duplicates. A 7-bit mask fixes it, and gains "a couple percent".
- **A general framework** (§4.1). Any transform that is a permutation of a node's eight children, applied recursively, can label an edge: 8! = 40,320 of them. Nodes are clustered by child addresses, then tested exhaustively against earlier nodes in the cluster. Each canonical node keeps a temporary invariance bitmask.
- **The practical subset is Oh.** Mirrors × the 6 axis permutations = 48 elements. At 16K³ it comes within 0.2–3.6% of the nodes all 8! give (their Table 1). It is closed under composition and inverse, as a subset must be.
- **Translations** (§4.2). These are "destructive" translations: voxels shifted out of a subtree vanish. Only subtrees up to 16³ (levels 2–4) are searched, with a per-voxel hash computed one axis at a time, like a separable filter. That brings the search from O(NV²) ("weeks") down to O(NV): "a couple of hours for a 64K³ scene", against under a minute for S+A. Each subtree keeps a single parent, so chains force some duplicates.
- **Pointer encoding** (§5). Variable 16/32/48-bit pointers. A Transform ID (the reorder element plus a 3-bit "zero translation on this axis" mask) is Huffman-coded with limited length, followed by 5 bits a non-zero translation axis. A per-level table of 64-bit pointers is filled greedily for frequent or long pointers. A 16-bit header holds eight 2-bit pointer lengths, and child access is a popcount.
- **Results** (64K³; Bistro, Bunny, Crown, Citadel, Lucy, Dragon; 6–39 billion voxels):

  | | nodes vs SSVDAG | memory vs SSVDAG |
  | --- | ---: | ---: |
  | S (their fixed SSVDAG) | −2 to −8% | −4 to −10% |
  | A (axis permutations only) | +1 to +6% | −1 to +2% |
  | S+A (Oh) | −16 to −22% | −14 to −20% |
  | S+A+T (Oh + translations) | −27 to −50% | −17 to −39% |

  Their abstract gives "20–35% over the state of the art". Citadel is 597 MB, against 1,454 MB as an SVDAG.
- **Rendering.** A CUDA path tracer on an RTX 4070, at 1080p with four bounces. Variable pointers cost about 10% against a fixed 32-bit SVDAG, the table and Huffman about 12% more, and translations about 30% more (a second traversal stack).
- **Stated future work.** Translation search is still expensive. Transforms that aren't child reorderings are "an interesting area".

## 2. The same idea, met separately: Oh labels

| | TSVDAG (S+A) | ours (`createClasses`, dag-core.js) |
| --- | --- | --- |
| group | the 48 elements of Oh | the 48 elements of Oh (or any subgroup H, checked closed) |
| finding classes | cluster by child addresses, then test each node exhaustively against earlier nodes in its cluster | one pass, children first: build the 48 candidate keys of g·n from the children's (class, pose) and take the minimum |
| invariance | a bitmask per canonical node (7 bits for mirrors, 48 for S+A) | the stabilizer subgroup per class, as a coset-normalizing table; every pose is the smallest element of its coset |
| stored in the DAG? | yes, on every edge, in a Huffman-coded Transform ID | **no**: the store is a plain DAG, and classes are a census (and explore/'s class graph) |
| traversed? | yes, a LUT in CUDA constant memory plus a stack of transform ids | no: the GPU never walks the DAG (§5) |

**Verdict: an independent rediscovery, not an advancement.** The differences are implementation details. Our one pass computes a canonical minimum and needs no pairwise search. And because our stabilizer is a whole subgroup, never a set of independent bits, SSVDAG's missed-invariance bug can't arise. Our hashcons "M8" columns, then, are TSVDAG's *fixed* SSVDAG (their "S"), not the original SSVDAG's numbers. One more lesson is shared: TSVDAG keeps one label on each edge and a canonical choice by rule. astravdag.md §9 drew the same lesson from OpenAI's code, which did the opposite (a 32-byte table on each node) and came out 1.6× *larger*.

## 3. Translations: they search, we align

TSVDAG's motivation for translations: "repeating geometry presents itself only as duplicate subtrees if they align with the SVDAG node boundaries." We hit the same wall. The 128³ lattice has an eighth of the caves' voxels and 72× their file, because its specimens land differently against the grid ([fileformat.md](fileformat.md) §13.1).

**Our answer is to align at build time, not to search afterwards.** It's free, but only for content we make:

- **The lattice's `align`** rounds the pitch up to a power of two, so each specimen is exactly one block and repeats are shared nodes ([lattice3d-log.md](lattice3d-log.md), "align").
- **Tier-folded specimens** repeat as aligned translated copies by construction. Plain hash-consing gives 151× at R = 256, and 818× for the radix-2 stack, while labels add 1.0–1.5× (hashcons-findings §3).
- **Kit slots** are aligned cells, so a part repeated anywhere is one node.

For scans, TSVDAG's case, alignment isn't available, and their search is the right tool. **Verdict: a design stance, not an advancement.** It's a sound one for procedural worlds. The "repeat offsets" of [nodesastuples.md](nodesastuples.md) §8 read the same structure off the DAG as an autocorrelation. That's analysis, not compression.

## 4. Itemized

### 4.1 Candidates for advancement

Each is something I didn't find in TSVDAG or the papers listed above, and each changes what a DAG engine can do. They're ranked by how confident I am that they're new.

1. **Derived GPU data addressed by DAG content.** *(most confident)* Two rules make it work:
   - **The lod-rule rule:** a brick's cells are a function of its DAG node and lod. Per-brick lod rules decide within an 8³ brick of coarse cells.
   - **The stamp:** a chunk job reads exactly seven nodes, its own and its six face neighbours'.

   Together they make every derived byte content-addressed. "Same stamp, same bytes" is a test on every chunk. An edit misses the cache only where content changed, an undo hits it, and the ray path deduplicates bricks in its GPU atlas by node: 26–44 distinct bricks for a whole view of a 65,536³ row. The published DAG renderers walk the DAG on the GPU, and HashDAG edits it in place. None of them turn hash-consing into a cache key for derived data, or name the rule that keeps such a cache correct. (ray-core.test.js, stream-core.test.js; stream-core §2c.)
2. **Lod rules chosen against content, constrained by (1).** SVDAG papers get lod by stopping traversal early, which is our *any*. We measured five rules over 218 worlds. *Adaptive* holds coverage within 3% (medians) except on one-voxel sheets and dust. *Shadow* removes see-through holes along the axes, and *locked* puts one lod everywhere. Each is per-brick, so it stays cacheable. ([coverage-findings.md](coverage-findings.md), [lodacne.md](lodacne.md), [lod-locked.md](lod-locked.md).) Mip-style opacity rules exist elsewhere (GigaVoxels), so the new part is the combination: a rule measured over content, at the brick, under a cacheability constraint.
3. **One hash-consed store replicated to workers by an ordered tail of interns.** Ids are interned children-first, and a tailer starts at `store.maxId + 1`, so every worker's store has the same ids as the main thread's. A stamp then names the same content everywhere. Edits are transactions over the one log, every frame draws one root, and a follower that loses a drop throws rather than guessing. HashDAG edits one store in one address space. I found no published scheme for keeping hash-consed ids identical across workers by deterministic replay. ([onelog-plan.md](onelog-plan.md), [edit-stream-log.md](edit-stream-log.md).)
4. **Raster or ray per chunk, by a fitted cost, with the ray bounded by the raster's depth.** Records (4 bytes a cube, three faces drawn) and ray pages come from the same job. The streamer picks per chunk by footprint density and occupancy (a threshold of 0.26 cubes a pixel for an empty chunk, 0.015 for a full one, fitted to three real-GPU benches). Rays stop at the raster's depth texture. ([ray-depth-findings.md](ray-depth-findings.md), [path-occupancy.md](path-occupancy.md).) Hybrid voxel rendering isn't new; a per-chunk choice by a measured cost model, over one job's output, may be. Less confident. The viewer is raster only by default since 2026-11-09.
5. **Exact turned placements, held in two independent forms.** A world placed in a world is an Oh element and a whole-voxel offset, so nothing is approximated. `bakeScene` (into the DAG) and `compositeWorld` (each child asked in its own frame) share only `boxHits` and `child()`, and the tests hold them byte for byte. Colour is a field over placements (`sceneField`), sampled with the level. Instancing with transforms is old. The new part, if any, is Oh labels on the *scene* edge with exactness proved against a bake. Least confident.

### 4.2 Findings: results, not techniques

- **What Oh labels are worth depends on how the content was made.**

  | content | gain from Oh labels |
  | --- | --- |
  | folded specimens (order \|G\|) | about \|G\|×: Oh 39× at R = 256, Td 20× ([hashcons-findings.md](hashcons-findings.md) §1) |
  | turned kit parts | one class: 326 against 325, where the plain DAG pays 8.8× ([kit-plan.md](kit-plan.md)) |
  | gyroid and sphere files | 47× and 41× |
  | caves and terrain files | 1.13× and 1.02× ([fileformat.md](fileformat.md) §15.8) |

  TSVDAG measured only scans and architecture, where S+A cuts 16–22% of the nodes. That agrees with our natural worlds. The large gains appear only on generated or instanced content, which their corpus doesn't have.
- **Alignment does what translation search does, for generated content** (§3). Tier folds give 151–818× from plain hash-consing, and an unaligned lattice costs 72×.
- **One shared store beats per-tile stores with labels.** On Timberfield's own tiles, one table cuts nodes 2.2×, more than their transforms' 1.26× (astravdag §3).
- **Below 16³, deduplication is a bottom-of-the-tree effect.** Above 16³, global specimens are unique without labels (hashcons-findings §2). TSVDAG stops its translation search at 16³ for cost. Our numbers say that's also where plain repeats run out.

### 4.3 Rediscoveries: someone got there first

| ours | first published |
| --- | --- |
| full Oh labels, canonical pose by rule | TSVDAG 2025 (S+A) |
| stabilizer as a subgroup, not 3 independent bits | TSVDAG 2025 §3.4 |
| attributes by rank in Morton order (baked-core) | Dado et al. 2016 |
| packing rank-ordered words in blocks (densecolor §3, morebricks) | Dolonius et al. 2017 |
| the inline file encoding (back-references, pointerless where nothing repeats) | Kämpe et al. 2016; Madoš & Ádám 2021 (PSVDAG) |
| "a graph-directed IFS and a voxel DAG are the same structure" (ifsandwhats §1) | in spirit, Parker & Udeshi 2003, "Exploiting self-similarity in geometry for voxel based solid modeling", the paper TSVDAG names as the SVDAG's origin |
| convolving a DAG gives a DAG (dagconvolutions.md) | Hashlife, 1984, as that doc says |
| edits with undo on a compressed DAG | HashDAG 2020 |

The IFS testbed itself is ours: a cyclic graph-directed system rendered as a DAG, and the half-space automaton that rasterizes a plane exactly at any depth (Menger's sponge in base 4 is 1M voxels in 36 nodes). But the framing it illustrates has a 2003 root.

### 4.4 Implementation details: ours, done our way, nothing new

- 4-byte records (18-bit Morton cell, 6-bit mask, 6-bit pose), instanced cubes, three faces a cube.
- Float64 coarse counts and `isFull`. Children-first ids. `prune`.
- The 32-bit attribute word. Named colour fields as descriptors. Exact coarse means from 64-word block sums.
- The `.vdag` format: sections, canonical bytes, golden hashes, several worlds sharing one table.
- Occlusion queries, SSAO, the wireframe, the HUD.
- Universes and the endless lattice (instancing). Actors, walking, the camera, the gamepad.
- Converters: glb, PLY, .vox, and OpenVDB with no third-party code.
- The worlds: scatter, lattice, kit, caves, dungeon, city, clay, math.

**One practice is worth naming separately.** Our verification is not a graphics advancement, but nothing in the papers compares with it: GPU/CPU lockstep twins, mutants for every test, dense oracles, golden file bytes, and invariants checked every frame in the page ([lockstep-verification.md](lockstep-verification.md), [testing.md](testing.md)). In practice it's the strongest thing that sets this project apart from Timberfield (astravdag §8) and from research code.

## 5. Where TSVDAG is ahead of us

- **Labels in storage.** Our store is a plain SVDAG at 36 bytes a node, so a turned kit part costs 8.8× its nodes and a turned scene placement costs 75–88% of a copy ([scenegraph.md](scenegraph.md)). Their full encoding is about 17–21 bytes per element, labels and translations included (Bistro 721 MB / 41.1M, Citadel 597 MB / 28.2M). The two figures aren't strictly comparable: their leaves are 4³, ours go down to 2³.
- **Translations**, at a measured cost: hours of build and +30% frame time.
- **A pointer encoding a GPU traverses.** Ours never needs one, because the GPU draws derived chunks, not the DAG. That's a design choice, and it buys §4.1's caching. It also means our DAG stays on the CPU, in workers, at 36 bytes a node.
- **Scale on real data.** 6–39 billion voxels from scans at 64K³. Our big worlds are procedural (65,536³ testbed rows), and our imported assets run at D = 8–12.
- **Peer review.** None of our candidates has had any.

## 6. How we stack up

| | TSVDAG (2025) | ours |
| --- | --- | --- |
| goal | the smallest static DAG that still traverses | a streaming, editable, coloured world engine in the browser |
| transforms | Oh on edges + translations up to 16³, stored | Oh counted, not stored; turns on scene edges only |
| compression vs SSVDAG | −17 to −39% memory | not measured as memory; class counts only |
| build | under a minute (S+A); hours (translations) | ~1 s for classes on a 300K-node specimen; worlds built in workers |
| colour | out of scope | attribute word, named fields, baked skin words by rank |
| lod | none | per-brick rules (any, adaptive, shadow, locked) |
| streaming | none, fully resident | the chunk virtualiser, content-addressed cache |
| editing | none (static) | the one log, undo, drops, scenes, save as flattened `.vdag` |
| rendering | CUDA path tracer, walks the DAG | WebGL2 raster of records, optional ray pages |
| platform | CUDA, NVIDIA | WebGL2, no dependencies, no build |
| verification | tables of results | lockstep twins, mutants, golden bytes, browser suite |

**In short:** on DAG compression they're ahead, and we got to Oh on our own after them. On turning a DAG into a world people fly through, edit and save, they don't compete, and that's where our candidates are.

## 7. Questions

1. **Should labels enter the engine now?** TSVDAG shows a traversable encoding and its cost (S+A without the table: "slightly worse than SSVDAG"; with table and Huffman, about 12% more). For us labels would shrink the worker stores and files and make turned placements free. They wouldn't change what the GPU draws. Earlier decisions held them back: fileformat §15.8 recommended against them in the file for now, and ray-findings Q3 and universekit §5.7 left them open. I'd still wait: nothing we run is short of memory for want of them.

[BPT: This was mainly a learning excursion and it was delightfully successful, these changes would involve a new format for .vdag which I think we should resist for now  ]

   **Answered 2026-11-30: no.** Labels would need a new `.vdag` encoding, and the format is held as it is for now. fileformat §15.8 stands.

2. **Do you want a survey before any of §4.1 is called new in public?** I'd check GigaVoxels and its streaming successors, Aokana (2025), and recent i3D/HPG streaming and editing work. The candidates most worth checking are 1 (content-addressed derived data) and 3 (hash-consed replicas by tail).

[BPT: I was using this as a learning excursion and I don't feel we have anything that I would call `new` except for my new knowledge in a topic I knew little about at the start ]

   **Answered 2026-11-30: no survey.** Nothing here is to be called new, so there's nothing to check. §4.1 stays as a reading of where our design sits against the papers, not a list of claims.
