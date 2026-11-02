# Scatter world: log

What happened while building [scatter-plan.md](scatter-plan.md), in order, with the numbers as they came.

## 0. The answers (2026-11-02)

All four of the plan's questions were answered: 1,024 specimens at D = 12 ("might even be overkill"), the 24 proper rotations, `hills`, and resting on contact (left to me; kept as decision 5, since it buries nothing and `hills` keeps the overhang to ~12 voxels).

## 1. The port: `specimen-core.js`

The generator's occupancy half was copied **verbatim** from block-showroom de33159 (`src/core/bimoblock-core.js`), in three slices, by line range: the group, envelopes, fields and level arithmetic (lines 10–217); the lifts, tier fields, `groupTables` and `quickSelect` (257–591); `tierFolder` and `buildBlock` up to the density cut (907–1053). Nothing inside a slice was retyped, so a diff against the sibling shows only the cuts. The cuts: `tierAxisLayout` (gaps are draw-time layout), `autOrder`, `siteTier`, `instanceArrays`, `expandInstances`, `meshArrays`, `voxelCenters`, the face templates. `buildBlock` now returns `orbit` itself (the sibling only exposed it inside its instance arrays) and no `instances`.

The recipe sampler moved in beside it: `sampleRecipe(core, n, levels)` is `experiments/showroom-corpus.mjs`'s, unchanged, plus `binaryLevels(n)`.

`test/specimen-core.test.js` (~9 s):

- **against the sibling**: 216 builds, every group, archetype, field and lift swept on its own, on 2⁶ and 4³, with and without `tierSymmetry`. Occupancy is compared byte for byte, and on every occupied voxel the winning fold element (against the sibling's `instances.orbitIdx`). All equal;
- **goldens**: 16 FNV-1a hashes of `occ`, recorded from builds that matched the sibling, so the port stays held when `../block-showroom` is missing. They include the first recipe of each of the four duplicate pairs;
- **the sampler** against the corpus copy, n < 2,000, with and without `tierSymmetry`.

A planted bug (the `shells` field's 9.4248 changed to 9.4249) failed both the goldens and the sibling comparison.

Build times with the port, 1,024 recipes at R = 64, Node 22, idle machine: **median 9.7 ms, p95 30.1, max 75.0, mean 12.8; 13.1 s in all** on one core.

## 2. `union`, `graft`, `importKeys` (dag-core.js)

- `union(a, b)`: memoized per pair, hash-consed. A solid side absorbs the other without walking it: `isSolid` compares with `solid(level)`, made on demand, since a full block from `fromDense` only has `solid(k)`'s id if `solid(k)` exists to compare with.
- `graft(root, D, k, blocks)` rebuilds only the paths down to the level-k blocks. An `EMPTY` or solid node on the way is split into its implicit children, so a block can land in air or in the ground.
- `importKeys(keys)` interns another store's snapshot in id order and returns the id map, so ids stay children-first.

Oracles in `test/dag-core.test.js`:

- union against the dense OR on 7 occupancies × 7 at R = 8, 16, 32 (random, slab, full, cubes, empty). It must also be the canonical id (`fromDense` of the OR) and commutative;
- graft against stamping 40 random blocks (some on one position) at k = 2, 3, 4 into a slab, noise, an empty world and a full one;
- import into a store that already holds the content (nothing new may be interned) and into an empty one;
- every store children-first.

Planted bugs:

| bug | caught by |
|---|---|
| a solid side returns the *other* side | union, graft |
| graft's octant bits for y and z swapped | graft |
| import doesn't map `FULL` | import |
| no solid shortcut at all | nothing, rightly: the same result, slower |

## 3. `hills` and `scatter-core.js`

### `hills`

The terrain's fbm at 0.24 of the height (0.4 of the terrain's 0.6), low in the world: y ≤ 0.24·fbm − 0.3, so the ground lies between p = −0.25 and −0.10. Lipschitz bound √(1 + 2·1.35²) = 2.17, written as 2.2; `dag-core.test.js`'s `fromField`-against-`fromDense` check runs over it with every other shape and passes. Slope at 20,000 sample points: **median 0.183, p90 0.340, max 0.728** voxels a voxel (the terrain: 0.46, 0.86, 1.8). It is last in `SHAPES`, so the experiments' tables keep their order. Its colour is its own ramp (sand, meadow, forest, rock), since the terrain's biome ramp spans a height range three times as tall.

### The fingerprint, twice

The first version hashed each voxel's **orbit** under Oh (its centred coordinates up to sign and order) and summed: invariant by construction, one pass. Checked against dag-core's classes over recipes 0–1,039 it found the 4 known duplicate pairs and **two false ones**, 59 ~ 226 and 331 ~ 388: different shapes whose voxels fall in the same orbits in the same numbers. Specimens are unions of symmetry-group orbits, so that's less unlikely than it sounds. A false match would only skip a recipe, but it would also make "the test checks it doesn't happen" untrue, so it went.

The second is the plan's: the **minimum over the 48 elements of a 64-bit set hash** (per voxel, random per-axis tables summed and mixed; summed over voxels; two lanes). It is exact up to a 64-bit collision: over 1,040 recipes, 1,036 distinct fingerprints against 1,036 distinct classes. It costs **8.8 ms a specimen**, about one more build, so pass A is ~22 s for 1,040 recipes on one core. That's the price of uniqueness up to rotation.

### `splitBlocks`, once slow

The first version keyed a `Map` by a string per voxel. Rewritten with per-axis lookup tables (which of the two blocks, and where in it), placement is **7.3 ms a specimen**: rotate 0.5, rest 0.5, cut and `fromDense` 6.2 (~6.3 blocks of 64³ each).

### Tests (`test/scatter-core.test.js`, ~10 s)

- `PROPER` is exactly the 24 elements with determinant +1 (the matrix built from `applyG`);
- `rotateOcc` equals `applyG` on centred coordinates;
- **the world, voxel for voxel**, at D = 8 with 4 specimens (pitch 128) and 9 (pitch 80): the dense ground (`denseShape`, the shape's `inside` at every voxel) with every specimen rebuilt, turned by `applyG` and stamped at its table corner. It must also be the canonical id;
- **the placement's promises** on D = 10 (64 specimens): no specimen voxel in the ground, at least one directly above it, no two boxes meeting, all inside the world, every turn a rotation, all 64 of different classes;
- the fingerprint against classes on 72 recipes (the 4 duplicate pairs, the 2 false pairs, 60 others), both ways, and unchanged under 4 turns including mirrors;
- 3 stores merged by `importKeys` equal 1 store: the imported root *is* the other build's root.

Planted bugs:

| bug | caught by |
|---|---|
| rest one voxel high | placement (a specimen floats) |
| rest one voxel low | placement (voxels buried) |
| `rotateOcc`'s flip bits in reverse order | rotateOcc, the world, placement |
| `splitBlocks`' block edge off by one | the world |
| mirror images instead of rotations | PROPER, placement |
| the fingerprint over half the group | the fingerprint |
| `pickUnique` doesn't skip | the fingerprint test's `pickUnique` case |
| offsets that ignore the box's size | the world, placement (boxes meet, or leave the world) |
| the ground's top taken from the height guess alone | nothing, rightly: over 589K sampled columns at D = 8, 10 and 12 the guess `floor(((h + 1)·side − 1)/2)` was never off. The two corrective loops are a guard for float edge cases |

### The numbers, one thread (Node 22, idle)

| D | specimens | nodes | ground nodes | per specimen | snapshot (44 B a node) | blocks | skipped | ground | build + fingerprint | place | graft | counts |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 10 | 64 | 116,858 | 22,543 | 1,474 | 4.9 MB | 444 | 0 | 0.3 s | 1.7 s | 0.5 s | 3 ms | 7 ms |
| 11 | 256 | 447,498 | 73,613 | 1,460 | 18.8 MB | 1,655 | 0 | 1.3 s | 5.5 s | 2.0 s | 9 ms | 28 ms |
| 12 | 1,024 | 1,699,608 | 228,490 | 1,437 | 71.3 MB | 6,713 | 4 | 5.2 s | 22.2 s | 8.2 s | 28 ms | 107 ms |

No poses (decision 9), so 44 bytes a node: keys and counts. `hills` is a smaller ground than the prototype's terrain (228K nodes against 371K), so D = 12 is 1.70M nodes against the prototype's 1.83M. On four workers, with the ground built on the main thread meanwhile, passes A and B (~30 s of work) should take ~8 s.

## 4. Colour

`colourOf({ kind: 'scatter', …desc, table })` resolves to `scatterColour` (scatter-core.js). A point finds its cell, so its specimen, by two divisions. Inside that specimen's box and not in the ground, the colour is block-showroom's gamut colour of the point turned back into the specimen's own frame; anywhere else it is `hills`' colour. The table (6 words a cell, 24 KB at 1,024) travels in the descriptor, as decision 10 has it.

Two new tests in `test/attrs.test.js` (~1 s together):

- **the field**, on a D = 8 world of 9 specimens: a seventh of every specimen's own voxels v, turned by `applyG` to where they stand, must read (v + ½)/R as RGB; 2,000 ground-surface voxels, some inside specimens' boxes, must read the ground's colour;
- **every word** `expandChunk` emits over a D = 8 world of 4 specimens, at lod 0, 2, 3 (meanDepth 1) and 2 (meanDepth 0), against the existing dense oracle.

Planted bugs: the colour turned forward instead of back, and no ground test inside a box. Both are caught by the field test.

## 5. The page

### A change from the plan: workers of its own

Decision 8 had the build as new message types in the chunk pool. It got **short-lived workers of its own** instead: `scatter-worker.js` (three messages: `ground`, `prints`, `place`), driven by `scatter-build.js`, all terminated once the world is built. The chunk pool stays about chunk jobs, and has nothing to do until there is a world anyway. Every decision (how far pass A goes, which recipe goes to which cell, the merge) is in pure, tested `scatter-core.js`: `moreUntil`, `pickUnique`, `assignCells` and `mergePart`, which `buildScatter` now uses too. So the 1-store-against-3 test covers the page's merge. If a worker fails, the page falls back to `buildScatter` on the main thread (the same world, slower), and the HUD says so.

The work is spread out like this:

- one worker builds the ground while the others run pass A over contiguous ranges of recipes;
- pass B sends each recipe back to the worker that built it, which still holds its occupancy;
- the main thread imports the ground first (so ids stay children-first), then each part, then grafts and counts.

No classes, so no poses (decision 9).

### The viewer

The world is `scatter:<seed>` ("specimens on hills" in the world list), at D = 9–12 (16 to 1,024 specimens). The default eye is 160 voxels over the ground near one edge, looking across the field. The build's progress shows in the HUD, and the old world keeps drawing until the new one is ready. The HUD gains a line: unique specimens, recipes skipped as repeats, blocks, threads.

### Headless Chrome (SwiftShader), 800 × 600, 3 build threads

| D | specimens | built | of which pass A / pass B | nodes | converged |
|---|---|---|---|---|---|
| 10 | 64 | 0.9 s | 0.66 / 0.22 s | 116,858 | 3.9 s after loading |
| 12 | 1,024 | **10.8 s** | 7.9 / 2.9 s | 1,699,608 | 17.8 s after loading |

The node counts are exactly Node's (§3). At D = 12 with the default path, the converged view had 220 chunks traced and 46 drawn as cubes (245K cubes). Screenshots of both looked right: specimens standing on the hills in their gamut colours, to the far edge of the world.

### Tests

- `test/stream-core.test.js`: a simulated flight low over a D = 10 scatter world, by density, through `frameChecker` every frame. It must converge before and after, and end with both kinds drawn;
- `streamSelftest` gains a fifth phase, a switch to a D = 9 scatter world (16 specimens), built in the page's workers. `stream.test.js` requires it to converge, to be built off the main thread, and to hold **exactly the voxels Node's `buildScatter` builds** (55,656,241);
- `raySelftest` gains a fifth case, the scatter world at D = 10 by density from its default view, through every probe. First run: 136 chunks traced, 132 raster, 0 bad rays, 0 bad raster-against-ray pixels, 0 word mismatches. It is now the last case, so `streamBench` in `ray.test.js` measures it.
