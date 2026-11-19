# glb → vdag in the browser

*Asked for 2026-11-14: "mesh-vdag.mjs with a UI", so making a world file from a game asset needs no Node. PLY files added 2026-11-18 (§PLY below).*

`convert/index.html` (serve the repo root with `npm run serve`, then open `http://localhost:8000/convert/`). Drop `.glb` files anywhere on the page or choose them. Tick the depths (D = 6 to 10; 8 and 10 by default, as the script's) and pick the colour: baked at six bits a channel (the script's default), at eight, or none (the shape alone, the script's `--bake=off`). Each depth comes back as its own `.vdag` file with a front-view picture, its voxels, nodes, words, size and build time, and a link to save it. "save all" saves every depth. The settings are kept per browser (localStorage) and apply to the files added next. "again" makes an asset over with the settings as they are now, "cancel" stops one, and × removes it from the list. Assets go one at a time, each in a worker of its own, so the page never freezes and cancelling is just ending the worker. Nothing leaves the machine.

Open a file in the stream viewer by dropping it there, or with file → open… (`H` shows the panels).

The page takes `.ply` files too, point clouds and meshes: see [PLY](#ply) below.

## The same files as the script

The page makes **the script's files, byte for byte**, for any asset whose textures are 8-bit PNG. That's most of them: 16 of the 23 in `test-3d-models/convert/` have only PNG or no textures. Checked in headless Chrome against the script's own files in that folder:

| asset | depths | time in the page (all depths) | files |
| --- | --- | --- | --- |
| helmet_nord (50.6 MB, a 4096² PNG) | 6–10 | 4.5 s | same bytes |
| stylized_barbarian (53.8 MB) | 6–10 | 14.6 s | same bytes |
| the_dwarf (2.3 MB, JPEG) | 6–10 | 10.8 s | see below |

How the code is shared:

- **`experiments/glb-core.mjs`** is the pure half of `mesh-asset.mjs`, moved out unchanged: the analysis (welding, components, caps, solid or surface), `place`, the sampler, cutouts, `baker`, `skinOf`, `bakeSkin`, and the preview's walk. Only the reader changed. It was one function over `fs` and `Buffer`, and it's three now: `parseGlb` (the container), `glbImages` (each image's bytes, not decoded) and `glbMesh` (the triangles, given the images decoded). The PNG decode is split around its inflate (`pngParts`, then `pngPixels`), so Node puts zlib between the halves and a page puts `DecompressionStream`. `mesh-asset.mjs` re-exports all of it, so `mesh-vdag.mjs` and `label-mesh.mjs` import what they did.
- **`bakeDepth(G, A, D)`** is one depth's build, in the order the store grows: shape, skin, the union that says the skin lies in the shape, then the words. Both `mesh-vdag.mjs` and the page call it. The order matters: anything interned in between would move the ids, and with them the file's bytes. The script runs its checks (the dense oracles at D = 8, every shown voxel in the skin) after it; they only read the store. `assetView(M)`, the view a file opens on, is shared the same way.
- **`convert/convert-core.js`** is the page's conversion, pure (no DOM, no Worker): `convertGlb(bytes, { depths, bits, bake, files, platform, … })`. It reads, decodes, analyses, runs `bakeDepth` per depth, writes with `writeVdag` (the world named `<name> (D = <D>)`, as the script names it) and reads every file back, stopping unless it holds the world written. It skips the script's checks and costs, which measure the method; the script still runs them.
- **`convert/convert-worker.js`** runs it. The one thing it adds is `platform`, the browser's own image decoder (`createImageBitmap` with no premultiplying and no colour management, read back through an `OffscreenCanvas`), for what glb-core can't read: JPEG, and 16-bit or interlaced PNG.

After the refactor, `mesh-vdag.mjs` gives the same bytes as before for helmet_nord, the_dwarf and goblin_animations at D = 6, 7 and 8 (the last two have JPEG textures, through sips). That run includes the D = 8 dense checks.

## Where the page and the script can differ

- **JPEG.** The script asks sips (or ffmpeg) for the pixels and the page asks the browser. On the_dwarf the two decoders disagree on some texels. The shape and the skin are identical, and so is every voxel count. Of the colour words, 15–17% differ at each depth, all by **at most one six-bit step** (5 of 255 in a channel; 4.3 on average where they differ). Handed sips as its platform decoder, the page's core makes the script's file byte for byte, so the decoder is the whole difference.
- **A PNG glb-core can't decode** (16-bit, interlaced). The script skips it, and its materials take their factor colour. The page hands it to the browser instead, so it's coloured.
- **An image outside the .glb** (rare: a `.glb` usually embeds its own). The script reads it from the asset's folder. A page can't see folders, so drop the image together with the `.glb`; it's matched by name. A `data:` URI is read on both sides now (the script used to fail on one).
- **A file named by a hash** (Tripo's UUIDs). The script names it after its folder, which a page doesn't know, so the page always uses the file's own name.
- The page stops at D = 10. D = 12 takes minutes and over a gigabyte an asset in the script (depths-8-10 decision), and a tab is a worse place for that.

## Tests

- **`test/convert-core.test.js`** (Node, ~1 s): runs `mesh-vdag.mjs` itself as a child process on `test/glb-fixture.js`'s asset at D = 6 and 7 (six bits, eight bits, unbaked), and `convertGlb` must write the same bytes, with its stages in order. The asset is a lopsided textured box, an open sheet and an alpha-cutout card, placed by a TRS node, a child and a matrix. Its PNGs use all five filter types, which the script's own encoder never writes. Also checked:
  - the PNG decode against the script's zlib one for every 8-bit colour type and filter mix;
  - the platform path: a JPEG, a non-PNG type and a 16-bit PNG go to the platform, and its pixels give exactly the file a PNG of the same pixels gives;
  - an image beside the `.glb`, found among the dropped files or noted;
  - an image nobody can decode, noted, with its factor used;
  - the picture against a dense projection;
  - names and refusals.

  Four mutants of convert-core.js were tried by hand (the world's name, the bits, the view, the platform route), and each was caught.
- **`test/browser/convert.test.js`** (Chrome, ~10 s, then ~40 s of mutants): the page by its real controls:
  1. The file input, through DevTools' `setFileInputFiles`. Every file must be Node's `convertGlb` bytes, the pictures drawn and the links named.
  2. A dropped pair: a `.glb` and the texture beside it, at eight bits.
  3. A JPEG made in the page. Its pixels are decoded on the main thread the way the worker decodes them; a PNG of those pixels, converted in Node, must be the page's file.
  4. No depth ticked: refused, nothing queued.
  5. Cancel mid-build, then "again" with new settings.
  6. Remove.
  7. Settings kept across a reload.

  Then **12 mutants of the page's wiring** (`CONVERT_MUTANTS`, copies written as `convert/mutant-convert-<k>.html`, gitignored), each of which the run must fail. All are caught. One first try ("depth boxes not remembered") survived because changing the colour also saves the depths. It was equivalent, and was replaced by "saved depths not read" and "saved colour not read".

## Questions

Answered 2026-11-14: the page stays as built. The checks and the other dials stay in the CLI (`mesh-vdag.mjs`), and it's one file a depth, since people will come with a size in mind.

1. Should the page run the script's checks too, as a "check" box? A D = 8 dense check takes a few seconds.

[BPT: I think we can leave that to the CLI tool for now ]

2. One file holding every depth (the viewer opens several worlds from one file onto its shelf), or one a depth as now?

[BPT: one depth at a time is fine for now I suspect people will have a size in mind when they use it ]

3. Should the page offer the script's other dials (`--hollow`, `--mode=centres`)? Both are left out: hollow loses at coarse lods (lodacne.md), and centres has no bake.

[BPT: I think the tool is fine without those they can always use the CLI tool if they need it]

## PLY

*Asked for 2026-11-18: "add support for .ply files … some are very large, 120+ MB, so design with some kind of async process so that the browser doesn't crash waiting".*

Drop or pick `.ply` files on the same page, with the same depths and colour settings. The files on this machine that prompted it are mostly **ASCII point clouds with vertex colours**: 1 to 5 million points, 57 to 182 MB. Two are **meshes with vertex colours** (VCGLIB, 0.6 and 1.8 million faces). So the page reads both.

### What's read

`convert/ply-core.js` is pure (it imports dag-core and attr-core only):

- **Formats:** ASCII, binary little-endian, binary big-endian. Any elements in any order, any properties, lists anywhere, all eight scalar types under either name (`uchar` or `uint8`).
- **Vertices:** `vertex` with `x`, `y`, `z`. They're kept as doubles when the file has doubles, since a scan in survey coordinates (UTM, 500,000 m) loses centimetres in float32.
- **Colour:**
  - `red`/`green`/`blue` (or `r`/`g`/`b`, `diffuse_red`/…): bytes as they are, `ushort` scaled to bytes, `float` as 0–1.
  - A Gaussian splat file has no colour properties, so its base colour is read from `f_dc_0..2` (0.5 + C0·f, the spherical harmonics' DC term). It becomes the cloud of the splats' centres.
- **Faces:** `face` with `vertex_indices` (or `vertex_index`), each polygon cut into a fan. A file with no faces is a point cloud.
- **Alpha** (since the answers, below): `alpha` in its type's range, or a splat's `opacity`, a logit.
- **Textures** (since the answers): `comment TextureFile <name>`, a face's `texcoord` list or a vertex's u/v, and a face's `texnumber`.
- **Not read:** normals, a face's own colour, a splat's size and its higher harmonics.

### Large files

The page never reads a `.ply`. It hands the worker the `File` itself, and a `File` crosses to a worker as a handle, not its bytes. The worker reads it in 8 MB slices (`file.slice(o, o + 8 MB).arrayBuffer()`) and feeds each one to the reader as it comes. So the file is never in memory whole, on either thread:

- **The reader is a stream.** `readPly(chunks)` takes any async iterable of byte chunks. Each value goes straight into typed arrays sized from the header, so 5 million coloured points are 60 MB of float32 and 15 MB of bytes. Read the old way, as one JS string split into lines and then into numbers, they would be tens of millions of strings.
- **Chunk boundaries.** ASCII is parsed up to each chunk's last whitespace, and the token after it waits for the next chunk. Binary is read a value at a time, and a value cut by the boundary waits the same way. The test breaks files at every size from one byte up.
- **ASCII numbers are parsed off the bytes** (`parseNum`), with no strings. A mantissa of 15 digits or fewer times an exact power of ten is one correctly rounded operation (Clinger's fast path), which is exactly the double `Number()` gives. Longer mantissas go to `Number()` once the token is known to be a decimal. Python's `repr` writes 17 digits, which is what the baseball cloud has: a regex and a string built a character at a time had been 230 ns a number there, a third of its read time.
- **Progress.** While it reads, the worker posts the fraction read at most ten times a second, and the page shows "reading the file 42%". The later stages show their name and the seconds elapsed, as for a `.glb`.
- **Cancel** ends the worker, as before.
- **Refusals:** what can't be allocated (over 2^26 vertices or faces), a face naming a vertex that isn't there, a list with a negative count, a file that ends early (it says where), a header with no `end_header` in its first megabyte.

### A point cloud, voxelized

A point fills the voxel it falls in. A voxel's colour is the mean of its points' bytes. A cloud has no inside, so the shape is its own skin: the file's ATTR section has a word for every voxel, in Morton order.

- **The fit is glb-core's `place`:** 92% of the side across the longest extent, centred in x and z, standing 4% above the floor. A file's NaN or infinite points (what some scanners write for no return) are dropped and noted.
- **The build is a sort, not a walk.** Each point's Morton key is 30 bits at D ≤ 10, from a lookup table. A radix sort (11 bits a pass) puts them in order, and points with the same key are summed. `fromMorton` then builds the DAG top down: each node's keys are one run, cut eight ways at its children's boundaries. A run as long as the node is `store.solid(k)`, as `fromField` and `fromDense` make it, so the same voxels are the same id. That's how the test compares it with a dense oracle.
- A cloud with no colour (one of the four large ones) is written as the shape alone, whatever the colour menu says. The viewer then draws it in gamut, as it does an uncoloured `.glb`.

### A mesh

A mesh goes the `.glb`'s way from `analyse` on: welding, components, caps, solid or surface, `bakeDepth`. `plyMesh` makes glb-core's G from the triangles: no material, with the colours as glTF's `COLOR_0` holds them. That's linear, so a PLY's sRGB byte goes in as (c / 255)^2.2, and the sampler gives c back at a corner. A `.glb` with the same triangles and those float32 colours is the same G, so **it converts to the same file, byte for byte**. The test holds `convertPly` to `convertGlb` that way.

### What it costs

The four large files on this machine, through `experiments/ply-vdag.mjs` in Node (the page's core over an fs stream), and through the page itself in headless Chrome (M2 Max), D = 8 and 10:

| file | what | read (Node) | D = 8 | D = 10 | all, Node | all, page |
| --- | --- | --- | --- | --- | --- | --- |
| test3.ply (182 MB, ASCII) | 5.05M coloured points | 0.9 s | 2.78M voxels, 2.9 MB | 5.05M voxels, 9.2 MB | 6.0 s | 5.3 s |
| BASEBALL_pointcloud_2M.ply (165 MB, ASCII, 17 digits) | 2.56M coloured points | 1.9 s | 845K voxels, 2.2 MB | 2.24M voxels, 5.8 MB | 5.0 s | 3.5 s |
| reconstructed.ply (57 MB, ASCII) | 1.01M points, no colour | 1.0 s | 577K voxels, 0.2 MB | 995K voxels, 1.3 MB | 1.9 s | — |
| test5.ply (86 MB, ASCII) | 1.83M triangles, 5 solid | 0.45 s | 2.16M voxels, 175K words | 134M voxels, 2.8M words | 122 s | 97 s |

- **The page's thread never stalled.** The longest gap between ticks of a 20 ms timer was 25 ms, through all three files.
- **Memory:** Node held 650–720 MB at the end of each cloud, and 1.0 GB at the peak of the mesh. A worker holds about the same, inside Chrome's ~4 GB a worker.
- **Each file opens in the stream viewer** with "baked colour from the file". test5's vertex colours are all 255, 255, 255 (938,877 vertices, one colour), so it's drawn grey.
- **A cloud is fast and a big scan mesh isn't.** test5's two minutes are 82 s of colour bake (`bakeSkin`, glb-core's, unchanged), 15 s of skin and 20 s of voxelizing. `bakeSkin` narrows from every triangle at the root, which costs nothing at a game asset's 20–100K triangles and a lot at 1.8M (question 2).

### Tests

- **`test/ply-core.test.js`** (Node, ~9 s): the files come from `test/ply-fixture.js`'s own writer.
  - The same cloud in all three encodings, broken into chunks of 1, 2, 3, 7, 13, 64, 509 and 4,096 bytes and whole, reads back as written: the skipped properties, the element after the vertices, CRLF line ends, and a comment holding the words "end_header".
  - Every colour encoding against its formula written out (ushort, float, double, splat), and signed shorts and chars as coordinates. Doubles stay doubles.
  - `parseNum` against `Number()` on 30,000 random decimals of every shape, plus the edges (2^53 + 1, 1e±22, 1e±23, denormals, overflow), and NaN for what isn't a decimal.
  - 19 refusals, a binary file cut at three places, and data after the last element noted rather than refused.
  - `fromMorton` against `fromDense` by root id. The cloud at D = 5, 6 and 7 against a dense oracle with its own arithmetic: the fit written again, the voxels by id, the words in a Morton order computed bit by bit.
  - The mesh in three encodings and three index types: `plyMesh`'s corners and colours equal `glbMesh`'s for the same triangles, and `convertPly`'s files equal `convertGlb`'s at six bits, eight and none. Uncoloured, they equal the unbaked `.glb`.
  - `convertPly`: stages in order, progress that only rises and ends at 1, the encodings give one file, read back as written, no colour means the shape alone, and refusals.
  - The CLI writes the core's bytes.
  - Then **22 mutants of ply-core.js's text** (the walk-core way), each caught.
- **`test/browser/convert.test.js`:**
  - The page run gains two steps. A binary PLY cloud is picked through the file input, so the worker gets the `File`. An ASCII PLY mesh is dropped. Both must be Node's `convertPly` bytes, and each card must say what it holds.
  - **4 new page mutants** (16 now): a `.ply` refused, a `.ply` sent as a `.glb`, and each kind's description.
  - A separate test generates a **130 MB ASCII cloud** (3.7 million points) and picks it. It must finish with Node's bytes, show a percentage while reading, and never stop the page's thread for a second (it took 1.0 s, with a longest gap of 21 ms). It isn't in the mutant runs.

### Questions

Answered 2026-11-18: yes to every option, each a setting on the page and the CLI whose default writes the file it wrote before. Q3 is a discussion. What was built is in **The answers, built**, below.

1. **A point is one voxel.** A dense scan at D = 10 holds a point a voxel (test3: 5.05M points, 5.05M voxels), and a sparser one will be dust you can see through. Should the page offer to grow each point, say to its 3³ neighbours, or to close holes smaller than k voxels? Either costs one more pass over the keys.

[BPT: sort of a quantization? yes the size/shape of a point -> voxel transfer is a choice the user of convert should have ]

2. **Big scan meshes bake slowly.** 1.8M triangles took 82 s of colour at D = 8 and 10. Two ways out:
   - Colour a mesh that dense from its vertices, the cloud's way. That's about a second, but it isn't the `.glb`'s method, so the two would no longer give one file for the same triangles.
   - Start `bakeSkin`'s narrowing from a grid rather than the root. That helps every asset and keeps the files the same (the rule doesn't change, only how fast the nearest triangle is found).

[BPT: these both sound like great options to have ]

3. **Deeper clouds.** A cloud costs a sort, not a voxelization: D = 10 is 1.8 s for 5 million points. Should clouds go to D = 11 or 12? That needs 33- or 36-bit keys, so a pair of words, and files of 20–40 MB.

[BPT: I was thinking we could use multiple world as tiles/layers, each sibling world then would need to have at least a position offset, or Oh transforms? our engine handles overlaped worlds (or does that mess up color fields?)]

4. **Splats** are read as their centres in their base colour, with opacity and size ignored. Should splats under some opacity be dropped (the floaters)?

[BPT: yes there probably should be a user option for thresholding ]

5. **Textured PLY meshes** (`texcoord` and a `TextureFile` comment): should the page read the texture when it's dropped with the `.ply`, as it does for a `.glb`'s image beside it? None of the files here has one.

[BPT: Yes textured PLY should be treated like how glb's are treated ]

### The answers, built (2026-11-18)

Each answer is a setting, on a second row of the page's settings ("PLY") and as a flag of `experiments/ply-vdag.mjs`. Every default writes the file written before it, byte for byte.

| question | the setting | page | CLI | default |
| --- | --- | --- | --- | --- |
| 1. a point is one voxel | what a point fills | "a point fills" | `--point=cube:1`, `ball:2` | its voxel |
| 2a. big meshes bake slowly | a mesh's colour | "a mesh's colour" | `--colour=vertices` | nearest triangle |
| 2b. the same | (none: it's just faster) | | | the grid start |
| 4. splat floaters | drop points fainter than | a number, 0–1 | `--opacity=0.2` | 0, keep all |
| 5. textured PLY | the images dropped or picked with it | | read from beside the file | |

#### 1. What a point fills

> [BPT: sort of a quantization? yes the size/shape of a point → voxel transfer is a choice the user of convert should have ]

Yes, two steps. Snapping a point to the voxel it falls in is the quantization, and it was already there. What's new is the second step: what a point *fills* round that voxel, the footprint a sample gets in the grid. (Splatting is the usual name.) The choices:

- **its voxel**, as before;
- **a cube** of side 3, 5 or 7 (radius r = 1–3, Chebyshev);
- **a ball** of radius 1½, 2½ or 3½: the offsets with |d|² ≤ r(r + 1), which is |d| ≤ r + ½ on the integer grid. That's 19, 81 and 179 voxels. A ball of radius 1 would be a cross of 7, too thin to close anything.

The world is the union of every point's kernel. The radius is in **voxels of each depth**, so a 3³ cube is four times wider in the asset's units at D = 8 than at D = 10. That keeps a depth's look (dust closed at any depth). It isn't a size in the scan's own units (question 1 below).

**Colour.** A voxel takes the mean of the points in the smallest cube round it (side 2s + 1, s = 0, 1, …, r) that holds any. A voxel with points of its own is s = 0, so it keeps its own mean, as before. A grown voxel takes the nearest ring's points. That keeps edges where a scan has them, where a mean over the whole kernel would smear them.

**The skin.** A grown cloud has an inside, as a solid mesh has, and the viewer never shows it. So the file's words are for the **skin** alone: the voxels with a face on an empty voxel or on the world's edge. On the baseball at D = 10 that's 23M words for 31M voxels (a 3³ cube) and 41M for 136M (a 7³ cube). An ungrown cloud stays its own skin, as before.

**A block at a time.** A level-6 block (64³ voxels) is one run of Morton keys. So for each block, the sources within r + 1 of it are binary searches away. They're laid in a dense grid 64 + 2(r + 1) a side, and the kernels are stamped into the block and the one voxel round it, so the voxel across a face is known at the block's edge. The block's voxels come out sorted, and each block is its own subtree (`fromMorton` on its keys). `above` assembles the blocks into the world. Hash-consing makes a full region `solid(k)`'s id however it was built, so the ids are the ones `fromMorton` would make of all the keys at once. Memory is the words and one grid, never a kernel's worth of keys a point. The 2^26 cap is now on the skin's words, not the shape: test3 grown at D = 10 has a skin of over 67M voxels, and is refused with that reason.

*The trap:* the grid first held sources within r. A voxel just past the block's edge is filled by a source r + 1 away, so the skin went wrong where two blocks meet, which only D = 7 (two blocks a side) showed. The pad is r + 1, and a mutant holds it.

**Splats (Q4)** go through the same path: grow them or not, after the opacity cut.

#### 2. Big meshes bake slowly

> [BPT: these both sound like great options to have ]

**2b. The bake starts from a grid.** `bakeSkin` walked the skin from the root, testing every triangle at the root, then at each child, until the cells were small enough to narrow the list. Now (`start: 'grid'`) the walk only descends above level g = max(3, D − 6) (cells of side/64, at least 8: baker's grid). Each skin cell at level g takes its list straight from a triangle grid of that side: every triangle within best + 2h√3 of the cell's centre. It finds them by rings of bins outward until no farther ring can hold one (a bin r rings out is at least (r − ½)·side from the centre). That's the list the walk would have handed it, since the walk's list at a cell is every triangle within the cell's own bound.

The bound itself was looser than the words need. A list must serve every point of its cell, but a word is read at a voxel's **centre**, and the centres in a cell lie within (h − ½)√3 of its own. So the bound is best + 2(h − ½)√3, exact for every centre. At level 1 that's 1.7 voxels of slack instead of 3.5. The two together:

| asset | D | words | from the root | from the grid | tests, root → grid |
| --- | --- | --- | --- | --- | --- |
| test5 (1.8M triangles) | 8 | 175,356 | 33.2 s | 14.0 s | 910M → 344M |
| | 10 | 2,823,076 | 44.9 s | 20.2 s | 1,211M → 480M |
| large_troll.glb | 10 | 3,815,682 | 5.1 s | 3.3 s | 113M → 58M |
| wood_house.glb | 10 | 4,410,483 | 5.5 s | 4.0 s | 112M → 64M |
| YORUKAI.glb | 10 | 1,194,865 | 1.2 s | 0.85 s | 24M → 13M |
| stylized_barbarian.glb | 8 | 113,161 | 1.6 s | 0.8 s | 39M → 17M |

**Every word is the same**, on all of them (diff 0, compared one by one). It's the same rule. `test/convert-core.test.js` holds both starts to a brute-force nearest triangle on three assets. Then 4 mutants of the grid must each be caught: a bound a voxel too tight, the cell's bound with no slack, the rings stopping at the first that holds a triangle, a triangle binned by its first corner.

Two things it can't hold:

- **A bound a little too tight.** 0.75 instead of 0.5 passes on every asset here: the bound is a worst case, and real triangles never come near it. A mutant has to be a whole voxel too tight to show.
- **The list's sort.** The sort keeps ties to the lowest index, the rule baker and the walk keep. But place() nudges every asset off the grid, so an exact tie between triangles in different bins needs a coincidence no asset here has.

Where the rest goes: each level now costs about the same per word (≈ 300 tests on test5), which is what a cell-centre bound leaves. A dense scan needs **2a** to go faster.

**2a. A mesh coloured from its vertices** ("from its vertices (fast, for scans)"). A skin voxel's word is the mean of the vertex colours in the smallest cube round it that holds a vertex, out to 3 voxels: the cloud's rule, over the vertices. A voxel with no vertex that near asks baker (the nearest triangle), and the world counts them (`fellBack`). On test5 none fell back at D = 8 or 10. The words take **0.2 s at D = 8 and 0.8 s at D = 10**, where the triangle bake takes 14 and 20 s. The shape and the skin are the triangle bake's (the same voxels, the same skin): only the words differ. It isn't the .glb's method, so a PLY mesh coloured this way is no longer the .glb's file. That's why the triangle bake stays the default.

A game asset's triangles span many voxels, so most of its skin would fall back, and this would be slower than the bake. A textured mesh is coloured from its texture whatever the setting says (noted). Only a PLY gets the menu; a .glb is always triangles.

#### What they cost on the files here

Through `experiments/ply-vdag.mjs` (the page's core) in Node, M2 Max, idle, D = 8 and 10 unless it says.

| file | setting | D = 8 | D = 10 | all |
| --- | --- | --- | --- | --- |
| test5.ply (mesh, 1.8M triangles) | nearest triangle (the grid start) | words 14.7 s | words 22.3 s | 75 s (was 122 s) |
| | from its vertices | words 0.20 s, none fell back | words 0.76 s, none fell back | 39 s |
| BASEBALL (2.56M points) | a 3³ cube | 4.1M voxels, 1.6M words, 2.7 MB, 1.0 s | 31M voxels, 23M words, 22 MB, 8.4 s | 17 s |
| | a ball, radius 2½ | 5.8M voxels, 1.3M words, 2.6 MB, 1.6 s | 64M voxels, 28M words, 30 MB, 19 s | 30 s |
| | a 7³ cube | 8.3M voxels, 1.4M words, 1.6 MB, 3.8 s | 136M voxels, 41M words, 27 MB, 48 s | 60 s |
| test3.ply (5.05M points), D = 8 | a 3³ cube | 8.7M voxels, 1.9M words, 2.4 MB, 2.1 s | refused: skin over 2^26 | 3.7 s |
| | a ball, radius 2½ | 10.6M voxels, 1.2M words, 1.7 MB, 3.7 s | refused | 5.1 s |
| reconstructed.ply (1.01M points, no colour) | a 3³ cube | 2.2M voxels, 0.5 s | 19M voxels, 3.2 MB, 3.8 s | 5.8 s |
| | a ball, radius 1½ | 2.0M voxels, 0.5 s | 15M voxels, 3.4 MB, 3.5 s | 5.5 s |

Ungrown, the clouds cost what they did (the table under **What it costs**). A grown cloud costs about its skin: the D = 10 baseball as a 7³ cube is 48 s for 41M words. Node held 0.9–1.3 GB at the end of each, as a worker would. At D = 8 a big kernel makes a *smaller* file than a small one: a solid lump has fewer distinct nodes and less skin than a fuzz.


#### 3. Deeper clouds, and worlds as tiles or layers

> [BPT: I was thinking we could use multiple world as tiles/layers, each sibling world then would need to have at least a position offset, or Oh transforms? our engine handles overlaped worlds (or does that mess up color fields?)]

Not built: this is the discussion.

**The engine does handle overlapped worlds, colour included.** That's scene-core's placement: a child world at a whole-voxel offset, any of the 48 Oh turns, and a power-of-two scale. `bakeScene` unions each child into the parent's DAG, so overlaps are just a union, and an aligned child (its offset a multiple of its side) shares every node. Colour is `sceneField`. A cell takes the **latest placement solid in it**: a baked child's exact mean over its own cell, at the child's own level. So overlaps don't break colour fields: where two worlds overlap, the later one's colour wins, voxel by voxel, and nothing blends. At a coarse lod, a cell that straddles two tiles shows one of them, the later, not a mix. That's a choice, and a seam of one coarse cell at most.

What it costs and what's missing:

- **Cost.** The scene field keeps only the placements meeting a sample's 64-voxel block; 16 placements cost 1.15–1.5× the colour of the kit alone (scene-log §2.2). Tiles side by side meet one or two a block.
- **A parent can't itself be a baked world.** The scene field refuses a base with its own `mean`, so tiles go into an empty or a named parent (clay, flat ground).
- **No file holds placements.** A .vdag holds several worlds, onto the viewer's shelf, but where they go is something you do by hand with the world tool. A section of placements (SCNE, parked in the scene plan) is what would make "a scan in tiles" one file that opens placed.

**For one deeper cloud, though, I'd not use tiles.** An aligned tile is one run of Morton keys. So a D = 12 cloud bucketed by its keys' top 6 bits is 64 independent D = 10 sorts with 30-bit keys. Their subtrees assemble as `above` does a grown cloud's blocks, and their words concatenate in rank order, unchanged. That's the 36-bit problem gone, the memory one bucket at a time, and buckets could build in parallel workers. The result is **one world, one file**: the DAG is node for node what tiles placed at aligned offsets would bake to (hash-consing), and the viewer opens it with no scene field at all.

The caveat is the one in question 1: at D = 12 a scan's points are four times sparser per voxel than at D = 10. So a deep cloud wants growth, and a grown D = 12 skin can be large (test3's D = 10 skin is already over 2^26).

**Layers** (several scans of one place, a mesh and a cloud of it) are where placements would earn their keep. But a scan's registration is a rigid transform with arbitrary angles, and placements are whole voxels and Oh turns only. So scans would be merged at conversion, the points transformed as they're read (one matrix a file), into one world in one frame. That's cheaper and exact, and needs no scene. (Question 3 below asks which you meant.)

#### 4. Splat floaters

> [BPT: yes there probably should be a user option for thresholding ]

"drop points fainter than" (0–1, `--opacity`). A splat's `opacity` is a logit: its alpha is the sigmoid, as a splat renderer draws it. Any other cloud's `alpha` is read in its type's range (a byte /255, a ushort /65535, a float as it is). A point fainter than the threshold is dropped **before the fit**, so floaters neither show nor stretch the box the rest is fitted to (they're often far off). The page notes how many went, and says so when a file has no alpha to cut by. 0 keeps everything, and is the default, so a file is what it was. None of the PLYs here is a splat file; the fixture's splats have floaters off to one side, and the test cuts at 0.05 and 0.5.

#### 5. Textured PLY

> [BPT: Yes textured PLY should be treated like how glb's are treated ]

Drop or pick the images with the .ply, as with a .glb's images beside it. The CLI reads them from beside the file.

- **What's read.** `comment TextureFile <name>`, one a texture, in order. A face's `texcoord` list (u, v a corner: MeshLab's), before or after its `vertex_indices`, or a vertex's u/v (s/t, texture_u/texture_v). A face's `texnumber` picks its texture; with none, texture 0. A face is now made when its row ends, since its corners may come after its vertices.
- **The material.** Each texture is a material with that image and a factor of 1, exactly what a .glb with one base-colour texture a material gives. So the triangle bake samples it as it samples a .glb's: the footprint filter, JPEG through the platform.
- **v is flipped.** A PLY's v runs up from the image's bottom row (MeshLab's, OBJ's), glTF's down from its top, so v becomes 1 − v.
- **Vertex colours are left out when a texture is found.** glTF multiplies COLOR_0 into the texture, but a scan that carries both carries its colour twice (MeshLab draws one or the other), and the product darkens it. This is the one place it isn't the .glb's rule, and it's noted. Question 5 asks whether to multiply instead.
- **A texture not given** is noted, and its faces are as if untextured. With none found, the file is the untextured mesh's, byte for byte (vertex colours and all).
- A texnumber past the last texture gets no material, and a face whose texcoord list isn't two a corner gets none (noted).

The test holds it as the mesh was held. The fixture's box with two textures, its faces in three ways (corners in a list after the vertices, before them, on the vertices), converts to **the same file as a .glb** of the same triangles with v flipped, byte for byte, at six bits, eight and none.

#### Tests

- `test/ply-core.test.js` (~50 s, was 9): a second suite of oracles with arithmetic of their own.
  - Growth: a dense stamp of each kernel, every shape and radius at D = 5–7 (D = 7 is two blocks a side). The voxels and the skin by root id, the words by the smallest cube summed afresh, and a lattice that grows to the world's edge.
  - Opacity: the sigmoid written out, the fit the kept points', and a ushort alpha.
  - Textures: the corners read back however they're held, and `plyMesh` against `glbMesh` of the same triangles.
  - `vertexWords`: a dense search with reach 1, 2 and the default 3, falling back to baker sometimes (the test makes sure it does).
  - `convertPly` with the settings, and the CLI's flags against the core.
  - Then **41 mutants** (22 before): the ball's radius, the pad, the neighbour blocks, a skin face unasked, the world's edge, a blur for the nearest ring, the faint kept or fitted, the logit, the alpha's range, v, texnumber, a missing texture drawn, corners a fan apart, a face before its texture, vertex colours with a texture, the reach.
- `test/convert-core.test.js` (~22 s): both starts against the brute force, then the grid start's 4 mutants.
- `test/browser/convert.test.js`: the PLY row by its controls. Splats as balls with an opacity, the textured box dropped with its two PNGs, the sphere from its vertices, each Node's bytes, and the row's settings across a reload. Then **24 page mutants** (16 before): every point a cube; the point, opacity, mesh colour or a .ply's images not sent; each saved setting not read. The worker's half (it passes the settings on) isn't mutated; the bytes would show it.

### Questions (2026-11-18)

1. **A point's size: in voxels, or in the scan's units?** Now it's voxels of each depth, so a depth always looks closed. The other way is a size in the file's units, or picked from the cloud's own spacing (the median distance to a point's nearest neighbour: one more sort). Then the same physical splat would be a 7³ cube at D = 10 and one voxel at D = 8.

[BPT: I think things are fine, the splats conversion will eventually need to be upgraded but we can hold off for now ]

2. **Deeper clouds by buckets**, as in §3: D = 11 and 12 for clouds, one world a file, the buckets in parallel workers. Worth building now, with growth (a D = 12 grown skin is large)?

[BPT: D <= 10 for now is fine ]

3. **Tiles or layers: which did you mean?** Several scans merged into one frame at conversion (a matrix a file) is cheap and exact. A placements section in the file (SCNE) is the scene plan's parked step, and the way to "worlds that open placed".

[BPT: We should discuss SCNE again ]

4. **Opacity's default.** 0 keeps the old files. Splat trainers leave many floaters, and 0.1 or so is a common cut; should splat files default to it?

[BPT: The user has the option to set it let's leave our default at 0 for now ]

5. **A textured PLY with vertex colours**: leave them out (as now), or multiply them in as glTF would?

[BPT: leave them out ]

6. **Mesh colour on its own?** The triangle bake stays the default. Should a mesh of more than, say, 500K triangles with vertex colours pick "from its vertices" itself, saying so?

[BPT: I am fine with how things are let's leave it as is ]
