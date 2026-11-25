# More bricks: Astra's 4³ colour bricks, read against what we have (2026-11-25)

*You asked whether anything in OpenAI Astra 6.2's two papers is worth pursuing. `bricks.md` is a C++ sampler that stores a four-byte field in 4³ bricks. `proposal.md` proposes adding it to `.vdag` as a colour field kind, `brick4`, with a section, `CBRK`. Their code lives in an `updated-cpp/` workspace that isn't in this repo, so I couldn't run it. Instead I wrote [experiments/morebricks-sketch.mjs](../experiments/morebricks-sketch.mjs) (~35 s for twelve files). It applies their encoder to our own baked files and counts the bytes exactly. On the arena, its mode counts are the paper's to the brick (85,131 palette, 17,546 axis), so the two encoders agree.*

## The short version

- **The idea worth taking is the per-block encoding.** Each block of 64 words is stored as a constant, a palette, per-channel ranges, or raw, whichever is smallest.
- **The layout around it isn't worth taking.** The paper puts one directory word on every 4³ cube of a rectangular box. On the arena that works, because the box is mostly solid. On an imported asset the box is mostly air, and the directory costs more than the colour: **1.8× to 12.7× today's memory** (§2).
- **The same modes on our rank blocks win on every file I tried.** That means 64 words at a time in the order baked-core already keeps them, indexed by the block sums it already has. The result is **0.15 to 0.59 of today's memory**, below the bricks even on the arenas.
  - Nothing changes in the file.
  - Exact coarse means stay as they are.
  - The path memo stays as it is.
  - This is densecolor.md's lever 1 ("pack", §8 and §11 step 1), which you haven't answered yet. Astra's paper adds the range and constant modes to it.
- **The speed figures measure work our engine doesn't do.**
  - The renderer never samples colour per frame: colour goes into records when a chunk job is built.
  - Jobs read colour in Morton order, which the path memo makes about one child a voxel.
  - Nothing filters colour trilinearly.
  - The paper's random point lookups (62–86 ns native) and trilinear samples (300 ns) aren't on our path.
- **Coarse lods would get worse.** The proposal says itself that `brick4` has no exact mean, so a coarse cell averages the zero background in. Baked skins give exact skin means today (glb-colour-plan), and the lod-acne work was about exactly this kind of loss.
- **My recommendation:** decline the `CBRK` proposal for now. If memory per worker matters to you, pack baked words in rank blocks with these four modes, gated on the dense oracle and job time (§6).

## 1. What the two papers say

**bricks.md (the sampler).**

- A rectangular grid of RGBA8 words is cut into 4³ bricks. A dense x-major directory holds one word a brick: 3 bits of mode and a 29-bit payload offset.
- Each brick is stored in the smallest of five modes:
  - **constant**: 4 bytes;
  - **palette**: 4 + 4K + 8w, for K distinct words at w bits each;
  - **axis**: 20 bytes, where each channel is a function of one local axis;
  - **range**: 8 + 8B, where each channel's minimum plus a residual of its own width totals B bits;
  - **raw**: 256 bytes.
- A sample decodes one word from its coordinates. A trilinear sample decodes eight.
- On the destroy arena: **12.36 MiB** against 256 MiB dense and 20.76 MiB for the native baked VDAG. Trilinear near colour costs about what a dense texture does.
- On a velocity and density field, bricks halve memory but double trilinear time.

**proposal.md (the format).** An opt-in `brick4` colour field and a `CBRK` section in version 1 of the container. The section has a world index, an encoding, gzip or stored bytes, a payload word count and a CRC-32, then the directory and payload. Around that it specifies:

- golden bytes;
- validation rules;
- how a sample maps to world coordinates;
- coarse lods, by sampling sub-cells;
- an adoption order.

It's careful work: the validation list and the golden section are what our own format rules ask for (CLAUDE.md: a file is outside input).

## 2. The measurement

For each baked world, the sketch counts three ways to hold the same words in memory:

- **today**: baked-core's words, 4 bytes each, plus block sums (three float64 every 64 words), 4.375 bytes a word;
- **bricks**: bricks.md's layout over the skin's bounding box, rounded out to multiples of 4 so a brick is one level-2 cell of the DAG. A non-skin voxel inside a brick is transparent black, as the paper's arena is. Each brick takes the smallest mode, plus its directory word;
- **rank blocks**: today's words cut every 64 by rank. Each block takes the smallest of constant, palette, range and raw (axis needs a cube, and a rank block isn't one), plus a 4-byte offset. The block sums stay, for exact means.

MiB throughout:

| world | D | skin words | box (voxels) | today | words gzipped (≈ the file's ATTR) | bricks | rank blocks | bricks ÷ today | blocks ÷ today |
|---|---:|---:|---|---:|---:|---:|---:|---:|---:|
| interesting-arena-layout | 9 | 4,350,706 | 512 × 132 × 512 | 18.15 | 1.81 | 8.48 | **6.34** | 0.47 | **0.35** |
| arena-512-seed37882 | 9 | 7,698,254 | 512 × 140 × 512 | 32.12 | 3.71 | 10.26 | **10.07** | 0.32 | **0.31** |
| arena-384-seed1 | 9 | 1,096,208 | 384 × 116 × 384 | 4.57 | 0.50 | 3.29 | **1.66** | 0.72 | **0.36** |
| knight | 8 | 229,788 | 136 × 240 × 232 | 0.96 | 0.25 | 1.72 | **0.57** | 1.79 | **0.59** |
| knight | 10 | 3,718,850 | 536 × 944 × 920 | 15.52 | 2.79 | 64.89 | **6.54** | 4.18 | **0.42** |
| 2B android warrior | 10 | 1,536,450 | 592 × 944 × 368 | 6.41 | 1.62 | 30.20 | **3.66** | 4.71 | **0.57** |
| textured pumpkin | 8 | 255,012 | 240 × 232 × 240 | 1.06 | 0.27 | 2.46 | **0.54** | 2.32 | **0.51** |
| upholstered armchair | 10 | 4,164,456 | 736 × 944 × 688 | 17.38 | 2.56 | 66.82 | **6.42** | 3.85 | **0.37** |
| baseball, 2M-point cloud | 10 | 2,244,206 | 944³ | 9.36 | 3.19 | 119.00 | **5.35** | 12.71 | **0.57** |
| Utah teapot, vdb native | 10 | 1,024,970 | 976 × 460 × 616 | 4.28 | 0.42 | 37.18 | **1.37** | 8.69 | **0.32** |
| monsters pack | 10 | 772,242 | 592 × 192 × 944 | 3.22 | 0.05 | 13.53 | **0.47** | 4.20 | **0.15** |

Which modes were picked:

| world | bricks | rank blocks of 64 |
|---|---|---|
| interesting arena | 540,672 bricks, 103,271 of them holding skin: 437,995 constant (437,401 of them air), 85,131 palette, 17,546 axis | 67,145 palette, 816 range, 19 constant |
| knight, D = 10 | 7,273,520 bricks, 229,843 of them holding skin: 7,050,771 constant, 222,319 palette, 430 range | 48,167 palette, 8,260 range, 1,680 constant, 1 raw |
| 2B, D = 10 | 3,213,376 bricks: 3,120,761 constant, 92,552 palette | 15,553 palette, 8,454 range |
| baseball cloud | 13,144,256 bricks: 12,299,651 constant, 844,605 palette | 32,548 range, 2,518 palette |
| armchair | 7,468,928 bricks: 7,221,409 constant, 247,519 palette | 65,058 palette, 12 constant |

**The check against the paper.** Over the paper's full 512 × 256 × 512 extent, the arena has 1,048,576 bricks rather than the skin box's 540,672. The extra 507,904 are air bricks at 8 bytes each (a directory word and a constant), 3.88 MiB, which brings the total to **12.36 MiB**, the paper's figure. The mode counts are the paper's exactly. The difference between the two boxes is a first sign that the directory, not the colour, is what scales.

## 3. Readings

1. **The arena result is real, but it's a property of the arena.**
   - destroy/'s save makes **every solid voxel skin** (file-core.js: "an arena's inside is played"), so today's words are 4.35M where an asset would have only its surface. That's why the baked VDAG looked heavy in the paper.
   - The arena's box is a dense slab of content on bedrock.
   - Its colours come in flat patches: the specimens, the plane and the math shapes take a handful of colours each.
   - All three favour bricks. Even so, rank blocks hold the same words in 6.34 MiB against the bricks' 8.48, or 12.36 over the paper's extent.

2. **On imported assets, the directory is the cost.**
   - The D = 10 knight's colour is 3.7M words, but its box is 7.27M bricks, 97% of them air. The directory alone is 27.7 MiB, before any payload.
   - The point cloud is worse: 944³ for a shell of 2.2M points.
   - The paper names this limit itself ("a field with a vast empty bounding box can favour a sparse directory or hierarchical tiles"). **The DAG is that sparse directory**: rank by Morton order is how baked-core already finds a voxel's word without a box.
   - Bricks scale with the box's volume, words with the skin's area, and our files are D = 8 to 10 at the low end.

3. **The modes are what's good, and they work on rank blocks.**
   - Cut by rank, today's words pack to 0.15–0.59 of their memory on every file I tried, the block sums included.
   - Palettes do most of it. A rank block of 64 spans a few neighbouring voxels on the surface, and their colours repeat.
   - Range matters on textured assets and clouds: 8,260 of the D = 10 knight's 58,108 blocks and 32,548 of the baseball's 35,066.
   - Constant mode catches flat-coloured parts, such as the monsters pack's 6,361 of 12,067 blocks.
   - densecolor.md §3 measured palette-only packing at 1.99 bytes a word on the D = 8 knight's skin. Here the D = 8 knight is 0.57 MiB with the block sums, about 2.6 bytes a word, or about 2.2 without them. That's in line once the paper's 4-byte palette entries are counted against densecolor's 3.

4. **The speed figures don't carry over.**
   - Colour reaches the screen through records. A chunk job reads each skin voxel's word once, in Morton order, where baked-core's path memo reads at most 2 children a voxel (baked-core.test holds it). Coarse cells read block sums, at most 126 words.
   - The ray path reads words from the attribute blocks the job made.
   - No pass samples a colour field by coordinates, and nothing filters colour trilinearly.
   - So "7 ns against 62 ns a point" and "48 ns against 320 ns a trilinear sample" compare something we never do.
   - What packing would cost us is decode time inside a job, which densecolor's X4 asks about and nobody has measured.

5. **Coarse lods would lose their exact colour.**
   - The proposal has no `mean` for `brick4`. It samples sub-cell centres and weights them by geometry, and says "interior subcells can sample the zero background".
   - Baked skins give the exact mean of what can show, at every lod (glb-colour-plan's decision; baked-core's `mean`).
   - A brick field could get a mean only through a pyramid of sums per level, rebuilding what the block sums give rank blocks for free.

6. **Where memory actually bites.**
   - Each worker gets its own clone of the words (densecolor §8). The D = 10 knight is 15.5 MiB a copy, about 78 MiB across four workers and the main thread. Packed, that's about 33 MiB.
   - A universe or a shelf holding several D = 10 assets multiplies that.
   - The file doesn't change: gzip already beats every in-memory layout here (the "words gzipped" column), and ATTR stays as it is.

## 4. Vector fields (your open question in vdb/README.md)

The paper's velocity case speaks to the question you raised:

- **Offset storage.** It interpolates componentwise in byte units and leaves scale and bias to the application. That's the offset-binary storage I suggested (c + 32 at six bits), so the two agree.
- **Range mode suits vectors.** Velocity components change slowly, so narrow ranges halved memory. Six-bit words make ranges narrower still.
- **Dense bricks fit a vdb grid better, but not by enough.** A field to drive actors or debris needs values through a volume, and a vdb grid's box is mostly active. But a grid's active voxels are already a shape (vdb-convert's `active` rule), and words by rank over that shape, packed, cost the same without a box.
- **Random access is affordable.** A rank walk per sample (the paper's ~60–90 ns native, 8 taps for trilinear) for 1,000 actors at 60 Hz is about 0.3 ms a tick. That's acceptable, and actors tick on the main thread at that rate today.
- **Revisit only for something like a fluid solver** sampling millions of cells a frame, where O(1) addressing would matter.

So bricks don't change the answer I gave. If a vector field should drive things, the first need is values off the skin, which is densecolor's inside question; the store comes second.

## 5. The proposal: not now

- **The directory scales with the box.** That's 1.8–12.7× today's memory on imported assets (§2). A format feature that's only good for slab-like worlds would be an export trap: the proposal itself says authors should see the encoded size before choosing it.
- **No exact coarse mean** (reading 5).
- **No consumer for its strengths.** Random point access and trilinear filtering aren't on our path (reading 4).
- **A third colour kind is format surface.** CLAUDE.md's rule is that files outlive code. A new section needs readers in JS and C++, fixtures, golden hashes, mutants, and support from the worker, the main-thread fallback and the pool, all forever. Rank-block packing buys the memory with none of that, because it's in-memory only.

Worth keeping from it, if we ever add a section:

- the validation list (spans against the next offset, reserved bits, palette indices in range, widths ≤ 8, limits enforced while inflating);
- golden section bytes with a CRC;
- the "64 codes of width w are exactly 2w words" layout, with a guard word for straddling reads.

## 6. What I'd pursue: pack baked words by rank

This is densecolor.md §11's step 1, made concrete by the paper's modes:

- **The store.**
  - baked-core keeps the words as blocks of 64 in rank order, each block constant, palette (K ≤ 64, w bits), range (per-channel minimum and widths) or raw.
  - An offset table holds one word a block, and the block sums stay as they are.
  - The file stays as it is: packing happens when the field is built, in every worker.
- **The read.** `field(x, y, z)` does the rank walk as now, then decodes one word from its block. Jobs read in Morton order, so the decoder can unpack a whole block once into a 64-word scratch and keep it while the rank stays inside, as the path memo keeps a path.
- **Expected.** 2–6× less memory a copy on the files above (0.15–0.59), in every worker.
- **Gates.**
  - Every word and every mean `===` today's on baked-core.test's dense oracle.
  - Mutants of the decoder (a palette width, a range residual, a block boundary, the scratch kept across a block).
  - Job time at lods 0–4 on the knight, the pack and a cloud no worse than about 10% (densecolor's X4), measured on an idle machine.
- **Not needed:** any change to vdag-core, stream-core, the pool, or the C++ PoC, unless we want its baked words packed too.

## 7. Questions for you

1. **Is memory per worker worth this now?** The D = 10 knight goes from about 78 MiB across five copies to about 33. If you plan scenes of several D = 10 assets, I'd do it; if not, it can wait with densecolor's other steps.
2. **The vector field's purpose** (still open from vdb/README.md): to look at, or to drive actors and debris? Bricks don't change what that needs.
3. **Do you want a reply written for Astra's proposal** (declined, with these numbers), or is this note enough?

## How far to trust this

| | |
|---|---|
| **Exact, repeatable** | every byte count and mode count (`node experiments/morebricks-sketch.mjs <files>`), the payload sizes being bricks.md's table |
| **Cross-checked** | the arena's mode counts and its 12.36 MiB over the paper's extent equal the paper's |
| **Choices of mine** | bricks over the skin's box rounded to 4 (the paper's arena box was larger, so I favoured the bricks); non-skin voxels as 0, as the paper does; the high byte ignored, as baked-core ignores it |
| **Not measured** | any timing: decode in a job, the paper's C++ (its workspace isn't here), the actor-tick estimate in §4 (arithmetic from the paper's numbers) |
| **Files** | eleven baked worlds from your downloads and `worlds/scene/`. No file's content leaves the machine. The sketch only reads them |
