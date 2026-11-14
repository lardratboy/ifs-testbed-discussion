# The dungeon: the build log (2026-11-14)

Asked for 2026-11-14: "a new demo world to explore … a sprawling dungeon generator, multiple floors, the rooms should be all connected; fine to use the wave collapse algorithm." No plan round first: this log says what was decided along the way, and §8 asks what to change.

Code: [../dungeon-core.js](../dungeon-core.js) (every decision), `'dungeon'` in [../colours.js](../colours.js), world `dungeon:<seed>` in [../stream-viewer.html](../stream-viewer.html) (`?dungeon=D,floors`). Tests: [../test/dungeon-core.test.js](../test/dungeon-core.test.js), plus a step in `streamSelftest` (pinned in `test/browser/stream.test.js`) and a case in `fileSelftest` (`test/browser/file.test.js`).

## 1. What the world is

A slab of floors, each a grid of **cells 16 voxels a side**, one storey a cell high: N × N cells a floor with N = 2^(D − 4) (64 × 64 at D = 10), 1 to 12 floors stacked from y = 0, air above. Each cell is one of a few hundred **tiles**, and a tile is a 16³ block, so one level-4 node of the DAG. That's where a dungeon is cheap: every cell holding the same tile is the same node.

The tiles:

- **rock**, solid;
- **corridors**, any non-empty set of four arms, 4 voxels wide and 8 tall, cobbled;
- **rooms**, each side closed (a wall 2 thick), a door (a doorway 4 wide and 8 tall in the wall, with a floor threshold) or wide (no wall: the room goes on into the next cell). A room may be **dressed**: torches on its walls, or, in the middle of a big room, a pillar, a basin of water (lava on the bottom floor), or a brazier;
- **halls**, rooms two floors tall: the lower cell is open above, and the upper cell has no floor but a **gallery** 4 wide along its walls, so the upper floor's doors open onto it;
- **stairs**, a pair of cells one above the other. The stair climbs one voxel per voxel across the cell, 16 in all, so its top step is the floor above. It has 8 of headroom, and the upper cell's floor is cut away over it.

The top floor has no roof. Its corridors are trenches and its stairs open to the sky, and the rock over the whole slab is turf, so from above the top floor reads as a maze on a lawn. Lower floors are lit by nothing: the colour is all there is (torches are orange voxels, not lights).

| D | floors | cells | rooms | halls | stairs | pieces | tunnels | loops | collapse ms | join ms | DAG ms | nodes | tiles | voxels |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 8 | 4 | 1,024 | 24 | 4 | 3 | 33 | 29 | 9 | 25 | 2 | 27 | 512 | 169 | 3,013,540 |
| 9 | 4 | 4,096 | 100 | 16 | 9 | 98 | 94 | 27 | 52 | 5 | 29 | 1,059 | 299 | 11,610,040 |
| **10** | **4** | 16,384 | 393 | 53 | 30 | 279 | 275 | 70 | 118 | 12 | 12 | **2,873** | 372 | 46,548,210 |
| 10 | 8 | 32,768 | 799 | 119 | 70 | 565 | 557 | 170 | 150 | 15 | 13 | 5,145 | 395 | 93,093,932 |
| 11 | 4 | 65,536 | 1,589 | 225 | 123 | 1,047 | 1,043 | 281 | 299 | 22 | 15 | 9,934 | 415 | 185,764,406 |
| 12 | 4 | 262,144 | 6,268 | 808 | 492 | 3,718 | 3,714 | 961 | 1,251 | 85 | 28 | 37,700 | 427 | 738,411,812 |
| 12 | 8 | 524,288 | 12,830 | 1,910 | 1,148 | 7,727 | 7,719 | 1,988 | 2,937 | 173 | 51 | 72,671 | 427 | 1,485,882,688 |

Seed 1, Node on the M2 Max (`rooms` counts a hall's two floors as two). The default is **D = 10 with 4 floors**: about 170 ms from nothing to a DAG of 2,873 nodes. "Pieces" are what the collapse left unjoined, summed over floors, and "tunnels" the corridors carved to join them (one fewer a floor, a spanning tree). Nodes grow with the cells, not the tiles: hardly any 2 × 2 × 2 block of cells repeats, so above level 4 the DAG is about one node per eight cells. 1.5 billion voxels in 72,671 nodes is still about 20,000 voxels a node.

## 2. Wave function collapse, on sockets

Each tile names its six faces with a **socket**. The sides are 0 closed, 1 narrow (a door or a corridor's end), 2 wide, 3 a stair's mouth. Down and up are 0 closed, 1 a hall, 2 + d a stair climbing away from side d. Two neighbours must agree on the face they share. Sides agree when they're equal, except that a stair's mouth (3) meets a narrow face (1) only, so no stair opens into another. Up and down agree when they're equal. With 81 room tiles × 4 hall variants, 15 corridors, rock and 8 stair cells, that is **348 tiles**, a bitset of 11 words a cell.

The collapse is textbook WFC with one economy. Propagation doesn't intersect tile against tile. For each face it asks which sockets the cell still allows, a mask of at most six bits, and keeps the neighbour's tiles whose facing side is compatible with one of them. `SIDE_MASK[side][mask]` is that set, precomputed for every mask. Then the cell with the fewest tiles left is collapsed (ties broken by a hash of the cell), its tile picked by weight, and it propagates again.

**Everything is integers.** The order is (count, hash), the weights are integers below 2^53, and the pick is a hash scaled by their sum. No `Math.log` entropy: a transcendental may differ in its last bit between engines, which would change the collapse order, so Safari would build a different dungeon from Node's pins for the same seed. The golden tables in the test hold it.

**It never contradicts, and that's by construction.** A free cell may be a room with any of 0, 1 or 2 on any side, so whatever its four neighbours say, some room fits. Halls and stairs come only from seeds, which are placed in matched pairs. And a stair is never placed where another's mouth lands. So propagation can't empty a cell. It throws if it ever does, and the test runs 183 worlds (D = 8 and 9, 1 to 6 floors, 24 and 6 seeds, and three D = 10 worlds of 6 floors).

A consequence worth knowing: because the room tiles are a full product over the sides, a constraint on one side never narrows another side's options. So propagation never goes further than one neighbour, and the collapse is mostly the weights' doing. The look comes from three weights:

- **Rock is the commonest tile**, 60 against a few each for corridors, when nothing constrains a cell.
- **Corridors prefer straight runs** (24) to turns (7), junctions (4) and dead ends and crossings (2), so corridors run on until they hit something.
- **Rooms rarely start from nothing.** Once one has, each side goes on wide as often as it closes (45 : 45, a door 10), so free rooms grow as irregular blobs.

**The seeds are what make it a dungeon.** Before the collapse, each floor gets rectangular rooms (2 to 5 cells a side, a cell apart, one per 48 cells). A fifth of them are halls on two floors. Every pair of floors also gets stairs, one per 400 cells and at least one. A seed only narrows a cell's set: a room's inside faces must be wide and its edge faces closed or a door, and the collapse picks which (a door one time in five). The rectangles give the plan its rooms, and the collapse gives everything between them.

## 3. All connected

The collapse leaves pieces: rooms, and corridor networks that touch nothing (279 pieces on four floors at D = 10). The join is per floor:

1. **Pieces** are cells joined by open faces (stairs included, through their mouths).
2. **One wave from every piece at once** grows breadth-first through rock only. Stairs neither grow nor are crossed, so a carved corridor never cuts into one.
3. **Where two pieces' waves meet** is a candidate tunnel, costing the two distances plus one. Two pieces side by side meet at cost 1, which carves a door straight through the wall between them.
4. **Kruskal's tree** over the cheapest meeting of each pair is carved: the wave's parents back to each piece, rock turned to corridor, closed faces opened to narrow. Then **loops**: a candidate of cost ≤ 4 not in the tree is carved three times in ten, so the dungeon isn't a tree.

After that each floor is one piece. Every stair's mouth faces a cell that isn't a stair, so the stair is on its floor's piece, and every pair of floors has a stair. So the whole dungeon is one piece. Connecting only opens: it turns closed faces narrow and rock into corridor, never anything else, so the tiling stays valid (the test holds both).

## 4. The tests (test/dungeon-core.test.js, ~7 s)

| test | what it holds |
|---|---|
| promises | **the collapse is a tiling** (every shared face agrees, the edge, the top and the bottom closed), **every seed kept**, **connecting only opens** and stays a tiling; **every tile's faces are its sockets** (a closed side has no air in its voxel layer, an open one has some); **the DAG is the voxels** (walked back into a dense grid with Morton octants alone and compared voxel for voxel); **the walk** (below); lava only on the bottom floor's basins; a cut or damaged table refused. Four worlds, D = 8 and 9 |
| many seeds | 183 plans with no contradiction and no floor left unjoined |
| golden tables | FNV hashes of two worlds' tables (D = 8 with 3 floors, D = 10 with 4): the same dungeon in every run and engine |
| colour | `colourOf` from the descriptor and table answers everywhere |
| mutants | 14 one-string changes to dungeon-core.js, each must fail the suite |

**The walk** is the claim that was asked for: rooms all connected, on foot. It uses a walker 4 voxels tall that steps up or down at most one voxel and stands on floor, cobbles, steps, a gallery, a basin's rim or its water. Every place it can stand must be reachable from every other, and every cell that isn't rock must have somewhere to stand on that walk. The exception is the middle of a hall's upper floor, which is the hall's air. It also holds that the dungeon is closed: no air in its outer walls or its bottom layer. It's dense, so D ≤ 9.

**What it caught, before any mutant:** a doorway's threshold was wall material, so the walker couldn't stand in a doorway and every room was its own island. The geometry was right, but the material was wrong (and the colour with it). Doorways have a floor threshold now. And the hall test needed the exception above: the walk found that the middle of a hall's upper floor has nowhere to stand, which is right.

**The mutants** each break a promise from a different side: one face of a carved pair left shut; the tree's tunnels not carved; the +x edge left open; a stair two voxels a step; no gallery; doors 3 tall; corridors 3 tall; the weighted pick always taking the last tile (only the golden table sees that one); the DAG missing its top floor; lava a floor up; the table's check off by one; a seeded room's inside allowed a door; stairs with 2 of headroom; basins with walls 2 high. All 14 are caught. A torch at the wall's foot wasn't (a walker goes round it), so it isn't a mutant.

## 5. In the viewer

World menu, "built (wave function collapse)": **dungeon: floors of rooms, halls and stairs** (`dungeon:<seed>`). It has a depth (D = 8 to 12), a floor count (1 to 12, at most what the depth holds) and the seed control (`[` `]` `R`, as the kit's), and its line says what was built (rooms, halls, stairs, tunnels, loops, ms, nodes). A change of floors or seed keeps the eye, and a new depth resets it. It opens over the top floor's room nearest the middle, looking across it. The link is `?world=dungeon:1&dungeon=10,4`.

- **Built on the main thread**, like clay: the plan and the DAG in ~170 ms at the default (2.6 s at D = 12 with 8 floors, with the toast frozen meanwhile; §8 Q2). It leaves a real store, so **both edit tools** work, as on clay: blocks (`B`, left breaks a wall) and worlds from the shelf (`Tab`). It takes no poses (no `createClasses`), as clay doesn't.
- **The colour is the descriptor and the plan's table**, one int32 tile code a cell (the tile and its dressing), so a chunk worker never runs the collapse. A world file keeps the table in a `TBLE` section, as the scatter's does, and `planFromTable` checks every code before drawing from it (a file is outside input). Stone by material and floor: sandstone at the top through grey to dark red-grey at the bottom, flagstones 4 voxels with joints, walls in courses of bricks, moss and turf on the top floor.
- **Occlusion queries by default**, as in the caves and the kit. Inside, floors and walls hide most of the dungeon: the hall shot below skipped 78 chunks of 2.4M cubes. **Not benched** (§8 Q4).

Pictures (`node test/browser/stream-shots.mjs docs/images dungeon`): [the opening view](images/stream-dungeon-opening.png), [the top floor from high up](images/stream-dungeon-above.png), [a hall on the ground floor](images/stream-dungeon-hall.png) (its gallery is the orange band, its basin lava), [a stair's foot](images/stream-dungeon-stair.png).

## 6. Browser tests

- `streamSelftest` step 9: the page's D = 9, 3-floor dungeon against Node's `buildDungeon` (**1,015 nodes, 8,632,838 voxels**, 71 rooms, 6 stairs), its controls and link, both tools, colour words, then 4 floors through the real control with the eye kept (1,059 nodes, 11,610,040 voxels), then seed 2 through `setSeed` (1,062 nodes, 11,713,168 voxels), then the block tool from the opening view: one voxel broken out, flipped in, and undone to the root before. A change to the tiles, the weights, the seeds or the join moves these: regenerate them from `buildDungeon`.
- `fileSelftest`: the same D = 9 dungeon through a world file. It must come back with Node's counts and draw its original's frame byte for byte, raster only and ray only, its table and all. The shelf file is `worlds-8.vdag` now.

## 7. What it doesn't do

- **No lights.** Torches and braziers are orange voxels. Below the top floor, what you see is the colour field, which is bright everywhere.
- **No doors that close**, no traps, no monsters (actors work: `?actors=N`, fliers leashed to the eye).
- **Free rooms are blobs.** A room the collapse made is any shape of cells, so its corners can be odd: an L's inner corner is a 2 × 2 notch.
- **Rooms are as tall as a floor** (14), and every floor is the same height.

## 8. Questions

1. **The mix.** Rock 60, straight corridors 24, room blobs and seeded rectangles one per 48 cells: does it feel like a dungeon, or too much corridor? The weights are three lines at the top of the collapse.

[BPT: there is good variety, I think there is too much corridor ]

2. **Workers.** D = 12 with 8 floors holds the main thread for ~3 s. The plan could run in a worker (the DAG build is 50 ms), keeping a real store on this side by importing the keys, as the kit does. Worth it, or is D = 10 the dungeon's size?

[BPT: I don't think we need to optimize this yet, as it's more or less just a flexibility test ]

3. **Lighting.** The cheapest real thing would be torch light baked into the colour (a falloff from each torch, in the field). SSAO (`Y`) already helps inside. Want either?

[BPT: no lights yet, I have been researching deferred rendering which we may add so hold off on lighting until we discuss ]

4. **A bench.** ~~Occlusion is on by default untested.~~ Answered 2026-11-14 (§9): queries cut the default path's frame to a quarter.
5. **More tiles.** Tall rooms (a floor and a half), bridges over halls, pits down a floor, water channels, secret doors (a door the walk counts but the eye doesn't see), a spiral stair. Each is a few tiles with sockets, and the walk test holds it.

[BPT: yes more variety is good, I like your suggestions ]

6. **An entrance.** The top floor is roofless today, so it is its own entrance. A dungeon under a hill, entered by one stair from the surface, would be more of a dungeon but less of a view from above.

[BPT: I like the open roof on the top floor ]

## 9. The bench (2026-11-14)

Your `?bench` of seed 1, D = 10 with 4 floors, from standing height on the ground floor (eye 428, 5, 482, yaw −3.04, pitch 0.431), at 2560 × 1319, wall clock (no timer extension, as in Safari's earlier benches). The cut is 241 leaves, nearly all lod 0.

| row | ms | cubes drawn | note |
|---|---|---|---|
| raster only | 6.50 | 2.13M | 68 draws |
| raster, occlusion queries | **1.66** | 359K | 57 chunks skipped (1.77M cubes); 7.23 without, timed the same way |
| raster, depth readback | 3.13 | 567K | 18 skipped |
| density | 1.45 | 448K | 208 traced, ray pass on 0% of pixels |
| density, occlusion queries | **1.18** | 201K | the best row; 8 more skipped |
| density, depth readback | 2.62 | 321K | |
| density, misses discarded (old pass) | 1.99 | | |
| density, full-screen ray pass | 1.77 | | |
| ray ≥ lod 3 | 6.44 | 2.13M | traces nothing: no lod-3 chunk in the cut |
| ray ≥ lod 1 | 6.47 | 2.13M | 5 traced |
| ray only | 1.46 | 0 | all 241 chunks traced, the whole canvas |

The readings:

1. **Occlusion queries are the right default here.** On the path the viewer uses (raster only), they take the frame from 6.50 ms to 1.66, a quarter. That's the biggest win of any world benched (the caves' was 40%, the kit's street 20%): floors and walls hide 57 of the 68 chunks raster would draw. Depth readback skips fewer chunks (18) and costs more (3.13). The default stays queries.
2. **Density with queries is the fastest row**, 1.18 ms, 0.48 ms under the default. Density alone (1.45) is already close to that. Its 208 traced chunks are all hidden, so the stencil marks none of their pixels and they cost nothing to draw. Tracing works as culling here, as it did in the caves. The viewer stays raster only (your call of 2026-11-09). At 1.2–1.7 ms both are far inside a frame (the rAF interval was 14.3 ms), so nothing needs changing.
3. **Rays inside a dungeon are cheap.** Ray only, over the whole canvas, is 1.46 ms: a ray from in here meets a wall within a few cells, as on the kit's street. The path model's occupancy line predicts rays five times dearer than that. The view went into `experiments/path-cost.mjs` as a check, not fitted, like the kit and the caves. By its own costs, its threshold would be 0.026 records a pixel at its occupancy (0.65) against the rule's 0.110.
4. **The lod rules do nothing here.** The dungeon at D = 10 is 64 voxels tall, so from inside it nearly the whole cut is lod 0 and "ray ≥ lod 3" traces nothing.

`docs/path-cost-results.md` waited for a scatter rebench: rerunning the script would have rebuilt the scatter as it is now (a crust 8 deep since 2026-11-13), not the solid hills of its 2026-11-02 bench. You rebenched it the same day ([path-occupancy.md](path-occupancy.md) §9). The script now rebuilds each view at the detail and lod rule it was benched at, so this view's cut is the bench's (68 visible leaves, the bench's 68 draws). The results are regenerated, and the viewer's density thresholds stay.
