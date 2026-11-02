# ifs-testbed-discussion

The IFS tower contact sheet and the design discussion around turning it into a streaming voxel engine. `ifsandwhats.md` is the living design doc; its §11 tracks every open question.

- `sol-v3-tower-contact-sheet.html`: the **base-3** testbed. **Do not edit it.** ifsandwhats.md cites its line numbers.
- `sol-v4-tower-contact-sheet.html`: the **radix-4** port (two binary levels per level, Morton digits). This is the working page.
- `dag-core.js`: a pure ES module (no DOM, no imports): hash-consed binary voxel DAG, Oh-labelled classes (SSVDAG), census. The seed of ifsandwhats.md §8.5 step 1.
- `chunk-core.js`: a pure ES module (imports only `dag-core.js`): `expandChunk` turns one 64³ chunk of a DAG at a given lod into 4-byte instance records (Morton cell, face mask, 8³-brick Oh pose). ifsandwhats.md §8.5 step 3. Its `lodRule` option (step 3b, Q6) picks which coarse cells are drawn, from `createCounts` voxel counts. The default `'any'` is step 3's behaviour; **`'adaptive'` is the decided rule for coarse lods**. Its `colour` option (step 6) adds `attrs`, one word per record (seam tail included): the field at a voxel, or the count-weighted mean under a coarse cell, descending `meanDepth` levels (`cellAttr`).
- `chunk-glsl.js`: `GLSL_DECODE`, the record decode every shader prepends (moved out of chunk-viewer in step 4), and `GLSL_ATTR`, the attribute word's decode (step 6).
- `attr-core.js`: pure, no imports: **Q13's attribute word** (step 6): 32 bits, RGBA8 bytes, colour in the high 6 bits of R, G and B, the rest reserved (written 0, ignored on read). `packAttr`, `attrRGB`, `attrOf8`.
- `colours.js`: the colour field each world names. A snapshot carries a descriptor (`{ kind: 'shape' | 'row', … }`), and `colourOf(desc)` turns it into a field on whichever side asks (workers can't receive functions). Shape colours live beside the shapes in `experiments/shapes.mjs`.
- `chunk-viewer.html`: draws those records as instanced cubes in raw WebGL2, decoding the centre in the vertex shader. `?selftest` runs its decode probe.
- `stream-core.js`: a pure ES module (imports `dag-core.js`, `chunk-core.js`): the **chunk virtualiser** of ifsandwhats.md §8.5 step 4. `selectChunks` (the distance-refined cut of 64³ chunks), `coverOf` (what to draw from what is resident), `createStreamer` (job order, admission under budgets, LRU eviction), `createJobRunner` (one `expandChunk` on a `worldSnapshot`), `clearance`. §2b, `chooseKinds`: **raster or ray per chunk, by density** (cubes per footprint pixel, with hysteresis; docs/ray-depth-plan.md), against a threshold linear in the chunk's occupancy (`rayDensity` empty → `rayDensityFull` full, fitted to the real-GPU benches; docs/path-occupancy.md). `recordCount` is the cubes drawn, seam tail left out. A chunk resident in the wrong kind is drawn until its replacement arrives; nothing flushes the cache.
- `stream-pool.js` + `chunk-worker.js`: the browser threads under a streamer (block-showroom's `GenerationPool`, minus every decision).
- `ray-core.js` (pure) + `ray-glsl.js`: the **ray path** (§8.5 step 5), off by default in the viewer (`?ray=<lod>`). Chunks at lod ≥ `rayLod` are pages (8³ brick grid + deduplicated 8³ bricks); `GLSL_RAY` marches the cover tree. `classifyPagesCPU` / `traceCPU` are the CPU twins, reading the textures' exact layout. Both tracers take a `tMax`: the viewer draws the raster offscreen with a depth texture, and each ray stops at the raster's depth (`GLSL_RAY_BOUND` in the viewer; the canvas has no MSAA). The ray pass runs only on the pixels a stencil marks: the traced chunks' boxes, depth-tested by hand against the raster (`markTraced`, docs/stencil-pass.md). Step 6 adds each page's attribute block (per brick: a 16-word shown mask, then a word per shown cell) in a global heap (`createHeap`), found through a `pageAttr` texture; `attrAtCPU` / `GLSL_RAY_ATTR` read a hit's word.
- `stream-viewer.html`: flies through big worlds (testbed rows to L = 8, shapes to D = 12) through the streamer. `?selftest` runs `streamSelftest()`.
- `testbed-rows.js`: pure: `sliceCore(html)`, `rowsOf`, `automatonOf`. `automatonOf` mirrors `classifyCPU` line for line, so **it changes when `classifyCPU` does**.
- `experiments/`: the measurements. Corpora: block-showroom specimens (`../block-showroom`, or `BLOCK_SHOWROOM=/path`), simple shapes (`shapes.mjs`, each with a Lipschitz bound for `fromField`) and sol-v4's rows (`testbed-corpus.mjs`, re-exporting `testbed-rows.js`). `stream-sim.mjs` runs the streamer on a virtual clock with simulated workers.
- `docs/`: notes on the port and the experiment. Start at `docs/README.md`.

Single-file pages, no build step, no dependencies. Serve the folder over HTTP.

## Commands

- `npm test`: CPU invariants for v4's pure core under Node (`test/core.test.js`, ~2 s). `test/load-core.js` slices the script between the `TOWER CORE (pure) BEGIN` and `END` marker lines and evaluates it, so **keep that slice free of DOM and gl at load time**.
- `npm test` also runs `test/dag-core.test.js` (~1 s): every DAG count checked against an independent dense brute force, and the root stabilizer against block-showroom's `autOrder`. The specimen test skips if `../block-showroom` is missing.
- `npm test` also runs `test/chunk-core.test.js` (~10 s): block-showroom's own `instanceArrays` / `expandInstances` are the oracle, and expanded meshes must match byte for byte. It skips the showroom parts without `../block-showroom`. The seam tail has its own dense oracle.
- `npm test` also runs `test/ray-core.test.js` (~25 s): pages against `expandChunk`, brick dedup as a property, classify and trace against a dense oracle and a plain DDA.
- `npm test` also runs `test/attrs.test.js` (~3 s): the word's layout, the colour fields, and every word `expandChunk` emits against a dense oracle (lod 0–3, meanDepth 0–3).
- `npm test` also runs `test/stream-core.test.js` (~150 s; colour and the path flights made it slower): the cut against a brute force, the cover over random residency, and simulated flights checked frame by frame. **Simulated tests pass `cost: TEST_COST`**, never measured job times, or the schedule changes from run to run.
- `node experiments/records.mjs` (~1 min) regenerates `docs/records-results.md`; `--quick` (R=128, ~5 s) prints only.
- `node experiments/coverage.mjs` (~2 min, ~0.8 GB) regenerates `docs/coverage-results.md` and `docs/data/coverage.json`; `--quick` (R=128, ~5 s) prints only.
- `node experiments/coverage-far.mjs` (~20 s) prints slab coverage to lod 5 for three shapes (coverage-findings §3, "Far lods").
- `node experiments/rays.mjs` (~80 s) regenerates `docs/ray-results.md` and `docs/data/ray.json`; `--quick` prints only.
- `node experiments/path-cost.mjs` (~40 s) regenerates `docs/path-cost-results.md` and `docs/data/path-cost.json`: the path rule's cost model fitted to the real-GPU bench times written in the script; `--print` prints only. **New bench times go in its `VIEWS`**, then re-fit and update the viewer's `?density` default.
- `node experiments/attrs.mjs` (~4 min) regenerates `docs/attrs-results.md` and `docs/data/attrs.json`: mean accuracy per meanDepth, job time with colour, bytes per view; `--quick` prints. It measures job times, so **run it on an idle machine**.
- `node experiments/stream.mjs` (~5 min) regenerates `docs/stream-results.md` and `docs/data/stream.json`; `--quick` (~20 s) prints only. It measures job times, so **run it on an idle machine**.
- `npm run hashcons` (~2 min, ~1.1 GB) regenerates `docs/hashcons-results.md` and `docs/data/hashcons.json`; `node experiments/hashcons.mjs --quick` (~5 s) prints R ≤ 64 to the terminal and writes nothing.
- `npm run test:browser`: headless Chrome with software GL, no dependencies (`test/browser/harness.js`, borrowed from ../block-showroom). Two files:
  - `lockstep.test.js` drives the page's `towerSelftest()`: the classify probe must agree with `classifyCPU` **exactly**, and the trace probe may have no bad rays (~75 s; `TESTBED_QUICK=1` for ~20 s);
  - `ui.test.js` covers permalinks, exports and keys;
  - `chunk.test.js` drives `chunk-viewer.html`'s `chunkSelftest()`: the vertex shader's record decode must equal chunk-core's **exactly**, open sides included, and so must `GLSL_ATTR`'s decode of every attribute word (~45 s);
  - `stream.test.js` drives `stream-viewer.html`'s `streamSelftest()`: real workers, scripted flights, the tiny cache and a world switch, every frame held to the streamer's invariants (~50 s);
  - `ray.test.js` drives `raySelftest()`: the ray classify probe (exact), the trace probe (no bad rays), the attribute probe (`GLSL_RAY_ATTR` against `hitAttrCPU`, exact), the bound probe (the raster's depth read back as its own distance; the bounded march against `traceCPU` with the same `tMax`), the mask probe (the stencil's pixels against the traced boxes and the raster's depth, none missed or extra, the eye outside and inside a traced box), raster against ray (only sub-pixel grazes), and the two paths' words on the same cell (exact), on four cases, one a checkerboard of kinds so ray content lies in front of raster content (~6 min).

  Skips if Chrome isn't found (`TESTBED_CHROME=/path`, `=0` to skip).
- `TESTBED_PAGE=<file>` points the sol-v4 suites (lockstep, ui) at another copy of the page, for mutation checks. The viewers' suites read their own: `CHUNK_PAGE` (chunk.test.js) and `STREAM_PAGE` (stream.test.js, ray.test.js). A copy under the wrong variable runs the real page and passes.
- `node test/browser/explain.mjs '<towerSelftest opts JSON>'`: print a report and explain its first failures.
- `node test/browser/shots.mjs <page> <tag>`: screenshot every axis into `docs/images/`. `node test/browser/chunk-shots.mjs` and `stream-shots.mjs` do the same for the two viewers (stream shots wait for convergence, several minutes under SwiftShader).
- `npm run serve` (`serve.py`: http.server with `Cache-Control: no-store`, so a reload never mixes fresh and cached modules), then `http://localhost:8000/sol-v4-tower-contact-sheet.html`. Add `?selftest` (quick) or `?selftest=full` to run the probes on this machine's real GPU. The streamer: `http://localhost:8000/stream-viewer.html`.

## Rules

- **`classify()` (GLSL) and `classifyCPU()` change together, line for line.** The same goes for `solidExtent` / `solidExtentCPU`, `classifyBricks` / the brick compiler, and `bindRow` / the pack functions. Run both suites after any change. `docs/lockstep-verification.md` explains why lockstep alone is not enough: a bug both sides share passes it.
- **Digit order is Morton, octant-major**, decided in `digitOf` / `DIGIT_Q` / `centreOf` (JS) and `digitOf` (GLSL) only. Never compute a digit any other way.
- **64-bit masks are `[lo, hi]` uint32 pairs**; rule stacks are `Uint32Array(2*MAXL)`. End every write with `>>> 0`.
- A new kind of row needs an **independent** count or geometry check in `core.test.js`, not just lockstep. The same goes for a new `census()` count in `dag-core.test.js`.
- **A record's layout** (bits 0–17 Morton cell, 18–23 mask, 24–29 pose) is decided in `chunk-core.js` (`packRecord`, `mortonOf`, `shownMask`) and decoded in `chunk-glsl.js`'s `GLSL_DECODE` only. Both viewers and the probe prepend `GLSL_DECODE`; change the two sides together and run `chunk.test.js`.
- **`stream-core.js` stays pure** (no DOM, no gl, no Worker): every decision the streamer makes is tested in Node. `stream-pool.js` and the page only move messages and buffers. A new streamer decision needs a frame invariant in `frameChecker` (`test/stream-core.test.js`) and the same check in the page's `invariants()`.
- **`classifyPages` / `traceRay` (`ray-glsl.js`) and `classifyPagesCPU` / `traceCPU` (`ray-core.js`) change together, line for line**, and the CPU mirrors in the viewer stay word for word what the textures hold. Run `ray.test.js` after any change.
- **The path rule (`chooseKinds`, stream-core §2b) is written three times**: in `stream-core.js`, in `expectedKinds` (`test/stream-core.test.js`'s `frameChecker`) and in the page's `invariants()`. Change all three together. The same goes for `rasterTMax` (GLSL, shared by the ray pass and `markTraced`'s box shader) and its float64 copies in `boundProbe` and `maskProbe`.
- **Brick dedup rests on CLAUDE.md's lod-rule rule**: a brick's cells are a function of its DAG node and lod. A rule that looks outside the brick would break the atlas silently; `ray-core.test.js` checks the property.
- **A chunk job is `expandChunk` with `seams: true`**, plus the buried-chunk shortcut in `createJobRunner`. The runner is held to `expandChunk` on every chunk; keep shortcuts in the runner, not in `expandChunk`, so the dense oracles stay put.
- `dag-core.js` relies on **ids being interned children-first** (a child's id is always below its parent's). `createClasses` and `census` walk ids in order on the strength of it.
- **An attribute word's layout** is decided in `attr-core.js` only and decoded in `chunk-glsl.js`'s `GLSL_ATTR` only. Change the two together and run `chunk.test.js`. Reserved bits are written 0; a new field in them must bring its own coarse reduction (the colour's is the count-weighted mean) and its own oracle in `test/attrs.test.js`.
- **`attrAtCPU` / `hitAttrCPU` (`ray-core.js`) and `GLSL_RAY_ATTR` (`ray-glsl.js`) change together, line for line**, like the classify and trace twins. A page's attribute block belongs to the page, not the shared brick: whether a cell is shown depends on its neighbours.
- **Colour fields are named, not shipped.** A world's snapshot carries a descriptor, and `createJobRunner(snap, colourOf)` resolves it; keep `stream-core.js` free of the colour imports.
- `docs/{hashcons,records,coverage,stream,ray,attrs,path-cost}-results.md` are generated; the readings go in the matching `-findings.md` (`expand-findings.md` for records, `path-occupancy.md` for path-cost).
- **A new `lodRule` needs its formula written again in `ruleDownsample`** (`test/chunk-core.test.js`), the dense oracle, and a sparse case: dense content caps every per-brick rule at "keep all", so a mutant can hide there (`docs/coverage-log.md` §3). Per-brick rules decide per 8³ brick of coarse cells so the apron sees what the neighbour draws; keep them a function of the brick's node only.
- Comment like the rest of the file: a prose block that says *why*, the number that was measured, and the trap that was hit.
- Keep notes in `docs/` as you go. The user studies them afterwards.

## Architecture notes

- The fragment shader is assembled from `GLSL_HEAD + GLSL_CLASSIFY + GLSL_TRACE + GLSL_SHADE`. The probes reuse the same pieces, so they test what the sheet runs.
- `uniformsOf(prog)` + `bindRow(U, rules, L, row)` bind a row for any program. Uniforms a program doesn't use come back `null`, which is harmless.
- `traceTower` carries the current cell as an integer across faces. Don't go back to re-deriving it from `floor(o + t·d)`: that stalls rays (`docs/tracer-cell-carry.md`).
- Public surface: `towerSelftest(opts)`, `towerSelftest.explain(entry)`, `window.__selftest`, `?selftest[=full]`, `?t=r4.<L>.<hex16>…` permalinks (v3's base-36 links are refused with a message).
