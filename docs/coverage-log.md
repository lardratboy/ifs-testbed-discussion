# Step 3b log: coverage-preserving LOD

What happened, in order. The plan is [coverage-plan.md](coverage-plan.md), and the reading of the numbers is in [coverage-findings.md](coverage-findings.md).

## 1. Voxel counts in dag-core

`createCounts(store)` sums children into a `Float64Array`, walking ids in order the way `createClasses` does. Two checks, independent of each other and of the DAG:

- every node at every level of the random, slab, empty and full cases (and the R=16 block-showroom specimens) against a popcount of its block by plain loops. The node is found by walking to the block's position, so a count filed under the wrong id fails;
- the root of every testbed row at L = 4, 5 and 8 against the core's own counters (`independentCount`: popcount products, transfer matrices, polyhedron intervals).

**The Float64 is needed.** At L = 8, 169 of the 186 counted rows hold more than 2^32 voxels, and the largest holds 2^48. A `Uint32Array` mutant is caught by the row test and nothing else.

## 2. The rules in chunk-core

`walk` now carries a context object, not eleven arguments, because the rule, the counts and the brick level had to go through it too. Per-cell rules (*any*, *majority*) stay in the walk. Per-brick rules (*volume*, *opacity*) hand the brick node to `brick()`, which works in five steps:

1. list every occupied cell of the brick into fixed 512-entry buffers, ignoring the clip box;
2. compute `k`;
3. sort by (count descending, `TIE_RANK` ascending);
4. mark the first `k`;
5. visit the marked cells inside the box, in Morton order, so records stay sorted.

The first version packed the brick buffer's coordinates as `x | y<<8 | z<<16`, like the main cell list. That breaks for an apron brick, whose chunk-relative coordinates are negative (the −X neighbour sits at x = −64…−1). The buffer uses three `Int16Array`s instead.

Step 3's 34 tests passed unchanged once the rewrite was in, because *any* is still the default and walks the same cells in the same order.

## 3. The tests, and the mutation run

The oracle (`ruleDownsample` in `test/chunk-core.test.js`) shares no code with chunk-core:

- it counts each coarse cell's voxels by loops over dense occupancy;
- it finds a cell's brick by dividing coordinates by 8;
- it computes the in-brick Morton index by hand;
- it rebuilds the tie shuffle from its definition.

What it shares is the specification itself: the two `k` formulas and the hash.

All 11 new and old chunk tests passed on the first run, so I ran a mutation pass before trusting them (13 mutants over `chunk-core.js` and `dag-core.js`).

| mutant | caught by |
|---|---|
| ties broken by Morton index, not `TIE_RANK` | rule downsample, `instanceArrays` |
| emptiest cells kept first | rule downsample, `instanceArrays` |
| opacity depth fixed at 3 (`siteTier`'s) | rule downsample, `instanceArrays`, flat sheet |
| volume `floor` instead of `round` | rule downsample, `instanceArrays`, volume within half a cell |
| majority `2c ≤ v` instead of `2c < v` | rule downsample, `instanceArrays` |
| apron walks neighbours with *any* | `instanceArrays` across chunk borders only |
| `keptVoxels` counts cells, not voxels, under per-brick rules | rule downsample |
| brick ignores the clip box (apron marks past its slab) | `instanceArrays`, lod 0 |
| brick cell count fixed at 512 | **survived**, then the flat sheet at lod 4 |
| bricks of 4³ cells instead of 8³ | everything, poses included |
| counts skip octant 7 | everything |
| counts in a `Uint32Array` | the testbed-row counters at L = 8 |
| apron uses its own brick level | equivalent, removed (below) |

Two survivors at first:

- **The apron recomputed its brick level from the neighbour's node.** That can never differ: a non-empty neighbour is always a full chunk node, and when the world is smaller than a chunk every neighbour is empty. The line was deleted and replaced by a comment saying why.
- **The brick's cell count fixed at 512.** A brick holds fewer than 512 cells only when the world is smaller than a brick at that lod. Adding lod 4 at R = 64 to the downsample test still let it through: at lod 4 every cell of that content is occupied, so `k` is capped at the occupied count either way. What catches it is a sparse case. The flat sheet at lod 4 is a single 4³-cell brick, where *opacity* keeps 14 of the sheet's 16 cells with n = 64, and 16 with n = 512.

After that, all 12 non-equivalent mutants are caught. One of them, the apron that walks with *any*, is caught only by the `instanceArrays` test, so it goes unchecked when `../block-showroom` is missing: face masks are the only place the apron shows.

## 4. The first full run: *opacity* is *any*

The R = 256 run took 104 s and 830 MB. *opacity*, the rule the plan expected to win, came out almost identical to *any* everywhere: on porous specimens it covers 1.09 against *any*'s 1.11 at lod 2. Its target `1 − (1 − p)^(2^l)` assumes independent voxels. On lumpy real content that's more cells than the brick has occupied, so the cap `k ≤ occupied` makes it *any*. *volume* went the other way, under-covering (0.91 on porous, 0.84 on testbed rows), and *majority* erased most testbed rows from lod 2.

Writing *volume* as `n·(1 − (1 − p)^1)` showed the two per-brick rules are one family with exponent m, so I added `opts.rayDepth` and a sweep of m (results §3). The sweep's first row sample was the first two rows of each axis, which turned out to be the easy shell-subset and Td rows (coverage 0.99–1.02 for every m). It now takes every 8th row of each axis, which includes the symmetry-group and seed-scan rows that *volume* gets wrong.

## 5. *adaptive*

The sweep's best m ran from 1 to 6 by world, so a fixed m couldn't work. The brick's own occupied share `q` against its density `p` gives the number of independent samples per cell, `s = log(1 − q) / log(1 − p)`, and `m = s^(1/3)` (coverage-findings §3). At R = 128 it was already the closest to 1.00 in every class, so it became a fifth rule, with the oracle extended and three new mutants (square root for cube root; q = 1 read as m = 1; no clamp), all caught.

Before the full run I worked out where it should fail: a 1-voxel sheet, which is correlated in-plane and not across. By hand, a flat sheet at lod 2 gives q = 1/8, p = 1/32, so m ≈ 1.61 and 26 of 64 cells (lod 4: 3 of 16). The test holds those numbers, and the experiment gained three adversarial worlds (two sheets, a wire lattice) in their own class.

The full run took 126 s: *adaptive* covers 0.97–1.02 (medians) in every class but the thin one, where it covers 0.49–0.64 on sheets and 1.03 on wires.

## 6. A claim the data didn't support

My first draft of the findings said that dust, the sparsest testbed rows, "can't be drawn with binary cells", because every rule over-covered it. Checking the per-world numbers before publishing showed *volume* covers the `···V` rows at exactly 1.00. Their points sit on a regular lattice and line up in columns, so they block much less light than independent points. *adaptive* reads them as independent and over-covers 3.7×. So it's the sheet's failure in the other direction (correlation along particular axes), not a limit of binary cells, and the findings say so now (§5).

## 7. The viewer

`chunk-viewer.html` has a `lod rule` control (`?rule=`), builds counts with the DAG, and shows volume and voxel error in the HUD. The decode probe (`test/browser/chunk.test.js`) still passes. `node test/browser/chunk-shots.mjs docs/images lod3-` writes `chunk-{gyroid,shell}-lod3-<rule>.png`. The difference between rules shows best on the gyroid: *any* is visibly fatter, and *adaptive* and *majority* look alike there, since its walls are thick.
