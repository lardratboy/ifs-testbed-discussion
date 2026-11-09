# Colour, or general fields: what a voxel carries, where it comes from, and meshes as the first baked source

*A discussion starter, 2026-11-07. You asked to discuss colours and general fields here, and first asked whether a mesh could be voxelized into our DAG. Your answers so far: the meshes are **game assets, mostly**; **a library** of them is the most useful form; voxelized models should carry **baked attributes**; and you'd like to see them **filling D = 8 to D = 12**, which is 256³ to 4,096³ (side 2^D).*

*Nothing in the engine changed. To replace guesses with numbers I wrote [experiments/mesh-sketch.mjs](../experiments/mesh-sketch.mjs), ~3 min: three stand-in game assets voxelized at D = 8, 10 and 12, a dense oracle, and baked words under several layouts. Recommendations are marked. §9 is the questions only you can answer.*

## Abstract

- **A mesh becomes a DAG with the build we already have.** `fromField` asks each cell "all in, all out, or mixed?". For a mesh that's "does any triangle touch this box?", and if not, "is one point inside?". Each cell inherits its parent's triangles, as the caves' cells inherit primitives. At D = 12 the three assets build in 10–19 s on one thread, about one triangle test per cell. At D = 8 they equal an independent dense voxelization, voxel for voxel.
- **The graph stays small.** At D = 12 the 1,280-triangle rock is 372K nodes, and the hut 2.7K, because flat walls repeat like the kit. A library item is one root, so placing it a thousand times, turned any of 24 ways, costs nothing more in the graph.
- **Colour can't share, so baked words dominate.** At D = 10 the rock's graph is 48K nodes, about 1.7 MB, against 1.3M shown voxels, 5 MB of words at one word each. Every scheme that indexes words from the node alone spends more than one word per shown voxel. The best I measured is 1.1–2.9×.
- **But rank order makes the coarse mean exact and free.** Words in Morton rank order put every node's voxels in one contiguous range. A prefix sum then gives the exact count-weighted mean under any cell, at any lod, in two reads. That answers binaryoutput §6's open problem (coarse lods for baked colour), and it beats today's `meanDepth` sampling of named fields on both cost and accuracy.
- **General fields split by how much they vary.** A field that's constant over large regions (material, water, ownership) can be a DAG of its own, with labels instead of a bit, and shares like geometry. A field that varies voxel to voxel (texture colour, normals) is per-place words. Colour today is a third kind, a *named* formula, and stays one for procedural worlds.

---

## 1. Where colour stands

| | today |
|---|---|
| **The word** | 32 bits: RGB at 6 bits a channel in the high bits of R, G, B bytes, 14 bits reserved and written 0 ([attributes-q13.md](attributes-q13.md), `attr-core.js`) |
| **Where words come from** | A *named field*: each world's snapshot carries a descriptor, and `colourOf(desc)` turns it into a function of position on whichever thread asks ([colours.js](../colours.js)). Nothing is stored; workers evaluate it per shown cell |
| **Coarse lods** | The count-weighted mean, approximated by descending `meanDepth = 1` level and sampling sub-cell centres (`cellAttr`). It's within one step of the exact mean on 78–100% of words, depending on world and lod ([attrs-findings.md](attrs-findings.md)) |
| **Edits** | An overlay: a voxel's colour is the latest placed block over it, or else the world's field (`editedField`, `createBlockTable`) |
| **Files** | The descriptor plus a print of the field, so a stale field is caught. Baked colour (`ATTR`) was proposed in [binaryoutput.md](binaryoutput.md) §6 and parked until a real baked source existed. **Meshes are that source** |
| **Cost** | Since step 1 ([job-speed-log.md](job-speed-log.md)), colour is most of a chunk job: the kit's field is about 0.6 µs a word, and a coarse word asks up to 8 points |

The rule that made this work, **colours are named, not shipped**, holds because every world so far is a formula. A textured mesh isn't one. Its colour lives in an image addressed through UVs, so it has to be baked into words or shipped with the mesh. You've chosen baked, and I agree: shipping meshes to workers would make every word a nearest-triangle search (about 2 s for a D = 10 rock's words, §5) inside every job.

## 2. Three sources, and how they compose

Every attribute a voxel can carry comes from one of three sources:

- **Named:** a formula of position and a descriptor. It costs nothing to store and is evaluated per word. All of today's worlds use it.
- **Baked:** words stored per place, read by rank. Meshes are the first use. It costs memory and file bytes, and a read is an array lookup.
- **Overlay:** edits. A table of placed blocks, consulted first.

A world is a stack of these. A voxel's colour is the overlay's if an edit covers it, else the baked item's if an item covers it, else the named field's. That's how a world mixes library items on procedural terrain: the scatter world already places specimens on hills, with each specimen's colour in its own frame. A placed mesh is the same thing, with the specimen's gamut formula replaced by the item's words.

## 3. Meshes as volumes: the build

**The cell test.** `fromField` builds top down and asks each cell for one of three answers. For a mesh:

- *Mixed:* some triangle touches the cell's box. That's Akenine-Möller's 13-axis separating-axis test, on a box grown by a hair so it errs toward "touches", which only costs a split.
- *Otherwise all inside or all outside:* a box that no triangle touches lies wholly on one side of the surface, so one point decides it.

**Triangles are inherited, as in the caves.** A cell tests only the triangles that touched its parent, so the fine levels see about one triangle per cell. The build *is* the acceleration structure; no BVH is needed.

**Inside, without casting rays from scratch.** A cell's winding number is its parent's plus the signed crossings of the segment between their two centres. That segment lies inside the parent's box, so only the parent's triangles can cross it. Every inside test is a handful of segment–triangle tests. The root starts from a point outside the world, where the winding number is 0.

**Game assets aren't watertight**, and the sketch's stand-ins are built to show it. The hut has overlapping closed boxes (walls, door, roof, chimney) and an open sign. The tree is a closed trunk under 32 open crossed cards, the way game foliage is made. Three rules handle that:

- **A component with an edge used by only one triangle is open,** and only ever voxelized as a surface. A crossing count is path-dependent across an open sheet, so it can't say "inside".
- **Each closed shell's orientation comes from its signed volume.** A shell modelled inside out has its crossings flipped. Overlapping shells then add instead of cancelling, and "inside" means a winding number above 0: a union.
- **Two modes:** *centres* (a voxel is solid if its centre is inside a closed shell) and *conservative* (also any voxel a triangle touches). Open sheets are always conservative. Conservative keeps parts thinner than a voxel. Centres keeps edges crisper. They differ by 0.2–2.7% of solid voxels here.

The robust form of "inside" for broken meshes is the generalized winding number (Jacobson et al. 2013), which sums solid angles instead of counting crossings and degrades gracefully across holes. It needs every triangle per point, or a fast approximation (Barill et al. 2018). I'd only reach for it if real assets show holes in closed parts. The first real asset did have holes, and capping them was enough (next section).

### What it costs

`node experiments/mesh-sketch.mjs`, one thread, M2 Max, centres mode. Each asset fills 92% of the world:

| asset | triangles | D | side | nodes | solid voxels | build | cells asked | triangle tests / cell |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| rock | 1,280 | 8 | 256 | 5,828 | 2.27M | 0.1 s | 0.36M | 2.0 |
| | | 10 | 1,024 | 48,145 | 145M | 0.7 s | 5.8M | 1.2 |
| | | 12 | 4,096 | 371,699 | 9.27G | 9.8 s | 93M | 1.1 |
| hut | 58 | 8 | | 543 | 3.08M | 0.1 s | 0.59M | 1.1 |
| | | 10 | | 1,338 | 197M | 0.9 s | 9.5M | 1.0 |
| | | 12 | | 2,703 | 12.6G | 13.6 s | 152M | 1.0 |
| tree | 112 | 8 | | 3,786 | 0.35M | 0.1 s | 0.70M | 1.3 |
| | | 10 | | 12,610 | 9.9M | 1.2 s | 12M | 1.1 |
| | | 12 | | 37,695 | 424M | 18.6 s | 202M | 1.0 |

Readings:

- **Build time follows the cells asked, about 16× per two levels**, as surface area grows. It doesn't follow the triangle count: the 58-triangle hut is slower than the 1,280-triangle rock because its surface is bigger. A real asset of 10–50K triangles shouldn't change that at D ≥ 10, where a triangle covers many voxels. At D = 8 many triangles share a voxel, and the tests per cell would rise. That's not measured.
- **Nodes grow 8× per two levels for the rock**, against the surface's 16×. Some sharing survives even on a noisy surface. The hut grows 2× per two levels, because flat, axis-aligned walls repeat as the kit's parts do. Boxy game assets will be cheap. Organic ones cost about an octree near their surface.
- **Fine levels cost the time.** D = 12 is 10–19 s single-threaded. In workers by octant, as the caves build in 64 parts, that becomes a few seconds, but it's not something to do while the player waits. **(Recommended)** Bake a library item once into a file. Don't voxelize at load.
- **Checked:** at D = 8 all six builds equal an independent dense voxelization voxel for voxel. The oracle counts signed crossings along x-rows from outside the world, and tests every triangle against its own box of voxels, with no inheritance and no tree. It shares the two primitives (the box test and the segment test) with the build, so it checks the hierarchy, not those.

### A real asset

You put a game asset in `test-3d-models/` (gitignored): *YORUKAI The Hollow Veil*, a glTF binary from Blender's exporter. It's one mesh of 21,333 triangles with a 2,048² base-colour texture. `node experiments/mesh-vdag.mjs <asset.glb>` turns it into world files beside it, one per D. It needs no dependencies: the GLB reader and the PNG decoder are about 100 lines over Node's `zlib`.

**What the stand-ins didn't have:**

1. **Vertices split at UV seams.** Exporters duplicate a vertex wherever its UV changes. Unwelded, every seam is a boundary edge and the whole body counts as open. Welding by exact position took 20,844 vertices to 10,757.
2. **Holes in the body.** The main component, 20,993 triangles, has 171 boundary edges in 25 small loops (the largest 2% of the model's height) and 16 non-manifold edges. Under the sketch's rule the whole body would be surface only: a hollow shell.
3. **Decals.** Eight small pieces sit flat on the body, with zero volume. Some are open, and two are closed but flat.

**The fix: cap the holes, and keep the crossing count.**

- A component's boundary *as a chain* is the edges whose signed uses don't cancel. That covers holes and odd non-manifold fans alike.
- Each connected group of those edges gets a cone of triangles from its centroid, oriented to cancel them. Body plus caps is then a cycle. A cycle's crossing count is path independent, so §3's winding number is exact again with no new machinery.
- Caps count toward inside but are never drawn as surface (`M.cap` in `experiments/mesh-core.mjs`). They're the flat patch a modeller would put over the hole.
- A component is solid if, capped, its volume is at least 1% of its own box's and its caps are under 5% of its area. Here that's the body and three small closed pieces. The flat decals stay surface only.

The generalized winding number would curve over the holes instead of patching them flat. At 2% of the height that difference is invisible.

| D | side | build (one thread) | nodes | solid voxels | file |
|---:|---:|---:|---:|---:|---:|
| 8 | 256 | 0.2 s | 4,549 | 240K | 18 KB |
| 10 | 1,024 | 0.9 s | 43,698 | 13.4M | 240 KB |
| 12 | 4,096 | 8.4 s | 354,905 | 828M | 2.9 MB |

These are conservative mode, which keeps the claws, horns and hair strands at D = 8.

**Checks, and what they show:**

- **The caps are right.** Centres mode gives 12.79M voxels at D = 10, and the capped mesh's volume predicts 12.8M.
- **The build is right.** D = 8 equals the dense oracle voxel for voxel, in both modes. The oracle uses the same caps.
- **The files hold the world.** Each one reads back with `readVdag`, and writing it again gives the same bytes.
- **The viewer draws them.** Opened through the stream viewer's file input in headless Chrome, D = 10 and D = 12 both converge, with no failed jobs.

**Readings:**

- **A real asset costs about what the stand-ins predicted.** 21K triangles at D = 12 builds in 8.4 s, less than the 58-triangle hut's 13.6 s, because the surface sets the cost, not the triangle count. Nodes are close to the rock's (355K against 372K), as an organic surface should be.
- **The files are small.** 2.9 MB at D = 12, against the 16 MB GLB, and that's the whole volume.
- **Colour isn't in them** (vdag-core's header: baked colour waits on §4 and §7). The viewer's *attribute* mode drew a file with no colour almost black, so a world with no colour now opens in *gamut* (your pick, over *plain* and *lod*). A world with colour goes back to attribute, until you pick a mode yourself (`colourForWorld` in stream-viewer.html).

The script also writes `-front.png` and `-side.png` beside each file. Each is the voxels seen along an axis, every voxel coloured as a baked word would be: the nearest triangle, its UV, and the texture box-filtered over the voxel's footprint (§5's filtering, done). Hair strands, horns, cloth wraps and claws all come through at D = 10, and the texture lands where it should. They stay in the gitignored folder with the asset rather than going into docs/images, since the asset isn't ours to publish.

### A stress test: a whole level

Your second asset, `test-3d-models/bbr2-tiki-temple/` (gitignored), is a game level: *SwampB* from BBR Vector Studio. It's 49 meshes placed 371 times, which comes to 280,253 triangles in 1,519 pieces once the placements are expanded. It has 43 materials, each with its own texture (128² to 1,024²), vertex colours, and two alpha-cutout foliage materials.

| D | side | build (one thread) | nodes | solid voxels | file |
|---:|---:|---:|---:|---:|---:|
| 8 | 256 | 0.9 s | 7,780 | 127K | 34 KB |
| 10 | 1,024 | 2.6 s | 86,781 | 2.13M | 460 KB |
| 12 | 4,096 | 15.7 s | 703,281 | 38.3M | 5.2 MB |

**Three things the script now does, because this level needed them:**

- **Alpha cutouts** (§5). A `MASK` material's triangle makes a surface voxel only where the texture's alpha reaches its cutoff. Mesh-core's build and its dense oracle ask the same `M.keep`, so the D = 8 check covers it. Without it, the treeline cards came out as black rectangles.
- **Vertex colours** multiply the base colour, as glTF says.
- **A top-down preview** (`-top.png`), and a saved view placed from the asset's bounds. At the character's distance the level was a speck, drawn entirely at coarse lods.

**Checks:**

- D = 8 equals the dense oracle.
- Each file reads back to identical bytes.
- D = 10 and D = 12 open in the stream viewer with no failed jobs, in gamut.

**What it shows:**

- **Scale is fine.** 13× the character's triangles builds D = 12 in 15.7 s, twice as long, into twice the nodes. Again it's the surface that costs, not the triangle count.
- **Most of a level isn't closed.** Only 529 of the 1,519 pieces pass the solid test, for 189K of the 280K triangles. The ground, the cliff faces and much of the temple are open sheets, so they voxelize one voxel thick.
- **That collides with the coarse lods.** Under the adaptive rule (Q6's decision), a one-voxel sheet is a small fraction of each coarse cell. The level drew as a speckled lattice, the temple included. Under `?rule=any` the same file drew whole. A closed asset like the character never meets this, because its coarse cells are full. Two ways out:
  - *asset side:* make sheets solid when importing. Fill below a ground sheet, or thicken a sheet to the voxel size of the coarsest lod it should survive.
  - *renderer side:* revisit the rule for thin content, the "dust" question coverage-findings parked.

  The first keeps the renderer as it is and gives actors ground to stand on. That's my lean, but it's a question for you (§9).
- **The previews cost more than the build.** About 28 s a depth, mostly the nearest-triangle search through a dense level. It's a preview, so I left it.

### A third: an AI-generated character

`test-3d-models/armored-knight-character/` comes from Tripo: one mesh of 48,558 triangles with a 2,048² base colour, stored as **JPEG**. Node has no JPEG decoder, so `mesh-vdag.mjs` now converts JPEGs through the platform (`sips` on macOS, or `ffmpeg`). Tripo names the file by a UUID, so the outputs take the folder's name instead (`--name=` overrides).

| D | side | build | nodes | solid voxels | file |
|---:|---:|---:|---:|---:|---:|
| 8 | 256 | 0.4 s | 10,725 | 1.55M | 50 KB |
| 10 | 1,024 | 2.5 s | 100,314 | 93.8M | 677 KB |
| 12 | 4,096 | 24.2 s | 905,073 | 5.91G | 8.0 MB |

The mesh is nearly watertight, with 8 open edges in 4 tiny loops. Capped, it's one solid, so it draws whole at every lod, unlike the level. It's the most nodes of the three at D = 12, since a big, bumpy, closed surface has little to share. The model faces +x, not glTF's +z, so the saved view and the "front" preview show its side. An import-time turn would fix that if it matters.

### Two more: a prop pack and another character

**A Halloween prop pack** (`test-3d-models/stylized-halloween-asset/`) arrived as a zip holding an **FBX**. The FBX ships its 1,254² gradient atlas beside it, with the material's colour left unwired. `experiments/fbx-to-glb.py` runs Blender headless to make the GLB: it puts each mesh's first UV map, the atlas one, first, and links the atlas to any material with nothing in Base Color. The pack is 28 meshes, 135K triangles, 485 pieces. A gradient atlas suits a voxel bake well, since each face samples one flat swatch.

**The undead walker** (`test-3d-models/undead-walker-stylized-halloween-asset/`) is another Tripo character, 47K triangles. It's perfectly closed: no open edges at all. Like the knight, it faces +x.

| asset | D = 12 build | nodes | solid voxels | file |
|---|---:|---:|---:|---:|
| Halloween pack | 15.7 s | 720,781 | 276M | 5.8 MB |
| undead walker | 14.7 s | 571,789 | 2.92G | 4.9 MB |

D = 8 equals the oracle for both. The files read back to identical bytes and open in the viewer with no failed jobs.

The pack shows the level's problem in miniature. The closed characters draw solid, but the big tree, the pack's largest piece, has openings whose caps would be 26% of its area. So it stays a one-voxel surface and speckles at coarse lods. Question 7 again: a stylized prop like that wants to be solid.

## 4. Baked words: a node is shared, a colour belongs to a place

This is binaryoutput §6's problem, now with a real source. Node 5 of the kit stands in 8,519 places, so it can't carry a colour. Words must be addressed by **place**, and the graph gives a place an address: **its rank**, its position among the voxels in Morton order. The rank is read off per-node counts on the way down, adding the counts of the octants before the one taken.

The catch, also from §6: we want words only for **shown** voxels, and "shown" depends on neighbours, so it isn't a function of the node and can't be counted per node. So the question is **which units get words**, given that the count of units under a node must depend on the node alone.

### What I measured

**K-blocks.** Every voxel of a full node of level ≤ K gets its own word, and a full node above K gets one word for all of it. That count is a function of the node (`unitsTable` in the sketch), so ranks work.

| asset | D | shown voxels | K = 1: words | K = 1: shown voxels sharing a word | K = 2: words | K = 2: sharing | K = 3: words |
|---|---:|---:|---:|---:|---:|---:|---:|
| rock | 8 | 79,836 | 2.65× | 4.5% | 6.12× | 0.7% | 11.2× |
| | 10 | 1,287,093 | 2.90× | 4.9% | 6.56× | 0.9% | 12.2× |
| hut | 8 | 132,971 | 1.81× | 19.6% | 4.53× | 9.5% | 7.3× |
| | 10 | 2,160,478 | 2.29× | 9.1% | 4.93× | 7.5% | 9.0× |
| tree | 8 | 268,880 | 1.08× | 0.5% | 1.19× | 0.1% | 1.22× |
| | 10 | 4,587,763 | 1.06× | 0.3% | 1.18× | 0.1% | 1.38× |

"Words" is the multiple of shown voxels. "Sharing" means a shown voxel whose word stands for a whole full block of level above K. Its face shows one flat colour across 4³ or more voxels, which is visible on a textured wall. Baking at D = 10 takes 1–3.6 s. A rank walk takes 270–380 ns.

**Shells, which I expected to win and which lost.** Every voxel on a face of a maximal full block gets its own word, plus one word per block interior. That gives every shown voxel its own word, since a shown voxel always lies on its maximal block's face. But it spent **9.6–22 words a shown voxel** on the rock and hut: an octree's maximal blocks near a surface are mostly small, and most of their faces are buried against each other. It stays counted in the sketch as a warning.

**Readings:**

- **K = 1 is the trade-off to start from:** 1.1–2.9 words a shown voxel, with 0.3–9% of shown voxels on a shared word at D = 10. Foliage is nearly ideal, because cards are all surface. The boxy hut shares most, because its flat walls sit on large full blocks.
- **Per shown voxel exactly, at 1.0×, needs an index per occurrence, not per node.** For each maximal full block or mixed brick occurrence, an offset into the words plus a mask of which voxels show. That's what the ray path's page attribute blocks already do (a 16-word shown mask, then a word per shown cell). It costs 4–68 bytes per occurrence on top of the words. I'd expect about 1.2× overall, but it isn't measured. **(Recommended)** Measure it before choosing.
- **An item's words are computed in isolation, and placing it never invalidates them.** Placement can only bury an item's voxels against its neighbours, never expose new ones. Only an edit exposes voxels, and the overlay covers those. With K-blocks, a broken-open block shows its block's colour: the nearest surface colour to its centre, so a rock's inside looks like rock.

### Coarse lods, exact and free

This is the sketch's best result. Words are written in rank order, and a node's units are one contiguous range of ranks, `[r, r + units(node))`. Keep prefix sums of colour × the voxels each word stands for. Then the count-weighted mean under any node is

```
mean = (S[r + units] − S[r]) / (W[r + units] − W[r])
```

That's two reads per channel, at any lod. The sketch checked 5,000 level-3 cells per asset against summing the words one by one, and they agreed exactly. The weights also summed to the node's own voxel count every time. Compared with named fields today:

| | named field, today | baked, prefix sums |
|---|---|---|
| a lod-0 word | one field evaluation (0.1–0.6 µs) | one array read: words come out in the job's own Morton order, so a chunk needs one rank walk at its start, then a counter |
| a coarse word | up to 8 evaluations, approximate (`meanDepth` 1) | two reads, **exact**, at every lod |
| memory | none | 4 B a word + 8 B of sums, or the sums rebuilt at load in one pass |

The job's skips (the shells and the buried chunk) step the rank over a subtree by its unit count, which is a table lookup. A **turned** placement reads its item in the item's own frame. The 24 turns map aligned nodes to aligned nodes, so a coarse cell is still one range and costs two reads. At lod 0, words come out of order and each costs a rank walk (about 300 ns, about half the kit field's cost).

### How big

At D = 10 the rock is 1.29M shown voxels: 5 MB of words at one a shown voxel, 15 MB at K = 1. At D = 12, about 16× that, so 80–240 MB for one item. Measured at D = 10; D = 12 is extrapolated, because the sketch doesn't bake there.

**A guideline from texture density, which I'd argue for.** A game asset carries one or two 1–2K textures over its whole surface, about 1–4M texels. A D = 10 item has about 1–5M shown voxels, so one voxel per texel. At D = 12 the item shows 16 voxels a texel, which is 16× the words for detail the texture doesn't have. **(Recommended)** Library items at D = 8–10, D = 11 for a hero asset, and D = 12 only where the source texture really is 4–8K. That's reasoning, not a measurement: the stand-ins have procedural textures, with no resolution of their own.

## 5. What the bake takes from the mesh

Each word comes from the nearest triangle to the unit's centre, chosen among the nearest ancestor's candidates. The bake takes the closest point on that triangle (Ericson §5.1.5), its barycentric coordinates and UV, then the texel. At D = 10 that's 1–3.6 s for 4.9–19M words. Three things a real importer must add:

- **Alpha cutouts.** Game foliage draws a leaf as an opaque patch on a transparent card. A voxelizer that ignores alpha turns every card into a solid square. The occupancy should test the texel's alpha, so the texture decides geometry as well as colour. *Done in `mesh-vdag.mjs` (§3, the level): `M.keep`, the filtered alpha at the voxel's nearest point on the card against the material's cutoff.*
- **Texture filtering.** At D ≤ 10 a voxel covers about a texel, so point sampling at the nearest point is fair. At D = 8 a voxel covers many texels, and the bake should average over its footprint. `mesh-vdag.mjs`'s previews do this: each triangle's texels per voxel come from the ratio of its UV area to its world area, and the bake averages that square of texels, up to 32 a side. It works in sRGB, which is slightly off.
- **The nearest triangle can lie outside the ancestor's list:** a triangle just outside a box can be nearer than any inside it. Fine for colour, wrong for a distance. A bake that also writes distances or normals needs a wider search.

## 6. General fields

An attribute is anything the renderer or the simulation reads per voxel. The question is how each one varies:

| field | varies | source | coarse reduction | where it lives |
|---|---|---|---|---|
| colour (procedural worlds) | smoothly | named | count-weighted mean | computed into the word |
| colour (meshes) | per texel | baked | mean, from prefix sums | words by rank |
| ~~**normal** (meshes)~~ | per voxel, smoothly | baked | mean, then renormalize | *dropped (§10): the blocky look stays, and the bits go to colour and material* |
| **material** (rock, wood, water, lava) | in large regions | named or baked | majority, not mean | **the A byte** for how a voxel looks (§10); a label DAG, below, for what fills a volume |
| emission, roughness | per material, mostly | via the material | per material | a table indexed by material |
| physics: solid, liquid, passable | in large regions | with the material | any solid → solid | the label DAG |
| ownership, damage, temperature | in regions, changing | overlay | depends | the label DAG, edited |

**A label DAG.** Occupancy is a DAG whose leaves are one bit. A field that's constant over large regions can be a DAG whose leaves are labels (material 0–255), hash-consed the same way. It shares exactly as much as the field is regular. The caves' sea, a single label over millions of voxels, would cost a few nodes. This answers [actors.md](actors.md)' finding that "the caves' sea is solid to the DAG": a second DAG over the same world says "water", and actors and the renderer both read it. Unlike colour, a label is a function of the node, so it *does* share across places when the places agree. The build is `fromField` again, with label leaves. Not built.

**Normals are what make a voxelized mesh look like the mesh.** Today a voxel is lit as a cube, by its face. A baked mesh normal per word lets the raster and ray paths shade a terrace of voxels as the smooth surface it came from. Fourteen reserved bits fit an octahedral normal (7 + 7) exactly, but then nothing else fits: no material byte and no extra colour precision. So it's a choice, or a second word. The word was made reserved for exactly this. Each field must bring its own coarse reduction (attributes-q13 §3), and the prefix sums give the normal's mean as well as colour's.

## 7. A library, concretely

- **An item** is a root in a shared store (or its own file), its D, its unit scheme, its words in rank order, its unit table and the prefix sums. A material label DAG and normals are optional.
- **A placement** is item, turn (one of 24) and position, in a table like the scatter world's. The world's graph grafts each placement in, so identical placements share. The world's colour field is named again (`{ kind: 'library', placements }`), and it reads the items' words, which reach workers once, as the snapshot's keys do. That bends CLAUDE.md's "a colour field works from its descriptor and table alone" only in that the table is now large.
- **A file** gets an `ITEM` section per item: root, D, scheme and gzipped words. The sums are rebuilt at load in one pass. binaryoutput's reader skips tags it doesn't know, so older readers still open these files.
- **Edits** work unchanged: the overlay comes first, and the item's words stay valid for every voxel the item still has.

## 8. A strawman order

To argue with:

| # | step | gate |
|---:|---|---|
| 1 | `mesh-core.js`: OBJ in, an item out (the sketch's build and bake, K = 1), held to a dense oracle at D = 8 like the sketch, with mutants | equal to the oracle |
| 2 | Measure the per-occurrence shown index (§4) against K = 1 on the three stand-ins and one real asset | pick a scheme |
| 3 | Words by rank in the chunk job: lod 0 by counter, coarse by prefix sums, against a dense oracle of the same means | byte for byte with the oracle; job time vs named fields |
| 4 | Library placements in a world (a scatter of items), turned | frames byte for byte through both paths, as other worlds are |
| 5 | glTF and textures. **Done for shape** in `experiments/mesh-vdag.mjs`: GLB and PNG are read in Node with `zlib`, and the holes are capped (§3, *A real asset*). JPEG textures would need a decoder, or the bake moves to the browser (`createImageBitmap`) | one real asset end to end: shape done, colour waits on step 3 |
| 6 | ~~Normals in the reserved bits, shaded~~ **The word, version 2: RGB888 + Material8** (§10): `attr-core.js`, `GLSL_ATTR`, the reductions and their oracles together | `chunk.test.js` and `attrs.test.js` exact |
| 7 | ~~The label DAG: material, then the caves' water~~ *moved to the multiple-DAG and attribute discussion (§10)* | |

## 9. Questions for you

1. **Which assets?** *Partly answered: the Yorukai asset (§3). One organic character, so a boxy prop and something with alpha cards would cover the other cases.* Real files would replace guesses fastest. A few game assets you care about (OBJ or glTF, with their textures) would tell us about triangle density, holes, alpha cards and texture sizes. Do you have some, or should I pick freely licensed ones?

[BPT: freely licensed - I think we have enough for now ]

2. **Item resolution.** Would you take §4's guideline, D = 8–10 per item matched to texture density and D = 12 only for hero assets? Or do you want D = 12 throughout and the memory it costs (80–240 MB of words per item, extrapolated)?

[BPT: still working with you to figure out how to efficiently store color (or generalized attributes) ]

3. **Flat patches.** K = 1 shows 5–9% of a boxy asset's shown voxels as one colour per 4³ or larger block. Is that acceptable to start, or should step 2's exact index come first?

[BPT: still noodling on colors ]

4. **Normals or more colour?** The 14 reserved bits can hold a smooth normal, or 8-bit colour plus a material byte, but not both. Would you rather voxel meshes look smooth or keep the cube look? Smooth is the bigger visual change.

[BPT: color - I kike and want the blocky voxel look, how about bit RGB333, and 5 bits material?  ]

5. **A label DAG for materials.** Is a second DAG per world, for water, lava and what an actor can pass through, worth building? It would also settle the caves' sea.

[BPT: I've been thinking a lot about multiple DAG's per scene, this is a whole discussion topic for the future ]

6. **Procedural colour stays named?** I'd keep today's worlds on named fields and bake only items. Or do you want the procedural worlds baked too, near the eye, as a cache, to cut colour's share of a job?

[BPT: I would like to continue supporting named fields/colors, seems like we can't escape having baked procedural worlds.. ]

7. **Open sheets at coarse lods** (§3, the level). A level is mostly one-voxel sheets, and the adaptive rule breaks them into a lattice at coarse lods. Should the importer make them solid (fill below ground, thicken sheets)? Or should the lod rule change for thin content?

[BPT: the lod holes with very dense/thin content is another thing to figure out]


## 10. Decisions, 2026-11-08

Your answers to §9 (inline above), and what followed from them.

**The word, version 2: RGB888 + Material8.** Decided (question 4, in place of your first idea of RGB333 + 5 bits). The 14 reserved bits are the low 2 of each colour byte plus the A byte, so this split follows the bytes:

| byte | now | version 2 |
|---|---|---|
| R, G, B | colour in the high 6 bits, low 2 reserved | colour, all 8 bits |
| A | reserved | material id, 0–255 |

- **The word becomes a plain RGBA8 texel**, and the shader reads it as one. RGB333 would have split each channel across two bytes, against Q14's one channel per byte, for precision no 8-bit texture has.
- **Words baked so far stay valid.** Their low bits are 0, so they read as 6-bit colour, and their material is 0.
- **The material is how a voxel looks:** a palette entry, shininess, glow. A word exists only for a shown voxel, so what fills a volume (water, lava, what an actor can pass through) can't live here. That's the multiple-DAG topic below.
- **Coarse lods, approximately** (your answer 1). Colour keeps the count-weighted mean, now at 8 bits. The material takes the count-weighted plurality of the materials at the points `cellAttr` already samples for the colour mean. That's one more tally over the same points, and an approximation: exact plurality would need a histogram per node, and the prefix sums of §4 can't give a mode. An exact rule can come with generalized 3D attribute fields, if we find them.
- **The rest of the rule** (attributes-q13 §3): the A byte must be stored losslessly. A lossy image codec that nudges colour is fine; one that nudges an id swaps materials. Q6's parked coverage level now has only the record's 2 spare bits left.
- **Not built.** `attr-core.js`, `GLSL_ATTR`, `chunk.test.js` and `attrs.test.js` change together (CLAUDE.md). That's strawman step 6, in place of normals.

**The blocky look stays** (question 4). Normals are dropped.

**Named colour fields stay**, beside baked ones (question 6). Procedural worlds will end up baked as well, since some fields are too slow to evaluate per job, so a world can carry either or both.

**Assets: enough for now** (question 1). Five real ones went through §3: an organic character (Yorukai), a whole level, two Tripo characters (the knight and the undead walker) and an FBX prop pack. If more are needed, freely licensed ones.

**Moved to a new discussion: multiple DAGs and attribute research** ([multidag-attributes.md](multidag-attributes.md)). Questions 2, 3, 5 and 7 all come down to how a scene holds more than one field:

- several DAGs per scene: occupancy, labels for what fills a volume, items;
- storing baked colour and attributes efficiently: item resolution, K = 1's flat patches, the per-occurrence index;
- generalized 3D attribute fields, with exact coarse reductions;
- holes at coarse lods in dense or thin content (question 7).

## How far to trust this

| | |
|---|---|
| **Exact, repeatable** | node and voxel counts; the oracle's agreement at D = 8; word counts; the prefix-sum means against summed words |
| **Measured, one machine** | build, bake and rank-walk times: one thread, M2 Max, Node, other load present |
| **Stand-ins, then one asset** | three procedural meshes of 58–1,280 triangles with procedural textures, and one real glTF character (21K triangles, a 2K texture, no alpha) |
| **Extrapolated** | D = 12 words (×16 of D = 10); build time in workers |
| **Estimates, mine** | the per-occurrence index at ~1.2×; texels against voxels; the label DAG's size |
| **Not built** | the shell scheme's ranks, the per-occurrence index, the label DAG, normals, a chunk job reading words |
