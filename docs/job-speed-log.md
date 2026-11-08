# The job, faster: computedags step 1

*2026-11-07. Step 1 of [computedags.md §9](computedags.md#9-a-strawman-order): "CPU quick wins: solid-brick skip, boundary walk, memoized kept masks. They help everyone, so the GPU's real margin gets measured against a faster JS." Built on branch `feature/cpu-quick-wins`.*

## What changed

- **[job-core.js](../job-core.js)** (new, pure, imports dag-core and chunk-core): `fastChunk`, the chunk job, giving the same bytes as `expandChunk(…, { seams: true })`, and `createJobCache`, the per-runner mask cache.
- **[stream-core.js](../stream-core.js)**: `createJobRunner` runs records jobs through `fastChunk` with one cache for the snapshot's life (`run.cache`). Page jobs still use `expandChunk`, because they need every kept cell, and the shells skip exactly those. The buried-chunk shortcut stays in front of both.
- **`expandChunk` is untouched.** CLAUDE.md keeps shortcuts out of it so the dense oracles in `chunk-core.test.js` and `attrs.test.js` keep holding the plain walk. The fast job is a twin held to it, as `classifyCPU` is held to `classify`.
- **[test/job-core.test.js](../test/job-core.test.js)** (~2.5 min) and **[experiments/job-speed.mjs](../experiments/job-speed.mjs)** (the bench).

## 1. Three shortcuts, each exact

computedags §1 found terrain and caves spending their jobs inside rock: a hills chunk walks 262,144 occupied cells to show 4,197. The reference visits every occupied cell four times over: it lists the cell, marks the grid, tests six neighbours, and asks for the seam tail. It also sorts each brick under the adaptive rule again on every occurrence.

**Full nodes list only their shell.** A completely full node of side s ≥ 4 cells has (s − 2)³ interior cells. Each one's six neighbours lie inside the node, so it shows no face. None of them is on the chunk's boundary either: a node inside the chunk that reaches a chunk face does so with its own face. So none can join the seam tail. The walk fills the node's block of the occupancy grid with one `fill` per row, lists the cells on its six faces in Morton order, and adds the interior to `occupied` as a number. In an apron slab, a full node fills its share of the slab and stops.

*Why side ≥ 4:* at side 2, every cell is on the shell.

*Why that's still a full walk of the shell:* a face cell of a full node is buried whenever the node next door is occupied too, and two full nodes side by side list their shared faces for nothing. A walk that knew the neighbour would skip those as well. That is the "boundary walk" proper. The shells already take hills from 100% of occupied cells to 18% and flat ground to 9% (§2), so the rest wasn't worth the complexity yet.

**A per-brick rule's choice is computed once per node.** CLAUDE.md's lod-rule rule says a brick's cells are a function of its DAG node and lod, which is what brick dedup on the ray path rests on. So `fastChunk` keeps a 512-bit mask (64 bytes) per (rule, lod, brick node) of the cells the rule keeps. Every later occurrence walks the brick guided by the mask, skipping any subtree whose Morton range has no kept bit: no listing, no sort. A mask is made by the reference's own listing and sort, kept to the letter, so it picks exactly the cells `brick()` would.

- A brick that keeps every occupied cell stores `'all'` and walks plainly, with the full-node skip inside it.
- A full brick keeps every cell under every rule we draw with. `fastChunk` asks `keepCount` once per job rather than assume it, so a rule that dropped cells from a full brick (opacity with depth 0, say) would still be right, only slower.
- The cache lives as long as the runner. Ids are append-only and a node never changes, so a mask stays right across edits: an edit makes new ids, it never rewrites one. It's capped at 65,536 masks, about 10 MB, and clears when full.

**The seam test asks each coarse neighbour once, from near by.** A buried boundary cell joins the tail if a coarser neighbour across one of its boundary faces isn't full. The reference walks from the root for each such face (D − lod − 1 child reads, 11 at D = 12) for up to 24K cells, and 2 × 2 boundary cells share each coarse neighbour. `fastChunk` caches every answer for the job in a 34³ table and starts the walk at the neighbouring chunk's node: 5 reads.

**What isn't reproduced:** `keptVoxels`. It's a float64 sum, and adding an interior as one number changes the order of the additions, so past lod 12 it can round differently. The runner never returned it. Also not reproduced: `cells` (for pages), `border: 'closed'` and `rayDepth`, which only experiments use.

## 2. What it buys

`node experiments/job-speed.mjs`: computedags §1's five views and flat ground at D = 20, the cut at rest with `detail: 2`, up to 144 leaves per view. Each job runs 5 times for its median, then the table takes the median over leaves. Every timed job is checked equal to the reference. "Cold" means a fresh mask cache per job. "Warm" means the cache after one pass over the view, which is what a runner has after its first minute in a world. One thread, M2 Max, Node.

**Read the times as rough:** the load average was about 6 throughout (XProtect scans plus my own test runs). Reference and fast run interleaved on each chunk, so the ratios are steadier than the milliseconds.

No poses, no colour (computedags §1's job):

| world | leaves timed | reference ms, med / p95 | fast, cold | fast, warm | speed-up, median (warm) | sum ref / sum warm | cells listed / occupied |
| --- | --- | --- | --- | --- | --- | --- | --- |
| hills D=12 | 144 of 144 | 15.2 / 18.5 | 2.8 / 5.6 | 1.6 / 2.3 | 10.9× | 7.9× | 18% |
| gyroid D=11 | 102 of 1018 | 11.7 / 14.7 | 10.9 / 13.1 | 2.4 / 4.0 | 5.0× | 4.2× | 70% |
| kit D=14 | 107 of 427 | 7.6 / 12.8 | 4.3 / 8.2 | 1.6 / 2.4 | 5.1× | 5.0× | 90% |
| kit D=16 | 98 of 682 | 7.7 / 12.5 | 4.4 / 8.0 | 1.3 / 2.4 | 5.9× | 5.9× | 94% |
| caves D=12 | 110 of 439 | 19.6 / 28.1 | 11.0 / 20.7 | 4.3 / 7.5 | 4.5× | 4.5× | 48% |
| flat ground D=20 | 102 of 1019 | 19.6 / 21.9 | 1.6 / 1.7 | 1.6 / 1.7 | 12.1× | 12.1× | 9% |

With poses and colour (the runner's real job):

| world | leaves timed | reference ms, med / p95 | fast, cold | fast, warm | speed-up, median (warm) | sum ref / sum warm | cells listed / occupied |
| --- | --- | --- | --- | --- | --- | --- | --- |
| hills D=12 | 144 of 144 | 19.3 / 26.4 | 7.2 / 11.3 | 4.4 / 11.2 | 2.7× | 3.7× | 18% |
| gyroid D=11 | 102 of 1018 | 18.4 / 20.0 | 15.8 / 19.8 | 7.1 / 9.9 | 2.4× | 2.3× | 70% |
| kit D=14 | 107 of 427 | 19.2 / 39.2 | 17.4 / 35.1 | 13.2 / 29.6 | 1.5× | 1.4× | 90% |
| kit D=16 | 98 of 682 | 22.3 / 52.4 | 18.7 / 38.8 | 15.0 / 35.2 | 1.4× | 1.5× | 94% |
| caves D=12 | 110 of 439 | 32.9 / 62.8 | 23.0 / 53.1 | 15.9 / 44.9 | 1.8× | 1.7× | 48% |
| flat ground D=20 | 102 of 1019 | 21.4 / 25.7 | 1.8 / 7.3 | 1.7 / 7.3 | 11.8× | 6.1× | 9% |

**Readings.**

- **Without colour, every world got 4–12× faster.** The shells carry terrain and flat ground: 82–91% of their occupied cells are never listed. The masks carry the rest: the kit lists 90–94% of its cells, so the shells save it nothing, yet it's 5–6× faster warm against 1.7× cold. That's the sort, which computedags §5 had expected to matter on the GPU and which matters on the CPU first.
- **The gyroid is the porous case:** no full nodes to speak of (70% listed), so it's the masks and the cheaper seam test.
- **With colour, the runner's job is 1.4–3.7× faster in sum, and 6× on flat ground,** which shows one flat sheet of cells, so it has few words to make. The caves' and the kit's p95 barely move: their heaviest chunks are the ones with the most words.
- **With colour, colour is now the job.** The kit's warm job is about 1.5 ms of walk and 12–13 ms of words: `kitColour` costs about 0.6 µs a word even with its frame cache, and a coarse word asks 8 points (meanDepth 1). The colour is exactly what it was. What it costs is now most of the cost.

## 3. How it's checked

[test/job-core.test.js](../test/job-core.test.js), ~2.5 min, in `npm test`. It compares `fastChunk` to `expandChunk` byte for byte: records, words, the seam tail, `quads`, `openQuads`, `occupied` and `buried`.

- Every chunk at every lod of eight small worlds: terrain, hills, gyroid, sphere and box shapes; the solid world with one hole; and two testbed rows. All under the streamer's rules with poses and colour, through one cache, and under all five lod rules, each with the shared cache and without one.
- A D = 9 terrain at meanDepth 0 and 2. A second pass over it makes no new masks.
- The kit at D = 10 (rules on every fourth chunk) and the caves at D = 9, every chunk.
- The streamer's cut of hills at D = 12, the kit at D = 14, clay and flat ground at D = 20. At D = 20, coarse chunks sit past level 17, where counts are float64 and `isFull` walks; flat ground also gets all five rules on every 16th leaf.
- Edits: five blocks broken out of and placed on flat ground at D = 12, from one voxel to a 64³ block. Each edit is followed by the chunk holding it and its six neighbours at every lod, with the cache kept across the edits as a runner keeps it.

The stream-core test that holds the runner to `expandChunk` on every chunk ("a job on the snapshot is the same expandChunk…") now holds `fastChunk` too, since the runner calls it.

**17 mutants**, each one string of job-core.js replaced and run against a corpus whose references are computed once. All are caught:

- the shell dropping its faces, miscounting its interior, or listing nothing;
- `occupied` without the interior;
- a fill a row short, or an apron fill unclipped;
- a mask range checking one word of two or four bits of eight, one cell too many, ties broken by Morton index, the apron unclipped, or one mask shared by every rule;
- seam keys colliding, a level short, the wrong neighbour, or cached answers inverted;
- the brick's pose not read.

Six more were equivalent and are listed in the test's comment. All are slower, never wrong:

- an apron's full node walked instead of filled;
- a coarse answer recomputed instead of cached;
- `SHELL_MIN` set to 1;
- a full brick sent through a mask (it comes back `'all'`);
- the masked walk's own bit and slab tests, which its parent already made;
- masks keyed without the lod: a node's id fixes its level, so its lod.

Two traps the mutants found in my first corpus:

- **"The cell bit ignored" survived**, because the parent's range test with span 1 *is* that bit. I kept the test for the one case that needs it (a brick of one cell, lod = D) and dropped the slab test at the leaf, which nothing needs.
- **"One mask for every rule" survived** while the corpus gave each rule its own cache. The runner shares one, so now the corpus does too, with the rules interleaved chunk by chunk.

One the mutants can't reach: **the shell forgetting a pose.** A full brick is fixed by all 48 transforms, so its stabilizer is the whole group, and `createClasses` stores the smallest element of the coset, 0. Every full brick's pose is the identity in any world. The shell reads it anyway.

## 4. What's next, and questions

- **Colour binds now.** Only two ways I can see would cut it without changing a word. One is field-specific work, like the kit's frame cache. The other is caching a word per (node, position), which doesn't work, because words are a function of position. meanDepth 0 would have a coarse word ask 1 point instead of up to 8. [attrs-findings.md](attrs-findings.md) measured what that costs: at lod 3 only 31–34% of the rows' words stay within a step of the exact mean, against 100% at depth 1. So I wouldn't. **Your call, if you want one:** keep exact words and accept colour as the floor, or give the kit's field (the costliest) another look.
- **The GPU's margin, again.** computedags §4's lod-0 kernel was 16–27× four ideal workers against the *old* job. Against this one, uncoloured, divide by 4–12. The strawman's gate for step 2 was ≥ 10×. On terrain and flat ground the new JS has taken most of that margin. On the kit and caves, some remains. Re-running the probe against `fastChunk` is the honest next measurement before step 2.
- **Pages** still use `expandChunk`. A page needs every kept cell, buried or not, but its bricks are deduplicated. A page job could take the masks, without the shells. Not measured.
- **In the browser:** `stream.test.js` (real workers, flights, world switches, every frame's invariants) and `EDIT_QUICK=1 edit.test.js` (tails, undo and redo against a twin, byte for byte) pass under headless Chrome. The workers load job-core.js as a module beside stream-core.js, and nothing else changes for them. Not yet flown by eye, and `ray.test.js` and `occlusion.test.js` weren't run: they compare frames drawn by the same runner, so they can't tell the two jobs apart, and Node's tests already hold the runner to `expandChunk`.
