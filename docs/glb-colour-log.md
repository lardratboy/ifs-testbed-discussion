# Coloured glTF assets: the log

The plan is [glb-colour-plan.md](glb-colour-plan.md); its §3 holds the decisions confirmed at the start (2026-11-08). This log records what each step built, what it measured, and what it changed in the plan.

## 1. Step 1: the bake (2026-11-08)

`node experiments/mesh-vdag.mjs <asset.glb>` now builds the skin and its words beside the shape, in the shape's store, in conservative mode:

- `skinOf` builds the skin, the voxels that get a word.
- `bakeSkin` bakes one word per skin voxel, in rank order.
- `shownOutside` lists the renderer's shown voxels.

All three live in `experiments/mesh-asset.mjs`. The words aren't written to the file yet; that is step 4.

**What it holds to.** The run stops if any of these fails:

- the skin lies inside the shape, by id, at every depth;
- every lod-0 record (fastChunk's records, the renderer's own notion of shown, faces against neighbouring chunks included) lies in the skin, at every depth;
- at D = 8, the skin equals a dense oracle of its own (`skinOracle`, sharing only `triBox` and `keep`);
- at D = 8, every word equals `baker`'s colour at its voxel. The voxels are visited by decoding each rank as a Morton code, not by the walk, so the rank order is checked too.

All held on the pack, the knight and the walker at D = 8, 10 and 12.

### What the plan had wrong: caps

The plan said every voxel that can show is in the skin. With the skin as label-mesh built it (the voxels an asset triangle touches), the pack missed 3 shown voxels of 105,812 at D = 8. The knight and the walker missed none.

The cause is a hole's cap. A cap decides what's inside, but it isn't the asset's surface, so it never makes a voxel.

- **Why the argument fails there.** Take an inside voxel next to an empty one. The surface crosses the segment between their centres. If an asset triangle crosses it, that triangle touches one of the two voxels, and it can't touch the empty one, which would then be filled. So it touches the inside voxel. A cap's crossing, though, can sit in the empty voxel's half of the segment, touching only the empty voxel.
- **The fix.** That half of the segment lies inside the inside voxel's box grown by 0.5. So the skin adds the shape's voxels whose box, grown to half-side 1, touches a cap:

| asset | added by caps, D = 8 | D = 10 | D = 12 |
|---|---:|---:|---:|
| pack (398 cap triangles) | 155 | 3,777 | 75,023 |
| knight (16) | 5 | 7 | 35 |
| walker (0) | 0 | 0 | 0 |

That is 0.1–0.2% of the pack's skin.

**One gap is left:** a closed shell with an alpha-cutout material. Its clear texels make no voxel but still bound the inside. None of these assets has one. The every-record check would catch it as a count.

### The numbers

The pack, the knight and the walker, conservative mode:

| asset | D | skin voxels | of occupied | shown | shown / skin | shape nodes | skin nodes | shape + skin | words raw | words gzip | B a word | bake s |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| pack | 8 | 131,266 | 78.3% | 105,812 | 80.6% | 7,959 | 8,271 | 9,854 | 0.5 MB | 0.1 MB | 1.14 | 2.9 |
| pack | 10 | 2,235,353 | 39.8% | 1,754,311 | 78.5% | 86,841 | 94,262 | 121,806 | 8.5 MB | 1.4 MB | 0.67 | 5.6 |
| pack | 12 | 36,308,923 | 13.1% | 28,419,124 | 78.3% | 720,781 | 774,280 | 1,041,108 | 138.5 MB | 10.7 MB | 0.31 | 16.7 |
| knight | 8 | 229,788 | 14.8% | 133,620 | 58.1% | 10,725 | 13,883 | 21,958 | 0.9 MB | 0.5 MB | 2.18 | 1.6 |
| knight | 10 | 3,718,850 | 4.0% | 2,197,149 | 59.1% | 100,314 | 130,696 | 217,279 | 14.2 MB | 4.7 MB | 1.32 | 3.6 |
| knight | 12 | 59,627,113 | 1.0% | 35,297,803 | 59.2% | 905,073 | 1,080,374 | 1,930,548 | 227.5 MB | 23.9 MB | 0.42 | 22.6 |
| walker | 8 | 132,108 | 17.0% | 75,938 | 57.5% | 6,809 | 8,527 | 13,434 | 0.5 MB | 0.3 MB | 2.16 | 1.4 |
| walker | 10 | 2,133,236 | 4.6% | 1,218,583 | 57.1% | 65,566 | 85,032 | 140,758 | 8.1 MB | 2.8 MB | 1.39 | 2.8 |
| walker | 12 | 34,183,019 | 1.2% | 19,439,573 | 56.9% | 571,789 | 680,670 | 1,214,904 | 130.4 MB | 15.8 MB | 0.49 | 13.8 |

Column notes:

- *Shown* is the lod-0 records of the solid shape.
- Node counts are what the roots reach. *Shape + skin* is both roots in one store: what a baked solid world ships.
- *Words gzip* is the rank-ordered word stream (4 bytes a word, the high byte 0) as one gzip stream.
- For scale, the shape's own file is 476 KB (pack), 677 KB (knight) and 411 KB (walker) at D = 10, and 5.8, 8.0 and 4.9 MB at D = 12.

The run took 0.9 GB (pack) to 1.3 GB (knight) at D = 12.

### Readings

1. **The words cost more than the shape, and the gap closes with depth.** At D = 10 the pack's words gzip to 1.4 MB against a 476 KB shape file; the knight's to 4.7 MB against 677 KB. Per word, gzip falls from 1.1–2.2 bytes at D = 8 to 0.3–0.5 at D = 12. Neighbours in Morton order share a texel more often as voxels shrink. The step-4 file should try a predictor (difference from the previous word, per channel) before gzip, as Q14 expected.

2. **The skin is the right superset, and a surface DAG would save 20–43% of the words.** The shown share is steady across depths: 78–81% of the skin on the pack, 57–59% on the two characters. The characters' skins are thicker than what shows: a conservative surface touches about 1.7 voxels for each one shown. Nothing in the file's shape would change (a bit DAG, words by rank), so a surface DAG stays a later option, as §3 says. It would need a neighbour test over the DAG that doesn't exist yet.

3. **The bake is fast enough for an import tool.** It takes 1.4–5.6 s at D ≤ 10 and 14–23 s at D = 12. The per-voxel `baker` costs 24–72 µs a voxel, which would have been about 45 minutes for the pack at D = 12. The walk's triangle tests per word fall with depth, from 150–590 at D = 8 to 3.5–7 at D = 12, because a voxel's candidate list shrinks to its few neighbouring triangles.

4. **Hollow (`--hollow`, decision 5) ships 26–44% fewer nodes and draws twice the lod-0 quads on the characters.**

| asset, D = 12 | nodes, solid + skin | nodes, hollow | saved | lod-0 quads, solid | hollow |
|---|---:|---:|---:|---:|---:|
| pack | 1,041,108 | 774,280 | 26% | 55.6M | 72.0M (1.30×) |
| knight | 1,930,548 | 1,080,374 | 44% | 59.6M | 119.1M (2.00×) |
| walker | 1,214,904 | 680,670 | 44% | 34.3M | 68.3M (1.99×) |

   - **The extra quads are each shell's inner faces.** They are drawn but hidden behind the outer ones. The characters are thick bodies with a skin about 1.7 voxels deep, so their faces double. The pack is mostly thin pieces and open sheets, where the inside was small to begin with.
   - **Hollow's file alone is a little larger than the solid shape's** (518 KB against 476 KB for the pack at D = 10), because the skin has more nodes than the shape. The saving comes only because a baked solid world must ship both DAGs.
   - **Next to the words, the saving is small.** At the pack's D = 10, the words are 1.4 MB gzipped against about half a megabyte for either DAG.
   - **The far lods aren't measured yet.** The adaptive rule reads counts, and a hollow coarse cell holds fewer voxels. That waits for step 6's screenshots.
   - **My lean:** keep solid as the default and `--hollow` as the option you asked for. Doubling the triangles costs every frame; the node saving is paid once, at load.

5. **The previews barely moved.** The baker's tie rule is now "lowest triangle index", so the walk can be held to it word for word. That changed 10 pixels across the 21 previews of the three assets at D = 8 and 10, each by at most 6 of 255 in one channel. They were exact floating-point ties between neighbouring triangles. Every `.vdag` is byte for byte what it was, and `--hollow`'s previews equal the solid ones byte for byte. Seen from outside, the hollow world shows the same voxels.

### What step 2 takes from this

- **A word is rgb8** (`r | g << 8 | b << 16`, attr-core's field format), so `field(x, y, z)` returns it unchanged. `cellAttr` asks lod 0 at the voxel's centre (`x + 0.5`, …), so the baked field floors its arguments.
- **Rank order is store.child's octant order** (bit 0 x, bit 1 y, bit 2 z), depth first.
- **The all-inside fallback is real at coarse lods only.** At lod 0 every shown voxel has a word, checked at every depth here. A coarse cell can still hold occupied voxels and no skin, a solid world's thick insides at a coarse lod. That needs the fallback.
- **The skin may be the shape itself** (hollow): the core must not assume two different roots.

## 2. Step 2: the baked-field core (2026-11-08)

`baked-core.js` is new and pure. It imports dag-core, and chunk-core for `CHUNK_LEVELS`. `createBaked(store, skin, D, words)` reads step 1's words as a colour field:

- **`field(x, y, z)`** is a voxel's word. A walk down the skin adds the counts of the octants it passes, which gives the voxel's rank, and the word is `words[rank]`. The arguments are floored, since `cellAttr` asks at the voxel's centre.
- **`field.mean(level, x, y, z, out)`** is the exact mean of the cell's skin words, as three floats, not quantized. A cell's skin is one rank range. Its sum comes from a running sum every 64 words (`BLOCK`), plus a scan of at most 63 words at each end.
  - Every sum is of integers, so the mean is the same double a dense brute force gets.
  - At level 0, `mean` is the word itself. So step 3 can ask `mean` at every lod and lod 0's words stay what `field` gives.
- **A cell with no skin** takes the mean of its smallest ancestor that has skin, at most `climb` levels up (6 by default). If there is none, it takes the whole skin's mean.
  - A level-l cell's level-(l + 6) ancestor is its chunk, so the climb never reads outside the cell's own chunk. That keeps stream-core §2c's rule: a word reads only inside its chunk's box.
  - The whole skin's mean is a constant of the world, so it reads no neighbour either.
  - `stats` counts both kinds.
- **The high byte of a word** (the material, E4) is ignored.

Nothing calls it yet. Step 3 adds the hook in `cellAttr` and `fastChunk`.

### What holds it

`test/baked-core.test.js` takes about 25 s.

- **A D = 8 world against a dense oracle that shares nothing with the walk.** The world is a sphere's shell, a solid ball and specks. The test checks every voxel's word and rank, and every cell's mean at every level 0–8, with `===`. That is 19M cells, asked at a corner and at an inner point.
  - The oracle gets its ranks by decoding every Morton index in turn.
  - It gets its sums from a dense pyramid built with shifts.
  - It finds the fallback by climbing the pyramid.
  - Every kind of answer happens: the cell's own skin, a climb, and the world's mean. `stats` agrees with the oracle's tally, and no mean scanned more than 126 words.
- **Smaller worlds at D = 5:** noise, a single voxel, full and empty, each with climb 0, 2 and 6.
- **Range sums** against a brute force on random ranges and at every block edge. Each cell's range must equal [skin voxels before its first Morton index, its own count].
- **A `storeView` of the snapshot** gives the same means as the store. That is the view a chunk worker will hold.
- **Hollow:** with the skin as the shape, `cellAttr`'s present walk with meanDepth ≥ lod is exact, so its words must equal `attrOf8(mean)` on every occupied cell at lods 0–3. No cell of the shape falls back.
- **Solid, through `expandChunk`.** The skin is every shape voxel with an empty face neighbour, plus a few inside ones. At lod 0, every main record gets its own word, and the seam tail (inside voxels) gets the fallback. Some of the tail climbs.
- **What `createBaked` refuses:** a wrong word count, a non-Uint32Array, a root of the wrong level, D > 30. An empty skin answers black.
- **13 mutants made from baked-core.js's text,** in the job-core way. Each must be caught, and each mutant's text must occur exactly once.
  - The mutants: rank off by an octant, a walk into an empty child, the cell not shifted, climb off by one or never, the last block sum missing, a block off, the far end unscanned, floor for ceil, the material byte kept in the word or in blue, the fallback rounded down, the world mean miscounted.
  - Two mutants are left out because they're equivalent: another `BLOCK` (the same sums, only the scan bound moves), and `A >= B` as `A > B` (the middle is empty then).

### What a mean costs, and how often a cell falls back

`mesh-vdag.mjs` now builds the field from the words. At each lod the streamer draws ('any' at lod 0, 'adaptive' above), it asks one `mean` for every record of every chunk, main and seam tail, as step 3's job will. The full tables are in the run's output; the run stops if a lod-0 main record ever falls back. In summary:

| asset, D | block sums | built | means a second | words a mean, lod 0 / 1 / 2 / ≥ 3 | max |
|---|---:|---:|---:|---|---:|
| pack, 10 | 0.8 MiB | 18 ms | 1.6–2.0M | 1.0 / 5.4 / 25 / 62 | 126 |
| pack, 12 | 13.0 MiB | 166 ms | 1.2–1.7M | 1.0 / 5.6 / 25 / 60–62 | 126 |
| knight, 10 | 1.3 MiB | 29 ms | 1.4–1.9M | 1.1 / 6.2 / 24 / 59–62 | 126 |
| knight, 12 | 21.3 MiB | 309 ms | 1.3–1.7M | 1.1 / 6.2 / 24 / 58–61 | 126 |
| walker, 10 | 0.8 MiB | 20 ms | 1.5–1.9M | 1.1 / 6.0 / 24 / 59–62 | 126 |
| walker, 12 | 12.2 MiB | 194 ms | 1.3–1.6M | 1.1 / 6.1 / 24 / 58–61 | 126 |

Fallbacks, at D = 12:

| asset | lod-0 tail that climbs | coarse main records that climb, lod 1 → 4 | took the world's mean |
|---|---:|---|---:|
| pack | 31% (122,864) | 0.6% → 0.9% | 24 tail records, lod 1 |
| knight | 37% (505,118) | 1.7% → 3.2% | 3,041 tail, 8 main |
| walker | 34% (274,794) | 1.0% → 1.8% | 686 tail, 0 main |

At D = 8 and 10 the climb shares are the same or smaller. The world's mean was taken 4 times in all at D ≤ 10 (the walker's D = 10 tail).

### Readings

1. **The plan's block sums were right.** It guessed 0.84 MB for the pack at D = 10, and that is what it is (819 KiB, 0.375 bytes a word), built in 18 ms. At D = 12 it is 12–21 MB, which is beside 130–230 MB of raw words, and those are what step 5 must ship anyway.

2. **A mean costs 0.4–0.8 µs, about one named-field point.** For scale, the kit's named field costs about 0.6 µs a point (job-speed-log), and a coarse word asks up to 8 points at meanDepth 1, and is only exact to lod 1. A baked word is exact at every lod and costs one walk plus at most 126 word reads.
   - Past lod 2 a mean reads about 60 words, the two partial blocks at the ends. The bound holds: the most any mean scanned was 126.
   - A smaller block would cut the scan and multiply the sums: `BLOCK` 16 would read about 15 words a mean for 4× the sums (50–85 MB at D = 12). Step 3 will see whether the scan matters inside a whole job before anything changes.

3. **The fallback is real and is mostly the seam tail.** At lod 0 no shown voxel ever falls back, which is step 1's claim, checked again here at every depth. But 29–37% of the lod-0 tail climbs: those are inside voxels on a chunk face, drawn only when a neighbour chunk is missing or at another lod.
   - Under the adaptive rule, 0.1–3% of coarse main records also climb, a cell of solid inside showing a face because a dropped neighbour counts as empty.
   - So the plan's edge case needs the fallback, and "the parent's skin" is the right shape for it. The climb nearly always finds skin within the chunk: at lod 0 it climbs at most 6 levels, to a 64³ box.

4. **The world's mean is the one compromise.** It is taken where a whole chunk has no skin. At D = 12 that is a 64³ (lod 0) or 128³ (lod 1) box of solid inside: the knight's thick body has 3,041 such tail records and 8 main ones.
   - A tail record only shows while a seam is open, so it is seen for a few frames at most.
   - The 8 main records are cells the adaptive rule exposes, and they get the asset's average colour.
   - The alternative is reading the neighbour chunk's skin, which breaks the stamp rule. With a baked world that is never edited, that would be harmless today. I'd keep the rule, and look at step 6's screenshots for a wrongly coloured speck before changing anything.

### What step 3 takes from this

- `cellAttr` asks `colour.mean(lod, x, y, z, out)` when the field has one, at every lod including 0, and quantizes `out` with `attrOf8`. Every other field keeps the walk unchanged.
- `fastChunk` calls `cellAttr`, so it follows. `test/job-core.test.js` holds it to `expandChunk`, and a baked world should join its corpus.
- `createBaked`'s `counts` option shares the job's counts, since the skin sits in the shape's store.

## 3. Step 3: the job (2026-11-08)

**The hook.** `cellAttr` (chunk-core) checks for `colour.mean`. When the field has one, it asks `mean(lod, x, y, z)` at the cell's corner and quantizes the three floats once with `attrOf8`. Otherwise it walks as before.

- **Every lod asks `mean`, lod 0 included.** At lod 0 that is the voxel's own word, or the fallback unrounded.
  - The fallback used to go through `field()`, which rounds to rgb8 first. Rounding first gave different 6-bit words: the test below caught it the moment the hook was switched off.
  - So the fallback is now quantized once, like every mean (attrs-plan decision 6).
- **`meanDepth` means nothing to a baked field.** Its mean is exact at every lod.
- **Named fields have no `mean`, so they take the old code, untouched.** Only `cellAttr` calls a colour field (checked by grep), and `fastChunk` calls `cellAttr`, so the job follows with no change to job-core.js.
- **The stamp rule still holds.** A mean reads only its cell's skin, or an ancestor within its chunk.

### What holds it

- **`test/baked-worlds.js` is new.** It holds the dense oracle, moved out of baked-core.test.js unchanged, and two worlds:
  - `solidBaked`: six balls, with a skin of every voxel with an empty face neighbour plus 1% of the inside;
  - `shellBaked`: a ball and its shell by `fromField`, at any depth.
- **baked-core.test.js** (still about 25 s, all 13 mutants caught):
  - `expandChunk` with the baked field, every chunk of a D = 8 solid world at lods 0–2 under all five lod rules. Every word, main records and seam tail, must equal `attrOf8` of the oracle's mean. At lod 0 every main record is a skin voxel and none falls back.
  - Every rule exposes some coarse main records with no skin of their own, and they climb within their chunk: at lod 1, 342 under adaptive and 1,798 under volume. The lod-0 tail climbs too (3,254 records).
  - `hollow` now walks a wrapper of the field without its `mean`, so it still holds the walk to the mean and doesn't compare `mean` with itself.
  - D = 7, lods 0–1, the old `solidTail`, is what the mutants run.
- **job-core.test.js:** a baked world carries its field (`w.field`) instead of a descriptor.
  - `fastChunk` is held to `expandChunk` byte for byte on the solid and hollow worlds at D = 8 (every chunk, every rule, one shared cache), and on a D = 20 ball (radius 100, 307,168 skin voxels) from four eyes, 150 to 6,000 voxels off.
  - That cut draws the ball at lods 0, 1, 3, 4 and 5, and its coarse cells climb.
  - A D = 7 solid baked world joins the mutant corpus.
- **Every existing world emits the same bytes:** the whole of `npm test`, attrs, job-core and stream-core included.
- **On the real assets:** `mesh-vdag.mjs`'s `bakedCost` now runs the job itself with the baked field, and every word must equal `attrOf8(mean)`. It held on the pack, the knight and the walker at D = 8, 10 and 12, lods 0–4.

### What colour costs the job

`bakedCost` times `fastChunk` three ways on every chunk at each lod, each with a cache of its own:

- without colour;
- with the testbed rows' named field, about the cheapest there is (`rowColour`: one call at lod 0, up to 8 at meanDepth 1);
- with the baked field.

The machine wasn't idle (load average about 3), so read the ratios, not the milliseconds. At D = 12:

| asset | lod | records | no colour, s | named, s | baked, s | baked / none | baked / named | µs a word, named | baked |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| pack | 0 | 28.8M | 7.3 | 9.3 | 24.6 | 3.36× | 2.66× | 0.07 | 0.60 |
| | 1 | 5.5M | 3.5 | 5.6 | 6.8 | 1.92× | 1.21× | 0.37 | 0.59 |
| | 2 | 1.08M | 0.75 | 1.22 | 1.42 | 1.90× | 1.17× | 0.44 | 0.63 |
| | 4 | 41k | 0.03 | 0.08 | 0.06 | 1.98× | 0.72× | 1.30 | 0.73 |
| knight | 0 | 36.7M | 61.6 | 65.8 | 102.7 | 1.67× | 1.56× | 0.11 | 1.12 |
| | 1 | 9.4M | 19.0 | 23.5 | 27.9 | 1.46× | 1.19× | 0.47 | 0.94 |
| | 2 | 2.37M | 4.0 | 5.2 | 6.3 | 1.57× | 1.20× | 0.51 | 0.95 |
| | 4 | 143k | 0.17 | 0.35 | 0.26 | 1.58× | 0.75× | 1.29 | 0.67 |
| walker | 0 | 20.2M | 31.5 | 33.7 | 51.8 | 1.65× | 1.54× | 0.11 | 1.00 |
| | 1 | 5.2M | 10.4 | 12.6 | 14.8 | 1.43× | 1.17× | 0.44 | 0.84 |
| | 2 | 1.31M | 2.1 | 2.8 | 3.3 | 1.61× | 1.21× | 0.52 | 0.96 |
| | 4 | 78k | 0.08 | 0.19 | 0.14 | 1.78× | 0.75× | 1.37 | 0.78 |

Lod 3 is in the run's output, between lods 2 and 4. D = 10 tells the same story, with the pack's lod 0 at 2.8× the named field.

### Readings

1. **The scan doesn't matter; the walk does.** At coarse lods a baked word costs 0.6–1.0 µs. The named field costs 0.4–1.4 µs at meanDepth 1, so the baked job is 1.0–1.2× the named one at lods 1–3 and cheaper at lod 4 (0.72–0.75×), while being exact where the walk isn't. Step 2 asked whether `BLOCK` = 64's scan of about 60 words would matter inside a job: it doesn't, so `BLOCK` stays.

2. **Lod 0 is where baked colour costs, and lod 0 is most of the records.** A baked lod-0 word costs 0.5–1.1 µs, against 0.07–0.11 µs for the named field's single call. Each word is a walk of D levels from the root, adding up to 7 sibling counts a level. So the lod-0 job with baked colour is 1.7× (the characters) to 3.4× (the pack) the job without.
   - The pack's ratio is the worst because its job without colour is the cheapest: mostly thin pieces, so the shell shortcut does little and colour is most of the job.
   - The **obvious next speed-up** is in baked-core, not the job. Records in a chunk come in Morton order and share every level above the chunk, so `descend` could keep the last walk's path and restart from the deepest level it shares with the new one. That would save D − 6 of the D levels at least: half of them at D = 12.
   - I haven't built it. It changes baked-core's walk, which has 13 mutants and a dense oracle, and nothing waits on it: every lod-0 chunk of a D = 10 asset with baked colour takes 1.2–3.2 s on one thread, before the workers share it, and the streamer asks for only the chunks near the eye. Your call whether it comes before step 4.

3. **No new fallbacks on the real assets.** The job's words are the means step 2 tallied: no lod-0 main record falls back, and the climbs are step 2's.

### What step 4 takes from this

- Nothing in the job depends on where the words came from: `createBaked(store, skin, D, words)` is all it needs. So the `ATTR` section must give back the skin's root in the shape's store (or the skin as the root, hollow) and the words in rank order. The block sums are rebuilt, in 18–309 ms.

## 4. Step 4: the file (2026-11-08)

`vdag-core.js` now writes and reads a baked world's colours, and `mesh-vdag.mjs` writes them: each `.vdag` it makes in conservative mode carries the skin and the words beside the shape. The viewer opens such a file as the shape alone until step 5 ships the words to the chunk workers. The lod-0 rank walk's speed-up (§3, reading 2) waits until after this, as you asked.

### The format

A baked world's colour is `{ kind: 'baked', skin, words }`, the same kind of descriptor the snapshot carries for a named field:

- `skin` is the skin's root, an id in the world's keys. The keys hold the shape's nodes and the skin's. A hollow world's skin is its root.
- `words` is a Uint32Array, one word per skin voxel in rank order, as step 1 bakes them.

In the file it takes three things:

- **DESC** says `desc: { kind: 'baked' }` and `skin: { voxels, nodes }` beside the shape's `voxels` and `nodes`. The print is of the words (below).
- **ATTR**, one per baked world:

  ```
  varint world
  u8 skin encoding = 1, u8 compression, varint n, n bytes: ref(D, skin)
  u8 word encoding = 1, u8 compression, the words (4 bytes each, little-endian)
  ```

- **NODE** is unchanged: the shape's graph, byte for byte what it was without colour.

**The skin goes on from NODE's level tables.** The plan asked whether the skin's graph should share the shape's tables. It should. The skin payload is one more `ref(D, skin)` that continues numbering where NODE's payload ended, so a skin node the shape already has costs a back-reference instead of a body.

- Each ATTR continues from NODE alone and then forgets its own nodes (`graphEncoder(store).aside`, and `graphDecoder`'s on the reading side). So ATTR sections don't depend on each other or on their order. The test moves them about and deletes one of them.
- A hollow world's skin is the shape itself, so the payload is the single byte `01`, "the most recent level-D node".

**The words are written as baked, gzipped.** Step 1 said to try a predictor before the gzip. On the three assets at D = 8 and 10, every alternative landed within 10% of plain gzip, and none won on every asset:

| asset, D | words | gzip | channel deltas | planes | planes of deltas | 3 bytes a word | palette (u16) |
|---|---:|---:|---:|---:|---:|---:|---:|
| pack, 8 | 131,266 | 150 KB | 146 | 169 | **142** | 151 | 154 |
| pack, 10 | 2,235,353 | 1,494 KB | 1,500 | 1,606 | 1,454 | **1,447** | 1,448 |
| knight, 8 | 229,788 | 502 KB | 470 | 468 | **428** | 470 | 514 |
| knight, 10 | 3,718,850 | **4,919 KB** | 5,129 | 6,049 | 5,177 | 5,229 | (73k colours) |
| walker, 8 | 132,108 | 286 KB | 251 | 287 | **240** | 274 | 317 |
| walker, 10 | 2,133,236 | 2,964 KB | **2,744** | 3,817 | 3,052 | 3,143 | (115k colours) |

(KB of gzip output, as zlib makes it; the bold one is smallest. "Channel deltas" is each byte's difference from the word before, mod 256. "Planes" is all the reds, then the greens, the blues, the high bytes. The palette is u16 indices plus the colours, where they fit.)

- Morton order already puts neighbours together, which is what a delta would have given gzip. What's left is the textures' own variation, which no reordering removes.
- So the format takes the simplest. The word encoding byte is there for the day something wins.

**Validation.** The reader trusts nothing in ATTR either:

- The world it names must exist, have only one ATTR, and say `kind: 'baked'` and `skin` in DESC. DESC saying baked with no ATTR is refused too: a file cut at the section boundary.
- The skin must lie inside the shape. This is a `union` on the reading store, checked before the snapshot, because a union that finds new voxels makes nodes.
- Its voxels and nodes must be what DESC says, and the words must be exactly one per skin voxel.
- **The print is of the file's own words**: the word by rank at 256 voxels walked from the skin's root. It's over the skin rather than the shape because most of a thick body's voxels are inside, where there's no word.
  - A named field's print can go stale when the code changes. Nothing in this code can go stale for a baked world, so a mismatch means the skin and the words don't belong together, and the file is refused.
  - The status of a baked world that passes all of this is a new one, `'baked'`.
- Unknown skin or word encodings are refused as "from a newer version", like NODE's.

**Older readers.** The reader on main (before this branch) skips ATTR, can't make `{ kind: 'baked' }`, and reads the world as its shape with status `unknown` and no colour. Checked on the pack and the knight at D = 10 and the walker at D = 8: the same root, voxels and nodes as the shape-only files.

### What holds it

`test/vdag-core.test.js` grew from 23 tests to 30, still about 2 s:

- **An ATTR written by hand.** A D = 3 world whose skin shares one level-2 node with the shape. The section must be the bytes written out in the test: `00 01 00 07 00 81 00 03 02 01 02 01 00` and then the words, where `02` is the back-reference into NODE's table. The ranks are written out by hand too, and the print and the reader's words are held to them.
- **30 random baked worlds, D = 1 to 5.** Some are hollow (the skin is all of the shape), some have an empty skin. Every voxel is checked for shape, skin and word against a dense grid whose ranks come from decoding Morton indices in turn. `createBaked` over the file's view must give the same words (what step 3's job reads). A world read and written again must be the same bytes.
- **Hollow.** The skin is the single byte `01`.
- **Several baked worlds and a lattice in one file.** The ATTRs are reversed, moved in front of NODE, still read. The last ATTR is the same bytes with the first world's colour gone, which shows `aside` forgets. A skin that shares a shape is smaller going on from the tables than alone.
- **The coders.** A second `aside` sees nothing of the first, and a reference into a forgotten node is refused.
- **Every lie**, each refused with its own message:
  - the ATTR missing or doubled;
  - an ATTR for a world without one, or for a world that isn't there;
  - unknown encodings;
  - a word short, or a part of one;
  - the words reversed (the print);
  - a length past the end;
  - DESC's skin counts off by one, `skin` deleted, the kind changed;
  - a skin outside its shape with every count beside it true (the writer doesn't look, the reader does);
  - an ATTR in a bare file.
- **The hostile tests reach ATTR.** The sample file the truncation and damage tests use now ends with a baked world. Every truncation is refused. Each of 1,500 randomly damaged files either throws or reads a world whose skin is inside its shape with a word per skin voxel.
- **The writer refuses** words that aren't a Uint32Array, too few words, and a skin of the wrong level.

Seven mutants of vdag-core.js, made by hand, were each caught:

- either coder not forgetting (three ways);
- the subset check off;
- the rank walk counting its own octant;
- the print check off;
- the word count check off.

They're in the suite now, with fifteen more (§5).

**Nothing else moved:**

- Files with named colour are byte for byte what main's writer makes: a kit, a lattice, clay, and all three in one file.
- All 22 `.vdag` files on disk (`worlds/` and the assets' D = 8 and 10) read the same with both readers.
- `mesh-vdag.mjs --bake=off` writes the walker's old files byte for byte.
- The NODE section of every baked file equals the old shape-only file's, and the previews are unchanged.
- `npm test` passes, all 266 tests, and so does `file.test.js` (the viewer's files through its real buttons, byte for byte).
- The viewer opened the walker's baked D = 8 file through its real file input in headless Chrome. It drew in gamut with no failed jobs and nothing on the console, and the HUD said "baked colour in the file, not drawn yet: shape only".

### What the file costs

`mesh-vdag.mjs` prints a new table, "The file", for every depth it bakes. Solid worlds (shape + skin + words):

| asset | D | file | shape graph | skin graph | skin on its own | saved by the tables | words | B a word | words, share of file |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| pack | 8 | 191 KB | 33 KB | 11 KB | 35 KB | 69% | 147 KB | 1.14 | 77% |
| pack | 10 | 2,162 KB | 476 KB | 226 KB | 517 KB | 56% | 1,459 KB | 0.67 | 68% |
| knight | 8 | 597 KB | 50 KB | 57 KB | 61 KB | 7% | 490 KB | 2.18 | 82% |
| knight | 10 | 6,256 KB | 677 KB | 774 KB | 786 KB | 2% | 4,804 KB | 1.32 | 77% |
| walker | 8 | 342 KB | 30 KB | 33 KB | 36 KB | 8% | 279 KB | 2.16 | 82% |
| walker | 10 | 3,776 KB | 411 KB | 470 KB | 479 KB | 2% | 2,895 KB | 1.39 | 77% |

The pack hollow at D = 10 (`--hollow`): 1,977 KB, of which the shape (= skin) graph is 517 KB, the skin's payload 1 byte and the words 1,459 KB.

### Readings

1. **Colour is most of the file: 68–82% of it.** A coloured asset at D = 10 is 4.5× its shape-only file (the pack) to 9× (the knight). The knight's 6.3 MB is still small next to what it is in memory (3.7M words, 14 MB) and loads in well under a second.

2. **Sharing the tables pays where the skin is the shape.** The pack is mostly thin pieces, so its skin's nodes are largely the shape's own: the tables save 56–69% of the skin's graph. The characters' skins are a shell about 1.7 voxels thick inside a solid body. A node of the shell (shell and air) is rarely a node of the body (solid and air), so the tables save only 2–8%. Either way the skin costs no more than its own graph, so sharing is never a loss.

3. **Hollow is the smaller file**, 1,977 KB against 2,162 KB for the pack at D = 10, because the skin is free. That fits step 1's reading 4. The file is a one-time cost, and the doubled quads of a hollow character are paid every frame, so it doesn't change the lean there (solid by default).

4. **The one lever left is the 6 bits.** The word on screen holds 6 bits a channel (Q13). The file keeps 8, as the plan said, so that the coarse means are exact means of the baked colours. Measured on the D = 10 words, zeroing the low two bits of each channel before gzip:

   | asset, D = 10 | words, 8 bits | 6 bits | smaller by |
   |---|---:|---:|---:|
   | pack | 1,459 KB | 488 KB | 67% |
   | knight | 4,804 KB | 2,803 KB | 42% |
   | walker | 2,895 KB | 1,734 KB | 40% |

   The two low bits are mostly the textures' noise, which is what gzip can't squeeze. Quantizing in the file would also change the coarse words: a mean of 6-bit values, then rounded again, can land a step off the 8-bit mean's. **Your call; I haven't changed it.** If file size matters more than exact coarse means, it would be a new word encoding (2: six bits a channel), and the old files would still read. *(You chose six bits: §5.)*

### What step 5 takes from this

- `readVdag` gives a baked world as `colour: { kind: 'baked', skin, words }` with the skin's nodes in `keys`. The worker (`vdag-worker.js`) now transfers the words' buffer with the keys.
- `buildWorld` in the viewer sets a baked colour to null for now. That line, and the `baked` entry in `colourNote`, are what step 5 replaces: snapshot carries `skin` and `words`, `colourOf` (or the runner) builds `createBaked(view, skin, D, words)` in each worker, and `colourForWorld` opens it in attribute mode.
- The shelf keeps the colour, so exporting a baked world from the viewer already writes its ATTR (the writer gets the same descriptor back).
- `W.nodes` (the store's size) now counts the skin's nodes as well as the shape's on a baked file; the HUD's file line counts voxels, which are the shape's.

## 5. Six bits a channel, and the tests made whole (2026-11-08)

Your two answers to §4:

1. "let's try it with the 6bit channel depth for storage saving";
2. "minds well update our tests to be complete for things we run". I took that to mean every check I had run by hand for §4 becomes a test. Those were:
   - the hand mutants;
   - named files against main's writer;
   - main's reader on a baked file;
   - a baked file through the viewer.

### Six bits: word encoding 2

The descriptor takes `bits: 6` (or 8, the default). In the file each word keeps its four bytes:

- **the channels:** each colour byte holds `to6` of the baked channel, 0–63. That is attr-core's own rounding, `round(v · 63 / 255)`, imported, so the file rounds exactly as the job does;
- **the high byte** (the material, E4) is kept whole.

The reader widens each channel back to `round(q · 255 / 63)` and says `bits: 6`. A channel byte past 63 is damage. Written again at six bits, the widened words give the same bytes, so the viewer's export keeps a six-bit file six-bit. At eight bits they are kept as they are.

**Why lod 0 doesn't move.** A shown voxel's word is `to6` of its own channel. Widening `q` gives a value within 0.5 of `q · 255 / 63`, so `to6` of it is within 0.5 · 63/255 = 0.12 of `q`, and rounds back to `q`. So every lod-0 word the job draws from a six-bit file is the one eight bits gave. (The seam tail's fallback is a mean, so it can move, below.)

**Why a coarse word moves by a step at most.** A widened channel lies within 2.5 of the baked one in 8-bit units: 2.02 from rounding to six bits, plus 0.5 from widening. A mean of them lies within 2.5 of the true mean too. That is 0.62 of a 6-bit step, under one, so the rounded word can move by one step and never two.

**`mesh-vdag.mjs` writes six bits by default**; `--bits=8` keeps the eight. A new check, `bitsCost`, runs the job on every chunk at lods 0–4 twice: with the baked words, and with the words the file gives back, over the same skin. The run stops if a lod-0 shown word differs or a channel moves more than one step. It held on the pack, the knight and the walker at D = 8 and 10.

### What it saves

The same three assets, solid, against §4's eight-bit files:

| asset | D | file, 8 bits | file, 6 bits | words, 8 bits | words, 6 bits | words of the file, now |
|---|---|---:|---:|---:|---:|---:|
| pack | 8 | 191 KB | 101 KB | 147 KB | 57 KB | 57% |
| pack | 10 | 2,162 KB | **1,219 KB** | 1,459 KB | 517 KB | 42% |
| knight | 8 | 597 KB | 368 KB | 490 KB | 262 KB | 71% |
| knight | 10 | 6,256 KB | **4,324 KB** | 4,804 KB | 2,872 KB | 66% |
| walker | 8 | 342 KB | 210 KB | 279 KB | 148 KB | 70% |
| walker | 10 | 3,776 KB | **2,591 KB** | 2,895 KB | 1,709 KB | 66% |

The pack hollow at D = 10 is 1,035 KB (1,977 at eight bits): half shape, half words.

What moves in the job (D = 10; D = 8 is alike):

| asset, D = 10 | lod 0 (all tail) | lod 1 | lod 2 | lod 3 | lod 4 | moved in one channel, lod 1 |
|---|---:|---:|---:|---:|---:|---:|
| pack | 0.08% | 18.0% | 23.5% | 24.7% | 26.2% | 90% |
| knight | 0.32% | 28.2% | 26.0% | 25.9% | 26.1% | 84% |
| walker | 0.31% | 28.5% | 25.2% | 23.4% | 21.5% | 82% |

Each is the share of that lod's records whose word moved. At lod 0 every one is a seam-tail record, a fallback mean; no shown voxel moved, which the run checks.

### Readings

1. **Files are 1.4–1.8× smaller.** The pack at D = 10 is now 2.6× its shape-only file instead of 4.5×, and the knight 6.4× instead of 9×. The words fall by 41–65%. That's close to §4's estimate of 40–67%: the estimate zeroed the low bits, and the file keeps each channel's value in the low six instead, which gzips about the same.

2. **A quarter of coarse words move by one step.** Mostly it's one channel; two or three channels at once is rare. A step is the smallest colour change the screen can show, and the 8-bit mean being right was only ever worth half a step. Whether any of it is visible is for step 6's screenshots. I'd expect not: a coarse cell is already an average of many texels.

3. **Lod 0 is untouched, as the reasoning above says it must be.** The 0.1–0.3% of lod-0 records that moved are all seam tail, inside voxels drawn only while a side is open, whose word is the fallback mean.

### The tests, made whole

**`test/vdag-core.test.js`** has 38 tests and takes about 20 s, most of it the mutants. New:

- **Six bits:**
  - every channel value 0–255 through a file: the 6-bit value is kept, the widened one is `round(q · 255 / 63)`, the high byte is untouched, it reads as `bits: 6`, and it rewrites to the same bytes;
  - the stored bytes against a hand computation;
  - the job on a D = 7 solid baked world at lods 0–3 under the adaptive rule: lod 0's shown words are the same, every coarse channel is within one step, and some do move, so the bound isn't held vacuously;
  - a channel past 63 is refused.
- **The reader and writer before ATTR, frozen** in `test/fixtures/vdag-core-541d9d6.js`. Main's vdag-core.js at 541d9d6, with only its import path changed; don't edit it. Two tests use it:
  - a baked file, at eight bits and at six, opens in it as its shape with no colour and `unknown`, beside a plain world that opens as it always did;
  - files with no baked world are the bytes it writes, and what it writes reads the same in both.
- **Golden bytes.** Eight files, built from dag-core alone with colour fields stubbed, so the bytes depend on the format and nothing else:
  - a named world, a table, a plain one, the three together;
  - a baked world at eight bits and at six, a hollow one, and baked beside named beside hollow.

  What's pinned is a hash of the file with each compressed part unpacked and its compression byte left out. gzip's bytes, and whether gzip won, belong to zlib's version, not to the format. If a pin moves, the format moved.
- **22 mutants of vdag-core.js**, one string each. Each is written to a temp file, and the whole test file runs against it in a child process: `VDAG_CORE` names the mutant, and the child skips the mutant test. So every test above is the oracle. Every mutant must fail it, and a mutant whose text no longer occurs exactly once fails the test.
  - The list: the graph's four refusals; the three ways the coders can fail to forget; each of the reader's checks (node counts, table words, the subset, a missing or doubled ATTR, skin counts, word count, the print, a channel past 63); two print mutants; four six-bit ones.
  - Two of the 22 survived at first, and each showed a missing test:
    - *a reference exactly one past its table*: only references five past were tested. `00 01 01` and `00 03 00 01 01 02` are now in the corrupt-graph test;
    - *node counts unchecked*: the only lie about DESC's counts was the voxels. A node lie and a table-words lie were added.
  - **The trap.** At first every mutant "survived", in 3 s. `node --test` sets `NODE_TEST_CONTEXT` on the files it runs. A child that inherits it reports to a parent runner that isn't listening, and exits 0 whatever failed. The child now runs without it.

**`file.test.js`** (`fileSelftest` step 10, new): a D = 7 ball whose shell is its skin, written with six-bit words beside the same ball with no colour, both dropped on the page.

- The baked one must:
  - say `baked`;
  - keep `bits: 6` and every word on the shelf, but hand no colour to the snapshot;
  - open in gamut, as the plain one does;
  - draw the plain ball's frame byte for byte, raster only and ray only;
  - say in the HUD that its colour isn't drawn yet;
  - export to the same bytes it was opened from.
- It passes. Run against a copy of the page without `buildWorld`'s step-5 line (`STREAM_PAGE`), it fails, so the step bites.
- It stands until step 5, which replaces it with the baked world drawn in its colours.

**What still lives only in a script.** `mesh-vdag.mjs`'s checks on real assets stay in the run: the skin ⊆ shape, every shown voxel in the skin, the D = 8 oracles, read back and rewritten to the same bytes, `bakedCost` and `bitsCost`. The assets are gitignored, so no test can hold them. Every rule those checks rest on has a test of its own on worlds built in the test: the cores, the job, the file.

**Not regenerated:** the `.vdag` files beside the assets in `test-3d-models/` are still the shape-only ones from step 1. The six-bit files above are in the session's scratch folder. Step 6 makes them for real.

## 6. The lod-0 walk, remembered (2026-11-08)

§3's reading 2 found where baked colour cost: a lod-0 word was a walk of all D levels from the root, adding up to 7 sibling counts a level, so the lod-0 job with baked colour was 1.7–3.4× the job without. You asked for the speed-up before step 5, and to do both at once.

**The memo.** `descend` (baked-core.js) keeps the last walk's path: the node at each level from D down to where it stopped, and that node's first rank. The level-k node holding a point depends only on the point's bits k and up. So a new point shares the path down to h + 1, where h is the highest bit in which the two points' coordinates differ (`32 − clz32` of their xor), and the walk starts there instead of at the root.

- **Never below where the last walk stopped.** A walk that met an empty child has no path below it.
- **Mixed levels.** The comparison is made in voxels (`X << level`), since a job asks lod 0 for its words and `mean` asks its own level. A walk that would start below the level asked (the cell's node is on the path already) starts at that level, and forgets what's below.
- **Bits at D and above** are clamped away. The walk never read them, so a point a world's side away is its own wrap, as before. `cellAttr` never asks there.
- Nothing else moved: the block sums, the fallback, the scan.

`stats.steps` counts the children the walks read. In Morton order a skin voxel reads 1.22–1.30 of them at D = 4–8 (the shell's gaps cost a little over 8/7), where it read D before.

### What holds it

`test/baked-core.test.js` (still about 25 s):

- **A new test, `memo`,** asks in every order a memo can trip on, each answer held to the dense oracle with `===`:
  - 20,000 queries in a random order at random levels;
  - 400 short random walks between neighbouring cells, the level changing as they go;
  - a voxel, then every coarser cell holding it, then back down;
  - every skin voxel in Morton order, which must read at most 2 children a voxel (the mean, then the rank, which reads none);
  - the wrap, at 2,000 points.
- **Seven new mutants**, 20 in all, each caught:
  - the walk started a level deeper than shared;
  - past where the last walk stopped;
  - below the level asked;
  - the path's ranks not kept;
  - the last point's z not kept;
  - bits past D read;
  - **the memo off.** It is correct and only slow, so only the Morton sweep's count catches it: 12 children a voxel at D = 6, against the bound of 2.
- The 13 old mutants' text is unchanged, and each is still caught.

### What it saves

`mesh-vdag.mjs` at D = 10 on the three assets, once with main's baked-core.js (a worktree) and once with this one, one after the other. The machine wasn't idle (load average about 4), so read the ratios.

Means a second, step 2's table:

| asset | lod 0 | lod 1 | lod 2 | lod 3 | lod 4 |
|---|---|---|---|---|---|
| pack | 2.64M → **6.40M** | 2.60M → 5.01M | 2.24M → 2.92M | 1.92M → 2.55M | 2.01M → 2.55M |
| knight | 2.43M → **4.99M** | 2.40M → 4.53M | 1.66M → 3.49M | 1.82M → 2.45M | 1.85M → 2.02M |
| walker | 2.28M → **5.22M** | 2.15M → 4.38M | 2.00M → 3.18M | 1.67M → 2.43M | 1.87M → 2.13M |

The lod-0 job, §3's table (ms on one thread, every chunk):

| asset | records | no colour | named | baked, before | baked, now | baked / none, before → now | µs a baked word, before → now |
|---|---:|---:|---:|---:|---:|---|---|
| pack | 1,782,360 | 251 | 388 | 883 | **478** | 3.37× → **1.91×** | 0.35 → 0.13 |
| knight | 2,280,613 | 1,621 | 1,819 | 2,538 | **2,284** | 1.54× → **1.41×** | 0.39 → 0.29 |
| walker | 1,263,964 | 865 | 996 | 1,453 | **1,192** | 1.69× → **1.38×** | 0.47 → 0.26 |

At lod 1 baked / none went 1.78× → 1.32× (pack), 1.31× → 1.18× (knight), 1.35× → 1.13× (walker); at lods 1–4 the baked job is now 0.59–0.93× the named one.

### Readings

1. **The walk was most of a baked word, and the memo halves it or better.** Means at lod 0 run 2.1–2.4× as fast, and a baked lod-0 word costs 0.13–0.29 µs instead of 0.35–0.47. The pack, where colour was most of the job, gains most: its lod-0 job with colour is 1.85× faster.

2. **A baked word still costs 1.5–3× a named one at lod 0** (0.08–0.10 µs). What's left is one word read, the sibling counts at each level walked (up to 7 reads, from counts in a Float64Array), and the seam tail's fallbacks, which scan. The knight gains least: its records come in the order fastChunk lists them (shells of full nodes, not plain Morton order), and its thick body makes more tail.
   - **The next lever, if it's ever needed**, is the sibling sum: a per-node prefix of child counts would make it one read instead of up to seven. It costs 8 numbers a node. I haven't built it, because a coloured asset's lod-0 job is now within 1.4–1.9× of the colourless one.

3. **Nothing else moved.** Every check `mesh-vdag.mjs` runs held: `bakedCost` holds every word of the job to the oracle's mean, and `bitsCost` holds the six-bit file's. The pack's file is the same bytes as main's.

## 7. Step 5: the viewer (2026-11-08)

A baked world opened from a file now draws in its own colours, at every lod, on both paths.

![The pack at D = 10 in the stream viewer, from the file's view, in its own colours (headless Chrome, SwiftShader)](images/glb-colour-pack-d10.png)

### How the words travel

- **The snapshot carries the descriptor as it is**, `{ kind: 'baked', skin, words, bits }`. `buildWorld` no longer nulls it. The keys already hold the skin's nodes, and `worldSnapshot` already counts every id, so the skin's counts are in `snap.counts` too.
- **The pool posts the snapshot to each worker** (structured clone), so each worker gets its own copy of the words, as it does of the keys. The pool keeps the snapshot, so a restarted worker and the main-thread runner get the words the same way. Nothing in `stream-pool.js` or `chunk-worker.js` changed.
- **`createJobRunner` asks `colourOf(desc, { store, counts, D })`.** That's the one line in stream-core.js. A baked field needs the skin's nodes and counts, and the runner's own view has them. stream-core.js still imports nothing of colour: `colourOf` is handed in, as before. Named fields ignore the second argument.
- **`colours.js` resolves `kind: 'baked'`** with `createBaked(world.store, skin, world.D, words, { counts })`. Asked without a world, it throws: a baked field has no name to rebuild from. vdag-core never asks, since it reads baked colour on a branch of its own.
- **The block sums are rebuilt in each worker**, 11–30 ms at D = 10 (§2), once per world.
- **What it costs in memory.** The words are copied once per worker: 14 MB for the knight at D = 10 (3.7M words), so 56 MB across four workers, beside the same number of copies of the keys. A SharedArrayBuffer would make it one copy, but it needs the page served cross-origin isolated (COOP/COEP headers), so I left it.
- `colourForWorld` needed nothing: a world with a colour opens in attribute mode. The HUD says "baked colour from the file".
- **The ray path came for free**, as the plan expected. A page's attribute block is built from the job's words (`expandChunk` with the colour, which asks `mean`). The test below holds the ray frame byte for byte too.

### What holds it

- **Node** (`test/baked-core.test.js`): a solid baked world's snapshot, `structuredClone`d as `postMessage` does, through `createJobRunner` and `colourOf`. Every records job, at lods 0–1, must give the dense oracle's words. Every page job's grid, ids, bits and attribute block must equal both the uncloned snapshot's (the main-thread runner) and a runner handed the field directly. `colourOf` without a world must throw.
- **The browser** (`fileSelftest` step 10, now `bakedStep`):
  - **The twin.** A D = 6 world is one chunk, drawn at lod 0 only, and at lod 0 a baked word is its own voxel's word. So the sphere baked with the named sphere's own colour, at every voxel that can show (in rank order, by a Morton decode in the page), must draw the named sphere's frame byte for byte, raster only and ray only. That holds the rank order, the trip to the workers and both paths' words, against a field that shares nothing with baked-core. Every worker is failed as the baked sphere opens, so it is drawn by restarted workers, which have only what the pool hands them again.
  - **The ball.** At D = 7 its six-bit words draw at lods 0 and 1, so coarse means reach the screen. It opens in attribute mode and draws something other than the plain ball. In gamut it draws the plain ball's frame byte for byte, since the shape is untouched. It exports to the bytes it was opened from.
  - **The main thread.** `file.test.js` runs the step again on a page with `?workers=0`, where the pool's main-thread runner draws it: the same assertions.
  - **Two page mutants**, each caught: the colour nulled as before this step, and the words reversed on their way to the snapshot. Each is a copy of the page beside it (`mutant-<k>.html`, kept out by .gitignore, removed after), in the style of the core mutants: its text must occur exactly once.

### Two traps, both in the old test

1. **`renderPixels` draws in the colour mode it's handed**, 8 (attribute) in `frames()`, whatever the menu says. Step 4's check that "the baked world draws in gamut" was really a check that the plain and baked balls drew alike in attribute mode with no words. It was true, and it said less than it seemed to. `frames(mode)` now takes the mode, and the gamut comparison draws in gamut.
2. **The selftest's frames never run `move()`**, which is where `view.clear` follows the eye. So the near plane (half the clearance, at most 64) came from whatever the clearance was when the loop last ran, not from the eye in front of the new world. The D = 6 twin's eye is 25 voxels from the sphere (stream-core's `clearance`, checked in Node), and the near plane cut the sphere down to a few pixels. Step 4's ball drew as a ring, its front cut away. Both frames in each pair agreed byte for byte, because both were cut the same way. Each world opened in step 10 now sets `view.clear = clearance()`, as other selftests do when they move the eye, and the twin covers 79% of its frame. The other steps' code didn't change.

### What isn't done

- **Step 6**: the pack, the knight and the walker at D = 10 in the viewer, screenshots, and the real-GPU frame on your machine. The `.vdag` files beside the assets in `test-3d-models/` are still step 1's shape-only files. The picture above is the pack's six-bit file from this section's bench run, written to the session's scratch folder.
- **A baked world can't be edited**, and nothing lets it be: editing is for worlds with a real store (clay), and a file's world is a view. If that changes (realtimecsg §11.8 step 9), know that `editedField(base, table)` wraps a field without its `mean`. An edited baked world would fall back to `cellAttr`'s walk, which samples the field at points that have no word.
