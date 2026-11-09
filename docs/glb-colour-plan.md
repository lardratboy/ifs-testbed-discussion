# Coloured glTF assets in the viewer: the plan (2026-11-08)

**The goal** (yours, 2026-11-08): open a voxelized `.glb` in `stream-viewer.html` and see it in its own colours, at every lod, raster and ray.

**Where things stand.**

- `experiments/mesh-vdag.mjs` turns a `.glb` into `.vdag` world files, but **shape only**. Its PNG previews are coloured by the nearest triangle's texels, and that colour goes nowhere.
- The world file can't hold per-voxel data: a world's colour is a *name* (a descriptor `colours.js` resolves), and `vdag-core.js` leaves room for a later `ATTR` section.
- So the viewer draws an imported asset in gamut colour (`colourForWorld`).

**What's decided that this rests on:**

- **Colour is RGB words per shown voxel, baked, addressed by rank** (labels-kit-log §6, decision 2 as confirmed; colororgeneralfields §4). Labels are for materials (E4, after this).
- A word is 32 bits with 6 bits a channel on screen (`attr-core.js`). A baked word in the file keeps all 8 bits a channel; the job quantizes, as it does for every field.

## 1. The design

**Which voxels get a word: the skin.** labels-mesh-log §1 built the *skin*: mesh-core's voxelizer run again with every asset triangle as an open sheet and no caps, so it holds exactly the voxels a triangle touches.

- In conservative mode (mesh-vdag's default), **every voxel that can show is in the skin**. For an inside voxel next to air, the surface between them touches one of the two, and a touched voxel is filled.
- The skin is a bit DAG, so per-node counts give each skin voxel a **rank** (its position in Morton order), as colororgeneralfields §4 wants.
- It costs words for the touched voxels only. The pack at D = 10 has 2.23M skin voxels against 5.6M occupied (60% inside); at D = 12, 36M against 276M.
- What a word holds is the bake mesh-vdag's previews already do: the nearest asset triangle's texture under its footprint, times vertex colour and factor (`mesh-asset.mjs`'s `baker`).

**Lod 0: a lookup.** A shown voxel's word is `words[rank]`, found by walking the skin DAG down to the voxel and adding the counts of the octants passed.

**Coarse lods: the exact mean of the skin, not a sample.**

- `cellAttr` (chunk-core) averages a field at sub-cell centres, `meanDepth` levels down. A baked field has no value at an air or inside point, so sampling it there would be wrong.
- But a coarse cell at a place is one skin subtree, so its skin voxels are one **rank range** [r, r + n). Their mean is (prefix sum at r + n − prefix sum at r) / n, exact in two reads (colororgeneralfields §4). It is the mean of what can show, which is the right colour for a coarse cell of an asset.
- Prefix sums at every word would be 3 × 8 bytes a word (53 MB for the pack at D = 10). Instead, keep a running sum every 64 words, and scan at most 63 words at each end of a range: about 0.8 MB, at most 126 words read a mean. To be measured.
- **The edge case:** a coarse cell that holds occupied voxels but no skin (all inside). Under the adaptive lod rule it can be drawn when its neighbours aren't. It needs a fallback: the mean of the parent's skin, or the nearest skin cell's. Decide when we meet it, and count how often.

**The hook in the job.** The colour field gets an optional second method:

- `field(x, y, z)` as now;
- `field.mean(level, x, y, z)`: the exact mean under the level-`level` cell at that corner.

`cellAttr` asks `mean` when it's there and walks as now when it isn't, so every existing world is unchanged byte for byte. `fastChunk` (job-core) calls `cellAttr` too, and is held to `expandChunk` by `test/job-core.test.js`.

**The stamp rule holds.** "A word reads only inside its own chunk's box" (stream-core §2c): the exact mean of a cell reads only that cell's skin.

**Shipping the data.** CLAUDE.md's rule today is "colour fields are named, not shipped": a snapshot carries a descriptor, and every side rebuilds the field from it. A baked world's field *is* data:

- the skin's nodes;
- the words;
- the block sums.

They have to go to every chunk worker with the snapshot, as the shape's keys do (transferred once, kept for the snapshot's life, and handed to a restarted worker by the pool). That changes the rule to **"named, or baked and shipped with the snapshot"**. Confirm it at the start (§3).

**The file.** A new `ATTR` section in `vdag-core.js`, one per baked world:

- the skin graph (the NODE encoding, sharing the level tables or not: measure);
- the words in rank order (gzip);
- the descriptor `{ kind: 'baked', … }`.

Readers that don't know the section skip it, so old files and old readers still work. The reader validates it as outside input:

- the skin ⊆ the shape;
- words = the skin's voxel count;
- nothing left over.

The block sums are rebuilt on read, not stored.

## 2. The steps

Each step ends tested; CLAUDE.md's commands and rules name the suites.

1. **The bake** (Node). `mesh-vdag.mjs` builds the skin and the words beside the shape, held to the baker at every skin voxel at D = 8, and to the skin ⊆ shape by id. Print what it costs: skin nodes, words, bytes, bake time, at D = 8, 10, 12 for the pack, the knight and the walker.
2. **A baked field core** (pure, new file, e.g. `baked-core.js`): rank lookup, block sums, `field` and `field.mean`, the all-inside fallback. Tested against a dense oracle (every voxel's word, and every cell's mean by brute force at D = 8) and against `cellAttr`'s walk where both are exact (lod ≤ meanDepth).
3. **The job.** `cellAttr` asks `mean` when present; `fastChunk` the same. Expanded chunks with a baked field must equal a dense oracle's words. Every existing world must emit the same bytes (`attrs.test.js`, `job-core.test.js`, `stream-core.test.js`).
4. **The file.** `ATTR` in `vdag-core.js`: written by `mesh-vdag.mjs`, read with validation. Tests by hand-written bytes, truncation and random damage (the existing style in `test/vdag-core.test.js`), and old files still read.
5. **The viewer.** The snapshot carries the baked data to the chunk workers (`stream-pool.js`, `chunk-worker.js`, the main-thread fallback). `colourOf` resolves `{ kind: 'baked' }` from the shipped data. `colourForWorld` opens a baked world in attribute mode. `file.test.js` gets a baked world that must draw byte for byte after reopening, raster only and ray only. The ray path's attribute heap is built from the job's words, so it should come for free: check it.
6. **Try it** on the pack, the knight and the walker at D = 10, then D = 12 if memory allows. Screenshots into `docs/images/`, readings in a log (`docs/glb-colour-log.md`). Then the real-GPU frame on your machine.

**After this:** E4, the word's material byte filled from the label DAG (labels-mesh-log §6b, decision 3). It reuses step 5's shipping (a second DAG with the snapshot), with the nearest rule for insides and a chosen inside material per closed component as an import option (decisions 1 and 2).

## 3. Confirmed at the start (2026-11-08)

Your answers, recorded as decisions.

1. **The colour rule is "named, or baked and shipped with the snapshot".** A named field still travels as a descriptor. A baked one travels as data, as the shape's keys do. CLAUDE.md's rule now says so.
2. **Words for the skin.** Not every occupied voxel, and not the exact shown index, which needs a shown mask per occurrence (colororgeneralfields §4). The skin is a superset of what shows, and ranks stay a function of the node.
   - Before you answered, step 1's first probe at D = 8 found that the skin as labels-mesh built it misses a few shown voxels on the pack (3 of 105,812): inside voxels beside a hole's cap. So the skin grows a cap term (§4, and the log).
   - The same probe counted the shown voxels: 0.81 of the skin on the pack, 0.58 on the knight, 0.57 on the walker. So a surface DAG (occupied with an empty face neighbour, still a bit DAG) would save 20–43% of the words. Step 1 prints it at every depth, so it can be revisited later. Moving to it wouldn't change the file's shape.
3. **D = 10 first, and only first.** It's a reasonable start for single assets, maybe more than they need. It is not a limit: every tool keeps taking any D (`--D=`), and the cores are tested at more than one depth.
4. **Import stays in Node.** `mesh-vdag.mjs` writes coloured `.vdag` files. The viewer knows only `.vdag` files.
5. **New: skin-only storage, as a tool option** (yours, 2026-11-08). `mesh-vdag.mjs --hollow` writes the skin as the world's shape and drops the inside. It's an import choice, not a viewer option. With it, the words' DAG *is* the shape, so no second DAG ships.
   - What it costs: the inner faces of each shell become shown faces, drawn but hidden behind the outer ones, and a broken shell shows a hollow inside.
   - Coarse cells of a hollow piece also hold fewer voxels, so the adaptive lod rule may draw them thinner.
   - Step 1 measures the nodes and the lod-0 quads; the far lods are for step 6's screenshots.

## 4. Traps to watch

- **Conservative mode only.** In centres mode a shown voxel needn't be touched, so the skin isn't a superset of what shows. Refuse to bake in centres mode, or bake a wider set.
- **Caps** (found in step 1). A hole's cap decides what's inside, but it isn't the asset's surface, so it makes no voxel. Take an inside voxel beside an empty one across a cap: no asset triangle need touch it, so a skin of touched voxels misses it. The skin adds the shape's voxels within half a voxel of a cap (glb-colour-log §1).
- **Coarse counts are float64**, and `isFull` is the only test of fullness (CLAUDE.md). Rank sums at D ≤ 12 are below 2^53, so they're exact.
- **Brick dedup** (ray path) rests on a brick's cells being a function of its node and lod. Words aren't in the dedup, and a page's attribute block belongs to the page (CLAUDE.md), so baked words don't break it. Check it anyway.
- **The print.** A baked world's print is of its own words, so a reader's comparison is with the file itself; the print guards named fields, not baked ones.
- **The shelf and `saveView`.** A baked world comes from a file and can't be named by a link (`sourceOf`), like any world from a file today.
