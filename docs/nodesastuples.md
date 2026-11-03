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
2. **Persist for DataPrism only, or also to reload in the viewer** (an "export world" button and a `.vdag` the viewer opens)? The second makes 128³ lattices instant to revisit.
3. **Keep build order, or renumber on save?** Build order shows the build's history in DataPrism's chunk grid. Depth-first compresses and puts each node next to its children. Either way the loaded world is the same voxels.
4. **Where do files live?** They're too big for git at 128³. I'd have a Node script write them to a gitignored `worlds/` folder, and the page export with a download.
5. **The labelled DAG too?** `createClasses` gives each node a class and a pose (SSVDAG). (class, pose, level) would show how much the Oh symmetry folds, which is the hash-cons experiment's question in a picture.
