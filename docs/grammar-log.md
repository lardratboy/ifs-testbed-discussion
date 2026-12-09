# The cyclic grammar world: log

*Step 1 of [cyclicworld.md](cyclicworld.md), started 2026-12-08 on `feature/cyclic-world`. What was built, in what order, and what went wrong on the way. The readings against H1–H6 are in [grammar-findings.md](grammar-findings.md), the numbers in [grammar-results.md](grammar-results.md) (generated).*

**In short.** `grammar-core.js` holds the format, the validator, `buildGrammar` with the situation memo, the oracle `voxelOf` and a catalogue of the three grammars you chose (the octahedron flake, the 56/64 sponge, the twisting lattice) plus the twist's untwisted control. The memo's build matched the oracle by root id the first time it ran, for all four, and every D up to 20 builds in 12 ms or less. The flake is the fractal study's octahedral IFS id for id (277 nodes at D = 12, the number the study published), and the sponge is sol-v4's ·FEV row id for id up to D = 16, where the testbed's rule stacks end. `test/grammar-core.test.js` (22 s) holds all of that, plus the stabilizers, the pinned counts and 17 mutants of the core's text. `experiments/grammar-sharing.mjs` writes the results doc in about 5 minutes, half of it the fractal study's D = 12 build, which is the cross-check.

**What went wrong was all in the checking, not the build.** The sponge's cross-check failed at D = 18 and 20 because sol-v4 keeps eight radix-4 levels of rules (`MAXL = 8`), so its row is empty past D = 16. Three mutants survived the first runs, and each one showed a gap in the test's content rather than in the core. Two were equivalent on the catalogue as it stood: the cube shortcut is only asked about a box it half covers when a stopped cube sits off the grid on exactly one axis, which no catalogue grammar does. That needed a fixture. The third, the dedupe of repeated copies, was dead code, and it's gone (§6). The twisting lattice also had to be designed here, because a cube body can't show a turn (§3).

## 1. The format, as built

A grammar is `{ name, axiom, grid, symbols: { S: { body, rules } } }`. A rule is `{ sym, e, off, k }`: a copy of `sym` at 2^−k of its parent's side, turned by the Oh element `e` (dag-core's encoding), with its box's low corner at `off` in units of the parent's side ÷ 2^grid, in the parent's own frame. So the flake's six copies at ±½ are `off` = (2, 1, 1), (0, 1, 1), … with `k` = 1 on a grid of quarters, and the sponge's 56 are the cells of the 4³ grid with `k` = 2.

- **Offsets are turned by the parent**, which is the trap `grammars.md` §1 found. The build composes a child's turn as `MUL[parent * 48 + rule]` (the rule's turn first) and turns the child's centre by the parent's turn alone. Two mutants (child first, offset turned with the child) are caught on the twist at D = 2–4.
- **Integers only.** A copy is `[sym, turn, x, y, z, n]`: a box `[x, x + 2^n)` in voxels relative to the node it's listed under. A turn acts about the box's centre, which is a half voxel when the side is 1, so centres are doubled (`2x + 2^n`). Nothing in the build or the oracle is a float except `2 ** n` and the offsets times a power of two, which are exact.
- **When a copy stops.** A copy of side 2^n expands while n ≥ E = max(m + 1, max over its rules of k + m_child): only while every child it would make is at least its own body's size. Below E it draws its body. A cube body fills its box at whatever size it stopped. A pattern body draws only at exactly 2^m, or the build throws. E is worked out once, in `validate()`, and the build and the oracle both read it, so a mutant of E passes the oracle check. The flake's pinned E and the sponge's row cross-check catch it.
- **The validator** refuses: no symbols, an axiom that isn't one, a grid outside 1–8, a body of more than 4³ or with bits past its voxels, an empty body, a symbol with no rules, a rule naming no symbol, a turn outside 0–47, a size that isn't 2^−1 to 2^−grid, an offset that isn't three whole grid steps, a copy leaving its parent's box, and an offset that lands between voxels when the copy is at its body's size. The last is the plan's "every offset lands on a whole voxel": the smallest parent a rule fires in is 2^(k + m_child), so k + m_child ≥ grid, or the offset's low bits must be zero.

## 2. Bodies (your answer to §7 Q1)

Cubes by default. The one pattern body is the flake's, which its cross-check needs. **The octahedron sampled at 4³ is exactly the inner 2³.** A voxel's doubled centre has coordinates ±1 or ±3, so |x| + |y| + |z| ≤ 1 (≤ 4 doubled) holds for 1 + 1 + 1 = 3 and fails for 3 + 1 + 1 = 5. No centre lies on the face, so nothing depends on rounding. That's where the fractal study's octahedra end (`octahedral(D − 2)` stops at 4 voxels across), and why its D = 12 flake is "484M voxels" with voxels = skin: every voxel is one of a 2³ cluster.

## 3. The twisting lattice had to be designed

`grammars.md`'s twisting lattice is base 3 (six copies at 1/3) and shows its turns through the species it draws. Neither carries over: base 3 isn't dyadic, and with a cube body a turned copy is the same copy. **With cube bodies, a turn can only show if the rule set itself is asymmetric**, so I made one:

- the cells of the 4³ grid on a chiral path of three cube edges, from corner (0, 0, 0) along x, then y, then z to (3, 3, 3): ten cells, quarter size;
- each copy turned a quarter turn about its edge's axis (Rx = 10, Ry = 44, Rz = 17, the same codes as `grammars.md`);
- `twist0`: the same ten cells without the turns, as the control H4 needs. It's in the catalogue, marked `control`.

The path alone is kept by one half turn of Oh, the one that runs it backwards: (x, y, z) → (3 − z, 3 − y, 3 − x). That's twist0's stabilizer, 2. The turns break even that, so the twist's is 1. `test/grammar-core.test.js` works the argument with `MUL`: a symmetry of the world must keep the occupied cells (so it's 1 or the half turn h0), and h0 would have to carry each copy onto the copy at its image with the right turn. Since e_h0(p)⁻¹ ∘ h0 ∘ e_p falls outside {1, h0} for some cell, h0 isn't a symmetry. The classes find the same 1 and 2 at every D.

**What it looks like is your call.** A path of ten quarter-size copies has similarity dimension log 10 ÷ log 4 = 1.66, less than a surface, so it's a tangled thread, not a lattice of struts. At every D its voxels equal its skin. The picture is in the results doc. If you meant something else by "twisting lattice", it's a rule list to change (findings Q2).

## 4. The first build

Written in one pass from `fromRadix4`'s shape (dag-core.js): memoize on `level | situation`, expand the copies bigger than a child, keep the ones that cross it, recurse per octant and intern. Two shortcuts, both exact: no copy is EMPTY, and a node inside a stopped cube is `solid(n)`. At D = 4–6 all four grammars matched `fromDense` over the oracle, same root id, on the first run, and the flake at D = 12 was 277 nodes in 11 ms. `fromField` took 17.4 s for the same 277 nodes, on eleven workers.

**The oracle shares one function with the build: `childCentre`, the definition of `off`.** Everything else is separate. The build composes turns forward (`MUL`) and lists copies by box. The oracle maps the voxel's centre backward through each copy that holds it (`INV`), never forming a list. So a wrong composition order or a wrong inverse fails the check. A wrong `childCentre` passes it, and is caught by the cross-checks (mutant "grid step halved": the sponge at D = 2).

## 5. The oracle was 7 µs a voxel

That's too slow for the 2 million voxels of D = 7. It tried all 56 sponge rules at every level, recursing into each before testing its box. Testing the child's box first (a turn about the centre doesn't move the box) and working out every rule's centre once per (grammar, D) (`oracleOf`) brought the sponge to 2.7 µs and the rest to about 0.6 µs. D = 8, 16.8 million voxels, is a minute for the sponge, so the test stops at D = 7 and the sketch checks D = 6–8.

## 6. What the checks found

- **The sponge's row has eight levels.** sol-v4 sizes a rule stack for `MAXL = 8` radix-4 levels, so `rulesFor` drops the writes past L = 8 and the row at L = 9 or 10 is EMPTY. The cross-check runs to D = 16 and says why it stops. The sponge's counts at D = 18 and 20 rest on the oracle and on the constant growth, which the test holds to D = 20.
- **The census changes the store.** The first results counted `store.size` after the census and the skin, both of which intern nodes (`store.solid(k)` and `surfaceOf`'s skin). The store is now read straight after the build.
- **Mutant "cube shortcut on two axes" survived twice.** Dropping the z test from "this stopped cube covers the node" is only visible when a stopped cube covers a node on x and y but only half of it on z. The catalogue's cubes stop at 1 or 2 voxels on the grid of their size, so they never half-cover anything. I tried the flake's offsets with a cube body (the "cross of crosses" from plan §7's reply), but its copies are off the grid on two axes at once, never one. A fixture, `steps` (half-size copies a quarter step off on one axis, stopping at 2³), catches it at D = 2.
- **Mutant "repeats kept" survived: the dedupe was dead.** Sorting a situation's list is what makes its key canonical. Dropping repeated copies changed no id and no count, because no grammar here makes the same copy twice. A repeat would cost a memo entry, never a voxel, so the dedupe is gone and the comment says why.
- **Two validator probes threw for the wrong reason.** "Out past the high side" at [3, 0, 0] is also an odd offset at half size, so the mutated validator still refused it, as "between voxels". Each probe now matches its message, and the out-of-box probe is [4, 0, 0] at quarter size, which nothing else refuses.
- **No 2³ body has a trivial stabilizer.** Every subset of a cube's eight corners keeps some symmetry of Oh (the least symmetric keep 2). So the fixture that tests a turned pattern body (`chiral`) uses a 4³ body, lo = 0x0061011f, which no element of Oh keeps. The second fixture (`pair`) has two symbols with bodies of different sizes. A 2³-bodied symbol can't make a 4³-bodied one at half size (the child would be below its body), so in `pair` A makes A and B, and B makes only B.

## 7. Held by

`test/grammar-core.test.js` (~25 s, in `npm test`):

- the memo's build is the oracle's voxels (fromDense over `oracleOf`), same root id, at every D from the body's size to 7, for the four catalogue grammars and three fixtures (`chiral`, `pair`, `steps`);
- the flake is `fractal-shapes.mjs`'s `octahedral(D − 2)`, built top down with its distance bound as the fractal study built it, at D = 2–9;
- the sponge is the ·FEV row through `fromRadix4` at D = 2, 4, …, 16;
- root stabilizers 48, 48, 1 and 2 at D = 6–9, and the twist's argument worked with `MUL`;
- the twist's turns a level: 12 from the third level on, a group of 12 (T) on even levels and its coset on odd ones, all 24 rotations between them (findings §4);
- store size and situations pinned at D = 12 and 16, and growth by a constant step from D = 12 to 20 (28 a level for the flake; 9, 60 and 5 per two levels for the sponge, the twist and twist0);
- a build from an explicit start equals the default, and a start turned by Rx equals `transform(root, Rx)`;
- 16 refusals of the validator, and a pattern body that can't stop where it should (the flake at D = 1) throws in both the build and the oracle;
- the twist sketch's six strut grammars (§8): memo = oracle, root stabilizers, 24 turns a level, nodes a level, and the frame and the jungle gym equal level for level;
- **17 mutants** of `grammar-core.js`'s text, run as `mutant-grammar-<k>.js` (gitignored, removed after), each caught.

## 8. The strut sketch (findings Q2)

*2026-12-08, on `feature/twist-sketch`, after your answers to findings §7. `experiments/grammar-twists.mjs`; the readings are findings §8.*

**What I tried first, and why it went.** The first round was hand-made: the cube frame less three edges I took for a pinwheel, three 1×1 rods off the centre, a pinwheel of rods on every face, and a braced frame (the frame plus a staircase diagonal on each face). Each one's turns were either on every cell of a strut, or progressive along it (R, R², …). Three things came out of it. The rods made a flat Sierpinski triangle, not struts. The face pinwheel and the braced frame made a solid-looking box: 36 and 44 of 64 cells is too many for struts to read. And my pinwheel was kept by six rotations of Oh (D3), not the three (C3) I'd argued. That last one is what sent me to a search instead of guessing: `cellStab` counts the elements that keep a cell set, split into rotations and the rest, and `--search` walks all 4,096 subsets of the twelve edges.

**The search settled it.** Ten edges is the most you can keep with no rotation keeping the set: 24 subsets, each kept by one mirror. Eleven always keep a half turn. The three-fold pinwheel is one of eight nine-edge sets kept by D3, and the one I'd picked by hand was one of them. In the second round I copied a 2 + 0 set in its place by mistake, and the census showed it. The jungle gym's twelve rods give the same census, which made me look for why. The swap 0 ↔ 1, 2 ↔ 3 on each axis carries one family onto the other and commutes with Oh. That's also why frame10 and gym10 come out with identical counts.

**Two tests failed for the right reasons.** The candidates' test first asked for 24 and 192 nodes at levels 6 and 7 of D = 14. Those are too near the top: a frame needs four grammar levels before a copy level holds all 24 turns, and level 7 of D = 14 has 160. At D = 16 the levels 2–7 seemed safe, but the pinwheel has 4 nodes at level 2, not 8. A copy 4 voxels across is only its cells, untwisted, so D3 keeps it whole, and the turned copies that break it down to C3 start at level 4. The test now checks levels 4–7 at D = 16, and says why.

**The picture needed D = 4.** At D = 6 and 8 a twisted frame and its control look alike at 300 pixels, because a turn moves a notch two levels down. At D = 4 each strut is one copy of the frame at a voxel a strut, and the moved notches show plainly. The picture is now pairs of twisted and control, at D = 4 and 6.

## 9. Step 2: the world in the stream viewer

*2026-12-08, on `feature/grammar-world` (stacked on `feature/twist-sketch`, PR #181). Plan step 2 of [cyclicworld.md](cyclicworld.md), with your answers to findings Q1, Q3, Q4 and Q5.*

**In short.** Five grammars are worlds now: `grammar:flake`, `grammar:frame` (the open ··EV frame, Q4), `grammar:frame10` (the twisting frame, Q5), `grammar:sponge56` and `grammar:twist` (the thread), in a "grammars" group of the world menu. Each is built on the page's thread by the memo, in a real store, so it takes worlds as a row does. Depths run 8 to 20: every D for the flake, even D for the quarter-size ones (Q1). The colour is a new kind, `grammar`, a descriptor `{ name, D, c }` that a file carries and the reader checks. The open frame is held to sol-v4's ··EV row id for id, as the sponge is to ·FEV, and the page's builds to Node's, voxel and node and situation.

**Two decisions changed on the way, both about colour.** The plan said "colour by the copy that drew the voxel". In the flake, where copies overlap, that's the oracle's rule, and it cost 12 µs a solid voxel, so the field takes the first copy whose box holds the point instead, 0.5 µs. And a gamut at a fixed copy size of 64 voxels was a rainbow speckle from outside, so the gamut spans the root's 4³ cells (c = D − 2), where each strut of the twisting frame is one gradient, turned with it. That's relative to the root, so step 4's re-root will have to choose again (findings Q6).

### 9.1 What was built

- **grammar-core.js**: `frame` and `frame10` join the catalogue. The struts (`strutCells`, `FRAME`, `GYM`, `strutRules`) moved here from the sketch, which imports them now, so frame10 is one rule list (the test holds the catalogue's to the sketch's, by root id). `GRAMMAR_WORLDS` is the menu, in order, without `twist0`. `grammarDepths` is the depth rule: a multiple of the gcd of the grammar's sizes k. The colour: `grammarDesc` checks a descriptor (a catalogue name, an integer D, a colour level 0 to D), and `grammarColour` is the field. The oracle's centres and `inside` became `oracleParts`, which the field shares. The mutants' text didn't move.
- **colours.js**: kind `grammar`, `grammarColour(desc, rgb8)`.
- **stream-viewer.html**: `isGrammar` (a name in the menu, or the first shape, as any unknown world), the menu group, the depth menu, the build in `buildWorld`, a HUD line (situations, build ms), `__stream.world.grammar`, the link's line in the keys panel, and an opening view of its own (below).
- **index.html**: a "grammars" link on the viewer's card, opening the twisting frame.
- **test/browser/stream-shots.mjs**: six `grammar-*` shots.

### 9.2 The colour was 4–9 µs a sample

The first field allocated an array for every rule it tested: 4 µs a sample for frame10 and 9 for the sponge, on random points. With scalars it was 0.3 to 7 µs, the sponge still the slowest, because a point tested every one of its 56 boxes at every level. A rule's box is whole cells of its parent's 4³ grid, the same at every size, so a table per symbol of which rules cover each cell finds a point's copy in one lookup: 0.3–0.5 µs for every grammar. On solid voxels, which are what a job asks about: 0.45 µs for frame10, 0.50 for the sponge and the frame.

Then the flake: 12.5 µs a solid voxel. Where its copies overlap, the field asked the oracle which one holds the voxel solid, and the oracle runs to the voxels. The plan's "the copy that drew the voxel" is that rule, but it isn't worth 25× in every job. The field takes the first box in rule order: 0.63 µs. Where two flake copies overlap, a voxel may take its neighbour's frame, a seam you can only find by looking for it, since the flake's copies aren't turned.

### 9.3 The colour level, and the opening view

At c = 6 (copies 64 voxels across, the kit's kind of scale) a D = 12 world from outside was a speckle of every colour: each copy's gradient is a few pixels. c = D − 4 was still busy. At c = D − 2 (the root's 4³ cells) the open frame is a frame of gradients, and in the twisting frame you can see each strut cell's gradient turned with it, which is the twist in colour. That's the default. Below the colour level, the field is position alone, so diving into a strut shows one gradient smoothed over its copies. It's relative to D, so a world one level deeper keeps its look from outside.

The row's view (outside the low corner, close: a row fills the cube) showed one wall of copies. A grammar opens further out, at (−0.4, 1.3, −0.6) × side, looking at the centre, so the whole shape is on screen.

### 9.4 The sealed sponge is the costly one

From the opening view at D = 12, the sponge draws 9.9 million cubes (89 MB of chunks), against 0.66 million for the twisting frame and 0.97 million for the open frame. From the first, farther view it was 6.8 million at 30 fps on this GPU, where the frames held 60. From outside it's a box (findings §1), but its sealed cavities' walls are inside the chunks that draw the box's faces, so the raster draws them. Occlusion queries take it to 6.8 million (−31%) and the open frame by 7%. They skip whole chunks, and a cavity shares its chunk with the outer face. Queries stay off for grammars, as for rows. This is H7's porous worst case, and it's step 3's (lod) material, not a reason to change step 2. A reading, not a bench: one view, one run.

### 9.5 Held by

- `test/grammar-core.test.js` (Node): the open frame against the ··EV row at even D to 16; frame10 against the sketch's; pins and growth for both (frame +9, frame10 +216 per two levels); the menu's depths; the colour against a scan of the rules in order with a box test at every level, at voxel centres and coarse cells' centres, for the flake, frame10 at two colour levels, the thread and the sponge; refusals of a bad descriptor; a frame10 world through a `.vdag` with its colour 'same', and 'unknown' when the reader can't name it; the page's pins; three new mutants (20 in all).
- `test/browser/stream.test.js`: `streamSelftest` opens the twisting frame at D = 12 and the flake at D = 13 from the menu: voxels, nodes and situations Node's, the depth menu's options, the link, the world tool (`scene`), the colour kind and colour words.
- `test/browser/file.test.js`: `fileSelftest` keeps the twisting frame (D = 12) on the shelf with the other ten worlds, writes them to one file and reopens it: the same voxels and nodes as Node's, colour 'same', and the raster and ray frames byte for byte.

## 10. Step 3: porous worlds at lod

*2026-12-08, on `feature/grammar-lod`, after your answers to findings Q6 (colour stays as built until step 4) and Q7 (the sealed sponge stays, last). Plan step 3 of [cyclicworld.md](cyclicworld.md). The readings are findings §10, the numbers [grammar-lod-results.md](grammar-lod-results.md) (generated).*

**In short.** Two scripts, no change to the engine. `experiments/grammar-lod.mjs` measures every menu grammar at D = 10, lods 1–6, under every rule chunk-core has, exactly: the silhouette along each axis through the whole world (what a far orthographic view puts in a pixel), the slab coverage one brick deep, records and kept volume, and what a per-cell alpha would composite to. `experiments/grammar-lod-shots.mjs` draws the viewer's own frames, perspective, shading, fog and mixed lods, at three distances under *shadow*, *any* and *adaptive*, beside a lod-0 reference, and reads each frame's ink against it. `test/grammar-core.test.js` holds the claims the findings rest on.

**What went wrong was the reference, twice.** My first reference for the pictures was the same view two lods finer at 4× the pixels. Its *any* and *adaptive* versions disagreed by 2× on the thread, which says it wasn't a reference at all. A rule's over-fill at a lod is 1/alpha of that lod, and that doesn't shrink with the pixels. Lod 0 has no rule, and a pixel centre samples it without bias, so the reference is lod 0, locked, which is why the pictures are at D = 10 (the flake's lod 0 at D = 12 would be 484M cubes). Then the far views' two references (1× and 2×) still disagreed, by up to 2.2×. The page's corner buttons and frame rate were in the capture, and at the far view the world's ink is small enough that the text's was a large part of it, at a different size in the 2× frame. The script now hides every overlay before it captures, and checks that the reference's cut is all lod 0 and not capped.

### 10.1 The fine side without a dense grid

lod-acne.mjs and coverage.mjs project a dense grid, which at D = 10 is 2^30 cells and at D = 12 is 2^36. A DAG node's projection along an axis depends on the node alone, so it's memoized per node and per axis: a level-k node's is its eight children's OR-ed into four quadrants. The root's is the world's silhouette. The slab coverage needs each brick-deep segment's fine projection, which is the projection of the level-(lod + 3) node there, so its fine count is a sum of popcounts, memoized per node too. The sponge's 5.5×10⁸ voxels at D = 10 cost its 45 nodes' projections.

Three checks stop the run: *any* draws a coarse column exactly when some fine column under it hits, no rule draws an empty column, and at D ≤ 8 the projection is lod 0's cells projected, column for column and brick segment for brick segment (the second sum is the same arithmetic as the slab's).

### 10.2 *shadow*'s silhouette is *any*'s

The first D = 8 run had *shadow*'s fill equal to *any*'s to the last digit, on every grammar and lod. That isn't a coincidence: *shadow* keeps, in every brick, the best cell of every column along x, y and z (lodacne.md §9), so every coarse column that has a voxel anywhere along an axis has a kept cell. The whole world's silhouette along an axis is then *any*'s exactly, which is what *shadow* was built for (no see-through holes). It's also why it can't undo §5.4's fill-in. The test holds it, column for column, as fill.

### 10.3 Coverage as alpha, measured before it was argued

The binary floor (the best a binary choice per column can do) is 0.25 to 0.44 of a pixel for the frames, whatever rule draws them, because every touched column of the frame is 3/4 covered at lods 1–2 and 9/16 at lods 3–4. So the only way to be right is to carry the fraction. Before arguing for that in the findings, I measured the simplest form a raster could draw without sorting: each occupied cell carries its own node's projected coverage along each axis (a function of the node, so the lod-rule rule holds), and a column composites as the largest of its cells' (one screen-door pattern for every cell) or as 1 − Π(1 − a) (a pattern per cell). *max* is exactly f on the flake and both frames at every lod, error 0.000, and 90–94% of it on the thread. Stacked copies of a self-similar shape project onto one pattern, so a column's union is its largest member. The thread's copies are turned, and their projections differ. *Independent* over-covers as badly as *any*. The test holds *max* = f for the frame and the flake.

### 10.4 The frames, and what holds them

The views are the opening view (1.6 sides from the centre), halfway in, and twice as far out. At detail 4 the cut draws lods 0–2, 1–2 and 3 there at D = 10, recorded per shot from `__stream.cut`. In the viewer's frames the flake and both frames come within 5% of the lod-0 reference under *shadow* and *any*, and the thread is 1.4–2.25× too heavy (findings §10.3). A frame's ink is read in linear light, and the reference is box-filtered in it.

- `test/grammar-core.test.js`, "porous lod (step 3)", imports `measure` at D = 8 (about 1 s): the frame's alpha (3/4)^⌈lod/2⌉, *any*'s fill = 1/alpha, *shadow*'s fill and holes = *any*'s, *adaptive* below *any* wherever alpha < 1, and the largest cell's alpha = f for the frame and the flake (between 0.9 and 1 for the thread). `measure` runs the script's own checks too (above).
- Nothing in the engine changed, so no mutant is new. The pictures aren't a test: they read the page as it is, and a test of the same thing would be `facesSelftest`'s.


## 11. Step 4: the dive

*2026-12-08, on `feature/grammar-dive`, after your answers to findings Q8–Q10 (coverage as alpha parked until the dive, the thread and the sponge under the viewer's rule). Plan step 4 of [cyclicworld.md](cyclicworld.md). The readings against H9–H11 are findings §11, the numbers [grammar-dive-results.md](grammar-dive-results.md) (generated) and the shots' table there.*

**In short.** The grammars that are their own coarse image now dive. When the eye comes within 16 voxels of the world, the stream viewer swaps the world for the box of side 2^(D−p) round the eye, p levels deeper (one for the flake, two for the rest), and scales the eye about the box's corner by 2^p. The move is exact both ways, and flying back out returns to the world you came from. In Node, H9 holds under *any*: the new world's lod l + p is the old world's lod l, cell for cell and mask for mask, except on the box's own faces and in the seam tails where the chunk grid moves. It fails under the per-brick rules, *shadow* (the viewer's) and *adaptive*, because the densities they compare change with a re-root. The octahedron flake can't dive at all (its body isn't its own coarse image), so `flakecube`, the same flake on cube bodies, joins the menu as the flake that does (findings Q3). The link carries the dive (`?dive=x.y.z,…`). An edited grammar doesn't dive, with its case in `toolSelftest`.

**What changes a decision is the hitch.** A re-root is a `setWorld`, which flushes the cache, and the new world's cut takes seconds to be resident, not frames (findings §11). The page holds the last frame for at most 400 ms, which covers only the start. Hiding it is engine work: carry the cache across the re-root, or build the next world early and swap. That's findings Q11, before anything else. The colour (Q6, "measure both on the dive itself") has no free answer either. A colour fixed in the grammar is exact across a re-root but fades to one gradient as you go deeper, and a colour relative to each new root pops at every re-root (Q13). On the way, three of my diagnoses were wrong, and each is below: a cascade of re-roots I blamed on the clearance search (§11.4), a pop I blamed on the lod rule that was the fog (§11.5), and a colour that was right after one re-root and wrong after two (§11.3).

### 11.1 What was built

- **grammar-core.js**: `flakecube` (§11.2) and a `dive` flag in the catalogue for the grammars that are their own image under *any*: flakecube, the sponge, the frame, frame10 and the thread. The build's step down a copy became `expandCopy`, shared with the cut, so the two can't expand a copy differently. `cutCopies` expands a list of copies to a level inside a box, in rule order. `diveCorner` picks the box: side 2^(D−p) on a grid of half its side, the one most nearly centred on the eye, so the eye is at least a quarter of the box from its edge. `reroot` cuts the start and the colour's frames into the box and scales them by 2^p. `diveDecision` says in or out. The colour descriptor takes `frames`, checked like the rest of a file.
- **stream-viewer.html**: the dive block before `buildWorld` (`newDive`, `diveWhyNot`, `diveMove`, `diveInstall`, `diveTick`, `diveHeld`, the replay and the HUD line), `frame()` asking `diveTick` and holding the frame, `saveView` writing the corners, the fog scaled with the dive (§11.5), and `window.__dive` for the tests and the shots.
- **experiments/grammar-dive.mjs** (H9 in Node, the colour, long dives) and **grammar-dive-shots.mjs** (the viewer's frames and the hitch). grammar-lod-shots.mjs's links say `dive=off`, so its near views stay put.

Nothing in stream-core changed. A re-root is a world switch, which the streamer has always had, so there's no new streamer decision and no new frame invariant. `frameChecker`'s `oneRoot` holds through it as through any `setWorld`.

### 11.2 The fixed point, and the flake that dives

H9 rests on each body being the lod rule's fixed point: the coarse image of its own expansion. Under *any* a cube one voxel across is always its own image, since a coarse cell is kept if any voxel under it is. That covers the sponge, both frames and the thread. The octahedron flake's body is the inner 2³ of a 4³ pattern, and one level more puts six such cores where it was. Under *any* they fill the 4³ cross (32 cells), not the 2³ (8), so the flake at lod l + 1 is fatter than the flake at lod l, and every re-root would pop. The test checks each grammar's flag against that property directly (`anyImage`), so a grammar can't claim to dive without it.

The plan's answer was to iterate from the full cube to the fixed point. For the flake that fixed point is the cross, and the world it makes is the flake on cube bodies: six half-size copies of a 2³ cube at half-cell offsets, which touch all eight octants of the 4³. That's `flakecube`, as findings Q3 asked for a second grammar rather than a changed flake. It has 277 nodes at D = 12, as the flake has.

### 11.3 The colour, and a descent that was greedy

The step 2 colour is relative to the root: the gamut spans the root's 4³ cells (c = D − 2). After a re-root, which root? Two rules, both measured as findings Q6 asked:

- **`fixed`**: the colour copy stays the same size in the grammar. The re-root carries the copies the colour descends from (`frames`), cut at the colour level and scaled with the world, and c grows by p. That's the same field, sampled in the new voxels, so it's exact across a re-root at every lod but the finest (a voxel's centre moves within its old cell). But the colour copy is fixed, so after a few re-roots the eye is inside one copy's gradient, and the world goes to one smooth colour.
- **`root`**: the new world's colour is c = D − 2 of the new root, as if it had been opened at the top. Every re-root changes every colour on screen.

`fixed` matched the deeper world after one re-root and not after two, on flakecube only. The colour's descent is greedy: at each level it takes the first copy whose box holds the point and goes into it. The cut had replaced each expanded copy by its children, so a point in a flake copy but in none of its children (a gap between the six) fell through to the next frame, a copy it was never in. The cut now keeps each expanded copy after its children (`keep`), so the descent finds the same copy the deeper world's does. The test samples at solid voxels, since a point in the air has no colour worth holding, and the first version of the test failed at random points in empty space for that reason.

### 11.4 Three re-roots in a row, and the clearance I first blamed

The first time the page dived by itself, it re-rooted three times in three frames. stream-core's `clearance` returns a lower bound when its search budget runs out, and I took the cascade for a bound that was too low. The fix I wrote asks again with a budget of 2^18 and dives only on an exact answer. Then a replay in Node showed the cascade was correct: the eye was half a voxel from solid, and each re-root multiplies the true clearance by four (0.5, 2.2, 8.9, 35.8), so the eye was still under 16 voxels after the first two. Three re-roots is what the rule says for an eye that close. The exact re-ask stays as a guard, with a comment saying so, because a bound is sound for out and not for in. Its mutant survived, since no view has been found where it matters, so it was removed rather than kept as a pass that proves nothing. `dive.test.js` chooses an eye with an exact clearance of 8 to 16, so it sees exactly one re-root.

### 11.5 The fog

After a re-root, with the eye's new detail floored away (no lod below p), the frame should be the old one if H9 holds. Under *any* on frame10 it changed in a third of its pixels. That was the fog, not the lod rule: the fog is 1.5 world sides, and after a re-root the side is the box's, so everything was 4× foggier. The fog now scales with the dive, 2^(p·depth), which keeps it the top world's in the top world's units. The floored frame then changes in 5% of pixels, and §11.6 says where those are.

### 11.6 The hitch and the edge, in the viewer

`grammar-dive-shots.mjs` draws each world that dives at D = 12, before a re-root, after it, and floored, and then looks for coverage as alpha's fill-in at D = 10 against a lod-0 reference (findings §11.4: nothing within reach of a reference). The numbers are findings §11, and what they show is in short:

- **The hitch (H10) is the flush, and it's seconds.** The re-root itself (the cut and the build) is a few milliseconds. The cut takes seconds to be resident, because every chunk is made again, and the sealed sponge is the slowest. The page's 400 ms hold keeps the last frame while the first chunks arrive, which hides the swap and not the refill.
- **The edge (H11) shows through the holes.** The old world outside the box is gone. The sealed sponge and the thread lose nothing: you can't see out of the one, and the other's box is mostly air. In the porous ones you can see out through the holes, and that's where content goes missing: the edge is in the view, not in the fog.
- **The lod rule.** Floored, *any* leaves only the edge and the colour's finest step. *shadow* leaves a pop of up to 27% of the pixels, all over the frame, which is H9's per-brick failure on screen.

### 11.7 Held by

- `test/grammar-core.test.js` (Node, now ~80 s): each `dive` flag against the any-image property; one and two re-roots against the oracle's deeper world by root id; the `fixed` colour bit-equal at solid voxels, the `root` colour not; `diveCorner` and `diveDecision`; `measure` at D = 8 on frame10 and flakecube (*any* exact off the box's faces, *shadow* not); the long dive's bounds; the refusals of `reroot` and of a colour descriptor's frames; a dived world through a `.vdag`. Eight new mutants (28 in all), each caught by the quick dive suite.
- `test/browser/dive.test.js` (new, ~2.4 min): the page against Node, with the page's own frame loop driving it: one re-root by itself, Node's world, the eye exact, the fog, the colour's frames, the link and its replay, out back to the starting eye and the top world, the flake's reason. Six mutants of the page's wiring, all caught.
- `test/browser/scene.test.js`: `toolSelftest` opens frame10, which dives, stops diving after a drop and dives again after its undo. A new mutant (an edited grammar that dives) is caught, 17 in all.


## 12. After the dive: a deep D instead

*2026-12-08, the same branch. You flew the dive and found it worse than none: the hitch reads as the world being lost. [dive-alternatives.md](dive-alternatives.md) set out four other answers, and you chose to try a deep D, keeping to D ≤ 20 if it had problems. The readings are findings §12.*

**In short.** It works: frame10 and flakecube dive from the opening view to the voxels at D = 20 to 38 at the same frame times, cubes and chunk count, and in Node the D = 38 world is the D = 20 world 18 lods coarser, byte for byte. So the page's dive went (your Q2 (a)): `git checkout main` of stream-viewer.html, scene.test.js and grammar-lod-shots.mjs, and `dive.test.js` and `grammar-dive-shots.mjs` removed. grammar-core's re-root, `flakecube` and the Node findings stay. Two caps were in the way and are lifted (the colour descriptor's D ≤ 30, the 24-colour lod palette the frame indexed past its end), and the first real limit is D = 39, where `nodeAt`'s shift counts pass 31. The page takes `?depth=` past the menu's 20 for a grammar, to `GRAMMAR_DEEP` = 38.

**What went wrong was the measuring, three times.** Holding W toward a deep point at the page's fly speed stalled 100,000 voxels short, where the line grazed a strut and the clearance (the speed) fell to 2 voxels a second. The wheel's dolly pushed through the world instead of closing in, because its push-through threshold is fixed when a dolly begins (side/6 from the opening view). And the zoom that worked at D = 20 went nowhere past D = 28, because it read its target's distance from the page's raster depth, which resolves 2^(D − 21) voxels. The pictures caught that one: D = 32's last two stops were the same picture, and D = 36's eye stopped 4,790 voxels from any surface with the cut at lod 5. The zoom now picks its target in Node, exactly.

### 12.1 What was built

- **stream-viewer.html**: `fillDepth` takes a grammar's `?depth=` from the link up to `GRAMMAR_DEEP` (a whole level of the grammar), as an option "from the link"; the menu still stops at 20. `LOD_COLORS[Math.min(d.lod, 23)]` in both raster loops. `__camera.to(eye)` for scripts.
- **grammar-core.js**: `grammarDesc`'s bound 40. flakecube's label no longer says it dives.
- **experiments/grammar-deep.mjs**: the measurement (log above, findings §12).
- **test/grammar-core.test.js**: `deepSuite` (below), and a mutant of the colour's bound (29 in all).

### 12.2 Held by

- `test/grammar-core.test.js`, "a deep D": frame10's and flakecube's chunks at D = 38, lod l + 18, equal D = 20's at lod l, records and (frame10) colour words, 24 chunks each; the node counts at 38 (constant growth carried on); `nodeAt` at D = 38, level 6, against a descent in float arithmetic at 500 chunks with content (at D = 39 the same check finds 382 wrong, by hand); the colour's bound. The quick form runs against every mutant.
- Not yet: a browser test that opens a deep world. It waits on findings Q16, which decides what the page offers.

## 13. Q16 built, Q17 sketched

*2026-12-08, the same branch. Your answers: Q16 (b), "there is no reason on these to walk or edit, they are extreme examples"; Q17, the Node sketch of a colour at every level. Readings in findings §12.4 and §13.*

**In short.** The menu now goes to D = 38 for every grammar, and a world past D = 30 has no tools. The limits are the cores' own and lower than the 31 I'd written into (b): edit-core's `place` stops at 30, and walking already stopped at 22 for every world (actor-core's fixed point, which the walker shares). The menu names them: "no walking" past 22, "flying only" past 30. A drop at D = 30 works (toolSelftest). D = 38 from the menu streams to rest with colour and refuses B and C (streamSelftest §12). That was the browser test §12.2 said was missing.

**The colour sketch works, with a cost.** A term from every copy the point is in, faded in as the copy grows, gives the same colour variation at every zoom from 2^38 to 2^8. The current colour has none from 2^26 in. But each lod change shifts a cell's colour by about a third of that variation, and spread and pop trade at a fixed rate whatever the fade or amplitude. The sample costs 3 µs on frame10 and 10.6 on flakecube, against 0.3–0.5 now. On the way the sketch found that the flakes' colour descent takes the wrong copy where boxes overlap. A depth-first search for the first chain of boxes that all hold the point fixes it. Q18 (build it, as an option) and Q19 (fix the flakes' current colour) are open.

### 13.1 What was built

- **grammar-core.js**: `GRAMMAR_D.deep` = 38. `grammarDepths` goes on past `max` in even D to `deep`.
- **stream-viewer.html**: the grammar depth menu from `grammarDepths`, each deep entry naming what it can't do. The link-only branch in `fillDepth` now only takes the flake's odd D past 20. `GRAMMAR_DEEP` is gone. loadWorld's `tooDeep` (`D > EDIT_MAX_D`, edit-core's `MAX_D`): no `newEdit`, and a `noEdit` reason. toolSelftest: `dropDown(r, near)`, which starts the eye 64 voxels over the first surface straight down (a D = 30 world's top is far past the aim's reach), and the two grammar cases. streamSelftest §12.
- **experiments/grammar-colour.mjs**: the sketch (`levelColour`, the depth-first `chain`, the panels drawn from above, spread, pop, µs). It writes `docs/images/grammar-colour-<world>-d<D>.png`, or nothing with `--nopng`.

### 13.2 How the sketch got there

1. **Every level at full strength** (each copy 2^2 cells across or bigger counts fully) gave spread 105–125 at every zoom, but pop 65–77, the same size as the spread. The picture was a rainbow speckle on the smallest copies, as grammar-log §9's c = 6 was. A copy that's just come in contributes its whole term, and its term at a cell is anywhere in −A/2 to A/2.
2. **A fade**: a copy's term weighted 0 at 2^2 cells and 1 at 2^10. Pop halved (30–45) and the picture organised into struts at the scale in view. frame10 looked right, but flakecube was flat inside the flake.
3. **flakecube's flat colour** was the descent dying. At the root, the point was in the boxes of rules 1, 3 and 4. The first, rule 1, holds the point's box but not its octahedron, and a level down no box held it. A one-level lookahead didn't help: it died at level 33 instead of 37. **A depth-first search** for the first chain whose boxes all hold the point reached the stop everywhere. frame10's numbers didn't move, because its boxes don't overlap. flakecube went from 0 spread to ~120, at 10.6 µs a sample.
4. A longer fade (2^20) and a smaller amplitude (0.25) each roughly halve both spread and pop (findings §13.1). There's no setting with spread and no pop.

### 13.3 Held by

- `test/grammar-core.test.js`: the menu's depths, every D to 20 for the two flakes and even D for the rest, then even D to 38 for all.
- `test/browser/scene.test.js` (toolSelftest): frame10 at D = 30 takes a drop that flips and undoes; at D = 32 it has no tools, B says "no editing past D = 30", and the button stays. A mutant (`tooDeep = false`) is caught.
- `test/browser/stream.test.js` (streamSelftest §12): frame10 at D = 38 from the menu is Node's world (voxels, nodes, situations), streams to rest under the frame invariants with colour words, its menu entry says "flying only", and it refuses edit and walk, each with its reason.
- The sketch holds nothing. It's a measurement, and nothing in the page uses it.

## 14. The colour at every level, opt-in (Q18 (b))

*2026-12-08, the same branch. You picked the sketch's `gamut` row ("the false continuous colouring looks and sounds good as an option"). First you asked whether worlds that don't use it would pay its cost. They don't: a world's descriptor picks one field when it opens. Readings in findings §13.3.*

**In short.** It's built and opt-in. A grammar world has a colour panel, and the link carries the choice (`?grammarcolour=levels`). The descriptor holds `look: 'levels'`, and the default is left out, so today's worlds and files don't change by a byte. The new field is the sketch's `gamut`, with the depth-first search, written without allocations in grammar-core (`levelsField`, `LEVELS`). Node holds it to an oracle of its own on six worlds, with six mutants, and the browser test switches the D = 38 frame to it and back with the eye kept.

**What changes a decision: flakecube takes a minute a stop in it, and the far view speckles.** In the page at D = 38, frame10's stops fill in 1.6–4.9 s against 0.05–0.7 s in the gradient. flakecube's take 47–62 s against 0.1–5.5 s, because the search among the flake's overlapping boxes backtracks a long way. Frame times don't change. From far off, cells are smaller than a pixel and the colour changes from cell to cell, so the opening view is a speckle. Q20 (prune the flake's search by its octahedra) and Q21 (start the fade at 2^4 cells) are open.

### 14.1 What was built

- **grammar-core.js**: `GRAMMAR_LOOKS`. `grammarDesc` takes `look`: 'fixed' (the default, left out of the descriptor) or 'levels'. It refuses anything else, and refuses 'levels' with a dived world's frames. `grammarColour` hands 'levels' to `levelsField`: the copies' q in one Float64Array slot a level (`Q`), the chain in `PATH_S`/`PATH_N`, an Oh element as where it takes each axis (`AXIS`, applyG without the array), the depth-first `chain`, the first-box `greedy` fallback, and the terms summed root down after the search, so a backtrack can't leave rounding behind.
- **colours.js**: the descriptor's note.
- **stream-viewer.html**: `#grammarCtl` (colour: the gradient or the gamut at every level, and a line on what it costs), `state.grammarLook` from `?grammarcolour=levels`, carried in `sourceOf` and `saveView`, and restored by `goToSource`. `fillGrammar` and `bindGrammar`: a change rebuilds with the eye kept. In streamSelftest §12 the D = 38 frame is timed to rest, then §13 switches it to the levels colour and back.
- **experiments/grammar-deep.mjs**: `--colour=levels`, and every run prints the opening view's and each stop's fill time.

### 14.2 Held by

- `test/grammar-core.test.js`, `levelsSuite`: `LEVELS`, the descriptor and its refusals, and the field against `levelsScan` (rules in order with a box test, the first chain depth first, the terms and the gamut written out again) at cell centres of levels 0–4 on flake (D = 9), flakecube (10), frame10 (10 and 16), the thread and the sponge. A frame10 file in it reads back 'same', and 'changed' to a reader that makes the gradient. Six mutants: by first boxes, without the fade, blind to the level, with copies unturned, the default look written down, a stray look taken.
- `test/browser/stream.test.js`: the panel's switch keeps the root and the eye, the descriptor and the link say 'levels', there are colour words, and back to the gradient neither says anything. Times to rest at the opening view, on that run: 367 ms for the gradient, 716 ms for the levels colour.
- Nothing pins the levels colour's words in the page. Node's oracle is what holds them.

## 15. Q20 (b) and Q21 (b): the flakes' outline, the fade from 2^4

*2026-12-08, the same branch. You took my recommendations: (b) for both. Readings in findings §13.5.*

**What changes a decision: the outline isn't the speed fix I said it would be.** flakecube's stops at D = 38 fill in 25–35 s, about half of Q18's 47–62. Most of that half is the fade. Starting it at 2^4 cells stops the search two levels sooner, and a control flight without the outline gives 29–39 s. The outline takes another 11–14% off in the page, and in Node, over the sketch's samples, it was 13% slower. The cost is depth: a flakecube sample walks 33.5 copies (frame10's 16.8), and the outline only trims the wrong turns (49 copies visited down to 44). Findings Q22 asks whether to accept the half minute or share a chunk's upper copies among its samples, which would keep the colour bit for bit.

**In short.** Both are built. The flakes declare their octahedron (`outline`: −1 for the flake, +1 for flakecube), and the test holds each to the oracle's voxels as the least bound that holds. The levels colour's search skips a copy no voxel of the sample's cell can be in. The fade is 2^4 to 2^12, the same colour 4× coarser: the grain between neighbouring cells is about 40% of what it was, and the pop is unchanged. Moving only its start to 2^4, as Q21 was worded, raised the pop by a quarter, so I moved both ends (findings Q23 lets you pick). And a test bug from the deep-D commit: the mutant test's quick deep suite compared two empty chunks, so it failed for every mutant, and every mutant was reported caught whatever it did. That's fixed, and all 40 are caught by what each one breaks.

### 15.1 What was built

- **grammar-core.js**: `validate` takes a symbol's `outline` (a whole number, or none) and passes it on. The catalogue gives the flake −1 and flakecube +1. In `levelsField`, `chain` returns false at once for a symbol with an outline when Σ max(1, |q_a| − (2^level − 1)) > 2^n + b. That sum is the doubled distance from the copy's centre to the nearest voxel centre of the sample's cell: odd centres, within 2^level − 1 of the cell's on each axis, and 1 where the cell straddles a mid-plane. `LEVELS.FROM` 2 → 4, `FULL` 10 → 12. The comments say what each costs.
- **experiments/grammar-colour.mjs**: `--page`. The rows are the gradient, the sketch's `gamut`, and grammar-core's own field at three fades (`LEVELS` set before the field is made). Two more tables: the grain, and the field's time over every sample the pictures took, mean and worst (the existing µs column times solid voxels only). Writes `grammar-colour-<world>-d<D>-page.png`.
- **docs/images**: Q18's flight pictures kept as `grammar-deep-<world>-d38-levels-q18.png` (§13.3 points at them), and the new flights under the old names.

### 15.2 Held by

- `test/grammar-core.test.js`, `levelsSuite`: the catalogue's outline equals the test's own (`OUTLINE`) and, at D = 2–6, the oracle's voxels' reach past the octahedron exactly. `levelsScan` checks the outline by brute force over the cell's voxel centres, not by the core's formula. The field is compared with the scan at random points as before, now also on flake at D = 13 and flakecube at D = 16, and at solid cells of those two: a random point is mostly air, where every chain fails and the outline can't show. Five new mutants: levels without the outline, the outline blind to the cell, the outline a voxel loose, flakecube's outline short, the flake's outline loose.
- One mutant I tried and dropped: `max(0, …)` for `max(1, …)`. A cell's centre is even and its voxels' odd, so the one it changes never crosses the bound's parity. None of 8,000 solid cells of either flake changed.
- **The quick deep suite** (`deepSuite`, quick) took two chunks at lod 2, empty on both worlds, so `compared > 100` failed for any core, and every mutant was "caught" by it since the deep-D commit (20019e0). It takes six chunks at lods 1 and 8 now (22,990 and 31,174 records), and the levels suite runs with the mutants too. Every one of the 40 is now caught by its own failure (the test's diagnostics list them).
