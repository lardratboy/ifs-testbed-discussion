# The contact-sheet axes at radix 4

Every axis of v3 is still on the `a` key, in the same order, with the same controls (`t` depth, `g`/`h` g48, `f` field, `d` density, `n`/`p` seed, `-`/`=` levels, `q` quality, `r` random). Screenshots: [images/v3-axisN.png](images/) beside [images/v4-axisN.png](images/), with N = 0..5 in the order below.

What every axis has in common:
- the side is 4^L;
- dim = log k / log 4;
- density targets are fractions of 64;
- the HUD shows `k/64`, and the isolated-cell label marks L=1 as the bimoblock (the 4³ node) and L=2 as the brick (16³).

## 0. Shell subsets

Oh has four orbits on the 64 centres, set by how many axes sit on the outside (|e| = 3):

| shell | base 3 | radix 4 | at radix 4 |
|---|---|---|---|
| O | 1 (the centre cell) | **8** | the inner 2³ core around the node centre |
| F | 6 | **24** | one coordinate outside |
| E | 12 | **24** | two outside |
| V | 8 | **8** | the corners |

That is still 15 non-empty Oh-invariant rules, as ifsandwhats.md §10.2 predicted, and all 15 have stabiliser 48 (tested). Sizes now tie (O = V, F = E), so several rows share a k. The sort falls back to the subset bits, which keeps the order deterministic.

| row | base 3 k | radix 4 k | radix 4 dim |
|---|---|---|---|
| OFEV | 27 | 64 | 3.000 |
| OFE· | 19 | 56 | 2.904 |
| ·FEV | 26 | 56 | 2.904 |
| ·FE· | 18 | 48 | 2.792 |
| OF·V | 15 | 40 | 2.661 |
| O·EV | 21 | 40 | 2.661 |
| OF·· | 7 | 32 | 2.500 |
| O·E· | 13 | 32 | 2.500 |
| ·F·V | 14 | 32 | 2.500 |
| ··EV | 20 | 32 | 2.500 |
| ·F·· | 6 | 24 | 2.292 |
| ··E· | 12 | 24 | 2.292 |
| O··V | 9 | 16 | 2.000 |
| O··· | 1 | 8 | 1.500 |
| ···V | 8 | 8 | 1.500 |

**What's lost and what's gained.**
- **Lost:** the Menger sponge (base 3 `··EV`, k = 20). At radix 4, `··EV` keeps 32 and is a different object.
- **Gained:** ifsandwhats.md §10.2's "remove the inner 8" is the `·FEV` row (56/64, dim ≈ 2.904). It is exact at every depth, which no base-3 rule could be on a binary grid.
- **Unchanged:** the whole axis is still inert under depth modes (every row has stabiliser 48), and the HUD still says so.

## 1. Td tetrahedra

v3's construction was "keep one corner tetrahedron and not the other". In base 3, Td only splits the corners, so there were 16 rules, in 8 chiral pairs, one per k. At 4³, **Td splits every shell**: core 4+4, face 12+12, edge 12+12, corner 4+4 (tested). The counts become:

- Td-invariant rules: 4⁴ = 256;
- of those, Oh-invariant: 2⁴ = 16;
- so 240 rules have stabiliser exactly Td, in **120 chiral pairs**.

k doesn't identify a pair any more. v3's code kept one rule per k, so ported mechanically it would have kept an arbitrary few of the 120 and dropped the rest.

**Decision D3:** this axis builds base 3's construction explicitly. It keeps O, F and E each whole or absent, plus the corner tetrahedron with `x·y·z < 0` (the one that holds the grid-origin corner, the same one v3's "smallest mask" picked). That gives **8 rows, one per chiral pair**, each with stabiliser exactly Td (tested element by element).

| row | base 3 k | radix 4 k | radix 4 dim |
|---|---|---|---|
| OFET | 23 | 60 | 2.953 |
| ·FET | 22 | 52 | 2.850 |
| OF·T | 11 | 36 | 2.585 |
| O·ET | 17 | 36 | 2.585 |
| ·F·T | 10 | 28 | 2.404 |
| ··ET | 16 | 28 | 2.404 |
| O··T | 5 | 12 | 1.792 |
| ···T | 4 | 4 | 1.000 |

`···T` keeps 4 of 64: the four corners of one tetrahedron, a dim-1 dust. It is **not** the Sierpinski tetrahedron of ifsandwhats.md §10.2. That one keeps the tetrahedral octant at *both* binary levels, 4 × 4 = 16 of 64, dim exactly 2. At radix 4 it decomposes as one corner tetrahedron plus one Td half of the **F** shell (12 of 24), with no core or edge cells:

```
Sierpinski tetrahedron, radix 4:  k = 16, stabiliser 24, mask 0069690069000069   (corners 4 + face-like 12)
```

It splits F, so it is one of the 112 pairs this axis leaves out ([archive/follow-ups.md](archive/follow-ups.md)). The Morton mask shows its two-level structure directly: the non-zero bytes are octants 0, 3, 5 and 6 (one tetrahedron), and each holds `0x69` = children 0, 3, 5 and 6 (the same tetrahedron).

The depth modes now move these rows, which is the point of the axis.

## 2. Convex polyhedra

The plane data is unchanged: the polyhedra are defined in `[−1, 1]` coordinates, so they are the same shapes. Only the recursion changed, to `S' = 4S − A·e` ([radix4-addressing.md](radix4-addressing.md#the-half-space-recursion)). The tail bound, clamp, sentinels, `solidExtent` test and convexity shortcut are all unchanged.

L=3 voxel counts (64³ ambient), each checked three ways:

| octahedron | tetrahedron | cuboctahedron | trunc octahedron | rhombic dodeca | square pyramid | tri prism | hex prism |
|---|---|---|---|---|---|---|---|
| 43,648 | 87,424 | 218,496 | 131,072 | 68,672 | 176,832 | 198,656 | 49,152 |

- `classifyCPU` counts every cell;
- a direct exact centre test counts every cell;
- `countPolyhedronVoxels` counts z-intervals per column.

The L=1 column looks odd, and that is correct. The L=1 octahedron is a single 2³ block: only the inner 8 centres (|x|+|y|+|z| = 0.75) are inside |x|+|y|+|z| ≤ 1. The L=1 tetrahedron is a staircase of 4³ cells. Radix 4 has no centre cell, so the coarsest levels look coarser than base 3's.

The HUD voxel count for polyhedra stops at L=4, as in v3. The interval count is O(S²), and at L=5 it took about 580 ms per row whenever you switched to the axis.

## 3. Graph-directed

The six systems are v3's recipes, unchanged. Each state keeps some of O/F/E/V and sends each shell's sub-cells to state A or B. A recipe means different weights at radix 4, though, so every λ moves. v3 hard-coded λ; v4 computes it (`graphLambda`, a shifted power iteration) and re-sorts the rows heaviest first:

| row (keepA/keepB) | base 3 λ | base 3 dim | radix 4 λ | radix 4 dim |
|---|---|---|---|---|
| ·FEV/OFEV | 26.9642 | 2.99879 | 63.0999 | 2.98978 |
| OF·V/OFEV | 21.1706 | 2.77861 | 55.1918 | 2.89319 |
| OF··/OFEV | 18.4659 | 2.65419 | 50.1993 | 2.82480 |
| ··EV/OFEV | 23.7123 | 2.88181 | 49.7359 | 2.81811 |
| ·F·V/OF·V | 14.6467 | 2.44328 | 38.6274 | 2.63578 |
| O···/·F·· | 2.4495 | 0.81547 | 13.8564 | 1.89624 |

The last row moves furthest: base-3 dust (dim 0.815) becomes a dim-1.896 set, because O now weighs 8 instead of 1. It is also **periodic**: state A goes to B, which goes back to A, so its transfer matrix `[[0,8],[24,0]]` has eigenvalues ±√192. Plain power iteration oscillates on it and reported 8.0. That bug was caught by the core test that compares λ with measured growth ([port-log.md](port-log.md)).

**The "not a product set" claim.** v3 said the λ = 23.7123 system has 11,640 voxels at L=3, while the smallest product set containing it has 14,580. At radix 4 the same system (`··EV/OFEV`) has **90,112** voxels at L=3, against a smallest product superset of **131,072**, so it is still strictly outside what a rule stack can express (tested). Not every row is like that: `O···/·F··` just alternates O and F, so it *is* a product set, the same set the "alternate" depth mode would make from a two-rule stack. It was in v3 too.

The successor table is now 64 × 4 bits per state (`uvec4[16]` in the shader), and the graph bricks are 16³ with 512 words of successor nibbles.

## 4. Symmetry groups

The same 10 groups and the same 7 fields. The things that changed:
- The 64 centres `e ∈ {−3,−1,1,3}³` are folded under G.
- `fieldAt` takes the integer centre. The hash field uses `(e+3)/2 ∈ 0..3` as its integer coordinates. The analytic fields use `e/3`, so they still span −1..1 and keep v3's hand-tuned shapes.
- The tie-break jitter is keyed on the folded cell's digit, so it stays orbit-constant. Both of v3's traps (the jitter, and the cut landing mid-orbit) are still handled the same way.
- Density targets are `round(density · 64)`.

Tested: for every group, all 7 fields, two densities and g48 ∈ {0, 13, 47}, the rule is invariant under every element of `g48⁻¹ · G · g48`. That conjugate group is what folding `applyG(v, g48)` under G actually guarantees.

## 5. Seed scan

A Fisher–Yates shuffle over 64 digits, keeping `round(density · 64)`. The random streams differ from v3's, so seed #42 is a different set of rules. Seeds weren't comparable across radices anyway.

## Shared controls

- **Depth modes** (`t`): uniform, twist g48, alternate (`negI` on odd levels) and cascade (a hashed g48 per level) all work on mask pairs. Voxel count is k^L in every mode, because each transform is a bijection on the 64 digits (tested).
- **g48** (`g`/`h`): the same 48 elements and labels. The "inert" note appears exactly when g48 fixes every row's base rule.
- **Levels** (`-`/`=`): default 1..5, cap 7 (side 16384), floor 2.
- **Quality** (`q`): 128 / 384 / 768 steps, as before. At 384, 6 of 5.1M probed rays truncate ([measurements.md](measurements.md)).
- **Export:**
  - `.json` records `radix: 4` and `digitOrder`, with 16-hex-digit base rules and real voxel counts for graph and polyhedron rows (v3 wrote k^L, which is 0 for graph rows);
  - `.obj` is unchanged in format;
  - permalinks are `r4.…` ([radix4-addressing.md](radix4-addressing.md#permalinks)).
