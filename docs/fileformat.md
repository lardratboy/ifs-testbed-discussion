# The `.vdag` world file: format, rationale and proposed extensions

*A white paper, 2026-11-30. Format version 1, as built in [vdag-core.js](../vdag-core.js) at `cd96970`. It gathers what [binaryoutput.md](binaryoutput.md) (the format's design and measurements), [glb-colour-log.md](glb-colour-log.md) §4–5 (baked colour), [save-edits-log.md](save-edits-log.md) (saved edited worlds) and a dozen discussion notes say about the file, and writes it down as one specification. Where this paper and the code disagree, the code is right and this paper is the bug. The examples in §7 and §9 are real bytes from today's writer. The measurements are quoted from the docs named beside them; none were re-run for this paper.*

**Nothing here changes a decision.** The format is the one built on 2026-11-05 and extended with baked colour on 2026-11-08, and every proposal in §15 is one already discussed, with its status as you left it. Writing it all down in one place showed three things the separate notes don't say. (1) **A new colour store has to come with a new descriptor kind, not only a new section.** Today's reader refuses a file whose DESC says `baked` and has no `ATTR`, so a new section used under the old kind would lock old readers out where the format promises they'd see the shape. (2) **A new encoding byte in an existing section refuses the whole file** in an older reader, every world in it, while a new section costs that reader nothing. So Oh labels or a new word encoding cost more compatibility than the "the encoding byte is there for the day something wins" comments suggest. (3) **Re-exporting a file drops the sections and DESC keys the reader didn't know**, so "old readers skip it" doesn't mean "old readers keep it". §14 covers all three, with two small tightenings I'd suggest and that we haven't discussed.

**What the format is.** A `.vdag` holds one or more whole voxel worlds. Each world is a binary voxel DAG over a cube of side 2^D, written so that cost follows the number of *different* subtrees, not the number of voxels: all 1,073,741,824 cells of a D = 10 cube solid is an 81-byte file, the kit at D = 10 (76 million voxels) is 15.8 KB, and a billion coin flips, the worst case possible, costs 1.17× a bitmap. Colour is either *named* (a descriptor the reader's code turns into a field, checked by a sampled print) or *baked* (one word per voxel that can show, in Morton rank order, stored beside a second DAG of those voxels). The file is a header and tagged sections, and a reader skips tags it doesn't know. It holds no ids, no levels, no counts and no unreachable nodes. Every number it does hold is checked on reading, because a file is outside input.

---

## Contents

1. [Goals and non-goals](#1-goals-and-non-goals)
2. [The data model](#2-the-data-model)
3. [Conventions](#3-conventions)
4. [File structure](#4-file-structure)
5. [DESC: the world list](#5-desc-the-world-list)
6. [ROOT: depths](#6-root-depths)
7. [NODE: the graph](#7-node-the-graph)
8. [TBLE: a named colour's table](#8-tble-a-named-colours-table)
9. [ATTR: baked colour](#9-attr-baked-colour)
10. [The colour print](#10-the-colour-print)
11. [What a reader must check](#11-what-a-reader-must-check)
12. [Canonical bytes, versions and limits](#12-canonical-bytes-versions-and-limits)
13. [Measured](#13-measured)
14. [Implementations, tests, and three things this paper found](#14-implementations-tests-and-three-things-this-paper-found)
15. [Proposed extensions](#15-proposed-extensions)
16. [Open questions](#16-open-questions)
17. [Appendix: the grammar on one page](#17-appendix-the-grammar-on-one-page)

---

## 1. Goals and non-goals

The format was designed against five goals. Each is a rule the code keeps, and each one is the reason for a part of the layout.

| | goal | what it decides |
|---|---|---|
| G1 | **Cost follows distinct structure, not volume.** | The graph is written as a DAG, each node once, at its first use, and later uses are short back-references (§7). |
| G2 | **Files outlive code.** | Nothing derivable is stored (counts, classes, hash tables). Named colour carries a print, so a reader can tell when its code has moved (§10). The bytes are pinned by golden hashes (§12). |
| G3 | **A file is outside input.** | Every count the file states is recomputed and compared. Every reference is bounds-checked. A gzip bomb stops at 2 GB (§11). |
| G4 | **One world set, one byte string.** | Ids never reach the file, and the walk is in octant order, so the same worlds in the same order give the same bytes whatever store built them (§12). |
| G5 | **Old readers keep working.** | Tagged sections. A new feature is a new tag, which older readers skip (§12, §14). |

**Non-goals, on purpose:**

- **Reading part of a file.** An inline graph can't be read from the middle: a back-reference needs everything before it, and so does gzip. Today's engine loads a whole store anyway (§15.9).
- **Symmetry labels in the file.** Measured and set aside (§15.8).
- **Compression beyond gzip.** The platform's `CompressionStream` is available in every browser and in Node 18+. Nothing tried on top of it won by more than 10% (§9.4).
- **Saving a session.** Undo doesn't cross a save. An edited world saves flattened, as a plain baked world (§9.6).

## 2. The data model

### 2.1 A world

A world is a cube of 2^D × 2^D × 2^D voxels, each solid or empty, with 1 ≤ D ≤ 30. The cube is a complete octree. A node of **level l** covers a cube of side 2^l. The root is level D, and a voxel is level 0.

A node has eight children, numbered by **octant**:

```
o = bx | by << 1 | bz << 2          bx, by, bz ∈ {0, 1}: the low or high half on each axis
```

This is the engine's one digit order (CLAUDE.md, "Digit order is Morton, octant-major"). A voxel at (x, y, z) is reached from the root by taking, at level k + 1, the octant made of bit k of each coordinate. Its **address** is D octal digits, and nothing is stored for it individually.

### 2.2 The DAG

Two children are special and are not nodes: **EMPTY** (nothing below) and **FULL** (every voxel below solid, used only for voxels). Every other child is a node. Nodes are **hash-consed** in a store: two subtrees with the same voxels are the same node. So a world is a DAG, and its size is the number of different subtrees it has. A **level-1 node** is a 2³ block, and its eight children are single voxels, so it is entirely described by its **mask**, one byte, bit o set when octant o is solid. There are at most 255 of them.

Ids are a store's business. A store interns **children first** (a child's id is always below its parent's), and the reader keeps that by interning as it reads. The file doesn't carry ids: a world read back has the same voxels and different ids, and ids never meant anything outside one store.

### 2.3 A file of worlds

A file holds a list of worlds. Each comes back **whole**, in a store of its own, with its descriptor, colour, table, and the view it was saved at. On disk they share one graph, so a part used by eight worlds is written once: eight kits are 4× smaller in one file than in eight (§13.3). Nothing in a file refers outside it.

## 3. Conventions

- **Byte order:** little-endian throughout.
- **u8, u32:** unsigned integers of 1 and 4 bytes.
- **varint:** unsigned LEB128, seven bits a byte, low group first, the high bit set on every byte but the last. A reader accepts at most 7 bytes (49 bits). The writer computes it by division, not shifts, because a back-reference in a noise world passes 2^24 and JavaScript shifts are 32-bit.
- **tag:** four ASCII bytes.
- **Compression code**, a u8 wherever it appears: `0` the bytes as they are, `1` gzip (RFC 1952). The writer gzips a part only when that makes it smaller, so a tiny world isn't padded by gzip's header. A reader refuses any other code.
- **Word:** a u32. A **colour word** is `r | g << 8 | b << 16 | m << 24`: 8-bit channels and a high byte reserved for a material (§15.6). This is the *field* format of [attr-core.js](../attr-core.js) (`rgb8`), not the on-screen attribute word, which holds six bits a channel in its own layout.
- **MUST**, **MUST NOT**, **SHOULD** are used as RFC 2119 uses them, and describe what `vdag-core.js` does.

## 4. File structure

```
file    := 'VDAG'  u32 version  section*
section := tag  u32 length  byte[length]
```

`version` is 1. A reader MUST refuse any other version.

| tag | count | holds | since |
|---|---|---|---|
| `DESC` | exactly 1 | the world list, as JSON (§5) | 2026-11-05 |
| `ROOT` | exactly 1 | how many worlds, and each one's D (§6) | 2026-11-05 |
| `NODE` | exactly 1 | the graph of every world's shape (§7) | 2026-11-05 |
| `TBLE` | 0 or 1 a world | a named colour's table of int32s (§8) | 2026-11-05 |
| `ATTR` | 0 or 1 a world | a baked colour: the skin and its words (§9) | 2026-11-08 |

- **Order.** The writer writes DESC, ROOT, NODE, then the TBLEs and the ATTRs in world order. A reader MUST accept sections in any order: the test moves the ATTRs in front of NODE.
- **Unknown tags** MUST be skipped, by their length. This is how the format grows (§12).
- **Missing** DESC, ROOT or NODE is damage. A section whose length runs past the end of the file is damage. So is a file that ends inside a section header.
- **Repeated** DESC, ROOT or NODE: today the last one wins, in both readers. §14.3 suggests refusing it.

## 5. DESC: the world list

UTF-8 JSON, never compressed:

```json
{ "worlds": [ { "name": "…", "desc": { … } | null, "view": { … } | null, "source": { … } | null,
                "voxels": n, "nodes": n, "print": u32 | null, "tableWords": n,
                "skin": { "voxels": n, "nodes": n } } ] }
```

| field | meaning | the reader |
|---|---|---|
| `name` | what the shelf calls the world | keeps a string, cut to 200 characters; a page escapes it before it reaches the HTML |
| `desc` | the colour descriptor (§5.1), without its table, skin, words or bits, which live in TBLE and ATTR; `null` for no colour | passes it to `colourOf` |
| `view` | the camera it was saved at: `{ eye: [x, y, z], yaw, pitch }` | keeps it only if every number is finite |
| `source` | what built it, for a permalink: `{ world, depth, lattice, kit }` | keeps it only if `world` is a string |
| `voxels` | the shape's solid voxels | MUST equal the count the graph gives |
| `nodes` | nodes the shape's root reaches, level-1 nodes included | MUST equal the count the graph gives |
| `print` | the colour's print (§10) | compares it |
| `tableWords` | the length of the world's TBLE, 0 for none | MUST equal what TBLE holds |
| `skin` | a baked world's skin: its voxels and nodes | present exactly when `desc.kind` is `baked`; MUST equal the counts |

`voxels` is a float64, as every coarse count in the engine is (CLAUDE.md, "Coarse counts are float64"). It is exact below 2^53. Above that, writer and reader compute it with the same additions, so they still agree.

Unknown keys are ignored by the reader, and are not kept (§14.2).

### 5.1 Colour descriptors

A named colour is a descriptor that [colours.js](../colours.js)'s `colourOf` turns into a field `(x, y, z, level) → colour word`. The kinds today:

| `kind` | world | table in TBLE |
|---|---|---|
| `shape` | one of `experiments/shapes.mjs`'s shapes | no |
| `row` | a testbed row (sol-v4's automata) | no |
| `scatter` | the scatter world | yes |
| `lattice` | the specimen lattice | yes |
| `kit` | the kit (the field rebuilds the plan, a few ms) | no |
| `caves` | caves and mountains (rebuilds the plan, ~0.6 s at D = 12) | no |
| `clay` | clay and flat ground | no |
| `dungeon` | the dungeon (tile codes, so no worker re-runs the collapse) | yes |
| `city` | the city (rebuilds the plan) | no |
| `math` | the math world | yes |
| `baked` | data, not a name: an imported asset, a saved edited world, a destroy/ arena, an editor painting | — (ATTR) |

A named descriptor means something only with the code that reads it. The print (§10) is how a reader finds out that its code has moved since the file was written.

### 5.2 Files from before world lists

The experiment's first files (`experiments/binaryoutput.mjs`, `worlds/*.vdag`) are version 1 too. Their DESC is one world's bare descriptor, with no `worlds` array, and their TBLE is that world's table, gzipped, with no header. A reader SHOULD open them as one world with no name, view or counts to check. An ATTR in such a file is damage.

## 6. ROOT: depths

```
ROOT := varint count  u8 D[count]
```

`count` MUST equal the number of entries in DESC, and the section MUST be exactly that long. Each D MUST be 1 to 30. The viewer refuses a world below D = 6 (its chunks are 64³) with a message, but such a file is valid, and its other worlds open.

## 7. NODE: the graph

```
NODE := u8 encoding (1 = inline)  u8 compression  payload
```

An encoding other than 1 means the file is from a newer version, and the reader refuses it.

### 7.1 The inline encoding

```
payload    := ref(D_i, root_i)  for each world i, in ROOT's order
ref(l)     := varint d
              d = 0   a new node of level l; body(l) follows here
              d > 0   the d-th most recent node of level l (1 = the last one)
body(l)    := u8 mask;  then for each octant o with bit o of mask set, in increasing o:
              l = 2   the child's level-1 mask, one byte
              l > 2   ref(l − 1)
```

The reader keeps one table a level. A new node is appended to its level's table **after its body**, since its children come first. A back-reference indexes from the end of that table. The tables carry on from world to world, which is how worlds share nodes.

**An empty world** is written `00 00`, a new node with mask 0. That is the only place a zero mask is allowed. It takes no table entry.

**Level-1 nodes are written inline**, as their parent's bytes. A reference would be as long as the node. They're referenced only as the root of a D = 1 world.

### 7.2 Why it's small

Four things are left out:

1. **Levels.** The walk knows them.
2. **Ids.** The reader hands them out as it interns.
3. **EMPTY.** The mask says it. 27–43% of a lattice's child slots are empty.
4. **References to level-1 nodes.** See above.

**It degrades gracefully.** Where nothing repeats, every reference is `00`, and the encoding becomes a plain pointerless octree at one mask a node. Where something repeats, it says so once and points back. A file pays only for pointers that do real work.

### 7.3 A worked example

A D = 3 world (8³) holding two solid 4³ blocks, at the origin and in the far corner, and one voxel at (4, 0, 0): 129 voxels in 5 nodes. The whole file is 175 bytes:

```
56 44 41 47  01 00 00 00                    'VDAG', version 1
44 45 53 43  7b 00 00 00                    'DESC', 123 bytes:
  {"worlds":[{"name":"two blocks","desc":null,"view":null,"source":null,
              "voxels":129,"nodes":5,"print":null,"tableWords":0}]}
52 4f 4f 54  02 00 00 00  01 03             'ROOT', 2 bytes: 1 world, D = 3
4e 4f 44 45  12 00 00 00  01 00             'NODE', 18 bytes: encoding 1, not compressed
00 83                                       ref(3): new; mask 1000 0011, octants 0, 1, 7
   00 ff                                    octant 0, ref(2): new; all eight present
      ff ff ff ff ff ff ff ff               its children's level-1 masks: all solid (the block)
   00 01                                    octant 1, ref(2): new; octant 0 only
      01                                    its child's mask: voxel 0, which is (4, 0, 0)
   02                                       octant 7, ref(2): the 2nd most recent level-2 node,
                                            the solid block again
```

After the walk, the level-2 table is [block, single voxel], so `02` reaches back past the single voxel to the block. The second block costs one byte.

### 7.4 What a decoder can't be made to do

Levels come from the walk, so a file can't make a node whose children are at the wrong level. Ids come from interning, so they're children-first however hostile the bytes. The recursion is no deeper than D. The decoder refuses a reference past its table, a zero mask anywhere but an empty root, a read past the end, and bytes left over after the last root.

## 8. TBLE: a named colour's table

```
TBLE := varint world  u8 compression  int32[]
```

A table is data a named field reads that would be slow or impossible to rebuild from the descriptor: the scatter's and the lattice's specimen boxes, the dungeon's tile codes, the math world's objects. At most one a world. The world MUST exist, and the unpacked bytes MUST be whole int32s, as many as DESC's `tableWords`. `tableWords` exists because the truncation test found a file cut exactly at a section boundary that lost its last table and still read as whole.

## 9. ATTR: baked colour

### 9.1 Why colour can't go in the graph

A node is shared across places, and colour belongs to a place. Node 5 of the D = 10 kit stands in 8,519 places. If those places want different colours, the node can't carry them. So a baked colour is addressed by **rank**: a solid voxel's position among all the solid voxels of a set, in Morton order. A rank is read off the counts on the way down. At each level, add the voxels in the octants before the one taken. That turns a flat array of words into a field with no pointer a node.

Words aren't kept for every solid voxel, only for the **skin**: the voxels that can show, which are 0.6–1.2% of the solid voxels on solid worlds. The skin is a DAG of its own, a subset of the shape, and the words follow its rank order.

### 9.2 The layout

```
ATTR := varint world
        u8 skin encoding (1 = continues NODE's tables)  u8 compression  varint n  byte[n]: ref(D, skin)
        u8 word encoding (1 = eight bits, 2 = six)      u8 compression  word[]: one a skin voxel, by rank
```

- **The skin continues NODE's level tables.** Its payload is one more `ref(D, skin)`, numbered from where NODE's payload ended, so a skin node the shape already has costs a back-reference. A **hollow** world, whose skin is the shape itself, has the one-byte payload `01`.
- **Each ATTR forgets its own nodes after.** It continues from NODE alone (`graphEncoder(store).aside` and the decoder's twin). So ATTRs don't depend on each other or on their order, and deleting one leaves the others readable.
- **Word encoding 1** stores each word as baked.
- **Word encoding 2** stores each channel as `to6(c) = round(c · 63 / 255)`, 0–63, in its own byte. It keeps the high byte whole. The reader widens each channel to `round(q · 255 / 63)`. A stored channel above 63 is damage. `to6` of the widened value is `q` again (the error is at most 0.12 of a step), so **every lod-0 word the renderer draws is the one eight bits would give**. Only coarse means, which average widened values, can move, and by one step at most. This is what every writer in the repo uses by default: `mesh-vdag.mjs`, convert/, vdb/, destroy/, the editor and the viewer's save.
- DESC marks a baked world with `desc: { kind: "baked" }` and `skin: { voxels, nodes }`. The depth isn't in the descriptor: the word encoding says it, and the reader returns `bits: 6` or `8`.

### 9.3 A worked example

The world of §7.3, saved as the viewer saves an edited world (`flatten-core.js`): its skin, coloured red-brown in the near block and blue in the far one, at six bits. The file is 286 bytes. DESC now says `"desc":{"kind":"baked"}`, `"print":1310733474` and `"skin":{"voxels":113,"nodes":12}`. NODE is byte for byte §7.3's. The ATTR is 52 bytes:

```
00                                    world 0
01 00 0e                              skin encoding 1, not compressed, 14 bytes:
   00 83                              ref(3): new; octants 0, 1, 7
      00 ff                           octant 0, ref(2): new; all eight present
         7f bf df ef f7 fb fd fe      eight level-1 masks, each missing the one voxel that
                                      touches the block's centre: a 4³ block's 2³ inside is buried
      02                              octant 1: the 2nd most recent level-2 node, NODE's single voxel
                                      (the tables now read [block, single, shell])
      01                              octant 7: the most recent, the shell just written
02 01                                 word encoding 2 (six bits), gzip
1f 8b 08 00 …                         113 words, 452 bytes, in 33 bytes of gzip
```

The skin is 56 + 56 + 1 = 113 voxels. The single voxel costs nothing in the skin, because the shape already has it. The near block's colour, `0xc04020` as baked, is stored as `0x002f1008` (channels 8, 16, 47) and read back as `0xbe4120`, which the renderer draws exactly as it draws `0xc04020`.

### 9.4 Alternatives measured

On the three glTF assets at D = 8 and 10, each of these landed within 10% of plain gzip on eight-bit words, and none won on every asset ([glb-colour-log.md](glb-colour-log.md) §4): each channel's difference from the word before, planes (all reds, then greens, …), planes of differences, three bytes a word, and a u16 palette. Morton order already puts neighbours together, which is what a predictor would have given gzip. What's left is the textures' own variation. Dropping to six bits was what helped: the words got 41–65% smaller, because the low two bits were mostly texture noise (§13.4).

The first proposal ([binaryoutput.md](binaryoutput.md) §6) stored one word per **shown** voxel in each chunk's `expandChunk` record order, with an offset a chunk. That would have tied the file to the renderer's record order. Words by rank over a skin DAG depend only on the graph, and coarse means come exactly from rank ranges and block sums ([baked-core.js](../baked-core.js)). That also answered that proposal's open problem, a pyramid for coarse lods.

### 9.5 What a baked world promises

The skin is "every voxel that can show": conservative for imported assets, dag-core's `surfaceOf` (a solid voxel with an empty face neighbour, outside the world counting as empty) for saved worlds, every solid voxel for a destroy/ arena. A **dense** world, a word for every voxel, is a baked world whose skin is its root. The format needs nothing new for it ([densecolor.md](densecolor.md) §4).

### 9.6 Saved edited worlds

An edited world saves **flattened** (answered 2026-11-27, [open-questions.md](open-questions.md) §1). The edited root's nodes go in NODE, and its skin and words in ATTR at six bits. Each word is sampled from the field the chunk workers draw, the base under the one log's blocks and drops. It opens as an ordinary baked world everywhere, and at lod 0 it draws the session's frame byte for byte. Nothing records how it was made: no undo crosses a save. The limit is the application's, not the format's: at most `FLAT_MAX` = 2^26 skin voxels, since every chunk worker holds a copy of the words.

## 10. The colour print

A named colour can go stale. If `kit-core.js` changes, an old kit file's shape still loads, but `kitColour` reads a different plan and puts colours in the wrong places, with no error. So each world carries a **print**: a hash of its colour at 256 solid voxels the graph picks.

**The voxels** (`printVoxels`). The hash state `h` starts at `0x9e3779b9` and runs on across all 256 walks (int32 arithmetic):

```
repeat 256 times:
  id = root; x = y = z = 0
  for k = D − 1 down to 0:
    present = the octants o, in increasing order, where child(id, o) ≠ EMPTY
    h = imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5 | 0
    h ^= h >>> 13
    o = present[(h >>> 0) mod |present|]
    set bit k of x, y, z from o's bits 0, 1, 2
    id = child(id, o)
  yield (x, y, z)
```

Every walk ends on a solid voxel, so a lattice's empty air costs nothing. The walk reads only the graph's shape, never an id, so a world gives the same voxels in any store.

**The hash** (`colourPrint`): `h = 0x811c9dc5`; for each voxel, `h = imul(h ^ field(x + ½, y + ½, z + ½), 0x01000193); h ^= h >>> 15`; the print is `h >>> 0`.

- **Named:** `field` is `colourOf(desc + table)`. The reader computes the print with its own code and reports a status: `same`, `changed` (the field exists and gives other colours), `unknown` (this code can't make the field, so the world draws without colour), `unchecked` (no print in the file, or no `colourOf` handed in) or `none`.
- **Baked:** the voxels are walked over the **skin**, not the shape, because most of a thick body's voxels are inside and have no word. `field` is the whole word at the voxel's rank, high byte included, as the reader holds it (widened, for six bits). Nothing in the code can go stale for a baked world, so a mismatch means the skin and the words don't belong together, and the file is refused. A world that passes has status `baked`.

256 samples catch a plan or a palette that moved. They can miss a change confined to a few voxels. The print is a staleness check, not a checksum.

## 11. What a reader must check

Everything below is refused with "the file is damaged: …", except where it says "newer version".

| where | refused |
|---|---|
| header | under 8 bytes; no `VDAG`; a version other than 1 |
| sections | a header or body past the end; DESC, ROOT or NODE missing |
| DESC | not JSON; not an object |
| ROOT | count ≠ DESC's worlds; wrong length; a D outside 1–30 |
| NODE | under 2 bytes; encoding ≠ 1 or compression ∉ {0, 1} (*newer version*); a payload over 2^31 bytes unpacked; gzip that doesn't unpack |
| the graph | a reference past its table; a zero mask (except an empty root); a read past the end; bytes left over; a varint over 7 bytes |
| TBLE | a world that isn't there; not whole int32s; a length other than `tableWords` |
| ATTR | in a bare file; a world that isn't there, or twice; unknown encodings (*newer version*); a section that ends early; words not whole u32s; a six-bit channel over 63; **a skin outside its shape** (checked by a `union` on the reading store, which must return the shape's root, before any snapshot) |
| per world | `voxels` or `nodes` ≠ the graph's; DESC says baked and there's no ATTR, or the reverse; a baked world without both `kind: "baked"` and `skin`; the skin's counts ≠ DESC's; words ≠ skin voxels; a baked print that doesn't match |

What it does with the rest: names cut to 200 characters and escaped before any HTML, `view` and `source` kept only when well formed, unknown DESC keys and unknown sections ignored. The tests hold it to this with every truncation of a sample file and 1,500 randomly damaged files, each one refused or read as a consistent world (§14.1).

## 12. Canonical bytes, versions and limits

### 12.1 Canonical bytes

The writer walks each world's root in octant order, numbering nodes at first use. The same worlds in the same order give the same bytes, whatever store built them. The one exception is gzip's own output, which belongs to zlib's version and not the format. So the **canonical form** of a file is its bytes with every compressed part unpacked and its compression byte left out. Golden SHA-256 hashes of eight files' canonical forms (named, with a table, plain, baked at eight and six bits, hollow, and combinations) are pinned in `test/vdag-core.test.js`. **If one moves, the format moved**: add a section or an encoding instead.

### 12.2 How the format grows

The version stays 1. In order of preference:

1. **A new section.** Older readers skip it and open everything else. This is how ATTR arrived. Files written without the new feature stay byte for byte what they were, and the test holds that against the reader and writer frozen before ATTR (`test/fixtures/vdag-core-541d9d6.js`, never edited).
2. **A new descriptor kind** (`desc.kind`). An older reader's `colourOf` can't make it, so the world opens as its shape with status `unknown`. That is the designed fallback, and it's how a baked file opens in a reader from before ATTR.
3. **A new encoding byte** in NODE or ATTR. An older reader refuses **the whole file** as "from a newer version" (§14.2).
4. **A new version.** Every reader today refuses it. Only for a change to the graph itself that no section could carry.

### 12.3 Limits

| | limit | set by |
|---|---|---|
| D | 1 to 30 | the format (`MAX_D`: coordinates are int32) |
| one section | under 4 GiB | the u32 length |
| one unpacked payload | 2^31 bytes | the reader, against gzip bombs. The largest measured, a billion coin flips, is 172 MB |
| a varint | 7 bytes, 49 bits | the reader |
| a name | 200 characters kept | the reader |
| a baked skin | 2^26 voxels for a saved world | flatten-core's `FLAT_MAX`, an application limit: the words are copied to every chunk worker |
| a viewable world | D ≥ 6 | the stream viewer (64³ chunks), not the format |

## 13. Measured

All from `node experiments/binaryoutput.mjs` ([binaryoutput-results.md](binaryoutput-results.md)) unless another source is named.

### 13.1 Worlds at D = 10, shape only

A bitmap of any of them is 134.22 MB.

| world | solid voxels | nodes | file | bitmap ÷ file |
|---|---:|---:|---:|---:|
| one voxel | 1 | 10 | 69 B | 1,945,184 |
| all solid | 1,073,741,824 | 10 | 81 B | 1,657,009 |
| IFS row ·FEV/OFEV | 899,153,920 | 65 | 159 B | 844,137 |
| kit | 76,250,785 | 3,092 | 15.8 KB | 8,468 |
| terrain | 533,024,789 | 34,762 | 251.5 KB | 534 |
| caves | 386,153,834 | 83,692 | 593.9 KB | 226 |
| scatter | 441,259,077 | 113,004 | 691.0 KB | 194 |
| lattice R = 5, 128³ | 48,691,202 | 3,005,679 | 42.92 MB | 3.13 |
| noise, 50% | 536,833,167 | 19,174,216 | 156.45 MB | 0.86 |

Voxel count barely predicts size. The 128³ lattice has an eighth of the caves' voxels and 72× their file, because its two million specimens land differently against the grid and come out different subtrees.

### 13.2 The encoding against its alternatives

Bytes a node before gzip, and the whole graph after it:

| world | raw store (36 B) | mask + u32 ids | back-distances | **inline** | inline, gzipped | raw store, gzipped |
|---|---:|---:|---:|---:|---:|---:|
| kit | 36 | 23.7 | 10.4 | **6.2** | 15.7 KB | 32.4 KB |
| caves | 36 | 25.6 | 15.5 | **10.8** | 593.9 KB | 838.4 KB |
| scatter | 36 | 24.8 | 15.2 | **8.6** | 690.0 KB | 1.13 MB |
| lattice R = 5 | 36 | 24.9 | 17.6 | **12.0** | 30.16 MB | 44.49 MB |
| noise | 36 | 33.9 | 29.1 | **9.0** | 156.45 MB | 269.64 MB |

gzip closes most of the gap: inline is 3–6× smaller than the raw store before it and 1.4–2× after. Inline was kept because it's about 25 lines each way, it saves that last factor, and it's the one a person can read by hand (§7.3).

### 13.3 Several worlds in one file

Eight kits (seeds 1–8, D = 10): **163.3 KB** of graph as eight files and **38.6 KB** as one (30.7 KB gzipped), with 26,217 nodes against 6,558. Six different worlds as the browser test builds them (kit, scatter, lattice, caves, sphere, row) are 855,855 bytes in one file. A `.vox` animation writes a world a frame into one store, and its ten-frame test file holds less than half the nodes the frames would hold apart ([convert.md](convert.md), "Every frame in one file").

### 13.4 Baked colour

Solid glTF assets at six bits ([glb-colour-log.md](glb-colour-log.md) §5):

| asset | D | file | words | words' share |
|---|---|---:|---:|---:|
| prop pack | 10 | 1,219 KB | 517 KB | 42% |
| knight | 10 | 4,324 KB | 2,872 KB | 66% |
| walker | 10 | 2,591 KB | 1,709 KB | 66% |

At eight bits the same files were 2,162, 6,256 and 3,776 KB. Continuing NODE's tables saves 56–69% of the pack's skin graph (thin pieces, so the skin is mostly the shape) and 2–8% of the characters' (a shell inside a solid body shares few nodes with it). It is never a loss.

Saved edited worlds ([save-edits-log.md](save-edits-log.md) §2): clay at D = 20 is 0.2 MB, the dungeon at D = 10 8.3 MB, the kit at D = 10 13.3 MB, the city at D = 11 40.7 MB. The kit at D = 12 (885M skin voxels) and the city at D = 13 (671M) are over the limit.

### 13.5 Loading against building

| world | build, one thread | load the file |
|---|---:|---:|
| kit | 26 ms | 2 ms |
| caves | 702 ms | 23 ms |
| lattice R = 32, 16³ | 19.0 s | 244 ms |
| lattice R = 5, 128³ | 58.3 s | 1.3 s |

*Measured with a load average around 20. Read the ratios.* A file doesn't save memory: a loaded store is 36 bytes a node plus a count and a pose, in every worker, whatever the file was.

### 13.6 The limit: a billion coin flips

On average no encoding can beat one bit a cell, and the graph doesn't dodge that. Noise at D = 10 is 156.45 MB gzipped, 1.17× the bitmap, the worst case possible: every node above level 1 is different. Memory is the number that would hurt: 690 MB of keys, 5.1× the bitmap.

## 14. Implementations, tests, and three things this paper found

### 14.1 Who reads and writes

| | reads | writes |
|---|---|---|
| `vdag-core.js` (+ `vdag-worker.js`, a worker that transfers the buffers) | the reference | the reference |
| `cpp/poc/src/vdag.cpp` | an independent reader in C++, zlib for gzip; its graph decoder is `graphDecoder` line for line | — |
| stream viewer | open, drop, the shelf | export this world, export all, saved edited worlds (flatten) |
| convert/, `mesh-vdag.mjs`, `ply-vdag.mjs` | read back after every write | glb, PLY, `.vox` (a world a frame) |
| vdb/ | — | OpenVDB grids |
| destroy/, editor/ | open as an arena, as a grid | save an arena, a painting |
| export/, explore/ | read | — |

**The tests.** `test/vdag-core.test.js` (~20 s): bytes written by hand from this grammar, §2 of binaryoutput's three tiny worlds included; random worlds against the dense grids that built them, every cell; every kind of world imported back with its root and node count unchanged; several worlds of different depths; an ATTR by hand and every baked word against a Morton decode; every lie a file can tell about a baked world; every six-bit channel value; every truncation, 1,500 random damages; the frozen pre-ATTR reader; the golden hashes; and 22 mutants of vdag-core.js, each a child process that must fail. `test/browser/file.test.js` reopens six kinds of world through the viewer's real file input and real drop, and each must draw its original's frame byte for byte, raster and ray.

### 14.2 Three things writing this down showed

1. **A new colour store needs a new descriptor kind.** The reader requires DESC's `kind: "baked"` and an ATTR to come together. A future section (COLR, an inside payload, vector words) used *under* `baked` would make an older reader refuse the file as "baked colours missing". The same section under a new kind gives the older reader `unknown`, the shape and no colour, which is what the format promises. Each colour proposal in §15 is written that way.
2. **An encoding byte costs more than a section.** NODE's and ATTR's encoding bytes were left "for the day something wins". An older reader that meets a new value refuses the whole file, every world in it, where a new section would cost it nothing. For ATTR, a new section with a new kind does the same job and keeps the shape readable. For NODE (Oh labels, §15.8) there's no such road, because the shape *is* NODE. A new NODE encoding means old readers can't open the file at all.
3. **Re-exporting drops what the reader didn't know.** `readVdag` returns known fields only, and `writeVdag` writes only what it's given. So a file that went through an older tool loses its unknown sections and DESC keys. "Older readers skip it" holds. "Older tools pass it on" doesn't. [lodacne.md](lodacne.md) §8 assumed ARGS would survive a round trip; today it wouldn't.

### 14.3 Two tightenings I'd suggest (not discussed before)

- **Refuse a repeated DESC, ROOT or NODE.** Both readers keep the last one today. Nothing writes two, and a reader that took the first would read a different world from the same bytes. One line in each reader, and a damage case.
- **Say in the code that the host is little-endian.** Tables and words are read through `Int32Array` and `Uint32Array` views, which use the host's order. Every platform this runs on is little-endian, so it's correct, but a port to a big-endian host would read garbage silently. A comment, or a `DataView` where it's cheap.

Neither moves a golden hash.

## 15. Proposed extensions

Each was discussed in the doc named beside it, and each is marked with its status from [open-questions.md](open-questions.md). None is built. Sketches are as proposed then, adjusted only where §14.2 says they must be.

| § | extension | status | the doc |
|---|---|---|---|
| 15.1 | `ARGS`: a world's options as string keys and values | decided, held until needed | lodacne.md §8 |
| 15.2 | `SCNE`: placements, worlds that open placed | designed; overtaken for saving; "discuss again" | scenegraph.md §7, §11.5 |
| 15.3 | referenced children | future discussion | scenegraph.md §11.5 |
| 15.4 | `ACTR`: a population | not saved for now | scenegraph.md §11.5 |
| 15.5 | `COLR`: a colour (label) DAG | open (densecolor §12) | densecolor.md §5.2, §9 |
| 15.6 | the word, version 2: RGB888 + material | decided, not built | colororgeneralfields.md §10 |
| 15.7 | a baked inside at a coarser grain | open (densecolor §12 Q2) | densecolor.md §7 |
| 15.8 | Oh-labelled graph | measured, not recommended | binaryoutput.md §7, astravdag.md §9 |
| 15.9 | partial loading, regions, the zip container | parked | binaryoutput.md §8, universekit.md |
| 15.10 | vector fields | unanswered | morebricks.md §4, vdb/README.md |
| 15.11 | the op log as a section | declined | open-questions.md §1 |

### 15.1 ARGS: options a world carries

**Why.** A file should be able to say what a link says: its lod rule (an asset of thin sheets wants `any`), its detail, its colour mode. You asked for a generic block of string keys and values rather than a field per option ([lodacne.md](lodacne.md) §8).

```
ARGS := varint world  varint count  (varint keyLength  utf8 key  varint valueLength  utf8 value)[count]
```

- One per world, keyed by world index as ATTR is, since a character and a level in one file may want different rules.
- Outside input: caps on count and length. The viewer acts only on an allow-list of keys (`rule`, `detail`, `color`, perhaps `ray`, spelled as the URL spells them), each parsed and range-checked as the URL's are.
- Precedence: the link, then the file, then the page's default.
- A new tag, so every reader today opens such a file. Per §14.2 (3), a round trip through an older tool drops it.

**Status.** Decided, then held on 2026-11-27: "we can add it when we need it, no need to engineer things that aren't used." Two questions wait for that day: should export write every setting, or only those set on purpose; and should ARGS record what made the file (mesh-vdag's `hollow`, `bits`)?

### 15.2 SCNE: worlds that open placed

**Why.** A file holds several worlds as siblings with no positions. Placing them is done by hand with the world tool. A placements section would make a scene, a scan in tiles, or a universe one file that opens placed. You raised tiles and layers for convert/ ("each sibling world then would need at least a position offset, or Oh transforms"), and later asked to discuss SCNE again.

```
SCNE := JSON { root: <world index>, placements: [
          { world: <index> | { ref, print }, parent: <placement> | "root",
            offset: [x, y, z], turn: 0..23, scale: <power of two>,
            bind: "bake" | "link" | "overlay", moving: false } ] }
```

- Offsets are whole voxels for a baked placement and 1/256 of a voxel for an overlay (scenegraph §11.5). Turns are the 24 rotations you chose (scenegraph Q3), and scales are powers of two, so nothing is approximated, as in scene-core today. The one log stores a turn as dag-core's Oh element number, so a SCNE built from it would write that number.
- **The one log already is SCNE for baked children.** A drop op is (world, at, turn, scale), eight int32 words ([onelog-log.md](onelog-log.md)). A SCNE section could be the log's drop ops plus their worlds, embedded and sharing NODE.
- **A baked scene keeps its recipe.** The file can hold the parent, the children and the placements, plus the baked root as a cache. Taking a baked child out is then a re-bake with the others (0.2 s for 64 aligned knights).
- **A scene that contains itself** is infinite: an IFS. The reader should refuse it for now. "Refuse it" is a choice, not a law, since the testbed's cyclic rules are exactly this, cut off at a depth.
- Older readers skip it and see a shelf of worlds, which is the right fallback.

**Status.** Designed 2026-11-10 and answered "both" (embedded and referenced). *Overtaken for saving* on 2026-11-27: an edited world saves flattened instead. It is still the road to worlds that open placed: convert.md Q3, "We should discuss SCNE again", and the universe plan's "a universe in a file".

### 15.3 Referenced children

`world: { ref, print }` names a world outside the file, by descriptor or file name, with its print. A stale or wrong child is caught as stale colour is today. A file is outside input, so **a reference never fetches anything**: it resolves against what's already open, or shows as missing. **Status:** "referencing other files is a future discussion" (2026-11-27).

### 15.4 ACTR: a population

A population as its arrays (`alive`, `size`, `pos`, `vel`, `epoch`, `until`, the clock `t`), its parameters (the kind's fields and the seed) and the placement it lives in. Rooms are a cache and aren't saved. The bytes replay only on the code that wrote them, but the positions are right on any code. **Status:** "not saved for now" (2026-11-27).

### 15.5 COLR: a colour DAG

**Why.** Words by rank suit textured colour, which varies voxel to voxel. Painted colour (regions of one colour) suits a **label DAG**: a DAG beside the shape whose leaves name entries in a table of words. That is shape B of multidag-attributes, the shape you chose. The painted knight's colour was 120 nodes. An edit is a path copy of about D nodes, and the label DAG is addressed by position, so the shape can change under it ([densecolor.md](densecolor.md) §5.2).

```
COLR := varint world
        u8 encoding (1 = continues NODE's tables, typed leaves)  u8 compression  ref(D, colourRoot)
        varint n  word[n]: the table, at six bits a channel as ATTR's encoding 2
```

- Leaves are varint label ids into the table. Air is "don't care", so one colour collapses whatever shape it holds. `INHERIT` marks where a base (named or baked) shows through.
- Continues NODE's tables and forgets after, as ATTR does.
- **Under its own descriptor kind** (`{ kind: "labels" }`, or a layered `{ kind: "layers", base }`), never under `baked` (§14.2, 1).
- Needs **typed leaves in dag-core** first (decided for labels, not built), and each node's colour sums for exact coarse means.

**Status.** Densecolor's §12 questions are unanswered, apart from Q4, how to save, which went to flattening. You've since said the colour field system stays as it is ([morebricks.md](morebricks.md)). This waits on that.

### 15.6 The word, version 2: RGB888 + material

Decided 2026-11-08 ([colororgeneralfields.md](colororgeneralfields.md) §10): the on-screen word becomes a plain RGBA8 texel, eight bits a channel and a material id in the A byte. **For the file, this is mostly already there.** A file word is `rgb8 | material << 24`, and both ATTR encodings keep the high byte whole, so a material id stored today survives. What changes:

- the meaning of the high byte, which every writer writes as 0 today;
- whether six bits stays the default once the screen holds eight. Encoding 1 keeps eight, so this is a writer's flag, not a format change;
- the material's coarse reduction (a plurality, not a mean), which is the renderer's.

The A byte must be stored losslessly (attributes-q13 §3). gzip is lossless, so nothing in today's format conflicts. **Status:** decided, not built. It touches attr-core, `GLSL_ATTR` and their tests, not vdag-core.

### 15.7 A baked inside at a coarser grain

A carved asset shows its inside, where a skin-only file has no words: baked-core falls back to the mean of the nearest enclosing cell with skin, up to 64³ squares of one colour. Option E stores an inside at a coarser grain, one word per 2^k cube, k = D − 8: 1.42× the skin's words on the knight at D = 10 ([densecolor.md](densecolor.md) §7). In the file it would be a second payload per world, best as its own section with its own kind (`{ kind: "baked", inside: … }` would break older readers, §14.2). **Status:** for the carved knight you kept A ("I don't want to eat 6.8× as many words"); whether that closes it is densecolor §12 Q2.

### 15.8 Oh-labelled graph

Store one body per Oh class (a node and its 48 turned and mirrored copies), and a pose on each edge, as SSVDAG does. Measured, gzipped, against inline ([binaryoutput.md](binaryoutput.md) §7):

| world | inline | labelled | |
|---|---:|---:|---:|
| gyroid | 211.4 KB | 4.5 KB | 47× |
| sphere | 461.0 KB | 11.3 KB | 41× |
| kit | 15.7 KB | 1.8 KB | 8.8× |
| caves | 593.9 KB | 523.5 KB | 1.13× |
| terrain | 251.4 KB | 246.1 KB | 1.02× |

Dramatic on symmetric content, nothing on natural worlds. **Not recommended now**, for three reasons. Loading has to materialize every turned copy for the engine's plain store (5.1 s against 0.24 s on the R = 32 lattice). The encoder hit a JavaScript `Map`'s 2^24-entry limit in `store.transform` on the 128³ lattice. And it's a new NODE encoding, which older readers can't open at all (§14.2, 2). It pays when the engine itself draws from labelled edges (universekit §5.7), and then the file and the engine would agree. If labels ever enter the format, OpenAI's tsvdag is the warning ([astravdag.md](astravdag.md) §9): its 32-byte table of transforms on every node made its DAG 1.6× *larger*. Store one label per edge, canonical by rule (explore/'s `normPose`, the least element of its coset), never a table per node.

### 15.9 Partial loading, regions, and the zip container

An inline payload can't be read from the middle. A back-reference needs everything before it, and so does gzip. A universe that loads one region at a time would need regions in **separate sections over a shared base**: a NODE of shared parts (the kit's library), then one payload section per region that continues its tables and forgets after, exactly as ATTR's skin does today. The machinery exists (`aside`). The sharing is the price: eight kits cost 4× more apart than together.

The **zip container** (the same sections as zip entries) was parked on 2026-11-12 and never written up. It would give a file whose parts other tools can list and extract. It wouldn't give partial loading by itself, for the reason above. **Status:** parked, "future discussion".

### 15.10 Vector fields

You asked in [vdb/README.md](../vdb/README.md) whether vdb/ should carry vector grids. If they're to look at, they're words on the skin (three channels, offset-binary at six bits, `c + 32`), which the format holds today under a new kind. If they're to drive actors or debris, they need values through a volume. That's densecolor's inside question first and the store second. [morebricks.md](morebricks.md) §4 measured that bricks don't change this. **Status:** unanswered: to look at, or to drive things?

### 15.11 The op log as a section (declined)

Road 1 of open-questions §1: the base, each dropped world and the ops as a section, which reopens as the session, undo included. Declined 2026-11-27 for road 2, flattened. Autosaving the log to browser storage, as tsvdag does, was declined on 2026-11-28 as well: a file can be handed to someone, browser storage can't. Recorded here so the reasoning isn't lost.

## 16. Open questions

From the docs, unchanged (each answer is yours):

1. **SCNE.** You asked to discuss it again (convert.md Q3). With saving settled by flattening, what's left is worlds that open placed: tiles, layers, a universe. Is that wanted, and which first? (§15.2)
2. **Referenced children**, and **the zip container**: both "future discussion". (§15.3, §15.9)
3. **ARGS**, when it's needed: every setting or only those set on purpose, and provenance? (§15.1)
4. **densecolor §12**: dense source, the inside, paint as an op, cross-origin isolation, a label names a word. They decide COLR and the inside. (§15.5, §15.7)
5. **Vector fields**: to look at, or to drive things? (§15.10)
6. **DataPrism** (binaryoutput Q4): see `worlds/*.vdag` there, uncompressed? Only if you're curious.

New, from writing this:

7. **The two tightenings in §14.3** (refuse a repeated core section; say little-endian in the code). Neither changes a byte of any file. Shall I make them?
8. **Should tools keep what they don't know?** A reader could keep unknown sections and DESC keys and hand them back to the writer, so a file passes through an older tool intact. It costs a little code in vdag-core and a round-trip test. It matters only once ARGS or SCNE exist. (§14.2, 3)

## 17. Appendix: the grammar on one page

```
file      := 'VDAG' u32(1) section*                      little-endian; unknown tags skipped
section   := tag[4] u32 length byte[length]

DESC      := utf8 JSON { worlds: [ { name, desc, view, source, voxels, nodes, print,
                                     tableWords, skin? } ] }
ROOT      := varint count  u8 D[count]                   1 ≤ D ≤ 30
NODE      := u8 1  u8 comp  payload
TBLE      := varint world  u8 comp  int32[]
ATTR      := varint world  u8 1  u8 comp  varint n  byte[n]=skinPayload
                           u8 (1 | 2)  u8 comp  word[]   one per skin voxel, in rank order

payload     := ref(D_i) for each world i                 tables per level, shared across worlds
skinPayload := ref(D)                                    continues NODE's tables, then forgets
ref(l)      := varint 0  body(l)                         new; appended after its body
             | varint d (d ≥ 1)                          the d-th most recent node of level l
             | 00 00                                     an empty world (root only)
body(l)     := u8 mask (≠ 0)  then, per set bit o in increasing order:
                 l = 1: nothing    l = 2: u8 childMask    l > 2: ref(l − 1)

comp      := 0 (as is) | 1 (gzip, only where smaller)
octant    := bx | by << 1 | bz << 2
word      := r | g << 8 | b << 16 | material << 24       encoding 2: channels to6(), 0–63
print     := FNV-style hash of the field at 256 graph-walked voxels (§10)
```

## Sources

[binaryoutput.md](binaryoutput.md) and [binaryoutput-results.md](binaryoutput-results.md) (the design, every size in §13.1–13.3, 13.5–13.6); [glb-colour-plan.md](glb-colour-plan.md), [glb-colour-log.md](glb-colour-log.md) §4–5 (ATTR, six bits, §13.4); [save-edits-log.md](save-edits-log.md), [edit-saved-log.md](edit-saved-log.md) (flattened saves); [nodesastuples.md](nodesastuples.md) §4 (the first sketch); [scenegraph.md](scenegraph.md) §7, §11.5 (SCNE, ACTR); [lodacne.md](lodacne.md) §8 (ARGS); [densecolor.md](densecolor.md) (COLR, the inside); [colororgeneralfields.md](colororgeneralfields.md) §10 and [multidag-attributes.md](multidag-attributes.md) §10 (word v2, typed leaves); [morebricks.md](morebricks.md) (vector fields, packing); [astravdag.md](astravdag.md) (labels per edge); [universekit.md](universekit.md) §5.7 (labelled edges); [convert.md](convert.md) (frames, tiles and layers); [open-questions.md](open-questions.md) (status of each); [testing.md](testing.md) (the tests).
