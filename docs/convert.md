# glb → vdag in the browser

*Asked for 2026-11-14: "mesh-vdag.mjs with a UI", so making a world file from a game asset needs no Node.*

`convert/index.html` (serve the repo root with `npm run serve`, then open `http://localhost:8000/convert/`). Drop `.glb` files anywhere on the page or choose them. Tick the depths (D = 6 to 10; 8 and 10 by default, as the script's) and pick the colour: baked at six bits a channel (the script's default), at eight, or none (the shape alone, the script's `--bake=off`). Each depth comes back as its own `.vdag` file with a front-view picture, its voxels, nodes, words, size and build time, and a link to save it. "save all" saves every depth. The settings are kept per browser (localStorage) and apply to the files added next. "again" makes an asset over with the settings as they are now, "cancel" stops one, and × removes it from the list. Assets go one at a time, each in a worker of its own, so the page never freezes and cancelling is just ending the worker. Nothing leaves the machine.

Open a file in the stream viewer by dropping it there, or with file → open… (`H` shows the panels).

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
