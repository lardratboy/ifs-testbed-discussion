# Binary output: how a billion potential voxels sit in the graph

*Asked 2026-11-05: "I am once again wondering about the DAG and the data contained, we spoke about a binary format that can capture the entire document structure. I'm wanting to see how we store a billion potential voxels inside this graph."*

*The format as built is specified in one place in [fileformat.md](fileformat.md) (2026-11-30). This note keeps the design and the measurements.*

*This picks up the `.vdag` sketch in [nodesastuples.md](nodesastuples.md) §4, which guessed at sizes and which you set aside in §9 to build another scene type first. Those guesses are now measured. I took "a billion potential voxels" to mean **D = 10: 1024³ = 1,073,741,824 cells**, and "the entire document structure" to mean one file that holds everything needed to bring a world back. Numbers are from `node experiments/binaryoutput.mjs` ([binaryoutput-results.md](binaryoutput-results.md)). Nothing in the viewer reads these files yet.*

## The short version

- **The graph doesn't store voxels. It stores the different subtrees, once each, and a voxel is a path through them.** A voxel's address is 30 bits, ten octant choices, and nothing is kept for it individually.
- **So cost follows how many *different* subtrees a world has, not how many cells or voxels.** All 1,073,741,824 cells solid is 10 nodes, and the whole file is 81 bytes. A bitmap of the same cube is 134 MB, whatever it holds.
- **The kit at D = 10 is 76 million voxels in 3,092 nodes, in a 15.8 KB file.** That's 8,468× smaller than the bitmap.
- **It can't beat randomness.** A billion coin flips is a 156 MB file, 1.17× the bitmap. The graph's savings come from repetition, and noise has none.
- **Colour is the real cost.** The graph holds shape only, and colour belongs to a place. Baking the kit's colour takes 13 MB of gzipped words against 15.8 KB of graph, 823× more. So far colour is named by a descriptor, which is 106 bytes.
- **Built (§11):** open, export and drag and drop in the stream viewer, with several whole worlds allowed in one file.
- **The format I'd pick:** a tagged-section file whose graph writes each node where it's first used, with later uses as back-references. It came out smallest of the four plain encodings on all 13 worlds before gzip. After gzip it's smallest or tied on 12, and loses the single-voxel world by one byte.

## 1. A billion cells, as an address

Each level of the tree halves the cube, so ten levels reach a single cell of 1024³. At each level one octant is chosen, `octant = bx | by<<1 | bz<<2`, which is three bits, so an address is ten octal digits.

Here's a real voxel of the kit, at (627, 310, 1009). Its address is `5 6 4 5 7 7 0 2 3 5`.

| level | side | node id | octant taken | voxels it holds | places holding this node |
|---|---|---|---|---|---|
| 10 | 1024 | 3093 | 5 | 76,250,785 | 1 |
| 9 | 512 | 3090 | 6 | 16,558,670 | 1 |
| 8 | 256 | 3003 | 4 | 1,450,513 | 3 |
| 7 | 128 | 2996 | 5 | 221,361 | 3 |
| 6 | 64 | 2054 | 7 | 67,295 | 36 |
| 5 | 32 | 1989 | 7 | 8,192 | 36 |
| 4 | 16 | 5 | 0 | 4,096 | 8,519 |
| 3 | 8 | 4 | 2 | 512 | 81,666 |
| 2 | 4 | 3 | 3 | 64 | 905,272 |
| 1 | 2 | 2 | 5 | 8 | 8,620,568 |

Read down the last column. The top of the path is unique to this place. By level 4 the walk has entered a solid 16³ block, and that one node stands in 8,519 places. Node 2, eight solid voxels, stands in 8.6 million.

That column is the whole answer to your question. The voxel has no entry of its own. It exists because ten nodes, eight of them shared with other places, happen to link up along its address. Asking "is this voxel solid?" takes ten array reads (`store.query`), whichever voxel you ask about.

The other half of the picture: a node doesn't know where it is. Node 5 is the same record in all 8,519 places. Position exists only in the walk.

## 2. Three tiny worlds, byte by byte

These are the whole graph, nothing elided. The encoding is explained in §4; for now, `00` means "a new node follows here", a byte after it is the 8-bit mask of which octants are present, and `01` means "the same node as the last one of this level".

**One voxel** in a billion cells, at the origin, 19 bytes:

```
00 01 00 01 00 01 00 01 00 01 00 01 00 01 00 01 00 01 01
└─┬─┘
  new node, only octant 0 present — nine times, then the last mask: only voxel 0
```

**All solid**, 1,073,741,824 voxels, 82 bytes:

```
00 ff 00 ff 00 ff 00 ff 00 ff 00 ff 00 ff 00 ff 00 ff    down the first octant, levels 10 to 2
ff ff ff ff ff ff ff ff                                  level 2's eight children: 2³ solid masks
01 01 01 01 01 01 01                                     level 3's other seven: "the same again"
01 01 01 01 01 01 01                                     level 4's other seven
…                                                        seven more `01` for each level up to 10
```

**A checkerboard**, 536,870,912 voxels, also 82 bytes. It's identical except that the eight `ff` level-1 masks are `96` (binary `10010110`). One byte's pattern, repeated half a billion times, with the repetition stated instead of written out.

As a complete file, on disk at `worlds/one-voxel-d10.vdag`, 69 bytes:

```
56 44 41 47  01 00 00 00                      'VDAG', version 1
44 45 53 43  0e 00 00 00  {"kind":"one"}      'DESC', 14 bytes
52 4f 4f 54  02 00 00 00  01 0a               'ROOT', 2 bytes: 1 root, D = 10
4e 4f 44 45  15 00 00 00  01 00               'NODE', 21 bytes: encoding 1, not compressed
00 01 00 01 00 01 00 01 00 01 00 01 00 01 00 01 00 01 01    the graph
```

## 3. Real worlds in the same billion cells

All D = 10. A bitmap of any of them is 134.22 MB. *File* is the whole `.vdag`, gzipped where that helps.

| world | solid voxels | DAG nodes | file | bitmap ÷ file |
|---|---|---|---|---|
| one voxel | 1 | 10 | 69 B | 1,945,184 |
| all solid | 1,073,741,824 | 10 | 81 B | 1,657,009 |
| checkerboard | 536,870,912 | 10 | 84 B | 1,597,830 |
| IFS row, ·FEV/OFEV | 899,153,920 | 65 | 159 B | 844,137 |
| **kit** | 76,250,785 | 3,092 | **15.8 KB** | 8,468 |
| gyroid | 173,009,920 | 35,382 | 211.4 KB | 635 |
| terrain | 533,024,789 | 34,762 | 251.5 KB | 534 |
| sphere | 287,850,424 | 76,266 | 461.1 KB | 291 |
| **caves** | 386,153,834 | 83,692 | **593.9 KB** | 226 |
| scatter (64 specimens) | 441,259,077 | 113,004 | 691.0 KB | 194 |
| lattice, R = 32, 16³ | 21,580,907 | 789,377 | 5.12 MB | 26 |
| lattice, R = 5, 128³ | 48,691,202 | 3,005,679 | 42.92 MB | 3.13 |
| **noise, 50%** | 536,833,167 | 19,174,216 | **156.45 MB** | **0.86** |

The kit and caves counts match the page's pinned numbers (3,092 and 83,692 nodes; 76,250,785 and 386,153,834 voxels), so these are the same worlds you fly through.

Voxel count barely predicts size. The lattice at R = 5 has an eighth of the caves' solid voxels and costs 72× the file, because its 2 million specimens are nearly 2 million different things to say (below). The row has the most voxels of any real world here and fits in 159 bytes.

### Where a world's bytes go

**The kit**, a designed world, shared at every scale:

| level | side | places (tree) | different nodes (DAG) | places per node | bytes in the file |
|---|---|---|---|---|---|
| 10 | 1024 | 1 | 1 | 1.0 | 10 |
| 9 | 512 | 8 | 8 | 1.0 | 48 |
| 8 | 256 | 40 | 18 | 2.2 | 162 |
| 7 | 128 | 320 | 144 | 2.2 | 752 |
| 6 | 64 | 1,368 | 32 | 42.8 | 288 |
| 5 | 32 | 10,944 | 256 | 42.8 | 1,216 |
| 4 | 16 | 41,208 | 77 | 535.2 | 587 |
| 3 | 8 | 271,290 | 364 | 745.3 | 3,198 |
| 2 | 4 | 1,625,369 | 1,943 | 836.5 | 12,771 |
| 1 | 2 | 10,740,753 | 249 | 43,135.6 | (inside level 2) |

As a plain octree this is 12.7 million nodes, and even at one byte a node that's 12.7 MB. As the graph it's 19,032 bytes before gzip. **Levels 5 and up, the arrangement of the whole 1024³, cost 2,476 bytes. The library of 16³ parts below them costs 16,556.** You can see the kit's own design in the numbers: places per node step up at its 4³ assembly boundaries, 2.2 at levels 8 and 7, 42.8 at 6 and 5, 535 at 4.

**The caves**, natural and mostly unique, spend 83% of their 902 KB in levels 3 and 2. Near the top almost nothing repeats (1.2 places per node at level 8); the sharing is all at the bottom, in small rock patterns.

**The lattice at R = 5, 128³** has 1.0 places per node from level 3 up, even though its specimens repeat (there are at most 2^18 recipes for 2 million cells). Its pitch of 7 isn't a power of two, so each copy lands differently against the grid and comes out a different subtree (`oneBlock` in lattice-core). Its level-3 bodies are 26.4 of its 36 MB, and they're almost entirely pointers: 9.3 million references to level-2 patterns, 85% of them repeats, under 3 bytes each. This is the world where the *pointers* are the cost.

Level 1 is free everywhere. A 2³ node's eight children are single voxels, so the node *is* its mask byte, and there are at most 255 of them.

## 4. The format

```
'VDAG'  u32 version
section*    tag (4 bytes), u32 length, bytes         little-endian; a reader skips tags it doesn't know

DESC    JSON: { worlds: [ { name, desc, view, source, voxels, nodes, print, tableWords } ] }
ROOT    varint count; u8 D per root
NODE    u8 encoding (1 = inline); u8 compression (0 = none, 1 = gzip); the graph
TBLE    one per world with a table: varint world; u8 compression; int32s
ATTR    baked colour (§6, proposed, not built)
```

*(This is the format as built, §11. The experiment's own files are an earlier shape of version 1: `DESC` is one bare descriptor, and `TBLE` is one gzipped table with no header. They still open, and §2's 69-byte file is one of them.)*

The graph, the part you asked about:

```
payload    := ref(D, root) for each root
ref(l)     := varint d
              d = 0: this is a new node of level l, and its body follows right here
              d > 0: the node is the d-th most recent one of level l
body(l)    := mask byte, which octants are present; then per present octant, in order:
              l = 2: the child's own mask byte
              l > 2: ref(l − 1)
```

Four things make this small:

1. **Levels aren't written.** The walk knows them.
2. **Ids aren't written.** The reader hands them out as it goes, children first, which `dag-core` requires. Ids in a loaded store differ from the builder's, but the voxels are the same, and ids only ever meant something inside one store anyway.
3. **EMPTY isn't written.** The mask says it. 27–43% of a lattice's child slots were empty ([nodesastuples.md](nodesastuples.md) §1).
4. **Level-1 nodes are never pointed at.** The reference would be longer than the node.

The useful property is how it degrades. **Where nothing repeats, every reference is `00` and the format becomes a plain pointerless octree, one mask a node. Where something repeats, it says so once and points back.** It only pays for pointers that do real work.

The reader is about 25 lines (`decodeInline` in the experiment), with a recursion no deeper than D.

### What's deliberately not in the file

| | why not | cost to recompute |
|---|---|---|
| voxel counts | derived by one sweep (`createCounts`) | 0.2 ms kit, 6 ms caves, 206 ms R = 5 at 128³ |
| Oh classes and poses | derived (`createClasses`), and the viewer skips them for the scatter, lattice and caves anyway | 25 ms kit |
| the hash table | rebuilt by interning as nodes load | part of the load |
| unreachable nodes | written by walking from the root, so a file is pruned by construction | none |

### The encodings compared

Bytes a node, before gzip:

| world | raw store | mask + u32 ids | back-distances | **inline** | Oh-labelled inline |
|---|---|---|---|---|---|
| kit | 36 | 23.7 | 10.4 | **6.2** | 0.67 |
| sphere | 36 | 25.4 | 13.3 | **9.7** | 0.26 |
| terrain | 36 | 25.4 | 14.0 | **10.6** | 12.5 |
| caves | 36 | 25.6 | 15.5 | **10.8** | 10.0 |
| scatter | 36 | 24.8 | 15.2 | **8.6** | 7.2 |
| lattice, R = 5, 128³ | 36 | 24.9 | 17.6 | **12.0** | (§7) |
| noise | 36 | 33.9 | 29.1 | **9.0** | not run |

How §4 of nodesastuples guessed: the child mask's "20–25 bytes" was about right (24–26 on real worlds). The back-distances' "8–10 bytes" was too hopeful (10–18, 29 on noise). Inline is the one that lands near that guess.

Whole graph, after gzip:

| world | raw store | mask + u32 ids | back-distances | **inline** | Oh-labelled inline |
|---|---|---|---|---|---|
| kit | 32.4 KB | 31.3 KB | 25.2 KB | **15.7 KB** | 1.8 KB |
| sphere | 628.7 KB | 601.3 KB | 706.5 KB | **461.0 KB** | 11.3 KB |
| caves | 838.4 KB | 806.2 KB | 820.1 KB | **593.9 KB** | 523.5 KB |
| scatter | 1.13 MB | 1.09 MB | 1.15 MB | **690.0 KB** | 613.1 KB |
| lattice, R = 5, 128³ | 44.49 MB | 42.54 MB | 37.84 MB | **30.16 MB** | (§7) |
| noise | 269.64 MB | 272.16 MB | 236.22 MB | **156.45 MB** | not run |

**gzip closes most of the gap.** Before gzip, inline is 3–6× smaller than the raw store; after it, 1.4–2×. A raw store plus gzip is a few lines of code and would be a defensible first version. I'd still write inline: it's about 25 lines each way, it saves that last 1.4–2×, and it's the easiest to read by hand, as §2 shows.

Every encoding here was read back into a fresh store, pruned and imported into the world's own store, and the root had to come back with the same id and the store couldn't grow by one node. Equal voxel sets are equal ids in one store, so that's every node recovered, not a sample. The file path went through its bytes the same way, once more with an unknown section in front that the reader had to skip. The experiment doesn't read `TBLE` back, but the viewer's reader does (§11).

## 5. The limit: a billion coin flips

Each of the 2^(2^30) possible worlds needs its own file, so on average no encoding can beat one bit a cell. The graph doesn't dodge that. It wins only where the world repeats.

| noise at 50%, D = 10 | |
|---|---|
| bitmap | 134.22 MB |
| the file (inline, gzipped) | 156.45 MB, 1.17× the bitmap |
| inline, before gzip | 172.04 MB |
| the store in memory, keys only | 690.27 MB, 5.1× the bitmap |
| with a count and pose a node, per worker | 862.84 MB |

The 19,174,216 nodes are exactly 2^24 level-2 nodes, plus all 2,396,745 cells of levels 3 to 10, plus the 255 level-1 patterns. So every node above level 1 is different, and sharing does nothing but fold the 2³ patterns. The file costs 17% more than the bitmap in the worst case possible, which is a good bound. **Memory costs 5× more**, which is the number that would actually hurt.

Real content is far from this. The worst real world here is the R = 5 lattice, still 3.13× under the bitmap on file, though at 135 MB a worker its memory is about level with it.

## 6. What the graph doesn't hold: colour

Everything above is occupancy: one bit a voxel, compressed. And there's a reason colour can't simply join in: **a node is shared across places, but colour belongs to a place.** Node 5 stands in 8,519 places. If those places want different colours, the node can't carry them.

Today colour isn't stored at all. Each world *names* a field in its descriptor, and workers evaluate it ([attrs-findings.md](attrs-findings.md)). That's why these worlds are so cheap to keep. But a file of a real baked source couldn't do that, so here's what baking would cost: one 4-byte word per **shown** voxel at lod 0, in `expandChunk`'s record order.

| world | shown voxels | shown ÷ solid | words | gzipped | descriptor | graph file | gzipped words ÷ graph |
|---|---|---|---|---|---|---|---|
| IFS row | 58,773,512 | 6.5% | 235.09 MB | 15.18 MB | 21 B | 159 B | 95,493× |
| kit | 31,767,366 | 42% | 127.07 MB | 13.05 MB | 106 B | 15.8 KB | 823× |
| scatter | 5,355,928 | 1.2% | 21.42 MB | 4.04 MB | 81 B | 691.0 KB | 6× |
| lattice, R = 32, 16³ | 16,041,929 | 74% | 64.17 MB | 32.99 MB | 127 B | 5.12 MB | 6× |
| sphere | 1,749,552 | 0.6% | 7.00 MB | 778.2 KB | 39 B | 461.1 KB | 2× |
| caves | 4,400,170 | 1.1% | 17.60 MB | 1.29 MB | 40 B | 593.9 KB | 2× |
| terrain | 4,198,891 | 0.8% | 16.80 MB | 386.7 KB | 40 B | 251.5 KB | 2× |
| lattice, R = 5, 128³ | 47,701,745 | 98% | 190.81 MB | 43.52 MB | 127 B | 42.92 MB | 1× |

(A check on the count: the solid cube's shown voxels came out 6,279,176, which is 6·1024² − 12·1024 + 8, the surface of a 1024³ cube. The row's descriptor here is only its colour's; a real one would also have to name which row.)

Reading this:

- **The more a world shares, the worse baked colour looks next to its graph.** The row and the kit are the extreme: sharing that made the graph tiny can't touch per-place words. This is the same thing step 6 found on the GPU, when the ray path's advantage fell from 86× to 1.7× ([hereandnow.md](hereandnow.md)).
- **Surfaces save a lot.** Only 0.6–1.2% of solid voxels show on the solid worlds. Words for every solid voxel would be 1.15 GB for the sphere rather than 7 MB.
- **Smooth colour gzips well.** 0.05–0.09 bytes a shown voxel on the gyroid and terrain, against 4 raw. Random-looking colour doesn't (2.06 on the R = 32 lattice).

### How a shared node can still find its own colour

The address has to come from the path, not the node, and the graph does give you one. **A solid voxel's rank**, its position among all solid voxels in Morton order, is read off the counts on the way down: at each level, add the voxels in the octants before the one taken. The voxel above has rank 67,412,895 of 76,250,785, which would index a flat array of words directly, with no per-node pointers at all. The experiment checked rank and its inverse on 100,000 random voxels in each of the kit and the caves.

The catch is that a rank covers *every* solid voxel, and we want only shown ones. "Shown" depends on neighbours, so it isn't a function of the node and can't be counted the same way (CLAUDE.md's rule about a page's attribute block is this same fact). So I'd propose:

```
ATTR    u32 offset per chunk (4,096 at D = 10: 16 KB); then one word per shown voxel,
        in each chunk's expandChunk record order; gzipped
```

That's what step 6 already does per chunk, written down. It ties the file to `expandChunk`'s record order, which would become part of the format.

**One open problem: coarse lods.** A coarse cell's colour today comes from sampling the field under it (`cellAttr`, meanDepth 1), and that sampling can land on buried positions. A file that stores only shown voxels has no answer there. It would need its own coarse words, a pyramid. On a smooth surface each lod up has about a quarter of the cells, so about a third more words, but that's arithmetic, not a measurement, and porous worlds won't follow it.

*Built since (2026-11-08): baked colour for imported assets, one word per skin voxel by rank rather than per shown voxel, in the `ATTR` section of [vdag-core.js](../vdag-core.js). See [glb-colour-log.md](glb-colour-log.md) §4.*

## 7. Oh labels: smaller still, sometimes

The labelled column stores one body per Oh class, and each edge carries a pose. Compared with plain inline, gzipped:

| world | inline | labelled | ratio |
|---|---|---|---|
| gyroid | 211.4 KB | 4.5 KB | **47×** |
| sphere | 461.0 KB | 11.3 KB | **41×** |
| kit | 15.7 KB | 1.8 KB | **8.8×** |
| lattice, R = 32, 16³ | 5.09 MB | 1.81 MB | 2.8× |
| caves | 593.9 KB | 523.5 KB | 1.13× |
| scatter | 690.0 KB | 613.1 KB | 1.13× |
| terrain | 251.4 KB | 246.1 KB | 1.02× |

It's dramatic on symmetric content and turned copies, and does nothing for natural worlds. Before gzip, the terrain is actually *larger* labelled (435.9 KB against 367.8 KB): the poses cost more than the classes save.

Two problems keep me from recommending it now:

- **Loading is slower, because the engine wants a plain store.** Every turned copy has to be materialized: 5.1 s against 0.24 s on the R = 32 lattice, 48 ms against 2 ms on the kit.
- **It hit a real wall.** On the R = 5, 128³ lattice the encoder died with `RangeError: Map maximum size exceeded` in `store.transform`, whose memo is a JS `Map` and stops at 2^24 entries. A loader going through `transform` would hit the same wall, so that world has no labelled number. Worth remembering for any labelled work: nothing in the engine hits this today, because only the tests and the kit call `transform`, on small stores.

The space is better spent if the engine itself ever draws from labelled edges (the universe note's §5.7). Then the file's format and the engine's would agree, and nothing would need materializing.

## 8. Several roots in one file

`ROOT` takes a list, and the level tables carry on across roots, so worlds in one file share what they share. Eight kits (seeds 1–8, D = 10), read back with every root held to its id:

| | nodes | graph | gzipped |
|---|---|---|---|
| eight separate files | 26,217 | 163.3 KB | 135.4 KB |
| one file | 6,558 | 38.6 KB | 30.7 KB |

Four times smaller, because they use the same parts. This matters for [universekit.md](universekit.md): a shelf of regions could share a library. The catch is that **an inline payload can't be read from the middle**. A back-reference needs everything before it, and gzip does too. Today's engine loads a whole store anyway, so that costs nothing yet, but a universe loading one region at a time would need separate sections and a shared base.

## 9. What a file is for

For most worlds, the descriptor is already the smallest possible file: the kit's is 106 bytes and rebuilds in 26 ms. So what would the graph file add?

| world | build (one thread) | load the file | file |
|---|---|---|---|
| kit | 26 ms | 2 ms | 15.8 KB |
| caves | 702 ms | 23 ms | 593.9 KB |
| scatter | 2.8 s | 32 ms | 691.0 KB |
| lattice, R = 32, 16³ | 19.0 s | 244 ms | 5.12 MB |
| lattice, R = 5, 128³ | 58.3 s | 1.3 s | 42.92 MB |

*The machine had a load average around 20 during the run, so read these as ratios, not absolutes. The byte counts aren't affected. The page builds lattices across workers, so its builds are faster than this column.*

1. **Time, on the expensive worlds.** A 128³ lattice comes back about 45× faster. On the kit it saves nothing you'd notice.
2. **Permanence.** A descriptor only means something with the code that reads it. CLAUDE.md warns that adding one draw "moves every later choice", so a descriptor from today might build a different kit next month. A file's shape stays put.
3. **Worlds with no descriptor.** Anything edited, imported or voxelized from a mesh can only exist as a file. There's none yet, but that's §6 phase 4 of [ifsandwhats.md](ifsandwhats.md).

Three traps to design around:

- **A file's colour can go stale.** The kit's colour field rebuilds its plan from the descriptor. If `kit-core.js` changes, an old file's shape still loads, but `kitColour` reads a *different* plan and lands colours in the wrong frames, with no error. So `DESC` needs a fingerprint of the plan, or the file needs baked colour.
- **A file doesn't save memory.** A loaded store is 36 bytes a node plus a count and a pose, copied to every worker, whatever the file was. The 3M-node lattice is 43 MB on disk and 135 MB per worker.
- **The lattice's colour table is big.** At 128³ it's 50.33 MB raw, 12.76 MB gzipped, 30% of that file. But four of its six words a cell (the rotation and x0, y0, z0) are recomputable from `latticeLayout`, so it could shrink a lot. This run stores it whole.

Section lengths are u32, so one section stops at 4 GB. Nothing here comes close: the largest is 156 MB.

## 10. What I'd do

1. **Inline plus gzip as format version 1**, with the sections in §4.
2. **The descriptor stays the world's identity, and the file is its cache.** Procedural worlds keep being rebuilt from their names unless the build is slow. Baked sources, when they exist, are files.
3. **No Oh labels in the file for now** (§7).
4. **No `ATTR` until there's a real baked source.** Procedural colour stays named. It needs §6's coarse-lod answer first.
5. **In the viewer:** you asked for it, and it's built (§11).

## 11. Your answers, and what got built

*Answered 2026-11-05:*

1. **"If we had more than one world I would expect it to be represented in full."** So a file holds a list of worlds, and each one has everything: all its nodes, its descriptor, its colour table and the view it was saved at.
2. **"Yes import/export would be great (drag and drop or choose file...)."** Built, below.
3. **"Still deciding on the use case for all this tech. It started as a sibling tool of the bimoblock stuff, which also has a color definition outstanding question."** So there's no baked colour yet, and `ATTR` stays a proposal. Nothing here decides the colour question, and a later `ATTR` section would slot in without disturbing today's files.

Question 4 here, DataPrism, is still open.

### Using it

[stream-viewer.html](../stream-viewer.html) has two new rows.

| control | what it does |
|---|---|
| **open…**, or drop files anywhere | every world in each file goes on the shelf, and the first one shows, at the view it was saved at |
| **export this world** | saves what's on screen as one `.vdag` |
| **add this world** | keeps what's on screen, and this view of it, on the shelf |
| **remove** | takes the world on screen off the shelf |
| **export all** | saves the whole shelf as one `.vdag` |

Shelf worlds appear in the world dropdown in a group of their own. Opening a file while something builds wins over the build. If you pick another world while a file is reading, your pick wins, and the file's worlds wait on the shelf.

The shelf lasts as long as the page does, and a reload empties it. A shelf world's permalink is what it was *built from*, because a link can't hold a file, so reloading a kit from a file rebuilds that kit from its descriptor. A world with no such origin has no link.

### Decisions you may want to look at

- **"In full" still shares bytes.** The worlds in a file share one `NODE` section, so a part used by three kits is written once (§8). Each world comes back complete, in a store of its own, and nothing refers outside the file. If by "in full" you meant each world's bytes kept separate, say so: it's a small change, and it costs about 4× on similar kits.
- **Colour is still a name, and it's the one thing a file doesn't hold in full.** The kit, the caves, the shapes and the rows name a field that this code computes. The scatter and the lattice add a table, which is in the file. So a file's *shape* outlives the code, and its colour needs the code. This is your open colour question, and I've left it open.
- **The file says when its colour went stale.** That was §9's first trap. A world's entry holds a print of its colour: a hash of the field at 256 solid voxels picked by walking the graph. A reader recomputes it and tells you in the HUD if it differs. If the code can't make the field at all, the world is drawn without colour and the HUD says that too. 256 samples catch a plan or palette that moved. They could miss a change confined to a few places.
- **Files are outside input.** The reader refuses a reference past its table, a node with no children, a read past the end, leftover bytes and a section that overruns. It holds every world to the voxel, node and table sizes beside it. Names reach the HUD escaped. The tests found one real hole: a file cut exactly at a section boundary lost its last table and still read as whole, which is why `tableWords` exists.
- **What the viewer turns away.** A world below D = 6 (chunks are 64³) and an empty world, each with a message. Such a file is still valid, and the rest of its worlds open.

### Measured

| | |
|---|---|
| six worlds in one file (kit, scatter, lattice, caves, sphere, row, as the browser test builds them) | 855,855 bytes |
| the R = 5, 128³ lattice, written by the viewer's code | 42,924,493 bytes, 136 more than the experiment's file |
| that file read in a worker on a blank page, table and all | 1.5 s |
| written back | 3.1 s |
| opened in the viewer under software rendering | about 32 s, 28 of them before the read reported back |

The last two rows are from a machine with a load average above 20. In the slow row, each frame took over a second, and with that much of the machine and main thread taken, the worker's messages crawled. **I have no real-GPU number yet**, and that's the one that matters. The main thread's own share of installing it was 201 ms for the counts and the snapshot.

### Checks

- **`test/vdag-core.test.js`** (Node, ~2 s): bytes written by hand from the format's definition, including §2's three worlds; random worlds against the dense grid that built them, every cell; each kind of world imported back into its own store, root and node count unchanged; tables and colour fields equal; several worlds of different depths; every truncation of a sample file refused; 1,500 randomly damaged files, each refused or a real, consistent world.
- **`test/browser/file.test.js`** (~75 s): real clicks, a real file input and a real drop. It builds a kit, a scatter, a lattice, the caves, a shape and a row, saves them in one file, empties the shelf and reopens the file. **Each world must draw the frame its original drew, byte for byte, raster only and ray only.** That holds the shape, the tables and the colour words at once. Then a world written again from its file must give the same bytes, and bad files, stale colour, a name that's markup, and supersession both ways get their turn.

## Questions for you

Your answers to 1–3 are in §11. Still open:

4. **Do you want to see these files in DataPrism?** `worlds/*.vdag` are real now, and an inline payload is a different animal from the raw stores you plotted in §6 there. Gzipped sections would look like noise, so I'd write uncompressed copies. Given your earlier "if it all collapses, why bother", I'd only do this if you're curious.
