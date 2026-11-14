# The kit world: log (2026-11-03)

What happened while building the kit world from [kit-plan.md](kit-plan.md), in order, including the mistakes the tests caught. The readings are in [kit-findings.md](kit-findings.md), and the numbers in [kit-results.md](kit-results.md).

Your answers to the plan's §5:
1. **The look:** structural parts with specimen ornaments.
2. **Ground and gravity:** on by default.
3. **The default size:** D = 14.
4. **Go ahead** with decisions 1–9 as written.

## 1. kit-core.js

The sketch's builder had every choice inline: the build drew its random numbers as it composed. The colour field (decision 6) has to make the same choices in each chunk worker without the DAG, so the choices moved into a function of their own, **`kitPlan(desc)`**. It returns typed arrays: per level, per entry, 64 slots of (child index, Oh turn), plus the mask's name and whether the entry is grounded. `buildKit` composes the plan, `kitColour` walks it, and the test stamps it. The plan costs 0.01–0.2 ms at the default sizes, and 1.4 ms with libraries of 1,024, 256, 64 and 16. So each worker rebuilds it from the descriptor for nothing, and nothing has to be shipped.

The draws come in a fixed order: the mask, then the skyline's heights if the mask is a skyline, then each filled slot's child and turn, slot by slot. Adding a draw anywhere moves every later choice, which is why CLAUDE.md pins the page's kit.

**The composition is the sketch's.** With the ground off, the D = 12 kit is the sketch's `struct` variant exactly: 6,273 nodes and 1,167,585,686 voxels. The only difference between the two is the masks the higher levels choose from.

**The ground** (decision 4, your answer 2) is built as nested floors:
- some entries of every level are *grounded*: their mask fills the whole bottom layer, and each bottom slot holds a grounded entry of the level below, turned only about y;
- level 0's grounded parts are the block, the slab and the step, which are all solid for y < 4;
- so a grounded world is solid for its bottom 4 voxels, edge to edge, at every D. Whatever stands on that floor stands on floors at every scale.

Half of each level's library (rounded up) is grounded, and the top entry always is. The top two levels place all their children upright, so the large structure stands up. Below that, every slot except the floors keeps all 24 turns, which is where the Oh classes fold the copies back.

**Two new masks** for the grounded top:
- **court:** a floor, a low wall round it, and a tower in the middle;
- **skyline:** a floor with a column of hashed height, 0 to 3 slots, on each of its 16 cells.

The skyline is the only mask drawn from the entry's hash. The grounded top picks among pillars, court and skyline. The level under it picks among tower, pillars, arches and frame: no cross, and no slabs, whose top ring would hang on air.

**Libraries go up to 1,024 per level, with a measured budget.** Plan decision 5 asked for "unique", every slot its own assembly, up to a node budget. Built literally, that's 32^(L−1) entries, past any budget at D ≥ 12. So the knob is the library size instead, from 1 (a pure IFS of parts) to 1,024, and the build throws past 4M nodes, checked after each entry.

It won't throw at any size the controls allow. A turned entry shares all its turned descendants with every other turn of them, because they're hash-consed. So the store is bounded by about 24 × (the parts' nodes + 9 per library entry). The largest measured kit, libraries 1,024, 256, 64 and 16, is 222,949 nodes, built in 0.5 s.

## 2. The floor bug the test caught

The first `kitPlan` marked a slot as a floor when `s < 16 && y === 0`. Slot s is x + 4y + 16z, so `s < 16` is the z = 0 row only. Only 4 of each grounded entry's 16 bottom slots were floors; the other 12 drew any child with any turn.

Two tests failed: the plan test ("floor slot 16 holds 5, not a floor") and the ground test (a hole in the ground). The dense stamp passed, because it stamps whatever the plan says. **This is the case the project's rule is about:** a stamp of the plan checks the composition, not the plan's promises, so the promises need tests of their own (CLAUDE.md, "a new kind of row needs an independent count or geometry check").

## 3. The tests, and five mutants

`test/kit-core.test.js` takes about 4 s. The oracle shares nothing with kit-core's composition, turns or colour walk. It composes affine maps from dag-core's `applyG` about each child's centre, plus the slot's corner, and uses them in both directions:
- **forward**, a dense stamp at D = 8 (three kits, ground on and off): voxel for voxel, the canonical id, and the colour of every solid voxel;
- **inverse**, 200,000 sampled points at D = 10 and 12 (half of them in the bottom sixteenth, where the ground is): the voxel and its colour.

The other tests cover the plan's floors and upright levels at every D, the solid y < 4, children-first ids, the prune (exactly what the root reaches), determinism, and the descriptor.

Five planted mutants, each caught:

| mutant | failing tests |
|---|---|
| octant bits swapped in `compose` | stamp, inverse walk, ground |
| the turn dropped (`below[c]` for `transform(below[c], e)`) | stamp, inverse walk |
| the colour's unturn without its flip | stamp, inverse walk |
| the colour walk stopping one level early | stamp, inverse walk |
| floors turned any of 24 ways | plan, ground |

## 4. The colour field's cost, and a frame cache

`kitColour` walks L − c levels per point. The first version read `plan.levels[l].child` inside the walk and took 141 ns per point on a 64³ run of voxel centres. The sphere's field takes 100 ns on the same run. With the per-level arrays hoisted it took 44 ns.

**That still made colour most of a kit job.** The first full run of `kit.mjs` put the median records job with colour at 30 ms at the D = 14 street. `stream.mjs`'s jobs, which carry no colour, take 6.4 ms there. Colour costs the sphere 1.4× ([attrs-results.md](attrs-results.md) §2); here it was almost 5×. The reason is density: the kit's chunks hold ~16,000 records each, and the mean behind a coarse record asks the field 8 points. Interactivity was your first criterion, so I fixed it rather than noting it.

**The fix is a frame cache.** Every slot of every level is aligned, and a turn about a child's centre maps its aligned cells to aligned cells. So level-c entries sit on a world-aligned grid of their own side, and each world cell of that side is one entry under one map, u = uq + M·(p − q):
- q is the cell's centre and uq is where the walk takes it;
- M is a signed permutation, read off the walks of q + x, q + y and q + z;
- the cache is direct-mapped with 4,096 lines. A miss walks 4 points; a hit is 9 multiply-adds;
- every value is an integer or a half, so the map gives exactly the walk's answer, and the test still compares colours exactly.

Three more mutants (a column of M negated, the cache key ignored, q off by half a cell) are each caught by the stamp and the inverse walk.

Results:
- the micro-benchmark went from 44 to 22 ns;
- the D = 14 street's median job went from 30 to 15.8 ms with colour, 6.3 ms without. The whole cut on one thread went from 15.6 to 9.0 s;
- the D = 16 street's median job is 21.0 ms with colour, 7.4 without.

What remains is mostly chunk-core's coarse mean (8 sub-cells per record, each with a count lookup and a call), which every world pays; the field is about 3 ms of a chunk now.

## 5. The viewer

- The world `kit:<seed>`, with depths 10 to 16. The plan offered 12, 14 and 16; I added 10 because the self-test needs a world SwiftShader converges on quickly.
- The kit's controls: library sizes (comma-separated, bottom up), ornaments, ground, and colour frame (the level whose frames the gamut is read in). They rebuild after 250 ms.
- **The eye stays put on a rebuild.** I added `loadWorld('keep')` for this, because the point of a live control is to see the change in place. A new depth is a new world size, so that one still resets the view.
- The permalink is `?kit=D,libs,ornaments,ground,colourLevel`, with the libraries joined by dots: `?kit=14,8.6.4.3,4,1,2` is the default.
- The build runs on the main thread (decision 1): 40–50 ms at D = 14 and 16.
- Poses (the pose colour mode) are computed for stores up to 300,000 nodes. The default kits have about 7,000.
- `streamSelftest` has a sixth phase: a D = 10 kit is built, streamed and converged. `stream.test.js` pins it to Node's 76,250,785 voxels, 3,092 nodes and 290 Oh classes, and requires colour words, which shows the workers rebuilt the field from the descriptor alone.

## 6. What the viewer showed (SwiftShader screenshots)

- **Street level is what the plan hoped for** ([stream-kit-street.png](images/stream-kit-street.png)): assemblies at every scale, each a patch of colour turning with it.
- **The default view (outside the corner) is coarse.** At D = 14 the cut from there is 17 leaves at lods 6–7, so the kit shows as 64-voxel cubes, and the level-2 colour frames average to confetti at that size.
- **At D = 16 the far view is grey** ([stream-kit-d16.png](images/stream-kit-d16.png)). Its coarse cells (lods 8–9, 256 and 512 voxels) are as big as the level-2 frames, and the mean of a whole gamut is grey. A grey sample in an empty slot (the field's value where there are no voxels, which a coarse mean's sub-cell centre can hit) pushes it further.

This is the gamut colour seen at a scale coarser than its frame, not a bug. The colour frame control fixes it by hand (level 4 from outside reads as large gradients: [stream-kit-default-level4.png](images/stream-kit-default-level4.png)). Whether the colour should do that by itself is a question for you, in [kit-findings.md](kit-findings.md).

## 7. A street eye inside a solid

The experiments' street view is a fixed fraction of the side, (0.02, 0.12, 0.02), and at D = 12 that point is inside a solid: the first run of `kit.mjs` reported a clearance of 0. `rays.mjs --quick` then had every pixel covered at t = 0, so its bounded numbers collapsed to nothing.

The three experiments now raise the eye a 256th of the side at a time until it's at least 16 voxels clear. At D = 14 and 16 the fraction was already clear (101 and 287 voxels).

## 8. The ornament library, the share, and the build in workers (2026-11-04)

Your answers to [kit-findings.md](kit-findings.md) §5:
1. **An ornament share:** "sure, you thinking weighted tables or something fancier?";
2. **Cache the ornaments:** "yes if the user wants to hit random frequently just to change up distribution not quantity";
3. **Build in workers:** "Yes, keeping those workers busy";
4. **The cap:** "256 is fine … we can always move it to 2048 tomorrow".

### What was built

- **A weighted table of two entries.** `share` (null, or 0 to 100) is the percentage of level 1's non-floor slots that draw an ornament. A slot first picks structure or ornament at that rate, then picks uniformly within the side drawn (`childOf` in kit-core.js). It is still **one draw**, as `pick` was, so the turn and every later slot draw the same numbers whatever the share. Only level 1's child indices move. `null` is "proportional", every part equally likely, and it is `pick` itself, so a kit without a share is exactly the kit it was. The permalink writes the share as a sixth field only when there is one (`?kit=14,8.6.4.3,256,1,2,25`), so older links and the pinned kits read as before. The viewer has an *ornament share* select: proportional, 5, 10, 25, 50, 75 or 100%.

  Fancier forms of the table would be per-part weights (more frames, fewer windows), a weight per level, or a Zipf curve over the ornaments (a few common, many rare). None is built. The two-entry table answers §5's problem, and the others can come when there's a look to aim at.
- **One ornament library for every seed.** I read your second answer as: hitting random should change where things go (distribution), not what the ornaments are (quantity). So ornament n is now the n-th specimen at `ORNAMENT_SEED` (1), not at the kit's own seed. Seed 1's kits are unchanged. Other seeds now place the library's ornaments instead of their own, which changes them: the D = 10 kit at seed 2 went from 2,690 to **3,430 nodes** (53,302,423 voxels), and kit-results.md's seed-2 and seed-3 rows changed (6,221 and 6,133 nodes). Every seed-1 row and every preview stayed identical. Ornament n doesn't depend on how many there are, so a larger set keeps a smaller one's first ornaments.
- **The cap is 256** (`KIT_LIMITS.ornaments`). The viewer's box and the explainer's slider go to 256.
- **The build is in workers** (`buildKitInWorkers` in scatter-build.js). The ornaments come in ranges of 32 (`buildOrnamentRange`, a store each), one at a time on whichever builder is free. The page keeps every range it has built (`ornamentCache`, about 340 KB for 256), and the assembler worker imports the ranges in order and composes and prunes (`assembleKit`). A new seed, libraries, ground or share builds no ornaments: the HUD's kit panel says "none new, 8 ranges kept". The main thread no longer composes. It still counts the pruned world and finds its Oh classes, as it did before.

### Tests

- kit-core.test.js, three new tests and one more stamped world:
  - **the default kits are unchanged:** the D = 10 kit is 3,092 nodes and 76,250,785 voxels in Node too;
  - **the share:** at 0, 25 and 100% against no share, the masks and the turns are equal at every level and the children at levels ≥ 2. Floors still hold the block, slab or step. Share 0 places no ornament, 100 places only ornaments, and 25 lands within 3 points of 25% (on 256 level-1 entries). At 50% every part and every ornament is drawn somewhere;
  - **the library:** ranges built in stores of their own assemble to the plain build's nodes and voxels (and the same canonical id at D = 10), for a seed-9 kit with a share and a seed-1 kit. Ids stay children-first, and ranges out of order or missing throw;
  - the dense stamp has a share case (D = 8, 5 ornaments at 60%), and the descriptor test refuses 257 ornaments and shares of 101, −1 and 2.5.
- **A mutant:** a share that consumed one extra draw failed the share test at once ("turns (a draw was added or lost)").
- **stream.test.js:** the page's kit is built in workers (not the fallback). It equals Node's (3,092 / 76,250,785 / 290 classes), and seed 2 equals Node's new numbers and built no ornament range (`builtRanges` 0, one kept).
- `npm test`: 137 pass.

### A finding on the way: rebuilds in headless Chrome wait for the main thread

In the browser, 256 ornaments at 25% built in 260–313 ms the first time. A new seed, with every range kept, then took **8–15 s**. The chunk workers were idle (0/4), so it wasn't them. Timed inside, the new assembler took 6.2 s to report ready, against 69 ms the first time, and its answer took 2.1 s to arrive for 110 ms of work.

The cause is headless Chrome's software GL. Once the world is drawing, a frame holds the main thread for 0.4–0.5 s (the HUD's `gpu raster`), and a zero-delay timer fired up to 5 s late. Starting a module worker and delivering its messages both wait for the main thread. The first build is fast because nothing is drawing yet. The lattice's slow rebuilds noted in [world-seed.md](world-seed.md) are the same thing, not the contention guessed there.

On a real GPU a frame takes milliseconds, so this should not show on your Mac. It still argued for one change: **the kit's assembler is kept between builds** (`kitAsm`), so a rebuild skips starting a worker and loading its modules (69 ms even with nothing drawing). Headless, a reseed went from 8–15 s to 1.9–3.5 s. The rest is frame lag. A superseded build terminates the kept assembler, since its compose would otherwise run on, and the next build starts a fresh one.

Measured in the browser (headless, so read the times as upper bounds):

| D = 14, 256 ornaments | nodes | build |
|---|---|---|
| share 25%, first build (8 ranges on 8 threads) | 26,806 | 260–313 ms |
| seed 2 (none new) | 24,400 | 1.9–3.6 s headless |
| share 50% (none new) | 31,926 | 2.3 s headless |
| libraries 256·16·4·3, share 50% (places nearly all 256) | 130,383 | 2.3 s headless |

## 9. D = 8 and D = 6 in the menu (2026-11-14)

The depth menu offers D = 8 now, the smallest kit: two levels, 16³ parts in 64³ assemblies, and the world one 256³ assembly of those (`D=8 (256³, 2 levels)`). Nothing in the core changed: `KIT_LIMITS.D` always started at 8, and `kit-core.test.js` already stamps D = 8 densely. At the default libraries (8, then the world) and seed 1 it is 963 nodes, 223 Oh classes and 1.73M voxels, built in 29 ms, and it converges in 37 chunks ([stream-kit-d8.png](images/stream-kit-d8.png), `kit-d8` in `test/browser/stream-shots.mjs`; `?kit=8,8,4,1,2`). The colour frame defaults to level 2, which at D = 8 is the world.

D = 9 (512³) was asked for too and left out: a kit's side is 16·4^L, so 512³ isn't one. It would need a top level that isn't 4³ (a 2³ assembly of 256³ entries, say, a half level), which changes `kitPlan`, `buildKit` and `kitColour`. The user chose D = 8 alone for now, then asked for D = 6.

**D = 6, one level** (asked for next). The world is a single 64³ assembly of parts: the top level is level 1, so its mask is the grounded top's (pillars, a court or a skyline; a frame without the ground), with floors of block, slab and step along the bottom and parts and ornaments upright in its other slots. It isn't a sample of a D = 8 kit's level 1, whose entries draw the detailed masks (frame, cross, arches, pillars, slabs) and turn every way. At seed 1 it is 357 nodes, 77 Oh classes and 56.2K voxels, built in about 30 ms, and it is one chunk ([stream-kit-d6.png](images/stream-kit-d6.png), `kit-d6`; `?kit=6,,4,1,1`).

What it took:
- `KIT_LIMITS.D` starts at 6. `kitPlan`, `buildKit` and `kitColour` needed nothing: every loop already ran from level 1 to L.
- The colour level. The default is level 2, which a D = 6 kit doesn't have, so `kitDesc` refused its own default. Now a colour level not given is 2 or L, whichever is lower; one given past L is still refused (`{ D: 6, colourLevel: 2 }` throws). `kitFromParam` passes a missing colour level on as not given, so `?kit=6,,4,1` reads as level 1 and every older link (D ≥ 8) reads as it did.
- `kit-core.test.js`: three D = 6 kits in the dense stamp (ground on, off with ornaments, a share), D = 6 in the plan's promises and the solid ground, the descriptor's default colour level, refusals of D = 4, 5 and a colour level past the world, and the permalink round trip at D = 6.
- The HUD says "1 level" and "no libraries" at D = 6.

**The scatter's pins.** `stream.test.js`'s selftest stopped at the scatter before it reached the kit, here and on main: the scatter pin (17,596,293 voxels, 36,368 nodes) predated commit 5730d19, which made `CRUST` 8, and `npm test` failed on it once too (`vdag-core.test.js`'s scatter file). Node's `buildScatter` and the page agree on 2,916,229 voxels and 35,295 nodes, so every pin moved to that on this branch, at the user's word: `stream.test.js`, `vdag-core.test.js`, `scene.test.js`'s `toolSelftest` checks and the page's `fileSelftest` case (clay-log §7 lists them). With the scatter passing, `file.test.js` showed a second failure the scatter had hidden, on main too: its clay case (a ball of side 64 on flat ground) wanted 1,270 nodes from a file of 1,126. The file was right: clay's store keeps the lump's nodes the ground covers as garbage (clay-log §7), and `fileSelftest` took the store's size as what the file should hold. It counts the nodes the root reaches now (`prune`), as a file does. Then `stream.test.js` (6), `file.test.js` (3) and `scene.test.js` (11) passed on the GPU, and `npm test` but for the stale pin before it moved.

**The page opens at D = 8** (asked for next): a kit world with no `?kit=` is D = 8 in level-1 colour frames (64³, so each level-1 assembly shows its own gamut, where level 2 at D = 8 is the whole world in one). That's the page's `KIT_OPENING`, not `kitDesc`'s default, which stays D = 14 in level-2 frames, because the experiments (job-speed, scene-cost, kit.mjs and others) build kits from `kitDesc({ D })` and their numbers would move. Every link the page writes carries `?kit=`, so saved views open as they were; only a bare `world=kit:1` changes, and `experiments/ssao-bench.mjs`'s two kit views, which meant the D = 14 kit by it, now say so in the link.

**The kit is the page's world** (asked for next): with no `?world=`, the stream viewer opens on `kit:1`, so a bare `stream-viewer.html` is the D = 8 kit above. Before, it was the testbed's row 142. A link naming a file (which can't be opened from a link) falls back to the kit too. Every test and script names its world, so none moved; a bare page converges on the same 37 chunks and 678,883 cubes as `kit-opening`.
