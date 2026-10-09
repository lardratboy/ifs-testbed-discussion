# Measurements

Every number the other notes quote, where it came from, and how to reproduce it. These are headless Chrome runs with SwiftShader (software GL) on the development Mac, 2026-10-09. Times are wall-clock for that setup. On a real GPU the GPU side is faster, but the CPU side (`classifyCPU` over hundreds of millions of cells) dominates either way.

## Test suites (final page)

| Suite | Command | Result | Time |
|---|---|---|---|
| CPU invariants | `npm test` | 13 / 13 pass | 1.6 s |
| Lockstep, full matrix | `node --test --test-concurrency=1 test/browser/lockstep.test.js` | 13 / 13 pass | 74 s |
| Lockstep, quick | `TESTBED_QUICK=1 …lockstep.test.js` | 13 / 13 pass | ~20 s |
| UI | `node --test test/browser/ui.test.js` | 4 / 4 pass | 15 s |
| `?selftest` in the page (quick) | open the URL | ok: 41,148,160 cells, 5,111,808 rays | 17.6 s |

## Classify probe: radix 4, full matrix

| axis | cases | cells | mismatches | ms |
|---|---|---|---|---|
| shell subsets | 525 | 24,888,000 | 0 | 4,579 |
| Td tetrahedra | 280 | 13,273,600 | 0 | 2,414 |
| convex polyhedra | 56 | 2,654,720 | 0 | 1,691 |
| graph-directed | 42 | 1,991,040 | 0 | 418 |
| symmetry groups | 4,900 | 232,288,000 | 0 | 44,625 |
| seed scan | 840 | 39,820,800 | 0 | 7,638 |
| **total** | **6,643** | **314,916,160** | **0** | ~61 s |

The same probe on the **base-3** page (M1, full matrix) covered 81,590,275 cells with 0 mismatches. Every cell counts as one comparison of three values: size, rejecting plane and solid extent.

## Trace probe: radix 4, final page

Every row of every axis, L = 2, 4, 6, 7, three cameras (two orbits, one inside), 64×64 rays each. The groups axis traces different rules in quick and full runs (its first setting differs), so totals differ slightly between the two.

**Full run, per axis:**

| axis | rays | same | graze | bad | truncated | p50 | p99 | p99.9 | max | > 384 |
|---|---|---|---|---|---|---|---|---|---|---|
| shell subsets | 1,474,560 | 1,474,280 | 280 | 0 | 0 | 2 | 32 | 58 | 143 | 0 |
| Td tetrahedra | 786,432 | 786,320 | 112 | 0 | 0 | 3 | 35 | 67 | 513 | 2 |
| convex polyhedra | 393,216 | 393,161 | 55 | 0 | 0 | 2 | 31 | 72 | 705 | 4 |
| graph-directed | 294,912 | 294,864 | 48 | 0 | 0 | 2 | 48 | 89 | 200 | 0 |
| symmetry groups | 983,040 | 982,985 | 55 | 0 | 0 | 5 | 36 | 58 | 148 | 0 |
| seed scan | 1,179,648 | 1,179,411 | 237 | 0 | 0 | 3 | 25 | 39 | 89 | 0 |

**Quick run, all axes, by level** (`node test/browser/explain.mjs '{"kind":"trace","full":false}'`):

| L | side | rays | graze | truncated | max steps |
|---|---|---|---|---|---|
| 2 | 16 | 1,277,952 | 66 | 0 | 32 |
| 4 | 256 | 1,277,952 | 5 | 0 | 374 |
| 6 | 4,096 | 1,277,952 | 195 | 0 | 703 |
| 7 | 16,384 | 1,277,952 | 658 | 0 | 705 |

Overall: p50 3, p99 30, p99.9 60, max 705. 6 rays of 5.1M exceed 384 steps, the default quality: about one pixel in 850,000. v3's comment had said "~0.003% of rays exceed 384" for base 3, about one in 30,000.

Grazes grow with L, as they should: smaller cells against the same float32 point rounding.

## The tracer fix

Quick-matrix trace cases throughout; details in [tracer-cell-carry.md](tracer-cell-carry.md).

| page | truncated | graze | bad |
|---|---|---|---|
| base 3, v3 tracer | 8,681 | 2,094 | 1 (a graze, under the first rule) |
| base 3, cell carry | 0 | 196 | 0 |
| radix 4, v3 tracer | 480,794 | 1,642 | 0 |
| radix 4, cell carry | 0 | 924 | 0 |

Radix 4 with the v3 tracer, truncated by level: L=4 17, L=6 41,632 (3.3%), L=7 439,145 (34.4%).

## Mutation checks

Tables in [lockstep-verification.md](lockstep-verification.md#mutation-check-does-it-actually-catch-things). Base 3: 5 of 5 caught by lockstep. Radix 4: 6 of 6 caught by at least one suite, including the shared bug that only the CPU invariants can see.

## Content numbers (from `npm test` diagnostics)

- Shell sizes 8 / 24 / 24 / 8; 15 rows, all stabiliser 48.
- Td: 8 orbits on 64 digits (4, 4, 4, 4, 12, 12, 12, 12); 240 rules with stabiliser exactly Td; 120 chiral pairs. Axis rows k = 60, 52, 36, 36, 28, 28, 12, 4.
- Sierpinski tetrahedron at radix 4: mask `0069690069000069`, k = 16, stabiliser 24, shells O/F/E/V = 0/12/0/4.
- Graph λ and dimension: the table in [radix4-axes.md](radix4-axes.md#3-graph-directed).
- `··EV/OFEV` at L=3: 90,112 voxels against a smallest product superset of 131,072 (base 3: 11,640 against 14,580).
- Polyhedra at L=3: octahedron 43,648; tetrahedron 87,424; cuboctahedron 218,496; truncated octahedron 131,072; rhombic dodecahedron 68,672; square pyramid 176,832; triangular prism 198,656; hexagonal prism 49,152.

## Frame rate (headless, indicative only)

`node test/browser/shots.mjs <page> <tag>`: 1100×760, orbit held, HUD fps after 2.5 s per axis. SwiftShader caps at 60.

| axis | v3 (L 1..6) | v4 (L 1..5) |
|---|---|---|
| shells, Td, graph, groups, seed | 60 | 60 |
| convex polyhedra | 34 | 35–38 (two runs) |

The two pages draw different column counts at different sides, and software GL isn't a GPU, so this only says the port didn't make anything dramatically slower. Polyhedra are the slow axis in both because plane rows bypass the brick path (ifsandwhats.md §3). A real-GPU comparison is in [follow-ups.md](follow-ups.md).

## Build cost

The HUD's `build` line on the polyhedra axis: 579 ms while polyhedron counts ran to L=5 (1M columns per row), and 53 ms after restoring v3's L ≤ 4 cutoff (65K columns × up to 12 planes × 8 rows, on first visit; the counts are cached after that). Other axes: 1–5 ms.
