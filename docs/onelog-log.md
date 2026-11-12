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

## Next

Step 3, the page: one log in clay and flat ground with both tools and `Tab`, the block tool on the free cursor, `Z` that picks up only drops, then the old roads removed.
