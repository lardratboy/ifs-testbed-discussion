# Port log

What happened, in order, including the wrong turns. Dates are 2026-10-08/09.

## Setup

- Read ifsandwhats.md (§10, §11) and all of v3. Planned the port and got approval on four decisions: Morton digits; a new v4 file, keeping v3; the 8 Td rows that mirror base 3; a `test/` folder borrowing block-showroom's harness.
- Read the siblings for idioms: block-showroom's `CLAUDE.md`, `refactorplan.md`, `test/` (node:test, a zero-dependency CDP harness, a `load-core.js` that sliced the core out by markers before its Phase 2, `smoke.md`); stratum-showroom's `CLAUDE.md` and its one-string shader habit.
- `cp sol-v3… sol-v4…`. v3 has not been touched since; `cmp` against a pristine copy confirms it.

## M1: the checker, still base 3

1. Split `FRAG` into `GLSL_HEAD` / `GLSL_CLASSIFY` / `GLSL_TRACE` / `GLSL_SHADE`, plus two probe mains. Moved `safeDir` into the trace piece, and added `rayDir()` so the trace probe casts the sheet's exact rays.
2. Added the `TOWER CORE (pure) BEGIN/END` markers, `solidExtentCPU` (v3 had no CPU mirror of it) and `traceCPU`.
3. Replaced the 17 `getUniformLocation` constants with `uniformsOf(prog)` and pulled `bindRow()` out of `drawOne()`, so the probes bind rows exactly as the sheet does.
4. Wrote `towerSelftest`, `lockstep.test.js` and the harness. First quick run: 17 s; classify exact on every axis.
5. **Trace found two things.**
   - 8,681 rays at the step cap. `explain()` showed an ordinary-looking ray at L=6 with the epsilon at 11 float steps, so this was not the failure the plan predicted. The diagnosis: `floor(o + t·d)` returning the cell just left, when the exit-axis direction component is small. Fix: carry the cell as an integer on both paths, as v3 already did on its exit-solid path. → 0 truncated. ([tracer-cell-carry.md](tracer-cell-carry.md))
   - One "bad" ray, 120 cells from the exact hit. `explain()` showed `d.x = 4.5e−4`: the ray sits about 0.0005 cell off an x face for a long run. The graze rule was wrong, not the shader. Changed "clip" from *short chord* to *never more than GRAZE inside* (a shrunken box).
6. Full base-3 run: 82M cells, 0 mismatches; 0 bad, 0 truncated. Mutation check: 5 of 5 caught.
7. Took a snapshot of this state (base 3 + checker + fix) in the session scratchpad.

## M2–M3: the port

8. Addressing and masks (`digitOf`, `DIGIT_Q`, `centreOf`, `maskHas`/`maskSet`/`popcount`/…, with GLSL `digitOf`/`has64`).
9. GLSL classifier: `4S − A·e`, `e = 2q − 3`, 16³ bricks, `uvec2` masks, `uvec4` successor table.
10. JS core: shells, Td (explicit construction), graph systems, bricks, `classifyCPU`, `solidExtentCPU`, the counters, fields, group rules, seed scan, depth modes, enumeration, permalinks.
11. Host: zero buffers resized, `uniform2uiv`/`uniform4uiv`, row building, labels, HUD, exports, import (with v3-link detection).
12. First radix-4 lockstep run: **0 mismatches on 41M cells, 0 truncated rays, first try.** That only proves agreement, so next:
13. `load-core.js` and `core.test.js`. While writing the graph tests, the λ numbers showed `O···/·F··` at **λ = 8.0**, while the closed form says √192 ≈ 13.856. The system is periodic (A → B → A), so its matrix has eigenvalues ±√192, and plain power iteration oscillates between the two two-step ratios. Fixed with a shift (iterate `M + I`, subtract 1). My comment had called the matrices "primitive"; that was wrong, and the comment now says why. The test that pins it compares λ with `√(N₈/N₆)`.
14. The same numbers showed that `O···/·F··` *is* a product set (count = product superset), so the comment now names the row the "not a product set" claim is true for: `··EV/OFEV`, 90,112 vs 131,072.
15. Mutation check at radix 4, including a bug planted on **both** sides (`4S − 2·A·e`). Lockstep passed it, as designed; the polyhedron geometry test failed it. 6 of 6 caught.
16. Full radix-4 run: 315M cells, 0 mismatches. Trace: 0 bad, 0 truncated.

## M4: was the fix needed at radix 4?

17. Spliced v3's tracer into a copy of the final page. My first attempt used the scratchpad snapshot, which was taken *after* the fix, so it measured nothing new: the identical numbers gave it away. The second attempt took v3's function from v3 itself: **480,794 truncated rays, 34% at L=7.** The fix was not optional.

## M5: surface, pictures, notes

18. Screenshots of every axis, v3 and v4. Saw two things to fix:
    - the `16³ brick` column label clipped in narrow cells (back to just `bimo` on L=1);
    - a 579 ms `build` on the polyhedra axis (restored v3's L ≤ 4 cutoff for HUD polyhedron counts).
19. `ui.test.js`: permalinks, a v3 link, JSON, OBJ, the isolated label, level keys. Its first run failed on my own helper (DevTools rejects `text: 'Escape'`).
20. `?selftest` made quick by default; `?selftest=full` for everything.
21. While writing [radix4-axes.md](radix4-axes.md) I claimed the radix-4 Sierpinski tetrahedron "needs a split core". Checked before publishing: it's **one corner tetrahedron plus half of F**, mask `0069690069000069`, with no core cells. Fixed the page comment and the note, and added a core test that pins it.
22. Corrected my claim that the trace probe's 16-bit cell packing limits S to 4⁷. It holds up to 65535, so 4⁸ fits.

## Things the tests caught that I got wrong

| What | Caught by |
|---|---|
| graph λ by plain power iteration (periodic system) | core test: λ vs measured growth |
| the "not a product set" claim attached to a product set | computing the superset for every row |
| graze rule based on chord length | `explain()` on the one "bad" ray |
| splicing the wrong tracer into the no-fix measurement | results identical to the fixed page |
| Sierpinski = "split core" | computing its shell decomposition |
| `text: 'Escape'` in a test helper | the UI test itself |
