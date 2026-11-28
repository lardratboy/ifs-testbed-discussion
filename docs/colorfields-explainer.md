# The colour fields explainer

**Refreshed 2026-11-28** ([colorfields-refresh-plan.md](colorfields-refresh-plan.md)). Between 2026-11-10 and 2026-11-27 the engine's colour road changed under the page. Blocks and drops moved into one log, a baked world became editable through a scene field that keeps the base's `mean`, A″ changed how a block owns a coarse cell, and saves started flattening. §7 and §8 had been running on the old edit and scene logs and said three things that were no longer true. They now run on `createOneLog` and its follower. **§7 keeps `editedField` as the four-line idea**, by the edit-saved plan's Q5 answer (2026-11-27), and holds it equal to the engine's field on every solid voxel of the slice after each op. A new **§12** edits a baked world, saves it and edits the file. Cost and Read became §13 and §14.

Two things the refresh turned up. **A save holds lod 0's records and the skin's words, not the seam tails' words.** My first check compared every word, and on the first save 225 of 371 tail words differed. A tail cell faces a neighbour chunk that isn't drawn, so the file has no skin under it and it takes baked-core's fallback. That's what flatten-core's header says, and what its test holds (`borderStart`). The stage now checks what's promised and reports the tails apart. **Option A's bug needs a block alone in its coarse cell.** A row of 2³ blocks side by side always puts an odd block in each 4³ cell, and the odd one holds the cell's centre, so A drew them right. Spaced one to a cell, the three on even X take the ball's colour under A and white under A″. The dungeon, the city and the math world each build in 10–80 ms at their smallest, so they joined the lab as worlds you can pick, not only as table rows.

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
| 4 | Every kind of descriptor in a table (ten named, and baked); a world's descriptor as text with its size and what `colourOf` costs; the kit's `colourLevel` 0, 1, 2 over one unchanged shape | `colourOf`, `kitDesc` |
| 5 | `cellAttr`'s three branches. A layer of cells at a lod and meanDepth; a clicked cell laid out sub-cell by sub-cell: count, weight, sample point, whether that point is air, the sums, the word, the exact mean, the unweighted mean | `cellAttr`; the table is the page's `walkTrace` |
| 6 | A 64³ ball baked from the sphere's named colours. The words as a strip, 64 a row (a row is a block); a hovered cell's rank range lit, block sums against scanned words, the climb and the world's mean (a `climb` slider), against the named twin's walk. Buttons: the path memo, six bits | `createBaked`, `sixBitWords` |
| 7 | Clay on ground with the real one log and its follower; click to place and break; the log's eight words an op; the trap (red, break, blue) with real root ids, stamps and colour revisions; `editedField` over the same ops held to the engine's field on the slice | `createOneLog`, `createOneTable`, `editedField`, `stampOf`, `createPaint` |
| 8 | A terrain with a baked ball, a named torus and a small ball dropped into it, then a block and a drop over its corner; drop, place or break; the owner under the pointer, by op; the sample level, with "pass the level" switchable | `createOneLog`, `createOneTable`, `sceneField` |
| 9 | What crosses between threads and when; one job run in the viewer's own `chunk-worker.js` and held to the same chunk expanded on the page | `worldSnapshot`, `chunk-worker.js`, `expandChunk` |
| 10 | Raster's buffer and the ray path's runs for one chunk; a brick's 512-bit shown mask, a clicked cell's word by rank, checked against its record; a universe's tint, then the shade, as arithmetic; the viewer's colour modes | `pageAttrBlock`, `tintOf`, `tintAt`; the shade is the page's copy |
| 11 | The print and the five statuses; the ball written named, baked at 8 and 6 bits, flattened as a save writes it, and bare, and read back | `writeVdag`, `readVdag`, `colourPrint`, `flatten` |
| 12 | A 128³ baked ball with six 2³ blocks over it and a named torus in its side, drawn at any lod with A″'s block rule or option A's; each chunk the paint index never touched held word for word to the base's own; save, open the file, edit again | `sceneField`'s `mean`, `flatten`, `flatWorld`, `writeVdag`, `readVdag` |
| 13 | Measured costs with their sources, then the job on this machine without colour and at meanDepth 0, 1, 2 | `fastChunk` |
| 14 | Fifteen rules with the test behind each, a reading order with live line numbers, and what's left out | `fetch` of the sources |

## Decisions

1. **Top to bottom is the road's order**, not the code's history: name, field, wrappers, reduction, word, carry, decode. §3 (the word) comes before §4–6 because every later read-out shows words. §12 comes after §11 because a save needs the file.
2. **No 3D.** A field is a function of position, and a slice shows one plainly. The other explainers have cube views; this one would only have repeated the LOD explainer's. It also means the page has no GL to go wrong.
3. **Small real worlds, one per kind that builds in a blink**: four shapes, a kit, a lattice, the caves, clay, a dungeon of four floors and the math world, all 256³ but the lattice (128³) and the city (512³, its smallest). The scatter world (D = 9 at least, a second or two) and the rows (they'd need sol-v4's page sliced) are described in §4's table and not built.
4. **The lab kit uses `colourLevel` 1.** At D = 8 a kit has two levels, so the default (2) is the whole world's gamut and shows no repeats.
5. **§6's ball is baked from the sphere's named field**, so "the baked mean against the named walk" is a fair comparison on one shape. Its skin is "every voxel with an empty face neighbour", the way `file.test.js`'s `bakedStep` makes one.
6. **§6 has a `climb` slider.** A 64³ world is one chunk, so the engine's climb of 6 always finds skin and "the whole skin's mean" never shows. `createBaked` takes `climb` as an option, and at 1 or 2 the ball's middle shows that case.
7. **§8 rebuilds its follower from scratch after each change** (`delta(−1, 0, 0)`). A real one takes only what's new; the page says so. The owner under the pointer is one more `sceneField` over the same list and a block table of the same places, every op's colour replaced by its number + 1, so the owner rule is scene-core's, blocks included.
8. **§9 starts a real worker.** `structuredClone` on the main thread would have shown the same bytes, but "a worker made this word from the name alone" is the claim, so that's what runs.
9. **Every stage starts with something on screen**: a surface voxel's journey, a half-full cell, a surface cell big enough to use the block sums, the trap already run, five ops already made (one wholly into rock, one drop over a block), the blocks over the baked ball.
10. **§7 keeps `editedField` and runs on the one log** (2026-11-28). The edit-saved plan's Q5 kept `editedField` as this page's teaching wrapper. It's the plainest form of the idea, so it stays as the code shown, and the stage runs on what a worker runs. For blocks alone over a named world they're one function, which the stage checks on every click.
11. **§12's option A is the real `sceneField` handed a block table whose `latestIn` asks the cell's centre.** That's what A did, so the picture under "its centre" is A's without keeping A's code.
12. **§12 checks a rule, not a picture.** "A chunk no op painted keeps the bytes the base made" is what lets the cache keep it. The stage expands every chunk with the scene field and with the base's own over the same edited shape, and requires the words to match where the paint index never touched.
13. **The lab chooses the city's slice** (the one with the most standing above the ground), since its middle can be a street.

## Numbers it surfaced

Re-measured 2026-11-28 on the refreshed page, headless Chrome on the Apple GPU, one run (times best of three). The machine wasn't idle (load about 3, system processes, no stray Chrome), so read the times as ratios.

- **A named field costs 11–160 ns a call**: clay 11, kit 11 (the frame cache), lattice 16, blob 24, city 40, gyroid 56, dungeon 60, sphere 86, caves 115, math 116, terrain 157 (five octaves of noise). Over a 64³ block of voxel centres in the middle of each world. The 2026-11-10 figures (clay 13 … terrain 166) are within noise of these.
- **§5's table equals `cellAttr` on all 1,296 cells tried** (11 worlds × lods 1–4 × meanDepth 0–3 × 12 cells). The unweighted mean of the same samples gave a different word on 48 of them: that's what the count weights are for. (On 2026-11-10: 692 cells over eight worlds, 107 different. Different cells and worlds, so the two rates aren't comparable.)
- **§6** wasn't re-run: the ball, the sphere and baked-core haven't changed since. Its numbers stand: 10,524 means equal to the range summed a word at a time; path memo 1.50 children read in rank order, 5.85 shuffled; six bits move no lod-0 word.
- **The trap, with real ids**: root 1151, place red → 1156, break → 1151, place blue → 1156, and the chunk's seven-id stamp is the same at ops 0 and 2. The colour revision goes 1 → 2. (1067 → 1072 on 2026-11-10. The ids moved with the stores, which several commits since have touched; the trap's shape is the same.)
- **A small ball dropped wholly into rock leaves the root unchanged** (2804 → 2804) and is logged, with 4 blocks of paint.
- **Blocks and drops in one world** (§8): inside an 8³ block, the 44 voxels a later torus covered were the torus's and the other 212 the block's.
- **The worker's records and words equalled the page's on all twelve worlds** (the eleven lab worlds and the baked ball), 1,340 to 26,117 words a chunk. A descriptor is 30–123 bytes of JSON; the lattice adds a 12 KB table, the dungeon 4 KB, math 252 B, the baked ball 26.2 KB of words.
- **Files of the ball**: the shape alone 2,924 bytes; named, 2,964; baked, 17,982 at eight bits and 14,619 at six. **Flattened as a save writes it, 14,619: the six-bit file to the byte.**
- **§12, the 128³ ball with six blocks and a torus**: 5 of 5 unpainted chunks keep every word. Saved: 51,565 bytes, a skin of 27,363, flatten 16 ms. Lod 0 of the file is the session's in all 8 chunks (records, and every skin voxel's word); 225 of 371 seam-tail words differ (the fallback); 3,285 of 7,092 lod-1 words differ (a new skin's means). Opened, one 4³ block, saved again: 8 of 8, and every tail and lod-1 word the same.
- **The job with colour at meanDepth 1, against without**: terrain ×1.10, ×2.84, ×3.67 at lods 0, 1, 2; kit ×1.52, ×6.74, ×3.95; city ×2.02, ×4.41, ×4.21. meanDepth 2 at lod 2: ×13.6–17.8. Small worlds on the main thread, so read the shape of it: colour is most of a coarse job.

## What isn't the repo's own code

- `walkTrace` (§5): chunk-core's `meanUnder` with every floor sub-cell kept. Its sums are compared with the real `cellAttr` on every click, and the page shows a ✗ if they ever part. The "unweighted" figure is the page's.
- `bakeBall` (§6, §8, §12): the dense bake, as `bakedStep` does it. The asset pipeline's skin (every voxel a triangle touches, `mesh-asset.mjs`'s `skinOf`) is a superset; the field doesn't care which. It is flatten-core's skin exactly, which is why §11's flattened file equals the baked one.
- §6's "which ancestor did it climb to" is found by asking `field.range` up the levels, and its check sums the range word by word.
- §7's and §12's `rev` and `paint`: the colour revision kept the way stream-core's `setRoot` keeps it (bumped only when an op paints). No streamer runs on the page. §7's `editedField` twin is filled from the one log's ops by hand, as `one-log.test.js`'s is.
- §8's placement rule (centre the child's cube on the click). The viewer's is `dropAt`. The owner probe (decision 7).
- §10's `shadeOf` and fog: a JS copy of the viewer's `shadeOut`. If `GLSL_SHADE` changes, this doesn't follow. The tint's mix is the shader's one line, written again.
- §12's option A (decision 11), and its chunk check (decision 12).
- `showChunk`: which chunk §9 and §10 show (the one holding the surface over the world's middle). The city's slice (decision 13).

## How it was checked

There's no test file, as with the other explainers. Throwaway scripts on `test/browser/harness.js`, headless Chrome at 1280 × 900.

2026-11-28:

- every section scrolled into view, with no exceptions and no console errors; all 65 `.ref`s resolved to a line;
- §7: places at four sizes, a break, an undo and a different place, then four slices with `editedField` against the engine's field, 0 voxels apart of 19,086–19,558 each; the trap's ✓s;
- §8: a block in the air, a drop over it, owners counted over the block's voxels and at level 2; the starting five ops;
- §4: the three new worlds drawn and screenshotted; §9 on all twelve worlds;
- §10: the tint at every chip; §11 run;
- §12: the start, option A at lod 2, lod 3, save, open, a block, save again; the numbers above;
- §13 on terrain, kit and city.

2026-11-10: the same harness, every control driven in every section (the list is in git, 3d9f267's version of this file).

The harness's scroll needs `scroll-behavior: auto` set first: with the page's smooth scrolling, headless Chrome never arrived and only §1 initialised.

**Safari: looked at, 2026-11-28.** The user swept every section of the refreshed page in Safari on the Mac, and it "seemed good at a glance". That covers what was most likely to break there: the module worker (§9) and `CompressionStream` (§11, §12, through vdag-core), both of which the viewer uses too. It was a look, not every control driven, which only the headless runs did. **Firefox: not checked.**
