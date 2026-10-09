# Step 2 plan: the hash-cons experiment

Step 2 of [ifsandwhats.md §11](../ifsandwhats.md) (and §8.5 step 2): hash-cons real binary content, count how much deduplication gives with and without Oh edge labels, and measure brick fill at 8³ and 16³. The aim is to answer Q16 (brick size), put a size on Q10 (chunk size) and see how much block-showroom's symmetry work buys as compression.

## Decisions (2026-10-09)

| Decision | Choice | Why |
|---|---|---|
| Branch | `feature/hashcons-experiment` off main, after merging PR #1 | Only main plus one work-in-progress branch at rest |
| Content | **block-showroom specimens only** | Your call. The testbed rows are automata, which collapse to tiny DAGs by construction (§1). The specimens are the content where the answer isn't known in advance |
| Code home | **`dag-core.js`** (pure ES module) + **`experiments/hashcons.mjs`** | The module is the seed of §8.5 step 1 (`dag-core.js`). The script is throwaway-shaped, but its numbers are not |

## What gets built

### `dag-core.js`: a pure ES module, no DOM and no dependencies

- **A hash-consed binary DAG.** A node at level k (side 2^k) holds 8 child ids at level k−1, in Morton octant order (`octant = bx | by<<1 | bz<<2`, the same order as v4's `octant`). Id 0 is EMPTY at every level and id 1 is a FULL voxel. `intern(level, children)` returns the existing id if that node already exists. That lookup is the whole of hash-consing.
- **`fromDense(occ, R)`** builds bottom-up from block-showroom's `occ` layout (x fastest).
- **`query(root, D, x, y, z)`** is the point query, and **`expand(root, D)`** turns a DAG back into dense occupancy.
- **`transform(id, e)`** applies an Oh element (v4 / block-showroom encoding: `e >> 3` = axis permutation, `e & 7` = sign flips) to a whole subtree: `(g·n).child[g(o)] = g·(n.child[o])`, memoized.
- **`classes(ids, H)`** gives the labelled-DAG equivalence: `class(n) = min over g ∈ H of transform(n, g)`. Two nodes share a class iff one is an H-image of the other. Ids are deterministic, so the minimum is well defined.
- **Census helpers.** These take the plain DAG and report, per level:
  - SVO nodes (tree count, via path multiplicity);
  - DAG nodes (unique);
  - classes under the 8 mirrors (SSVDAG's group) and under all 48 Oh elements.

### `experiments/hashcons.mjs`: the corpus and the report

It imports `createBimoblockCore` from `../block-showroom` and builds specimens with `buildBlock(P, levels)`. It can't use `recipe.js`, because that pulls in three.js through `config.js`. So it samples recipes with block-showroom's own `hash32` and `seedFromWords` idiom, covering every group, archetype and field, with and without `tierSymmetry`.

Sizes:

- **R = 16**, the shipped binary presets: `tower4` (2·2·2·2) and `n4` (4·4).
- **R = 32, 64, 128 and 256**, as radix-2 or radix-4 stacks. Not shipped, but `buildBlock` takes them. For ordinary recipes the stack matters only through R (`foldedAxis` is linear in u). It matters more than that only with `tierSymmetry` and the `t:` fields.

Per specimen it reports:

- voxels and surface voxels (occupied, with at least one empty 6-neighbour);
- **binary levels:** SVO nodes, DAG nodes, mirror-8 classes and Oh-48 classes;
- **64-tree view:** a 4³ node is a binary node at an even level, so its counts are the even-level counts;
- **bricks at 4³, 8³ and 16³:**
  - non-empty, surface-touching, unique, unique under mirror-8 and unique under Oh-48;
  - occupancy fill and surface fill (surface voxels over the voxels in surface-touching bricks);
- **corpus dedup:** all specimens interned into one shared store, against the sum of per-specimen DAGs. That's the "shared dictionary" number that matters for streaming;
- **bytes,** under three documented models: an SVDAG with 4³ leaves, a 64-tree, and brick pages at 1 B/voxel.

Every row is grouped by symmetry group, so the §8.5 hypothesis ("symmetric specimens shrink by close to |G|") can be read straight off the table.

## Verification: independent checks, not just self-consistency

In `test/dag-core.test.js`, run by `npm test`, against block-showroom specimens and random occupancy:

1. **Round trip:** `expand(fromDense(occ)) == occ`, and `query` agrees with `occ` on every cell (the §8.5 oracle test, with `occ` as the oracle).
2. **SVO counts** from path multiplicity must equal a direct dense scan that counts non-empty aligned blocks.
3. **Unique counts** per level must equal the number of distinct dense block bit-strings at that size, counted with a plain `Set` of strings, so no DAG code is involved.
4. **Transform:** `expand(transform(root, e))` must equal a dense transform of `occ` about its centre, for all 48 e.
5. **Classes:** mirror-8 and Oh-48 class counts must equal a dense brute force (minimum transformed bit-string per block) at small R.
6. **Symmetry:** the number of e with `transform(root, e) == root` must equal block-showroom's own `autOrder(occ, R)`. That's a check on a completely separate implementation.

## Out of scope

- The testbed rows (not chosen this time).
- Any change to `sol-v4-tower-contact-sheet.html` or v3.
- Attributes (only occupancy is measured; Q13 stays open).
- Rendering or streaming. This is a census.

## Deliverables

- `dag-core.js`, `experiments/hashcons.mjs`, `test/dag-core.test.js`;
- `docs/hashcons-results.md`: generated tables, plus a hand-written reading of them;
- `docs/hashcons-log.md`: what happened, numbers, and traps;
- updates to `docs/README.md` and to the Q10 and Q16 rows of `ifsandwhats.md` §11 (proposed answers only; you decide).

## Where the work departed from the plan

- **Classes bottom-up, not by materializing transforms.** Materializing g·n for all 48 g would have cost ~500 MB per R=256 specimen. `createClasses` computes (class, pose) bottom-up instead, as SSVDAG does, and the materializing `transform()` is kept as the tests' independent implementation ([hashcons-log.md §3](hashcons-log.md)).
- **Even depths only: R = 16, 64, 256.** R = 32 and 128 were dropped, so every R is a whole number of radix-4 levels and the 64-tree byte model needs no partial root. `STACKS` still defines `bin5` and `bin7`.
- **Global recipes use one stack per R.** For them the stack matters only through R ([hashcons-log.md §2](hashcons-log.md)). Tier recipes use both a radix-2 and a radix-4 stack.
- **Empty specimens are excluded.** Six radix-2 tier specimens came out empty ([hashcons-log.md §6](hashcons-log.md)).
- **The results are split in two:** generated tables in `hashcons-results.md`, the hand-written reading in `hashcons-findings.md`, so a re-run never overwrites the analysis.
