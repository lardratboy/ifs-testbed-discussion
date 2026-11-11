# The colour fields explainer

Asked for on 2026-11-10: "a new explainer for how the color fields currently work, top to bottom … I think I could use some of the finer points explained in great detail". So [colorfields-explainer.html](../colorfields-explainer.html) follows one colour from the world's name for it to the pixel. It's a sibling of [lod-explainer.html](../lod-explainer.html), whose §10 shows the coarse mean as whole slices; this page is everything round that. Serve the folder (`npm run serve`).

## The one idea

The DAG holds shape and nothing else, so colour lives beside it. Three words get mixed up, and the page keeps them apart from §1 on:

- a **descriptor** names a colour (`{ kind: 'shape', name: 'terrain', D: 8 }`). It's data: what a world carries, what crosses to a worker, what goes in a file;
- a **field** is the function a descriptor turns into, `colour(x, y, z, level)`, made on each side by `colourOf`;
- a **word** is what the job writes for one drawn cube, 32 bits, and the only form of colour the GPU sees.

The job is where a field becomes words (`cellAttr`). Everything before it is getting the right field to the job. Everything after is carrying words to a pixel.

## What's on it

| § | What it shows | What runs |
|---|---|---|
| 1 | The road by thread (main, worker, GPU), then one voxel followed down it: descriptor, field value, `to6`, the word, its record's index in its chunk, the shader's decode. A buried voxel has no record, so no word | `colourOf`, `cellAttr`, `expandChunk` with colour |
| 2 | The field's contract, and the field asked at *every* point of a slice, dimmed where there's no voxel; ns a call | each world's own field |
| 3 | The two packings (a field's `rgb8`, the word), a word's 32 bits for any colour, all 256 channel values against the 64 they land on | `rgb8`, `attrOf8`, `attrRGB`, `to6` |
| 4 | Every kind of descriptor in a table; a world's descriptor as text with its size and what `colourOf` costs; the kit's `colourLevel` 0, 1, 2 over one unchanged shape | `colourOf`, `kitDesc` |
| 5 | `cellAttr`'s three branches. A layer of cells at a lod and meanDepth; a clicked cell laid out sub-cell by sub-cell: count, weight, sample point, whether that point is air, the sums, the word, the exact mean, the unweighted mean | `cellAttr`; the table is the page's `walkTrace` |
| 6 | A 64³ ball baked from the sphere's named colours. The words as a strip, 64 a row (a row is a block); a hovered cell's rank range lit, block sums against scanned words, the climb and the world's mean (a `climb` slider), against the named twin's walk. Buttons: the path memo, six bits | `createBaked`, `sixBitWords` |
| 7 | Clay on ground with the real edit log and block table; click to place and break; the trap (red, break, blue) with real root ids, stamps and colour revisions | `createEditLog`, `createBlockTable`, `editedField`, `stampOf`, `createPaint` |
| 8 | A terrain with a baked ball, a named torus and a colourless blob dropped into it; the owner under the pointer; the sample level, with "pass the level" switchable | `createSceneLog`, `createSceneTable`, `sceneField` |
| 9 | What crosses between threads and when; one job run in the viewer's own `chunk-worker.js` and held to the same chunk expanded on the page | `worldSnapshot`, `chunk-worker.js`, `expandChunk` |
| 10 | Raster's buffer and the ray path's runs for one chunk; a brick's 512-bit shown mask, a clicked cell's word by rank, checked against its record; the shade as arithmetic; the viewer's colour modes | `pageAttrBlock`; the shade is the page's copy |
| 11 | The print and the five statuses; the ball written named, baked at 8 and 6 bits and bare, and read back three ways | `writeVdag`, `readVdag`, `colourPrint` |
| 12 | Measured costs with their sources, then the job on this machine without colour and at meanDepth 0, 1, 2 | `fastChunk` |
| 13 | Ten rules with the test behind each, a reading order with live line numbers, and what's left out | `fetch` of the sources |

## Decisions

1. **Top to bottom is the road's order**, not the code's history: name, field, wrappers, reduction, word, carry, decode. §3 (the word) comes before §4–6 because every later read-out shows words.
2. **No 3D.** A field is a function of position, and a slice shows one plainly. The other explainers have cube views; this one would only have repeated the LOD explainer's. It also means the page has no GL to go wrong.
3. **Small real worlds, one per kind that builds in a blink**: four shapes, a kit, a lattice, the caves and clay, all 256³ but the lattice (128³). The scatter world (D = 9 at least, a second or two) and the rows (they'd need sol-v4's page sliced) are described in §4's table and not built.
4. **The lab kit uses `colourLevel` 1.** At D = 8 a kit has two levels, so the default (2) is the whole world's gamut and shows no repeats.
5. **§6's ball is baked from the sphere's named field**, so "the baked mean against the named walk" is a fair comparison on one shape. Its skin is "every voxel with an empty face neighbour", the way `file.test.js`'s `bakedStep` makes one.
6. **§6 has a `climb` slider.** A 64³ world is one chunk, so the engine's climb of 6 always finds skin and "the whole skin's mean" never shows. `createBaked` takes `climb` as an option, and at 1 or 2 the ball's middle shows that case.
7. **§8 rebuilds its follower from scratch after each change** (`delta(−1, 0, 0)`). A real one takes only what's new; the page says so. The owner under the pointer is found by asking the real `sceneField` one placement at a time with constant colours, so the owner test is scene-core's.
8. **§9 starts a real worker.** `structuredClone` on the main thread would have shown the same bytes, but "a worker made this word from the name alone" is the claim, so that's what runs.
9. **Every stage starts with something on screen**: a surface voxel's journey, a half-full cell, a surface cell big enough to use the block sums, the trap already run, three drops already made (one wholly into rock).

## Numbers it surfaced

All from headless Chrome on this machine, 2026-11-10, one run each.

- **A named field costs 10–170 ns a call**: clay 13, kit 11 (the frame cache), lattice 17, blob 29, gyroid 61, sphere 91, caves 127, terrain 166 (five octaves of noise). Over a 64³ block of voxel centres in the middle of each 256³ world.
- **§5's table equals `cellAttr` on all 692 cells tried** (8 worlds × lods 1–4 × meanDepth 0–3 × 12 clicks). The unweighted mean of the same samples gave a different word on 107 of them: that's what the count weights are for.
- **§6: 10,524 means, every one equal to the range summed a word at a time** (`===` on the floats), across levels 0–5, climb 0–6 and four slices. 1,774 climbed, 958 took the world's mean, 4,368 used the block sums.
- **The path memo on this ball (D = 6): 1.50 children read a lookup in rank order, 5.85 shuffled**, 6 without. Every word right both ways.
- **Six bits on this ball: 0 of 6,704 lod-0 words changed.** At levels 1–4, 35.7%, 22.2%, 25.0% and 14.3% of cells' words moved, none by more than a step. glb-colour-log §5 measured 18–28% on the assets at lod 1; a ball of smooth bands sits a little above that at level 1.
- **The trap, with real ids**: root 1067, place red → 1072, break → 1067, place blue → 1072, and the chunk's seven-id stamp is the same at steps 1 and 3. The colour revision goes 1 → 2.
- **A small ball dropped wholly into rock leaves the root unchanged** (2804 → 2804 in the screenshot run) and is logged, with 4 blocks of paint.
- **"Pass the level" off, at sample level 2**: rim cells of a dropped child take the parent's colour for a point in air (pale cells on the ball and the torus), because the owner test is asked of one voxel. The page's bullet describes what's on screen. My first wording said only "one voxel of the child, often an inside one"; the owner test failing is the larger effect.
- **The worker's records and words equalled the page's on all nine worlds** (the eight lab worlds and the baked ball). A descriptor is 28–123 bytes of JSON; the lattice adds a 12 KB table, the baked ball 26.2 KB of words.
- **Files of the ball**: the shape alone 2,924 bytes; named, 2,964 (40 bytes of name and print); baked, 17,982 at eight bits and 14,619 at six.
- **The job with colour at meanDepth 1, against without**: terrain ×1.07, ×2.68, ×3.47 at lods 0, 1, 2; kit ×1.49, ×6.28, ×3.68. meanDepth 2 at lod 2: ×16–18. Small worlds on the main thread, so read the shape of it: colour is most of a coarse job.

## What isn't the repo's own code

- `walkTrace` (§5): chunk-core's `meanUnder` with every floor sub-cell kept. Its sums are compared with the real `cellAttr` on every click, and the page shows a ✗ if they ever part. The "unweighted" figure is the page's.
- `bakeBall` (§6): the dense bake, as `bakedStep` does it. The asset pipeline's skin (every voxel a triangle touches, `mesh-asset.mjs`'s `skinOf`) is a superset; the field doesn't care which.
- §6's "which ancestor did it climb to" is found by asking `field.range` up the levels, and its check sums the range word by word.
- §7's `ED.rev` and `ED.paint`: the colour revision kept the way stream-core's `setRoot` keeps it (bumped only when an op paints). No streamer runs on the page.
- §8's placement rule (centre the child's cube on the click). The viewer's is `dropAt`.
- §10's `shadeOf` and fog: a JS copy of the viewer's `shadeOut`. If `GLSL_SHADE` changes, this doesn't follow.
- `showChunk`: which chunk §9 and §10 show (the one holding the surface over the world's middle).

## How it was checked

There's no test file, as with the other explainers. Throwaway scripts on `test/browser/harness.js`, headless Chrome at 1280 × 900:

- every section scrolled into view and screenshotted, with no exceptions and no console errors;
- all 53 `.ref`s resolved to a line;
- every control driven: all worlds in §1, §2, §4, §5, §9, §12; §5's lods and depths with clicks; §6's levels, climbs and slices with a grid of hovers, and both buttons; §7's place, break, place over solid, undo, redo and the trap; §8's 36 combinations of child, turn and scale dropped, then all undone and three redone, levels 0–4 with the level passed and not; §10's lods, bricks and bits; §11 and §12 run.

The harness's scroll needed `scroll-behavior: auto` set first: with the page's smooth scrolling, headless Chrome never arrived and only §1 initialised.

**Not checked: Safari and Firefox.** The page uses module workers (§9) and `CompressionStream` (§11, through vdag-core), as the viewer does.
