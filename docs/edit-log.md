# The edit core: a click, with nothing on screen yet (2026-11-05)

Step 2 of [realtimecsg.md §11.8](realtimecsg.md#118-the-order): `place`, `pick`, the colour table and its log, promoted from the sketch and held to dense oracles. Nothing in the viewer changes: you can't click anything until step 4.

It also ran the test §11.8 asked for, whether a coarse job's float64 counts can hide a real change. **They could, so I fixed that (§2).** It's the one change here to code that was already running.

## 1. What's here

[edit-core.js](../edit-core.js), pure, importing only `dag-core.js`:

| | what it does |
|---|---|
| `place(store, root, D, level, X, Y, Z, id)` | puts `solid(level)` or `EMPTY` at one cell: D − level interns, nothing allocated |
| `pick(store, root, D, eye, dir, { tMax })` | the first voxel the ray enters, and the face it came in by |
| `breakTarget`, `placeTarget`, `boxOf`, `enclosesEye` | which block a hit means |
| `aimAt(store, root, D, eye, dir, level)` | all of the above at once, with the reach and the refusal, so the outline and the click can't disagree |
| `createBlockTable`, `editedField(base, table)` | whose colour a voxel is: the latest block covering it, or else the world's field |
| `createEditLog(base)`, `replay` | every op in order, undo and redo, and the deltas a worker's table takes |

And one new function in `dag-core.js`, `isFull`, which §2 explains.

## 2. Float64 counts did hide a change

[realtimecsg.md §11.4](realtimecsg.md#114-flat-and-empty-worlds-why-expanding-isnt-needed) said a single voxel vanishes from a count above 2⁵³, and that "by my reading that's harmless". I hadn't run it. Here's what happens when you do.

A chunk at lod 12 holds 8¹⁸ = 2⁵⁴ voxels, so a chunk with one voxel missing has a count of 2⁵⁴ − 1, which rounds to 2⁵⁴. Three places asked "is this node completely full?" by comparing that count:

| where | used for | blind from |
|---|---|---|
| `createJobRunner`'s `full` | the buried-chunk shortcut | lod 12 |
| `pageJob` | the full-page shortcut | lod 12 |
| `expandChunk`'s `coarseFull` | whether a boundary cell joins the seam tail | lod 17 |

A solid D = 28 world with one voxel missing, just across the chunk's +x face, gave this:

| lod | the runner | `expandChunk` | |
|---:|---:|---:|---|
| 11 | 4 records | 4 records | agree |
| 12–16 | **0 (buried)** | **4 records** | the shortcut hid the 4 tail records |
| 17–20 | 0 (buried) | 0 | agree, but `coarseFull` is blind too: scale says 4 |

So the rule "a chunk job is `expandChunk`, plus a shortcut that changes nothing" was false from lod 12 up. `fullPage` had a worse version of it: it fills a page's grid with one brick's node, and with the hole in that brick it claimed all 512 were the holed one. Its bits were all set anyway, so by my reading that one wouldn't have changed a pixel.

**Was it visible? I don't think so, but I fixed it rather than argue the point.** The tail exists for cells next to a coarser cell that a rule might drop, and a coarser cell one voxel short of full isn't dropped: it sorts just under its full neighbours, ahead of anything emptier, and the brick's keep count still rounds up to include it. So the missing records should never have been needed. I reasoned that through and didn't construct a frame to check it. Nor could today's menu reach it easily. At D = 20, lod 12 has 4 chunks a side, and half-solid flat ground has none whose six neighbours are all full.

But edit mode would have been exactly where the rule went quiet, and "a job equals `expandChunk`" is the invariant every later shortcut is held to.

**The fix is exact and cheap, because hash-consing gives you the answer for free.** The solid node of a level has eight identical children, each the solid node below it, and nothing else has. So [`isFull`](../dag-core.js) keeps the count as a first filter (it turns nearly everything away), and above level 17, where counts stop being exact, it walks down those identical children to level 17. A read-only `storeView` can do this, where it couldn't call `solid()`.

```js
if (counts.of(id) !== POW8[level]) return false;
for (let k = level; k > COUNT_EXACT_LEVEL; k--){
  const c = store.child(id, 0);
  for (let o = 1; o < 8; o++) if (store.child(id, o) !== c) return false;
  id = c;
}
```

- **Below level 18, chunks below lod 12, it's the count test** at the count test's price, so no output could change.
- **At and above it, only nearly-full nodes get the walk**, and a real solid chunk at lod 20 takes 382 ns against 2 ns. A job runs that test 7 times against the 20 ms a walked job takes.
- **A holed chunk now costs a walk**, about 21–24 ms at lods 12 and 16 and 25 ms at lod 20, instead of nothing. It's what a job is, and only chunks touching a hole pay. The extra at lod 20 may be `coarseFull`'s walk on boundary cells, or may be noise at load average 22; I didn't separate them.

**What's still blind, on purpose.** The per-brick rule reads counts past 2⁵³ too. There it can only make two cells that differ by less than 2⁻⁵³ of a cell tie, and ties are broken deterministically from the node, so a brick's cells are still a function of its node (CLAUDE.md's lod-rule rule). The tests hold a hole and a voxel on open ground to the plain ground's records at lods 11 to 20.

Mean colour shouldn't be affected either: it divides by a count, and a rounding of 1 in 2⁵³ can't move a 6-bit channel. That one's arithmetic, not a test.

## 3. What changed on the way out of the sketch

- **`pick` had never seen an exact tie.** The sketch added `1e-4` to every direction it cast, which hid three things. A zero component made `(X − o) * 1/0`, a NaN at the boundary; a crosshair looking straight down an axis is a real case. Rays through exact edges and corners were coin flips, because a stored inverse rounds twice. And `tin <= tout` counted a ray touching a voxel at a single point as a hit.

  So there's now a stated rule: **a voxel is hit only if the ray spends a positive length inside it**, and voxels are half-open, `[x, x + 1)`. Positive-length pieces of a line in disjoint boxes are disjoint, so there's always exactly one answer, and an oracle can state it without knowing the walk's order. `pick` divides instead of keeping `1/d`: division is correctly rounded, so equal rationals are equal floats and a tie is really a tie. The cost doesn't show.

- **`place` no longer recurses or allocates.** It walks down once and interns on the way up with one buffer. It also throws on a cell outside the world, including a fractional one, which is the one real bug this round's tests found in the new code.

- **Targets are in the core.** A hit on the world's own wall has no block past it. The eye can be inside what it's placing. These are decisions, so they're here rather than in the page. A voxel past the face is empty *unless the ray entered through an exact edge*, where it came through a diagonal neighbour instead. That's the one way a click can change nothing, and the log handles it.

## 4. The log, and three things I decided

**An op is five int32 words**: level, X, Y, Z, colour (or `BREAK`). `replay` gets the root back from them, in any store, so the log really holds everything. Step 9 can write those words to a file as they are.

**Breaks aren't in the colour table.** A voxel is solid after a break only if a later place filled it, and that place is the later op, so the table can answer for every solid voxel without them. They stay in the log so it can replay.

**A count isn't enough to keep a worker's table right, which is what the epoch is for.** Undo, then a different place, leaves the same count with a different op on the end. A worker comparing counts would keep the old colour on one block, forever, and nothing would look wrong anywhere else. Every undo starts a new epoch, and a table seeing one rebuilds. Redo appends what was there, so it doesn't need one. A delta that doesn't start where the table stopped throws, for the same reason.

**The table rebuilds on undo rather than undoing in place.** An entry overwrites the one before it, so undoing needs a history per cell. A rebuild of 100,000 ops takes about 7 ms in a worker, and undo is rare, so I went with the simple thing.

**You confirmed these three on 2026-11-05:**

1. **A click that changes no voxel isn't an op.** It has nothing to undo, and it keeps the redo steps. The consequence is that **a block placed entirely over solid can't recolour it.** A click can only get there on an exact-edge ray, since the voxel past the face is otherwise empty. You'd thought about a paint tool and decided not to invest in one for now, since the colouring options are good enough, so nothing anticipates it.
2. **The eye check uses the block's closed box**, so an eye exactly on a face is refused too. Otherwise the near plane would cut the new block. It says nothing about nearly touching, which is `clearance`'s job.
3. **You can break the voxel you're inside**, but not place from there, since no face was crossed. Flying through clay and pressing break digs you out.

## 5. What it costs

`node experiments/edit-cost.mjs`, M2 Max at load average about 18, 3,000 clicks of each kind on the page's own worlds:

| world, D = 20 | block side | aim µs, median / p99 | edit µs, median / p99 | new nodes a click | changed nothing |
|---|---:|---|---|---:|---:|
| clay ball | 1 | 6.0 / 21 | 3.6 / 17 | 18 | 0 of 3,000 |
| | 8 | 9.3 / 31 | 3.1 / 14 | 17 | 0 of 1,335 |
| clay block | 1 | 5.8 / 15 | 3.3 / 10 | 18 | 0 of 3,000 |
| | 8 | 9.6 / 24 | 2.8 / 9.1 | 16 | 0 of 2,052 |
| ball on ground | 1 | 6.0 / 15 | 3.5 / 9.8 | 19 | 0 of 3,000 |
| | 8 | 16 / 36 | 3.2 / 8.6 | 15 | 0 of 3,000 |
| flat ground | 1 | 13 / 23 | 3.4 / 6.0 | 19 | 0 of 3,000 |
| | 8 | 14 / 24 | 2.9 / 6.3 | 16 | 0 of 3,000 |

That's §11.2's "about 10 µs a click" on the real code, or up to about 20 on the ground, so an aim every frame costs nothing you'd notice. Aiming at flat ground or with a side-8 block is about twice as slow as a single voxel on the lump. I didn't look into why.

The colour table, with the clay field as the base:

| ops | block sizes in use | ns a lookup, block hit | ns a lookup, falling to the field | rebuild ms | table MB | whole log, MB |
|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 1 | 18 | 54 | 0.18 | 0.09 | 0.02 |
| 10,000 | 1 | 28 | 58 | 1.2 | 0.75 | 0.19 |
| 100,000 | 1 | 28 | 61 | 7.2 | 6.0 | 1.9 |
| 100,000 | 7 | 144 | 157 | 6.6 | 6.0 | 1.9 |

**Using all seven sizes makes a block hit about five times slower**, from one probe to seven, since the latest op across sizes needs them all asked. That's a cost of having used all seven, not of having many blocks. I haven't timed a job with all seven sizes in the table.

## 6. Tests

[test/edit-core.test.js](../test/edit-core.test.js), 37 tests, about 6 s:

- **`place` against a dense replay**: after each of 400 mixed-size ops, the root must be the very id `fromDense` gives the same bytes. Equal sets are equal ids, so a wrong node anywhere fails, not just at a sampled point. Then again at D = 28, by hand, with a Map of voxels.
- **`pick` against a brute force over every voxel**, which computes each voxel's interval and takes the earliest, so it knows nothing of front-to-back order. On 12,000 integer rays, full of edge and corner ties, it works in exact fractions, so no rounding can make or break a tie. At D = 28 too.
- **The log against a dense twin**, occupancy and colour together, through 600 places, breaks, undos and redos. The root, the count, `replay` and every solid voxel's colour are checked.
- **A block broken and placed in another colour**: the root's id comes back while the colour doesn't, which is §5's trap, here in its plainest form. Step 3 takes it from here.
- **A table falling behind**, synced at random against 3,000 ops, held to a backward scan, with the undo-then-different-place trap in it.
- **Every word through a real `expandChunk`** at lod 0 and 1, with blocks of mixed sizes over a field, against the twin's own mean.
- **Counts:** `isFull` against BigInt counts on near-solid and sparse nodes at every level. And scale as the oracle: **a solid world with a hole at the same relative place must give the same bytes at every lod from 8 to 20**, through both the runner and `expandChunk`. That covers four places for a one-voxel hole, a cell-sized hole, which must show at every lod, and a page over a holed chunk. Chunks not touching a hole must still take the shortcut, or the fix would have quietly switched it off.

**Mutants:** I broke the code 26 ways and ran the file. 24 failed it, one of them by hanging. That included every count test restored (each one on its own), the sketch's `tin <= tout`, the order not being front to back, a stale buffer through an empty path, undo keeping its epoch, and a table that doesn't grow. The other two passed, and both had a good reason: `place`'s early return is only an optimisation, and one was a redundant `seen = 0`, which I removed.

The sketch stays as it is: its numbers are §10's and §11's, and nothing imports it.

## 7. What's next

**§11.8 step 3** is done: [edit-stream-log.md](edit-stream-log.md). The log's steps now return what `setRoot` needs instead of a boolean.

**Next is step 4. Left for it, on purpose:** what a click does when `pick` misses. §11.4 suggested a grid plane in an empty world, and a block at reach distance in the air. Your lump gives you something to click, so this only matters when you empty the lump setting, and it's a question of feel. *Decided for now in [edit-mode-log.md](edit-mode-log.md) §3.*
