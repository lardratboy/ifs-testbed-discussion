# ifs-testbed-discussion

The IFS tower contact sheet and the design discussion around turning it into a streaming voxel engine. `ifsandwhats.md` is the living design doc; its §11 tracks every open question.

- `sol-v3-tower-contact-sheet.html`: the **base-3** testbed. **Do not edit it.** ifsandwhats.md cites its line numbers.
- `sol-v4-tower-contact-sheet.html`: the **radix-4** port (two binary levels per level, Morton digits). This is the working page.
- `docs/`: notes on the port. Start at `docs/README.md`.

Single-file pages, no build step, no dependencies. Serve the folder over HTTP.

## Commands

- `npm test`: CPU invariants for v4's pure core under Node (`test/core.test.js`, ~2 s). `test/load-core.js` slices the script between the `TOWER CORE (pure) BEGIN` and `END` marker lines and evaluates it, so **keep that slice free of DOM and gl at load time**.
- `npm run test:browser`: headless Chrome with software GL, no dependencies (`test/browser/harness.js`, borrowed from ../block-showroom). Two files:
  - `lockstep.test.js` drives the page's `towerSelftest()`: the classify probe must agree with `classifyCPU` **exactly**, and the trace probe may have no bad rays (~75 s; `TESTBED_QUICK=1` for ~20 s);
  - `ui.test.js` covers permalinks, exports and keys.

  Skips if Chrome isn't found (`TESTBED_CHROME=/path`, `=0` to skip).
- `TESTBED_PAGE=<file>` points either suite at another copy of the page (used for mutation checks).
- `node test/browser/explain.mjs '<towerSelftest opts JSON>'`: print a report and explain its first failures.
- `node test/browser/shots.mjs <page> <tag>`: screenshot every axis into `docs/images/`.
- `npm run serve`, then `http://localhost:8000/sol-v4-tower-contact-sheet.html`. Add `?selftest` (quick) or `?selftest=full` to run the probes on this machine's real GPU.

## Rules

- **`classify()` (GLSL) and `classifyCPU()` change together, line for line.** The same goes for `solidExtent` / `solidExtentCPU`, `classifyBricks` / the brick compiler, and `bindRow` / the pack functions. Run both suites after any change. `docs/lockstep-verification.md` explains why lockstep alone is not enough: a bug both sides share passes it.
- **Digit order is Morton, octant-major**, decided in `digitOf` / `DIGIT_Q` / `centreOf` (JS) and `digitOf` (GLSL) only. Never compute a digit any other way.
- **64-bit masks are `[lo, hi]` uint32 pairs**; rule stacks are `Uint32Array(2*MAXL)`. End every write with `>>> 0`.
- A new kind of row needs an **independent** count or geometry check in `core.test.js`, not just lockstep.
- Comment like the rest of the file: a prose block that says *why*, the number that was measured, and the trap that was hit.
- Keep notes in `docs/` as you go. The user studies them afterwards.

## Architecture notes

- The fragment shader is assembled from `GLSL_HEAD + GLSL_CLASSIFY + GLSL_TRACE + GLSL_SHADE`. The probes reuse the same pieces, so they test what the sheet runs.
- `uniformsOf(prog)` + `bindRow(U, rules, L, row)` bind a row for any program. Uniforms a program doesn't use come back `null`, which is harmless.
- `traceTower` carries the current cell as an integer across faces. Don't go back to re-deriving it from `floor(o + t·d)`: that stalls rays (`docs/tracer-cell-carry.md`).
- Public surface: `towerSelftest(opts)`, `towerSelftest.explain(entry)`, `window.__selftest`, `?selftest[=full]`, `?t=r4.<L>.<hex16>…` permalinks (v3's base-36 links are refused with a message).
