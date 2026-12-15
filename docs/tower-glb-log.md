# The tower's .glb export (2026-12-15)

**What changed a decision.** You asked for a `.glb` export from the tower contact sheet, because a binary file would be smaller than the coloured OBJ. That replaced the plan to make the OBJ share its vertices. Measured first, the export has two forms: one that shares a vertex among faces of the same direction and writes normals, and one that writes each corner once with no normals. On S6:diag-6 at L3 the coloured OBJ is 14.8 MB, the shared form 5.8 MB and the smallest 1.7 MB. The smallest relies on the reader making flat normals, as glTF says it must. You chose to have both, with a key to switch: `b` exports, `m` switches the form. The shared form with normals is the default.

**What was built and checked.** `encodeGLB` sits in the page's pure core beside `encodeOBJ`. Both now read one list of exposed faces (`exposedFaces`), and the OBJ's bytes are unchanged. The file is glTF 2.0 core with no extensions, the same layout choices as `export/` (whose writer this classic-script page can't import). `test/core.test.js` reads the file with a reader of its own and holds it to a brute force over `classifyCPU`, not to the export's own face list, with 8 mutants of the page's text. Blender 4 imports both forms with the right counts, flat faces and the gamut colour. MeshLab is not checked: it has no command line here, so the smallest form's shading there is yours to look at (Q1).

## 1. The file

| | shared + normals (default) | smallest |
|---|---|---|
| a vertex per | corner and face direction | corner |
| POSITION | float32, the grid corner (integer to 4^L) | same |
| NORMAL | float32, the face's axis | none: the reader makes flat normals |
| COLOR_0 | unsigned short normalized VEC4, linear | same |
| indices | uint16 while every index is below 65,535, else uint32 | same |

- **The node** scales by 2/S and translates by −1, so the tower spans [−1, 1] as the OBJ does, and positions stay exact integers in float32.
- **The colour** is the page's gamut, `colorize()` in `GLSL_SHADE`: the sRGB value is (xyz + 1) / 2, unshaded. glTF's COLOR_0 is linear, so the value is taken to linear, in 16 bits because 8 linear bits merge the dark steps (export/'s reason). The gamut depends on the position alone, so sharing a corner among faces costs nothing.
- **VEC4, not VEC3.** A vertex attribute's element must be a multiple of 4 bytes in glTF, and three uint16 are 6.
- **The largest uint16 is never an index.** glTF forbids it (primitive restart), so uint16 holds up to 65,535 vertices, not 65,536. export/export-core.js's `wideOf` (`4 · quads > 65536`) allows exactly 65,536, so a mesh of 16,384 quads would write index 65,535. That's a one-quad-count edge, noted here and not changed.
- **The material** is white, not metallic, roughness 1: glTF's default material is fully metallic and draws vertex colours nearly black.
- **The node's extras** carry the cell's label, its levels, k, the rule stack, S, the form and the colour rule.
- **The cap** is 2^18 voxels (`GLB_CAP`; the OBJ's is 40,000). The worst tower at that size, every voxel alone, is 6.3M vertices in the index Map, under V8's 2^24 entries.

## 2. Sizes

Measured with `encodeOBJ` and `encodeGLB` in Node (the vertex counts are in `core.test.js`'s diagnostics).

| tower | quads | OBJ (coloured) | shared + normals | smallest |
|---|---|---|---|---|
| S6:diag-6, L2 | 2,376 | 555 KB | 196 KB (5,358 vertices) | 66 KB (1,925) |
| S6:diag-6, L3 | 61,536 | 14.8 MB | 5.8 MB (138,414) | 1.7 MB (49,211) |
| `8421000000001248.ff….0123456789abcdef`, L3 | | 11.3 MB | 5.4 MB (138,576) | 1.3 MB (37,264) |

The shared form is 2.6–2.8× smaller than the OBJ, the smallest 8–9×. Four vertices a quad with normals, as export/ writes, would have been 9.1 MB at L3.

## 3. Checks

- **`test/core.test.js`, "GLB export"**: the file read back by a reader in the test (header, chunks, 4-byte alignment, each view exactly its accessor). The faces are a brute force over `classifyCPU` (occupied behind, empty or outside in front), and each triangle is half a unit face wound to its outward axis, two to a face. NORMAL is the winding's, and the colour comes from the test's own sRGB curve. No vertex is written twice, the accessor bounds are right, and indices are uint16 exactly while they fit below 65,535 (L3's shared form is past it, the smallest isn't). Four towers in both forms, plus L3.
- **8 mutants** of the page's text, sliced in memory with `sliceCore` (no files written): winding, colour not linear, corners shared across directions, a face hidden by the wrong neighbour, translation, accessor max, index width, metallic. Each fails at the check meant for it.
- **`test/browser/ui.test.js`**: `b` on a solid 4³ downloads a .glb (150 vertices, 576 indices, the stack in extras); `m` switches the HUD to "smallest", and the next file has no NORMAL and 98 vertices (5³ − 3³).
- **Blender 4, headless**: both forms import with 4,752 triangles, 5,358 and 1,925 vertices, every face flat, and the colour as a corner attribute; scale 0.125 and size 2 × 2 × 2.

## 4. Questions

- **Q1.** Does MeshLab shade the smallest form flat? If it smooths the shared corners, the cubes look soft; the shared form is the one to use there.
