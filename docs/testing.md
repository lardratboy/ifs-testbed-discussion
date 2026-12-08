# Testing

*Written 2026-11-26 from the Commands section of CLAUDE.md (archived as [archive/CLAUDE.md.20261126](archive/CLAUDE.md.20261126)), when CLAUDE.md was cut down ([maintenance.md](maintenance.md) §1). Every test file and script below is the old entry word for word: what each suite holds and against which oracle, its mutants, its timings. CLAUDE.md keeps how to run things and which suite a change needs; the detail is here. Keep it in step when a test changes.*

Module rules, including each world's, are in [modules.md](modules.md).

## Pinned worlds

These counts are pinned in the tests. A change to a world's layout, plan, recipes or ground moves them: regenerate them from the named Node build, and change every test that pins them. Each world's rule in full, with the counts' history, is in its [modules.md](modules.md) section.

| world | pinned where | Node build | voxels | nodes |
|---|---|---|---:|---:|
| scatter, D = 9 (`CRUST` = 2) | `stream.test.js` | `buildScatter` | 1,343,365 | 31,748 |
| math, D = 9, seed 1 | `stream.test.js`, `fileSelftest`, `toolSelftest` (`PIN_D9` in `math-core.test.js`) | `buildMath` | 1,284,573 | 17,252 |
| lattice `11,6,5,4,3,1,random,0` | `stream.test.js` | `buildLattice`, pruned | 24,412 | 3,184 |
| caves, `caveDesc({ D: 10 })` | `stream.test.js` | `buildCavesInParts`, pruned | 386,153,834 | 83,692 |
| kit, `kitDesc({ D: 10 })` (290 Oh classes) | `stream.test.js` | `buildKit` | 76,250,785 | 3,092 |
| kit, D = 10, seed 2 | `stream.test.js` | `buildKit` | 53,302,423 | 3,430 |
| dungeon, D = 9, 3 floors, seed 1 | `stream.test.js` | `buildDungeon` | 8,656,926 | 1,210 |
| dungeon, D = 9, 4 floors | `stream.test.js` | `buildDungeon` | 11,615,466 | 1,263 |
| dungeon, D = 9, seed 2 | `stream.test.js` | `buildDungeon` | 11,547,792 | 1,341 |
| city, D = 9, seed 1 (14 buildings, 4,811 rooms) | `stream.test.js`, `fileSelftest` | `buildCity` | 5,423,681 | 3,525 |
| city, D = 9, seed 2 | `stream.test.js` | `buildCity` | 5,472,702 | 3,401 |
| clay, `clayDesc()` | `stream.test.js` | `buildClay` | 8,783,848 | 12,985 |
| flat ground, D = 20 | `stream.test.js` | `buildClay` | 2⁴⁶ | 20 |
| grammar frame10, D = 12 (756 situations) | `stream.test.js`, `fileSelftest` (pins in `grammar-core.test.js`) | `buildGrammar` | 481,890,304 | 608 |
| grammar flake, D = 13 (529 situations) | `stream.test.js` | `buildGrammar` | 2,902,376,448 | 305 |

## The Node suite: `npm test`

### test/core.test.js

`npm test`: CPU invariants for v4's pure core under Node (`test/core.test.js`, ~2 s). `test/load-core.js` slices the script between the `TOWER CORE (pure) BEGIN` and `END` marker lines and evaluates it, so **keep that slice free of DOM and gl at load time**.

### test/dag-core.test.js

`npm test` also runs `test/dag-core.test.js` (~1 s): every DAG count checked against an independent dense brute force, and the root stabilizer against block-showroom's `autOrder`; `importSame` in random slices against the keys, and a node held twice. The specimen test skips if `../block-showroom` is missing.

### test/chunk-core.test.js

`npm test` also runs `test/chunk-core.test.js` (~16 s): block-showroom's own `instanceArrays` / `expandInstances` are the oracle, and expanded meshes must match byte for byte. It skips the showroom parts without `../block-showroom`. The seam tail has its own dense oracle. The shadow rule's promise (adaptive's cells kept, every brick's shadow, no axis-aligned hole) is held on the job's cells, and **9 mutants of chunk-core.js's shadow pass** each must be caught by the dense oracle (a mutant's text must occur exactly once, so change it with the code).

### test/ray-core.test.js

`npm test` also runs `test/ray-core.test.js` (~25 s): pages against `expandChunk`, brick dedup as a property, classify and trace against a dense oracle and a plain DDA.

### test/attrs.test.js

`npm test` also runs `test/attrs.test.js` (~3 s): the word's layout, the colour fields, and every word `expandChunk` emits against a dense oracle (lod 0–3, meanDepth 0–3).

### test/stream-core.test.js

`npm test` also runs `test/stream-core.test.js` (~5 min; colour, the path flights and edits made it slower): the cut against a brute force, the cover over random residency, and simulated flights checked frame by frame. Edits: same stamp means same bytes on every chunk, random clicks on a moving eye rest equal to a dense twin byte for byte, break-and-recolour, no frame mixing two roots, clicks faster than jobs. Every edit test runs on the one log, the blocks-only ones with blocks alone; where they need the colour, `blockField` (editedField over a block table filled from the log's own words) is the oracle apart from the runner's follower. They ran on edit-core's block log until its road went (2026-11-27, maintenance.md §7). The one log's road: the same on flat ground and a lump with blocks and drops mixed (the twin replays its own ops in a fresh store), a carved drop by hand, a tailer refusing the old roads' `log` and `scene`, and **9 mutants** (`ONE_ROAD_MUTANTS`, two of them from the old scene road's set). **Jumps mid-edit** (docs/onelog-log.md §5): by hand, chunks held as leaves and merged under an absent parent by a jump must be installed at the flip (it fails on the old flip); at random, jumps of 30–200 voxels with edits open, resting equal to the twin. **Made real late** (gizmo-log §14): a late tailer's tails against an install-time one's, and `setStore` keeping every entry. **A saved world** (docs/edit-saved-plan.md §8, 2026-11-27): D = 8 clay on its ground, flattened, its six-bit words as a file gives them: same stamp, same bytes on every chunk of lods 0–2 through 32 steps of blocks, drops, undos and a 4³ break into the ground every fourth step, with **1 mutant** (`SAVED_MUTANTS`: the runner handed the scene field without its `mean`, caught at the first held-back chunk after a drop); and the twin on a moving eye, at rest byte for byte equal to the ops replayed from scratch over the baked base (`oneTwin` prunes and imports the skin with the root). **Simulated tests pass `cost: TEST_COST`**, never measured job times, or the schedule changes from run to run.

### test/job-core.test.js

`npm test` also runs `test/job-core.test.js` (~2.5 min): `fastChunk` against `expandChunk` byte for byte on every chunk of small worlds at every lod and rule, the cut of D = 12–20 worlds, after edits with one cache, baked worlds (solid and hollow at D = 8, a ball's shell at D = 20; `test/baked-worlds.js`), and 18 mutants made from job-core.js's text (each must be caught; a mutant whose text no longer occurs exactly once fails, so change it with the code). `node experiments/job-speed.mjs` (~6 min; `--quick` ~1 min) prints the reference against the fast job on computedags §1's views and flat ground. It measures job times, so **run it on an idle machine**.

### test/specimen-core.test.js

`npm test` also runs `test/specimen-core.test.js` (~9 s): the port against the sibling's `buildBlock`, byte for byte, 216 builds (skips without `../block-showroom`), and 16 goldens that always run. And `test/scatter-core.test.js` (~10 s): the world against a dense stamp, the placement's promises, the fingerprint against `createClasses`, a 3-store merge against a 1-store build, and the ground in column parts against the dense crust by root id (hills and terrain, D = 6–8; the whole build's root at 9 and 10), then **5 mutants** of its text (`mutant-scatter-<k>.js`).

### test/vdag-core.test.js

`npm test` also runs `test/vdag-core.test.js` (~20 s): world files against bytes written by hand, a dense grid and each kind of world's own store; several worlds in one file; stale colour; every truncation and 1,500 randomly damaged files (the sample ends in a baked world); baked colour: an ATTR by hand, every voxel's word against a Morton decode, hollow, ATTRs in any order, and every lie a file can tell about them; six bits (every channel value, the stored bytes, the job's words); the reader and writer before ATTR, frozen in `test/fixtures/vdag-core-541d9d6.js` (a baked file opens there as its shape; files with no baked world are its bytes); golden hashes of eight files' canonical bytes (compressed parts unpacked); then **22 mutants of vdag-core.js**, each a child process running this whole file against it (`VDAG_CORE`; the child must run without `NODE_TEST_CONTEXT`, or it exits 0 whatever fails). Each must be caught, and a mutant's text must occur exactly once, so change it along with the code.

### test/baked-core.test.js

`npm test` also runs `test/baked-core.test.js` (~25 s): every voxel's word and every cell's mean at every level of a D = 8 world against a dense oracle (ranks by Morton decode, sums by a pyramid, the fallback by climbing it), compared with ===; smaller worlds with climb 0, 2, 6; range sums against a brute force at block edges; a storeView; on a hollow world, `cellAttr`'s walk (asked of the field without its `mean`) with meanDepth ≥ lod against the exact mean; `expandChunk`'s words through the `mean` hook at lods 0–2 under every lod rule, seam tail included, each the oracle's mean quantized once (the oracle and the worlds are `test/baked-worlds.js`, shared with job-core.test.js); the path memo asked in random order, in walks, up and down the levels and in Morton order (at most 2 children read a skin voxel); a baked snapshot `structuredClone`d through `createJobRunner` and `colourOf`, held to the oracle (records) and to the uncloned and direct runners (pages); then 20 mutants made from baked-core.js's text (the job-core way: each must be caught, and its text must occur exactly once; "memo off" is correct and only slow, so the Morton count catches it).

### test/pad-core.test.js

`npm test` also runs `test/pad-core.test.js` (instant): the gamepad mapping with fake pads.

### test/camera-core.test.js

`npm test` also runs `test/camera-core.test.js` (~1 s): the mouse camera against promises stated without its arithmetic (an orbit keeps its target, a pan moves the target's point on the page by exactly the drag, a dolly never comes nearer than its threshold and pushes through below it, the glide adds up to what was asked), then **20 mutants** of camera-core.js's text (the gizmo-core way).

### test/occlusion-core.test.js

`npm test` also runs `test/occlusion-core.test.js` (instant): the tracker's rules by hand, a simulated flight (a fake GPU answering 1–3 frames late) checked frame by frame, including the 2L − 1 pop-in bound, and `hiddenByTiles` against per-pixel depth images (a property test: no point of a hidden box in front of its pixel's depth).

### test/kit-core.test.js

`npm test` also runs `test/kit-core.test.js` (~4 s): the kit against a dense stamp at D = 8 (affine maps composed from `applyG`, ground on and off) and an inverse walk of the same maps at sampled points to D = 12, the colour field against both at every colour level, the plan's floors and upright levels, a grounded world's solid y < 4, children-first ids, the prune, the permalink; the ornament share (one draw: masks, turns and levels ≥ 2 unchanged; 0, 25, 100%) and the library (ranges in their own stores assemble to the plain build; the default kits unchanged).

### test/cave-core.test.js

`npm test` also runs `test/cave-core.test.js` (~75 s): the caves against a dense stamp of `voxelKind` at D = 8 (G = 48), THE CAP (a cell's list against every primitive), fast = plain = parts builds (one root in one store), sampled walls at D = 10, pools open only at their tops, the colour field's kinds, the descriptor; the labels' every claim against `voxelLabel` at D = 8 and round every pool of D = 10 seed 9 (the only small world with lava).

### test/dungeon-core.test.js

`npm test` also runs `test/dungeon-core.test.js` (~15 s): the collapse is a tiling (every shared face agrees, edges closed), seeds kept, connecting only opens, every tile's faces are its sockets, the DAG walked back equals `dungeonVoxel` voxel for voxel, and **the walk**: a walker 4 tall stepping ±1 reaches every place to stand from every other, and every cell that isn't rock or a cap has one (the middle of a hall's upper floor excepted), with the dungeon closed, with secret doors open and shut; pruning only closes dead ends; every code's dressing against its sockets; each second-round tile by a check of its own (caps, pits, bridges, channels, secret doors and `secretDoors`); every material coloured; 183 plans with no contradiction; golden tables; then **26 mutants** of dungeon-core.js's text (the actor-core way: each must be caught, its text exactly once).

### test/convert-core.test.js

`npm test` also runs `test/convert-core.test.js` (~22 s): `mesh-vdag.mjs` run as a child process on `test/glb-fixture.js`'s asset (a lopsided textured box, an open sheet, an alpha-cutout card; TRS, child and matrix nodes; PNGs with all five filters) at D = 6 and 7, baked at 6 and 8 bits and unbaked, against `convertGlb`'s bytes; the PNG decode against zlib's for every colour type; the platform path (JPEG, other types, 16-bit PNG: the platform's pixels give a PNG's file exactly), an image beside the .glb, one nobody decodes; the picture against a dense projection; refusals; `bakeSkin` from the grid and from the root against a brute-force nearest triangle on three assets at D = 6–8, then **4 mutants** of the grid start (`BAKE_MUTANTS`, in `experiments/.bake-mutants-*`; a too-tight bound is only caught when it's a voxel too tight, the bound being a worst case, and the list's sort isn't a mutant: place() makes exact ties between bins too rare to see).

### test/ply-core.test.js

`npm test` also runs `test/ply-core.test.js` (~35 s; ~50 s and a 2.7 GB peak before 2026-11-26, when its long lists stopped going through `assert.deepEqual`, below): `test/ply-fixture.js`'s writer (any schema, all three encodings); the reader against the values written, broken into chunks of every size from one byte; every colour encoding against its formula; `parseNum` against `Number()` on 30,000 random decimals; 19 refusals; the cloud against a dense oracle with its own fit, by root id and word for word; `plyMesh` against `glbMesh` and `convertPly` against `convertGlb` of the same triangles, byte for byte; the CLI against the core. The answers against oracles of their own: growth by a dense stamp of each kernel (D = 5–7, every shape and radius; D = 7 is two blocks a side, and a lattice grows to the world's edge), its skin and smallest-cube words; opacity by the sigmoid written out (splats, a ushort alpha), the fit the kept points'; textures read wherever the list sits, `plyMesh` against `glbMesh` of `texturedGlb`, and `convertPly` against `convertGlb` byte for byte at 6, 8 bits and none; `vertexWords` against a dense search with the triangle bake as its fallback; the CLI's flags. Then **41 mutants** of ply-core.js's text (the walk-core way, in `convert/.ply-mutants-*`, removed after). **Long lists are compared by `sameList`**, the first difference, never by `assert.deepEqual`: a failed deepEqual of two long arrays makes Node 22 diff them for its message, 10 GB of buffers for the mutant "a blur, not the nearest ring", which ran the nightly CI runner out of memory ("The operation was canceled"). The file's peak is 0.4 GB now. `convert.test.js` (browser) adds a picked PLY cloud and a dropped PLY mesh to its run (16 page mutants now) and a 130 MB ASCII cloud on its own (done, progress shown, the page's thread never stalled a second, Node's bytes).

### test/vox-core.test.js

`npm test` also runs `test/vox-core.test.js` (~8 s): convert/vox-core.js against `test/vox-fixture.js`'s files (a writer from the format's notes, sharing nothing with the reader; no MagicaVoxel file is committed): the reader against the values written (the palette entry by entry, the default palette built from what it is, chunks in any order, IMAP changing nothing, `__proto__` a key), all 48 rotation bytes and every other refused, the scene's copies (turned, mirrored, a turned group, hidden, a hidden layer, frames, the base pose) against the list written, `placeOf` against float arithmetic; every depth (cells of 8 to 2, native, ×2 to ×8, on a lopsided model, a scene and a blob) against a dense oracle by root id, skin id and every word, and each file read back the same way; hidden kept; an animation's every frame against a sampler of the test's own and each frame's world in the shared box, the old file's frames, META, the cap; native at D = 11 against a sparse oracle, wide keys and `radixSortWide`; an F's picture upright, unmirrored and showing its y = 0 face (the oracle can't tell a mirror; the picture can); the grid and the hash held to each other and the switch at `denseMax`; notes, refusals, every truncation and 400 damaged files; then **43 mutants** of vox-core.js's text (`convert/.vox-mutants-*`, the ply-core way).

### test/explore-core.test.js

`npm test` also runs `test/explore-core.test.js` (~16 s): explore/'s numbers against oracles sharing nothing with its sweeps: a walk of every path in octant order (places, first places, cells a level, reached nodes), the reached nodes' children scanned (refs, parents, distinct pairs), `createCounts`, a BigInt Morton key; a dense grid for the cells and their surface, the slab test on every occupied cell for a ray's first cell, `chunkNode` for chunks and the stamp, reachability for relatives; random blobs at D = 5–7, a repeated tile (one child in several octants) and the D = 8 kit; the class graph (explore.md §9) in a store the keys are imported into: every member turned back by its pose is one rep, each of the rep's children is its label's turn of the child class's rep (the store's `transform`) with no smaller pose doing it, the rest by brute force over the labels; the 48 poses' names and handedness, `cellIndex`, the pyramid's lods and layers; then **42 mutants** of explore-core.js's text (`explore/mutant-explore-<k>.js`, the walk-core way).

### test/export-core.test.js

`npm test` also runs `test/export-core.test.js` (~35 s): export/'s surface, the `any` rule against a dense grid (kept cells, the faces between kept and not, the colour as a loop: the field at lod 0, the count-weighted mean of the level-(lod − 1) sub-cells above it) on D = 6 and 7 worlds at every lod, merged and not, with and without colour (black in it); the other rules against the reference `expandChunk` on every chunk; every `.glb` read back by glb-core's `parseGlb` / `glbMesh` into unit faces (two triangles on a rectangle's diagonal, one winding, NORMAL that winding's, no face twice, COLOR_0 the six-bit colour made linear by a formula written there), the container (chunks, padding, aligned tight views, bounds, the index type) and the placement; a solid world's shell, half a D = 20 world counted by hand (isFull past level 17), the limits, a baked world and a `.vdag` round trip (the same bytes); eight bits and the gamut against the same dense oracle, a baked 8-bit ball's lod 0 its own words voxel by voxel, every file written 1, 5, 7 and 1,000 quads a slice the same bytes, 16M coloured quads fitting and 32M refused before a byte is made, every file without NORMAL read back the same and its size; then **37 mutants** of export-core.js's text (written as export/mutant-export-<k>.js; the walk-core way).

### test/walk-core.test.js

`npm test` also runs `test/walk-core.test.js` (~0.5 s): withHoles and openWorld against a dense brute force, never inside on random worlds with random wishes and frame times, scenes by hand (a fall flush at an integer, walls, a diagonal slide, the jump's height, steps of one walked up and down on the ground, a step of two only by a jump, a ceiling, buried, off the edge; climbing: the rate, over the lip, a run, hanging on either side and strafing, no hang without a climb (a jump, a run off a ledge), standing by a wall, a run up a stair, a wall a hair away, an overhang), and the real D = 8 dungeon on foot (every straight and spiral stair of two worlds up and down, and up again at a run, a bridge, a pit, a secret door with and without its holes), and a D = 9 city tower's switchback, four storeys up and down (docs/city-log.md), and the D = 10 city's second round (§10): up the station's stair, onto the track, along the viaduct to the world's edge, into the stadium and up its stands, up the cathedral's nave, down a river's steps and back, aboard a ship; `drop` on random worlds through `openWorld` (pillars, ledges, a hole through the floor, over the world and outside it) equal to a real fall's end, flush, never inside, refusing a walker inside something, in at most ⌈log₂(height + 2)⌉ + 2 questions (docs/dungeon-log.md §11.5); then **25 mutants** of walk-core.js's text (the dungeon-core way).

### test/city-core.test.js

`npm test` also runs `test/city-core.test.js` (~2 min): the D = 9 city's DAG walked back equals `cityVoxel` voxel for voxel; **every room can be entered**: a walker 2 × 2 × 5 (stricter than walk-core's) stepping ±1 from the street round each building reaches every place to stand inside or on it, and every room, core landing and roof tile has one at its floor (every building at D = 9 and 10, and D = 11's first warehouse), every column closed above; the ground and first storeys of both worlds from a road (every outdoor tile, no pond beside a road; 32 tall from D = 10, so every railway tile's deck is reached, through the station); no window steppable (sill 2, at most 4 tall, none on a party wall); districts, kinds and tower shapes present; golden plan prints and the D = 9 DAG (3,525 nodes, 5,423,681 voxels); every material coloured. **The second round** (§10): every landmark walked at D = 10 and 11 and its own floors stood on, no edge onto sunk water without a railing two high (but over steps) and the viaduct's edges walled, the river 8+ tiles of water on every row to the harbour with a bridge a street carrying the road across it, the deck unbroken from the world's edge into the station, D = 10's DAG against the voxels (18.5 million: every landmark's, ship's and crane's box, the railway, a million random), `markCeil` against every voxel, seeds 2, 6 and 7 (the other coasts) walked as seed 1, a golden print of the ground layer, the railway and the things; then **42 mutants** of city-core.js's text (the dungeon-core way; the second round's 17 run from D = 10).

### test/clay-core.test.js

`npm test` also runs `test/clay-core.test.js` (~25 s): every clay world against a dense stamp with its own arithmetic at D = 7, the cell test's claims against `clayVoxel` at every level, one node a level at any depth, the lump's surface at D = 20, the colour field from the descriptor, the permalink.

### test/edit-core.test.js

`npm test` also runs `test/edit-core.test.js` (~6 s): `place` against a dense replay by root id, `pick` against a brute force over every voxel (exact fractions on integer rays, for the ties), the log against a dense twin through undo and redo, a table falling behind, `latestIn` (A″, a coarse cell's latest block) against a backward scan of box overlaps with **9 mutants** of edit-core.js, the edited field's words through `expandChunk`, `isFull` against BigInt counts, and scale as an oracle: a holed solid world gives the same bytes at every lod from 8 to 20.

### test/math-core.test.js

`npm test` also runs `test/math-core.test.js` (~2.5 min): every shape in a padded box at R = 32 and 128 and three yaws (nothing outside), solids voxel for voxel against `inside` turned by the test's own rotation, sheets against a fine gradient at the point (only within 6% of the shell's edge, the Clebsch cubic at R = 32 the worst, and on under 6% of voxels), surfaces and curves against a dense sampling of their own (every patch, an undrawn point undrawn in both; the fit the raw formula turned and scaled, no gap a half-voxel cell wide, tight and covered), quarter turns against an index map (and a half cube at odd R, the exact turns' only witness), one piece each after the test's own dust rule (the Borromean rings three), the Hilbert curve, the layout, two D = 8 worlds against a dense stamp with the resting rule checked, three parts against one, colour at repeats 1, 2, 4, a `.vdag` round trip, the D = 9 pin; then **22 mutants** of math-core.js's text (`mutant-math-<k>.js` beside it, gitignored, removed after).

### test/fractal-shapes.test.js

`npm test` also runs `test/fractal-shapes.test.js` (~66 s): the depth study's shapes (`experiments/fractal-shapes.mjs`, docs/fractal-findings.md §7). Every shape's voxels at D = 7 against an oracle of the test's own: the Mandelbulb in trig form; the octahedra as six copies tried recursively; the sponge's base-3 digits in integers; the Julia set by full quaternion products; the ball and the Mandelbox written plainly, with a slack of 2 voxels for hypot's rounding, none needed so far. The DAG built with each shape's shortcuts equals the brute-force one by root id. Each root's Oh stabilizer equals the |G| its comment works out. Eight pinned D = 9 "pole cells", which the radial-only Mandelbulb estimate called empty with voxels in them, stay open. Then **11 mutants** of the shapes' text, run as `experiments/mutant-fractal-<k>.js` (gitignored, removed after) at D = 6, the Mandelbox's voxels at D = 7 (at D = 6 it is one solid cube).

### test/grammar-core.test.js

`npm test` also runs `test/grammar-core.test.js` (~25 s): the grammar world's core (`grammar-core.js`, docs/grammar-log.md §7). The memo's build equals `fromDense` over the oracle (`oracleOf`), same root id, at every D from the body's size to 7, for the four catalogue grammars and three fixtures of the test's own (`chiral`, a 4³ body no Oh element keeps; `pair`, two symbols with bodies of two sizes; `steps`, stopped cubes a voxel off the grid on one axis, the only way the cube shortcut meets a box it half covers). The flake equals `fractal-shapes.mjs`'s `octahedral(D − 2)` built top down at D = 2–9, and the 56/64 sponge equals sol-v4's ·FEV row through `fromRadix4` at even D to 16 (the testbed's `MAXL` = 8 levels). Root stabilizers 48, 48, 1 and 2 at D = 6–9, with the twist's argued in `MUL`, and its 12 turns a level (T and its coset, alternating). Store size and situations pinned at D = 12 and 16, and constant growth to D = 20. A start spelled out or turned. 16 validator refusals. The twist sketch's six strut grammars (`experiments/grammar-twists.mjs`, findings §8): the memo against the oracle at D = 2, 4, 6, root stabilizers 1, 2, 1, 2, 3, 6 at D = 6 and 8, all 24 turns at grammar level 5 (none for a control), the DAG's nodes at levels 4–7 at D = 16 (24 and 192 a pair of levels for the frame and the jungle gym, 8 and 64 for the pinwheel, 1 and 8 for a control), and the frame and the jungle gym level for level equal. Step 2's pieces (2026-12-08): the open frame equals sol-v4's ··EV row at even D to 16 as the sponge equals ·FEV; the catalogue's frame10 is the sketch's; the menu's depths (every D for the flake, even D for the rest); the colour field (`grammarColour`) against a scan of the rules in order with a box test at every level, at voxel centres and coarse cells' centres, on the flake, frame10 at two colour levels, the thread and the sponge; refusals of a bad descriptor (an unknown name, D, c); a frame10 world through `writeVdag`/`readVdag` with its colour 'same', and 'unknown' when the reader can't name it; the page's pins. Step 3's claims (2026-12-08, `experiments/grammar-lod.mjs`'s `measure` at D = 8, findings §10): the frame's touched columns have alpha (3/4)^⌈lod/2⌉ exactly, *any*'s fill is 1/alpha, *shadow*'s axis silhouette is *any*'s column for column with no hole, and *adaptive* draws less wherever alpha < 1, on the frame, the flake and the thread. Then **20 mutants** of grammar-core.js's text (three since step 2: the colour's copy unturned, its table a cell short, the frame's joints turned), run as `mutant-grammar-<k>.js` beside it (gitignored, removed after) with the quick suite (D ≤ 5 against the oracle).

### test/lattice-core.test.js

`npm test` also runs `test/lattice-core.test.js` (~3 s): the lattice against a dense stamp (R = 5, 7, 12, 33), uniqueness by classes, traits, the cap, the merge, the budget's promise.

### test/body-core.test.js

`npm test` also runs `test/body-core.test.js` (~0.2 s): the library's bodies by a flood of its own and against their recipes, `turnMap` against `rotateOcc` in all 24 turns, every body's records, masks and words against its voxels; the poses (step 4: every explorer pose and vehicle heading a rotation sending front and feet where DIR6 and HEADINGS say) and their quaternions there and back.

### test/actor-core.test.js

`npm test` also runs `test/actor-core.test.js` (~4 min, the mutants most of it): every flier's move on four worlds at D = 8 replayed on a dense grid with its own box arithmetic (clear, longest, at rest clear, rooms aligned, empty and holding their actor), a fast flight, the same bytes shuffled, rooms off, on the dense probe and with brute-force pushes; the grid against the brute force to D = 22; edits between ticks with the dense twin filled by hand, a quarter of the blocks on actors, rescued with the changed box alone; spawn (from outside the world too), leash, personal space (a still eye, a charging eye with and without it, the push's direction, a spawn with nowhere outside it), regather, fast forward; trapped (`sealedAt` against a plain flood, shells at every gap with and without a hole, rescue, `diffBox` against a dense diff); **kinds** (step 4): a mixed crowd's every move on the dense twin, every HOLD and grounded tick touching, turns one heading on their beat, the same bytes four more ways; an explorer up a pillar, on a roof's underside and down a cliff's face; a vehicle up a step of one, never a wall of two, backing off it; both leashed across flat ground; a population shifted with its world ticking to the shifted bytes; ground kinds spawning over something. Then **44 mutants made from actor-core.js's text** (18 of the kinds) (one string replaced each, written to a numbered temp file, since two mutants once shared a name and the import cache's module, imported, and run through the suite), each of which must be caught. A mutant whose text no longer occurs exactly once fails the test, so change the mutant along with the code.

### test/scene-core.test.js

`npm test` also runs `test/scene-core.test.js` (~35 s): scene-sketch's oracle with arithmetic of its own (a dense stamp sharing only `rotateOcc` with the bake): 27 scenes at D = 8 in the kit and one of 40 overlapping children, every bake equal to the stamp by root id, the composite's solid, fill and room against the bake, fliers byte for byte (shuffled, rooms off). Six more scenes hold the 24 mirror elements the same way (docs/gizmo-plan.md), and the D = 9 scatter must be hills plus one `bakeScene` placement a specimen from its own table, by root id (vdagplacement.md §3). Also a storeView child against a real one, two roots of one store, the kit's pruned keys importing as the identity (D = 8, 10, 14), repeats (a copy 256 over adds nothing reachable), the place memo's floor and cap (no memo, a memo of 8 entries emptied mid-bake: the same root, and the sizes), refusals, a bake in steps (every scene again with `STEPS.level` 1 and an import slice of 5, progress that never runs back and ends at its total, two bakes taking turns on one store with a third between their steps, each the dense stamp), then **27 mutants made from scene-core.js's text** (the window walk's and the steps' among them; the actor-core way: each must be caught, and its text must occur exactly once, so change it with the code). Needs no knight file and no ../block-showroom.

### test/scene-field.test.js

`npm test` also runs `test/scene-field.test.js` (~21 s): the scene field on the D = 8 kit with nine children (baked at scales −3 to +1, named with a field that reads its level, one with no colour; turned, mirrored, off both edges, one aligned) against a dense oracle that shares only rgb8, attrOf8 and `rotateOcc` with it (owners by brute force over each placement's own stamp, the turn read off `rotateOcc` by probes, baked means by baked-worlds.js's `oracleMean`): every word at lods 0–3, meanDepth 0–3, any, shadow and adaptive; the field at sampled cells to level 8 (past the 64 block its candidate list is kept for); `fastChunk` against `expandChunk` byte for byte; the aligned child's lod-0 words against the child drawn alone; then **29 mutants** (28 of scene-core.js's text, one of chunk-core.js's), each run with fresh baked fields, since a field's path memo carries one mutant's damage into the next. **A baked parent** (docs/edit-saved-plan.md §8, option A, 2026-11-27): three random baked parents (solidBaked, D = 6, 6 and 5) with random blocks and drops in one log's numbering (a baked child, a named one and a colourless one, scales −1 to +1, any of the 48 turns, off the edges, breaks leaving gaps). Every cell at every level 0–D: a cell no op touches has `base.mean` exactly (`===`), and every cell has the dense owner oracle's mean at the cell (a block or a drop with a voxel anywhere in it, the later of the two, the block's by a max-seq pyramid since A″; baked children by `oracleMean` unrounded), each owner kind seen > 20 times at lod 0 and coarser. Every word expandChunk emits at lods 0–3 is attrOf8 of that oracle, and fastChunk's bytes are expandChunk's. 7 of the mutants are of `scene.mean` (left off, the base sampled at a point, no owner asked, the owner at the corner, blocks ignored, a child's mean rounded, a named child's channels swapped) and 3 of A″ (the block at the centre, the neighbouring cell, a level too fine), caught by the quick baked suite (D = 5, lods 0–3) every mutant now runs too.

### test/universe-core.test.js

`npm test` also runs `test/universe-core.test.js` (~7 s): frames against scatter-core's `rotateOcc` stamped densely and against scene-core's `childFrame` in all 48 turns and five scales, `turnMatrix` against the map, the universe's refusals (a gap of zero allowed, a voxel of overlap not), `planeOf` against a coverage map of its own (every 256 square once, flat ground under groundless worlds and never under grounded ones, the quadtree's largest squares, every ground at Y), flat ground against `clayVoxel`, each datum against its world's voxels (the D = 8 and 10 kit and the D = 9 city solid under theirs at every edge column; the D = 9 scatter's lowest edge top read off the DAG), `dirToLocal` as toLocal's linear part, `demoUniverse` for twelve seeds (the six worlds, three repeats never as the first copy, laid out with each core's own datum), the tint's promises; **walking across** (step 4): `universeWorld` against the same instances baked by `bakeScene` (20,000 random boxes on turned, mirrored, ×2 and ½ worlds, and on a plane of the D = 8 kit, the D = 9 city and flat ground), a walker steered round them taking the bake's steps frame for frame and never inside, crossings at corridors read off each world's own DAG standing at the plane's height every frame, a turned and a mirrored ×2 dungeon's doors against the plain dungeon's holes box for box; **the endless lattice** (step 5): the plane's Y term by term, districts against a brute force three squares round, 6,400 cells' tiles, the disc, six windows (every 256 square under one ground, at Y, in [0, side), no overlaps, unbuilt cells parks, the wanted worlds), **the rolling origin** (a cell's instances in absolute voxels the same in every window, universeWorld answering boxes the same), `recentre` and `worldsToDrop` against their rules; the dungeon's datum at every edge column; **actors across worlds** (actors-log step 4): a crowd of all three kinds led from flat ground into the city on the walk test's plane, ticked on universeWorld and on the bake, the same bytes every 50 ticks and never in the bake's rock; then **67 mutants** of universe-core.js's text (the actor-core way). `test/stream-core.test.js` holds the forest: one identity instance is `selectChunks` key for key, every tree is `selectChunks` at an eye the test maps itself, world chunks at the nearer copy's distance measured in the universe, a cap spent by a slow frontier in universe voxels, the cover per tree, a universe at rest and in flight (`frameChecker` checks a forest tree by tree), then **10 mutants** (`FOREST_MUTANTS`); **the kept universe** (step 5) by hand (kept entries the same objects, a changed or gone world's entries, jobs and results dropped though its key comes back) and a flight across endless windows (re-centred, worlds landing, the eye in each window's coordinates; `stream-sim`'s `rebase` hook), then **7 mutants** (`KEEP_MUTANTS`). **The locked cut** (docs/lod-locked.md): the brute force with the lock's split rule, the cap, a universe; `frameChecker`'s `checkLocked`; a simulated flight moving the lock with no flush; **4 mutants** (`LOCK_MUTANTS`).

### test/scene-drop.test.js

`npm test` also runs `test/scene-drop.test.js` (instant): `dropAt`, `snapRef` and `Y_TURNS` against their promises (against the face from the open side, centred within (−½, ½], snapped within (−8, 8] of the voxel snap on ref + 16k, the first live copy, four proper turns fixing y a quarter apart), then 7 mutants of their text (the scene-core way).

### test/gizmo-core.test.js

`npm test` also runs `test/gizmo-core.test.js` (~12 s): the box on three lopsided 32³ children (scene-core's `childFrame` for the boxes, a dense scan of `rotateOcc`'s output beside it): the tables against rotations written out, a state's box against the dense box and a bake into an empty world, turns (the pivot kept, the world's frame, four quarters the same state), mirrors, scales, the world's edge, every answer taken by the scene log, the handles' sizes and what's hidden, `hitHandle` against a dense sample of each shape, an arrow drag against a brute force over every grid step in the world, ring and corner drags by cross products, the keys from 400 headings, the marks; the preview's lod by its promises, and 160 placements whose preview cells, through `previewMap` and stamped densely, are the bake by root id (or hold it, coarser); `previewPlan` against a plan written as a filter and a minimum over 6,000 random states, then run from nothing to the bake's lod, and the keys; then **61 mutants of gizmo-core.js's text** (the scene-core way).

### test/scene-log.test.js

`npm test` also runs `test/scene-log.test.js` (~14 s): the scene log and its follower on a D = 8 sphere with three children (baked, named, none): the root against the live drops baked from scratch (a list kept on the file's own stacks), paint against each drop baked alone and walked to its level-6 blocks (every block with a voxel painted, all in the world, exactly the box inside it; a miss is null), a follower fed cloned deltas at random against the expected list and a scene field of the file's own at sampled cells, the sync rules, the refusals, then **18 mutants of the log's and the table's text** (the scene-core way). `test/stream-core.test.js` holds drops through the streamer: same stamp same bytes with drops, a drop into solid ground, flights against a scene baked from scratch, one root a frame. Those ran on the scene log's road, with 6 mutants of their own, until it went (2026-11-27, maintenance.md §7); they run on the one log now, whose road's mutants (`ONE_ROAD_MUTANTS`) are the ones that count.

### test/one-log.test.js

`npm test` also runs `test/one-log.test.js` (~10 s): the one log against both old logs (blocks only: createEditLog's nulls, paint, roots and epochs op for op, colours against `editedField`; drops only: createSceneLog's, colours against `createSceneTable`), mixed histories at D = 7 against a dense twin (which ops are ops, every root by `fromDense` id, every voxel an op coloured at lod 0, coarse cells against the plan's rule written as a loop over the live ops, `replayLog` in a fresh store), the follower's rules (the mixed epoch trap; ops numbered by the log, not the delta, both ways round), refusals, `dropSteps` against `drop` and refusing a log that moved between its steps (an op, an undo, an undo and a redo), then **28 mutants** (24 of log-core.js's text, 3 of `sceneField`'s block lines, which are `ownerOf`'s since 2026-11-27, 1 of the block table's `seq`; the scene-core way, each text exactly once in its file).

### test/flatten-core.test.js

`npm test` also runs `test/flatten-core.test.js` (~4 s): saving an edited world (flatten-core.js, dag-core's `surfaceOf`). The skin against a dense grid asking each voxel's six neighbours (24 random worlds, D = 3 to 6, with slabs, so the edge and buried bulk both occur), equal sets by root id; D = 20 ground against its closed form (2S² + 4(S − 1)(g − 2)), under a second. An edited clay world at D = 8 (a baked and a named child dropped, blocks placed, broken and undone, one on the world's edge, through the one log): the skin's count is the sum of every lod-0 chunk's main records; every lod-0 chunk of the flattened world, its baked field from colours.js, has the session's records and words (the session's field being createOneTable's), and again after writeVdag at six bits and readVdag; the shape is the session's root pruned, word for word, with nothing else in the keys; the steps run in order and equal the straight run; a skin over `max` throws before any word, and a world with no field throws. **Saved, edited again, saved again** (docs/edit-saved-plan.md §6, §8, 2026-11-27): that file written at six bits and read back (the writer numbers keys its own way), imported as itself, edited through a one log of its own (breaks under the old hole, into the lump and deep into the ground, a baked and a named drop, a break into the drop, blocks), its field the one table over the baked base, with `mean`; the second flatten draws that session's lod 0 word for word, before and after six bits, and the trap §6 names is asserted present (> 20 voxels where the point road's rounded word isn't the job's). Then **12 mutants** (6 of `surfaceOf`, 6 of flatten-core.js, two of them §6's: the point road for a field with `mean`, the mean stored unquantized; the one-log way, each text exactly once in its file).

### vdb/test/*.test.js

`npm test` also runs `vdb/test/*.test.js` (~4 min, mostly mutants): `codecs.test.js` (inflate against Node's zlib at every level and strategy, every truncation; LZ4 and Blosc against `vdb-fixture.js`'s encoders in every chunk shape; all 65,536 halves by their bits; **17 mutants**); `vdb-core.test.js` (~2.5 min; every voxel, active bit, tile, leaf origin, transform and metadata entry of the five OpenVDB-written volume fixtures against OpenVDB's dump, `===`; every point, attribute, string, group and leaf offset of the three OpenVDB 14 point files, and the shapes they must hold (pages, a stored and a padded page, a stride, every codec), the uvec table by hash; the writer's files in every compression, code 0–6 (each seen written), type, map and node size, a stream, an instance; formats 220/221 and 225's half grid from the writer; every truncation throws `Damaged`, 400 changed bytes read or throw `Damaged`, a real point file's too; **46 mutants**); `vdb-convert.test.js` (22 cases against a dense oracle by root id: world, skin, every word in a Morton order of its own, gamma off; 10 point cases, each world read back from its file into its own store against a dense world from the points, every word the smallest cube's mean; files, the CLI's bytes, defaults, refusals; **33 mutants**); `samples.test.js` (skipped unless `VDB_SAMPLES` and `VDB_ORACLES` are set). `npm run test:browser` also runs `vdb/test/browser/vdb.test.js` (~15 s, then **19 page mutants** ~3 min): the page's files Node's bytes through its real controls, gamma and a point grid among them. `make-fixtures.py` runs in Blender (`Blender -b --python vdb/test/make-fixtures.py`); `sh vdb/test/make-ovdb-fixtures.sh` needs `brew install openvdb`.

### destroy/test/*.test.js

`npm test` also runs `destroy/test/*.test.js` (~40 s): arena-core against dense oracles (every mesh word, rays by a slab test on every cell, through corners and a checkerboard, the carve's formula, loose pieces by a full labelling, `refreshBox`) and **28 mutants**; debris-core (landing flush, a thin wall at speed, barrages with mass, insides and the colour multiset every step, overtaken, the fallback bake, flow, the burst's direction) and **20 mutants**; content-core (`dagItem` against the occupancy at lods 0–3 and the mean, a baked world's words, the layout, the build's count, the streamed build's grid) and **16 mutants** (written beside it as `mutant-content-<k>.js`); file-core (the shape against `fromDense` of the padded grid by root id, the words in a Morton order made bit by bit, every colour through six bits, written, read and opened back cell for cell built, wrecked and at 256, other worlds as the arena against `dagItem` and `boundsOf` against a scan, `, edited` names, an arena built over its top grown cell for cell (to the cap, and past it laid out as any world), a 320-tall one reopened, `viewInArena` by arithmetic with the viewer's outside camera of 2026-11-27) and **27 mutants** (`mutant-file-<k>.js`). `npm run test:browser` also runs `destroy/test/browser/destroy.test.js` (~45 s): `__destroy.selftest()` (the streamed arena against `buildArena` cell for cell, both weapons through `fire()`, mass every frame, a rocket jump, every chunk's GPU buffer read back against `meshChunk`), a `.vdag` through the file input, save and open through the real buttons (the save waits for the debris; the download read in Node is the page's grid; opened again, the saved grid, its mass, the walker at its view; the same file renamed `, edited` with a tower over its top and a view outside the arena, a saved arena grown to hold the tower, Node's cell for cell, with the walker at the near edge), then **11 page mutants** (`mutant-destroy-<k>.html`) and **9 of the save and open** (`mutant-destroy-save-<k>.html`). `node destroy/test/browser/shots.mjs` writes `destroy/images/` (the last shot the arena saved by the page and opened in the stream viewer); `node destroy/measure.mjs` (~10 s) prints the README's Measured tables, the save's included (run it on an idle machine).

### editor/test/*.test.js

`npm test` also runs `editor/test/*.test.js` (~4 s): **paint-core** (14 checks: RGB666, all 256 values against vdag-core's `sixBitWords` and attr-core's `to6`; the (u, v) table by hand; `rayPlane` by aiming through a known cell; `raycast` against a brute force over every solid cell's box, with and without the cut-away; the stamp's counts 1, 4, 5, 12, 21; Bresenham within half a cell of the line; the box shapes against Manhattan distance to the outside; snapping against the nearest of eight angles; the flood against relaxation; random strokes undone and redone with the count and dirty box; the slice operations; the custom brush's transforms, handles, RGBA, modes, row 0 the panel's top on every axis, and a brush picked up on one plane, stamped on another and picked up again unchanged; `extrudeLayer` cell by cell and `applyDeep`'s layers; the bricks, each level's counts and occupancy against counts of its own, the ray on sparse grids against the brute force and the plain march, through cell corners too, one step a 16³ brick across an empty cube) and **52 mutants**; **file-core** (the shape is `fromDense`'s node by id; the words by a Morton key made bit by bit; round trips at 32, 64 and 256 with the view; a foreign ball placed and gamut-coloured by arithmetic; a box too big for lod 0 at lod 1 by the any rule; names that lie; six-bit files, and an eight-bit file opening snapped) and **11 mutants**. Four mutants first tried were equivalent and swapped (editor/README.md, "Tests").

## The browser suite: `npm run test:browser`

`npm run test:browser`: headless Chrome **on the machine's GPU** since 2026-11-10 (`--enable-gpu --headless=new`, the harness's default; `TESTBED_GL=software` for SwiftShader, as before), no dependencies (`test/browser/harness.js`, borrowed from ../block-showroom). All 90 tests pass on the Apple GPU (ANGLE's Metal renderer) in 44 min (2026-11-27), the exact-match probes included; **the times given per file below are SwiftShader's**, several times longer (scene.test.js 11 min → 4.5, ray.test.js 6 min → under 1). The files:

### lockstep.test.js

`lockstep.test.js` drives the page's `towerSelftest()`: the classify probe must agree with `classifyCPU` **exactly**, and the trace probe may have no bad rays (~75 s; `TESTBED_QUICK=1` for ~20 s);

### ui.test.js

`ui.test.js` covers permalinks, exports and keys;

### chunk.test.js

`chunk.test.js` drives `chunk-viewer.html`'s `chunkSelftest()`: the vertex shader's record decode must equal chunk-core's **exactly**, open sides included, and so must `GLSL_ATTR`'s decode of every attribute word (~45 s);

### stream.test.js

`stream.test.js` drives `stream-viewer.html`'s `streamSelftest()`: real workers, scripted flights, the tiny cache and world switches (a shape, the scatter, a superseded lattice, a D = 10 kit and the same kit at seed 2 through `setSeed`, D = 10 caves), every frame held to the streamer's invariants (~50 s); two grammar worlds built on the page's thread (the twisting frame at D = 12, the flake at D = 13) held to Node's `buildGrammar` (voxels, nodes, situations), with the depth menu (even D but the flake's), the link, the world tool and colour words; the D = 11 math world (all 45 shapes) built in the page's workers must be Node's `buildMath` row for row of its table (Chrome's `Math.atan2` and Node's differ by an ulp, which once moved Costa's voxels: docs/math-world.md §9.5); `wireSelftest()` holds the wireframe's lines to a projection of the records, its count to the records, and the frame under it unchanged (~45 s); `facesSelftest()` holds three faces a cube to six, byte for byte, on four worlds, at three eyes and six headings each, then **4 mutants** (`FACES_MUTANTS`, `mutant-faces-<k>.html`); `actorSelftest()` holds fliers to the frame without them (byte for byte after they go, both paths), to rock, the leash, the core's own bytes and the near plane, a lopsided body in all 24 turns to a CPU cast of `rotateOcc` pixel by pixel, and a flier under a block and one sealed in a room to their rescue; (step 4) every quarter-turn pose of an explorer and a vehicle against `rotateOcc` of the turn it makes, and explorers, vehicles and a mix each clear of rock, on something, the frame restored and the twin's bytes, then `?kinds=mixed` from a link (~25 s); then **8 mutants** of the actors' wiring (`ACTOR_MUTANTS`, `mutant-actors-<k>.html`, ~3 min); and a fake gamepad (`navigator.getGamepads` replaced) flies the camera, its waits counted in polls, not milliseconds; the locked lod by the real menu and slider on a D = 9 sphere (no reload from shadow, every leaf at the lock, the slider live, `any` reloading, a link), then **6 page mutants** (`LOCK_PAGE_MUTANTS`, `mutant-lock-<k>.html`);

### file.test.js

`file.test.js` drives `fileSelftest()` (~75 s): world files through the real buttons, file input and drop; each world reopened from one file must draw its original's frame **byte for byte**, raster only and ray only; bad files, stale colour, a name that's markup, baked worlds (`bakedStep`: a D = 6 sphere baked with the named sphere's own colours must draw the named sphere's frame **byte for byte**, raster and ray, on workers all failed and restarted as it opens; a six-bit D = 7 ball draws lods 0 and 1 in its colours, its plain ball's frame in gamut, and exports to the same bytes), an edited world saved (`savedStep`, 2026-11-27: clay at D = 12 with blocks, a break and a turned D = 8 sphere dropped through the one log; the pool's main-thread runner, fed every tail, against a runner over the flattened world, every lod-0 chunk with skin the same records and the same word for every main record; both buttons on with edits and off while the flatten runs; the `…-edited-d12.vdag` download; the shelf's baked entry; a refusal under a lowered `tool.flatMax`; the file, opened by a real drop, baked, drawing the session's frame byte for byte with the lod locked at 0, raster and ray; then, since 2026-11-27 (docs/edit-saved-plan.md), the file with both tools, edited again (a block, breaks into its insides and side, the sphere at ¼ half in its top) over chunks cached from the baked base at the view's lods, its frame at those lods and locked at 0 byte for byte a fresh install's of the same ops; the main-thread runner against one given a fresh snapshot on every chunk of lods 0–2; saved again, against the workers, and the second file reopened drawing the second session's lod 0 byte for byte; records are compared without their pose bits where a file has poses and its source had none), supersession both ways; then `bakedStep` and `savedStep` alone on a `?workers=0` page (the main-thread runner, ~8 s for the saved one), and against mutant copies of the page (`mutant-<k>.html` and `mutant-saved-<k>.html`, gitignored, removed after: two for each step), each of which they must catch (three for the saved step since 2026-11-27: a saved world refused edits again). `frames(mode)` draws in the mode it's given (renderPixels ignores the menu), and a selftest that opens a world sets `view.clear = clearance()`, since its frames never run `move()`;

### stream.test.js: poolSelftest

`stream.test.js` also drives `poolSelftest()` (~9 s, plus 7 mutants ~75 s; docs/universe-log.md step 2): a universe of the D = 8 kit twice, the D = 9 city and flat ground through a streamer and a pool of its own (nothing drawn), one worker killed part way, every entry at rest its own world's main-thread `createJobRunner` bytes, word for word; the main-thread pool; a plain world and the universe again on the same workers. Then **7 mutants of stream-pool.js and chunk-worker.js** (`POOL_MUTANTS`, copies `mutant-pool-<k>.js` / `mutant-worker-<k>.js` imported by `poolSelftest({ pool })`, gitignored, removed after).

### universe.test.js

`universe.test.js` (~6 s, plus 25 mutants; the whole file with the endless lattice ~7.5 min; docs/universe-log.md steps 3 and 4) drives `universeSelftest()`: raster only, two workers, every frame held to `invariants()` (per instance in a universe). **One identity instance is the plain world's frame byte for byte** (the D = 8 kit, three eyes, five colour modes: the turned shader against the plain one). **Instances against their bake**: D = 6 kits, spheres and tori one to an octant of a D = 8 box, turned about y and off it and mirrored, against the same placements baked by a one log in a store of its own, at lod 0 from float32-exact eyes: words and shading byte for byte, distances within `distTol` (256 steps of 24 bits; two triangulations of a face interpolate differently). At ×2 (a baked sphere: the bake samples a named child at the parent voxel's centre, a quarter voxel off) words may differ only on edges, under 0.2%. The clearance and picks against the bake's, the HUD's "you are in", copies sharing chunks, occlusion changing nothing at rest, the wireframe turned; **walking across** (step 4): the page's `walkStep` steered round the turned instances on the bake and on the instances, the same numbers every frame, walking kept on as the universe comes in; then the demo through `loadWorld` (21 instances of 7 worlds, every ground at Y = 195, converged, all in view, the tint, the refusals, a walk from flat ground onto city:1's road and back at the plane's height) and "to the universe" (a sphere, and a dungeon whose secret doors are holes where it stands). Since actors-log step 4 the demo also leads a mixed crowd of actors from flat ground into city:1 (no rock, the core's twin, crossings counted, and **slot i kind i mod 3**: the twin is built by the page's own `makePopulation`, so it can't see a wrong kind, and until 2026-11-27 the mutant "actors: the twin of fliers" survived, [maintenance.md](maintenance.md) §4). Then **25 mutants of the page's wiring** (`UNIVERSE_MUTANTS`, `mutant-universe-<k>.html`). **`endlessSelftest()`** (~17 s, step 5): endless:1's opening window built in the world workers (three worlds against `buildTile`'s keys), a 700-frame flight across re-centres (the absolute eye exactly its steps' sum, one revision, every entry kept the same object), a frame byte for byte the same with the window centred on two cells, the link absolute, a new seed keeping the eye and the worlds, a walk at a run across a re-centre (on the plane every frame, the walker's world the window's), a budget of 0; and 60 actors with the origin rolled under them (absolute places unchanged); then **11 mutants** (`ENDLESS_MUTANTS`, `mutant-endless-<k>.html`).

### picker.test.js

`picker.test.js` (~10 s, plus 8 mutants ~35 s): the world menu holds the testbed rows as one entry, and the row picker (docs/world-picker.md) by real keys and clicks, held to the rows `rowsOf` gives **in the test file**: every row once in its axis's section, the filter's words, Enter and a click taking a row, Esc and the backdrop, no flying under it. Then **8 mutants** (`PICKER_MUTANTS`, `mutant-picker-<k>.html`). The keys dialog the same way (docs/hud-toggle.md): its text inside the panel at 1000 and 380 wide, every way to close it, no flying under it, then **7 mutants** (`HELP_MUTANTS`, `mutant-help-<k>.html`).

### camera.test.js

`camera.test.js` (~11 s, plus 11 mutants ~2 min): the mouse camera by real mouse, wheel, keys and touch on hills; after each gesture the page's camera must be `camera-core`'s **run in the test file** from the camera before it, the radius it picks the raster's own distance at the middle pixel (`__camera.centre()`), picked again after `D` flies, the wheel through the ground, a pinch, and the world tool's drags off its handles. Then **11 mutants of the page's wiring** (`CAMERA_MUTANTS`, `mutant-camera-<k>.html`).

### convert.test.js

`convert.test.js` (~15 s, plus 16 mutants ~30 s): `convert/index.html` by its real controls (docs/convert.md): `setFileInputFiles`, drops of Files, the depth boxes, the colour menu; every file must be Node's `convertGlb` bytes (a picked file, a dropped .glb with its texture beside it, a JPEG made in the page and checked against a PNG of the pixels the page decodes), no depth refused, cancel mid-build, again with new settings, remove, a picked binary PLY cloud and a dropped ASCII PLY mesh (Node's `convertPly` bytes), the PLY row (splats as balls with an opacity, a textured box dropped with its two PNGs, a sphere coloured from its vertices, each Node's bytes), a .vox scene picked (native one of the depths, written once), two dropped with no depth (native alone, one an old file on the default palette, two frames), one with native off and no colour, one refused with neither, the scene with its hidden objects kept and a ten-frame animation (Node's `convertVox` bytes), settings across a reload, the PLY and VOX rows' too; on its own, a 130 MB ASCII PLY cloud (progress shown, no stall over a second). Then **37 mutants of the page's wiring** (`CONVERT_MUTANTS`, `convert/mutant-convert-<k>.html`). `CONVERT_PAGE` picks the page.

### export.test.js

`export.test.js` (~30 s, plus 19 mutants ~3 min; docs/export.md): `export/index.html` by its real controls (the file input, a drop, the world, rule, colour, bits, merge, limit and size menus, a lod's row, one picked while finer lods are still coming staying shown, the save button's download caught on disk, a real mouse drag held to camera-core's `orbit`, the settings across a reload and an old checkbox setting, a limit leaving lod 0 over, a baked file at six bits and an 8-bit one at eight, a colourless file opening in the gamut, the normals box, the 16M default, a damaged one): every `.glb` must be the bytes export-core makes in Node from the same file read by `readVdag`, and the view must draw every quad. Then **a big save** (a D = 10 sphere's lod 0, 3.2M quads, 480 MB, past a slice and a Blob fold) as Node's bytes. Then **19 mutants of the page's wiring** (`EXPORT_MUTANTS`, `export/mutant-export-page-<k>.html`). `EXPORT_PAGE` picks the page.

### explore.test.js

`explore.test.js` (~5 s, plus 24 mutants ~90 s; docs/explore.md): `explore/index.html` by its real controls (two files picked at once, a third dropped, the list's click and ×, the world menu, a level's row, real clicks on a dot and on a cell, the panel's node buttons, the job button and its rule, Esc, settings across a reload), every number explore-core's in Node for the same file read by `readVdag`: the levels, graph, cells and chunks; a picked node's places, relatives and colours (`cellMean`); a picked cell by `rayCell` for the page's own ray at the pixel clicked, its path, chunk and stamp; the job `expandChunk`'s counts and words; the class graph (`classGraph`, `classEdgesOf`, a class by a real click and its buttons), the Ctrl tooltip by real keys and pointer (a class, a pyramid cell's word by `cellAttr`), the pyramid's layers and a real click on one (the nearest of every layer's and the world's `rayCell`). Then **24 mutants of the page's wiring** (`EXPLORE_MUTANTS`, `explore/mutant-explore-page-<k>.html`). `EXPLORE_PAGE` picks the page. `node test/browser/explore-shots.mjs [outdir]` (~30 s) builds the D = 10 kit and caves and writes `docs/images/explore-*.png`.

### walk.test.js

`walk.test.js` (~9 s, plus 14 mutants ~95 s, 2026-12-05): walking on the D = 9 dungeon by real keys, mouse and wheel (docs/dungeon-log.md §11): C walks and the link says so, the fall lands flush with the eye the walker's, a left and a right drag look by `lookBy` written out in the test file, the wheel doesn't dolly (nor once you fly again), a click asks for the pointer's lock (a stand-in counts the asks), W walks the way the eye faces, space jumps and lands, shift and W (a run) climb the first wall met and shift let go comes down, an eye moved from outside takes the walker, the secret doors are holes, C flies again and W then moves along the view, and the kit opened from the menu while walking lands the walker at once, level, exactly where Node lands it on the same kit (`landWalker`, docs/dungeon-log.md §11.5). Then **14 mutants of the page's wiring** (`WALK_MUTANTS`, `mutant-walk-<k>.html`). `streamSelftest`'s dungeon step walks too (through `move()`, never inside, every frame).

### occlusion.test.js

`occlusion.test.js` drives `occlusionSelftest()` (~7 min): on a terrain and the caves (raster only and by density), for both methods, every frame with hidden chunks skipped must equal the frame without **byte for byte**, the caves must skip something, and after the eye goes through a wall the frame must come back; plus the bench's occlusion rows on both clocks;

### ray.test.js

`ray.test.js` drives `raySelftest()`: the ray classify probe (exact), the trace probe (no bad rays), the attribute probe (`GLSL_RAY_ATTR` against `hitAttrCPU`, exact), the bound probe (the raster's depth read back as its own distance; the bounded march against `traceCPU` with the same `tMax`), the mask probe (the stencil's pixels against the traced boxes and the raster's depth, none missed or extra, the eye outside and inside a traced box), raster against ray (only sub-pixel grazes), and the two paths' words on the same cell (exact), on four cases, one a checkerboard of kinds so ray content lies in front of raster content (~6 min).

### editor/test/browser/editor.test.js

`editor.test.js` (~3 min) drives the voxel painter with real mouse, keys and clipboard (granted to headless Chrome, the page focused): a click and a size-3 drag paint paint-core's footprint; Ctrl+Z and Ctrl+Shift+Z; **the twin**, about 2,300 sample pixels, GPU red exactly where `raycast` says a voxel, with blobs loaded whole and a rectangle painted on top by the mouse (a partial upload), and again cut away; ↑, ⇧X's pivot, F's face, clicks in the slice panel and Tab's big slice; DPaint's brush (B and a drag pick up `pickUp`'s rectangle, z and x, a stamp on a plane of another axis the same picture, the ghost's pixels the brush's own colours, F3's air, a right-drag cut, the right button erasing the brush's shape and along a line while off the plane it orbits); RGB666 (the picker, hex box and a swatch, and a pasted PNG, snapped); Alt+⇧↑'s extrude as `extrudeLayer` says in one undo, and depth 3 as `applyDeep` says; ⌘C's PNG on the real clipboard the brush's RGBA, ⌘V (the browser's paste command) bringing it back exactly, ⇧⌘C the whole layer, alpha 100 pasting as air; Save through the real button (the download read by file-core, cell for cell, the camera as its view) and a Node-written file through the real input; a painting opening in the stream viewer (its name, baked colour, voxels and eye in the HUD). Then **29 page mutants** (`editor/mutant-editor-<k>.html`), each through the same probe, five of them the shader's brick skip; the ghost check reads its pixels with the plane hidden, so a ghost the march skipped can't hide behind the plane's tint. `EDITOR_PAGE` points it at another copy. `node editor/test/browser/shots.mjs` paints the front page's picture (`editor/images/editor.jpg`).

`node editor/test/browser/bench.mjs` (~8 min, **on an idle machine**) measures the painter's frame by scene, view and pixel density against a copy of the page without the brick skip (`editor/bench-noskip.html`, removed after), each scene's 805 sample pixels checked to match it (at most 2 off: edge pixels), plus a hover's CPU cost and painting drags. `EDITOR_BENCH_N` and `EDITOR_BENCH_DPR` choose the size and densities. Readings: docs/editor-speed.md.

### Skipping

Skips if Chrome isn't found (`TESTBED_CHROME=/path`, `=0` to skip).

### Pointing a suite at another page

`TESTBED_PAGE=<file>` points the sol-v4 suites (lockstep, ui) at another copy of the page, for mutation checks. The viewers' suites read their own: `CHUNK_PAGE` (chunk.test.js) and `STREAM_PAGE` (stream.test.js, ray.test.js). A copy under the wrong variable runs the real page and passes.

### edit.test.js

`edit.test.js` drives `editSelftest()` (~8 min under load): clicks on clay and flat ground at D = 20 through real workers, one killed part way, then the same frame byte for byte, raster only and ray only, after undoing every step (the world before), redoing them, and against a twin (`twinWorld`: the ops made again by a one log in its own store); the main-thread fallback too; the first block in an empty world; misses. **`mixedSelftest()`** (~40 s): blocks and drops in one log on flat ground at D = 20 (blocks cutting into children and sitting on them, undos, redos, a worker killed), a carved sphere by hand (colours taken from the hole's floor and the block in it, `Z` from the block tool picking the drop up into the world tool), then byte for byte against undo, redo and the twin, raster only and ray only. Real keys, wheel and mouse through DevTools on clay (`blockInput`): the pointer aims, release acts, a drag looks, a hold digs, `Tab`, one `Z`; no pointer lock asked (a stand-in counts the asks). Then **9 mutants of the block tool's wiring** (`BLOCK_MUTANTS`, `mutant-block-<k>.html`, the scene-test way). `EDIT_QUICK=1` runs one world and 20 mixed steps, for mutation checks. `STREAM_PAGE` picks the page.

### scene.test.js

`scene.test.js` drives `sceneSelftest()` (docs/scene-log.md §4.3, docs/gizmo-log.md §4): shelf worlds (a named sphere, the same sphere baked, a torus, a blob with no colour) dropped into a D = 10 kit with real workers, one killed part way, at any of the 48 turns, scales, both snaps, undos and redos between, **every other drop through a placement box** (opened by the click's function, changed by the keys' functions, baked by Enter's); then byte for byte, raster only and ray only: a box opened, changed and closed is the kit's frame (and the root and the store's size are what they were), every drop undone is the kit's frame, redone the frame before, a twin baked from scratch in its own store that frame too, and the baked sphere the named sphere's frame with every worker killed as it draws; an undo picks the last drop up and it bakes back to the same root id. The main-thread fallback too. **Real input in the kit and on hills**: the keys, a click, a real mouse drag on an arrow, the ring about y, a corner and the body, Enter, Z, a right click, shift-click, Esc; each handle drag must end in the state gizmo-core gives **in the test file**, for rays the file works out from the page's camera (`rayOf`, `pageOf`). Then **17 mutants of the page's wiring** (`PAGE_MUTANTS`, copies of the page as `mutant-scene-<k>.html`, each must fail the hills run; a mutant's text must occur exactly once in the page). **`previewSelftest()`** (~4 s): the child in the box on hills, half buried, every pixel against a DDA cast of the child coarsened by the *any* rule and turned by `rotateOcc` (distance, solid in front of the frame's surface, faint behind it, the word at lod 0), a D = 5 tripod in all 48 turns and a D = 7 one with a one-voxel fin at lod 1; then **15 mutants of the preview's code** (`PREVIEW_MUTANTS`, `mutant-preview-<k>.html`). **Step 4** (gizmo-log §10): `sceneSelftest({ parent: 'row' })` and `({ parent: 'file' })` hold a testbed row and the kit off the shelf as the kit is held (the file with both tools since 2026-11-27, Tab pressed for the world tool), and `toolSelftest()` (~3 s) says who is refused and why (colourless, a node twice, at install or at `B`) and who isn't (a row with worlds alone; a named file, a baked file, flat ground and the D = 9 scatter off the shelf with both tools, edit-saved-plan Q1 (a); the baked sphere takes a drop and a block, each to the frame and undone), and makes the scatter, the lattice, the caves and a file over a lowered limit real at `B` (ids, root, no flush, a drop and its undo), and drops the D = 9 scatter's file on D = 20 flat ground **in steps** (the log and the frame standing while it bakes, a second drop refused, landing over frames, one go the same root, a new world ending a second one), with **16 mutants** (`TOOL_MUTANTS`, `mutant-tool-<k>.html`; since 2026-11-27 a baked file refused again, and a file given worlds alone at install or at `B`). **The preview's detail** (gizmo-log §11) is in `previewSelftest`: a child of eight chunks cast at the bake's voxels, and the page's own frames on a solid block (coarse just opened, a lod at a time while still, lod 1 moving or held, the keys); its mutants are 15 now. `SCENE_QUICK=1` lands 6 drops (12 by default), for mutation checks.

## CI: the Node suite, nightly

`.github/workflows/nightly.yml` (2026-11-27, [maintenance.md](maintenance.md) §6) runs `npm test` on GitHub's `ubuntu-latest` (2 cores, 7.9 GB), Node 22, at 08:23 UTC. A scheduled run goes ahead only when main has a commit in the last 26 hours; otherwise it stops after the checkout, one billed minute. *Run workflow* on the Actions tab runs it whatever the age. A failed run emails whoever last changed the cron line. The browser suite needs a GPU and isn't run; the block-showroom parts skip.

**The first green run** (run 45962175031, 2026-11-27): 48 min, 435 tests, 426 pass, 9 skipped (block-showroom), 0 fail. Node runs one file at a time there (2 cores), in name order. Memory peaked at 5.6 GB in `stream-core.test.js` (4.8 GB alone); every other file stayed under 1.7 GB.

**A run that ends "The operation was canceled"** with no failing test has most likely run out of memory: the runner dies, and GitHub reports a cancel. The workflow prints a `MEM` line a minute (used memory and the largest processes), so the last one names the file. The first two runs ended that way in `ply-core.test.js`: a mutant failed an `assert.deepEqual` of 23,816 words, and Node 22 diffed the two arrays into 10 GB of buffers to write the message. The Mac never touched most of those pages (RSS 2.7 GB), so it was invisible locally. The fix was in the test (`sameList`, under ply-core above), and CLAUDE.md has the rule.

## Scripts

### Generators of results and data

#### node experiments/records.mjs

`node experiments/records.mjs` (~1 min) regenerates `docs/records-results.md`; `--quick` (R=128, ~5 s) prints only.

#### node experiments/lattice.mjs

`node experiments/lattice.mjs` (~25 min, ~3 GB) regenerates `docs/lattice3d-results.md` and `docs/data/lattice.json` (every R at the first budget's cube, turned and trait variants, unique yield at small R, the largest lattices now, align); `--quick` prints. It measures job times, so **run it on an idle machine**.

#### node experiments/scatter.mjs

`node experiments/scatter.mjs` (~50 s; last run 2026-11-27) regenerates `docs/scatter-results.md` and `docs/data/scatter.json` (build phases, nodes and bytes per specimen, overhang); `--quick` prints D = 10. It measures job times, so **run it on an idle machine**. The scatter world's views are a world of `experiments/rays.mjs`.

#### node experiments/tuples.mjs

`node experiments/tuples.mjs` (~20 s) writes the node graph as uint32 triples for DataPrism into `worlds/` (gitignored; views A, B, D, L of two lattices, build and depth-first order) and their previews to `docs/images/tuples-*.png` (docs/nodesastuples.md §6); `--print` prints only.

#### node experiments/offsets.mjs

`node experiments/offsets.mjs` (~45 s) writes repeat offsets (pairs of places holding the same node, per level, int16 triples) for two lattices and two IFS rows into `worlds/`, previews to `docs/images/offsets-*.png` (projections and `-slice`), and `docs/data/offsets.json` (nodesastuples.md §8). Both scripts draw with `experiments/dataprism.mjs`, which mimics DataPrism's normalisation and 8-bit dedup.

#### node experiments/kit.mjs

`node experiments/kit.mjs` (~2 min) regenerates `docs/kit-results.md`, `docs/data/kit.json` and the previews `docs/images/kit-*.png` (the knobs: nodes, classes, voxels, build and plan times; the colour field's cost; the cut at rest from the default view and a street at D = 12, 14, 16, with how many of its chunks are copies); `--print` prints only. It measures job times, so **run it on an idle machine**.

#### node experiments/binaryoutput.mjs

`node experiments/binaryoutput.mjs` (~11 min) regenerates `docs/binaryoutput-results.md` and `docs/data/binaryoutput.json`, and writes `worlds/*.vdag`: every world at D = 10 in each candidate file encoding, each read back and held to the world's own store; baked colour's cost; the readings are in `docs/binaryoutput.md`. `--print` prints only; `--quick` drops the noise world, the 128³ lattice and colour. It measures job times, so **run it on an idle machine**. These compare the candidates; the format as built is `vdag-core.js`, which opens them.

#### node experiments/clay-depth.mjs

`node experiments/clay-depth.mjs` regenerates `docs/data/clay-depth.json`: raster against ray in headless Chrome on the clay worlds at D = 12 to 28, the page's `rasterVsRay()`, for where the ray pass's float32 eye stops being good enough; `--print` prints only.

#### node experiments/lod-acne.mjs

`node experiments/lod-acne.mjs` (~2 min the first time, ~1 min after) regenerates `docs/lodacne-results.md` and `docs/data/lodacne.json`: **lod acne**, the see-through holes a coarse lod opens in content opaque at lod 0 (docs/lodacne.md). It builds its worlds from the assets' `.glb` (the barbarian hollow and solid, the closed knight) with `mesh-vdag.mjs` into `worlds/lod-acne/`, kept between runs, and never reads the `.vdag` files in `test-3d-models/`. Then per lod 1–4 and rule it counts holes (an opaque coarse column, per axis, with no kept cell; `expandChunk`'s `cells`), dents and kept cells. It stops if *any*'s projection isn't the fine one's, or (D ≤ 8) the DAG walk's isn't lod 0's cells'. `--print` prints only, `--quick` runs D = 8, and `.vdag` paths measure those instead. Axes only, no oblique views.

#### node experiments/label-sketch.mjs

`node experiments/label-sketch.mjs` (~3 min, ~1 GB) regenerates `docs/labels-results.md`: E1 + E3 of multidag-attributes.md on the caves (shape A against B, full and masked, held to each other by root id; label histograms; the exact material plurality against the sampled rule at lods 1–4, over every cell by occurrence counts); `--quick` and `--D=` print only. Its label store is a stand-in for typed leaves. Readings in `docs/labels-log.md`.

#### node experiments/label-kit.mjs

`node experiments/label-kit.mjs` (~3.5 min) regenerates `docs/labels-kit-results.md`: E1b on the kit (labels-log §8). Materials per part, assembly, slot or placed assembly, from a hash of their own (never `kitPlan`'s draws), with shape, A and masked label DAGs composed from the plan as `buildKit` does. They are held to `buildKit`'s shape and to each other by root id, and to a plan-walking oracle (dense at D = 8, sampled elsewhere). Then sweeps over D, materials and libraries, histograms, and E3 with the first-voxel (baked) rule. `--quick` and `--D=` print only. Readings in `docs/labels-kit-log.md`. Both label sketches share `experiments/label-core.mjs` (the label store, a chain-preserving `transform`, the checks, the rules); a change there must leave `label-sketch.mjs --quick`'s output unchanged.

#### node experiments/label-mesh.mjs

`node experiments/label-mesh.mjs` (~6 min, ~1.2 GB) regenerates `docs/labels-mesh-results.md` and `docs/images/labels-mesh-d10-*.png`: E1b on the Halloween pack (labels-kit-log §6). The atlas's 27 swatches as labels, cut from the image's colour jumps; a voxel's label is its nearest triangle's swatch, found top down by candidate lists (the triangles within d + 2r of a cell's centre). Two rules for closed shells' insides: `nearest` (the swatch fills the shell) and `interior` (a label of its own wherever no triangle touches, by a *skin* bit DAG built with every triangle an open sheet). Shape, A and masked held to each other by root id and to a grid oracle of their own (exact ring search; every voxel at D = 8, 20,000 sampled deeper). Then nodes, bytes against baked words, histograms, E3, and the nearest rule's volume plurality against the skin's. `--quick` and `--D=` print only. Needs the pack in `test-3d-models/`. Readings in `docs/labels-mesh-log.md`.

#### node experiments/coverage.mjs

`node experiments/coverage.mjs` (~2 min, ~0.8 GB) regenerates `docs/coverage-results.md` and `docs/data/coverage.json`; `--quick` (R=128, ~5 s) prints only.

#### node experiments/rays.mjs

`node experiments/rays.mjs` (~2 min; last run 2026-11-27) regenerates `docs/ray-results.md` and `docs/data/ray.json`; `--quick` prints only. It measures job times, so **run it on an idle machine**.

#### node experiments/path-cost.mjs

`node experiments/path-cost.mjs` (~40 s) regenerates `docs/path-cost-results.md` and `docs/data/path-cost.json`: the path rule's cost model fitted to the real-GPU bench times written in the script; `--print` prints only. **New bench times go in its `VIEWS`**, then re-fit and update the viewer's `?density` default. A bench from another browser goes in as `check: true` (reported, not fitted): Chrome costs about twice Safari on the same GPU.

#### node experiments/attrs.mjs

`node experiments/attrs.mjs` (~4 min) regenerates `docs/attrs-results.md` and `docs/data/attrs.json`: mean accuracy per meanDepth, job time with colour, bytes per view; `--quick` prints. It measures job times, so **run it on an idle machine**.

#### node experiments/stream.mjs

`node experiments/stream.mjs` (~4.5 min; last run 2026-11-27) regenerates `docs/stream-results.md` and `docs/data/stream.json`; `--quick` (~20 s) prints only. It measures job times, so **run it on an idle machine**.

#### node experiments/fractal-sharing.mjs

`node experiments/fractal-sharing.mjs --from=6 --check=10 --pic=10` (~60 min on 11 workers, peak ~3 GB) regenerates `docs/fractal-results.md`, `docs/data/fractal.json` and `docs/images/fractal-shapes.png`: the fractal depth study (docs/fractal-plan.md). Seven shapes from `experiments/fractal-shapes.mjs` are built top down at D = 6 to each one's `deep` (11–13), with per-level tree, DAG and Oh classes, the skin, an SVDAG byte model and the voxels asked. Each is checked at `--check` D against a brute-force build, same root id. `--D=` caps every shape's depth, `--only=` picks shapes, `--print` writes nothing, and `--report` remakes the results doc from the JSON without building. Its build times are reported, so **run it on an idle machine**. `experiments/fractal-report.mjs` writes the doc. Readings in `docs/fractal-findings.md`.

#### node experiments/grammar-sharing.mjs

`node experiments/grammar-sharing.mjs --from=6 --D=20 --check=8 --cross=12 --pic=8` (~5 min, one thread; half of it the flake's D = 12 fractal build) regenerates `docs/grammar-results.md`, `docs/data/grammar.json` and `docs/images/grammar-worlds.png`: the grammar world's step 1 (docs/cyclicworld.md). Each catalogue grammar is built with the situation memo at D = 6–20, with per-level DAG, situations, the most copies a situation lists and Oh classes; the root stabilizer; voxels and skin exactly (BigInt); the SVDAG byte model; and the build time (median of five). Checks: the memo against `fromDense` over the oracle at D = 6 to `--check`, the flake against the fractal study's octahedral build to `--cross`, and the sponge against the ·FEV row at even D to 16. `--only=` picks grammars, `--print` writes nothing, and `--report` remakes the doc from the JSON. Its build times are reported, so **run it on an idle machine**. Readings in `docs/grammar-findings.md`.

#### node experiments/grammar-twists.mjs

`node experiments/grammar-twists.mjs [--D=20] [--check=6] [--pic=4,6]` (~4 s) prints the tables of `docs/grammar-findings.md` §8 and writes `docs/images/grammar-twists.png`: the strut candidates for the twisting lattice (frame10, gym10, pinwheel9), each with its untwisted control, and the thread. Per grammar: cells and their stabilizer (rotations + others), the root's stabilizer, the DAG and Oh classes at a copy level and an octant level, growth per two levels, the DAG and memo at D = 20, the build time, and the whole DAG and classes against the control at D = 12, 16 and 20. It checks the memo against `fromDense` over the oracle at even D up to `--check`, and throws if they differ. `--search` prints the census of the 4,096 subsets of each family of struts (connected, all three axes) by stabilizer, and writes nothing. Its build times are reported, so **run it on an idle machine**.

#### node experiments/grammar-lod.mjs

`node experiments/grammar-lod.mjs` (~2.3 min at D = 10, one thread; most of it the sealed sponge's lod 0) regenerates `docs/grammar-lod-results.md`: the grammar world's step 3, porous worlds at lod (docs/cyclicworld.md, readings in `docs/grammar-findings.md` §10). For each grammar in the viewer's menu, lods 1–6 and every rule chunk-core has (`expandChunk`'s kept cells, buried ones too), it measures the **silhouette** along each axis through the whole world (fill: drawn columns over the true ink Σf; error per column against the binary floor; holes), the slab coverage one brick deep (coverage-findings'), records against *any*'s and kept volume. The fine side is exact and never dense: a node's projection along an axis is memoized per node (its children's OR-ed into quadrants), and the slab's fine count is a sum of popcounts of level-(lod + 3) nodes' projections. It stops if *any* doesn't draw exactly the columns with f > 0, if a rule draws an empty column, or (D ≤ 8) if the projection isn't lod 0's cells, column and brick segment. `--D=` sets the depth and prints only, as does `--print`. `test/grammar-core.test.js` imports its `measure` at D = 8 (~1 s): the frame's alphas (3/4)^⌈lod/2⌉, *any*'s fill = 1/alpha, *shadow*'s silhouette = *any*'s, and *adaptive* under *any*.

#### node experiments/grammar-lod-shots.mjs

`node experiments/grammar-lod-shots.mjs [--D=10] [--only=flake,frame10]` (~3.5 min, headless Chrome on the GPU) writes `docs/images/grammar-lod-<world>-<view>.png` and prints a table: the step 3 pictures. Each grammar of the menu at D = 10 from three views (near, the opening view, twice as far: lods about 2, 3 and 4 in the middle of the frame) under *shadow*, *any* and *adaptive*, beside a **lod-0 reference** (`rule=locked&lock=0`) drawn at 2× the pixels and box-filtered in linear light. *Ink*, the frame's mean linear luminance above the background, over the reference's, is how much heavier a rule looks. The check is that the reference's ink at 1× and 2× agree (a pixel centre samples lod 0 without bias). A finer lod isn't a reference: a rule's over-fill at a lod doesn't shrink with the pixels. The sealed sponge has no reference, only its cubes. Not a bench: frame times aren't read.

#### npm run hashcons

`npm run hashcons` (~2 min, ~1.1 GB) regenerates `docs/hashcons-results.md` and `docs/data/hashcons.json`; `node experiments/hashcons.mjs --quick` (~5 s) prints R ≤ 64 to the terminal and writes nothing.

### Sketches and measurements (print only)

#### node experiments/kit-ornaments.mjs

`node experiments/kit-ornaments.mjs` (~1 min) prints what a larger ornament set costs (docs/kit-findings.md §5): the build at 0 to 2,048 ornaments (past `KIT_LIMITS`, set on the descriptor), the ornaments themselves, and the D = 14 street view. Prints only. It measures job times, so **run it on an idle machine**.

#### node experiments/flatten-cost.mjs

`node --max-old-space-size=8000 experiments/flatten-cost.mjs [filter]` (~1 min) prints what saving an edited world costs (docs/save-edits-log.md §2): for each world the page edits, its skin (`surfaceOf`), whether it's under `FLAT_MAX`, and for those that are, the words from the world's own field and the six-bit file. Prints only. It measures times, so **run it on an idle machine**.

#### node experiments/edit-cost.mjs

`node experiments/edit-cost.mjs` (~10 s) prints what edit-core costs (docs/edit-log.md §5): a click on the clay worlds, the colour table's lookups and rebuilds, the exact full test. It measures job times, so **run it on an idle machine**.

#### node experiments/edit-stream.mjs

`node experiments/edit-stream.mjs` (~2 min) prints what a click costs the view (docs/edit-stream-log.md §6): chunks in a flip, frames from click to flip on the virtual clock, what's left behind it, setRoot and recover. No browser ran, so upload and hops aren't in it. It measures job times, so **run it on an idle machine**.

#### node experiments/mesh-sketch.mjs

`node experiments/mesh-sketch.mjs` (~3 min; `--quick`, `--D=`) prints docs/colororgeneralfields.md's numbers: three made-up meshes voxelized into the DAG (held to a dense oracle at D = 8), baked words by rank, exact coarse means by prefix sums. A sketch. `node experiments/mesh-vdag.mjs <asset.glb> [--D=8,10] [--mode=conservative|centres] [--out=dir]` (~20 s; D = 12 only when asked, `--D=8,10,12`, several minutes an asset) turns a real glTF binary into world files (in conservative mode with its baked colours in `ATTR`, six bits a channel unless `--bits=8`; `--bake=off` for the shape alone, byte for byte the old files), beside the asset by default, and with `--PNG=1` front, side and top previews coloured by the texture (`--PNG=0`, the default, skips them). In conservative mode it also builds the skin (`skinOf`, every voxel that can show, a cap term included) and bakes a word per skin voxel in rank order (`bakeSkin`, glb-colour step 1), held to: skin ⊆ shape by id, every lod-0 record in the skin at every depth, and at D = 8 the skin to a dense oracle and every word to `baker`. It prints what the bake costs (glb-colour-log §1), and what the baked field's means cost every drawn record at lods 0–4, with how often a cell falls back (§2), and the job itself with the baked field against no colour and a named field, every word held to the mean (§3), and what each part of the file costs (§4); every file is read back and written again to the same bytes, and at six bits `bitsCost` holds the job's words from the file to the baked ones (lod 0 the same, a step at most above; §5). `--hollow` writes the skin as the shape, `--bake=off` skips the bake. The rest: welds seams, caps holes so the winding number stays exact, cuts alpha-mask cards by their texels (`M.keep`, which the oracle asks too), multiplies vertex colours, converts JPEG through `sips` or `ffmpeg`, and checks D = 8 against the oracle. Assets tried: a character, a whole level, two Tripo characters, an FBX prop pack (colororgeneralfields §3). An FBX goes through `experiments/fbx-to-glb.py` first (Blender headless; it wires an atlas left unwired). Both share `experiments/mesh-core.mjs`; mesh-vdag's reader, analysis, bake and previews are `experiments/mesh-asset.mjs`, shared with label-mesh.mjs (its pure half is `experiments/glb-core.mjs`, re-exported, which convert/ runs in a browser) (moving them out left mesh-vdag's files and previews byte for byte the same). Assets live in `test-3d-models/` (gitignored).

#### node experiments/copy-offset.mjs

`node experiments/copy-offset.mjs` (~3 s) prints docs/scenegraph.md §3.1's table: what a second copy of a specimen costs a DAG by its offset's alignment (+1 to +64 voxels) and turned. Prints only.

#### node experiments/scene-sketch.mjs

`node experiments/scene-sketch.mjs` (~2 min; `--quick` ~1.5 min, `--only=abcd`, `--knight=<file.vdag>`) prints docs/scenegraph.md §11's numbers, through scene-core.js: placements (whole-voxel offset, 24 turns, power-of-two scale, down by *any*) baked into a parent's DAG (`bakeScene`: aligned nodes shared, the rest built top down, memoized) and the same placements as overlays (`compositeWorld`: actor-core's solid, room and fill asked of each child in its own frame). The oracle first: bakes equal a dense stamp by root id at D = 8, the composite equals the bake on random boxes, fills and rooms, fliers move byte for byte on both (shuffled, rooms on and off), and its own dense stamp (the mutants are scene-core.test.js's since the core was promoted). Then the knight (test-3d-models/'s D = 8 file; a specimen stands in without it) baked into the D = 12 kit by offset, turn and scale, collided with as 16 to 1,024 overlays, and walking through a flock. A sketch, not the engine. It measures times, so **run it on an idle machine**.

#### node experiments/kit-sketch.mjs

`node experiments/kit-sketch.mjs` (~25 s) prints the kit world sketch's numbers (docs/kit-plan.md §1: nodes, voxels, build time per variant) and renders its previews to `docs/images/kit-sketch-*.png` with a CPU ray caster; `--print` prints only. A sketch, not the world: no tests, no viewer.

#### node experiments/cave-sketch.mjs

`node experiments/cave-sketch.mjs` (~90 s, ~0.3 GB) prints the caves sketch's numbers (docs/caves-plan.md §1: chambers, pools, tunnels, nodes, build time at D = 10–12) and renders its previews and map to `docs/images/cave-sketch-*.png`; `--print` prints only, `--D=<n>` one depth, `--check` compares the DAG with the voxel rule at sampled points. A sketch, not the world.

#### node experiments/scene-try.mjs

`node experiments/scene-try.mjs` (~1 min; `--D=`, `--n=`) prints step 5's Node numbers (docs/scene-log.md §5): the knight's baked files (`worlds/scene/knight-d8.vdag`, `-d10`, made by mesh-vdag.mjs with `--name=knight --out=worlds/scene`) dropped into the D = 14 kit by the page's own path (`pick` down, `dropAt`, `snapRef`, the scene log): bake ms, the store's and the root's growth, the place memo, the paint, the tail with and without poses, a second copy at each snap, then a session of 48 drops at each snap, upright and turned. Prints only. It measures times, so **run it on an idle machine**.

#### node experiments/placement-sketch.mjs

`node experiments/placement-sketch.mjs` (~2 min; `--only=abcde`; `--only=ab --D=12` for the D = 12 scatter, ~2 min, run with `--max-old-space-size=8192`) prints docs/vdagplacement.md's numbers, through scene-core, scatter-core and edit-core unchanged: the scatter world against hills plus one `bakeScene` placement a specimen from the scatter's table (it stops unless the two roots are one id); a worker-built world's keys imported as a real store (every id kept); where `dropAt` lands by parent and pitch (the face hit, the move a pixel makes, the share buried), and on hills against `restingY`; a drop's cost on flat ground, hills, the scatter and the kit; the 24 turns as six downs of four spins. The knight's rows need `worlds/scene/knight-d8.vdag`. A sketch: prints only, no tests. It measures times, so **run it on an idle machine**.

#### node experiments/onelog-cost.mjs

`node experiments/onelog-cost.mjs` (~25 s) prints what the one log's colour costs a job (docs/onelog-log.md §2): flat ground at D = 10 with 64 blocks, 16 baked drops, or both in one log, the chunks of the edited region at lods 0–2, by today's roads and by the one table. Prints only. It measures job times, so **run it on an idle machine**.

#### node experiments/edit-saved-shots.mjs [outdir]

`node experiments/edit-saved-shots.mjs [outdir]` (~25 s) draws docs/edit-saved-log.md's pictures, `docs/images/edit-saved-{wide,top,foot}-lod{1,2,3}.png` (A | A′ | where they differ, §3, the same bytes as first made) and `edit-saved-a2-…png` (A | A″ | where they differ, §5): D = 9 clay with a 128 ball, saved, reopened baked and edited again (a named sphere half in the top, the baked balls half in the ground, blocks of three sizes, a break), the job's own words at each lod under A (the engine's sceneField with a stand-in block table that asks at the cell's centre), A′ (written in the script from A one level down, owners asked of A over a NaN base) and A″ (the engine), through a CPU ray cast of a 256³ box. Prints how many shown cells differ and by how many six-bit steps. A sketch: no tests.

#### node experiments/knight-inside.mjs [file.vdag ...]

`node experiments/knight-inside.mjs [file.vdag ...]` (~1 s) prints what a carved knight's inside shows (docs/onelog-plan.md §5, onelog-log §4): skin against inside, the cube each inside voxel's mean climbs to, the steps to the nearest skin, and how bright the words and the means are. Dense, so D ≤ 8 (`worlds/scene/knight-d8.vdag` by default). Prints only.

#### node experiments/ssao-sketch.mjs

`node experiments/ssao-sketch.mjs` (~3 min; `--print`, `--only=kit,caves`, `--size=`) prints docs/vdagssao.md §4's numbers and writes `docs/images/ssao-*.png`: G-buffers from a CPU ray cast of the DAG (kit-sketch's walk), ambient occlusion traced in the DAG itself as the reference (128 cosine rays a pixel, R = 2 and 8 voxels), and against it the hemisphere kernel, GTAO (the page's), voxel corner AO, and GTAO on the viewer's own depth (24 bits at its near plane, normals from depth), on seven views (the kit near, a street and its opening view, the caves, hills, flat ground, the knight if `worlds/scene/knight-d8.vdag` is there). A sketch: prints only, no tests.

#### node experiments/ssao-bench.mjs

`node experiments/ssao-bench.mjs` (~6 min; `--only=`, `--shots=0`, `--clock=timer`, `--size=`, `--dpr=`) runs the page's `ssaoBench()` in headless Chrome on the GPU at 2560×1600 on six views and screenshots each off, on and AO alone to `docs/images/ssao-gpu-*.jpg` (vdagssao.md §5). GPU timer queries charged SSAO for part of the raster pass on the M2 Max, so the wall clock is the default. It measures frame times, so **run it on an idle machine**.

#### node experiments/morebricks-sketch.mjs <file.vdag ...>

`node experiments/morebricks-sketch.mjs <file.vdag ...>` (~35 s for twelve files) prints docs/morebricks.md's table: each baked world's words in memory today (4 bytes a word plus block sums), in bricks.md's 4³ bricks over the skin's box (a dense directory, five modes), and in rank blocks of 64 with the same modes but axis (block sums kept). Exact byte counts, no timing. Prints only.

#### node experiments/astravdag-sketch.mjs [path/to/tsvdag]

`node experiments/astravdag-sketch.mjs [path/to/tsvdag]` (~5 s; the default path is `../../openai/tsvdag` from the repo) prints docs/astravdag.md §2's table. It copies that project's `src/` to a temporary folder, changes two lines of its `dag.js` so that turns and shifts can be switched off (it stops if either line has moved), and counts the nodes of 48 surface tiles and 96 underground ones, with every transform setting and with all tiles interned into one table. It checks the full-transform copy against the unpatched build node for node. It skips if the folder isn't there. Exact counts, no timing. Prints only.

#### node experiments/dense-colour-sketch.mjs [file.vdag]

`node experiments/dense-colour-sketch.mjs [file.vdag]` (~10 s) prints docs/densecolor.md's numbers: the D = 8 knight (`worlds/scene/knight-d8.vdag` by default) with a word for every voxel (the nearest skin word filled inward), its skin, a 256-colour palette and a painted stand-in, each as words by rank (raw, gzip, packed in blocks of 64), as a colour DAG with air as don't-care, and as a lossy octree; then occupied cells at levels 1–4 at D = 8 and 10 (the inside at a coarser grain). Dense, so its tables take D ≤ 8. Prints only.

#### node experiments/instant-sketch.mjs

`node experiments/instant-sketch.mjs` (~45 s; `--asset=<file.glb>`, `--clip=`, `--sizes=64,128,256`) prints docs/instantvoxels.md's numbers (the idea is parked, 2026-11-14): a skinned glTF (the goblin's walk in `test-3d-models/convert/`, by a skin and clip reader of its own, which glb-core doesn't have) voxelized every frame into a box of 64³ to 256³ and turned straight into chunk-core's records with no DAG, each stage timed; the same frame through `fromDense` and `expandChunk`, whose records it must equal as (cell, mask) on every chunk; the clip as a flipbook in one store; how many voxels change a frame and for a quarter-voxel move. Its voxelizer (Schwarz and Seidler's triangle/box test, **inside the triangle's bounds only**: the test alone is ten of the thirteen axes) is held to the triangle clipped by the cell at n = 32. A sketch: prints only, no tests. It measures times, so **run it on an idle machine**.

#### node experiments/scene-cost.mjs

`node experiments/scene-cost.mjs` (~1.5 min) prints what the scene field costs a job (docs/scene-log.md §2.2): every chunk of the D = 10 kit's cut at lods 0–2, with 1 and 16 baked stand-ins placed, by the kit's field and by the scene field. Prints only. It measures job times, so **run it on an idle machine**.

#### node experiments/actor-sketch.mjs

`node experiments/actor-sketch.mjs` (~4 min) prints docs/actors.md's numbers: fliers and walkers in fixed point, every move held to a dense grid at D = 8 (shuffled order, the room cache and six mutants), voxel bodies against the world, cost per actor on the real worlds, sight and a body's records; `--only=ab` picks sections, `--quick` (~45 s). A sketch, not the engine. It measures times, so **run it on an idle machine**.

#### node experiments/actor-room.mjs

`node experiments/actor-room.mjs` (~20 s) prints how far the page's actors keep from the eye (docs/actors-log.md, "More room"): the old leash (48, 16) and the new (96, 32), each kind, the eye still and flying, on flat ground at D = 10. Prints only.

#### node experiments/coverage-far.mjs

`node experiments/coverage-far.mjs` (~20 s) prints slab coverage to lod 5 for three shapes (coverage-findings §3, "Far lods").

### Converters

#### node experiments/ply-vdag.mjs <file.ply ...> [--D=8,10] [--bits=6|8] [--bake=off] [--out=dir] [--point=cube:1|ball:2] [--opacity=0.2] [--colour=vertices]

`node experiments/ply-vdag.mjs <file.ply ...> [--D=8,10] [--bits=6|8] [--bake=off] [--out=dir] [--point=cube:1|ball:2] [--opacity=0.2] [--colour=vertices]`: convert/'s `convertPly` over an fs stream, so the same bytes as the page, beside each file by default (a textured mesh's TextureFiles read from beside it); prints what each stage took. The user's large files: 5 million ASCII points to D = 8 and 10 in 6 s; the 1.8M-face scan mesh in 2 min before the grid start, about a minute after it, and about 40 s coloured from its vertices (convert.md §PLY, the answers).

### Browser scripts: benches, shots, explain

#### node test/browser/drop-steps.mjs [--D=12] [--turn=] [--scale=] [--dx=] [--dz=]

`node test/browser/drop-steps.mjs [--D=12] [--turn=] [--scale=] [--dx=] [--dz=]` (~2 min; the D = 12 scatter's file built once into `worlds/`, ~40 s) drops the scatter on D = 20 flat ground the way a person does (the file opened, flat ground from the menu, B, a drop) and prints the bake's frames and time, the flip, and the page's longest gap between frames (docs/scene-log.md §6). It measures frame times, so **run it on an idle machine**.

#### node experiments/edit-bench.mjs

`node experiments/edit-bench.mjs` (~3 min) prints `editBench()`'s table from headless Chrome in a small window: hops, jobs, install and `setRoot`. A real GPU's frame and upload are only in `?editbench` on a real machine. It measures job times, so **run it on an idle machine**.

#### node test/browser/edit-shots.mjs

`node test/browser/edit-shots.mjs` screenshots edit mode into `docs/images/edit-*.png`. `node test/browser/scene-shots.mjs [outdir] [filter]` (~1 min; 40 under SwiftShader) opens the knight's files through the file input, drops them in the D = 14 kit and screenshots them into `docs/images/scene-*.png`, printing each drop's bake, nodes, memo and flip. `node test/browser/actor-shots.mjs [outdir] [filter]` screenshots fliers into `docs/images/actors-bodies-*.png`. `node test/browser/preview-detail.mjs [outdir]` (~1 min) prints what each lod of the knight's preview costs (cubes, making, one draw) and what's drawn while a handle is held, with shots to `docs/images/gizmo-detail-*.png` (gizmo-log §11); it measures times, so **run it on an idle machine**. `node test/browser/gizmo-shots.mjs [outdir] [filter]` (~1 min) drives the placement box with the real mouse and keys on hills and in the kit and screenshots each step into `docs/images/gizmo-*.png` (the knight's file if it's there, the selftest's children if not). `node test/browser/carve-shots.mjs [outdir] [filter]` (~45 s) drops the knight's files on flat ground at D = 20 and carves them with real breaks (a tunnel, a slice from above, the front cut away; a ray a voxel column), screenshotting each stage into `docs/images/carve-*.png` and printing what it cost (onelog-log §4).

#### node test/browser/explain.mjs '<towerSelftest opts JSON>'

`node test/browser/explain.mjs '<towerSelftest opts JSON>'`: print a report and explain its first failures.

#### node test/browser/shots.mjs <page> <tag>

`node test/browser/shots.mjs <page> <tag>`: screenshot every axis into `docs/images/`. `node test/browser/chunk-shots.mjs` and `stream-shots.mjs` do the same for the two viewers (stream shots wait for convergence, several minutes under SwiftShader).

#### node animation/check.mjs

`node animation/check.mjs` (~2 s) prints every number the explainer film shows. It also holds the film's data to dense checks of its own: the town round-trips through its DAG; the tree's counts are the census's; the world's turns, read back, match its DAG; the pyramid's words are dense means; the walked rank is `baked.rank`; and a brick's range mean is its words summed one by one (`===`). It exits 1 on a failure. `node animation/shots.mjs [outdir] [seconds...]` (~1 min) screenshots the film paused at those times (two a chapter by default) in headless Chrome on the GPU, and prints any console error. A change to a chapter is checked by reading its frames.

### Serving

#### npm run serve

`npm run serve` (`serve.py`: http.server with `Cache-Control: no-store`, so a reload never mixes fresh and cached modules), then `http://localhost:8000/sol-v4-tower-contact-sheet.html`. Add `?selftest` (quick) or `?selftest=full` to run the probes on this machine's real GPU. The streamer: `http://localhost:8000/stream-viewer.html`.

## Generated results

`docs/{hashcons,records,coverage,stream,ray,attrs,path-cost,labels,labels-kit,labels-mesh,lodacne,fractal,grammar}-results.md` are generated; the readings go in the matching `-findings.md` (`expand-findings.md` for records, `path-occupancy.md` for path-cost, `labels-log.md` for labels, `labels-kit-log.md` for labels-kit, `labels-mesh-log.md` for labels-mesh, `lodacne.md` for lodacne).
