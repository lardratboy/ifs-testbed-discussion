# Step 6 log: attributes

What happened, in order. The plan is [attrs-plan.md](attrs-plan.md), and the readings are in [attrs-findings.md](attrs-findings.md).

## 1. The decisions going in

On 2026-10-10 you settled Q13 in three answers: a 32-bit word (18 bits of RGB, 14 reserved), layout A (colour in the high 6 bits of each colour byte), only shown voxels stored. Then "coarser mean of children sounds good to me. and let's do some attributes". Branch `feature/attributes` from main 91fa6ee.

The one thing nobody had said was where colours come from. Nothing here stores colours: shapes are fields and rows are automata. You had already said the real content will probably be custom fields, so a colour field per world became the source (plan decision 1). Everything after the job (word, buffers, textures) is what stored colours would use too.

## 2. The word, the fields, and the coarse mean

- `attr-core.js` is the layout, with no imports.
- Every shape got a `colour(x, y, z)` beside `inside` and `f`. The rows share one field in `colours.js`: a palette along a diagonal, with a ±12% brightness jitter per 4³ block of voxels. A smooth field averages to nearly what any sample gives; the jitter averages out from lod 2 up, so a wrong mean shows.
- `expandChunk` takes `colour` and `meanDepth`. Each visited cell now keeps its DAG node (`ids`), and `cellAttr` walks under it.

The oracle in `test/attrs.test.js` is written from the definition: raster-order scan, group by sub-cell with shifts, its own quantizer. Its sums are of integers (counts times 8-bit channels), so the two sides must agree word for word. They did on the first run, which is when a test needs mutating. Four planted bugs were all caught:

| mutation | failing tests |
|---|---|
| unweighted mean (every child counts 1) | 1 |
| floor one level too deep | 1 |
| sample at the corner, not the centre | 1 |
| G and B shifts swapped | 2 |

The test also uses a per-voxel checker colour. It is the worst case for a sampled mean: every 2³ block averages to the midpoint, and no sample lands there.

## 3. What the mean costs, measured early

Before choosing a default I timed jobs per meanDepth (this was the throwaway script that became `experiments/attrs.mjs`). At lod 3 the exact mean is 512 field evaluations per cell:

| world, lod 3 | no colour | m0 | m1 | m2 | m3 (exact) |
|---|---|---|---|---|---|
| graph row L=6 | 21 ms | 30 | 47 | 198 | 1,255 |
| terrain D=10 | 10 ms | 13 | 19 | 73 | 474 |

So the default is meanDepth 1. The accuracy table in the results says what that buys.

## 4. The simulated flights got 3.4× slower

`test/stream-core.test.js` went from ~25 s to 84 s once every simulated job carried words. Most of it was the rows' colour: three cosines a voxel, about 100 ns. A 1,024-entry palette table took most of that away. Content cost isn't the engine's problem, but the tests pay it on every run.

## 5. The GPU decode

chunk-viewer's transform-feedback probe now reads every word through `GLSL_ATTR` too. The synthetic chunk gives all 2^18 colours once, through an odd-multiplier bijection on the low 18 bits. My first version took the *high* 18 bits of the product, which isn't a bijection; I caught it reading the code before it ran. Junk goes in the reserved bits, to check readers ignore them.

Result: 101 cases, 3.94M records, 0 mismatches. With blue's mask planted as `& 31u`: 1.84M mismatches.

## 6. Ray pages

- **The shown mask belongs to the page.** Bricks are shared by (node, lod), but whether a cell shows depends on its neighbours. So each page carries runs (16 mask words, then the words), and a second page texture points each grid entry at its run in the heap.
- **The test needed a buried full chunk and had none.** The first run of the page test failed only its coverage assertion: none of the four coloured worlds at D = 8 has a completely full chunk with six full neighbours. The holed solid has eight, so it borrowed the rows' colour and joined the test.
- **Plan decision 8 holds on the CPU.** From an eye in empty space, through a complete all-ray cover, every one of more than 1,500 traced hits landed on a shown cell (a record or the seam tail) and read that cell's word.
- Mutations: the rank skipping the first mask word, and the tail left unsorted, each failed 2 tests.

## 7. Raster against ray, on words

The first comparison took every pixel where both paths hit at the same distance (within 1%) and compared the words there. On the porous seed row, 433 of 18,048 (2.4%) differed.

Not a bug: two neighbouring cells meeting under a pixel centre are at the same distance, and the row's colour jitters per 4³ block. The comparison now finds each path's cell (the raster's from the record that drew the pixel, the ray's by tracing on the CPU) and compares words only on the same cell. Result: 37K same-cell pixels over three worlds, 0 differing, 0 ray hits without a word.

## 8. "Without a word" on the hybrid terrain

The attribute probe on the terrain (raster below lod 1, ray above) reported 4,112 of 4,780 hits without a word. That probe traces from the eye and sees ray pages only, so a ray passes straight through the raster chunks near the eye and hits buried cells of the ray pages behind them. On screen the raster's depth hides those. The probe still compares the GPU's lookup with the CPU's at each of those cells (both say "none"), so it tests what it should; the comments say so.

## 9. The full-chunk page shortcut, and colour

Step 5's page job returns a completely full chunk without a walk. A coloured page also needs its shown cells, and a full chunk next to a non-full one has some. So the shortcut survives only when all six neighbours are full too (the records job's buried-chunk test). Otherwise the page job expands. That's why the terrain's page job goes from 0.01 ms to 17 ms at lod 0 in the quick run: the sampled chunks are full, at the world's walls.

## 10. When the heap is full

The heap is one R32UI texture, 4,096 × up to 4,096 words (64 MB). The densest porous row traced from lod 0 needs about 16M words, all of it. A page that doesn't fit goes in without words: its grid entries stay `ATTR_NONE`, it draws grey, and the HUD counts it. The cache budget (256 MB) is larger than the heap, so the heap can fill first. That is graceful, but a real engine would want the streamer to budget heap words as well.
