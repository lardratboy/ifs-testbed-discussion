# vdag → glb: a viewer and exporter

*Asked for 2026-11-20: "an ./export/ tool that is both a .vdag viewer and an exporter, allows you to export the vdag as a .glb".*

`export/index.html` (serve the repo root with `npm run serve`, then open `http://localhost:8000/export/`). Open a `.vdag` by dropping it anywhere or choosing it. The page reads it in a worker and makes the world's surface at every lod. It starts at the coarsest (64 cells across) and goes down to the finest the limit allows, showing each one as it lands, so something is on screen within a few hundred milliseconds and then sharpens. Turn it about with the stream viewer's mouse (`camera-core.js`): left drag orbits, right drag or shift-drag pans, the wheel and a middle drag dolly through it, and `F` frames it again. Click a lod's row to see it. "save" writes that lod as a `.glb`, named `<world>-d<D>-lod<lod>.glb`. A file holding several worlds gets a world menu. Nothing leaves the machine, and the settings are kept per browser.

Files come from the stream viewer (file → export) or from [convert/](../convert/) (glb, ply → vdag). So a `.glb` can now go in, through the DAG, and come out again, for example at a coarser lod.

## 1. What a lod's surface is

It isn't a new rule. It's **the viewer's own chunk job** (job-core's `fastChunk`, held byte for byte to chunk-core's `expandChunk`) run on every chunk the lod shows. A shown cell's face mask hides a face exactly when the cell across it, at the same lod and under the same rule, is kept, and that holds across chunk boundaries too (the apron). Every chunk is at one lod, so there are no seams to fill. The faces are therefore a **closed surface of the kept cells**, and the world's edge is closed as well, because outside the world counts as empty. The colours are the job's words (the count-weighted mean, `meanDepth` 1, as the streamer's `MEAN_DEPTH`), six bits a channel: the colours the viewer shows.

The lod rule is a menu: shadow (the viewer's default since 2026-11-10), any (a cell with a voxel in it, the bake's rule, the fattest), adaptive, and majority (half full). Every rule gives a closed surface, since each is just a set of kept cells.

**Which chunks** (`chunksOf`). Calling every chunk of a lod (`expandWorld`) is 8^(D − lod − 6) calls, nearly all on air. The walk goes down the DAG instead: an empty node is skipped whole, and a full node lists only the chunks on its shell, since any chunk inside it has six full neighbours. A full chunk with six full neighbours shows nothing under any rule (a full brick keeps every cell), so it's skipped too. The list stops at 32,768 chunks, about a minute of jobs. Without that stop, a solid D = 20 world at lod 0 would list 6·2^28 shell chunks before the quad limit could act.

**Limits.** The page's limit is 250,000, 1 million (the default) or 4 million quads, about 38, 150 or 600 MB of `.glb`. The first lod over the limit is reported as over, and it and every finer lod are left out.

## 2. The file

glTF 2.0 core only, with no extensions, so Blender, three.js, Babylon, Unity's and Godot's importers and macOS Quick Look read it as is:

- One node, one mesh, one primitive, one material.
- **POSITION** in cells of the lod, as float32. Positions are integers below 2^24, so they're exact; that's why the world's side in cells, 2^(D − lod), may be at most 2^24.
- **NORMAL** as float32. A cube's faces share no normals, so there are four vertices a quad.
- **COLOR_0** as unsigned short normalized VEC4, **linear**. The words are sRGB (`c / 63`), and glTF's vertex colours are linear. An 8-bit linear channel would merge the six-bit dark steps (sRGB step 1 of 63 is 0.3 of a linear 8-bit step), hence 16 bits.
- Indices are uint16 when the vertices fit (4·quads ≤ 65,536), else uint32.
- The material is rough and not metallic. glTF's default material is fully metallic, which draws vertex colours nearly black. A world with no colour (or with colour turned off) has no COLOR_0 and a grey material (linear 0.5).
- **The node's transform places it**: scale = (metres a voxel) × 2^lod, and a translation that centres the content's box in x and z and stands it on y = 0. Y is up, as in the viewer. The size menu offers a voxel of 1 mm, 1 cm (the default), 10 cm or 1 m; the panel shows the model's size, and changing it rewrites only the node.
- The node's `extras` say what made it: D, lod, the rule, the voxel's size, whether it's merged, and the source file's name.

About 32 bytes a vertex and 128 a quad plus its indices: a million quads is about 150 MB.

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

The page draws exactly what it saves: `vertexArrays(mesh)`, the arrays `writeGlb` writes, with the node's centring done in the shader (positions times 2^lod, less the box's centre in voxels, so the numbers stay small at any D). Lighting is worked in linear (a key light, a fill and a sky term) and the result made sRGB, as a glTF viewer would. A lod change keeps the camera, because voxels are the same voxels at every lod.

What it costs, in headless Chrome on the M2 Max (coloured, merged, a 1M-quad limit; the table's `ms` column is the worker's time a lod):

| file | lods made | all of them | the finest | over the limit |
| --- | --- | ---: | --- | --- |
| `worlds/scene/knight-d10.vdag` (4.4 MB, baked) | 4, 3, 2, 1 | 2.5 s | lod 1: 740,547 quads, 0.9 s | lod 0 |
| `worlds/kit-d10.vdag` (16 KB) | 4, 3 | 0.8 s | lod 3: 466,955 quads, 0.13 s | lod 2 |

In Node, the D = 10 sphere's lods 4 → 0 took 24 ms, 74 ms, 0.33 s, 1.4 s and 2.9 s coloured, and the `.glb` of its 1.9M-quad lod 0 was written in 150 ms.

## 5. The code

- **`export/export-core.js`** is pure and imports dag-core, chunk-core, job-core and attr-core: `chunksOf`, `surfaceMesh` (a lod's quads, six words a quad: direction, plane, u0, v0, u1, v1 in cells, plus a word), `vertexArrays`, `writeGlb`, `placementOf`, `binBytesOf` (the table's size), `slugOf`.
- **`export/export-worker.js`** reads the file (`readVdag`, with colours.js's fields) and makes the lods coarse to fine. Each setting change or new file is a new worker; terminating it is the cancel.
- **`export/index.html`** moves the file, draws the table and the view, and writes the `.glb` from the quads it was sent (a few ms; the worker's quads are 28 bytes each, a quarter of the vertices'). `window.__export` is there for the console and the test.

## 6. Tests

- **`test/export-core.test.js`** (~35 s, in `npm test`). The `any` rule is held to a dense grid: kept cells, the faces between kept and unkept, and the colour written out as a loop (the field at the voxel's centre at lod 0; above it the count-weighted mean at the level-(lod − 1) sub-cells' centres, six bits a channel). Every lod of four D = 6 and 7 worlds, merged and not, with and without colour, against a field with black in it. The other rules are held to the reference `expandChunk` over every chunk. Every `.glb` is read back by glb-core's reader and turned back into unit faces. Each quad's two triangles must meet on a diagonal of one axis-aligned rectangle with one winding, NORMAL must be that winding's, no face may be covered twice, and COLOR_0 must be the six-bit colour made linear by the formula written there. The container is checked too: chunks, lengths, padding, aligned and tight views, accessor bounds, uint16 indices exactly when they fit. So is the placement. Then a solid world (its shell of 56 chunks, 6 quads a chunk side merged), half a D = 20 world (full nodes past level 17, faces and quads counted by hand), the limits, a baked world, and a `.vdag` round trip that must give the same bytes as the world in memory. Then **22 mutants** of the core's text, each caught by the quick suite. Two candidates were equivalent and are noted in the file: the box's updates from a quad's plane, and the shell's step past its interior.
- **`test/browser/export.test.js`** (~13 s, plus 11 mutants, ~70 s, in `npm run test:browser`). The page by its real controls: the file input, a drop, the world, rule, colour, merge, limit and size menus, a row's click (one made while finer lods are still coming must stay shown), the save button with its download caught on disk, a real mouse drag held to camera-core's `orbit`, the settings across a reload, a limit that leaves lod 0 over, a baked file and a damaged one. Every `.glb` must be the bytes Node makes from the same file read by `readVdag`. Then **11 mutants of the page's wiring** (`EXPORT_MUTANTS`, copies written as `export/mutant-export-page-<k>.html`).

The files haven't been through Khronos's glTF validator: installing it was refused in this session. glTF's rules are what the read-back test checks, but a run of the validator on a saved file (drag it onto <https://github.khronos.org/glTF-Validator/>) would be an independent check.

## 7. Questions

1. **The size.** A voxel is 1 cm by default, so a D = 10 knight stands 9.4 m tall. Would "fit the model into 2 m" be a better default for converted assets, with voxel sizes kept for worlds?
2. **Merging.** It's off because merged quads aren't watertight (§3). Is a watertight merge (centre fans over T-junction vertices) worth building, or is a quad a face fine?
3. **Eight-bit baked colours** are written at six bits, as the viewer draws them. Should an 8-bit file's lod 0 export its own words exactly?
4. **Big worlds.** A D = 16 kit or a D = 13 city only fits the limit at a coarse lod. Would a box (a region at full detail) be more use than the whole world coarse?
5. **From the viewer.** Should the stream viewer get "export → .glb" for the world on screen, skipping the file?
6. **No colour.** A world with no colour is grey. The viewer draws those in its gamut mode; should the export do the same?
