# Step 2 log: the hash-cons experiment

What happened, in order, including my own mistakes the tests caught. The plan is [hashcons-plan.md](hashcons-plan.md), the numbers are in [hashcons-results.md](hashcons-results.md), and the reading of them is in [hashcons-findings.md](hashcons-findings.md).

## 1. Setup (2026-10-09)

- Merged PR #1, the radix-4 port, as `d65d8bf` ("Merge pull request #1 from lardratboy/feature/radix4-port"). Deleted the branch locally and on the remote, then branched `feature/hashcons-experiment` from main.
- You chose **block-showroom specimens only** (not the testbed rows), and **`dag-core.js` + a Node script** as the code home.

## 2. What block-showroom's builder actually depends on

I read `buildBlock` before designing the corpus. Three things mattered:

- **Gaps never reach occupancy.** They are used only by `tierAxisLayout`, to space cubes apart when drawing. So a "level stack" for this experiment is just a list of radices.
- **For ordinary recipes, only R matters.** `foldedAxis(u, levels)` sums the digits back into `(u − (R−1)/2) / ((R−1)/2)`, which is linear in u whatever the radices are. `tower4` (2·2·2·2) and `n4` (4·4) give identical specimens unless `tierSymmetry` is on or the field is one of the six `t:` tier fields. That's why the experiment runs one stack per R for global recipes and two stacks for tier recipes.
- **`recipe.js` can't be imported under Node.** It imports `config.js`, which imports `three` as a bare specifier through the page's import map. So `experiments/showroom-corpus.mjs` samples recipes itself, with `recipe.js`'s `hash32` copied verbatim and the same trait ranges `cellParams()` uses. Only `bimoblock-core.js` is imported, and it is pure.

## 3. Design change: classes bottom-up, not by materializing transforms

The plan said `class(n) = min over g of transform(n, g)`, materializing g·n as real nodes. Then I estimated the cost. At R=256 a specimen has up to ~300K DAG nodes (most of them at level 2), and 48 transforms of each, at 36 bytes of key per node, is about 500 MB per specimen.

So `createClasses` computes classes bottom-up, the way SSVDAG does. Every node gets a class and a pose with `n = pose · rep(class)`. The key of g·n is built from the children's (class, pose) pairs, with each pose normalized to the smallest element of its coset modulo the representative's stabilizer. The class is the minimum key over g. That needs no new nodes.

The materializing `transform()` stayed, as the second implementation the tests compare against.

Smoke run, one specimen at R=256 (bin8, Oh group):

| step | time |
|---|---|
| `buildBlock` | 0.7–2.9 s, depending on the field |
| `fromDense` | 0.1 s |
| both class views | 1.0 s |

The root stabilizer from the class pass equalled `autOrder` at R=16 and R=64 (1 for C1, 48 for Oh).

## 4. Tests, and the two bugs they found in the tests themselves

`test/dag-core.test.js` checks every count against plain dense loops (see the plan's verification list). The first run had 2 failures out of 11, both mine, both in the tests:

1. **"Rejects a non-group" used `{0, 8}`, which is a group.** Element 8 swaps y and z, an involution. The test now uses `{0, 1, 8}`: 1∘8 isn't in the set.
2. **The pose check read ids that had no class yet.** The stabilizer check calls `transform()`, which interns new nodes *after* the class pass ran. Their `cls[]` slots were 0, so the check compared a node against the wrong class. The test now stops at the last classified id. `classes.cls()` / `pose()` now **throw** on an unclassified id instead of quietly returning 0, so the experiment can't make the same mistake.

## 5. Mutation run: do the tests have teeth?

Each line plants one bug in `dag-core.js`, runs `node --test test/dag-core.test.js`, then restores the file. "Caught by" lists the failing test numbers. Tests 2–7 are round trip and counts on random and slab occupancy, 8 is transform, 9 is classes against brute force, and 11 is the block-showroom specimens.

| planted bug | caught by |
|---|---|
| pose stored as g* instead of g*⁻¹ | 11 only |
| pose not normalized by the stabilizer | 9, 11 |
| children not permuted by g when building the key | 9, 11 |
| `transform` recurses with e⁻¹ | 8, 11 |
| path multiplicity assigned instead of summed | 2, 3, 4, 5, 7, 11 |
| `classKids` summed over every member, not once per class | 9, 11 |
| `grandkids` skips voxel grandchildren | 2, 3, 4, 5, 7 |
| `kids` weighted by multiplicity | 2, 3, 4, 5, 7 |
| **stabilizer stored as A instead of A·g*⁻¹** | **none: an equivalent mutant** |

Two lessons:

- **The first row is why the specimens are in the test.** Random occupancy almost never contains two blocks that are rotations of each other, so a wrong pose never changes a count. Only block-showroom's symmetric specimens exposed it.
- **The last row taught me something.** I had written in `dag-core.js` that leaving out the conjugation would be a bug. It isn't. A, the set of g that reach the minimum key, is the coset Stab(rep)·g*. Normalizing a pose x by min(x·A) instead of min(x·Stab(rep)) gives a different representative, but it is still one-to-one on the cosets, so every class comes out the same. The comment now says so, and the conjugated form stays because it makes each stored label the smallest element of its coset (the label an SSVDAG edge would carry).

## 6. Empty tier-folded specimens

The first quick run printed NaN for the tier rows. Six of the 96 tier-folded specimens are **empty**, all on radix-2 stacks: `tower4` with hollow, totem (twice) and orbiter, and `bin6` with mech and totem.

The cause is in block-showroom, and it is real behaviour. With radix 2, each tier's fold sends all eight digits of a 2³ toward its smallest corner. Every folded coordinate then lands in one corner region of the unit box, and some envelopes contain no cell there (`envelopeCells = 0`). The radix-4 stacks (`n4`, `quad3`, `quad4`) produced none.

The experiment records these specimens as `empty` in the JSON and leaves them out of every statistic. `census()` gained an optional depth argument, so an all-empty corpus still gets arrays of the right length.

## 7. Census walks reachable nodes only

Before the first full run I changed `census()` to collect the nodes reachable from its roots, rather than scanning every id in the store. Each R interns its whole corpus into one store, and a full scan per specimen would cost (specimens × store size). I made this change in advance; I did not measure the slow version.

## 8. Step 2b: simple shapes and the testbed rows (2026-10-09, branch `feature/shapes-and-testbed-rows`)

You answered the open questions: test the easy fields (1), and add the testbed rows if they're easy and help keep things validated (4). Questions 2 and 3 are answered in [labels-and-bricks.md](labels-and-bricks.md).

**Shapes** (`experiments/shapes.mjs`): eight predicates on the voxel centre, run at R = 64 and 256 as a third corpus kind, `shape`:

- sphere, shell, torus, a tilted half-space;
- a value-noise heightfield, a gyroid sheet;
- a rotated box, and an asymmetric blob of four balls.

They're left out at R=16, where the 0.1-thick shell falls between voxel centres and comes out empty. The first quick run crashed on exactly that: the empty-specimen branch assumed a block-showroom recipe.

**Testbed rows** (`experiments/testbed-corpus.mjs`):

- `rowsOf()` rebuilds `buildRows()`'s six axes from the pure core, since `buildRows` itself is inside `main()`. That's 194 rows, with rule rows in all four depth modes (g48 = 13).
- `automatonOf()` is `classifyCPU` unrolled into the callbacks of a new `store.fromRadix4(L, start, step, accept, keyOf)`. It builds the DAG straight from the automaton, memoized on (level, state), with no dense grid. The Morton digit order makes the radix-4 to binary split free: d = 8k + j is octant k, then octant j.

**The oracle check is one comparison per build.** Build a row both ways, `fromRadix4` and `fromDense(classifyCPU)`, *in the same store*. Hash-consing gives equal voxel sets equal ids, so `rootA === rootB` checks every voxel at once.

- All 194 rows × L = 1, 2, 3 agree.
- Past dense range, the census's voxel count is compared with the core's own counters (popcount products, `countGraphVoxels`, `countPolyhedronVoxels`) at L = 4, 5 and 8.
- That's 582 root checks and 574 count checks in 3 s, all equal. `test/dag-core.test.js` runs a smaller version (L ≤ 2 for every row, L = 3 for one row per axis, counts up to L = 8) in about half a second.

Mutation run on the new path:

| planted bug | caught? |
|---|---|
| radix-4 digit split j-major instead of k-major | yes (root check) |
| binary level of a radix-4 node off by one | yes (root check) |
| lower residual clamp removed in `automatonOf` | **no: an equivalent mutant** |

The clamp one is worth knowing. After clamping, `v < −U` rejects the digit anyway, so clamping v up to −(U+1) first never changes the outcome. `classifyCPU` and the GLSL `classify()` carry the same redundant clamp. It's harmless, so I haven't touched the page. (`solidExtent` is different: it clamps without rejecting on the next line, so its lower clamp may well matter.) Only the upper clamp is load-bearing: it keeps the state set finite.
