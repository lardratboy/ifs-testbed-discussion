# The streamer learns edits (2026-11-05)

Step 3 of [realtimecsg.md §11.8](realtimecsg.md#118-the-order): `setRoot`, stamps with a colour revision, and tails. There's still nothing to click, and the page's pool and workers don't post tails yet, so all of this has only run in Node, against the simulator. Step 4 is when it first meets a browser.

## 1. What's here

In [stream-core.js](../stream-core.js):

| | what it does |
|---|---|
| `setRoot(root, { paint })` | moves the view to a new root, with no flush and no new revision |
| `stampOf`, `createPaint` | what an entry was built from: the seven nodes a job reads, and the last block over its box |
| `st.current(key)`, `st.stale(key)` | is this entry still right? `stale` also counts the wrong kind |
| `createTailer`, `runner.tail` | an edit's new nodes and colour ops, on their way to a worker |
| job `root`, `gen`, `colourRev`, `stamp` | a job names what it reads, and its entry keeps that |

Elsewhere: `storeView` can `grow`, a store has `keysFrom(id)`, and the log's steps in [edit-core.js](../edit-core.js) return `null` or `{ paint }` rather than a boolean, so `st.setRoot(log.root, log.place(...))` is the whole call.

Your three answers from [edit-log.md](edit-log.md) §4 stand as written, and there's no paint tool to plan for.

## 2. A change from the plan: an edit is a transaction

[realtimecsg.md §3.4](realtimecsg.md#34-what-changes-in-the-streamer) listed three traps in the cover rule and planned to patch `coverOf` for each. Reading them together, they're one problem: **a frame that mixes two roots.**

- Adding to an empty chunk made a region pop coarse, because the new chunk was missing and its parent stood in for it.
- A chunk carved empty left the cut at once, while its neighbours still hid the faces towards it: a sliver of sky.
- `open` sides came from the new DAG, while tails were built for the old one.

So I removed the cause instead, and **`coverOf` knows nothing about edits**. Its only change is passing the chunk to `has`.

`setRoot` opens an edit: a second cut of the new root, and jobs for exactly what that cut would draw wrongly. Their results are held, not installed. When the last one is in, they all install in one frame (the flip) and the cut moves to the new root. Until then the frame is the old root, whole.

| §3.4's trap | what happens now |
|---|---|
| A new chunk makes its region pop coarse | It's resident before the cut can ask for it |
| A chunk carved empty leaves before its neighbours change | It leaves when they do |
| `open` sides disagree with a tail | They agree when the cut moves |
| A brush appears piece by piece | It appears at once |

**What an edit waits for.** Run `coverOf` over the new cut as if a chunk that was EMPTY in the shown root were resident, since it drew nothing before and can't be what's holding a region back. Whatever that draws and isn't right for the new root is what's needed, nearest first. Split chunks aren't drawn, so they wait until after the flip.

**A fast clicker can't starve it.** §3.4 warned that requiring the latest root would never finish. There's one edit at a time, naming one root. A `setRoot` during an edit waits, and the next edit jumps straight to the latest root. Every flip is a root the log really held, and a test clicks every frame against 40 ms jobs to hold that.

**What it costs you.**

- **The view waits for the slowest chunk in the group**, not the nearest. That's the price of no tears, and §6 shows what it comes to.
- **Nothing else is dispatched while an edit is open**, so a flight's loading pauses for those frames.
- **A flip ignores `installMs` and `uploadBytes`**, because splitting it would bring the tears back. It's reported apart, in `stats.lastFlip`. At these sizes it's at most 192 KB against an 8 MB budget, but a large brush (step 8) could be another matter, and there's no cap on a group's size yet.
- **One case still draws old content:** a chunk re-entering the cut out of date, say flying back to somewhere you edited. It's drawn until its job lands, nearest first, like any fallback.

## 3. Stamps and colour

**A stamp is the seven nodes a job reads**: the chunk's own and its six face neighbours'. Equal ids mean equal voxels, so an entry with the current seven ids has the current records. There's no invalidation list, an evicted or off-cut chunk just gets compared when it comes back, and an undo finds whatever was never replaced already right.

**Ids can't see colour**, which is §5's trap, so a stamp also has a colour revision: the last block over the chunk's box. A word only reads the field inside its own chunk, so neighbours don't count for colour, unlike ids.

`createPaint` answers that without scanning the log. Blocks are snapped, so a block and a chunk overlap only if one holds the other, and each case is one lookup. It's exact, and a test holds it to a scan of every block.

**What paints:** a place, and the undo or redo of a place. A break doesn't, because breaks aren't in the colour table and no solid voxel's colour moves.

**Two cases where paint alone is what's right,** both of which I only tested after a mutant survived (§7):

- **A block larger than a chunk** swallows solid chunks whose ids never move. Their words change on the place, on its undo and on its redo, with nothing else to say so. This is the everyday way to hit it once blocks get large.
- **A chunk off the cut while its colour changes.** It comes back with the right ids and the wrong colour, so the colour index has to outlive the edit that wrote it.

## 4. Tails

Ids only ever append, so an edit reaches a worker as the new end of the keys, their counts and poses, and the colour ops it hasn't seen. That measured under 1 KB a click (§6). A tail that doesn't start where the view stopped throws, for the same reason `table.sync` does.

**Ordering is what makes it right.** The streamer calls `publish` when an edit opens, before any job can name that root, and the page will post the tail on the port its jobs use. A port keeps its order and a worker runs one message at a time, so a job always runs with exactly the nodes and colour table it was dispatched with. A job already on the port runs before a later tail arrives, and its `colourRev` says so.

That's why a waiting edit's tail isn't posted until it opens: jobs for the open edit are still running against the earlier table.

**Poses travel with the tail** if the world has classes, so a fed runner equals a fresh snapshot's byte for byte. §4.2 suggested dropping them. Clay already has none, so that's a question for the kit in step 5.

## 5. Decisions you may want to look at

1. **The transaction itself** (§2). It's a larger change from §3.4 than anything else here, and the trade is latency for no tears. §6's numbers are the reason to check it once you can feel it, and if a break feels slow, the first fix I'd reach for is the brick test, not dropping the transaction.
2. **Out-of-date chunks that are drawn go before missing ones**, sorted by distance alone. `dist / size`, the usual order, would put coarse chunks above the fine ones an edit changes.
3. **After a flip, out-of-date split chunks go above kind switches but below missing chunks.** They're only fallbacks.

## 6. What a click costs the view

`node experiments/edit-stream.mjs`, M2 Max at load average about 22, 12 clicks a row. Four simulated workers on the virtual clock, with real jobs at their measured times, whole jobs only. **No browser ran, so upload, install and message hops aren't in these frames**, and on an idle machine jobs should be faster. The eye is 35 voxels above the surface, except clay's 170 above the ball's centre, about 40 off its surface.

| world | edit | cut | chunks in the flip, median / most | their job ms, median / most | frames, click to flip, median / most | KB in the flip | split chunks behind it | frames until all current | `setRoot` ms | recover ms, plain → editing | tail KB |
|---|---|---:|---|---:|---|---:|---:|---:|---:|---|---:|
| clay ball, D = 20 | place | 171 | 2 / 7 | 5.6 / 16 | 1 / 2 | 33 | 51 | 3 | 0.67 | 0.23 → 0.43 | 0.84 |
| | break | 169 | 6 / 6 | 15 / 32 | 3 / 4 | 144 | 53 | 6 | 0.52 | 0.21 → 0.52 | 0.84 |
| ball on ground, D = 20 | place | 1,216 | 2 / 2 | 0.18 / 0.26 | 2 / 2 | 32 | 50 | 11 | 7.5 | 3.7 → 6.7 | 0.84 |
| | break | 1,213 | 11 / 11 | 21 / 31 | 4 / 5 | 160 | 82 | 38 | 7.0 | 3.5 → 7.1 | 0.84 |
| flat ground, D = 20 | place | 1,179 | 2 / 2 | 0.25 / 0.49 | 2 / 2 | 32 | 27 | 10 | 7.7 | 3.4 → 7.1 | 0.88 |
| | break | 1,165 | 14 / 14 | 25 / 38 | 6 / 7 | 192 | 68 | 39 | 6.8 | 3.5 → 7.6 | 0.88 |
| terrain, D = 12 | place | 1,201 | 6 / 6 | 9.9 / 21 | 2 / 3 | 147 | 33 | 19 | 6.1 | 2.3 → 5.1 | 0.49 |
| | break | 1,201 | 6 / 6 | 9.8 / 19 | 2 / 3 | 147 | 33 | 17 | 5.5 | 2.3 → 4.9 | 0.49 |

What I read from it:

- **Placing on flat ground is 2 chunks and breaking is 14.** A voxel placed on the ground goes in the empty chunk above, which has few neighbours in the cut. A voxel broken from the ground changes a chunk with full neighbours, and all of them go stale.
- **A break on flat ground is the slow case: 6 to 7 frames, about 110 ms**, against §11.3's estimate of 1 to 3 frames. That estimate only counted the nearest chunk. The other 13 are mostly neighbours whose records don't change, which is what the brick test in step 5 is for. It cut jobs 2–3× in §10.3, on other worlds.
- **Everything the eye can see updates in those frames.** What's left is split chunks, 27 to 82 of them, over about another 30 frames, and they aren't on screen.
- **`setRoot` is about 7 ms on the main thread with a cut of 1,200 chunks**, higher than §3.1's 1–2.5 ms for stamps alone. It also does a second cut and a cover. Recover doubles while an edit is open, for the same reason. At this load I wouldn't read the absolute much, but 7 ms of a 16 ms frame deserves a look on a real page. I haven't profiled it.

## 7. Tests

In [test/stream-core.test.js](../test/stream-core.test.js) and [test/dag-core.test.js](../test/dag-core.test.js):

- **Same stamp, same bytes.** The rule everything rests on: on every chunk at every lod, both kinds, through edits, undo and redo, an unchanged stamp means unchanged bytes. It also checks that stamps hold chunks back and that chunks change, so it can fail.
- **The twin.** Random clicks, undos and redos at 5 a second, on a moving eye with checkerboard kinds, on three shapes, against a dense world kept with its own arithmetic. At rest, every chunk of the cut must equal the twin's byte for byte: records, words and pages.
- **Clay at D = 20**, where a dense twin is impossible, against a world replayed from the log into a store of its own.
- **Break and recolour**, in both kinds: seen and unseen, undo and redo, and both ops before the view hears of either.
- **No frame mixes two roots**: with a still eye through a burst of clicks, every drawn entry on every frame is current for the shown root, and every root shown is one the log held.
- **By hand:** an edit shows nothing until its last chunk is in; adding to an empty chunk never falls back to the parent; a carved chunk leaves with its neighbours; the queue's order; an undo with jobs out; a failed job; the job budgets; an edit under a merge; a new world mid-edit; emptying the world and starting again.
- **Tails:** a fed runner equals a fresh snapshot's, poses and words included, and a view grown by tails reads as the store does.

`frameChecker` and the page's `invariants()` each gained the same checks, per the rule: an entry never goes back a generation, and a flip leaves nothing drawn out of date. The page has no edits yet, so its side has nothing to catch until step 4.

**Mutants.** I broke the code 36 ways. **The first run caught 25, and 11 survived, which was a real gap in the tests.** The worst was removing the colour check altogether. My break-and-recolour test opened an edit at the intermediate root, so ids alone rebuilt the chunk, and the colour-only path never ran.

So I added tests for each one. The other ten:

| survivor | what it showed |
|---|---|
| the flip forgets the paint | nothing tested a chunk off the cut while its colour changed |
| a waiting edit's paint is replaced, not merged | nothing tested paint with no id change while waiting |
| the same root with paint is a no-op | the plain form of §5's trap wasn't tested |
| undo paints the wrong op, redo paints nothing | ids rebuilt every chunk a small block touched; only a block over solid chunks needs it |
| a merge's child is asked for directly | nothing tested an edit under a merge, which would have hung |
| a failed chunk blocks the flip | it would have hung for ever |
| a held result counts against the job budgets | it would have hung on a wide edit |
| a waiting edit doesn't open at the flip | the simulator updates every frame; the page only does when the eye moves |
| `grow` keeps no spare capacity | still survives: it only costs copying, and changes no result |

35 of 36 are now caught.

## 8. What's next

**§11.8 step 4** ([edit-mode-log.md](edit-mode-log.md), done): edit mode in the flat and empty worlds. It'll wire `publish` to the pool, send `root` with a job, replay tails to a restarted worker, and apply them in the main-thread fallback. Then a crosshair, an outline, place, break, a palette, block sizes and undo, and the first real latency number.

**Questions step 4 should answer:**

- Does a break at 6 to 7 frames feel slow, once upload and hops are added?
- What's `setRoot`'s 7 ms on an idle machine?
- What does a pick miss do? (Left over from [edit-log.md](edit-log.md) §7.)

**Left for later:** the brick test and far lods waiting for a pause (step 5), a limit on a flip's size (step 8), and keeping replaced entries so an undo needn't redo its jobs (§10.4). An undo costs the same jobs as an edit for now.
