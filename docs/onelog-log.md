# One log for blocks and drops: the log (2026-11-12)

What was built for [onelog-plan.md](onelog-plan.md), step by step, with what went wrong on the way.

## 0. The answers

You answered the plan's four questions on 2026-11-12:

1. **Both tools only on clay and flat ground.** The kit, the shapes, the rows and files keep the world tool alone.
2. **A carved knight's inside: the mean, for now** ("the mean is working let's go with it for now"). Nothing to build for it.
3. **The block tool works like the gizmo** ("I wasn't entirely happy with the block tool so it is fine to change"): free cursor, orbit camera, a click acts on release. That's step 3's.
4. **One stack, one undo.** `Z` takes back the latest op of either kind.

## 1. Step 1: the one log and its follower (Node only)

### What's there

A new pure module, **`log-core.js`** (imports dag-core, edit-core, scene-core):

| | |
| --- | --- |
| `createOneLog(base)` | `place`, `erase`, `drop`, `undo`, `redo`, `delta`, as the two old logs had. Eight int32 words an op: a kind (`BLOCK` 0, `DROP` 1), then the block log's five words padded with two zeros, or the scene log's seven. One store a log, for both kinds. `undo` and `redo` return `{ paint, op }`, the op decoded, so the page can open a box only when it was a drop. `last()` is what `Z` would take back, `placements()` the live drops (for `snapRef`), `worlds()` the dropped worlds. |
| `createOneTable(store, fieldOf)` | A worker's copy: a block table of the places and a drop list, both numbered by the op's place in the log. A new epoch rebuilds both; gaps throw. `field(base)` is the base itself while there are no ops. |
| `replayLog(store, D, base, ops, worlds)` | The ops in order: a block by `place`, a drop by `bakeScene` of that placement onto the root so far. |

Two small changes elsewhere:

- **edit-core's block table** remembers which op its last `lookup` came from (`table.seq`).
- **scene-core's `sceneField`** takes that table as an optional fourth argument. The drop list is latest first, so the walk stops at the first drop older than the block over the point, and if no later drop is solid there, the block's colour is the answer. Without the table nothing changes: the scene field and scene-field.test.js are as they were.

`checkPlacement` and the drop's `paintOf` are exported from scene-core so the one log checks and paints drops exactly as the scene log does.

### Why a new file and not scene-core

The plan said the scene log would *become* the one log. Two things argued against it:

- **The mutants.** scene-log.test.js's 18 mutants each have to occur exactly once in scene-core.js. A second log in the same idiom repeats lines like `const from = seenEpoch === epoch ? seen : 0;`, and those mutants would fail their own check.
- **The oracles.** The plan's test is "a history of drops only gives the scene log's". That needs the scene log kept as it is, so the one log can't replace it yet.

So `createSceneLog` and `createEditLog` both stay, as oracles, until the page stops using them (step 3). Then they could go, with their tests moved onto the one log.

### What holds it: `test/one-log.test.js` (~10 s)

- **Blocks only is the block log.** 220 random places, breaks, undos and redos fed to both logs in one store: the same nulls, paint, roots, counts, epochs and stacks every step, and the follower's colours equal `editedField` over a table synced from the old log, at sampled points at levels 0–3.
- **Drops only is the scene log**: nulls, paint, roots, placements, worlds, and the follower's colours equal `createSceneTable`'s field.
- **Mixed histories against a dense twin**, at D = 7, two seeds of 70 steps (17–24 blocks, 22–27 drops, 5–9 undos each). The twin applies each op to a byte grid and keeps, per voxel, the op that last made it solid. It predicts which ops are ops, the root must be its grid by id at every step, and at eight checkpoints every voxel an op coloured (0.8–1.2 million voxels a seed) must have the twin's colour at lod 0. Coarse cells at levels 1–3 (about 11,000 a seed) are checked against the plan's coarse rule written as a loop over the live ops. A child's colour is found as scene-field.test.js's oracle finds it, with nothing of `sceneField`'s. Then `replayLog`: the log's root in its own store, the twin's shape in a fresh one.
- **The follower's rules**: gaps throw, a new epoch starts at op 0, worlds never start over. The mixed trap (undo a drop, then place a block, the same count) rebuilds it. Ops are numbered by the log, not the delta, both ways round.
- **Refusals**: a storeView, a second store (whichever kind came first), a colour out of range, a lying skin, a child too large.
- **26 mutants**: 22 of log-core.js's text, 3 of the new lines in `sceneField`, 1 of `lookup`'s `seq`. Each must be caught.

### What went wrong

- **Two mutants survived the first run**: numbering a drop, or a place, by its position in its *delta* rather than in the log. Random histories with random sync moments never put a block in one delta and a drop over it in a later one, where the wrong number flips which is later. The rules suite now does exactly that, both ways round. It's the one-log version of the epoch trap: whatever names "the latest" has to count from the same zero on both sides.
- **"A drop with no voxel in the world isn't an op" is decided by bounds.** The scene log judges a drop by its paint, the child's content box clipped to the world. A ball hanging off an edge with only an empty corner of its box inside is an op that changes nothing. The plan's words say "voxel"; the code has always said "box", and the scene log's test only checks the other direction. Harmless (it paints a block or two, and undo takes it back), so the twin now states the bounds rule, and I left the code alone.
- My own fixture placed a block inside the sphere, where it changed nothing, so it wasn't an op. The first mutant run "caught" every mutant on that assertion. A reminder that a mutant caught by a broken fixture proves nothing.

### Numbers

None for the job yet; that's step 2 ("the colour job's cost with both kinds in a world, against each alone"). What the field does per sample: one block-table probe a block size in use, then the drop walk as before, stopping early at the first drop older than the block.

## 2. Step 2: the road (stream-core)

### What's there

**stream-core.js** follows the one log, beside the two old roads:

- **`createTailer(store, { counts, oneLog })`** follows a `createOneLog` by epoch, count and world count, as it follows the scene log, and puts the log's delta in the tail's **`ops`**.
- **The runner's `tail`** takes `ops` into a `createOneTable` (made on the first, kept for the snapshot's life), and draws with `one.field(base)`. A world with no colour ignores it, as it ignores blocks.
- **Each dropped world's field** is built by one `fieldOf` (the child's own depth, this side's view and counts), shared now by the scene road and the one log's, so the scene road's "child's field at the parent's depth" mutant covers both.
- **One road a world.** The old refusal (a block log's world won't take a scene log, and back) stays, since the page still uses those logs until step 3. A world following the one log refuses either old road, and a world on an old road refuses the one log. When the page moves (step 3), the old roads have no users and can go.

Nothing moved in `stream-pool.js` or `chunk-worker.js`: a tail is an object they pass along, and the pool keeps every tail for a restarted worker, `ops` included.

### What holds it: `test/stream-core.test.js`

On flat ground and a lump on the ground at D = 8 (the two worlds that take both tools, plan Q1), with random places, breaks, drops, undos and redos. A third of the blocks are aimed at a live drop's centre, so blocks cut into children and sit on them, and drops land on blocks:

- **Tails against a fresh snapshot.** A runner fed cloned tails at random moments, against a runner given the whole log at once, on every chunk at lods 0–2, records and pages, words included. The mixed trap is in it: a tail, then undo a drop and place a block (the same count), then a tail.
- **Same stamp, same bytes** through blocks and drops in one log, on every chunk at lods 0–2.
- **The twin.** Random ops on a flying eye with checkerboard kinds, every frame held to the invariants. At rest, every chunk of the cut is byte for byte a world rebuilt from scratch by the twin: its own list of live ops (its own undo and redo), replayed in a fresh store, `place` for a block and `bakeScene` of one placement for a drop, coloured by `sceneField` with a block table of its own. At least five blocks a flight meet a child.
- **One root a frame** through a burst of 100 mixed ops at D = 9, and every flip a root the log held.
- **A carved drop, by hand.** A solid 32³ cube (the torus's named colours) dropped half into flat ground. Then a level-2 block broken into its top: the floor of the hole is the child's colour there. Then a block in the hole: its own colour. The child dropped again over it: the child's colour again, since the drop is later. Then undo, undo, undo, back to the first drop's colours. Each step against the twin at rest.
- **The refusals**, both ways round.
- **7 mutants** of the new tailer and runner text (`ONE_ROAD_MUTANTS`, the scene road's way), each caught.

### What went wrong

- **My trap wasn't one at first.** I sent a tail between the undo and the block, so the count moved twice and a tailer going by count alone sent a delta anyway: its mutant survived. The trap is undo and a different op *with no tail between*. Then "always from epoch 0" survived, because nothing after the trap sent a second delta in the same epoch. So the suite now adds one more op and checks the words again. That op also *heals* the count-alone mutant (the next delta comes from a stale epoch, so it's sent whole), so the words are checked both after the trap and one op later.
- **A flight's workers end with the flight** (the simulator's rule). My burst test flew the burst, then settled in a second flight, and four jobs in flight at the end of the first were lost: "never settled". The test is one flight now, as "clicking faster than jobs land" is.

### Numbers: what colour costs a job

`node experiments/onelog-cost.mjs` (~25 s). Flat ground at D = 10; 64 blocks (levels 0–3, two in three placed and one in three broken, by a pick straight down), 16 drops of a baked D = 6 stand-in at scales −1 to +1, or both interleaved in one log, all in the middle 256². Every non-empty chunk meeting that region, through `fastChunk` (shadow, meanDepth 1), best of five, on an M-series laptop not otherwise idle:

| lod | chunks | ground | blocks: old | one | drops: old | one | both: one |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 43 | 30.8 ms | 47.2 | 47.2 | 462.0 | 463.5 | 477.2 |
| 1 | 8 | 14.4 | 25.9 | 27.8 | 614.5 | 601.6 | 628.0 |
| 2 | 8 | 15.8 | 23.4 | 25.6 | 177.6 | 175.1 | 180.5 |

- **The one log costs what each old road costs**, within 10%: blocks alone through the one table are editedField's time, drops alone the scene table's.
- **Both kinds together cost what drops alone do**, plus 3–4%: the block probe on top. The plan expected "the slower of today's two", and that's it.
- **Drops are the cost, not the log.** On flat ground the clay field is cheap, so a baked child's colour shows: 15× the ground at lod 0 and 40× at lod 1, where each coarse cell takes the child's exact skin mean. On the kit (scene-log §2.2) the same children cost 1.15–1.5×, because the kit's own field is dear. That's the baked field's cost, not this step's, and it's paid only by chunks a drop meets. I note it for when carving knights at D = 20 is tried (step 4).

## 3. Step 3: the page

### What changed for you

| | before | now |
| --- | --- | --- |
| clay and flat ground | blocks | blocks and worlds, `Tab` between them; it opens in blocks |
| the kit, the shapes, the rows, files | worlds | worlds; `Tab` says blocks are clay's (Q1) |
| the block tool | pointer lock, crosshair, a click acts on press, the mouse looks | the free cursor: the pointer aims (the outline follows it), a click acts on release, a drag is the camera (left orbits, right pans, middle dollies) |
| holding a button | repeats from the press | held **still** for 200 ms, it starts digging (left) or building (right) at the same rate; from then the pointer aims and the camera stays, so a held button swept across the ground digs a trench. Moved four pixels first, it was a drag |
| middle click | the colour under the crosshair, blocks included | the colour under the pointer, blocks **and drops** included (a knight's armour can be taken) |
| `Z` | the tool's own log | one stack: the latest op of either kind. A block is just undone; a drop is picked up into its box where it stood |
| the bar | "N edits" or "N drops" | "2 blocks and 1 drop", and `Tab: worlds` / `Tab: blocks` where there are both |

`?nolock` is ignored now; the links that have it still open.

### Choices I made that you haven't seen

- **`Z` from the block tool, when the latest op is a drop**, picks the drop up *and switches to the world tool*, since the box is the world tool's (its handles, Enter, Esc). `Tab` goes back to blocks. The alternative was a plain undo with no box in the block tool; the plan's row for `Z` says a drop is always picked up, so I kept that.
- **Right click** places a block in the block tool and undoes (picks up) in the world tool, as each did before.
- **The tool is remembered per world in the page**, so `B` opens in the tool you last used there. All clay worlds share one name (`clay`), so they share one memory.
- **Edit mode still drops on a world change** when the new world opens in the other tool. The reason it did (the lock) is gone; I kept it so a new world's bar says what a click does before one does it. Easy to change.
- **The reach is unchanged**: 128 voxels for a voxel-sized block, twice that a size up. With the orbit camera you may be farther away than you used to stand, and the bar says how far ("… voxels off, reach 128").

### What's there

`stream-viewer.html` only; nothing below the page moved.

- **Every editable world has the one log** (`newEdit`, `createOneLog`), followed by `createTailer(store, { counts, classes, oneLog })`. `W.edit.kind` is the tool in hand and `W.edit.tools` the ones the world has; `setTool` is `Tab`'s.
- **`editStep` picks the aim by the step**, not the tool: `break` and `place` aim as blocks, `drop` as the world tool. One log takes both, so a step is the same whichever tool asked.
- **One press handler for both tools** (`scenePress`, the window's `mousemove` and `mouseup`): a block press arms the repeat, the move test (`CLICK_PX`) releases it into a drag, the frame loop's beats mark the press as digging, and the release acts only if nothing else did.
- **`takeColour` reads a `createOneTable`**, the workers' follower, synced from the log when asked, with each dropped world's field built as the runner builds it. It was edit-core's `editedField` over a block table.
- **No lock**: `lockPointer`, the lock's two listeners, `edit.locked` and `edit.noLock` are gone, and so is the crosshair. `showPanels` no longer hides the controls in edit mode.
- **The selftests' twin is one function**, `twinWorld()`: the live ops made again by a one log of its own in a fresh store (from the world's keys as built), handed to new workers in one tail. editSelftest (clay) and sceneSelftest (the kit, a row, a file) both use it, and it says whether `replayLog` makes the same root.

`createEditLog` and `createSceneLog` have no user in the page now. They stay as the one log's oracles in `test/one-log.test.js`, and stream-core's old roads (the tail's `edits` and `scene`) stay with their tests. They can go when you like; it's a test port more than a code change.

**The old roads went on 2026-11-27** ([maintenance.md](maintenance.md) §7). stream-core's runner takes only `ops`, and `createTailer` takes only `oneLog`; handed `log` or `scene` it throws, as tails without their ops would leave colours that never change. The tests that rode the old roads to exercise the streamer (the blocks-only edits, the drops) run on the one log, which is each old log op for op. The tests and mutants of the roads themselves went, except the scene road's mutant on a child's field depth, which covered both and moved into `ONE_ROAD_MUTANTS`. `createEditLog` and `createSceneLog` stay as the oracles above.

### What holds it

- **`mixedSelftest()`** (`test/browser/edit.test.js`, ~40 s on the Apple GPU): flat ground at D = 20, the four shelf worlds, 40 random steps: drops (half through a box), blocks placed and broken (two in five aimed at a live drop's middle, so they cut children and sit on them), undos and redos, the tool switched by `setTool` as needed, a worker killed at step 20. Every frame keeps `invariants()` with one root a frame. Then by hand, a carved sphere: dropped, a level-1 block broken into its top, the colour taken from the floor of the hole (the sphere's named field there), a block placed in the hole and its colour taken (the block's), then `Z` three times from the block tool: the block and the break leave the tool alone; the drop opens its box, picked up, in the world tool; Enter puts it back as the same root id. Then raster only and ray only, **byte for byte**: every op undone is flat ground's frame, every op redone the frame before, and the twin that frame too. The run: 31 ops (22 blocks, 9 drops, 4 worlds), all comparisons 0 pixels.
- **The block tool's real input** (`blockInput`): no lock, no crosshair; the aim follows the pointer and comes back; a press does nothing until its release; left breaks, right places; the keys and the wheel; a middle click takes the colour of the block under the pointer; `Z` and shift-`Z`; a drag held half a second turns the view and digs nothing; a held press digs, goes on where the pointer goes, and leaves the camera; it stops on release; `Tab` to the world tool, `-` `-` to ¼, a click opens a box, Enter bakes; `Tab` back, a block, `Z` takes the block (blocks kept), `Z` takes the drop (picked up, world tool), Esc leaves it undone.
- **9 mutants of that wiring** (`BLOCK_MUTANTS`), each caught: a press that acts at once, a drag that digs on, digging that moves the camera, the aim at the middle of the view, a right click that undoes, the colour taken from the world and not the log, `Tab` doing nothing, a drop picked up into the block tool, clay with blocks alone.
- **No lock asked**: a stand-in `requestPointerLock` counts zero asks through a click, and `H` opens the panels in edit mode.
- editSelftest, sceneSelftest (kit, row, file, main thread), toolSelftest (flat ground has both tools; a file of it has worlds alone), previewSelftest and every page mutant as before, on the one log.

### What went wrong

- **One root a frame is a promise for a still, settled eye.** The carve jumped the eye 600 voxels and broke a block at once, and the frames after mixed two roots by the invariant: the cut moved under an open edit, which the check was never meant to hold. The selftest settles after each jump now, as editSelftest's clicks do (they only turn the eye).
- **The lock test clicked on a panel.** At 480 × 360 the open controls cover the middle of the view, and the right of it misses the ball. The test clicks first and opens the panels after.
- **An open question for stream-core, found here.** In the full browser suite (it had passed three times on its own), mixedSelftest's frames broke one invariant once: `carve spot frame 1054: 14:0,0,0 drawn out of date after a flip`. The eye had just jumped 600 voxels while the last random edit was still open, and in the frame of that edit's flip the cover drew the pinned top chunk (lod 14) from before the edit. My reading: during an edit only that edit's `need` is dispatched, and a jump puts most of the new cut out of residence. So the cover after the flip can fall back to an ancestor that the edit's plan never drew, and so never rebuilt. The streamer rebuilds out-of-date drawn chunks first, so it lasts a few frames, and a lod-14 chunk that misses one small edit looks the same. I haven't reproduced it in Node, so it's a reading, not a finding. No person jumps 600 voxels in a frame, but a link, a world reload or the pad's fast speed can. The selftest now lets each edit flip before it jumps, as editSelftest always has (it only turns the eye). The next step for this is a `test/stream-core.test.js` flight that jumps mid-edit.
- **Every pixel of mixedSelftest's frame changed** (19,200 of 19,200). That looked like something global moving with the edits, so I measured one block alone: 32 pixels. The run's drops, up to 64 voxels tall and 36 under the eye, fill the view; nothing global moves.

## 4. Step 4: the carved knight

### What's there

Nothing in the engine moved. This step is for looking at the result:

- **`test/browser/carve-shots.mjs`** (~45 s on the Apple GPU): flat ground at D = 20. The knight's two files go on the shelf through the page's own file input. The knight is dropped with the world tool (`editStep('drop')`), then carved with the block tool (`editStep('break')`, the click's own path), aimed by the camera. A shot is taken after each stage, from views placed relative to the dropped knight's box. Three kinds of carve:
  - **a tunnel**: one aim, broken *n* times, so each break takes the next block back;
  - **a slice from above**: a ray down every voxel column over the knight, each broken until the next block it would take reaches below the cut;
  - **the front cut away**: the same from in front (+x, the way the knight faces), below the slice.

  It prints what each stage cost. `node test/browser/carve-shots.mjs [outdir] [filter]`.
- **`experiments/knight-inside.mjs`** (~1 s): plan §5's tables, from the throwaway script that first made them, kept, plus how bright the words and the inside's means are. It reproduces §5 exactly: 85% inside; cubes of side 2–64 at 8 / 15 / 23 / 29 / 20 / 5%; the same distances. D = 8 only, since it's dense.

### The pictures

The D = 8 knight at ×1 (236 voxels tall), whole, then tunnelled (a 16³ block six deep at the chest, an 8³ one through the hip):

![whole](images/carve-d8-whole.png)
![a tunnel in the chest, close](images/carve-d8-tunnel-near.png)

Sliced at 58% of its height, from above and from the side:

![sliced from above](images/carve-d8-sliced.png)
![sliced, side](images/carve-d8-sliced-side.png)

Then the front cut away below the slice, at its middle (4³ blocks):

![halved, front](images/carve-d8-halved.png)
![halved, close](images/carve-d8-halved-near.png)
![halved, from the side](images/carve-d8-halved-angle.png)

The D = 10 knight at ×1 (944 tall), sliced with 16³ blocks and cut with 8³:

![D = 10 sliced](images/carve-d10-sliced.png)
![D = 10 halved, close](images/carve-d10-halved-near.png)

Also in `docs/images/`: `carve-d8-tunnel.png`, `carve-d10-whole.png`, `carve-d10-halved.png`.

### What the inside looks like (answer A, the mean)

It's what plan §5 predicted, and darker:

- **Flat squares.** Each cut face is a patchwork of squares, one colour each: the mean of the skin in the cube the voxel climbs to. The squares change at the cube edges, never at anything in the knight. In the tunnel the walls are one muddy maroon, with no seams or texture.
- **Smaller at D = 10, relative to the knight.** The climb stops at 64 voxels whatever the depth. That's a quarter of the D = 8 knight's height, so a cut through a leg is two or three squares. At D = 10 it's a sixteenth, and the cut reads as a coarse blur of the armour around it.
- **Dark.** The cut faces are near black next to the armour. I took that for a bug at first and measured it (`knight-inside.mjs`):

  | | voxels | luminance (0–255) |
  | --- | ---: | ---: |
  | skin, every word | 229,788 | 30.4 |
  | skin with an open face | 133,620 | 32.2 |
  | skin with none (buried) | 96,168 | 28.1 |
  | inside, its cube's mean | 1,322,841 | 21.1 |

  **The knight's own words are dark.** Their mean is R 51, G 25, B 20, and 12% have every channel under 8. That's the painted texture's outlines and crevices, sampled into the skin. The viewer writes a word's bytes as they are, with shading from 0.55 to 1.12, so the armour that looks tan on screen is about (66, 41, 25). The inside's mean is about 70% of the skin's luminance. My guess is that the cubes deep in the torso and legs hold more dark maroon and crevice than tan trim, but I haven't measured that.

  The screen pixels agree: on `carve-d8-halved-near.png`, a tan plate is (66, 41, 25) and the cut face is (6, 0, 0) to (31, 13, 9).

### Numbers

`carve-shots.mjs` on an M-series laptop, headless Chrome on the GPU. "aim + log" is the whole carve on the main thread: every aim (a pick or two a ray) and every break's step of the log, with no frame between.

| knight | stage | rays | breaks | ops in the log | aim + log, ms | new nodes | to rest, s |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| D = 8 | tunnel | 2 aims | 13 | 14 | 7 | 213 | 0.3 |
| D = 8 | sliced | 32,521 | 1,701 | 1,715 | 183 | 28,186 | 0.4 |
| D = 8 | halved | 36,197 | 4,573 | 6,288 | 320 | 79,033 | 0.6 |
| D = 10 | sliced | 498,531 | 11,219 | 11,220 | 2,873 | 169,286 | 3.1 |
| D = 10 | halved | 532,439 | 30,231 | 41,451 | 4,979 | 477,965 | 5.5 |

- **A break costs 0.07–0.26 ms**, its share of the rays included. A person makes a few a second; the slices are thousands in one go, and the log holds 41,451 ops with no trouble.
- **The flips came in under 6 s** for 30,000 breaks at once. "To rest" is from the last break to the frame with nothing owed, with the eye looking away (the cut follows where the eye is, not where it looks), so it's the edited chunks' jobs.
- **Each break adds 15 to 17 nodes**, its path of interns. Nothing is ever collected while the ops stay undoable.

### What holds it

No engine code changed, so no new test. A carved baked child's inside was already held. In `test/one-log.test.js`, mixed histories check every voxel an op coloured, inside voxels of the solid baked child included, against `oracleMean`'s climb of 6 levels (baked-worlds.js's pyramid, nothing of baked-core's). The knight's files are gitignored, as the assets are, so the shots stay a script and not a test.

### What went wrong

- **The first cuts were flakes.** One ray down the middle of each block's column leaves every thin plate off that line standing: a slice of loose armour scales. It's a ray a voxel now. Each break still takes a whole block, so a block's later rays mostly just pick.
- **The knight faces +x**, not +z as I'd read from the kit's shots: its box is 134 across x and 230 across z, shoulders along z. The first tunnel went into its arm.
- **The tunnel was there and I couldn't see it**: a single 8³ block in a 236-voxel knight is 24 pixels from that view. I printed the aims to be sure (each break one block further back, as it should be), then made it 16³ and added a close view.
- **I nearly called the darkness a bug.** It's the asset's words. Measuring the words, not the pixels, settled it.

### For you to try

1. `npm run serve`, then `http://localhost:8000/stream-viewer.html?world=clay&clay=20,0,ball,1` (flat ground at D = 20).
2. Open `worlds/scene/knight-d8.vdag` (or drop it on the page). The page shows the file, so pick flat ground again from the world menu; the knight stays on the shelf.
3. `B`, then `Tab` to the world tool. Click on the ground and `Enter` (or shift-click).
4. `Tab` back to blocks. Click to break; hold a button still for 200 ms and sweep to dig a trench through it. The wheel or `-` `=` sets the block size.
5. `Z` takes back the latest op; once it reaches the drop, the knight is picked up into its box in the world tool.

Then the inside (Q2). You chose A, "for now". From the pictures, the cheapest change that would look better is C, the nearest skin voxel's word baked into the file for every voxel of the shape. The armour would carry its colours in: a cut through a plate shows the plate. The cost is 6.8× the words for the D = 8 knight, and the ATTR section with them. B (one chosen inside colour) would at least be even, with no squares. D (looked up when drawn) costs every job that draws a carved voxel. All three are in plan §5.

**Your answer (2026-11-12): A stays.** "I don't want to eat 6.8x as many words for something that doesn't bother me that much." So plan step 5 has nothing to build, and a baked file keeps words for its skin only.

## 5. The jump mid-edit (stream-core, 2026-11-12)

Step 3's open question: in one full browser run, a chunk was drawn from before an edit in the frame of that edit's flip, after the eye jumped 600 voxels with the edit open. My reading then was "the cover after the flip falls back to an ancestor the plan never drew". That was close, but it wasn't the cause.

### Reproduced

A flight in Node on flat ground at D = 14: a block broken or placed every 9 frames, and the eye jumped 50 to 950 voxels at random, mostly with an edit open. **6 of 10 seeded flights** drew a chunk out of date in a flip's frame. Each time it was a lod-0 or lod-1 chunk, not the top chunk. At D = 10 it was 2 of 10.

### The cause

What I got by instrumenting the flip in a failing flight (seed 5, frame 410):

- The chunk drawn out of date (`0:135,128,135`) was **in the plan's draw**, and was **not current** for the edit.
- It wasn't in the cut. It was a fallback child: its parent `1:67,64,67` was a leaf of the new cut, and not resident.
- So the plan should have asked for the parent, unless the chunk was **held**. It was held: its job was asked for while the chunk was a leaf of the cut, before the jump, and its result was held for the flip.

So the plan counted the held result as drawn. A merge's children are drawn while their leaf is missing, and `planEdit` treats a held key as resident. Nothing more was needed, so the edit flipped. But the flip installed only held results the cut **wants** (`demanded`: in the cut, or the pinned chunk), and a fallback child isn't in the cut. It was thrown away, and the cover drew the old entry in its place.

The browser's lod-14 top chunk was most likely the same thing one level up. With the held chunks dropped, an incomplete tiling falls back to the nearest resident ancestor that's complete. At D = 20 near the ground after a long jump, that can be the pinned chunk.

### The fix (`flip` in stream-core.js)

The flip installs every held result the cut wants **or the plan draws** (`E.drawn`, the plan's `drawKeys`, kept by `planEdit`). A chunk the plan draws is needed in that frame as a fallback. Once every chunk the plan draws is resident, the cover after the flip is the plan's cover. Completeness only grows with residency, so nothing the plan tiled can come apart. The plan's other extras are chunks that were empty in the shown root, and any of those it draws are needed, so they're held too. One line of logic, and a comment on `flip`.

The same Node flights after the fix: **0 of 20** fail at D = 14.

### What holds it (`test/stream-core.test.js`)

- **`a jump mid-edit: chunks held as leaves and merged by the jump are installed at the flip`** (by hand, ~1 s). Leaves only (`splitsResident: false`), so a merge's parent isn't resident. For every chunk the view from away draws as a merge's child: settle near, break a voxel in it, land the edit's jobs under its parent (held) and keep the others out, jump away so the parent is an absent leaf, land the rest, flip. Then nothing drawn may be out of date. It fails on the old flip (`0:1,1,2 drawn out of date after the flip`), and it checks that a case really drew the held chunks.
- **`jumps mid-edit at random`** (~45 s): flat ground and the lump at D = 8, blocks, breaks, drops, undos and redos every 6 frames, with jumps of 30 to 200 voxels half the time (more than 20 with an edit open). Every frame is held to `frameChecker`, then at rest byte for byte to the ops replayed from scratch. **It doesn't catch the old flip**: at D = 8 the parent a jump merges under is nearly always resident already. I also tried leaves only, which didn't catch it either, so I took that out. It's there for jumps with edits open in general. The by-hand test is the regression test.
- `mixedSelftest` (browser) jumps with the last edit open again: step 3 had made it settle first.

### What went wrong

- **A random flight that never settled** turned out to be the test. Its first form flew the jumps, then called `settle`, which is a new flight. A flight's simulated workers end with it, so jobs still out were lost, and the edit waited on them for ever. The other edit tests make one flight of clicks and rest for this reason, and so does this one now.

## Next

- **Gizmo-plan's step 5**: the scatter, the lattice and the caves take worlds ([gizmo-log.md](gizmo-log.md) §14).
