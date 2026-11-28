# Editing a saved world: the log

*2026-11-27. Building [edit-saved-plan.md](edit-saved-plan.md) as its §9 answers say: every editable file has both tools, option A, insides keep the fallback, the gate opens for every baked file, and `editedField` stays for the explainer while CLAUDE.md's note moves to `sceneField`. Branch `feature/edit-saved`.*

**Q7 is answered and built: A″ (§5).** A block now owns a coarse cell the way a drop does, by any voxel in it. The row of 2³ blocks on the ground keeps its colours at lods 2 and 3 instead of going brown, and so do the 4³ blocks on the ball at lod 3. Nothing else in the pictures moved: 8 cells differ from A at lod 2, 12 at lod 3, none at lod 1. The named sphere's bands stay as A draws them. The block table gained `latestIn`, one probe per cell through an index of the latest block in every cell above each block. The index is built the first time it's asked for, so named worlds never pay for it.

**Edit, save, open, edit, save now works, and the pictures at lod 2–3 turned up two things the plan didn't predict (open-questions §1 Q7, §3 below).** First, under A a *named* drop dropped into a baked world is asked once per coarse cell, so it differs from a named parent across its whole inside, not only along its edge. Its colour bands come out saturated and jumpy at lod 3, where A′ (and a named parent) average eight samples and look smooth. Second, and the one you'll notice: **a block smaller than the lod's cell that misses the cell's centre draws the baked world's fallback colour.** The row of 2³ blocks on the ground goes brown at lod 2, and so do the 4³ blocks on the ball at lod 3. A′ doesn't fix that, because it only blends cells that have an owner, and a block owns a coarse cell only by its centre. A named parent draws those blocks in their own colours, because its walk samples sub-cells. The fix I'd look at is "A″": a block owns a coarse cell as a drop does, by any voxel in it. The cost is a box query on the block table where today there's one probe.

What was built is small, as the plan said. `sceneField` gained a `mean` over a baked base (about 30 lines; the owner loop is now `ownerOf`, shared by both roads). The flatten takes a field's `mean(0)` when it has one. The page dropped `fileWhyNot`'s baked case and gives files `['blocks', 'scene']` at install and when made real at `B`. The rule the cache needs, "every cell no op touches has the base's mean, `===`", is held at every cell of every level by a dense oracle. In the viewer, a saved world edited over chunks cached from its baked base draws, at the view's own lods and locked at 0, exactly the frame a fresh install of the same ops draws (0 pixels differ). The second save reopens byte for byte.

## 1. What was built, in §7's order

1. **scene-core.js, `sceneField`.** The refusal of a parent with `mean` is gone. The owner test the point road ran inline is now `ownerOf(x, y, z, l)`: the latest placement solid in the cell, unless a later block lies over its centre, returning the placement, `OWN_BLOCK` or `OWN_BASE`. Both roads ask it, so they can't disagree on who owns a cell. Over a base with `mean`, `scene.mean(l, corner, out)` asks it once at the cell's centre:
   - no owner, or a colourless child: `base.mean` itself;
   - a block: its colour;
   - a baked child: its exact skin mean, unrounded into `out` (`childColour(c, l, out)`), so a baked child in a baked world is quantized once, as it is drawn alone;
   - a named child: its field at the child cell's centre.

   Over a named base there's no `mean`, and nothing about a named parent changed: the named kit scene's dense oracle passes as it did, and its old mutants are still caught.
2. **flatten-core.js.** A field with `mean` gives each skin voxel's word as `mean(0)`, quantized as the job does (`to6`) and widened back as a six-bit file is read (`round(q · 255 / 63)`). §6's trap is real: in the test's second session, more than 20 voxels exposed by breaks draw a different word through the point road's 8-bit rounding.
3. **stream-viewer.html.**
   - `fileWhyNot` refuses only a colourless file.
   - Files get both tools at install (`sceneKeys`) and at `makeReal` (`w.file`).
   - The "takes no edits" comments, `flatNote`'s "(a baked world: it takes no edits)", `B`'s refusal text and `Tab`'s note are updated.
   - **A file opens in blocks**, since `tools[0]` is the default and I kept clay's order. A world remembers its last tool, so `Tab` once is enough. Say if a file should open in the world tool instead: that's swapping the two strings.
4. **Notes.** CLAUDE.md's colour rule now names `sceneField` ("a scene over a baked base keeps a `mean` that is the base's wherever no op touches"). edit-core's `editedField` says it's the explainer's and has no `mean`. Also updated: modules.md (scene-core, flatten-core, stream-viewer, the colour rule), testing.md, save-edits-log §5, open-questions §1 (Q6 built, Q7 new), and docs/README.md.

Not touched, as the plan said: stream-core, log-core, chunk-core, baked-core, the file format, the workers.

## 2. What holds it

- **`test/scene-field.test.js`**: three random baked parents (D = 6, 6, 5) with random blocks and drops in one log's numbering. Every cell at every level 0–D: untouched cells `===` `base.mean`, and every cell against a dense oracle of the owner rule at the cell (each owner kind seen at lod 0 and coarser). Every word expandChunk emits at lods 0–3 against that oracle, and fastChunk against expandChunk. 7 new mutants of `scene.mean`, all caught; 4 old mutant texts moved with the code (26 in all).
- **`test/flatten-core.test.js`**: the edited clay world saved, written at six bits, read back, imported as itself, edited again (breaks under the old hole, into the lump and deep into the ground, a baked and a named drop, a break into the drop, blocks), saved again: every lod-0 chunk word for word against the second session, before and after six bits. 2 new mutants (§6's point road; the mean stored unquantized).
- **`test/stream-core.test.js`**: a saved D = 8 clay world through the one log. "Same stamp, same bytes" on every chunk of lods 0–2 over 32 steps, a 4³ break into the ground every fourth. Its mutant, the runner handed the scene field without `mean`, fails exactly as plan §2.2 said: *"step 4 (drop): 0:0,1,3 records has the same stamp and different bytes"*. And the twin on a moving eye, at rest byte for byte equal to the ops replayed from scratch over the baked base.
- **`test/one-log.test.js`**: one mutant text moved into `ownerOf`.
- **Browser, `fileSelftest`'s `savedStep`** (file.test.js), carried on:
  - The saved file has both tools.
  - The ops go in over chunks cached from the base at the view's own lods, both paths drawn first.
  - Frame against a fresh install of the same ops: 0 pixels differ, raster and ray, at the view's lods and locked at 0.
  - The main-thread runner against a fresh one on 82 chunks of lods 0–2: none differ.
  - Saved again, against the workers, and the second file reopened: 0 pixels differ.
  - A third page mutant: a saved world refused again.
- **Browser, `toolSelftest`** (scene.test.js): files have both tools, and the baked sphere takes a drop and a block, each to the frame and undone. 3 new tool mutants, 1 retired.

Two things the tests hit on the way:

- **vdag-core's writer numbers keys its own way**, so a file read back doesn't have the flatten's ids. The chain test first assumed it did. It now edits what a real read gives, as the page does.
- **A record's bits 24–29 are its pose.** A baked file small enough gets poses (`classes`), and the clay it was saved from had none. So the page's runner comparisons hand the fresh runner the session's classes, and the flatten comparison ignores pose bits: a file saves no pose.

## 3. The pictures: A against A′ at lods 1–3

`node experiments/edit-saved-shots.mjs` (§ testing.md). D = 9 clay with a 128 ball on its ground, saved with two blocks, reopened baked, and edited again: a named sphere half into the ball's top, the baked balls (test/baked-worlds.js) half into the ground at its foot, a stack of 8³ blocks, a row of 4³ blocks on the ball's front, a row of 2³ blocks on the ground, and a 16³ break into the ball. 21 ops.

**The colours are exactly the job's words** (expandWorld, the viewer's `shadow` rule). A is the engine's `scene.mean`. A′ is written in the script, as the plan defines it: for a cell some op owns, the count-weighted mean of its eight sub-cells, each by A one level down. "Owns" is asked of the engine, through the same one table over a base whose mean answers NaN. **The shading isn't the viewer's**: a CPU ray cast of a 256³ box round the ball, one light, no fog, no SSAO.

Each sheet is A | A′ | where they differ (magenta: 3 or more six-bit steps apart, which you'd see; pale pink: 1 or 2; grey: equal).

| | lod 1 (reference) | lod 2 | lod 3 |
|---|---|---|---|
| the whole ball | [wide-lod1](images/edit-saved-wide-lod1.png) | [wide-lod2](images/edit-saved-wide-lod2.png) | [wide-lod3](images/edit-saved-wide-lod3.png) |
| the sphere in the ball's top | [top-lod1](images/edit-saved-top-lod1.png) | [top-lod2](images/edit-saved-top-lod2.png) | [top-lod3](images/edit-saved-top-lod3.png) |
| the baked balls in the ground | [foot-lod1](images/edit-saved-foot-lod1.png) | [foot-lod2](images/edit-saved-foot-lod2.png) | [foot-lod3](images/edit-saved-foot-lod3.png) |

| lod | shown cells in the box | A ≠ A′ | 3+ six-bit steps apart | most steps apart |
|---|---|---|---|---|
| 1 | 43,994 | 854 (1.9%) | 156 (0.4%) | 35 |
| 2 | 10,976 | 658 (6.0%) | 498 (4.5%) | 44 |
| 3 | 2,691 | 174 (6.5%) | 164 (6.1%) | 37 |

What they show:

- **The seams.** A paints a cell that straddles a drop's edge all drop: at lod 2 a pale green cell of the sphere pokes into the ball's top, and at lod 3 a yellow one. A′ blends those cells toward the clay (an orange-brown cell at lod 3). This is the difference the plan expected, and it's small on screen.
- **A named drop's inside.** Almost every coarse cell of the sphere differs, most by 3+ steps. Under A a named child is asked once, at the child cell's centre. A named parent's walk (meanDepth 1) and A′ average eight sub-cell samples. On a banded field like the sphere's, one sample lands on whichever band the centre is in, so A's bands are more saturated and jumpier at lod 3 (a lone yellow and a lone red cell), and A′ is smoother. The plan said "the difference from a named parent shows only at coarse lods, along a drop's edge". That's true of a **baked** child (A gives its exact skin mean, arguably better than A′, which weights sub-cells by solid voxels, not skin). For a **named** child it's wrong: the whole drop differs.
- **Small blocks: the fallback.** This is the one the plan missed. The row of 2³ blocks on the ground draws clay brown at lod 2 and becomes one brown bar at lod 3, under A and A′ alike. At lod 3 the 4³ blocks on the ball's front vanish into its brown. Checked by hand (`cellAttr` on the cell): a 4³ cell holding 2³ blocks doesn't have a block over its centre (the blocks are 2 high, the centre is at y + 2), so no op owns it and it takes `base.mean`. The base was air there, so that mean is baked-core's fallback, the nearest skin's mean: 186,138,105, whatever the block's colour. Named clay draws the same cells 219,194,142 (the block's colour) at lod 2, because its walk samples the level-1 sub-cells. A′ can't help, because it only blends owned cells. The stack of 8³ blocks is fine at both lods.

## 4. The question this leaves

**Q7 (open-questions §1).** Coarse lods over an edited baked world:

- **(a) keep A.** Exact baked drops and the cache rule, but named drops jumpier than a named parent draws them, and blocks smaller than a cell lost into the fallback at lods where they're smaller than a cell.
- **(b) A′.** Smooth named drops and blended seams. It costs 8 owner tests per owned cell, and `mean` gains the cell's node on the job's hot path. It doesn't fix the small blocks.
- **(c) A″.** A, plus a block owning a coarse cell by any voxel in it, as a drop does. The block table's lookup becomes a box query: for a block of level k in a cell of level l > k, up to 8^(l−k) probes, or a small per-size index. That fixes the small blocks; the named drops stay as in A.
- (b) and (c) can be combined.

I'd take **(c)**. Lost blocks are what you'll see; the named sphere's bands are a look. The cache rule holds under all three: each reads only the immutable base, the drops' shapes and the block table, inside the cell.

[BPT: **(c)** I say give that a shot, closer colors if better than brown randomly showing up ]

## 5. A″, built

*Your answer: "(c) I say give that a shot, closer colors if better than brown randomly showing up." Branch `feature/edit-saved-aprime2`.*

**The rule.** Over a baked base, `scene.mean` at a coarse cell takes the later of two owners: the latest block **with a voxel in the cell**, and the latest drop solid in it. Before, the block had to lie over the cell's centre. Lod 0 is unchanged, because there a cell is one voxel and the two rules are the same. The point road is unchanged too: it serves a named parent's walk, the eyedropper and a named world's flatten. A named parent samples sub-cells and already drew small blocks in their own colours, and its dense oracle and mutants pass as before. Making A″ the rule there as well would be a separate change; say if you want it.

**The query.** Blocks sit on their own grids, so a block and a cell are either nested or apart. A block the cell's size or coarser is one probe per size, as `lookup` already does. Blocks finer than the cell would be 8^(l − k) probes for each size k, 4,096 for a 2³ block in a lod-5 cell. So `createBlockTable` keeps a second hash (`createCellMap`, the same open addressing, now shared by both): for every cell above each block, at every level, the latest block inside it. The climb stops when a block's coordinates reach 0, and the origin's cell at each level is kept in a 32-entry array. `latestIn(l, X, Y, Z)` is then one index probe plus one table probe per size at or above l. The index is built on the first `latestIn`. Only a baked world's coarse cells ask, so a named world's workers never build it. After that `add` keeps it current, and a new epoch (undo) throws it away with the table. Measured on this machine: 20,000 blocks in a clump add 2,932 entries, a seventh of the table. The worst case, 100,000 single voxels strewn over 1024³, adds 416,466 entries (31 MB with the table) and takes 62 ms to index, once, in each worker.

**The cache rule still holds.** A block's op paints its bounds, and a coarse cell meeting a block lies in a chunk that meets those bounds. `latestIn` reads only the table, and only for the cell. "Same stamp, same bytes" on the saved world is unchanged and passes.

### 5.1 The pictures: A against A″

The same world, views and lods as §3. `node experiments/edit-saved-shots.mjs` now writes two sets. §3's sheets (A | A′ | diff) come out **byte for byte as before**, which shows the script's A is the A that was built. A is now the engine's `sceneField` handed a stand-in block table whose `latestIn` asks at the cell's centre. The new sheets are **A | A″ | diff**, where A″ is the engine's `scene.mean`:

| | lod 1 | lod 2 | lod 3 |
|---|---|---|---|
| the whole ball | [a2-wide-lod1](images/edit-saved-a2-wide-lod1.png) | [a2-wide-lod2](images/edit-saved-a2-wide-lod2.png) | [a2-wide-lod3](images/edit-saved-a2-wide-lod3.png) |
| the sphere in the ball's top | [a2-top-lod1](images/edit-saved-a2-top-lod1.png) | [a2-top-lod2](images/edit-saved-a2-top-lod2.png) | [a2-top-lod3](images/edit-saved-a2-top-lod3.png) |
| the baked balls in the ground | [a2-foot-lod1](images/edit-saved-a2-foot-lod1.png) | [a2-foot-lod2](images/edit-saved-a2-foot-lod2.png) | [a2-foot-lod3](images/edit-saved-a2-foot-lod3.png) |

| lod | shown cells in the box | A ≠ A″ | 3+ six-bit steps apart | most steps apart |
|---|---|---|---|---|
| 1 | 43,994 | 0 | 0 | 0 |
| 2 | 10,976 | 8 (0.1%) | 8 (0.1%) | 26 |
| 3 | 2,691 | 12 (0.4%) | 12 (0.4%) | 26 |

What they show:

- **The 2³ row on the ground.** At lod 2 its eight cells were clay brown under A and are now the blocks' own colours (the 8 cells that differ). At lod 3 the one brown bar is now a row of coloured cells, as the foot view shows close up.
- **The 4³ row on the ball's front.** At lod 3 under A it vanished into the ball's brown. Now it shows as six coloured cells, side by side in pairs (with the 2³ row's six, the 12 that differ).
- **Lod 1 and everything else is unchanged.** At lod 1 a 2³ block is exactly a cell, so its centre was always hit. The stack of 8³ blocks, the sphere, the baked balls, the break and every untouched cell have the same words. The sphere's saturated bands (§3's other finding) are still A's: (c) left them as they were.
- **One thing to know.** A cell takes the *latest* block with any voxel in it, and the cell gets the block's whole colour. A single 2³ block colours a whole 8³ cell at lod 3, and colours the whole 32³ cell at lod 5. That's how a drop already behaves, and it's the "closer colours than brown" you asked for. But a small late block on a big earlier one takes over the coarse cell, where a named parent's walk would blend the two. If that ever shows, the fix is A′'s blend over A″'s owners, which is (b) combined with (c).

### 5.2 What holds it

- **`test/edit-core.test.js`**: `latestIn` against a backward scan that tests the two boxes for overlap, so it knows nothing of nesting or the index. 1,500 blocks of five sizes in clumps, some placed again over an earlier block. 6,000 cells asked at levels 0–10, including the origin's cells, half of them before the second batch of adds (so those adds go through `add` with the index live). Also a sync to a new epoch, and the index's size on a clump. **9 mutants of edit-core.js** (blocks inside the cell ignored, the origin ignored, the index keeping the first block, adds after the first query lost, coarser blocks ignored, a block of the cell's size ignored, the climb starting a level up, the origin from a level up, a new epoch keeping the index), all caught.
- **`test/scene-field.test.js`**: the baked parents' dense oracle now takes a cell's block from a max-seq pyramid over the stamped blocks, the latest with a voxel in the cell, where it used to take the block at the centre voxel. Every cell at every level and every word at lods 0–3 pass against it. **3 new mutants**: A itself (the owner's block asked at the centre), the neighbouring cell asked, and one level too fine. One old mutant text moved with its line (29 mutants in all).
- **`test/one-log.test.js`**: the mutant `lookup: the seq of no block` named `hit = best;`, which `latestIn` now repeats, so it carries the lines after it to stay unique.
