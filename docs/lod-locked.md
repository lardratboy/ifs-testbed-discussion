# The locked lod

Asked for on 2026-11-20:

> let's add a new lod rule `locked` this is a way to force the lod to a specific lod everywhere in the viewer, I would like it to be a slider not a drop down

The stream viewer's "lod rule" menu has a fourth entry, **locked (one lod everywhere)**. Choosing it shows a slider, **locked at lod**, from 0 to the world's top lod (D − 6: 3 for a D = 9 world, 14 for D = 20; in a universe the largest of its worlds'). Every chunk on screen is then drawn at that lod, near or far. The link holds it as `?rule=locked&lock=<lod>`; a link with `rule=locked` and no `lock` opens at 2.

## What it is

The other three entries (shadow, any, adaptive) are rules for **cells**: inside a coarse chunk, which cells are drawn (chunk-core's `lodRule`, docs/lodacne.md). Which **lod** a chunk is drawn at is the streamer's cut (stream-core §1, `selectChunks`): a chunk is split while the eye is nearer than `detail` chunk sides, so lods grow with distance, a clipmap. "Force the lod everywhere" is a different cut, not a different cell rule, so `locked` is two things:

- **the cut**: stream-core's `lock` option. With `lock` = L a chunk is split while its lod is above L, wherever it is, and never below it (`splitsAt`), so every leaf is at lod min(L, top). Distance, `detail` and `minLod` don't enter. Splits still go nearest first and **max chunks** still caps them, so a lock finer than the cap can hold leaves the far chunks coarser: the HUD's cut line says "locked at L" and "capped N" then, and raising max chunks fills them in. A universe locks every world's tree the same way (`selectForest`).
- **the cells**: shadow's, the viewer's default rule (lod 0 is every voxel, as always).

Because the cells are shadow's, every chunk already made stays right when you go between shadow and locked or move the slider: the page only hands the streamer the new lock (`setOptions`), nothing is reloaded or flushed, and the chunks of the old lods keep drawing until the new lod's arrive (the cover's fallback, §2). Going to `any` or `adaptive` changes the cells, so it reloads the world, as before.

## Measured on the way

Lock 0 on a D = 9 sphere is every surface chunk at lod 0: in the simulated flight (the test's job costs) it hadn't filled in 1.5 s after the lock moved, so the test gives it 6 s, and lods 1 to 3 fill in within their 1.5 s. On a big world lod 0 everywhere is far more chunks than max chunks (a D = 12 world has 64³ chunk positions at lod 0), so it shows as "capped" with the far ground coarser. That's the cap working, not a bug.

## Tests

- `test/stream-core.test.js`: the cut against the brute force with its split rule replaced by "above the lock", on the cut test's worlds and eyes at locks 0, 1, 3, the top and past it (detail and minLod don't change it); a cap never passed, with some leaves at the lock and the rest coarser; a universe's identity instance the plain cut key for key, and every tree of the five-instance forest at the lock. `frameChecker` holds every frame of a locked cut (`checkLocked`: every leaf at min(lock, its tree's top), coarser only where its tree was capped), and a simulated flight moves the lock 2 → 0 → 3 → 1 under it: no flush (one revision), every invariant, converged at each lock. Then **4 mutants** of stream-core.js (`LOCK_MUTANTS`: the lock ignored, one lod finer, still by distance, the forest unlocked).
- The page's `invariants()` holds the same rule on every frame a selftest checks.
- `test/browser/stream.test.js` drives the real menu and slider on a D = 9 sphere: shadow to locked with no reload, converged at 2 with every leaf there, the slider to 0, 3 and 1 live (the link following, the same revision), `any` reloading and hiding the slider, and a link with `rule=locked&lock=1` opening locked. Then **6 page mutants** (`LOCK_PAGE_MUTANTS`: the lock never reaching the cut, the slider moving nothing, locked reloading, the slider never shown, its top fixed at 14, the link forgetting the lock).
