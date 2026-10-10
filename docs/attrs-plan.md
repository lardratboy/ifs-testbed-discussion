# Step 6: attributes

Put Q13's word on screen: every drawn voxel carries one 32-bit attribute word, on both paths, at every lod. The decisions behind this are in [attributes-q13.md](attributes-q13.md), all made by you on 2026-10-10:

- one 32-bit word per voxel: 18 bits of RGB (6:6:6) and 14 bits reserved;
- layout A: RGBA8 bytes, with colour in the high 6 bits of R, G and B;
- only shown voxels get a word, found by their rank among their brick's shown cells;
- a coarse cell's colour is the mean of its children's.

This file is the plan. What happened is in [attrs-log.md](attrs-log.md), and the readings are in [attrs-findings.md](attrs-findings.md).

## Decisions

1. **Colour comes from a colour field per world**, evaluated in the job. No world here has stored colours: the shapes are fields and the rows are automata. You expect the real content to be custom fields too, so a colour field is the source to build for. Each shape gets a `colour(x, y, z)` beside its `inside` and `f` (`experiments/shapes.mjs`). The rows get one colour field shared by all of them, a function of position and the world's side (`colours.js`). Everything from the job onwards (word, buffers, textures, decode) is what stored colours would use too.

2. **The world names its colour field; it doesn't ship it.** A worker can't receive a function, so the snapshot carries a descriptor (`{ kind: 'shape', name, D }` or `{ kind: 'row', D }`), and `colours.js`'s `colourOf(desc)` turns it into the function on each side. `createJobRunner(snap, colourOf)` takes the resolver as an argument, so stream-core keeps its imports.

3. **The word's layout lives in `attr-core.js`** (pure, no imports): `packAttr`, `attrRGB`, the reserved mask, and quantizing an 8-bit colour to 6 bits. Its GLSL twin is `GLSL_ATTR` in `chunk-glsl.js`, prepended by every program that shades. chunk-viewer's transform-feedback probe holds the two to each other exactly, the same arrangement as the record (CLAUDE.md, "A record's layout").

4. **Raster: one word per record, in record order.** `expandChunk` already emits records in Morton order, the seam tail after them. With `opts.colour` it also returns `attrs`, one word per record including the tail, so a record's index *is* its rank among the chunk's shown cells. The GPU buffer holds the records and then the words, read through a second integer attribute. Without `opts.colour`, nothing changes, so every golden test stays put.

5. **The coarse mean is count-weighted, and sampled below a depth.** A coarse cell's colour is the mean of its children's colours weighted by their voxel counts. That makes it the mean of every voxel under the cell, whatever lod you start from. Taken exactly, it costs 8^lod colour evaluations per cell, which a job can't afford at lod 3 (512 per cell). So the recursion descends at most `meanDepth` levels (`opts.meanDepth`, default 1). Below that, a sub-cell contributes its voxel count times the colour at its centre. The mean is exact for lod ≤ meanDepth. An experiment measures the error and the job time at meanDepth 0–3, and the default follows from that.

6. **The mean is taken in 8-bit floats and quantized once.** Averaging 6-bit words level by level would round at every lod. The colour field returns 8-bit RGB, the mean is a float, and only the final word is quantized to 6 bits.

7. **Ray pages carry a shown mask per brick and the words.** A page's brick bits are shared by (node, lod), but whether a cell is shown depends on its neighbours, so the shown mask belongs to the page, not to the shared brick. The page job runs `expandChunk` with seams and colour. For each grid entry with shown cells, it writes a run into a per-page attribute block: 16 words of shown mask (Morton bits, laid out like the brick), then one word per shown cell in Morton order. The page texture grows from R32UI to RG32UI: `.x` is the atlas slot as before, and `.y` is the run's index in a global attribute heap (`0xffffffff` when the brick shows nothing). On a hit, the shader reads the run, counts the shown bits below the cell (GLSL ES 3.00 has no `bitCount`, so it's a SWAR popcount), and reads the word.

8. **"Shown" means the records plus the seam tail.** A ray from outside can only enter an occupied cell through a face whose neighbour is empty. That neighbour is either in this chunk at this lod (so the face is in the record's mask) or across a side drawn at another lod (so the cell is in the record list or the seam tail, by stream-plan's lemma). A ray that starts inside the solid (the eye in a wall) hits an unshown cell. It gets a fallback colour, and the probes count those hits.

9. **The attribute heap is a big R32UI texture with a first-fit allocator** in `ray-core.js` (pure, tested in Node), allocating each page one contiguous run of words. A page's block is freed when the page is evicted.

10. **Colour modes.** "attribute" becomes a colour mode in both viewers, and the default. The other modes stay for debugging.

## The checks

- `attr-core`: pack and unpack round-trip all 2^18 colours, reserved bits stay zero, quantizing is round-to-nearest.
- `chunk-core.test.js`, against a dense oracle written independently:
  - lod 0 words equal the field at each voxel centre;
  - coarse words equal the count-weighted mean of every voxel's colour when lod ≤ meanDepth;
  - below that, they equal the sampled formula, written again from the definition;
  - attrs run parallel to records, tail included, on porous and solid content;
  - no colour option means no attrs and identical records.
- `ray-core.test.js`:
  - for every cell of every page, the CPU lookup `attrAtCPU` returns the record's word exactly when the cell is shown, and "none" otherwise;
  - `traceCPU` hits read the right word;
  - the allocator never overlaps runs and reuses what it freed.
- `stream-core.test.js`: a frame invariant that every resident records entry has one word per record (`frameChecker`), and the same check in the viewer's `invariants()`.
- Browser:
  - `chunk.test.js`: the probe decodes attribute words exactly as `attrRGB` does;
  - `ray.test.js`: a GPU probe of the attribute fetch against `attrAtCPU` (exact), and raster against ray on the attribute colour, compared word for word where both paths hit the same voxel;
  - `stream.test.js`: the invariant above.

## Measurements (`experiments/attrs.mjs`)

- **Mean accuracy:** the error of meanDepth 0–3 against the exact mean, in 6-bit steps, on shapes and rows at lods 1–4.
- **Job time:** with and without colour, per meanDepth.
- **Bytes per view:** records + words, and pages + masks + words, against step 5's numbers. This is where attributes-q13.md §6's estimates get measured.
