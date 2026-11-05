# Caves and mountains: the build log (2026-11-04)

What was built from [caves-plan.md](caves-plan.md), where it departed from the plan, and why. Code: [../cave-core.js](../cave-core.js) (every decision), [../scatter-build.js](../scatter-build.js) and [../scatter-worker.js](../scatter-worker.js) (the column parts in workers), `'caves'` in [../colours.js](../colours.js), world `caves:<seed>` in [../stream-viewer.html](../stream-viewer.html). Tests: [../test/cave-core.test.js](../test/cave-core.test.js), plus a step in `streamSelftest` pinned in `stream.test.js`.

## 1. What the world is now

| | sketch (plan §1) | built |
|---|---|---|
| D = 12 chambers (connected) | 1,804 (1,428) | **1,602 (1,267)** |
| pools (lava) | 564 (160) | **323 (107)** |
| tunnels (mouths) | 2,099 (277) | **1,991 (227)** |
| worms | – | **968** |
| sea | 0% of the map (§3 below) | **8.2%** |
| nodes, D = 12 | 1,466,488 | **1,764,273** |
| one thread, D = 12 | 41.5 s | **62 s** (plan 0.5 s, heights 2.5 s, field 58.8 s) |

The caves gained about a fifth in nodes and half in build time, for worms and a broken-up grid.

## 2. Departures from the plan

1. **THE CAP by bounding box, not by size rules.** The sketch kept the cave distance's cap (G − 1) honest by forcing every chamber inside its own grid cell and every tunnel inside its two cells. That forbids exactly what Q1 asked for: wandering tunnels and loose chambers. Instead, each primitive is registered in every grid cell its bounding box touches (its home cells), and a cell lists every primitive homed among its 27 neighbours. A primitive a point doesn't list then has all its home cells two or more cells away, so it is at least G from the point. That holds for any shape and size, so chambers are jittered over 70% of their cell, tunnels go to the four horizontal diagonals too, and worms go anywhere. The test checks it directly: the field from a cell's list must equal the field from every primitive in the world, at random points and on every primitive (THE CAP test).
2. **Worms are random walks, not noise.** The plan's §5 sketched worms as "where two 3D noise fields are both near zero". That would have added a second Lipschitz term to every cave test, and nothing would have kept them out of a pool's side. Instead a worm is a random walk of capsules, 14 voxels a step, turning smoothly and keeping off the sea. It stops two steps after leaving the mountain, so a worm that reaches a slope ends in a mouth. Worms are 1-Lipschitz primitives like the tunnels, so the candidate lists and THE CAP cover them unchanged, and the pool rule sees them like any other primitive (decision 4).
3. **Pools: one rule for every primitive.** The sketch had a separate "drained from below" rule. Now any primitive other than the chamber's own ellipsoids that enters the pool's box puts the level below its lowest point in that box: Liang–Barsky clipping for a capsule, the bounding box for an ellipsoid. A tunnel down drains the pool, and a worm through its side lowers it. That subsumes the drain rule.
4. **Tunnels leave a chamber high up.** With every tunnel and worm starting at the chamber's centre, each one's floor pinned the pool's level near the chamber's floor. With the new minimum depth (below), D = 12 kept only 56 pools of 341. Tunnels and worms now leave from a third of the chamber's height above its centre, and chambers are a little taller (0.09–0.17·G high, from 0.07–0.14). That brought the pools back to 323.
5. **Pools at least a quarter deep.** The old rule ("the level 4 above the box's floor") let a level sit under the carved floor, because the box reaches WOBBLE + 1 below the chamber. Two of D = 9's lava pools held no voxels at all; the POOLS test found them by counting lava voxels. The level must now be at least 0.25 of the chamber's half-height above its bottom.
6. **The plan is rebuilt in every worker** (plan §6 Q3), at ~0.5 s for D = 12. The pool check reads column tops on demand rather than from a heightfield, a coarse pass first, so the 33 MB array the plan feared is never needed outside a part's own columns.
7. **Mouths are level.** A mouth tunnel runs from the chamber, at its attachment height, straight out to the air node's column, and only if that column's top is below the tunnel. The sketch's mouths aimed at the air node's centre, high above the surface, and ran just under the slope, opening it as a trench (plan §1).

## 3. The sea that wasn't there

The plan's sea (y ≤ 0.12·S) covered **0%** of the map: no column anywhere stood that low, on any of three seeds. Six ridged octaves average to ~0.5 or more almost everywhere, so the lowest ground was at ~0.3·S, and the sketch's sea never showed (its far view has no water). Making the sea the lowest 8% of columns instead would have pushed the caves' floor up from 0.12·S to ~0.3·S, losing most of the rock they live in.

The fix sinks a few broad **basins** into the mountains: up to 80% off the height where a low-frequency noise is high. The mountain mass elsewhere is unchanged. On seed 1 that puts 8.2% of the map under the sea, 7% on seed 2, and 1.9% on seed 3 (its basins mostly fall outside the map).

## 4. The tests, and what they caught

`test/cave-core.test.js` holds every shortcut to `voxelKind`, which evaluates one voxel from the column's top, the full grid-cell list and the pools' boxes, with no pyramid, no inheritance and no candidate lists:

| test | what it holds |
|---|---|
| dense stamp, D = 8, G = 48, seed 7 | every one of 16.7M voxels, and the voxel count |
| THE CAP | a cell's list against every primitive, at 4,000 random points and 4 on each primitive, two worlds |
| shortcuts | fast, plain and parts builds give one root in one store (D = 9, G = 64) |
| children-first | the parts build's ids |
| default grid, D = 10 | 20,000 random voxels plus samples on every chamber, tunnel and worm wall; the start eye is air |
| POOLS | no pool voxel has an open side or bottom (D = 9 seed 15 with lava; D = 10 seed 2); lava exists |
| colour | pool voxels water or lava, rock never, sea voxels the sea's blue |
| descriptor | its checks; a plan is its descriptor |

They caught the empty lava pools (§2.5), and my own expectation of a sea in the dense world (§3).

The page: `streamSelftest` builds the D = 10 caves in workers and streams them. `stream.test.js` pins them to Node's `buildCavesInParts` (386,153,834 voxels, 83,692 nodes), checks they weren't built on the main thread, that the start eye is inside a chamber (the nearest voxel 4 to 64 away, by the DAG; 22 on seed 1), and that the chunks carried colour words. A first version read the clearance from `view.clear`, which only `move()` updates, so it reported the kit's 423.

## 5. Mutants

Eight bugs planted in a copy of `cave-core.js`, one at a time, against `test/cave-core.test.js`. All eight were caught:

| planted | caught by |
|---|---|
| a primitive registered only in its box's centre cell (THE CAP broken) | THE CAP |
| an ellipsoid without its bounding sphere's distance (the cap lies far away) | THE CAP |
| candidate lists pruned at d_min + ρ, not + 2ρ | dense stamp, shortcuts |
| the wall noise left out of the Lipschitz bound | dense stamp, shortcuts, sampled walls |
| pools not checked for being held (no `held`) | POOLS |
| pools ignoring every other primitive in their box | POOLS |
| `poolTerm` calling a cell full when only its bottom is under the level | dense stamp, sampled walls |
| the pool term inherited from a stale parent (no coordinate match) | shortcuts |

## 6. First look (headless Chrome, SwiftShader, D = 12, seed 1)

Shots: `node test/browser/stream-shots.mjs docs/images caves`, into `images/stream-caves-*.png`.

- **The build: 7.7–8.3 s on 8 threads**, the slowest of the 64 parts 1.6–1.8 s. That's 62 s of work, so about 7.5× on 8 threads, not 8: the parts under the peaks take longest. It's more than the plan's ~5 s, because worms and the broken-up grid added a fifth of the nodes and half of the work (§1).
- **From inside, the cut hits its cap.** The start, lava and water views each want more than the 1,024 chunks allowed (52 to 99 more), while the mouth view (outside, looking at a slope) wants 931 and the far view 66. Every chamber and tunnel within reach is surface close to the eye. The kit's street wanted 259 leaves.
- **Voxels in view, from inside: 13–36% of the world** (3.3G to 8.8G of 24.5G), for a frame that shows one chamber. That's the occlusion gap of plan §3: everything in the frustum is drawn, though the eye sees a few thousand cubes' worth.
- **The start view took four tries.** First the eye stood at the chamber's centre facing its first tunnel's first bend, which showed the far wall: the line of sight met the wall beside the tunnel's 4–10-voxel opening. Moving the eye to the chamber's far side didn't help. Then I put the eye on the tunnel's own axis, extended back into the chamber, and chose among the tunnels by how far the centre ray runs through air. The longest is always a mouth, which opened on the slope and the sea, so mouths are out. Last, a check for 6 voxels of air around the eye, after the D = 10 eye came out 2.2 voxels from a wall. ([stream-caves-start.png](images/stream-caves-start.png): the chamber, the green slope outside through its breach of the surface.)
- [stream-caves-lava.png](images/stream-caves-lava.png) and [stream-caves-water.png](images/stream-caves-water.png): the pools, flat and held in. [stream-caves-mouth.png](images/stream-caves-mouth.png): a slope with mouths and worm ends opening in it. [stream-caves-outside.png](images/stream-caves-outside.png): the range from outside, where the caves don't show.

## 7. Questions (answered in §8)

1. **The cut's cap from inside** (§6). `max chunks` is 1,024, and every inside view wants more. Raise the default, or let it be the first sign that occlusion culling is due (plan §3)?
2. **A `?bench` from inside, on your GPU**, to read into `path-cost.mjs` like the other worlds: `stream-viewer.html?world=caves:1&depth=12&bench` opens in the start chamber.
3. **How does it fly?** In particular the scale (a chamber is 30–100 voxels across, a tunnel 8–20 wide), and whether 1,267 connected chambers feels like a place to get lost in.

## 8. Your answers (2026-11-04)

1. **The cap stays.** You flew it and saw nothing wrong at 1,024 chunks, so `max chunks` keeps its default. Occlusion is still the gap the cap points at, and the bench below measured what it's worth.
2. **The bench** ([path-occupancy.md](path-occupancy.md) §8, a check view in `experiments/path-cost.mjs`):

   | row | ms |
   |---|---|
   | raster only | 2.00 |
   | density (default) | 1.76 |
   | ray ≥ lod 3 | **1.31** |
   | ray ≥ lod 1 | 1.66 |
   | ray only | 7.50 |

   In every mixed row the stencil marked 0% of the pixels: everything traced lay behind the chamber's walls. So the ray path acted as occlusion culling, and ray ≥ lod 3 won by hiding 195 chunks' cubes for the price of their boxes. The default rule beats raster only by 12% but can't know which chunks are hidden; path-occupancy.md question 5 is the occlusion query that would.
3. **Shift was slow in every world**, so it's ×8 now, from ×4 (`move()` in the viewer, and the pad's A and L3, which share it; docs/gamepad.md). The wheel and the pad's bumpers still scale the base speed, from 1/64 to 64.
