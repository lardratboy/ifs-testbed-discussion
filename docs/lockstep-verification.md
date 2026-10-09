# Keeping `classifyCPU` in lockstep with the shader

`classifyCPU` is the testbed's oracle. HUD voxel counts, OBJ export and every Node test trust it, and ifsandwhats.md plans to make it the streaming engine's reference too. It is only worth that while it gives the same answer as the GLSL `classify()` the contact sheet actually draws with, *and* that answer is right. Those are two different claims, and they need two different kinds of test.

| Claim | Who checks it | Where |
|---|---|---|
| **A. The CPU side is right** | CPU invariants: independent counts and geometry that never call `classifyCPU`'s logic | [test/core.test.js](../test/core.test.js), `npm test`, 1.6 s |
| **B. The GPU agrees with the CPU, exactly** | the classify probe | `towerSelftest`, [test/browser/lockstep.test.js](../test/browser/lockstep.test.js) |
| **C. The tracer hits the right cells** | the trace probe, against a float64 reference walk | same |

Agreement alone (B) passes a bug that both sides share. Correctness alone (A) says nothing about the shader. The [mutation check](#mutation-check-does-it-actually-catch-things) below shows each kind of bug being caught by the suite meant for it.

## How the probes share code with the renderer

The fragment shader is assembled from strings, so the probes compile **the same classifier text** the sheet runs:

```
FRAG                = GLSL_HEAD + GLSL_CLASSIFY + GLSL_TRACE + GLSL_SHADE    (the contact sheet)
PROBE_CLASSIFY_FRAG = GLSL_HEAD + GLSL_CLASSIFY + GLSL_PROBE_CLASSIFY
PROBE_TRACE_FRAG    = GLSL_HEAD + GLSL_CLASSIFY + GLSL_TRACE + GLSL_PROBE_TRACE
```

A probe with its own copy of `classify()` would only prove the copy right. This is stratum-showroom's "one string, interpolated" habit (ifsandwhats.md §9.4).

All three programs also bind a row's uniforms through **one function**, `bindRow(U, rules, L, row)`. So the probe tests the JS packing as well: `uniform2uiv` for the mask pairs, the `uvec4` successor table, the brick textures and the solid tails. The mutation that moved a single nibble in `packGraph` was caught this way.

Uniforms a program doesn't use are optimised out, and their locations come back `null`. `gl.uniform*(null, …)` is a no-op, so `bindRow` doesn't need to know which program it's feeding.

## B. Classify probe

`GLSL_PROBE_CLASSIFY` reads one cell per fragment from an `RGBA32UI` texture and writes four values to an `RGBA32UI` target:

```
(classify(c) size,  rejPlane + 1,  solidExtent(c),  0xC0DE)
```

`readPixels(RGBA_INTEGER, UNSIGNED_INT)` reads them back, and every cell is compared with `classifyCPU` / `solidExtentCPU`. The `0xC0DE` tag proves the fragment ran. A failed compile or a wrong viewport leaves zeros, and zeros would otherwise read as "occupied, no plane".

**The bar is exact.** The classifier is integer arithmetic end to end: digits, residuals, clamps and brick bits. So there are no rounding differences to forgive, and one differing cell is a bug.

**Cells.**
- Every cell when S³ ≤ 262,144, which means L ≤ 3: 64, 4,096 and 262,144 cells.
- Above that, a seeded sample of 16,384 cells:
  - half uniform;
  - a quarter (or a half, on rows without planes) with **extreme digits**, each base-4 digit 0 or 3 with 70% probability, to hit node faces and corners;
  - on polyhedron rows, the last quarter **straddles a plane**: the plane is solved for one axis at a random column, then shifted ±1.

**Settings matrix** (`selftestMatrix(full)`):

| axis | settings (full) | quick |
|---|---|---|
| shells, Td, seed scan | depth × g48 ∈ {uniform/0, twist/13, twist/47, alternate/0, cascade/0}; seed scan × seeds {42, 7} | uniform/0, twist/13 |
| groups | the same 5 × 7 fields × densities {0.22, 0.55} | 2 fields, density 0.44 |
| polyhedra, graph | one pass: depth, g48 and seed don't touch them | same |

Every row is tested at every level L = 1..7. That is 6,643 cases and **314,916,160 cells** in the full run (~61 s on software GL, mostly `classifyCPU`).

## C. Trace probe

`GLSL_PROBE_TRACE` casts the sheet's own ray for each pixel of a 64×64 viewport: the same `rayDir()` and the same `traceTower()`. It writes hit, truncation, step count, hit cell and `floatBitsToUint(t)`.

The reference is `traceCPU()` in the page core, written to be **independent of the shader's float32 arithmetic**:
- positions are float64;
- the crossed cell is carried as an integer on the exit axis and never re-derived from a rounded point;
- there is no epsilon and no convexity shortcut.

It does skip empty subcubes using `classifyCPU`'s extent, because a cell-by-cell walk at L=7 is about 50K classifications per ray. That leans on `classifyCPU`, which A and B verify on their own. It starts from the same float32 camera values the shader receives (`Math.fround`).

**Cameras:** two orbits outside the cube, plus one eye *inside* it (radius 0.5 around an off-centre target). The inside camera exercises the exit-solid path and `solidExtent`. **Levels:** L = 2, 4, 6, 7. **Rows:** every row of every axis, under the first uniform and the first twisted setting.

**Grazes.** Float32 rays can legitimately pick a neighbouring cell where they graze an edge or run almost parallel to a face. A mismatch is excused (counted as a *graze*, not a failure) only when the exact ray comes within `GRAZE = 0.05` cell of the boundary in question:

- **near:** the shader's cell is occupied, and the exact ray hits that cell grown by 0.05;
- **clip:** the exact ray misses the cell the shader missed, once that cell is shrunk by 0.05. In other words, the exact ray never gets more than 0.05 inside it.

When both rays hit, the shader's cell must also not lie *beyond* the exact hit by more than the graze tolerance. Otherwise the shader skipped something real.

The first version measured "clip" as a short chord through the missed cell. It reported one "bad" ray that `towerSelftest.explain()` showed was a graze: `d.x = 4.5e−4`, with the ray sitting about 0.0005 cell from an x face for a long run. Float32 walked the neighbouring column and surfaced 120 cells further on. The chord was long, but the ray was never more than 0.0005 inside. The shrunken-box test captures that; the chord test didn't.

**The bar:** no *bad* rays, and no *runaway* reference walks. Grazes and per-level step statistics are reported, not failed.

## A. CPU invariants

[test/core.test.js](../test/core.test.js) loads the page's pure core into Node. [test/load-core.js](../test/load-core.js) slices the script between the `TOWER CORE (pure) BEGIN/END` marker lines, as block-showroom did before its Phase 2. The tests:

| Test | Independent of `classifyCPU` because… |
|---|---|
| digits: bijection, Morton layout | checks `digitOf` against the octant definition |
| masks: bits 31 and 63, hex, permalinks | round-trips; a v3 link is recognised |
| shells: 8/24/24/8, 15 subsets × stabiliser 48 | orbit sizes from `centreOf` |
| `transformRule` is a group action | composes like `mulE`; preserves popcount |
| Td: 8 orbits, 240 stab-24 rules, the 8 rows' stabiliser is exactly Td | element-by-element against `TD.els` |
| the Sierpinski tetrahedron's mask and shells | construction by octant parity |
| group rules are `g48⁻¹·G·g48`-invariant (10 groups × 7 fields × 2 densities × 3 g48) | `transformRule` only |
| rule stacks: brute count = product of popcounts = `enumerateVoxels` (6 rules × 4 depth modes, L ≤ 3) | product formula and enumeration walk kept digits |
| graph: brute count = `countGraphVoxels`; λ = growth `√(N₈/N₆)` | transfer-matrix count |
| `··EV/OFEV` is not a product set (90,112 vs 131,072 at L=3) | reachability per level |
| polyhedra: every cell at L ≤ 3 vs a **direct exact centre test** and `countPolyhedronVoxels` | plain geometry; z-intervals |
| `solidExtentCPU` never claims an extent holding an empty cell | sampled inside every claimed block |
| compiled 16³ bricks = `classifyCPU` (rule rows and graph rows, L = 2..5) | a CPU copy of the GLSL brick path reading the uploaded words |

## Mutation check: does it actually catch things?

Each line is one deliberate bug planted in a throwaway copy of the page (`_mut_*.html` at the repo root, deleted afterwards). Both suites were then pointed at it with `TESTBED_PAGE`.

**Radix 4 (the final page):**

| Planted bug | Where | `npm test` (13) | Lockstep classify (axes that failed) |
|---|---|---|---|
| `A.z*e.y` typo in the plane step | GLSL only | pass | polyhedra |
| row-major digits `qx + 4qy + 16qz` | `classifyCPU` only | **3 fail** | shells, Td, graph, groups, seed |
| plane step `4S − 2·A·e` | **both sides** | **2 fail** | *none* (both sides agree) |
| brick index `x + 16z + 256y` | JS brick compiler | **1 fail** | groups, seed |
| successor nibble shifted in `packGraph` | JS uniform packing | pass | graph |
| `has64`: `d <= 32` picks the wrong word | GLSL only | pass | shells, Td, graph, groups, seed |

*(These ran with 12 core tests; the Sierpinski test was added after.)*

**Base 3 (M1, before the port), lockstep only:** a plane typo in GLSL was caught on polyhedra; digit order in `classifyCPU` on groups and seed; brick index on groups and seed; a solid-tail off-by-one on polyhedra; graph packing on graph. 5 of 5.

Three things to read from this:

- **The shared bug is the reason A exists.** Lockstep cannot see a mistake both sides make. The polyhedron geometry test can.
- **Symmetric content hides orientation bugs.** Shells and Td are invariant under axis swaps, so a swapped brick index or digit order can pass them. The asymmetric axes (groups, seed scan) catch it. That is a good reason the selftest runs every axis rather than a few rows.
- **Probing `solidExtent` was worth it.** Graph rows classify through bricks. `uGraphNext` is only read by `solidExtent`, so without the third output channel the packing bug would have gone unseen.

## Running it

```
npm test                                   # A
npm run test:browser                       # B and C, plus the UI tests (headless Chrome, software GL)
TESTBED_QUICK=1 npm run test:browser       # short matrix, ~20 s
TESTBED_PAGE=other.html npm test           # point either suite at another copy of the page
node test/browser/explain.mjs '{"kind":"trace","axes":[5],"full":false}'
                                           # print a report and explain its first bad/truncated entries
```

In a real browser, open `sol-v4-tower-contact-sheet.html?selftest` (quick) or `?selftest=full`. A toast gives the result, the console has the report, and `window.__selftest` holds it. From the console:

```js
const r = await towerSelftest({ kind: 'classify', axes: [2], levels: [5] });
await towerSelftest.explain(r.classify.first[0]);   // one cell, both answers
```

Running it on a real GPU matters. The headless tests use SwiftShader, and an integer bug that only one driver has would only show up there.

## When you change the classifier

1. Change `classify()` (GLSL) and `classifyCPU()` together, line for line. They are written to read side by side.
2. If you touch `solidExtent`, the brick path or the packing, change the mirror (`solidExtentCPU`, `classifyBricksCPU` in the core test, `bindRow`).
3. Run `npm test`, then `npm run test:browser`.
4. If you add a new kind of row, add it to `buildRows`. The probe picks up every row automatically. Then give it an **independent** count in `core.test.js`, the way polyhedra have `countPolyhedronVoxels` and graphs have `countGraphVoxels`. Lockstep alone can't tell you the new row is right.
