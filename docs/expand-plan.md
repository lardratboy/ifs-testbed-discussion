# Step 3: `expand(chunk, lod)` into instance records

Step 3 of [ifsandwhats.md §8.5](../ifsandwhats.md): turn a chunk of the DAG into compact instance records, drawn by an instanced-cube shader that rebuilds each cube's centre from the record. The golden test: the same occupancy through block-showroom's `instanceArrays` and through `expand` gives identical expanded meshes.

§8.5 was written in base 3 (81³ chunks, 20-bit index). Under binary it becomes §10.3's row: **64³ chunks, an 18-bit index, a 30-bit record.**

## Decisions

Each of these is my default. Say if you want one changed.

| # | Decision | Why |
|---|---|---|
| 1 | **A record is one `uint32`**: bits 0–17 the cell's Morton index inside the 64³ chunk, 18–23 the face mask (+X −X +Y −Y +Z −Z, block-showroom's order), 24–29 the Oh pose. Bits 30–31 are spare | §8.2 / §10.3. 4 B per drawn voxel, against block-showroom's 14 B |
| 2 | **The cell index is Morton**, octant-major, the same as the DAG's octant order and the testbed's digits | CLAUDE.md's rule, and follow-up 8 ("bricks should be Morton too"). The walk emits records already sorted by index, and `index >> 9` is the 8³ brick the voxel sits in. Decoding it costs a few shifts per axis in the shader |
| 3 | **A chunk is always 64³ cells. `lod` sets the cell size**: at lod `l` a cell is a level-`l` DAG node (2^l voxels per side), and the chunk is a node at level `l + 6` | This is the clipmap of §8.4: ring k is the same 64³ grid, expanded k levels up |
| 4 | **A coarse cell is occupied if anything under it is** ("any") | The simplest rule, and exact at lod 0. It bloats porous content (§5.4), which is measured here, not fixed. block-showroom's `siteTier()` threshold is the follow-up (Q6) |
| 5 | **The pose is the 8³ brick's**: the Oh element that turns the brick's class representative into the brick at that position, from `createClasses(store, OH48)` | §8.2: "the orbit byte becomes the path transform". In this DAG a node's absolute pose is its own `pose`, so no composition down the path is needed. 8³ is Q16's brick. Colouring by it shows which bricks share storage, and in which orientation |
| 6 | **Only `mask ≠ 0` is emitted** | §8.2: buried voxels draw nothing. block-showroom keeps them because its specimens are porous. Solid content is mostly interior |
| 7 | **Faces across chunk borders use a one-cell apron read from the neighbouring chunks** (option `border: 'closed'` treats outside as empty instead) | §8.2 names both. The apron walk visits only the neighbour's facing slab, so it's cheap, and it makes a chunked world draw exactly the faces the whole world would. 'closed' is kept to measure the overdraw it would cost |
| 8 | **The module is `chunk-core.js`**: pure, importing only `dag-core.js` | It runs in a worker as is, the job §8.1 gives `GenerationPool` |
| 9 | **The viewer is a new raw-WebGL2 page, `chunk-viewer.html`**, not a three.js fork | Q11 says three r128 is moot. Raw WebGL2 gives `vertexAttribIPointer`, so the record goes to the GPU as the 4-byte `uint` it is, and sol-v4 is raw WebGL2 already. It forks `InstancedSpecimen`'s ideas (shared cube template, mask culls corners in the vertex shader, orbit hue ramp), not its code |
| 10 | **Content in the viewer: the simple shapes, and block-showroom specimens are left to Node** | The page can't import `../block-showroom` when the folder is served as the root, and it can't import sol-v4's core either (it's inside the HTML). `experiments/shapes.mjs` is pure, so the page imports it |

## What gets built

1. `chunk-core.js`: `expandChunk(store, root, D, chunk, opts)`, `expandWorld`, the record pack/unpack helpers, Morton encode/decode.
2. `test/chunk-core.test.js`, the independent checks:
   - **the golden mesh**: for R=64 specimens, shapes and testbed rows, block-showroom's `expandInstances` gives byte-identical buffers from its own `instanceArrays(occ)` and from our records (re-sorted into its raster order);
   - **chunk borders**: an R=128 world cut into 2³ chunks, with the apron, emits exactly the (cell, mask) pairs `instanceArrays` emits for the whole world; with `closed`, a superset;
   - **LOD**: lod `l` equals `instanceArrays` on an independent dense "any" downsample;
   - **poses**: within a brick every record carries one pose, and undoing the pose on the dense 8³ block gives the same block for every brick of a class;
   - **records**: the fields round-trip, the index is sorted, nothing above bit 29 is set.
3. `chunk-viewer.html`: instanced cubes from the records, the centre decoded in the vertex shader, colour by gamut, pose or chunk. It carries `chunkSelftest()`, a transform-feedback probe that runs the vertex shader's own decode on the GPU and compares it with the CPU's decode, bit for bit.
4. `test/browser/chunk.test.js`: drives `chunkSelftest()` headless.
5. `experiments/records.mjs` → `docs/records-results.md`: bytes per voxel, buried fraction, quads per record (per-face against per-cube instances), border overdraw for `closed`, LOD bloat and expand time.
6. Notes: this plan, `docs/expand-log.md` (what happened), `docs/expand-findings.md` (the reading of the numbers).
