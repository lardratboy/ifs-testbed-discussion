# vdag → glb: a viewer and exporter

*Asked for 2026-11-20: "an ./export/ tool that is both a .vdag viewer and an exporter, allows you to export the vdag as a .glb".*

`export/index.html` (serve the repo root with `npm run serve`, then open `http://localhost:8000/export/`). Open a `.vdag` by dropping it anywhere or choosing it. The page reads it in a worker and makes the world's surface at every lod. It starts at the coarsest (64 cells across) and goes down to the finest the limit allows, showing each one as it lands, so something is on screen within a few hundred milliseconds and then sharpens. Turn it about with the stream viewer's mouse (`camera-core.js`): left drag orbits, right drag or shift-drag pans, the wheel and a middle drag dolly through it, and `F` frames it again. Click a lod's row to see it. "save" writes that lod as a `.glb`, named `<world>-d<D>-lod<lod>.glb`. A file holding several worlds gets a world menu. Nothing leaves the machine, and the settings are kept per browser.

**2026-12-15: COLOR_0 is float32 VEC3 now** (§9). MeshLab read the old unsigned short colours as noise. Files are 11% larger with normals (152 → 168 bytes a coloured quad), and uint16 indices stop at 65,535 vertices, one below where they did.

Files come from the stream viewer (file → export) or from [convert/](../convert/) (glb, ply → vdag). So a `.glb` can now go in, through the DAG, and come out again, for example at a coarser lod.

## 1. What a lod's surface is

It isn't a new rule. It's **the viewer's own chunk job** (job-core's `fastChunk`, held byte for byte to chunk-core's `expandChunk`) run on every chunk the lod shows. A shown cell's face mask hides a face exactly when the cell across it, at the same lod and under the same rule, is kept, and that holds across chunk boundaries too (the apron). Every chunk is at one lod, so there are no seams to fill. The faces are therefore a **closed surface of the kept cells**, and the world's edge is closed as well, because outside the world counts as empty. The colours are the job's words (the count-weighted mean, `meanDepth` 1, as the streamer's `MEAN_DEPTH`), six bits a channel by default: the colours the viewer shows. §2 has the other colour settings.

The lod rule is a menu: shadow (the viewer's default since 2026-11-10), any (a cell with a voxel in it, the bake's rule, the fattest), adaptive, and majority (half full). Every rule gives a closed surface, since each is just a set of kept cells.

**Which chunks** (`chunksOf`). Calling every chunk of a lod (`expandWorld`) is 8^(D − lod − 6) calls, nearly all on air. The walk goes down the DAG instead: an empty node is skipped whole, and a full node lists only the chunks on its shell, since any chunk inside it has six full neighbours. A full chunk with six full neighbours shows nothing under any rule (a full brick keeps every cell), so it's skipped too. The list stops at 32,768 chunks, about a minute of jobs. Without that stop, a solid D = 20 world at lod 0 would list 6·2^28 shell chunks before the quad limit could act.

**Limits.** The page's limit is 250,000, 1 million, 4, 8 or 16 million quads (the default since 2026-11-20, §8 question 2), about 42 MB, 170 MB, 670 MB, 1.3 GB or 2.7 GB of `.glb` (38 MB to 2.4 GB until 2026-12-15, §9). The first lod over the limit is reported as over, and it and every finer lod are left out. 16 million was asked for on 2026-11-20, and it covers a D = 10 world at lod 0 (§8 has the numbers).

## 2. The file

glTF 2.0 core only, with no extensions, so Blender, three.js, Babylon, Unity's and Godot's importers and macOS Quick Look read it as is:

- One node, one mesh, one primitive, one material.
- **POSITION** in cells of the lod, as float32. Positions are integers below 2^24, so they're exact; that's why the world's side in cells, 2^(D − lod), may be at most 2^24.
- **NORMAL** as float32. A cube's faces share no normals, so there are four vertices a quad. **Normals can be left out** (the save's "normals" box, §8 question 1): glTF says a primitive without NORMAL gets flat normals from its reader, and with four vertices a quad flat is the only kind there is, so the file means the same and is 48 bytes a quad smaller. That's 168 → 120 bytes a quad coloured (2.69 GB → 1.92 GB at 16 million; 152 → 104 while COLOR_0 was 16-bit) and 120 → 72 grey. It's on by default, since a reader that doesn't do as the spec says draws nothing lit.
- **COLOR_0** as float32 VEC3, **linear**. The words are sRGB (`c / 63`), and glTF's vertex colours are linear. An 8-bit linear channel would merge the six-bit dark steps (sRGB step 1 of 63 is 0.3 of a linear 8-bit step). Until 2026-12-15 it was unsigned short normalized VEC4, which MeshLab reads as noise (§9).
- **The colour menu** (§7 question 6's answer): *the world's* (the default; a world with no colour field gets the gamut, as the viewer's `colourForWorld` does), *gamut*, or *none* (grey). The gamut is the viewer's colour mode 3: a point's place over the world's side, read as an sRGB colour. In the file it's each **corner's** place in cells over the side in cells, made linear, so a face is a gradient as on screen and neighbouring quads agree at their corners. A gamut mesh has no words, so it merges as a grey one does.
- **Bits** (question 3's answer), for the world's colours: *6 a channel* (the default, the viewer's words) or *8 a channel*. Eight bits takes the same mean the job makes six bits of (chunk-core's new `cellMean`, of which `cellAttr` is `attrOf8`) and rounds it to eight instead. So a baked 8-bit file's lod 0 is **its own words, voxel by voxel**, and coarser lods are the exact mean to eight bits. A six-bit file at eight bits gives its widened words, which are the same colours. A mean rounded to eight and then to six can land one six-bit step from the mean rounded to six at once (about 14% of the D = 7 test ball's lod 1 faces), so eight bits isn't six bits plus detail, bit for bit. The job runs without colour, and the eight-bit words are made beside it for the cells it shows.
- Indices are uint16 when the vertices fit (4·quads ≤ 65,535: glTF forbids an index type's largest value), else uint32. Until 2026-12-15 it was ≤ 65,536, so a mesh of exactly 16,384 quads wrote index 65,535 (§9).
- The material is rough and not metallic. glTF's default material is fully metallic, which draws vertex colours nearly black. A world with no colour (or with colour turned off) has no COLOR_0 and a grey material (linear 0.5).
- **The node's transform places it**: scale = (metres a voxel) × 2^lod, and a translation that centres the content's box in x and z and stands it on y = 0. Y is up, as in the viewer. The size menu offers a voxel of 1 mm, 1 cm (the default), 10 cm or 1 m; the panel shows the model's size, and changing it rewrites only the node.
- The node's `extras` say what made it: D, lod, the rule, the voxel's size, whether it's merged, the colour (`6 bits`, `8 bits`, `gamut` or `none`), whether it has normals, and the source file's name.

About 36 bytes a vertex and 144 a quad plus its indices: a million quads is about 170 MB, 16 million 2.7 GB.

**Writing a big file** (asked for 2026-11-20). A `.glb`'s lengths are uint32, so a file is at most 4 GB: 16 million coloured quads fit (2.69 GB; 2.43 GB with 16-bit colour), and about 25 million is the ceiling. `glbParts` refuses anything over 4 GB before making a byte. Below it, the problem is holding the file. The old writer made the four vertex arrays whole (2.4 GB at 16M quads) and then copied them into one buffer of the file's size, so the page held about 5 GB. Now `glbParts` yields the file as parts: the header and JSON, then each view 2^18 quads at a time (`SLICE`, 12.6 MB of positions). The save runs in a worker of its own (the same `export-worker.js`, sent `{ write }` with a copy of the lod's quads), which folds the parts into a Blob every 256 MB and sends the Blob back. A Blob can be bigger than any buffer the page could allocate, and Chrome keeps a big one on disk. The bytes don't depend on the slice: the tests write the same files 1, 5, 7 and 1,000 quads a slice. `writeGlb` is the parts joined, for Node and the tests.

## 3. Merging, and why it's off by default

Each shown face is one quad by default. The option "merged into rectangles of one colour" joins a chunk's faces of one direction, one slice and one colour into rectangles, greedily: each unclaimed face, in row order, takes the longest run along u, then as many rows along v as match the whole run. What it saves depends on colour:

| world | faces | merged quads | ratio |
| --- | ---: | ---: | ---: |
| D = 10 sphere, no colour, lod 0 | 3,162,768 | 1,371,252 | 2.3× |
| D = 10 sphere, its named colour, lod 0 | 3,162,768 | 1,945,954 | 1.6× |
| D = 10 knight (baked), lod 1 | 969,878 | 740,547 | 1.3× |
| D = 10 kit (gamut frames), lod 3 | 467,684 | 466,955 | 1.0× |
| a solid cube, D = 8, lod 0 | 393,216 | 96 | 4,096× |

**But merged quads meet with T-junctions**: a big rectangle's edge runs past the corners of the small ones beside it. Those corners aren't shared vertices, so the mesh is no longer watertight by its edges. Any tool that welds vertices and asks whether every edge is shared finds nothing closed: a 3D print check, a boolean, a physics mesh, and glb-core's own `analyse`. The same check here, the D = 8 knight exported at lod 0 and converted back by convert/'s `convertGlb` at D = 8:

| export | quads | .glb | back through convert/ |
| --- | ---: | ---: | --- |
| a quad a face | 228,286 | 34.7 MB | one solid: 1,625,127 voxels |
| merged | 180,353 | 27.4 MB | no solid, the surface only: 224,301 voxels |

(The original has 1,552,629 voxels. convert/ fits the model to 92% of the cube, so the two grids differ.) Merging saved 21% on the knight and cost the watertightness, so it's off unless you ask for it. Some renderers also show T-junctions as hairline cracks. A watertight merge is possible (give each rectangle the vertices its neighbours put on its edges, and fan it from a centre vertex), but I haven't built it: question 2.

Merging is within a chunk, so a flat plane is at least one quad per 64-cell chunk side.

## 4. The view

The page draws what it saves, but not from the file's vertices any more. At 16 million quads those are 2.4 GB, too much to build on the page and upload. It draws **the quads themselves**, one instance a quad, straight from the worker's buffer: six words a quad read as two `uvec3`s, plus the word. That's 28 bytes a quad on the GPU (450 MB at 16 million) where the vertices are 128. The vertex shader (`VS` in the page) is export-core's writer again, written in GLSL. Corner k of a quad's six (triangles 0 1 2 and 0 2 3) is `cornersOf`'s, the normal is the direction's, and the colour is the word's channels over 63 or 255, or for the gamut the corner's place over the side. Each is made linear at the corner, as COLOR_0 is. The only difference from the file is COLOR_0's 16-bit rounding. The node's centring is done in the shader (positions times 2^lod, less the box's centre in voxels, so the numbers stay small at any D). Lighting is worked in linear (a key light, a fill and a sky term) and the result made sRGB, as a glTF viewer would. A lod change keeps the camera, because voxels are the same voxels at every lod.

What it costs, in headless Chrome on the M2 Max (coloured, merged, a 1M-quad limit; the table's `ms` column is the worker's time a lod):

| file | lods made | all of them | the finest | over the limit |
| --- | --- | ---: | --- | --- |
| `worlds/scene/knight-d10.vdag` (4.4 MB, baked) | 4, 3, 2, 1 | 2.5 s | lod 1: 740,547 quads, 0.9 s | lod 0 |
| `worlds/kit-d10.vdag` (16 KB) | 4, 3 | 0.8 s | lod 3: 466,955 quads, 0.13 s | lod 2 |

In Node, the D = 10 sphere's lods 4 → 0 took 24 ms, 74 ms, 0.33 s, 1.4 s and 2.9 s coloured, and the `.glb` of its 1.9M-quad lod 0 was written in 150 ms.

## 5. The code

- **`export/export-core.js`** is pure and imports dag-core, chunk-core, job-core and attr-core: `chunksOf`, `surfaceMesh` (a lod's quads, six words a quad: direction, plane, u0, v0, u1, v1 in cells, plus a word; options `colour`, `bits`, `gamut`), `vertexArrays`, `glbParts` (the file as slices), `writeGlb` (them joined), `placementOf`, `binBytesOf` (the table's size), `slugOf`.
- **`chunk-core.js`'s `cellMean`** is the mean `cellAttr` rounds to six bits, before rounding, for eight-bit words. `cellAttr` itself is unchanged, so the job's hot path and every byte the viewer draws are what they were.
- **`export/export-worker.js`** reads the file (`readVdag`, with colours.js's fields) and makes the lods coarse to fine. Each setting change or new file is a new worker; terminating it is the cancel. Sent `{ write }`, the same file writes a `.glb` into a Blob.
- **`export/index.html`** moves the file, draws the table and the view (instanced, §4), and hands a lod's quads to a writing worker on save, showing its progress. `window.__export` is there for the console and the test.

## 6. Tests

- **`test/export-core.test.js`** (~1.7 min, in `npm test`). The `any` rule is held to a dense grid: kept cells, the faces between kept and unkept, and the colour written out as a loop (the field at the voxel's centre at lod 0; above it the count-weighted mean at the level-(lod − 1) sub-cells' centres, six or eight bits a channel; the gamut each corner's place over the side). Every lod of four D = 6 and 7 worlds, merged and not, at six bits, eight bits, gamut and grey, against a field with black in it, and eight bits on a D = 8 world whose coarse lods have several chunks a side. Each file is also written 1, 5, 7 and 1,000 quads a slice, and must be the same bytes. 16 million coloured quads must fit a `.glb` and 32 million be refused, without a byte made. The baked ball at eight bits: lod 0's every face is its voxel's own word in the file, and made six it's the six-bit file's; lod 1 is the job's words within a six-bit step. The other rules are held to the reference `expandChunk` over every chunk. Every `.glb` is read back by glb-core's reader and turned back into unit faces. Each quad's two triangles must meet on a diagonal of one axis-aligned rectangle with one winding, NORMAL must be that winding's, no face may be covered twice, and COLOR_0 must be the six-bit colour made linear by the formula written there. The container is checked too: chunks, lengths, padding, aligned and tight views, accessor bounds, uint16 indices exactly when they fit. So is the placement. Then a solid world (its shell of 56 chunks, 6 quads a chunk side merged), half a D = 20 world (full nodes past level 17, faces and quads counted by hand), the limits, a baked world, and a `.vdag` round trip that must give the same bytes as the world in memory. Without normals, each file must read back to the same faces and colours, with no NORMAL, and be the size `binBytesOf` says. COLOR_0 must be float32 VEC3 (§9), and 16,383 and 16,384 quads must take uint16 and uint32 indices. Then **40 mutants** of the core's text, each caught by the quick suite (15 of them new on 2026-11-20: eight bits, the gamut, the slices, the 4 GB check, the normals; 3 on 2026-12-15: colour as unsigned short, its size, uint16 at exactly 65,536 vertices). Two candidates were equivalent and are noted in the file: the box's updates from a quad's plane, and the shell's step past its interior.
- **`test/browser/export.test.js`** (~30 s, plus 19 mutants, ~3 min, in `npm run test:browser`). The page by its real controls: the file input, a drop, the world, rule, colour, bits, merge, limit and size menus, a row's click (one made while finer lods are still coming must stay shown), the save button with its download caught on disk (written by the save's worker), a real mouse drag held to camera-core's `orbit`, the settings across a reload (and an old checkbox setting read as the menu), a limit that leaves lod 0 over, the normals box (the file without NORMAL, by `__export.glb` and by the download), the 16-million default, a baked file at six bits and an 8-bit one at eight, a world with no colour opening in the gamut (drawn in hues, where grey has none), and a damaged file. Every `.glb` must be the bytes Node makes from the same file read by `readVdag`, and the view must draw every quad. Then, on its own, **a big save**: a D = 10 sphere's lod 0, 3.2 million quads and 540 MB, more than one slice and more than one Blob fold, must download as Node's bytes. Then **19 mutants of the page's wiring** (`EXPORT_MUTANTS`, copies written as `export/mutant-export-page-<k>.html`).

The files haven't been through Khronos's glTF validator: installing it was refused in this session. glTF's rules are what the read-back test checks, but a run of the validator on a saved file (drag it onto <https://github.khronos.org/glTF-Validator/>) would be an independent check.

## 7. Questions

1. **The size.** A voxel is 1 cm by default, so a D = 10 knight stands 9.4 m tall. Would "fit the model into 2 m" be a better default for converted assets, with voxel sizes kept for worlds?

[BPT: 1 cm is fine by default ]

Kept: 1 cm.

2. **Merging.** It's off because merged quads aren't watertight (§3). Is a watertight merge (centre fans over T-junction vertices) worth building, or is a quad a face fine?

[BPT: I think we are fine with quad a face is good for my needs ]

Kept: a quad a face by default, merging an option, no watertight merge built.

3. **Eight-bit baked colours** are written at six bits, as the viewer draws them. Should an 8-bit file's lod 0 export its own words exactly?

[BPT: User export option ]

Built: the **bits** menu, 6 (the default) or 8 a channel (§2). At eight, a baked 8-bit file's lod 0 is its own words, voxel by voxel, and the tests hold that against the file's words.

4. **Big worlds.** A D = 16 kit or a D = 13 city only fits the limit at a coarse lod. Would a box (a region at full detail) be more use than the whole world coarse?

[BPT: I don't think it is a reasonable task to export D > 10 it's just too dense for .glb format ]

Nothing built for D > 10. The limit went up to 16 million quads instead, which a D = 10 world's lod 0 fits (§8).

5. **From the viewer.** Should the stream viewer get "export → .glb" for the world on screen, skipping the file?

[BPT: I think we will keep import/export out of the stream viewer for now ]

Nothing built.

6. **No colour.** A world with no colour is grey. The viewer draws those in its gamut mode; should the export do the same?

[BPT: for no color it probably should default to gamut mode ]

Built: the **colour** menu, the world's (gamut where it has none, the default), gamut, or none (§2). A file with no colour, or one whose field this page can't make, opens in the gamut.

## 8. Sixteen million quads (2026-11-20)

*Asked for with §7's answers: "expand support for exporting models with up to 16M quads".*

Where the old page ran out was never the worker: its quads are 28 bytes each, 450 MB at 16 million. What ran out was the page. To draw, it built the file's vertex arrays (128 bytes a quad, 2 GB) and uploaded them. To save, it built them again and copied them into one buffer the size of the file, 2.4 GB on top. §2 and §4 say what replaced each: a writer that goes a slice at a time into a Blob in a worker, and a view drawn from the quads by instancing.

Lod 0 at D = 10, Node, coloured (the export's own job, a quad a face):

| world | lod 0 quads | under 16M? |
| --- | ---: | --- |
| `armored-knight-character-d10.vdag` (baked) | 3,719,078 | yes |
| `swampb-d10.vdag` (the tiki temple, baked) | 4,031,740 | yes |
| `worlds/caves-d10.vdag` | 5,875,538 | yes |
| `worlds/gyroid-d10.vdag` | 20,926,848 | no: lod 1 (5,336,664) |
| `worlds/checkerboard-d10.vdag` | 33,816,576 | no: lod 2 |

Through the page, in headless Chrome on the M2 Max's GPU, with the limit at 16 million. The `.glb` was downloaded and hashed against Node's `glbParts`, and each one was the same bytes:

| file | finest lod | every lod made | a frame | save | `.glb` |
| --- | --- | ---: | ---: | ---: | ---: |
| a D = 11 sphere, named colour | lod 0, 12,649,896 quads | 18 s | 75 ms | 3.0 s | 1.92 GB |
| `worlds/caves-d10.vdag` | lod 0, 5,875,538 quads | 10 s | 36 ms | 1.0 s | 893 MB |
| `worlds/gyroid-d10.vdag` | lod 1, 5,336,664 quads (lod 0 over) | 11 s | 33 ms | 0.9 s | 811 MB |

("A frame" is a draw and a read-back of every pixel. The save is the click to the file on disk, and the writing alone was 1.0, 0.4 and 0.4 s. In Node, `glbParts` makes the D = 11 sphere's 1.92 GB in 0.7 s with colour and 1.1 s with the gamut.) The D = 11 sphere is a test of size only; D > 10 isn't worth exporting (§7, question 4).

**Will anything open them?** Blender 4.0.1 (headless, `import_scene.gltf`, on this 32 GB machine):

| file | quads | import | peak memory |
| --- | ---: | ---: | ---: |
| the knight's lod 0 | 3.7 M | 12.6 s | 6.2 GB |
| the caves' lod 0 | 5.9 M | 20.7 s | 7.2 GB |
| the D = 11 sphere's lod 0 | 12.6 M | 47.3 s | 9.1 GB |

Every file came in whole, with its vertex colours (`Col`) and at the size the node says. Blender keeps the triangles (25.3 million for the sphere) and the four vertices a quad. At 16 million quads that's about a minute and 12 GB.

### Questions

1. **Smaller files.** A coloured quad is 128 bytes of vertices plus 24 of indices. glTF says that a primitive without NORMAL must be given flat normals by the reader, and our four vertices a quad make flat the only kind there is. Leaving NORMAL out would cut a quad to 104 bytes, 2.4 GB to 1.66 GB at 16 million. I haven't checked which readers do as the spec says. Worth an option, or keep NORMAL?

[the user, 2026-11-20: "yes normal suppression should be an option"]

Built: the save's **normals** box, on by default (§2). Changing it rewrites only the file, so nothing is rebuilt. Blender 4.0.1 opens the D = 8 knight's lod 0 without NORMAL as it opens it with: 456,572 triangles, none smooth, every corner's normal its face's.
2. **The default limit** is still 1 million quads. A D = 10 asset's lod 0 is 3–6 million, so it opens at lod 1 until the limit is raised. Should the default be 16 million, with the page taking about ten seconds to reach lod 0?

[the user, 2026-11-20: "yes up the default please"]

Done: 16 million. A limit someone has picked is kept, as before.

## 9. MeshLab's colours (2026-12-15)

**What changed.** COLOR_0 is float32 VEC3, not unsigned short normalized VEC4, and still linear. sol-v4's tower `.glb` export hit this first: its colours were noise in MeshLab 2025.07 ([tower-glb-log.md](tower-glb-log.md) §5). MeshLab's glTF loader (`src/meshlabplugins/io_gltf/gltf_loader.cpp`, `populateVColors`) copies an integer colour channel into a byte without scaling and ignores `normalized`, so a 16-bit channel keeps only its low byte. It multiplies a float channel by 255, so float32 reads right. It applies no gamma, so MeshLab shows these linear colours darker than the viewer. Linear is glTF's rule, and Blender and three.js show it as the viewer does; for the tower export you chose linear over sRGB, and this follows that choice.

**What it costs, and the index fix that came with it.** A coloured vertex is 36 bytes, not 32: 168 bytes a quad with normals (2.69 GB at 16 million, was 2.43 GB) and 120 without (1.92 GB, was 1.66 GB). The 4 GB ceiling is about 25 million coloured quads, was 28 million. The colour is the same linear value to float32's precision, finer than the 16 bits it replaces. While here, `wideOf` was fixed: uint16 indices are used up to 65,535 vertices, not 65,536, because glTF forbids an index type's largest value (primitive restart). The old rule let a mesh of exactly 16,384 quads write index 65,535. `test/export-core.test.js` checks both edges through `binBytesOf` and has three new mutants.
