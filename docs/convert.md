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
- **Not read:** textures (a mesh's `texcoord` and `TextureFile` are noted), normals, alpha, a face's own colour.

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
