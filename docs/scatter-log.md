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
