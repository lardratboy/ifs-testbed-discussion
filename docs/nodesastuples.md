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

Separately from any plot, a world as a file:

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
