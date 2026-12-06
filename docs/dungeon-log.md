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

## 10. The second round (2026-11-14): less corridor, six new tiles

Your answers to §8: too much corridor (Q1), more variety from the list in Q5 ("I like your suggestions"), no lights until we've talked about deferred rendering (Q3), no workers (Q2), and the open roof stays (Q6). Q1 and Q5 are built here, and Q2, Q3 and Q6 are left as they were.

### 10.1 Less corridor

Corridors were **54%** of the open cells at D = 10 (6,503 of 12,054). Two changes:

- **The free weights.** Rock was 60 against straight runs 24, turns 7, junctions 4 and dead ends and crossings 2. Summed, the corridor tiles outweighed rock, so a free cell was more likely a corridor than rock. Now rock is 100 against 10, 3, 1 and 1. Seeded rooms come one per 40 cells, not 48.
- **Dead ends pruned** (`pruneDeadEnds`, after the join). A corridor cell with one arm goes back to rock, and the face it opened onto closes: a room's door becomes wall, a corridor loses an arm. That can leave a new dead end behind it, so the pass runs until none is left. Two exceptions. A dead end at a stair's mouth stays, because the mouth must meet a narrow face. And one dead end in eight stays as a stub, chosen by a hash of its cell. Removing a leaf never disconnects anything, so the walk still holds.

Now corridors are **37%** of the open cells at D = 10 (3,556), and the rock takes the rest. Most of what's left is the join's tunnels, which still connect every room. 622 dead-end cells were pruned. The rooms grew: 445 rooms in 5,899 cells, against 393 in 5,483.

The second exception never fires on a real plan. The join always gives the cell at a stair's mouth a second arm: a stair's piece is joined through that cell, since a stair neither grows nor is crossed. Running 90 worlds found no dead end at a mouth. So the test holds that rule on a row built by hand, and the "prune a stair's mouth" mutant is caught there.

### 10.2 The new tiles

| tile | what it is | how the plan places it |
|---|---|---|
| **tall room** | A room a floor and a half tall: the room on floor f, and a **cap** on f + 1 (its air for y 0…7, rock above, walled where the room is). Caps are a new kind, 16 tiles (each side wide or closed, as the room below goes on or ends), with a new vertical socket, 6 | A seed, like a hall: 15% of seeded rooms with a floor above |
| **bridge** | A deck 6 wide and 2 thick across a hall's upper floor, along its middle row of cells, so both ends meet the gallery. Iron rails at its edges, except over the gallery | 60% of halls whose middle row lies inside the hall (3 cells across or more) |
| **pit** | A 6 × 6 hole in a room's floor, with a rim round it, dropping into the room below. One way: there's no climbing back | 25% of the room cells inside their room, with nothing in the middle, over a room with a floor of its own and nothing under the hole but a basin's water (no pillar, no brazier) |
| **water channel** | A channel 2 wide down the middle of every arm, sunk one voxel (liquid at y 0, air at y 1), so it runs on from cell to cell. It's lava on the bottom floor of three or more, as the basins are | 30% of corridor networks (corridor cells joined by corridor faces), each network all or nothing |
| **secret door** | A doorway in the wall between two rooms, left solid, in its own stone: the wall's bricks a shade darker (×0.93). The DAG and the frame don't change, since the shape is the wall's. The walk passes it, and so does the viewer's walker (§11). The torch that side would have had isn't lit, because a torch in front of a wall is the first place to look | 30% of the places where two rooms on a floor touch with both sides closed |
| **spiral stair** | A pair of cells: a square shaft with a pillar in the middle and a solid ramp a full turn round it. It starts at the lower floor's doorway and ends at the upper floor's, on the same side, 16 higher. The doorways open on landings, one over the other | 35% of stairs. A new kind, `SPIRAL_LO` / `SPIRAL_HI`, with vertical sockets 7 + d |

**The spiral's angle is rational.** A ramp's height at a column is its angle from the doorway, and `Math.atan2` isn't specified to the bit: Safari could build a different stair from Node's pins. So the angle is the "diamond angle" of the column's offset, (p, q) → [0, 4). It rises steadily with the true angle and is made of division alone, which IEEE fixes to the bit. The offsets are doubled so they're odd integers, never 0. Landings take α < 0.3 and α > 3.7, and the ramp climbs 17 heights over the rest.

**The dressing needs 8 bits now**, so a code is `tile << 8 | variant` (`CODE_SHIFT`; it was `tile · 16 + variant`). Its bits depend on the cell's kind:
- A room with a floor of its own: its middle (pillar, basin, brazier), torches, a pit, and a secret door on each side.
- A hall's upper cell: a bridge along x or z.
- A corridor: water.

The tile list changed too (a tall room's variant replaced the unused "down and up both a hall" one, and caps and spirals were added: 372 tiles, still 12 words a cell). A world file of a first-round dungeon therefore reads with a stale colour print: its shape opens, but in gamut colours (vdag-core's rule for a print that doesn't match).

| D | floors | cells | rooms | halls | tall | stairs | spirals | tunnels | pruned | corridor share | bridges | pits | secret doors | water | collapse ms | join ms | DAG ms | nodes | tiles | voxels |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 8 | 4 | 1,024 | 27 | 6 | 2 | 3 | 1 | 28 | 38 | 42% | 4 | 1 | 1 | 6 | 24 | 2 | 37 | 678 | 241 | 3,079,486 |
| 9 | 4 | 4,096 | 109 | 15 | 15 | 9 | 5 | 86 | 161 | 38% | 6 | 8 | 28 | 42 | 51 | 6 | 32 | 1,263 | 422 | 11,615,466 |
| **10** | **4** | 16,384 | 445 | 58 | 49 | 30 | 11 | 318 | 622 | **37%** | 40 | 12 | 115 | 192 | 93 | 15 | 25 | **3,161** | 654 | 46,175,220 |
| 10 | 8 | 32,768 | 889 | 139 | 116 | 70 | 21 | 642 | 1,248 | 38% | 79 | 37 | 243 | 385 | 168 | 21 | 23 | 5,315 | 727 | 92,840,328 |
| 11 | 4 | 65,536 | 1,757 | 231 | 195 | 123 | 39 | 1,207 | 2,632 | 40% | 123 | 83 | 480 | 748 | 311 | 25 | 29 | 9,803 | 872 | 186,298,662 |
| 12 | 4 | 262,144 | 7,096 | 948 | 688 | 492 | 163 | 4,563 | 10,574 | 40% | 481 | 249 | 2,024 | 3,038 | 1,302 | 98 | 44 | 35,223 | 1,055 | 743,015,544 |
| 12 | 8 | 524,288 | 14,313 | 2,100 | 1,620 | 1,148 | 430 | 9,308 | 20,799 | 40% | 1,081 | 574 | 3,928 | 6,151 | 2,794 | 198 | 66 | 66,559 | 1,097 | 1,488,818,468 |

Seed 1, Node on the M2 Max. The "corridor share" is of the open cells, which excludes rock and caps. "Water" counts networks, not cells. The default world costs what it did, ~130 ms from nothing to a DAG, now in 3,161 nodes (2,873 before): the dressing makes more distinct tiles (654 against 372).

### 10.3 The tests

`test/dungeon-core.test.js` (~15 s) keeps everything it held and adds:

- **Pruning only closes dead ends.** The test runs the join itself (the module's `connect` on arrays it makes), then compares that with the plan:
  - a pruned cell was a corridor with one arm, and is rock now;
  - a face changes only to close onto a pruned cell;
  - the dead ends left are at a stair or kept by their hash.
- **Every code a world uses**, its dressing included, against its sockets: a closed side has no air in its layer, and an open one has some.
- **Each new tile against what it says**, read from the voxels and the table:
  - under a cap, air from over the room's dressing up to the cap's y 7, and rock at 8;
  - a pit's column is air all the way down to a floor, or a basin's water, in the room below;
  - a bridge's deck has 4 of air over it all the way across;
  - a channel is liquid under air at every arm's edge;
  - a secret door is in both halves of the wall, and the whole 4 × 8 × 4 doorway is solid secret stone;
  - `secretDoors` lists exactly the secret stone's voxels.
- **The walk twice**, with secret doors open and with them shut: they're never the only way. Spirals are held by the walk alone, since a ramp too steep strands its middle.
- **Every material has a colour**: every voxel of a D = 8 world through `colourOf`. The field had no colour for the bridge or the secret stone until this test was written.
- 12 new mutants, 26 in all, each caught. The quick world the mutants run on is now D = 8, 4 floors, seed 1, the smallest that has every new tile and both kinds of stair. "Last tile" (the weighted pick always taking the last one) was caught only by the golden table before. Now it's also caught because the world it makes has no water.

Golden tables: `ca12160b` and `e254438b` (they were `dec14be5` and `c1d0336d`). The browser pins (`stream.test.js`, `fileSelftest`) are regenerated from `buildDungeon`. D = 9 with 3 floors is 1,210 nodes and 8,656,926 voxels, with 82 rooms and 6 stairs. With 4 floors it's 1,263 nodes and 11,615,466 voxels. Seed 2 is 1,341 nodes and 11,547,792 voxels.

**Pictures** (`node test/browser/stream-shots.mjs docs/images dungeon`, the default world; the old hall and stair views were rock now, so they're picked again):
- [the top floor from high up](images/stream-dungeon-above.png): less corridor, more lawn;
- [a bridge](images/stream-dungeon-bridge.png), seen from the gallery's end;
- [a spiral stair](images/stream-dungeon-spiral.png), straight down its shaft from the roofless top floor;
- [a tall room](images/stream-dungeon-tall.png);
- [a pit](images/stream-dungeon-pit.png), seen from beside it;
- [a corridor's water](images/stream-dungeon-water.png), lava here since it's on the bottom floor;
- [a secret door](images/stream-dungeon-secret.png), the wall facing the eye. You can't see it: the ×0.93 is lost in each voxel's ±10% jitter and the bricks' own shading. That's "the eye doesn't see", perhaps too well (§12 Q2);
- the [hall](images/stream-dungeon-hall.png), the [stair's foot](images/stream-dungeon-stair.png) and the [opening view](images/stream-dungeon-opening.png), as before.

**The bench of §9 is the first round's dungeon.** `experiments/path-cost.mjs` rebuilds its views. The dungeon row is a check, so it's reported but not fitted, and it now rebuilds the second round's world, which isn't the one benched. The results weren't regenerated. A rebench from the same eye would put it right.

## 11. Walking (2026-11-14)

Asked for 2026-11-14: "add a FPS/Minecraft style movement controller (I want to keep the flying as the default) but for the dungeon flying is difficult to navigate the environment."

**`C` (or the "walk (C)" button at the top right) walks, and `C` again flies.** Flying is still how every world opens; `?walk=1` opens walking. It works in any world up to D = 22 (actor-core's limit). It was made for the dungeon.

| | flying | walking |
|---|---|---|
| WASD | fly the way you look | walk on the ground the way you face (the pitch doesn't matter) |
| E / Q | up / down | nothing |
| space | nothing | jump (hold it to jump again on landing) |
| shift | ×8 | run, ×1.75; run at a wall to climb it, stop pushing to hang (§11.4) |
| left drag | orbit the point in the middle of the view | look, where you stand |
| right drag | pan | look |
| wheel | dolly, through walls | nothing (alt-wheel is still the fly speed) |
| a click | nothing | locks the pointer: the mouse looks, as in a game, with a crosshair. Esc frees it |
| pad | L stick, R stick, triggers up and down, A ×8 | L stick walks, R stick looks, A jumps, L3 runs and climbs |

Edit mode works while walking, which is close to Minecraft: break and place blocks as you go. Its tools keep their free cursor, as they have since 2026-11-12, so in edit mode a drag looks and a click doesn't lock the pointer.

### 11.1 The walker (walk-core.js)

Every decision is in a pure core, so Node can hold it to a dense world:

- **The body** is a box 1.5 voxels across and 4.5 tall, with the eye 4 above the feet. The dungeon was made for its test's walker, 4 tall and a voxel wide: corridors and doorways are 4 wide and 8 tall, and a stair has 8 of headroom. This box fits wherever that one does, with room to turn. Speed is 12 voxels a second, about three-quarters of a cell, and gravity is 80 voxels a second².
- **The sizes are dyadic (0.75, 4.5) on purpose.** A box stopped against a voxel face at L has its centre at L − 0.75, and (L − 0.75) + 0.75 is exactly L again. So a walker on a floor stands at an integer, and the next frame's test of the layer under it asks the right layer. With 0.8 it could come out as 1.9999999, and then every sideways move would test the floor and stop.
- **A frame:**
  - The wish (WASD, as a direction on the ground) eases the velocity toward it: fast on the ground, slowly in the air.
  - A jump leaves only from the ground.
  - The move goes in substeps of a quarter voxel, each axis on its own, y first. So a wall stops one axis and the other slides along it.
  - An axis's move tests each layer of voxels its leading face enters, and stops flush against the first solid one.
  - Gravity is integrated exactly over each substep. Euler's step lost half a substep's rise, and a jump of 3.25 came out at 3.10. The test caught it.
- **Steps.** A sideways move that's stopped on the ground tries again a voxel higher and settles back onto what it finds. So the dungeon's stairs (a voxel up for each voxel across) and the spiral's ramp are walked up without jumping, and anything taller isn't. Walking off an edge, a walker that was on the ground looks a voxel down and stands there if it can, so it walks down a stair instead of hopping down it. Both move the feet a voxel at once, so the eye is eased to the feet's new height (`lift`), or it would jerk.
- **Inside something** (an edit's block, or an eye put in rock), the walker comes up to the first place it fits, within 64 voxels.

**The world it's asked of** is `openWorld(withHoles(dagWorld(...).solid, secretDoors(plan)), side)`:
- It reads the log's root, as the actors and the aim do, so a block placed on you lifts you at once rather than at the flip.
- Outside the world is air beside and above, and solid below y = 0. dagWorld's rule, that outside is solid, would bury a walker anywhere off the world: a home view outside the kit, say.
- The secret doors are **holes**: boxes the walker passes even though the DAG is solid there. A box that meets a hole is cut into the slabs around it, and each slab is asked. They come from the plan's table, so a world file of a dungeon has them too.

**The eye is the walker's.** Each frame the eye goes to the walker's eye. If anything else moved the eye in between (a link, a new world, a seed, the home view, a selftest), the walker is put where the eye is now and falls from there. So pressing `C` above the dungeon drops you into it.

### 11.2 The tests

`test/walk-core.test.js` (~0.5 s, mutants included):

- withHoles and openWorld against a dense grid, over 3,000 random boxes.
- **Never inside**, on 12 random worlds (floors, bumps, pillars, steps, overhangs) with random wishes, jumps, runs and frame times from 1/144 s to 0.2 s. After every frame the box holds no solid voxel, by the test's own box arithmetic.
- **Scenes built by hand:**
  - a fall lands flush at an integer;
  - a wall stops the box flush, and a diagonal slides along it;
  - a jump rises 3.25, and never higher however long space is held;
  - a buried walker comes up;
  - a stair of 1-voxel steps is walked up in under 3 frames off the ground, and walked down the same way;
  - a step of two stops the walker, and a jump takes it;
  - a ceiling stops a jump flush;
  - off the world's edge, the walker lands on the plain at its foot.
- **The dungeon on foot**, in the real D = 8 dungeon through actor-core's dagWorld:
  - the walker, steered by waypoints, climbs every stair of two worlds (6, 4 of them spirals, a full turn at radius 5) from the lower mouth to the upper one, and back down;
  - it crosses a bridge without dropping below the deck;
  - it falls down a pit to the room below;
  - it goes through a secret door with the holes, and stops flush against it without them.
- The wish and the look against the page's camera: forward is `fwd()`, strafe its right, and a diagonal is no faster.
- **Climbing by hand** (§11.4).
- **12 mutants**, each caught. They cover: no step up, steps of two, no snap down, a loose clamp, a short layer test, air jumps, never settling, holes ignored, a hole cut short, no floor outside, outside solid, and strafe backwards. Climbing added 10 more (§11.4).

`streamSelftest`'s dungeon step drives it through the page's own key listener and `move()` (`stream.test.js`):
- `C` walks, and the link says so;
- the fall from the opening view lands flush, with the eye the walker's;
- `W` goes the way the eye looks (6.9 forward and 3.7 aside from the opening view, where a wall slides it);
- space rises 3.25 and comes back to the same floor;
- an eye moved by something else takes the walker with it;
- the walker is never inside the page's world;
- the dungeon's 64 secret-door halves are holes;
- `C` flies again, the eye stays put, and the link forgets.

### 11.3 What walking doesn't do

- **No flying from walking** (Minecraft's double-tap of space). `C` is the switch.
- **No crouching or swimming.** Water and lava are floor, a voxel down in a channel. Climbing (§11.4) works on any wall, so there are no ladders as such.
- **One size in every world.** A walker 4.5 voxels tall is a person in the dungeon and a speck on clay at D = 20.
- **Actors don't use the secret doors**, and they don't collide with the walker. They keep their personal space from the eye, as before.

### 11.4 Climbing (2026-11-14, on the run since 2026-11-15)

Asked for 2026-11-14: "let's add a key modifier to our walking that allows us to climb walls. when using the walk camera in kit worlds the inability to climb walls means you can't just navigate anywhere."

Then on 2026-11-15, after Alt and Ctrl had both closed tabs: "perhaps we just add it to shift's ability - you run at a wall and it climbs".

**Run at a wall (shift, or the pad's L3) and the walker goes up it.** At the top the wall ends, the push carries the box over the lip, and it lands on top. If you stop pushing on the way up and keep shift held, the walker hangs where it is, and A and D slide it along the wall. Let go of shift and it falls.

| | shift held (running) |
|---|---|
| pushing into a wall beside you (W, or any wish with a component into it) | up at 14 voxels a second (8 × the run's 1.75), no gravity; sliding along the wall as on the ground |
| climbing, then not pushing | hang, still; strafe along the wall at the same height |
| beside a wall without having climbed it (a run along one off a ledge, a jump beside one) | nothing: you fall as before |
| a stair of one-voxel steps | nothing: the step-up takes each riser before the climb sees it |
| an overhang above | the climb stops flush under it, as a ceiling stops a jump. Let go, or slide along the wall to get round it |
| no wall | nothing: you run |

**Why the run, and not a key of its own.** The climb was a held modifier for a day, so that W, A, S and D could still steer under it. Alt came first, but alt-W closed the tab in the user's Chrome. Ctrl came next, but ctrl-W closes the tab in Chrome on Windows and Linux, and a page can stop neither. Shift was already held to run, and running at a wall is when you want to go up it.

What that costs: you can't run along a wall without climbing it if you push into it. Walking (no shift) never climbs.

**A hang only carries on from a climb.** With a key of its own, the walker hung beside any wall in the air with the key held, and a jump beside a wall rose and then hung at the top. On the run that would hang you in mid-air whenever you ran along a wall off a ledge, or jumped beside one. So `'hang'` now needs the substep before to have been climbing or hanging.

**How it works (walk-core.js's `climbOf`, each substep, before the vertical move).** A wall is *beside* the box when the box's face lies exactly on a voxel face and the layer of voxels beyond that face, across the box's height and width, is solid. The dyadic sizes are what make "exactly" work: a box stopped against a wall at L has its face at (L − 0.75) + 0.75 = L, with no rounding. So a walker is moved only by a wall it really touches, and a wall 0.4 away holds nothing. Then:
- `'up'`: climb is held, and a wish component of more than 0.1 points into a wall beside the box. The 0.1 keeps a pad's drift and a nearly parallel slide from counting. The vertical velocity is `climb` (times the run's 1.75 while shift is held, which it always is in the page), and gravity is off.
- `'hang'`: climb is held, the substep before was climbing or hanging, and there's a wall beside the box on any of its four sides. The vertical velocity is 0. A walker that climbed or hung the substep before is never on the ground, because neither move ends on a floor, so the hang needs no ground test of its own. The first version had one, and its mutant survived once the hang had to follow a climb.
- Otherwise it falls as before.

Every move is still `moveAxis`'s, flush and never inside. The random worlds now hold climb down 40% of the time and are never inside. On a wall the horizontal velocity eases at the ground's rate, not the air's, so a walker slides along a wall it climbs as it walks, and over the lip it lands well onto the top. At 60 Hz the feet end 1.13 voxels past the face; at the air's rate it was 0.32, on the edge.

The core keeps `climb` as an input of its own, apart from `sprint`. The page hands it the run (`climb: sprint`), and the tests can still hold a climb at walking speed to its rate.

**On the kit** (D = 8, eight walkers steered at random goals, Node): without climbing they reached y 94 and 47 cells of 16², with climbing y 252 of 256 and 82 cells, never inside.

**The tests.** `test/walk-core.test.js` has a tower 20 tall with an overhang off one face:
- climb held on open ground walks as before;
- up the face at exactly 8 voxels a second, frame by frame, over the lip, and first standing more than a voxel past the face;
- a run climbs at 14;
- climbing the other face (the wall on the walker's −x side) and stopping hangs still for 60 frames, strafes 2 or more along the wall at the same height, then falls to the floor when let go;
- a jump beside the wall with climb held rises 3.25 and comes back down;
- a run along the tower's side wall off its end falls;
- standing by the wall with climb held stays on the ground, not climbing;
- a run up a stair of one-voxel steps stays on the ground;
- a fall 0.4 from the wall reaches the floor;
- the overhang stops the head flush at 16.

The dungeon on foot runs every stair and spiral of two worlds up again at a run, which climbs. Its walls are rubbed on the way, and every stair still ends on its upper floor. **10 more mutants**, each caught: no climbing, climbing without a wall, climbing the far wall, no hang, a hang without a climb, hanging on one side only, a wall a hair away, climbing at walking speed, no climbing run, soft on the wall.

`test/browser/walk.test.js` holds shift (a real key, with W pressed under it as a modifier) and W in the D = 9 dungeon until the walker meets a wall and is more than a voxel up it, climbing. Then it lets shift go and checks the walker comes down to stand. One more page mutant is caught: the run not handed to `climb`.

**What it doesn't do.** It doesn't climb down: let go of shift to drop, since there's no fall damage. It doesn't get round an overhang: stopped under one, you hang until you let go or slide sideways. It doesn't climb a world's outer edge from outside, because outside is air.

### 11.5 Landing in a new world (2026-12-05)

**What changed a decision: a new world opened while walking no longer starts the walker at the flier's view. It lands at once, on the ground where that view looks.** The user's report: "When walking is enabled by the url the next world you switch to you will be in walk and sometimes there is no floor so you end up falling for a long time... can we make it so you always land on something when switching to a new world and are in walk mode." Walking stays on across a world switch, and the walker was put where the eye was (§11's "the walker follows the eye"). Each world's opening view (`defaultView`) is a flier's: up to 1.1 sides over the ground, often outside the world's low corner, looking down at all of it. So the kit at D = 8 fell for 2.6 s, a D = 12 world for about 40 s (`maxFall` is 120 voxels a second), and from outside the corner the walker landed on the plain beside the world, which isn't drawn. That's the "no floor". There always was ground in the end, since `openWorld` makes y < 0 rock.

The fix has two parts. walk-core's new `drop` puts the walker straight down onto the first ground under it, exactly where a fall with no wish would stop, but in about log₂(height) questions to the world rather than one a layer, so a D = 22 world lands as fast as the dungeon. The page's `landWalker` picks where to drop from. It runs only when `loadWorld` puts the eye at the opening view with walking on. A link with `?eye=` keeps its eye, which was saved where the walker stood, and `C` pressed in mid-air still falls, as Minecraft's does.

**Where it lands** (`landWalker`):
1. The middle of the view's first hit (`centreHit`, the orbit camera's pick, which works in universes too), backed off `LAND_BACK` = 8 voxels toward the eye. You stand in front of what the opening view showed, not on top of it. With no hit, it uses the eye itself.
2. Pulled into the world's footprint (x and z within the side, less the walker's half width). A view from outside the corner with nothing in it lands on the world's edge, not on the plain beside it.
3. Settled up out of anything it's in (walk-core's `settle`, 64 voxels). If that isn't enough, it starts over the world's top.
4. `drop`, then level: pitch 0. A flier's view looks down on the world; a walker's looks along it.

A world past D = 22 (actor-core's `MAX_D`, which `dagWorld` refuses) turns walking off with the note `setWalk` already gives, rather than throwing in `walkStep` every frame.

**Why not other ways.** One option was a walking opening view per world, written into `defaultView` (eleven cases, and every new world needs one). Another was to keep the fall and cap it (still a fall, and still onto the plain beside the world). A third was to drop straight down from the eye: the kit's, the rows' and the shapes' views are outside the world, so that lands on the undrawn plain. Landing where the view looks needs nothing per world, and you see from the ground what the opening view showed from the air.

**The tests.** `test/walk-core.test.js` drops walkers on random worlds through `openWorld`: pillars and ledges, an 8 × 8 hole through the floor, the walker over the world and outside its sides, at integer and fractional heights. Each `drop` must equal a real fall's end exactly (`stepWalk` with no wish until it stands), stand flush and never inside, refuse a walker inside something, and ask at most ⌈log₂(height + 2)⌉ + 2 questions. Three more mutants are caught: landing a layer high, no rock under the world, and the halving off by one. `test/browser/walk.test.js` ends its walk in the D = 9 dungeon by pressing `C` and opening the kit from the menu. The walker must be standing, level, at exactly the place Node lands it on the same kit, built in the test from the kit's opening view written out. Two page mutants are caught: not landing at all (the walker falls from the view), and landing under the eye instead of where the view looks.

## 12. Questions

1. **Corridor.** 54% of the open cells became 37%. Most of what's left is the tunnels that join the rooms. Is that enough, or should it go further, for example by joining pieces through rooms rather than rock?
2. **Secret doors** are the wall's bricks ×0.93, which the picture shows is invisible in practice. Should something give them away (a cracked brick, a stone a shade off, a torch never lit beside it), or is finding them by walking into walls the point?
3. **The walker's size and speed:** 1.5 × 4.5 voxels, eye at 4, 12 voxels a second, a 3.25 jump. Do they feel right in the dungeon? Should walking scale with the world elsewhere (by the clearance, as flying does)?
4. **Minecraft's block tool.** Walking with the pointer locked, should a click break and right-click place at the crosshair, as in Minecraft? Today edit mode keeps its free cursor, and the lock is for looking only.
5. **The bench.** §9's numbers are the first round's dungeon. Rebench the same eye, `?world=dungeon:1&dungeon=10,4&eye=428,5,482&yaw=-3.04&pitch=0.431&bench`, or let it stand as a check?
