# Step 3 log: what happened, in order

The plan is [expand-plan.md](expand-plan.md); the numbers and their reading are in [expand-findings.md](expand-findings.md).

## 1. The crisp decision first

Your answer to the step-2b question ("filtered attributes or crisp cubes?") was **crisp**. That closes Q16 at 8³, since the only case where 16³ won was porous content with filtering aprons. It went in as its own commit on `feature/shapes-and-testbed-rows` (`labels-and-bricks.md`, `hashcons-findings.md`, §11 Q13 and Q16). Step 3 branched from there as `feature/expand-records`.

It also settles a step-3 detail: with crisp cubes, a record needs no attribute apron, so the only apron in this step is the *occupancy* apron for face culling across chunk borders.

## 2. `chunk-core.js`

One function does the work: `expandChunk(store, root, D, {lod, cx, cy, cz}, {classes, border})`.

1. **Find the chunk's node** (level `lod + 6`) by descending from the root, or start at the root itself when the world is smaller than a chunk.
2. **Walk it depth-first, in octant order, down to level `lod`.** Each non-empty node there is an occupied cell. Octant order is Morton order, so the index is just `index << 3 | octant` at each step, and the records come out sorted with no sort.
3. **Walk the six neighbour chunks' facing slabs into the apron.** It's the same walk, clipped to a one-cell box, so it only visits nodes that touch our border.
4. **Compute face masks from a 66³ byte grid** and emit a record only if the mask is non-zero.

The pose is read during the walk, at the node `BRICK_LEVELS = 3` levels above the cell: the 8³ brick. In this DAG every node knows its own absolute pose (`n = pose[n] · rep(cls[n])`), so §8.2's "compose the edge labels down the path" isn't needed here. It *would* be needed in a stored SSVDAG, where a node is reached through labelled pointers and only the class representative is stored. That's the running-transform byte from [labels-and-bricks.md](labels-and-bricks.md) §Q2, and it comes due in step 5's traversal.

## 3. The tests, and how they were checked

`test/chunk-core.test.js` uses block-showroom's `instanceArrays` / `expandInstances` as the oracle, on dense occupancy. They share nothing with the DAG walk. All six tests passed on the first run, which is a reason for suspicion rather than comfort, so I ran a mutation pass: plant one bug, run, restore.

| planted bug | caught by |
|---|---|
| swap the +Y/−Y mask bits | golden, borders, LOD |
| no apron by default | borders |
| Morton index with y and z swapped | all five content tests |
| pose read one level too low (4³) | poses |
| emit buried voxels too | golden, borders, LOD |
| apron slab one cell inside the neighbour | borders |
| apron reads the opposite neighbour | borders |
| box clip off by one | borders |
| small world: every chunk returns the root | **survived** |
| pose XOR 1 | poses |
| chunk origin ignores lod | **survived** |

Both survivors were real gaps, not equivalent mutants:

- **Small world.** No test asked for a non-zero chunk when the world is smaller than a chunk (`expandWorld` only visits chunk 0 then). Fixed by asserting chunks (1,0,0) and (0,0,1) are empty at lod 2 of an R=128 world.
- **Origin at lod > 0.** Every lod > 0 case was a single chunk, whose origin is 0 whatever the formula. Fixed by adding a 256³ sphere at lod 1: 2³ chunks of 2-voxel cells, checked against a dense downsample. This is also the only test of the apron at a coarse level.

After the fixes, all 11 are caught.

**A trap in the test harness:** the first mutation run took over 5 minutes for two mutants. `assert.deepEqual` on two million-entry pair lists formats a full diff when they differ. `samePairs()` now reports the first difference instead, and a failing run takes seconds.

## 4. The viewer and its probe

`chunk-viewer.html` draws each chunk as one `drawElementsInstanced` call: 36 indices over a cube with **no vertex buffer at all**. The corner, normal and face come from `gl_VertexID`, which under indexed drawing is the index value, against block-showroom's `FACE_OFF` table. The only per-instance attribute is the record, read with `vertexAttribIPointer` as a `uint`.

`chunkSelftest()` runs the vertex shader's own `GLSL_DECODE` under transform feedback (rasterizer off, one point per instance) over:

- all 2¹⁸ indices, with every mask and pose value, at origin 0 and at a far origin (2²⁰) with 8-voxel cells;
- the real chunks of a sphere, a gyroid and a half-space at lod 0–2.

It compares cell, mask, pose, the six `faceShown()` answers and the centre with chunk-core's CPU decode. The bar is **exact**. The centre is `origin + (cell + 0.5) · 2^lod`, where every term is an integer or a half-integer times a power of two, below 2²⁴, so f32 represents it exactly and the GPU has nothing to round. Result on SwiftShader: **872,677 records, 0 mismatches** (~4 s).

The mutation pass on the GLSL (y/z swap, mask shift 17, 5-bit pose, no +0.5, `faceShown` off by one, a 5-bit decode loop): all 6 caught.

The render is checked only loosely, by requiring the middle 64×64 pixels of a sphere frame to be lit. The geometry itself is pinned by the CPU golden test plus the exact decode probe. Screenshots: `docs/images/chunk-*.png` (`node test/browser/chunk-shots.mjs`).

## 5. Smaller things noticed

- **Expand time is dominated by the walk over occupied cells, buried ones included.** The solid sphere at R=256 visits 4.5M cells to emit 109K records (143 ms for 56 chunks in the browser). A walk that stops at FULL subtrees and only visits their surface would skip most of that. dag-core has no FULL above level 0, though: a solid 2³ is an ordinary node (the design note in `createStore`). Measured, not fixed.
- **`expandChunk` reuses one module-level 66³ grid**: 287 KB, cleared per call. That's right for a worker that expands one chunk at a time, but two interleaved calls on one thread would clobber each other's grid. Nothing does that today.
- **The 'closed' option is exact on the cells, not just conservative.** The test checks that closed borders draw the same cells with a superset of faces, and that every extra face lies on a chunk border.
