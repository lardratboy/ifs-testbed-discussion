# Actors: the build log

*Step by step, what was built for [actors.md](actors.md) §9, and what changed between the sketch and the core. Newest at the bottom.*

## Step 1: `actor-core.js`, pure (2026-11-07)

[actor-core.js](../actor-core.js) is the sketch's motion, grid and hashes, promoted to a module. [test/actor-core.test.js](../test/actor-core.test.js) is the sketch's oracle, promoted with it. Nothing draws an actor yet, and no existing file changed.

### What's in it

| piece | what it does |
|---|---|
| `dagWorld(store, root, D)` | the world as an actor asks it: `solid(lo, hi)`, "is anything solid in this box of voxels?", and `room`, the largest aligned empty node around a box. Outside the world counts as solid. |
| `createActors(N)` | a population as arrays: `alive`, `size` (per actor, per axis), `pos`, `vel` (1/256 voxel), `epoch` / `until` (the wander goal), `old` (last tick's positions), `room` (a cache), and the clock `t` |
| `spawnNear(world, A, i, size, seed, centre, radius)` | actor i somewhere clear near a point, from a hash of (seed, i, try); the slot stays dead if there's nowhere |
| `tickFliers(world, A, params, opts)` | one tick for everyone: wander, leash, soft pushes, three sweeps |
| `advanceFliers(world, A, n, …)` | the fast forward: n ticks |
| `buildGrid`, `pushOf` | who's near whom, from last tick; with no grid, the brute force |
| `restHits(world, A, i)` | is actor i's box in something solid? |
| `boxHits`, `mix`, `FLIER`, `FR`, `ONE`, `MAX_D` | the probe, the hash, the default flier, fixed point, and D ≤ 22 |

### What changed on the way from the sketch

- **No global switches.** The sketch broke itself on purpose through a global `MUT`, and it turned the room cache and the contact test on and off the same way. The core has neither. **The test makes the mutants from the core's text instead.** Each mutant is one string replaced, written to a temporary file, imported, and run through the suite, which must throw. Each mutant's text must occur exactly once in actor-core.js, so a refactor that moves the code fails the test loudly rather than quietly retiring a mutant.
- **Each actor has its own box.** You chose specimens of R = 3 to 11 (Q2, Q3), so one size per population no longer holds. The pushes follow: two actors push apart when their boxes, each grown by `sep/2`, overlap. The grid's cells are a power of two no smaller than the widest reach, `maxSize + sep`, so a neighbour is still never more than one cell away.
- **The wander eases toward a goal.** The sketch kicked each velocity at random every tick, which would buzz on screen. Now each flier has a goal velocity from a hash, for 64 to 191 ticks (1 to 3 s), and closes 1/8 of the gap each tick, so it flies in curves (Q2's "smooth"). When a sweep cuts a move short, it bounces at half speed. If its goal was what drove it into the wall, it picks a new goal next tick. That's the actor's own state, decided from its own move, so order still can't matter.
- **The leash (Q8).** On each axis where an actor's centre is more than `radius` voxels from `leash.at`, it gets a pull of one unit a tick per `2^shift` of overshoot, up to `max`. The leash is a box, not a ball, so it stays integer. `leash.at` is the eye's last position, the same for every actor in a tick. Within the box there's no pull, only the wander.
- **Slots can be dead.** A slot that's dead doesn't tick, push or get pushed. That's how a spawn with nowhere to go ends, and it's how the viewer can change N without rebuilding the arrays.
- **A new world drops the rooms.** The population keeps the world object its rooms came from, and a tick handed a different world clears them first. After an edit, the page makes a new `dagWorld` for the log's root (the aim's rule, actors.md §8), and that's enough. The test's `stale` mutant keeps the first world's rooms, and the edit test catches it on the fourth tick: a block placed in a room.

### Traps

- **`store.child(FULL, o)` is `undefined`.** FULL has no children. The sketch's `boxHits` asked for them anyway whenever a FULL node straddled the box. It got `undefined`, which isn't EMPTY either, so the walk went on treating it as solid and the answer came out right by accident. The core answers FULL before asking.
- **At D = 22, twice a centre passes 2³¹.** The grid works in doubled centres (`2p + size·256`), so that an odd size still has an integer centre. `>>` on those wraps negative at the far edge of a D = 22 world, so the cell is a division. The grid test has a case there.
- **Cells past D = 17.** The grid's key is exact (the sketch's XOR key once doubled a push), and an exact key needs base³ < 2⁵³. So past D = 17 the cells grow to at least 2^(D−17) voxels. Bigger cells only hand `pushOf` more candidates to reject. The test holds it to the brute force at D = 20 and 22.
- **Two mutants were harmless until the test got faster fliers and smaller boxes:**
  - **`dest`** ("test only where the move ends") survived the first version of the suite. A flier at 1.5 voxels a tick never moves farther than its own box is wide (3 or more). The swept box is then exactly the union of where the box starts and where it ends, and the start was already clear. So for slow fliers the mutant is right, and it took a flight at 16 voxels a tick to catch it. The sketch caught it only through a walker's drop from the sky. A flier fast enough to keep up with the camera would hit it for real, so the fast flight stays in the suite.
  - **`cells`** (cells smaller than the reach) survived too. With the largest boxes (11, so a reach of 13), 2^shift rounds up to 16 either way. A case with boxes of 3 to 6 catches it.

### The test

About 25 s. Section by section:

| test | what it holds | time |
|---|---|---:|
| moves | on kit, caves, hills and clay with ground at D = 8: the probe against the dense grid on 3,000 random boxes in and out of the world. 80 fliers for 200 ticks, every move replayed: the swept box was clear, a short move would have hit with 1/256 more, the box at rest is clear, and every room is an aligned empty cube holding its actor. Then a fast flight, and the same bytes five ways: in order, shuffled every tick, rooms off, the dense grid as the probe, and the brute force's pushes | 2.6 s |
| grid | pushes = brute force: 1,500 crowded actors at D = 8 (two size ranges), 800 at D = 20 across the middle planes, 800 at D = 22, and 400 at D = 22's far edge, with dead slots | 0.1 s |
| edits | clay and ground: every 4 ticks, up to six blocks of side 2 or 4 where actors are heading, never over one. Each batch is a new world, and the dense twin is filled by hand. The same checks as moves, with rooms on and off giving the same bytes | 9 s |
| spawn | clear, within reach, and dead when the only place is underground | 0.02 s |
| leash | 100 fliers spawned 500 voxels from a point in an empty D = 10 world come within reach in 900 ticks (≥ 95). Unleashed, at most 5 do | 0.3 s |
| fast forward | `advanceFliers(150)` gives the bytes of 150 ticks | 0.06 s |
| mutants | 13, each caught | 11 s |

The mutants, and what caught each one:

| mutant | caught by |
|---|---|
| hi: cover one voxel too many | kit: stopped short |
| top: the bisection keeps the hit | kit: moved through rock |
| contact: assume two clear | kit: moved through rock |
| dest: test only where it ends | caves, fast flight: moved through rock |
| order: read this tick's positions | kit: shuffled changed the bytes |
| room: ignore z | kit: a room doesn't hold its actor |
| straddle: never on x | kit: a room doesn't hold its actor |
| stale: keep the first world's rooms | edits: a room isn't empty |
| edge: one voxel past the world | kit: the probe disagrees with the dense grid |
| grid: own cell only | kit: the brute force's pushes changed the bytes |
| cells: smaller than the reach | grid: push ≠ brute force |
| spawn: in rock | kit: moved through rock at t = 0 |
| leash: pushes away | leash: none came |

### Not done, and open

- **What the core costs, roughly.** I timed it once, with a throwaway script that isn't committed. On one thread of the M2 Max: fliers with boxes of 3 to 11, leashed (radius 96) to a point in the air, 300 ticks after 60 to settle:

  | world | N = 100, rooms on | rooms off | µs an actor | probes an actor | N = 1,000, rooms on |
  |---|---:|---:|---:|---:|---:|
  | kit D=14 | 0.37 ms | 0.62 ms | 3.7 | 0.62 | 4.3 ms |
  | caves D=12 | 0.17 ms | 0.36 ms | 1.7 | 0.21 | 2.1 ms |
  | clay+ground D=20 | 0.52 ms | 1.08 ms | 5.2 | 0.66 | 6.6 ms |

  That's below the sketch's 6–10 µs with rooms (actors.md §5). The easing wander leaves rooms less often than the sketch's random kicks did, so a flier asks the world less than once a tick. **The worst case I found** was the leash point inside the clay ball, which had every flier pressed against rock: 16 µs an actor and 2.5 probes, with rooms no help (1.6 ms for 100). Either way, Q8's hundred fliers are well under a millisecond on the main thread when they're in the open.
- **A block placed over an actor.** An edit can put rock where an actor's box is (`restHits` says so). Then every sweep hits, and it can't move again. My suggestion is that edit mode refuse such a block, as it refuses one that would enclose the eye (`enclosesEye`). The other way is to respawn the actor nearby. The test places no block over an actor, and says so.
- **The sizes come in voxels, not from a specimen yet.** Step 3 (bodies) turns a specimen's occupancy into its box, padded into a 16³ node for `transform`. R = 3 and 4 still need a check against specimen-core (actors.md §10, Q2).
