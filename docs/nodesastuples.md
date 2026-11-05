# Nodes as tuples: the node graph as data, and DataPrism

*Asked 2026-11-03, alongside the lattice's power-of-two pitch: "I would also like to discuss persisting the node graph as data. I'm curious what that looks like when plotted as 3-tuple data in DataPrism." This is the discussion, not a plan: nothing here is built. The numbers come from three lattices built with `buildLattice` (Node 22, a throwaway script) and from reading `../../dataprism-showroom/DataPrism.html` and its analysis, `dp.md`.*

There are two questions, and they pull in different directions:

1. **Persisting**: what file holds a world so it can be loaded again, without rebuilding?
2. **Plotting**: what bytes, read by DataPrism as tuples, show something about the graph?

The raw store happens to answer both badly and one of them well. That is the place to start.

## 1. What the node graph is, as stored

dag-core's store is one `Uint32Array`, **9 words a node**: the level, then 8 child ids in Morton octant order (`octant = bx | by<<1 | bz<<2`). Ids start at 2 and are handed out in creation order, so **a child's id is always below its parent's**. 0 is EMPTY (any level) and 1 is FULL (a level-0 voxel). A world is that array plus a root id and a depth D. Nothing else is needed to rebuild every voxel.

Three lattices (random axes, upright, default gap), pruned to what the root reaches:

| | R = 32, 8³ (the default) | R = 5, 32³ | R = 64, 4³ |
|---|---|---|---|
| D | 9 | 8 | 9 |
| nodes | 112,608 | 91,027 | 73,127 |
| raw bytes (36 a node) | 4.1 MB | 3.3 MB | 2.6 MB |
| level 1 | **255** | **255** | **255** |
| level 2 | 82,457 (73%) | 65,660 (72%) | 52,842 (72%) |
| level 3 | 22,045 (20%) | 21,952 (24%) | 15,852 (22%) |
| level ≥ 4 | 7,851 | 3,160 | 4,178 |
| child slots that are EMPTY | 30% | 43% | 27% |
| nodes used exactly once (in-degree 1) | 92% | 88% | 87% |
| nodes used ≥ 8 times | 1,021 | 1,836 | 1,259 |
| most-used node's in-degree | 50,729 | 12,894 | 35,619 |
| mean id distance, parent − child | 45,627 (41% of the ids) | 40,027 (44%) | 28,768 (39%) |

What stands out:

- **Every lattice has exactly 255 level-1 nodes**: every 2×2×2 pattern but the empty one. Level 1 is a fixed alphabet, the same 255 records in every world (only their ids differ).
- **Level 2 is about 72% of every lattice**, whatever R is. A level-2 node is a 4³ pattern: 64 bits. That's the boundary between "an alphabet" and "content".
- **Most nodes are used once** (87–92%), and a few small ones are used tens of thousands of times. The DAG's saving is all in that thin layer of heavily shared nodes.
- **Parents and children are far apart in id order**: on average 40% of the id range. This is the build's history. Each worker interns its part on its own, the parts are merged by `importKeys`, the graft adds the upper levels last, and the prune keeps that order. So the ids say *when* a node was made, not *where* it is.
- **Before pruning, R = 5's store was 54% unreachable nodes** (197,937 stored, 91,027 reached), and its profile looked completely different: 63% level 3, only 18% used once. That was the garbage `graft` leaves when it unions specimens' pieces of a shared block ([lattice3d-log.md](lattice3d-log.md) §6). The lattice is pruned now, but any file we write should be written from a pruned store, or it persists the garbage too.

## 2. What DataPrism does with bytes

From `DataPrism.html` and `dp.md` (§3):

- **Tuples**: 3 values (XYZ) or 6 (XYZRGB), all of one type: int8/uint8, int16/uint16, int32/uint32, FP8 (two kinds), Float16, BFloat16, Float32. Either endianness.
- **Normalisation**: an integer maps linearly from its *type's full range* to [−1, 1]. A float goes through `tanh`.
- **Deduplication**: coordinates are binned at 2^q per axis (q = 8 by default, 2–10), and only the first tuple in a bin is kept.
- **Chunking**: the file is cut into chunks (1 MB by default), laid out on a g³ grid (g ≤ 10, Z fastest). **Byte order in the file becomes position in the grid.**

Three consequences for anything we write:

1. **Ids written as uint32 land in a sliver.** Our ids are below 2^21, and uint32's range is 2^32, so every point sits within 0.05% of −1 on that axis. An id has to be **stretched**: written as `id · ⌊2^32 / maxId⌋` (exact and invertible, fills the axis) or as uint16 rank (lossy above 65,536 nodes).
2. **Dedup hides multiplicity.** A node used 50,000 times draws as one point. In-degree must be its own coordinate or a colour, or it's invisible.
3. **The chunk grid is a free fourth axis.** Written in id order, the 27 chunks show the build's phases: each worker's part, then the graft. Written in another order (by level, or depth-first), the grid shows that order instead.

## 3. Candidate views

Each view is a file of tuples. The sizes are for the default lattice (R = 32, 8³).

| | tuple | per | count | uint32 file | what I'd expect to see |
|---|---|---|---|---|---|
| **A. raw** | (level, c0, c1), (c2, c3, c4), (c5, c6, c7) | node, 3 tuples | 338K | 4.1 MB | The store as it is in memory: 9 words is exactly 3 tuples. The coordinates mix a level with ids, so it's a texture, not a picture. EMPTY children (30%) pile onto faces and edges at 0. Unstretched, it collapses to a corner. |
| **B. edges** | (parent, child, octant) | non-empty child | 632K | 7.6 MB | Everything is below the plane child = parent (children-first). A shared node is a line: one child, many parents. The build's phases show as blocks along the parent axis. Octant on z splits it into 8 layers. |
| **B6. edges, coloured** | (parent, child, octant, level, level, in-degree) | non-empty child | 632K | 15 MB | B, coloured by the parent's level and how shared the child is. |
| **C. node signature** | (level, children present, in-degree) | node | 113K | 1.4 MB | A few hundred distinct points after dedup: a histogram drawn as a scatter. Cheap, and probably dull. |
| **D. first place** | (x, y, z) of the node's first occurrence, at its level's grid | node | 113K | 1.4 MB | The world thinned to its first occurrences: each unique thing once, where it was first used. Repeats (and at R = 5, most of the lattice) vanish. The closest of these to a picture of the lattice. |
| **E. level-2 bits** | a 4³ pattern's 64 bits as uint16 × 4 (or bytes) | level-2 node | 82K | 0.7 MB | The "content alphabet" as points. Likely a cloud with structure from block-showroom's fields. |

My pick for the first look: **A** (it *is* the file, so it answers "what does the node graph look like as data" literally), **B** (the sharing, which is the point of a DAG), and **D** (a sanity view that should look like the lattice). All stretched uint32, little-endian.

**Ordering matters as much as layout** (consequence 3). The same view written in id order, in level order, or in a depth-first renumbering gives three different chunk grids. Depth-first also changes A and B themselves: parent and child ids end up close, so the edges hug the diagonal.

## 4. Persisting: a file that loads back

Separately from any plot, a world as a file. *(2026-11-05: these sizes were guesses. [binaryoutput.md](binaryoutput.md) measures them and proposes the format.)*

```
'VDAG'  u32 version  u32 D  u32 root  u32 nodes  u32 descBytes
desc    (JSON: the world's descriptor, e.g. the lattice's, colour included)
keys    nodes × 9 × u32, little-endian (exactly the store)
```

This is view A with a header, written from a pruned store. It's 36 bytes a node: 4.1 MB for the default lattice, and **108–152 MB for R = 5 at 128³** (3.0–4.2M nodes, gap 2 to gap 0 turned; [lattice3d-log.md](lattice3d-log.md) §6). Loading is `importKeys` into a fresh store, and the root's voxel count and canonical id must come back equal (a test, the scatter world's merge check).

Smaller, if size matters:

- **A child mask instead of empty slots.** One byte says which children exist, then only those ids. 27–43% of slots are EMPTY, so that's about 20–25 bytes a node.
- **Renumber depth-first (post-order), then store ids as distances back.** Children are written just before their parents, so most distances are small and fit in 1–2 bytes as varints. A guess: 8–10 bytes a node, before `CompressionStream('gzip')`.
- **The level is implied** by a level-ordered file, saving 4 more bytes a node.

What a file buys:
- **a 128³ lattice loads instead of rebuilding** (the build is 1–3 minutes on one thread, 20–30 s across the page's 8 build threads);
- worlds can be shared and diffed between builds;
- DataPrism gets the same bytes.

## 5. Questions for you

1. **Which views first?** I'd write A, B and D for the default lattice and R = 5 at 32³, as stretched uint32, in id order and depth-first order. That's 12 files under 10 MB each.

[BPT: A, B and D sound good ]

2. **Persist for DataPrism only, or also to reload in the viewer** (an "export world" button and a `.vdag` the viewer opens)? The second makes 128³ lattices instant to revisit.

[BPT: we want raw data so any patterns show up - but after reading this doc I'm not certain the nodes have compelling visuals if it all collapses, perhaps the visuals are good enough they basically are object coordinates visualized ]

3. **Keep build order, or renumber on save?** Build order shows the build's history in DataPrism's chunk grid. Depth-first compresses and puts each node next to its children. Either way the loaded world is the same voxels.

don't know what I expect to see mostly I'm just curious but if the data collapses tight clusters with no useful/interesting patterns why bother?

4. **Where do files live?** They're too big for git at 128³. I'd have a Node script write them to a gitignored `worlds/` folder, and the page export with a download.

gitignored `worlds/` folder makes sense

5. **The labelled DAG too?** `createClasses` gives each node a class and a pose (SSVDAG). (class, pose, level) would show how much the Oh symmetry folds, which is the hash-cons experiment's question in a picture.

sure I'd like to see a picture of it, anything that has structure is always fun to look at

## 6. First look (2026-11-03)

Your answers, as I read them:
- views A, B and D, plus the labelled DAG;
- raw data, so patterns can show;
- files in a gitignored `worlds/`;
- no reload in the viewer yet.

You doubted the nodes would make compelling pictures if the points collapse, and guessed the good ones would be "object coordinates visualised". That's cheap to check before you load anything, so `node experiments/tuples.mjs` (~20 s) does two things:

- it writes **16 files to `worlds/`**: views A, B, D and L (labels), for the default lattice (R = 32, 8³) and R = 5 at 32³, each in build order (`id`) and depth-first order (`dfs`);
- it renders **a preview of each** to `docs/images/tuples-<world>-<view>-<order>.png`: what DataPrism keeps of the file, seen straight down each axis (XY, XZ, YZ, left to right).

**"Raw" means scaled, not changed.** Each axis is multiplied by ⌊(2^32 − 1) / its largest value⌋, which keeps every value's order and spacing. Unscaled, every id is below 2^17 of uint32's 2^32, so the whole file would fall in DataPrism's first bin and draw as one dot.

**To load one in DataPrism:** 3-Tuple (XYZ), Uint32, Little. Set the chunk size above the file (8 MB, grid 1) to see the whole file as one cloud. Leave it at 1 MB to see the file's order as DataPrism's chunk grid.

### How much collapses

DataPrism's default is 8 bits an axis (256³ bins), keeping the first point in each bin:

| view | default lattice: tuples → kept | R = 5, 32³: tuples → kept |
|---|---|---|
| A raw, build order | 337,824 → 14,572 (4%) | 273,081 → 28,232 (10%) |
| A raw, depth-first | 337,824 → 14,694 | 273,081 → 26,962 |
| B edges, build order | 631,876 → 29,500 (5%) | 412,444 → 46,807 (11%) |
| B edges, depth-first | 631,876 → 27,526 | 412,444 → 46,146 |
| **D first place** | 112,608 → **112,575 (99.97%)** | 91,027 → **91,027 (100%)** |
| L labels (class, pose, level) | 112,608 → 25,194 (22%) | 91,027 → 19,102 (21%) |

**A and B collapse to 4–11%.** Two of their three axes are ids, and 100K ids in 256 bins is about 400 a bin. **D barely collapses at all**: a node's place is a world coordinate, and nodes rarely share one. Your guess was right on that count.

### What shows

- **D, first place: the lattice, as you guessed.** Every specimen is a little checkerboard of node centres (level-2 nodes sit on a 4-voxel grid), and the 8 × 8 boxes stand out. Each unique sub-cube appears once, where it was first used. A few lone points above and to the right are the upper levels' nodes, the centres of big empty cells. Order doesn't change the points, only DataPrism's chunk grid. At R = 5 it's an even grid of dots: the boxes are 5 voxels, so a node's place says little about the specimen. ![D, default lattice](images/tuples-lattice-r32-8-D-id.png)
- **A, raw: a bright diagonal, and the build's history.** c0 ≈ c1 ≈ c2…: the first two children of a node were usually interned one after the other, so their ids are adjacent. The noise below the diagonal and along the axes is EMPTY children (0) and shared small nodes. **At R = 5 in build order there are blocks of short parallel strokes**, which I read as runs of specimens' nodes interned together. Depth-first erases them: the R = 5 depth-first file is noise around the diagonal. So **for A and B, build order is the interesting one**; it's history, and that's the pattern. ![A, R = 5, build order](images/tuples-lattice-r5-32-A-id.png)
- **B, edges: the triangle, and 8 sheets.** Every point is below child = parent (children first). Seen from the side it's 8 flat sheets, one per octant, which is dull. Seen face on, at R = 5 in build order, the triangle has **vertical bands**: ranges of parents whose children all come from one region of ids, the build's phases again. ![B, R = 5, build order](images/tuples-lattice-r5-32-B-id.png)
- **L, the labelled DAG: the clearest structure of the four.** Class against pose (XY) is rows of pose-stripes. Class against level (XZ) separates into a few levels: classes are interned level by level. Pose against level (YZ) shows **at levels 1–3 nearly every one of the 48 poses is used, and higher up only a few**. That's the Oh folding in one picture: small patterns turn up in every orientation, big ones don't. ![L, default lattice](images/tuples-lattice-r32-8-L-id.png)

### My reading

Worth loading, in order:
1. **D**: it looks like the world, thinned to what's unique;
2. **L**: the symmetry, by level;
3. **A and B in build order**, at R = 5: the build's history, in strokes and bands.

The depth-first files are the controls. They show that the patterns in A and B come from the order, not the graph.

The previews are flat projections, not DataPrism's renders. DataPrism will orbit, colour by position and lay chunks on a grid, so expect more than these show, especially L (three real axes) and D (a real 3D place).

### Questions

1. **Bigger worlds?** R = 5 at 128³ (3.0M nodes) gives D 3M points and A about 9M; DataPrism keeps one per bin. A 64³ lattice sits in between.
2. **6-tuple versions** (XYZRGB, coloured by level or in-degree), to tell levels apart in D?
3. **The `.vdag` file** (§4) is the same bytes as A plus a header. Do you want it now, or after you've looked at these?

## 7. Other spatial structures (2026-11-03)

Your answers to §6's questions:
- the worlds are big enough for now;
- the colouring stays as it is;
- the `.vdag` file waits.

You also wondered whether a wider gamut would be needed to capture more at higher resolution, and whether there's some other spatial structure we should look at. This section is that discussion. Mark it up as before.

### The "wider gamut" is DataPrism's binning

What runs out first is DataPrism's deduplication, not the colour. At 8 bits an axis a 128³ R = 5 lattice (1,024 voxels across) puts about 4 voxels in a bin, so even view D starts merging. DataPrism stops at 10 bits because the deduplication is a **dense bitset**, 2^(3q) bits: 10 bits is 128 MB, and 11 would be 1 GB. A dense bitset is exactly what this project's DAG replaces. A sparse set (a hash set, or a small DAG of occupied bins) would cost memory in proportion to the points kept, not the bins, and could go to 16 bits an axis. That's DataPrism's code, not ours, so it's a question (Q4 below).

### What repeats, and where

All four ideas below are about **where the world repeats itself**, which is what the DAG knows and a voxel grid doesn't. So, first, how much repeats. A node's *uses* are the places in the world it appears: the paths from the root to it, counted down the ids in one pass.

| level | default lattice (R = 32, 8³): nodes, used more than once, uses, most uses | R = 5, 32³ |
|---|---|---|
| 1 | 255, all 255, 632,035 uses, max 105,038 | 255, all, 366,413, max 23,877 |
| 2 | 82,457, 7,943, 122,716, max 3,471 | 65,660, 10,672, 143,175, max 919 |
| 3 | 22,045, 517, 24,066, max 55 | 21,952, **none** |
| 4 | 6,690, 65, 6,798, max 8 | 2,744, none |
| ≥ 5 | none | none |

**In a random lattice, nothing above level 4 repeats**, because every specimen is different. At R = 5 nothing above level 2 repeats, though 2,482 cells hold repeated specimens. A repeated specimen lands at a different offset in its blocks (pitch 7, blocks of 8), so its nodes differ. With the pitch aligned, a repeated specimen would be one shared node. So **whole-world repetition shows only in lattices with repeats and an aligned pitch** (or in the testbed's IFS rows, which repeat at every level by construction).

### 1. Repeat offsets: the world's autocorrelation, read off the DAG *(my pick)*

For every node used more than once, take pairs of its uses and plot the offset between them, (dx, dy, dz), one point a pair. Every pair of places where the world has the same 2^k-cube contributes a point.

- **What it should show.** At level 1–2 the cloud is the alphabet's spread: where small patterns recur, near and far. In an aligned lattice with repeats, or a traits lattice, peaks at multiples of the pitch (whole specimens, or their quarters, repeating). In the IFS rows, the fractal's self-similarity directly: the offsets are the maps' translations, at every level.
- **A catch: level-k offsets are multiples of 2^k**, because nodes sit on their level's grid. So each level's cloud lies on a lattice of spacing 2^k, and the picture is how densely that lattice is filled, not a free cloud. Plotting one level a file keeps that honest.
- **Size.** The pairs grow as a node's uses squared. Level 1 in the default lattice is 6.9 billion pairs; level 2, 7.9M; level 3, 20K; level 4, 186. So level 1 needs sampling (or is skipped: it's the 255 patterns everywhere), level 2 fits as it is (95 MB as uint32 triples, or sampled to a few million), and levels 3–4 are tiny. Offsets are signed: int16 or int32 triples, which DataPrism reads.
- **Why first.** It's new information rather than a re-plot of the store, it's spatial, it doesn't collapse the way ids did (offsets are coordinates), and it carries straight over to the IFS rows.

### 2. The DAG in space: nodes at their first place, lines to their children

View D, with each node joined to its children's first places. Unique structure is short local strokes. A shared node pulls lines in from every specimen that uses it. In the default lattice, 7,943 level-2 nodes would each pull in up to 3,471 lines, so reuse shows up as long lines between specimens. DataPrism's path mode joins *consecutive* points, so it can't draw separate edges. This one needs our own viewer (a line pass over the D points) or a PLY with edges.

### 3. "How unique is this place": a colour mode in the stream viewer

Colour each drawn cell by how many places its node is used, on a log scale. Cells from the common alphabet glow one way and a specimen's own structure another. It's the in-world twin of 1: the same uses, seen where they are. The uses are one pass over the store (the table above). They'd ride along as a word a node, like `createCounts`, so a record's colour is a lookup, the way the pose mode works. At lod > 0 the coarse cell's node is the one coloured, which is the honest answer at that lod.

### 4. Shape space: classes placed by what they look like

Each class placed at a point from its own measures: fill, how spread out it is (second moment), surface over volume, and its stabilizer order as colour. Similar 4³ and 8³ patterns would sit together, and the hash-cons experiment's classes would get a map. This one is the least spatial (the axes are statistics, not places), and the most arbitrary, since the measures are a choice.

### Questions

New:
1. **Which of 1–4 first?** I'd do 1 (repeat offsets) on the default lattice, an aligned lattice with repeats (R = 6 at 64³: the default pitch is already 8, and 262,144 cells is more than R = 6's unique supply, so many specimens repeat as whole shared nodes) and one IFS row, one file per level, with level 1 sampled.

[BPT: 1 repeat offsets your pick ]

2. **For 1, which IFS row?** One with obvious self-similarity, say a Sierpinski-like row, to check that the picture shows the maps. Or let me pick one from the contact sheet.

[BPT: you pick ]

3. **Is 3 (the uniqueness colour mode) worth adding to the viewer** whatever 1 shows? It's small, and it's the one you'd see while flying.

[BPT: not sure about this one, revist later ]

4. **DataPrism's binning** (above): would you like a sparse deduplication sketched for DataPrism, so it can go past 10 bits? It's your other project, so only if you want it.

[BPT: work only inside our project - DataPrism is fine as it currently is and there are several forks ]

Still open from before:
5. *(§5 Q2)* **Reload worlds in the viewer** from a file: you said later, with the `.vdag`. I'll leave it there unless you say otherwise.
6. *([lattice3d-findings.md](lattice3d-findings.md) Q1)* **A per-R node estimate?** Pruned, small R sits far below 0.4·R² (R = 5 at 128³: 3.0–4.2M real against 21M estimated). A per-R estimate would let R = 6–8 reach 128³ too.
7. *(findings Q5)* **Prune the scatter world too?** It's built the same way, so it likely holds unreachable nodes. Its pinned node counts would change.
8. *(findings Q6)* **Move the graft off the main thread?** At R = 5, 128³ the old world stops drawing for 6–12 s while it grafts and prunes.

## 8. Repeat offsets, first look (2026-11-03)

Your answers to §7:
1. repeat offsets first;
2. I pick the IFS row;
3. the uniqueness colour mode later;
4. only this project, DataPrism stays as it is.

5–8 are still open, and repeated at the end.

`node experiments/offsets.mjs` (~45 s) writes one file a world a level to `worlds/<world>.offsets.L<k>.i16`: little-endian int16 triples, for DataPrism's **3-Tuple, Int16, Little**. Each pair of uses is written both ways (d and −d), so the cloud is symmetric about its centre. Offsets are scaled by ⌊32767 / 2^D⌋, so the world's width fills int16's range. Levels above 2^21 pairs are sampled (pairs drawn in proportion to each node's share), and level 0 is skipped (a single voxel).

There are two previews per file:
- `offsets-<world>-L<k>.png`, projections down each axis;
- `offsets-<world>-L<k>-slice.png`, the planes through offset 0 (dz = 0, dy = 0, dx = 0). A projection piles every depth of a 3D cloud on top of itself, and an autocorrelation reads best through its centre.

The preview code now lives in `experiments/dataprism.mjs`, shared with `tuples.mjs`. Its images came out byte for byte the same.

### The four worlds

| world | what repeats | reading |
|---|---|---|
| **row 56, "···V uniform"**, L = 4: 8 corner cells a level, Cantor dust (4,096 voxels) | 1–8 nodes a level | **The maps, exactly.** The dust's offsets are its difference set, with 3 choices an axis per radix-4 level below. Counting one sign, that's (3^(3m) − 1)/2 distinct offsets: 13 at levels 5–6 (m = 1), 364 at 3–4 (m = 2), 9,841 at 1–2 (m = 3). All three are what was found, and DataPrism keeps every one. The picture is nested 3 × 3 clusters at three scales. ![row 56, level 1, slices](images/offsets-row56-V-L4-L1-slice.png) |
| **row 36, "··EV uniform"**, L = 4: 32 edge and corner cells a level (Menger's sponge in base 4, 1M voxels in 36 nodes) | 1–8 nodes a level, billions of pairs | **Every offset occurs** at every level: the frame overlaps itself so densely that its difference set is full, so the picture is an even grid. The structure is in **how often**: the most common offsets are the axis steps 4·4^j and 12·4^j (4, 12, 16, 48, 64, 192), the fractal's translations. DataPrism keeps one point a bin, so it drops exactly that. |
| **R = 6 at 64³** (pitch 8, one block a specimen; 84,201 different specimens for 262,144 cells) | at level 3 the 84,201 specimens, used 3 or 4 times each | **Our own repeat rule, made visible.** Level 3 has only **12 distinct offsets**, and level 4 just one. `pickCells` repeats the unique specimens in order, so cell c and cell c + 84,201 hold the same one. In a 64 × 64 × 64 grid that's a step of (41, 35, 20) cells, or a wrapped variant: (−23, −28, 21) × 8 voxels is the top offset, (184, 224, −168) negated. Level 4's single offset is twice that: 396 places where a whole 2 × 2 × 2 group of specimens repeats together. ![R = 6, level 3](images/offsets-lattice-r6-64-L3.png) |
| **the default lattice** (R = 32, 8³; every specimen different) | levels 1–4 | Levels 1–2: a filled square the size of the lattice, where small patterns recur everywhere. Level 3: a sparse scatter with clusters, specimens' 8³ cubes recurring inside and between specimens. **Level 4: offsets of 80 and its multiples** (0, 0, 80), (0, 160, 0), …: the pitch is 40 and a level-4 cube is 16, and the lattice comes back into phase with the 16-grid every 80 voxels. The same 16³ cube (gap plus a fringe) recurs at those offsets only. ![default lattice, level 3, slices](images/offsets-lattice-r32-8-L3-slice.png) |

### My reading

- **The method works.** On the Cantor dust it gives the difference set exactly, level by level. On a lattice it shows the pitch's phase against each level's grid. It even caught our own repeat rule's period, which nothing else here would show.
- **"Which offsets occur" and "how often" are two pictures.** For sparse self-similarity (the dust) the first is enough. For dense self-similarity (the sponge frame, levels 1–2 of any lattice) everything occurs and the second carries it. DataPrism's dedup shows only the first.
- **Radix-4 rows pair their binary levels** (levels 1 and 2, 3 and 4, 5 and 6 have the same offsets), because each base-4 level is two binary ones and the rule only acts at the base-4 step.

### Questions

New:
1. **"How often" for the dense cases.** Either write only the peaks (offsets used more than some multiple of the average), as plain 3-tuples with the colouring as it is, or write each distinct offset once as a 6-tuple coloured by its count. The first keeps DataPrism as you use it; the second shows the whole distribution. I'd do the peaks.
2. **More rows?** The offsets of every "uniform" shell-subset row (15 of them, ~1 min) would make a small atlas: which IFS rules give sparse difference sets (structure in *which*) and which give dense ones (structure in *how often*).
3. **The R = 6 result says our repeat rule shows.** Repeating the unique specimens in order gives the world one fixed period, which the eye might also catch while flying. Shuffling the repeats (a hashed choice among the unique ones) would hide it. Worth changing, or is the period harmless?

Still open:
4. *(§7 Q3)* The uniqueness colour mode in the viewer: you said revisit later.

[BPT: not sure what it is needed for?]

5. *(§5 Q2)* Reloading worlds in the viewer from a file, with the `.vdag`: later.

[BPT: not yet, I think we need to work on another scene type to really test my understanding of what capabilites that this has ]

6. *([lattice3d-findings.md](lattice3d-findings.md) Q1)* A per-R node estimate, so R = 6–8 can reach 128³.

[BPT: thinking yes as long as it is easy and doesn't take away from our flexiblites ]

7. *(findings Q5)* Prune the scatter world too.

[BPT: keeping things tidy is probably better than ignoring loose data ]

8. *(findings Q6)* Move the graft off the main thread (the 6–12 s pause at R = 5, 128³).

[BPT: workers have shown to improve things especially in the showroom siblings ]

## 9. Where this leads (2026-11-03)

Your answers to §8:
- 1–3 (peaks or counts, the atlas of uniform rows, shuffling repeats): not answered yet, so they're repeated below;
- 4, the uniqueness colour mode: "not sure what it is needed for?" (answered below);
- 5, `.vdag` and reloading: not yet. You'd rather build another scene type first, to test what this can really do;
- 6, a per-R estimate: yes, if it's easy and costs no flexibility. **Done**;
- 7, prune the scatter world: yes. **Done**;
- 8, the graft in a worker: yes. **Done**.

### What 6–8 did

- **A per-R estimate** ([lattice3d-log.md](lattice3d-log.md) §7). It's the smaller of two bounds:
  - a per-R rate, `min(0.4, 0.25 + 0.003·R)·R²` a specimen, above the worst pruned ratio measured at every R;
  - free repeats when the block side divides the pitch: each specimen is then a block of its own, so a repeated one costs nothing.

  **No lattice gets less room** (a test checks every R). R = 6–12 aligned, and R = 6 and 13 at their default gap, now reach **128³**; unaligned R = 7 and 8 reach 121³ and 110³. Real builds at those edges are 11–29% of their estimates. One cost surfaced: R = 13 at 128³ builds in about 50 s on the page, because every repeat is re-cut into its block (lattice3d-findings Q7).
- **The scatter world, pruned**: 3–4% of it, 1,699,608 → 1,643,104 nodes at D = 12. The selftest pins its node count now.
- **The graft in a worker**: an assembler worker merges, grafts and prunes, and the main thread gets the pruned keys. At R = 5, 128³ the longest frame during a build went from **6.6 s to 1.1 s**, so the old world keeps flying.

### "What is the uniqueness colour mode for?"

It would colour each cell by how many places in the world hold the same node. You'd see, while flying, what the DAG stores once and what it pays for again and again. It's an authoring diagnostic ("where does my memory go?"), not something the engine needs. In the worlds we have it would say little:
- the scatter and random lattices are unique above 8³–16³ (§7's table), so they'd glow "unique" almost everywhere;
- the IFS rows are shared at every level by construction, so they'd glow "shared" everywhere.

It only becomes informative in a world that's partly shared, which is your next point. My suggestion: drop it unless the new scene type wants it.

### The trail so far

Every view in this document came back to one question: **where does the world repeat itself?** That is where the DAG earns its keep:
- **the IFS rows repeat at every level by construction**: 1M voxels in 36 nodes;
- **the scatter world and random lattices hardly repeat at all** above 8³–16³: every specimen is different, so the DAG costs about **twice a raw bitmask** there (scatter-findings);
- **only aligned lattices with repeats** share whole specimens, and §8's offsets showed even that is a single period (pickCells' order).

So the engine has been tested at the two extremes, everything shared and nothing shared, and **never on content in between**: repetition at some scales, variety at others, the way built worlds are (bricks, windows, rooms, buildings, districts). That is where the DAG's real compression, the Oh classes (turned copies) and the streamer's far lods would all be tested at once. It agrees with your sense that we need another scene type.

### Three candidate scene types

| | what it is | what it tests | built from |
|---|---|---|---|
| **A. A kit world** *(my pick)* | Nested instancing. A small library of parts (block-showroom specimens) is placed in aligned clusters (2³–4³ cells, each a part from the library, turned or not). Clusters are then placed in clusters of clusters, each level drawing from its own small library. Variety comes from the choices; repetition from the library sizes. | Repetition at every scale but *designed*, not fractal; the library sizes are the knobs between "all shared" and "all unique". Turned copies are new nodes in the plain DAG but one class in the labelled one, so it measures what SSVDAG would save (Q16). Repeat offsets (§8) would show the hierarchy level by level. A 4,096³ world in perhaps tens of thousands of nodes, built in seconds. | What we have: specimens, aligned blocks (log §7's premise: one block each, repeats free), `graft`. A cluster is itself a block, so each level is the lattice's build once more. |
| **B. A city** | Buildings from modules on a street grid: wall, window, floor and roof pieces; buildings of a few kinds; districts. | The same as A with game-like content: large flat surfaces, interiors, a ground plane. The most realistic test of the streamer and the ray path. | New: a module set and a layout. More design work than A, and taste matters. |
| **C. Caves** | A 3D noise volume with tunnels and chambers, the camera inside. | The other extreme from A: natural, unique content. Enclosed views (clearance, near plane, the stencil pass with everything close), overhangs, and how the DAG does on noise. | `fromField` with a noise function, like the shapes. Easy. |

**Why A first:**
- it's the one that tests the DAG's main promise, sharing at many scales, at scales the lattice never reaches;
- its knobs (library sizes, cluster sizes, turns) let us move between the two extremes we've already measured, and see where the costs cross;
- it's mostly parts we already trust;
- it gives the uniqueness colour mode, repeat offsets and a later `.vdag` something real to show.

B could follow as A with architectural parts. C is quick and worth having as the "unique" baseline among natural shapes.

### Questions

New:
1. **Which scene type first:** A (kit world), B (city), C (caves), or something else you have in mind?

[BPT: A (kit world) - needs to be big and impressive to explore while remaining interactive ]

2. **For A, the knobs:** I'd expose levels (2–4), the cluster side per level (2–4), the library size per level (1 to unique), and turns on or off, as live controls like the lattice's. Does that match what you want to explore?

[BPT: I want it to be interesting looking ]

3. *(lattice3d-findings Q7)* **Reuse a repeat's block in pass B?** It would cut R = 13's 128³ build from about 50 s on the page. It needs each worker to keep its store across slices and send only the new keys. Worth it, or is a minute's build at the very edge fine?

[BPT: It is taking a noticable amount of time maybe we need a progress spinner or something to show life/occasional progress ]

Still open from §8:
4. **"How often"** for the dense cases: write only the peaks as plain 3-tuples (my pick), or every offset once as a 6-tuple coloured by its count?

[BPT: Let's pause this I want to explore it later, much later ]

5. **An atlas** of all 15 "uniform" rows' offsets?

[BPT: having variety and control of distrobution is important but what are the other dimensions of the atlas?]

6. **Shuffle the repeats**, so a lattice past 2^18 recipes doesn't carry one fixed period? (With A, repeats become the point, so maybe this matters less.)
7. *(§8 Q4)* **The uniqueness colour mode**: drop it, or keep it for A?

[BPT: I think object pos to color like gamut is good enough for now ]

## 10. The kit world, and the atlas's dimensions (2026-11-03)

Your answers to §9:
- 1: **A, the kit world**, "big and impressive to explore while remaining interactive";
- 2: "I want it to be interesting looking";
- 3: show life during a long build rather than shorten it. **Done** ([lattice3d-log.md](lattice3d-log.md) §9): the toast's longest still stretch at R = 13, 128³ went from 9.1 s to 0.6 s;
- 4, how often: paused, "much later";
- 5, the atlas: a question back, answered below;
- 6, shuffling the lattice's repeats: not answered. With the kit, repeats are the subject, so I'd leave the lattice as it is;
- 7, the uniqueness colour mode: "object pos to color like gamut is good enough". **Dropped.**

**The kit world has a plan: [kit-plan.md](kit-plan.md).** I sketched it first ([experiments/kit-sketch.mjs](../experiments/kit-sketch.mjs)). Nested 4³ assemblies of structural parts and specimen ornaments give **a 65,536³ world, a trillion voxels, in 7,749 nodes, built in 65 ms**. Turning the parts makes 8.8× the nodes in the plain DAG, but **the same number of Oh classes** (326 against 325): the first world here where labelled edges pay for turned copies. (§9 said this would measure "Q16". That was wrong: Q16 is the brick size, and labelled edges are step 2's question.) Its questions are in kit-plan.md §5.

![the kit sketch, 16,384³](images/kit-sketch-struct14-far.png)

### "What are the other dimensions of the atlas?"

There aren't many, which may be the answer. The atlas I offered was a catalogue of rows that already exist, not a generator:
- **which row**: the 15 "uniform" shell-subset rows. A 4³ cell is a corner, edge, face or centre cell (3, 2, 1 or 0 coordinates at the edge), and each row keeps a non-empty subset of those four shells, so there are 2^4 − 1 = 15;
- **which binary level**: 1 to 2L. Radix-4 rows pair them (§8), so in effect L;
- **which picture**: which offsets occur, or how often (Q4, now paused).

So it's 15 rows × L levels of pictures, and nothing in it is a control: each row is one fixed rule, every level the same rule. **Variety and control of distribution**, which you say matter, aren't in the atlas. They're in the kit world: library sizes (how much repeats), mask families per level (what the structure is), turns, ornaments. The kit's repeat offsets (§8's method) would show its hierarchy level by level, which is the atlas's question asked of a world with knobs. I'd park the atlas with Q4 and come back to repeat offsets on the kit once it's built.
