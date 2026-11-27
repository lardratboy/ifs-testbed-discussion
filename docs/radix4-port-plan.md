# Plan: port the contact sheet to radix 4

Step 1 of [ifsandwhats.md §11](ifsandwhats.md): port the testbed to radix 4 (two binary levels per testbed level), keep every contact-sheet axis working, and keep `classifyCPU` in lockstep with the shader.

The tool is **radix 4 per testbed level**, not radix 2, because a 4³ node keeps the testbed's axes alive. It has four Oh orbits, which gives the shells axis, and the Td split, which gives the Td axis. A single 2³ level has one orbit, and its only invariant rules are "all" and "none" (ifsandwhats.md §10.2).

Guiding rules, borrowed from block-showroom's `refactorplan.md`:

1. **v3 does not change.** ifsandwhats.md cites its line numbers. The port lives in `sol-v4-tower-contact-sheet.html`.
2. **Build the checker before the port.** Build the checker on the base-3 page first, show it passes there and fails when broken on purpose, and only then change the radix.
3. **Every axis must work at the end**, with numbers to show for it.

---

## Decisions

| # | Question | Decision | Why |
|---|---|---|---|
| D1 | Digit order inside a 4³ node | **Morton, octant-major**: `d = 8·octant(q>>1) + octant(q&1)` | Byte k of a 64-bit rule is the octree child mask of coarse octant k, so a radix-4 rule *is* two octree levels. That's what the hash-cons experiment (step 2) and the binary engine want ([radix4-addressing.md](radix4-addressing.md)) |
| D2 | Edit v3 or new file | **New file, v3 kept** | Line numbers in ifsandwhats.md |
| D3 | Which Td rows | **The 8 that mirror base 3**: O, F, E each whole or absent, plus one corner tetrahedron | At 4³ Td splits every shell, giving 120 chiral pairs. k no longer identifies a pair, so v3's selection code would have silently dropped rows ([radix4-axes.md](radix4-axes.md#td-tetrahedra)) |
| D4 | Test scaffolding | `test/` + `package.json` here, harness borrowed from block-showroom | Zero dependencies, same conventions as the sibling |
| D5 | 64-bit mask representation | `[lo, hi]` uint32 pairs everywhere; `uvec2` in GLSL | One representation. A rule stack uploads with `uniform2uiv` as it is. BigInt would be too slow in `classifyCPU`'s 16M-cell loops |
| D6 | Permalink format | `?t=r4.<L>.<hex16>…`; v3 links are recognised and refused with a message | A v3 link must never decode as a different radix-4 shape |
| D7 | Default levels | L = 1..5, cap 7, floor 2 | L=5 is side 1024, the closest to v3's default 729. 4⁷ = 16384 fits the probe's 16-bit cell fields |

## Milestones

### M1: the checker, on the base-3 page

- [x] Split the fragment shader into `GLSL_HEAD`, `GLSL_CLASSIFY`, `GLSL_TRACE` and `GLSL_SHADE`. The renderer and both probes compile the same classifier text.
- [x] `uniformsOf(prog)` and `bindRow(U, …)`: one place binds a row's uniforms for any program, so the probes test the packing as well.
- [x] Classify probe (RGBA32UI target, one cell per fragment) and trace probe (the sheet's own rays).
- [x] `solidExtentCPU` (new; v3 had no CPU mirror) and `traceCPU` (a float64 reference ray walk).
- [x] `towerSelftest()`, `towerSelftest.explain()` and `?selftest`.
- [x] `test/browser/harness.js` (from block-showroom) and `test/browser/lockstep.test.js`.
- [x] Base 3: classify agrees exactly (82M cells). **Trace found 8,681 rays stuck at the step budget**, a v3 bug, so the tracer fix was pulled forward ([tracer-cell-carry.md](tracer-cell-carry.md)).
- [x] Mutation check on base 3: 5 planted bugs, 5 caught.

### M2: port the core

- [x] Addressing: `RADIX`, `DIGITS`, `digitOf`, `DIGIT_Q`, `centreOf`, `digitOfCentre`, plus GLSL `digitOf`.
- [x] Mask helpers: `maskHas`, `stackHas`, `maskSet`, `popcount`, `maskEq`, `maskHex`, `maskFromHex`, plus GLSL `has64`.
- [x] Classifier: `4S − A·e` with `e = 2q − 3`, in `classify`, `solidExtent`, `classifyCPU` and `solidExtentCPU`.
- [x] Bricks: 16³ (128 words) and successors (512 words). `brickIndex` goes through `DIGIT_Q`.
- [x] Uniforms: `uRules` / `uGraphKeep` as `uvec2[8]`, `uGraphNext` as `uvec4[16]`.

### M3: port the axes

- [x] Shells (8/24/24/8), Td (8 rows, explicit construction), polyhedra (unchanged data).
- [x] Graph systems: λ computed by `graphLambda` and rows re-sorted. The product-set claim was re-checked, and it now names the row it is true for.
- [x] Groups: 64 centres, folded-coordinate jitter, `fieldAt` on integer centres. Seed scan over 64 digits. Depth modes on mask pairs.
- [x] `test/core.test.js`, the CPU invariants (12 tests).

### M4: tracer and trace probe

- [x] Integer cell carry on both tracer paths (already done in M1, on base 3).
- [x] Trace probe at L = 2, 4, 6, 7: 0 bad, 0 truncated.
- [x] Measured radix 4 *without* the fix: 480,794 truncated rays. The fix was not optional.
- [x] LMAX cap stays at 7.

### M5: surface and notes

- [x] HUD, labels (`bimo` on L=1), JSON export (radix and digit order recorded; real counts for graph and polyhedron rows), OBJ, permalinks.
- [x] `test/browser/ui.test.js`: permalinks, a v3 link, JSON, OBJ, the isolated label, level keys.
- [x] Screenshots of every axis, v3 and v4 (`docs/images/`).
- [x] These notes, `CLAUDE.md` and `test/smoke.md`.
- [x] ifsandwhats.md: a Revision 6 line and a §11 Q18 status update only. v3 line references are untouched.

---

## Where the work departed from the plan

| Plan said | What happened | Why |
|---|---|---|
| Floor the step epsilon at `t·2⁻²¹` | **Integer cell carry** on both tracer paths instead | The stalled rays at L=6 already had an epsilon of 11 float steps of t. The stall is per axis: `eps·|d[a]|` falls below the rounding of the point when the ray leaves through a face it barely moves along. A larger epsilon doesn't fix that; carrying the cell does ([tracer-cell-carry.md](tracer-cell-carry.md)) |
| Do the epsilon fix in M4, after the port | Done in M1, on base 3 | The trace probe found the bug in v3's behaviour. Fixing it first gives before/after numbers for the fix alone, separate from the radix change |
| Graph λ "computed at build time" | Computed by **shifted** power iteration (`M + I`) | Plain power iteration returned 8.0 for the periodic system `O···/·F··` (true root √192 ≈ 13.856). The CPU invariants caught it ([port-log.md](port-log.md)) |
| Polyhedron HUD counts up to L=5 | Kept v3's L ≤ 4 | L=5 took ~580 ms per polyhedron row on every switch to that axis |
| Trace "graze" = short chord through the missed cell | Graze = the exact ray never gets more than 0.05 cell **inside** the missed cell (or passes within 0.05 of the shader's cell) | A ray running almost parallel to a face can have a long chord yet sit 0.0005 cell from the face the whole way ([lockstep-verification.md](lockstep-verification.md#trace-probe)) |

## Not done, on purpose

- The other 112 Td chiral pairs (a split core is a Sierpinski tetrahedron one binary level down). See [archive/follow-ups.md](archive/follow-ups.md).
- No shift-based addressing (`>> 2k` in place of `/ 4^k`). Integer division by a power of two is already exact, and the readable form keeps `classify` and `classifyCPU` line-for-line comparable. That optimisation belongs to the engine.
- No backport of the tracer fix to v3 (D2). The bug is documented, and v3 still shows it at L=6–7.
