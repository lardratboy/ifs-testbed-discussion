# Caves and mountains: a plan (2026-11-04)

**Status: decided** (2026-11-04), with your answers to §6: worm tunnels as well as decision 3's changes, D = 12 by default, the plan rebuilt in each worker (decision 9 reversed), no jumps (decision 7's keys dropped), colour only. **Built** the same day: [caves-log.md](caves-log.md) has what was built and where it departed from this plan (worms as random walks, THE CAP by bounding box, the sea in basins).

[nodesastuples.md](nodesastuples.md) §9 listed caves as scene type C: "a 3D noise volume with tunnels and chambers, the camera inside … `fromField` with a noise function, like the shapes. Easy." After the kit, you asked for it next, as caves and mountains, and answered:
- **Scale:** "caves to get lost in";
- **Water or lava:** "sure water or lava (why not both)";
- **A plan first.**

So the brief is **a cave network you can get lost in, under mountains, with water and lava**. As for the kit, I built a sketch before writing a plan: [experiments/cave-sketch.mjs](../experiments/cave-sketch.mjs), a builder plus the kit sketch's CPU ray caster for previews. It has no viewer, no workers and no tests, except one sampled check. "Easy" turned out half true. The geometry was easy. Building it fast was not (§2).

## 1. The sketch

**What it is.** Everything is in voxel units, in a world of side S = 2^D, y up. A voxel is solid when it is **rock**, **sea** or **pool**:
- **rock:** below the heightfield H(x, z) and not carved by a cave;
- **sea:** y ≤ 0.12·S, everywhere. It fills the low valleys and is flat;
- **pool:** inside a chamber's box and at or below that chamber's level. Also flat, and held in by rock on every side (below).

**The mountains** are ridged fbm (six octaves of 1 − |2n − 1|) under a broad mask, so there are lowlands as well as ranges. They scale with S: the same range at every D, finer at higher D.

**The caves** don't scale. They sit on a grid of side G = 192 voxels:
- a grid cell whose jittered centre lies deep enough in rock (and well above the sea) holds a **chamber**: two overlapping ellipsoids, 30–100 voxels across and 25–60 high;
- a cell whose centre is in open air is an **air node**;
- neighbouring chambers are joined by **tunnels**: capsules 8–20 voxels wide, bent once at a jittered midpoint;
- a chamber next to an air node may open onto it: a **mouth** on a slope, or a skylight;
- 3D value noise pushes every wall in and out by up to 8 voxels.

So a bigger D means more caves, not bigger ones.

**Pools.** 55% of chambers get one, and the deep ones (below 0.2·S) are **lava**, the rest water. A pool must meet air only at its flat top, so a chamber keeps its pool only if:
- no tunnel leaves it downwards (otherwise it drains);
- its level is below every tunnel's lowest point inside its box;
- every column of its box stands above that level.

**What it costs** (`node experiments/cave-sketch.mjs`; one thread, this Mac):

| D | side | chambers | pools (lava) | tunnels (mouths) | largest network | nodes | voxels | heights | build |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 1,024³ | 32 | 14 (0) | 41 (16) | 14 | 88,751 | 383M | 0.2 s | 0.6 s |
| 11 | 2,048³ | 234 | 80 (26) | 278 (74) | 69 | 338,813 | 3.06G | 0.6 s | 6.0 s |
| **12** | **4,096³** | **1,804** | **564 (160)** | **2,099 (277)** | **1,428** | **1,466,488** | **24.5G** | 2.5 s | **41.5 s** |

For comparison:

| world | nodes | build |
|---|---|---|
| terrain shape, D = 11 | 111K | 2.8 s, main thread |
| scatter world, D = 12 | 1.6M | ~11 s, workers |
| D = 14 kit | 6,261 | 45 ms |

The caves are the most expensive world we've made per node. That's expected: nothing in them repeats, so they sit at the far end from the kit, the case nodesastuples.md §9 wanted measured. **D = 12 is the one to get lost in:** 1,428 chambers in one connected network.

**Checked:** at D = 12, the DAG agrees with the voxel rule on all 1,245,483 sampled voxels. The samples were uniform plus near every chamber wall and tunnel, where a bound that's too tight would show first (`--check`).

**What it looks like** ([images/](images/), D = 12):

| image | shows | reading |
|---|---|---|
| [cave-sketch-far.png](images/cave-sketch-far.png) | the range from outside | the caves are invisible from out here; the snow line is never reached |
| [cave-sketch-inside.png](images/cave-sketch-inside.png) | the start chamber, looking down one of its tunnels | the wall noise reads as rock |
| [cave-sketch-pool.png](images/cave-sketch-pool.png) | a lava pool | a flat surface, held at the chamber's edge |
| [cave-sketch-mouth.png](images/cave-sketch-mouth.png) | a mouth on a hillside | more a **trench** than a mouth: the tunnel runs just under the slope and breaks it open along its length |
| [cave-sketch-section.png](images/cave-sketch-section.png) | a vertical slice through the start chamber | strata, the network cut across |
| [cave-sketch-map.png](images/cave-sketch-map.png) | the network from above: chambers and tunnels by height (blue low, tan high), pools (aqua water, orange lava), mouths white, over the heightfield | the network's size, and its flaw: **it's plainly a grid** (§6 Q1) |

## 2. Why "easy" took three tries

`fromField` builds top-down. It asks a cell "all empty, all full, or can't tell?" and splits only the cells that can't tell, so a smooth world costs its surface. The shapes answer with one Lipschitz bound for the whole field (`fieldOf`). Three things went wrong on the way to 41 s:

1. **One bound is hopeless.** The ridged heightfield's slope bound is ~19 voxels a voxel, while its real slopes are mostly under 2. A bound that loose leaves every cell within 19 × its side of the surface undecided: about 1.3G voxel tests at D = 12. So **each term decides on its own**, and the answers are combined in three-valued (Kleene) logic, where "can't tell" is the third value:
   - the heightfield is sampled once a column, and a min/max pyramid answers "all below or all above the surface?" exactly;
   - the sea and the pools are planes and boxes, so their tests are exact integer tests;
   - only the caves use a Lipschitz bound: 2.48, distances plus the wall noise.
2. **The first build took 192 s at G = 256, and 504 s once the caves were dense.** A cell already known to be far from every cave was still testing the cave term at every level below it. So the cell function remembers its parent's answer: `fromField` asks a cell's children right after the cell itself, so the last answer one level up is the parent's. A term the parent decided (no cave here, all pool) is inherited.
3. **The 504 s didn't come from the inheritance.** The counters showed the parents really were undecided. The bound leaves a shell 2·2.48·ρ thick around every cave wall undecided at every level (ρ the cell's half-diagonal), and each test there measured ~100 primitives. The fix is the textbook one for distance fields: **a cell passes its children only the primitives that can be nearest anywhere inside it**, those within the nearest's distance plus 2ρ. By level 2 that's one or two. The values don't change, only which primitives are tried: the same 1,466,488 nodes, in 38.5 s instead of 504.

One trap worth recording: the cave distance is capped at G − 1, which is what keeps each grid cell's list of primitives short. That's valid only if everything outside a point's 27 grid cells is at least G away. That holds because every chamber's bounding sphere stays inside its own cell and every tunnel inside its two cells. The size rules in `cavePlan` exist to keep that true. An ellipsoid's cheap distance, (|q/r| − 1)·r_min, underestimates far away, so it is maxed with its bounding sphere's distance, or the cap would lie.

## 3. What it tests that no world has

- **The camera enclosed, as the normal case.** Clearance, the near plane, and the stencil pass with the eye inside traced boxes. So far only the mask probe has put the eye inside a traced box.
- **No occlusion culling.** From inside a chamber, the frustum holds the whole mountain ahead: every cave chunk behind the wall is drawn and never seen. [stream-log.md](stream-log.md) §11's *voxels in view* line will show how much the view stands for compared with what's on screen. This is the scene where occlusion would first pay, so it's a candidate question for later, not this plan.
- **Half-full chunks.** Mountain interiors are buried, except where tunnels run through them. That puts the path-by-occupancy threshold ([path-occupancy.md](path-occupancy.md)) in its middle range, and the buried-chunk shortcut has to earn its place.
- **Coarse lods of hollow content.** Do far tunnels close up or stay open under `'adaptive'`? This tests Q6's rule from the far side.
- **Natural content with nothing to share**, built by workers in pieces: the uncompressible end, against the kit's shared end.
- **Water and lava** as large, perfectly flat surfaces among rough ones.

## 4. Proposed decisions

1. **A module of its own, `cave-core.js`**, pure (imports `dag-core.js`, `attr-core.js`), not a `SHAPES` entry. The shapes are a corpus that eight experiments and six test files loop over, they live in (−1, 1)³, and a field over them is a single formula. The caves are voxel-unit, need a plan (chambers, tunnels, pools from hashes of the seed), and need the per-term cell function. It exports:
   - `cavePlan(desc)`: every choice, as data;
   - `caveCell(plan)`: the three-valued field with inheritance and candidate lists, from the sketch;
   - `caveColour(plan)`: the colour field;
   - `caveDesc({ D, seed })`.
   
   `stream-core.js` stays free of it, like the others.
2. **The field is the sketch's.** Exact terms where they can be (pyramid, sea, pools), a bound only for the caves, inheritance and candidate lists. The rules that keep the cap honest are written down as tests (decision 6).
3. **The network: the sketch's chambers and tunnels, with the grid broken up** (§6 Q1):
   - tunnels to diagonal neighbours too (in the horizontal plane);
   - two bends a tunnel, not one;
   - chamber centres jittered over more of the cell, with the radii held so the cap's premise still holds.
   
   Mouths: the tunnel to an air node runs level into the slope, rather than along under it, so it opens as a mouth and not a trench.
4. **Water and lava are solid, opaque voxels with their own colours.** No flow, no transparency, no glow, since the engine has no lighting to glow in. The sea at 0.12·S; pools in chambers under the three rules; lava in the deepest band.
5. **Built in workers, as the scatter and the lattice are.** At D = 12 the world is 64 subtrees at level D − 2:
   - each worker runs `fromField` on a subtree with a coordinate offset, computing the heights and pyramid only for its own columns (1M columns, 2 MB);
   - the parts go to the existing assembler, which grafts them into an empty root (they're disjoint and aligned, so graft's unions are trivial) and hands the main thread a `storeView`, as now.
   
   41.5 s over 12 threads, with uneven parts (the sky ones are instant), should be about 5 s. The progress toast reports parts done. D ≤ 10 can stay on the main thread (0.6 s).
6. **Tests** (`test/cave-core.test.js`, a few seconds):
   - the DAG against a dense stamp of the voxel rule at D = 8 and 9;
   - the candidate-list build equals the full-list build (same root id in one store);
   - sampled points at D = 11, weighted to the walls;
   - the cap's premise: every primitive inside its cells;
   - every pool voxel's sides and bottom are solid;
   - a 4-part worker-style build (offset subtrees, grafted) equals the single build.
   
   `stream.test.js` pins a D = 10 cave world's voxels and nodes, as it does the scatter, lattice and kit. A new `census()` count isn't needed.
7. **The stream viewer:**
   - **world `caves:1`**, D 10 to 12, 12 by default, with seed and D as controls;
   - it **opens inside the start chamber** (the best-connected chamber near the middle; there's always one, since chamber centres are air by construction);
   - **keys jump** to the next chamber, a pool, a mouth, or outside (§6 Q4);
   - the HUD names the chamber you're in.
8. **Colour, as the sketch has it:**
   - rock strata by height, warped by noise;
   - grass, rock and snow on the surface, with the snow line lowered so it shows;
   - water blue and lava orange, noised.
   
   The colour field needs the plan in every chunk worker (decision 9).
9. **The descriptor carries the plan's tables** (chambers, primitives, pools: under 1 MB at D = 12), and the colour field computes H column by column (`heightOf` is pure). Rebuilding the plan in every worker, as the kit does, would mean each one redoing the 2.5 s heightfield the pool check needs, and holding 33 MB. Tables are still data, not a function, so "colour fields are named, not shipped" holds in spirit: what crosses is a descriptor (§6 Q3).
10. **Measurements** in `experiments/caves.mjs`, regenerating `docs/caves-results.md`:
    - nodes, build phases, the worker build;
    - the cut at rest from the start chamber and from outside;
    - the chunks' occupancy spread (the half-full ones);
    - each chunk's path;
    - how much of *voxels in view* is behind a wall.
    
    Then a `?bench` on your GPU from inside, read into `path-cost.mjs` as before.

## 5. Risks

- **The grid may still show** after decision 3. The way out is noise "worm" tunnels on top: where two 3D noise fields are both near zero. They cost a second Lipschitz term, and they need care near pools, since a worm through a pool's side would leave a wall of water.
- **Build time.** 41.5 s on one thread is only acceptable spread over workers. If parts balance badly, the 64 could become 512 (level D − 3).
- **The occlusion cost (§3) may make the inside view slow** on your GPU, even though most of what's drawn is hidden. That's a finding, not a failure, but it could make the default view feel worse than the kit's.
- **Water as a solid floor** may feel wrong to fly through, since there's no collision. It's a voxel like any other.

## 6. Questions

1. **The grid look** ([map](images/cave-sketch-map.png)). Decision 3 (diagonals, two bends, more jitter) is my pick. Or do you want worm tunnels from the start (§5), at more build cost?

   [BPT: worm tunnels sounds good (why wouldn't we want that?)]

   *Only for their cost: a second Lipschitz term in every cave test, so a slower build, and a rule to keep worms away from pools' sides (a worm through one would leave a wall of water). Both are known costs, so worms go in on top of decision 3.*

2. **Default D:** 12 (1,428 connected chambers, ~5 s in workers) or 11 (69 connected chambers, ~1 s)? I'd pick 12: 11 is too small to get lost in.

   [BPT: D=12 five seconds is okay for now]

3. **The plan's tables in the descriptor** (decision 9), or rebuild the plan in each worker as the kit does?

   [BPT: rebuild sounds okay at the moment to me]

   *So decision 9 is reversed: the descriptor stays `{ kind: 'caves', D, seed }`, and each chunk worker rebuilds the plan. The cost to watch is the pool check's heightfield (2.5 s and 33 MB a worker at D = 12); if it shows, the check can sample the heights coarsely or the tables can be shipped after all.*

4. **Getting around:** the keys of decision 7 (next chamber, pool, mouth, outside), or would you rather find your way with no jumps?

   [BPT: no jumps (unless this is the only way to visit unconnected caves)]

   *It isn't: the fly camera has no collision, so it passes through rock, and every chamber can be reached that way, connected or not. Decision 7's keys are dropped. The viewer still opens in the start chamber.*

5. **Lava colour only** for now, or is light from the lava worth a later step? It would be the engine's first lighting.

   [BPT: color only lighting opens a whole can of worms (pun heh)]
