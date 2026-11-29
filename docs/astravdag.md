# Astra's VDAG: OpenAI's tsvdag ("Timberfield"), read against ours (2026-11-28)

*You asked whether anything in the way OpenAI implemented TSVDAG is useful to us. Their project is `../../openai/tsvdag`: a first-person WebGL2 sandbox called Timberfield, about 3,800 lines with no dependencies and no build step, like ours. I read all of it, ran their 28 tests (all pass, 7 s) and their stream bench, and wrote [experiments/astravdag-sketch.mjs](../experiments/astravdag-sketch.mjs). The sketch copies their `src/`, turns their transforms off in two places, and counts nodes on 48 surface tiles and 96 underground ones (5 s, exact counts). I didn't re-read the TU Delft paper their README cites. Everything below is about what their code does.*

**Answered 2026-11-28: no autosave.** You declined saving edits to browser storage the way Timberfield does. Browser storage is limited, and it can't easily be handed to anyone else without many steps in the web debugging tools. Persisted `.vdag` files cover it for now. Q1 (§10) is closed, and the autosave idea below stands only as a record of what they did. **Nothing else in Timberfield needs a closer read** (Q2, the same day), so the review is finished and §10 has no open questions.

**Nothing here changes a decision. The measurements back two decisions we already made.** First, one shared store. Their DAG interns each tile in its own table, and one table across the same tiles has **2.2× fewer nodes** on the surface and **1.85× fewer** underground. That is more than their transforms save. Second, keeping symmetry labels out of the node format until they pay for themselves. Their transforms (four quarter turns about Y, plus a one-voxel shift at 2³ bricks) cut nodes by **1.26×**. But every node carries a 32-byte table of its transforms, which doubles its size, so as built **the transforms make the DAG 1.6× larger**, not smaller. Our Oh census (hashcons-findings §1) measured what labels could buy. Their code shows the trap in storing them: keep one label on each edge, never a table of every transform on each node.

**Two ideas are worth knowing, and neither needs building now.** (1) **Edits survive a reload.** Every brush stroke goes into IndexedDB as a sparse patch over a deterministic generator, in one transaction, with a check that stops two tabs from fighting. Our one log would carry that over nearly as is: its ops are small, and replaying them is what a tailer already does. (2) **Rubble that tumbles and lands turned, without re-voxelizing.** A falling piece spins freely for the eye, then lands in the nearest of the 24 cube rotations that fits. The voxels map one to one by a signed axis swap. That answers the cost destroy/README's Q2 (toppling) named. You said toppling was fine as it is, so this is only a note. Everything else they did is simpler than ours, usually by giving up something we rely on: one store, a lod from the DAG, content-addressed stamps, and a file format.

## The short version

- **What it is.** A Minecraft-style sandbox at eight voxels to a block. Tiles are 128 × 384 × 128 voxels (three stacked 128³ roots). There is one small DAG per tile, with occupancy and colour as two roots in one pool. It draws merged quads from instanced rectangles, with shadows, fog and a sky. You can walk, fly, mine, place and paint, and there are caves with ore, rubble that falls, and saves in IndexedDB.
- **The transforms cost more than they save** (§2). As built: 1.26× fewer nodes, 1.6× more bytes. The "translation" is an XOR on a 2³ brick whose filled cells all sit in one half, which is really a mirror. It saves 1% on the surface and nothing underground. The turns do the work.
- **Per-tile tables leave about half the sharing unused** (§3). With no transforms and one shared table, the surface DAG would be **3.3× smaller** than theirs: 990 KB against 3,222 KB.
- **The DAG isn't what they draw** (§4). Unedited tiles are meshed straight from the generator's column descriptions: 0.21 ms a surface tile, against 12.85 ms when the DAG is built as well. The DAG exists only within one tile of the camera and on edited tiles. Their lod coarsens heightfield columns (2×2, 4×4) and works only on unedited surface. Caves, edits and their neighbours stay at full detail at any distance.
- **Colour is a second DAG over per-voxel values** (§5): a 4-bit material, 24-bit RGB, a flag and an ore code. This is the "colour DAG" road densecolor.md compares, and it gives them colour inside solids, which we only get from named fields.
- **Edits** (§6) are copy-on-write paths, sparse patches saved to IndexedDB, and per-face revision counters that drop stale meshes. Our stamps are content-addressed, which is strictly stronger: an undo back to old content hits the cache, and a counter can't do that. Their autosave is the part we lack, and you've declined it: `.vdag` files are how edits persist (§10).
- **Destruction runs in the streamed world** (§7), across tile seams. It has a support search on a budget and rigid pieces that land on cube rotations, and it rolls back if the save stalls.
- **Tests** (§8): 28 tests with good dense oracles (copy-on-write against a dense volume, lod seams by boundary coverage, halo agreement on every axis). There are no mutants, no browser tests, and only one pattern tests the transforms.

## 1. What they built

| part | Timberfield | ours |
| --- | --- | --- |
| world | signed tiles 128 × 384 × 128, endless in x and z, layered in y; 8 voxels a block | one root, 2^D a side; universes and the endless lattice place worlds as instances |
| DAG | one per tile, local intern table, `Int32` children; uniform leaves are negative values | one hash-consed binary store (`dag-core.js`), children-first ids, float64 coarse counts |
| transforms | 4 turns about Y on every ref; an XOR shift on 2³ bricks | none stored; Oh classes counted (`createClasses`) |
| colour | a second root in the same pool: per-voxel material + RGB + ore | the 32-bit attribute word; named fields or baked skin words by rank |
| what's drawn | merged quads, 16 bytes each, instanced 2 triangles | 4-byte records, instanced cubes with 3 faces each; ray path optional |
| lod | column coarsening of the generator's heightfield, surface only, exact rim | from the DAG, per 8³ brick (`shadow` by default), every world, edited or not |
| edits | copy-on-write paths, sparse patches, revision counters | the one log, snapshot and tailer, epochs, content-addressed stamps |
| saving | automatic, IndexedDB, per tile-local voxel index | explicit, a flattened `.vdag` (versioned, golden bytes) |
| destruction | in the world, across seams, rigid pieces | destroy/, a dense arena, exact mass |
| tests | 28 in 7 s | ~30 min Node + ~44 min browser, mutants, lockstep |

Tile sizes for scale: a surface tile's merged mesh is 1,208 quads (19 KB). Its DAG is about 1,070 nodes with transforms (51,552 nodes over 48 tiles).

## 2. The DAG and its transforms (measured)

**How a reference works** (`src/dag.js`). A positive ref is `id << 5 | shift << 2 | turn`. Zero is air and a negative value is a uniform leaf. To read child `i` of a turned, shifted node, it un-shifts (`i ^ shift`), un-turns through a lookup, reads the stored child, and turns that child by the same amount. Shifts are only nonzero at 2³ bricks, whose children are leaves, so they never compose. Interning registers all 32 transformed signatures of a new node in the level's table. A later node that matches any of them comes back as the earlier node plus a transform. That makes the first node seen the canonical one, rather than the smallest form.

**The `normal` table.** Two refs to the same content must compare equal, and a symmetric node has several transforms that give the same pattern. So each node keeps 32 bytes, one for each transform, naming the canonical transform for it. The child step reads that table every time (`rotate`). A node is then 32 bytes of children plus 32 of table. With no transforms the table has nothing to say, so a plain build wouldn't need it.

**The "translation".** A shift on an axis is allowed only when every filled cell of the 2³ brick has the same bit on that axis. Moving such a brick one voxel along that axis is the same as XOR on that bit, which is a mirror of the brick. It's a one-voxel translation of a half-empty brick, not translation in general.

**The measurement** ([experiments/astravdag-sketch.mjs](../experiments/astravdag-sketch.mjs); tiles x −4..3, z −3..2; underground y = −1, −2):

| transforms | surface nodes | surface bytes | surface, one table | underground nodes | underground bytes | underground, one table |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| turns + shifts (theirs) | 51,552 | 3,222 KB | 23,178 | 65,009 | 4,063 KB | 35,194 |
| turns only | 52,047 | 3,253 KB | 23,204 | 65,009 | 4,063 KB | 35,194 |
| shifts only | 62,949 | 3,934 KB | 31,546 | 82,240 | 5,140 KB | 43,233 |
| plain | 64,954 | 2,030 KB | 31,675 | 82,240 | 2,570 KB | 43,233 |

Bytes are 64 a node with transforms and 32 without. The first row is checked node for node against their unpatched build.

**What it says.**

- **Turns buy 1.25×, shifts about 1%.** Underground, shifts buy nothing at all. The geology is built from half-block cells (4³ voxels each), so a fresh cave tile has no 2³ bricks for a shift to act on.
- **The table turns a 1.26× node saving into a 1.59× byte loss** on the surface, and a 1.58× loss underground.
- **This fits our census.** C4 has order 4, and our Oh census found 1.5–3.6× from the full 48 labels on asymmetric shapes, terrain among them (hashcons-findings, "Smooth shapes settle Q16 on 8³"). A quarter-sized group getting a quarter-ish of that is about right.

**How it could have paid.** Store a label on the edge, which their ref already does, and keep at most a couple of bits per node for its stabilizer, so a label can be reduced to canonical form arithmetically. Our `createClasses` already does it this way: the label an edge would carry is "the smallest element of its coset" (dag-core.js). Under that layout their 1.26× fewer nodes would be close to 1.25× fewer bytes (my estimate, not built). **That's the lesson to keep if labels ever enter our node format:** one label per edge and a canonical choice by rule. Never a per-node table of every transform. Ray-findings Q3 (sharing ray bricks across rotations) is the open question where that would matter. It's still unanswered.

## 3. One table per tile (measured)

The same table's "one table" columns: interning all 48 surface tiles into one table gives **2.22× fewer nodes** than 48 tables (2.05× with no transforms). Underground it gives 1.85×. Tiles repeat each other's column profiles, trees, rocks and rock, and a local table can't see that. **Plain hash-consing in one table (990 KB) is 3.3× smaller than what they ship (3,222 KB).** Underground it's 3.0× smaller (1,351 KB against 4,063 KB).

What per-tile tables bought them is simplicity:

- A worker owns a tile's DAG outright.
- Evicting a tile frees its memory.
- Compaction is local: `TileEditor` re-interns the reachable nodes when the pool passes twice its live size.

We pay for one store with `prune`, the snapshot and tailer, epochs, and the rule that a tailer starts at `store.maxId + 1`. In exchange, sharing works across the whole world, files are canonical, and a stamp names a node anywhere. Their numbers suggest that trade is worth it even for plain terrain.

## 4. The DAG isn't what they draw

**Two roads to a mesh.** An unedited tile is meshed from the generator's column and box descriptions (`landscapeMesh`, `geologyMesh`) without building a DAG. The DAG is built only for tiles within one tile of the camera (a 3 × 3 × 3 block, for picking and collision) and for edited tiles and their face neighbours (`detailedMesh` walks the octree). The bench (their `tools/bench-stream.mjs`) shows why:

| layer | detail | median ms | p95 ms | quads |
| --- | --- | ---: | ---: | ---: |
| surface | mesh | 0.21 | 2.23 | 1,208 |
| surface | mesh + DAG | 12.85 | 28.88 | 1,208 |
| surface | 2×2 mesh | 0.69 | 1.65 | 519 |
| surface | 4×4 mesh | 0.47 | 1.25 | 487 |
| underground | mesh | 1.78 | 2.16 | 1,622 |
| underground | mesh + DAG | 6.39 | 7.73 | 1,622 |

Building the DAG costs about 60 times what the mesh does. So their DAG is an edit buffer near the player, not the world's representation. The two roads are twins in our sense: they must give the same faces. Their geology test checks it ("cave mesh covers exactly the exposed solid cells with their DAG materials"), and so do the entrance tests. Our DAG is the source of every lod, the ray path, files and stamps, and a world's DAG is built once, not per tile and per worker (their worker cache holds 20 tiles).

**Their lod** is the generator's. Out to 3 tiles is full detail, out to 8 is 2×2 columns, and beyond that 4×4. Interior columns take the centre column's height. A two-block rim stays exact, so neighbouring tiles at different lods meet without cracks by construction. Columns at cave entrances, shorelines and structures keep their detail. The seam test is neat: it expands only where the mesh meets the tile boundary and counts each boundary cell, so it catches both gaps and extra faces however the quads were merged (`tests/lod.test.js`). The limit: the lod exists only for heightfield terrain that hasn't been edited. Caves, edited tiles and their neighbours are full detail at any distance. Ours works on any world, and edited worlds included.

**Their quads** are 16 bytes: origin, extent, face, and the 32-bit value in two halves. Faces of one value are merged in two one-dimensional passes. The fragment shader adds world-space hash noise at voxel, half-block and block scale, so a merged 64-voxel face still looks voxel-textured without storing anything. Ours are 4 bytes a cube with three faces drawn, and export/ already merges (off by default because of T-junctions, export-core.js). Their meshes have the same T-junctions. A raster-only renderer doesn't mind them.

## 5. Colour

The value of a filled voxel (voxcolors.md, their own write-up, which is good):

| bits | meaning |
| --- | --- |
| 0–3 | material, the index into a 16-colour palette |
| 4–27 | RGB, 8 bits a channel |
| 28 | the RGB is explicit (so black paint is possible) |
| 29–30 | ore: none, copper, iron, gold |

Occupancy and colour are two roots in one pool. The occupancy root turns every filled leaf into −1, so colour differences never split shape. A paint stroke copies one path in the colour root and leaves occupancy alone. This is the colour-DAG road: [densecolor.md](densecolor.md) found "painted wins by a colour DAG", and multidag E1/E3 measured it. Every voxel has a colour, insides included, which we have only for named fields. Their own doc names the cost: fine paint with many values kills sharing. Our choice, words by rank for imports and named fields for procedural worlds, isn't challenged by anything here. You've also said the colour field system stays as it is (morebricks).

Two smaller things. **Water is filled** in the occupancy root, so `material === 7` is special-cased in the mesher, the collision code and the shader. Occupancy doesn't mean solid there, and the rules leak. **The ore survives paint** (`0x10000000 | rgb << 4 | old & 0x6000000F`), so the HUD can still name copper under paint. That's a small example of an attribute that's more than colour, which is what the reserved 14 bits of our word are for.

## 6. Edits, saving and undo

- **Copy-on-write in batches.** `setMany` buckets a stroke's voxels by octant and rebuilds each touched path once. The old roots stay valid, and a test checks the old root against a dense copy at every step (2,100 random edits).
- **Saving.** Each tile's patch maps a tile-local voxel index to a value. A stroke that touches several tiles writes them in one IndexedDB transaction. Inside that transaction it checks a "reset generation", so a tab opened before a reset can't restore old patches. On load the worker regenerates the base and replays the patch. Zero means removed, and deleting an entry brings back the generated value. A failed save keeps the tile's patch resident until it lands.
- **Stale meshes.** A tile's stamp is its revision plus, for each neighbour, a revision counter for the face they share. That face counter moves only when an edit touches that boundary. A reply whose stamp is out of date is dropped and the old mesh stays until the new one arrives.
- **Undo.** 100 diffs in memory, lost on reload, though the edits themselves persist.

**Against ours.** The log, the snapshot and tailer and the one-root rule are heavier, but they buy transactions across workers, scenes and drops. They also give content-addressed stamps: the same seven nodes give the same bytes, so an undo hits the cache. Their counters only ever go up, so an undo rebuilds. **What we lack is persistence.** Nothing in the stream viewer survives a reload: no IndexedDB, no localStorage, no `beforeunload`. An edit session is kept only by exporting (flatten-core). The log is a natural thing to autosave: ops are small, and "latest counts from op 0" is already how a follower replays. The catch is drops: an op that places a world needs that world's bytes stored too. **Declined** (§10 Q1): an export is a file you can hand to someone, and browser storage isn't.

## 7. Destruction in the streamed world

`G` fires a burst with a jagged radius of 9–15 voxels. What it does (`src/destruction.js`, ~500 lines):

- It carves, then looks for loose pieces with a 26-neighbour search that crosses tile seams. Downward contacts are tried first, so grounded rock is found quickly.
- The search has a budget of 65,536 cells, at most 64 pieces of 32,768 cells each. A component that reaches the edge of the search box or the budget stays where it is.
- Loose pieces become rigid bodies. Small rubble is clustered into 2³ or 3³ bodies and thrown outward.
- A body spins about a random axis for the eye. On landing it tries the 24 cube rotations nearest its pose (by quaternion dot product) and nine nearby offsets, and takes the first that fits. Then `rotateVoxels` maps every voxel to one cell by a signed axis swap, carrying its value.
- The tiles involved are pinned while the burst runs, and lower layers load as pieces fall. When everything settles, one transaction saves the carve and every deposit. If it stalls, the terrain is restored.
- Tests check that coloured rubble is conserved across horizontal and vertical seams, eviction and reopening.

**Against destroy/.** Ours is a dense arena with exact mass and debris that bakes back. Its README Q2 said toppling "would need the bake to re-voxelize a turned piece." Theirs shows it doesn't, if the landing pose is restricted to a cube rotation: the piece turns exactly, the way our placements already turn by Oh elements (`scene-core.js`). The tumble in flight is only for the eye. You answered Q2 "fine the way it is", so this is a note, not a proposal. The other difference is where it runs. Theirs is in the streamed, saved world. Ours would need the arena's rules inside the stream viewer's edit transaction, and nobody has asked for that.

## 8. Tests and code

**Good.**

- Dense oracles: copy-on-write against a dense 16³ volume, sampled tiles against the layer and box arithmetic, cave meshes against exposed cells.
- The lod seam test by boundary coverage.
- Halo agreement checked on every axis, so tiles generated in any order agree.
- Streaming tests driven through the real worker entry point with fake stores.
- A bench that prints medians and p95.

**Missing, by our standards.**

- No mutants, so nothing shows that a test can fail.
- Only one pattern tests the transforms: a single voxel in each of the eight positions. Nothing checks the `normal` table on a symmetric node, which is where the canonical form matters.
- No browser or GPU tests. No twin of the shader's colour decode.
- Saves are keyed by tile-local index, so a change to `TILE` would orphan every save. They had to migrate once already ("existing surface saves keep their original tile keys"), and there are no golden bytes.
- A float DDA in `pick`, which breaks ties by `<`. Ours divides, so an exact tie is a tie (`edit-core.js`).

**The code is dense.** Many statements share a line. Comments are one-line rules, and there are magic numbers (a far plane of 160.04, a shadow box of 47 × 47 × 70) with no reason given. The README and voxcolors.md are well written for a player and a reader, and the HUD is polished: a compass, a map, touch controls, a reset dialog and ARIA labels. I didn't find a correctness bug in what I ran.

## 9. What I'd take, and what I wouldn't

**Worth keeping in mind** (nothing built):

1. ~~**Autosave the one log** to IndexedDB, keyed by the world's descriptor, with the bytes of any dropped world.~~ **Declined 2026-11-28** (§10 Q1): persisted `.vdag` files work for now.
2. **If labels ever enter the node format:** one label per edge, a canonical label by rule, and at most a stabilizer per node. Never a per-node table of every transform. Their 32 bytes a node is the measured warning.
3. **If destroy/ ever revisits toppling:** tumble for the eye, land on the nearest cube rotation that fits, and re-voxelize nothing.
4. **The boundary-coverage seam test** is a clean way to hold two meshes to the same edge without caring how they merge. Our `quadsShown`/`shownMask` check plays that role for records, so this is only worth remembering for a mesher like export/.

**Not worth taking:**

- per-tile tables (§3);
- meshing from the generator alongside the DAG, which makes two roads to keep in step and gives no lod for caves or edits (§4);
- C4-only turns and XOR shifts (§2);
- 16-byte quads with heightfield coarsening as the lod;
- water as filled occupancy.

## 10. Questions

1. **Should edits survive a reload?** The stream viewer could autosave the one log (and dropped worlds' bytes) to IndexedDB, and offer "resume" when the same world opens. Today a session is kept only by exporting it. Is that wanted, or is export enough?

   **Answered 2026-11-28: export is enough.** "I don't think we should utilize local storage for edits the way Timberfield did. Local storage is limited and can't easily be given to somebody without many steps in web debugging tools. Persisted .vdag files work for now." Nothing to build.
2. **Anything in Timberfield you want looked at more closely?** I skimmed their HUD, movement and math sculptures, and read the DAG, tiles, streamer, renderer, geology, storage and destruction in full. If something there caught your eye while playing it, say which and I'll read it against ours.

   **Answered 2026-11-28: nothing.** "Nothing needs to be looked at more closely." The review is finished, and both questions are closed.
