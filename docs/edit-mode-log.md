# Edit mode: the first thing to click (2026-11-05)

Step 4 of [realtimecsg.md §11.8](realtimecsg.md#118-the-order). You can now fly up to the clay and carve it, on the page, with real workers. It runs on clay and flat ground, with whole jobs, on the main thread.

**To try it:** `npm run serve`, then open `http://localhost:8000/stream-viewer.html?world=clay`, fly close and press `B`.

> **Since 2026-11-12** ([onelog-log.md §3](onelog-log.md#3-step-3-the-page)) the block tool described here has changed: no pointer lock and no crosshair. The pointer aims, a click acts on release, a drag is the orbit camera, and a button held still digs. Clay takes worlds too (`Tab`), and one `Z` undoes blocks and drops. What follows is the tool as it was built.

| | |
|---|---|
| `B` | enter or leave edit mode (`Esc` leaves too) |
| mouse | look (pointer lock) |
| left, right | break, place; holding repeats, 5 a second |
| middle | take the colour under the crosshair |
| wheel, or `-` `=` | block side, 1 to 64 |
| `1`–`8` | palette |
| `Z`, shift-`Z` | undo, redo |
| alt-wheel | speed (the wheel alone is block side here) |

![carved clay](images/edit-carved.png)
![flat ground](images/edit-flat.png)

The white box is what a left click breaks, and the box in your colour is what a right click places. The bar under the crosshair says the block size and how many edits there are, and why nothing would happen if nothing would.

## 1. What's here

| | what it does |
|---|---|
| [stream-pool.js](../stream-pool.js) `tail` | posts an edit's new nodes and colour ops to every worker, and keeps them for a worker that restarts |
| [chunk-worker.js](../chunk-worker.js) | takes a tail, and a job now names its root |
| [edit-core.js](../edit-core.js) `aimInAir`, `boxEdges`, `createRepeat`, `PALETTE` | a miss in an empty world, the outline's edges, a held button |
| [stream-viewer.html](../stream-viewer.html) "edit mode" | the wiring: input, the outline, the bar, the latency numbers |
| `editSelftest()`, `editBench()` / `?editbench` | the page's own check, and what a click costs on your machine |
| [test/browser/edit.test.js](../test/browser/edit.test.js), [experiments/edit-bench.mjs](../experiments/edit-bench.mjs), [test/browser/edit-shots.mjs](../test/browser/edit-shots.mjs) | the suite, the bench in headless Chrome, the screenshots |

The streamer didn't change. Step 3's transaction went into a browser as it was, and its tests held.

## 2. Tails through real threads

The order was already worked out ([edit-stream-log.md](edit-stream-log.md) §4): a tail goes on the same port as the jobs, before any job can name its root. What's new is the worker that wasn't there for it:

- **A restarted worker** has only the snapshot, so the pool keeps every tail of the world and sends them after it. Under 1 KB a click, so about 18 MB for an hour of nonstop clicking, and that isn't compacted.
- **A worker that isn't ready yet** gets the same thing when it is.
- **The main-thread fallback** builds its runner late, so it does too.
- **A tail that doesn't fit** throws in the worker, and the pool's `onerror` restarts it with all of them. That's a slot's one restart, so a real bug there would use up the workers, then fall back to the main thread.

## 3. Decisions you may want to look at

1. **The aim reads the log's root, not the one on screen.** A second click before the flip acts on what the first left. If it read the screen, it would break the same voxel twice and do nothing. It also means the outline moves at once, which should hide some of the latency, and that's for you to judge.
2. **A miss does nothing, except in an empty world.** This was the question left from [edit-log.md](edit-log.md) §7. An empty world has no face to place against, so its first block goes in the air, 16 block sides along the view. On a world with anything in it, a click at the sky does nothing, so it can't litter. I left out §11.4's grid plane: it's more to draw, and it's only for a world you have to empty on purpose. Say if you'd like it, or would like placing in the air everywhere.
3. **The outline has no depth test**, because the ray pass writes no depth to test against. Instead it draws what a solid box would show (`boxEdges`: 4, 7 or 9 edges, or all 12 from inside). So it can show through a rim in front of it, down in a crater.
4. **Two outlines, not one.** §11.7 said "the block you'd affect", but there are two buttons. With larger blocks the two boxes can sit apart, or overlap, and I found that useful in the screenshots. Easy to change.
5. **Out of reach says so.** The default view of the lump is about 360 voxels off, and a voxel's reach is 128, so the first thing you'd try would do nothing. The bar gives the distance and says to fly closer or use a larger block. I didn't move the eye when you enter edit mode.
6. **`Esc` leaves edit mode**, because the browser's `Esc` takes the mouse away and only tells the page afterwards. A click after the lock is lost for any other reason only takes the mouse back, and breaks nothing.
7. **If the lock is refused, clicks still work**, and looking is by moving the mouse as far as the window allows, or the arrow keys. As I remember it, Chrome refuses for about a second after an `Esc`.
8. **The panel hides while the mouse is locked**: there's no pointer to use it with, and it covers a lot of a small window.

**Two things that can still lose your work, on purpose for now:**

- **Leaving the world loses every edit, with no warning.** So does a reload, and any control that rebuilds: lump, shape, ground, depth, lod rule, the world menu. The bar says "not saved". §11.6's shelf rule is step 5, though a shelf world can't hold block colours until step 9.
- **Export and "add to shelf" are off while there are edits**, and come back when you've undone them all. Writing the shape without its colours would look right and be wrong.

`R`, `[` and `]` do nothing in edit mode, as §11.6 asked. Clay has no seed, so that does nothing yet either. It matters in step 5.

## 4. What went wrong on the way

- **The first block's outline was invisible.** `clearance` is infinite in an empty world, so the frame's near plane is 64 and the block is 16 off: §11.4's trap, which I'd fixed for the block (the near plane is read at the flip) and missed for the outline. It only showed because a test's "emptied, and still something drawn" gave 86 pixels after and 0 before, which didn't fit. The outline now has a near plane of its own, and a test asserts it can be seen.
- **The bench's break row was wrong at first.** Same view, same seed: it took back the blocks the place row had just put there, and reported 2 chunks where the simulation said 14. The numbers looked good, which is why it nearly stayed. It now undoes the row first.
- **In a small window the panel eats the clicks** when there's no pointer lock. The input test found that, by a click that did nothing, at 480 × 360.
- **Headless Chrome refuses pointer lock**, so no test here has run a real one (§7).

## 5. What a click costs

`node experiments/edit-bench.mjs`: the page's own loop in headless Chrome, with real workers and message hops, 16 clicks a row, 4 workers, median / most. **Software GL in a 160 × 120 window**, to keep drawing out of the way, at load average about 30. From the click's event to the end of the frame that submits its flip:

| world, D = 20 | edit | cut | click to frame, ms | frames | chunks | KB | `setRoot` ms |
|---|---|---:|---|---|---|---|---|
| clay ball | place | 171 | 34 / 192 | 2 / 3 | 2 / 7 | 32 / 148 | 0.50 / 1.1 |
| | break | 169 | 51 / 72 | 3 / 4 | 6 / 6 | 148 / 148 | 0.50 / 0.60 |
| flat ground | place | 1,179 | 37 / 86 | 2 / 3 | 2 / 2 | 24 / 28 | 3.8 / 5.2 |
| | break | 1,165 | 101 / 118 | 6 / 7 | 14 / 14 | 145 / 145 | 3.6 / 4.8 |
| ball on ground | place | 1,216 | 37 / 38 | 2 / 2 | 2 / 2 | 24 / 24 | 3.8 / 4.2 |
| | break | 1,213 | 85 / 101 | 5 / 6 | 11 / 11 | 121 / 121 | 3.6 / 4.0 |

What I read from it:

- **The simulation was right about the shape.** Flat ground's break was 14 chunks and 6–7 frames there too ([edit-stream-log.md](edit-stream-log.md) §6). So hops and installs add little, at least here.
- **`setRoot` is 3.6–3.8 ms with a cut of about 1,200**, about half what the simulation measured at load 22. Still a real slice of a 16 ms frame, and still not an idle machine. The log step itself rounds to nothing, as §11.2 said it would.
- **These aren't your numbers.** Nothing here uploads to a real GPU, and the window is tiny. At 480 × 360 the same clicks took 1.3 s, all of it SwiftShader drawing.

**The machine wasn't idle.** While doing this I found headless test Chromes left running from earlier days, with no parent, using about 7 cores between them, and one of my own from today's crashed screenshot script. A script that dies never reaches `close()`. `launchChrome` now kills its browser when Node exits. If they've been there during earlier runs, they may be part of why these notes keep saying "load average about 20".

### Your GPU

Your `?editbench` on 2026-11-05: Apple GPU, 2560 × 1357, 4 workers, 16 clicks a row, median / most. The timers here tick in whole milliseconds and there's no GPU timer extension, so small times are rounded, and the frame's GPU cost isn't in it.

| world, D = 20 | edit | cut | click to frame, ms | frames | chunks | KB | `setRoot` ms |
|---|---|---:|---|---|---|---|---|
| clay ball | place | 171 | 29 / 42 | 2 / 3 | 2 / 7 | 33 / 144 | 1 / 1 |
| | break | 169 | 43 / 45 | 3 / 3 | 6 / 6 | 144 / 145 | 1 / 1 |
| flat ground | place | 1,179 | 31 / 45 | 2 / 3 | 2 / 2 | 32 / 32 | 3 / 3 |
| | break | 1,165 | 72 / 101 | 5 / 6 | 14 / 14 | 192 / 192 | 2 / 3 |
| ball on ground | place | 1,216 | 31 / 47 | 2 / 3 | 2 / 2 | 32 / 32 | 3 / 3 |
| | break | 1,213 | 73 / 74 | 5 / 5 | 11 / 11 | 160 / 160 | 3 / 3 |

What I read from it:

- **A place is 2 frames, about 30 ms**, everywhere. So is anything that only touches a chunk or two. That's inside §11.3's estimate of 1 to 3 frames.
- **A break on the ground is 5 to 6 frames, 72 to 101 ms**, above that estimate, because it waits for all 11 to 14 chunks. These are the only rows above 50 ms at the median.
- **The chunk counts are the simulation's**: 14 and 11 on a break, 2 on a place. So it was a fair guide to this, and step 5's estimates can lean on it.
- **Your GPU and software GL in a tiny window took about the same** on each row, 72 against 101 ms on the slow one. So the wait is jobs and the frames between them, not drawing, which is what the brick test goes after. That's a comparison across very different machines and loads, so it's a hint.
- **`setRoot` is 1 to 3 ms**, not step 3's 7. Whether your machine was idle I don't know, but this is small enough for now, so §6 of [edit-stream-log.md](edit-stream-log.md)'s question is answered: it doesn't need profiling yet.
- **The frame interval held at about 14.3 ms through every row**, even with 192 KB landing in one frame. That number is a smoothed average, so it could hide a single long frame, and the bench doesn't report the worst one.

**Still open: does a break feel slow?** The bench says how long, and only you can say whether that's too long. If it is, the brick test comes first in step 5.

## 6. Tests

[test/browser/edit.test.js](../test/browser/edit.test.js) drives `editSelftest()`:

- **Clicks through real workers**: mixed sizes and colours, some with no frame between them, on the clay ball, flat ground and the ball on ground, at D = 20. A worker is killed part way. Every frame is held to `invariants()` with `oneRoot` on, so with the eye still, no frame may draw anything out of date, and every root shown must be one the log held.
- **Then the same frame, byte for byte, raster only and ray only:** after undoing every step, as the world before any edit (same root id too); after redoing them all, as the edited world; and as a twin, a new store that replays the log, with workers given the ops once and none of the history.
- **Every comparison is shown to mean something**: `changed` counts the pixels the edits moved, 2,370 to 7,959 of 19,200, and it has to be above zero.
- **The trap from §5**: place red, break, place blue, in both paths, and again with an edit open elsewhere so that only the paint can rebuild the chunk. Taking the colour reads that blue with no frame having shown it, and two breaks with no frame between take two voxels.
- **Workers**: the one that's killed has to come back and stay, as the frames alone can't say so.
- **The main-thread fallback**, `?workers=0`, the same again on one world.
- **The empty world**: nothing drawn, an outline, the first block, near finite by its flip, emptied again, nothing drawn. **Misses**: at the sky and past reach, nothing happens. **Off clay**: refused, and the mode doesn't stick.
- **Real input through DevTools**: `B`, left, right, middle, wheel, `-` `=`, digits, `Z`, shift-`Z`, a held button repeating and stopping, `Esc`, and no break from a click in fly mode.
- **The lock's own path against a stand-in**, since headless Chrome refuses a real one: a click that only takes the mouse back, losing the lock, a refusal.

In [test/edit-core.test.js](../test/edit-core.test.js): `aimInAir` (never holds the eye, never leaves the world, 4,000 random cases), `boxEdges` (the count of edges against faces seen, 2,000 eyes; every end in front of the near plane; a quarter of a voxel surviving at 2²⁸), `createRepeat`, and the palette.

**The page's `invariants()` gained `oneRoot`**, which frameChecker already had, and nothing else about the streamer's rules changed, so the three copies of the path rule weren't touched.

**Mutants.** I broke the page, the pool, the worker and the streamer 29 ways. **28 are caught**, and the survivor is harmless, but getting there took three corrections to the tests or to how I was reading them:

| what happened | what it showed | what I did |
|---|---|---|
| `setRoot` gets no paint: survived | the page never reached the case where only paint can rebuild a chunk, because ids moved in every recolour it tried | a new case: red on screen, an edit open two chunks away, then a break and a blue place behind it, so that chunk's ids come out the same |
| a restarted worker gets no tails: caught once, then survived | the first catch was luck. The worker throws on its next tail and the slot dies, and the other worker draws everything right, so no frame can tell | the test now holds both workers alive at the end |
| my first mutant was "caught" because it was a syntax error | the page never booted, which proves nothing | a page that doesn't boot now counts as a broken mutant, and each catch prints its reason. I read them |

Worth knowing about the catches:

- **The survivor**, a left click in fly mode reaching `editStep`, changes nothing, because `updateAim` already answers null out of edit mode.
- **A held result installed early is caught by hanging**, not by `oneRoot`: the edit never finishes, and the run timed out at 15 minutes. So a page-level `oneRoot` violation of that kind has only been shown by the Node tests' version of it.
- **`R`, `[` and `]` have no mutant**, as clay has no seed for them to change (§3).

The mutation harness was a throwaway, not in the repo.

## 7. What hasn't been tested

- **Real pointer lock.** Headless Chrome refuses it, so only the stand-in has run. Safari's behaviour, which you use, is entirely untried.
- **The frame's GPU cost**: your bench has no timer extension, so only the frame interval is known, and whether anything swims hasn't been looked at. The bench itself runs without pointer lock.
- **Feel**: mouse speed (0.002 rad a pixel, half the drag's, a guess), the repeat rate, the outlines, whether a break feels slow.
- **A long session**: nothing here clicked for hours. The store and the pool's tails both only grow.
- **A trackpad**: the wheel adds up to 60 of delta a step, a guess, tested only with a wheel's 120.
- **Occlusion with edits**: it's off by default on clay. `?occlusion=queries` should work, as a new entry starts drawn, but no test has run it.

## 8. What's next

**Your answers (2026-11-05):**

- **A click in space:** the empty world stays the special case. You haven't thought of a second case where clicking in space works without an input guide, which is to say something showing you where the block would go. So on any other world a miss still does nothing, and placing in the air would need that guide designed first.
- **Two outlines:** fine for now.
- **The bench:** in §5.

**Still only you can answer:** how does it feel, in particular a break on flat ground? And does real pointer lock behave in your browser?

**§11.8 step 5** is terrain and the kit, with the brick test and far lods waiting for a pause, and the shelf rule for leaving a world. If a break feels slow, the brick test is where I'd start.
