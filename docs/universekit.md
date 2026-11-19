# Universe kit: an endless space, packed full (a discussion starter, 2026-11-04)

You, after the occlusion work: "I really like the kit view. I'd like to be able to make an endlessly explorable space with that, a universe packed full." And: a new scene, "or at some level a meta scene, as in theory we could have a caves and mountains next to a kit world". The question to discuss is **multiple active DAGs**.

This is a starting point, not a plan. It says what the engine assumes today that a universe breaks, the shapes a universe could take, the decisions only you can make, and a first sketch to measure before any of it is built. My recommendations are marked as such. Everything else is a question.

## The short version

- **Endless is mostly a matter of scale, and the DAG is already good at scale.** The kit's D = 16 world is 65,536³ voxels in 6,990 nodes, built in 49 ms. A view's cost depends on the view, not the world: 0.3–15M cubes and 1–100 MB at the default detail, whatever the world's size ([stream-findings.md](stream-findings.md)). So a universe a billion times larger costs the same per view, if the cut can reach it.
- **"Endless" can be finite.** At street speed with shift (about 2,300 voxels a second in the kit's street), crossing one D = 16 kit takes half a minute. Crossing a D = 24 universe takes two hours, and a D = 32 one three weeks. A huge finite universe is endless to anyone flying it, and much simpler than an unbounded one (§4.1).
- **Today a world is one DAG: one store, one root, one depth, built whole before it streams, and copied whole to every worker.** A universe needs **many DAGs active at once**: a region of caves beside a region of kit, beside a field of specimens, each made when the eye comes near and dropped when it leaves (§1).
- **The shape I'd start from:** a **universe tree** whose top levels are computed, not stored, from a hash of where they are. Its leaves are **regions**, each a whole world (a kit, caves, a scatter, a lattice) **named by a descriptor** (kind, seed, knobs) and built from it on demand. Workers would rebuild a region from its name, the way they already rebuild a colour field. The cut, the jobs, the ray path and occlusion run over this one tree as they do over one world now (§3).
- **What breaks on the way** (§5):
  - the ray path's absolute float32 and int32 coordinates (good to about D = 20);
  - the depth buffer's far plane, set by the world's size;
  - the cut, which always covers the whole world;
  - store snapshots shipped whole to the workers;
  - every world built in full before the first frame;
  - brick dedup keyed by node ids that only mean something inside one store.
- **A sketch first, as for the kit and the caves** (§7): a universe of kits on the CPU. It would measure how many regions a view touches, how much of each it needs, how long a worker takes to make them, and what it looks like from far off. No viewer changes until the numbers say the shape holds.

## 1. What the engine assumes today

Everything streams **one world**: `createWorld(store, root, D)` in stream-core.js.

| piece | what it assumes | where |
|---|---|---|
| the cut | starts at the one top chunk (lod D − 6) and descends by `store.child`; every voxel of the world lies in exactly one leaf | `selectChunks` |
| chunk keys | `lod:x,y,z`, unique within one world | `keyOf` |
| the jobs | each worker holds a snapshot of the whole store (its keys, a count and a pose per node) and a colour descriptor | `worldSnapshot`, `createJobRunner` |
| the apron and seams | a chunk's neighbours are found by descending from the one root | `chunkNode` |
| the build | the whole world exists before the first frame. The kit takes 49 ms on the main thread, the caves at D = 12 about 7 s across 7 workers, a 128³ lattice minutes | `buildWorld` |
| the ray path | rays in absolute voxels as float32; cells as ivec3; `1 << uD`; one cover tree for the one world | `GLSL_RAY`, `traceRay` |
| bricks | deduplicated by (node id, lod), which is only meaningful inside one store | `createBrickPool` |
| depth | the far plane is 4 × the world's side, plus the eye's distance from the origin | `renderView` |
| colour | one descriptor a world, resolved in each worker | `colours.js` |
| size | the kit stops at D = 16 (`KIT_LIMITS`), the caves at 12 | |

None of these is wrong for one world. They're what "multiple active DAGs" has to change.

What already points the right way:
- **Worlds are already named.** A kit is its descriptor (`kitDesc`); `kitPlan` rebuilds every choice from hashes of (seed, level, entry). The caves rebuild their plan from `caveDesc` in every worker. Colour fields are named, not shipped. A universe made of named regions extends what's there.
- **The cut is lazy about depth.** It asks `child(id, o)` only where it refines. A store whose top levels are computed when asked would serve it unchanged.
- **Ids are interned children-first and append-only.** So a store's snapshot can be sent as a base plus a tail of new keys (§3.3).
- **Occlusion now skips hidden chunks.** A space packed full is a cave seen from inside: the nearest walls hide nearly everything (§5.4).

## 2. What "a universe packed full" could mean

Three readings. They lead to different engines, so they're the first thing to settle (question 1).

**A. One kit, much deeper.** Keep adding kit levels: D = 20, 24, 32. Each level is a 4³ arrangement of a small library from the level below, so the nodes grow by a library's worth a level: the kit goes from 6,261 nodes at D = 14 to 6,990 at D = 16. By extrapolation, not measurement, a D = 32 kit would be on the order of 10K nodes: one store, one root, today's engine. But it repeats: a library of six assemblies at every level is six buildings, then six districts, then six cities. It's the cheapest universe and the least varied. It mostly breaks the numbers (§5.1), not the engine.

**B. A tiled universe of worlds.** A grid of regions (a kit, caves and mountains, a specimen field, a lattice, an IFS monument), each its own world with its own seed, side by side and maybe stacked. Every region is unique. That's "a caves next to a kit". It's many DAGs, made on demand.

**C. A kit of worlds.** The kit's composition, continued above the region level, with whole worlds as the library's parts: a level whose 4³ slots hold kits, caves and fields, turned by the 24 rotations, nested again above that. It's the most "kit" of the three, and it repeats like A at the top unless the top levels are B's. It needs one thing the engine doesn't have: a turned world is a new DAG all the way down unless edges carry a turn (labelled edges, §5.7).

**My recommendation: B, built so that C can come later.** B is what you described, and it holds A (a region can be a deep kit) and C's ingredients (regions of any kind and size). The rest of this note is mostly about B.

## 3. The shape: a universe tree over regions

```
   universe tree (computed from (level, x, y, z) and the universe seed; never stored)
   level 32 ─────────────────────────────── root
   level 31        ...        8 children, each computed: empty, or deeper
     ...
   level 16     ┌──────────┬──────────┬──────────┐
                │ kit:4182 │ caves:77 │  (empty) │   ← region roots: whole worlds,
                └────┬─────┴────┬─────┴──────────┘     named by descriptors
   level 15..0   kit DAG     cave DAG                ← real DAGs, built on demand
                 (6,990      (84K nodes at D = 10,
                  nodes)      1.76M at D = 12)
```

### 3.1 Regions

A **region** is an aligned cube of side 2^k holding one world of depth k, named by a descriptor: `{ kind: 'kit', seed, D: 16, … }`, `{ kind: 'caves', seed, D: 12 }`, and so on. Regions needn't all be one size. A region of depth k sits at a node of the universe tree at level k, so a D = 12 cave can nest among D = 16 kits, the way a part sits in an assembly.

**The placement** is a function of the universe seed and the position: which kind, which seed, which size, or empty. That's the universe's own plan, and every choice comes from a hash, as in `kitPlan`. Coherence ("biomes": a district of kits, a range of caves, a sea of specimens) comes from a low-frequency field over the region grid, as the caves' ridged heights come from noise.

### 3.2 The tree above the regions

The universe tree's nodes above the regions are **computed when asked**: `child(node, o)` is either another computed node, a region's root, or empty. The cut already asks only for what it refines, so it never computes more of the universe than it shows. Those nodes have no hash-consing and no store, just (level, x, y, z). What the cut and the jobs need from a node is its children, a voxel count (for the density rule, the lod rule and the HUD), and a colour mean for coarse cells. For a computed node, those come from its children's.

### 3.3 Many DAGs: one store, a store per region, or layers

This is the "multiple active DAGs" question proper. Three answers:

| | one store for everything | a store per region | **layers: a shared base + a tail per region** |
|---|---|---|---|
| sharing across regions | full: two kits share their parts and specimens | none | the base's parts, specimens and IFS materials, shared; each region's own nodes, not |
| ids | one id space, so the cut, bricks and pages work as now | (region, id) everywhere | base ids global; tail ids are (region, id) |
| dropping a region | needs a collection (`prune` over the live roots) and a new snapshot | drop its store | drop its tail |
| what a worker needs | the whole store, or deltas of it | the regions its jobs touch, rebuilt from their names | the base once, then the tails its jobs touch, rebuilt from names |
| determinism | ids depend on the order regions were built, so main thread and workers disagree unless one builds and the others copy | each region's build is deterministic in a fresh store, so both sides agree with nothing shipped | as per region, with the base built first, identically everywhere |

**My recommendation: layers.** A region's store starts as a view of a shared **base store** (the kit's part libraries, block-showroom specimens, the testbed's detail materials, built once) and appends its own nodes as a tail. Hash-consing looks in the base first, so a kit region reuses base parts instead of making copies. Because builds are deterministic, the main thread and every worker get the same ids from the same name, and **no store is shipped**: a job says "region kit:4182, lod 3, chunk 5,0,7", and the worker builds kit:4182 if it doesn't have it (49 ms for a kit), or takes it from its own LRU. This is what `storeView` and `importKeys` already half do.

One catch to measure: the caves don't rebuild in 49 ms. At D = 12 they're 7 s across 7 workers, and no worker can rebuild that per job. Either a region's build becomes a job of its own, done once and shared (as parts, then assembled, as the caves already are), or big regions are built coarse first (§4.2).

### 3.4 What a view needs from each region

From inside a kit region, the cut reaches lod 0 there and coarsens outward. A neighbouring D = 16 region a region-width away is seen at about lod 9 (cells of 512 voxels). Beyond a few region-widths, a whole region is one cell of a coarser chunk, or less. So **a view needs a handful of regions in full, and only the top few levels of many more**. From the kit street, the cut is 682 leaves, and at most 1,024 (the cap). If a region's top six levels can be had without building it all, far regions are almost free. That's §4.2, and the sketch should measure how many regions a view touches at each depth.

## 4. Two harder versions of "endless"

### 4.1 Unbounded coordinates

A finite universe (D = 24 to 32) has a root. An unbounded one doesn't: the cut would start from a window of top chunks around the eye, and the window would move as the eye does, the way a clipmap rolls. The eye is a double, exact to 2^53 voxels, so coordinates aren't the limit; having no root is. **My recommendation: finite, D = 24 or 32, until flying shows it isn't enough.** At street speed with shift, D = 24 is two hours across and D = 32 three weeks.

### 4.2 Coarse first

To see a region from far away without building it, you need its top levels alone, with true counts and colour means. Some generators can do that:
- **fromField worlds (the caves, the shapes) can.** `caveCell` already classifies a cell as empty, full or mixed top-down. Stopping at level m gives the region's coarse levels at once, with only the mixed cells left to refine. Their counts would be estimates until refined, and the lod rule and the density rule read counts.
- **The kit can't, and doesn't need to.** It's built bottom-up from its libraries, but a whole kit is 49 ms.
- **Scatter and lattice fields** sit between: their placement is known first, and their specimens are built per cell.

This is ifsandwhats.md §4's "generate on demand", **produce(nodeAddress)**, at the level of regions. It can wait until a region kind needs it.

### 4.3 Downwards too

ifsandwhats.md §4's "extreme levels" answer applies at the other end: a leaf of a region can point into a testbed rule, a cyclic DAG that never runs out. A universe can be endless upward (regions) and downward (detail materials under the parts). That's Q8 there; it's independent of everything above, and worth naming because the kit's parts are where it would go.

## 5. What breaks, and roughly what each fix is

### 5.1 Numbers

- **The ray path is absolute.** `traceRay` takes the eye in voxels as float32: past 2^20 a float32 can only step by 1/8 of a voxel, past 2^24 by 2 voxels. Cells are `ivec3` and the world side is `1 << uD`, so it stops at D = 30. **Fix:** trace relative to the cover tree's root chunk, which is near the eye, as the raster already is (it draws eye-relative, and has no limit). That changes `traceRay` and `traceCPU` together, line for line, under ray.test.js.
- **The far plane is 4 × the world's side.** At D = 32, a 24-bit depth buffer over [0.05, 17 billion] is useless past the first few hundred voxels. WebGL2 has no clip control, so reversed-Z helps little. **Fix:** a horizon. The far plane and the cut stop at a view distance, past which the ray path or a skybox of far regions takes over. In a packed universe, occlusion makes the horizon close anyway.
- **Counts are Float64.** At D = 32 a packed universe holds up to 8 × 10^28 voxels: as a float that's fine, but not exact. Nothing needs it exact (the density rule, the lod rule and the HUD use ratios).

### 5.2 The cut

It covers the whole world: every voxel lies in some leaf, so with an empty sky the top chunk alone stands for everything far away. A packed universe has no empty sky, so far regions must be covered by coarse leaves, which they are (a lod-26 chunk is a 2^32 cube). That works as it is, but the 1,024-chunk cap will bind earlier, as it does in the caves. A horizon (§5.1) would let the cut refuse to refine past a view distance.

### 5.3 The jobs

Today a job is `expandChunk` on one snapshot. With regions, a chunk can lie inside one region (most near chunks), or span many (every far chunk above the region level). A spanning chunk needs every region it covers, but only down to its own lod, which is the top levels of each (§3.4). The apron and the seams look across chunk faces, and at a region's edge the neighbour is another region. **Simplest first version: an empty gap of one chunk between regions**, so no apron or seam ever crosses. Later, the composite tree answers `chunkNode` across regions like any other.

### 5.4 The view

From inside a packed universe, you see the nearest walls. That's the caves' case, where occlusion queries are now 40% under the same view without them, and tracing hidden chunks was the best row before that. The universe would lean on both.

From far off, colour turns to grey. kit-findings.md question 1 found that a gamut frame seen at a scale coarser than itself averages to grey. A packed universe seen from afar is that everywhere, unless coarse lods carry the region's own colour (a tint a region, mixed in as cells get coarse). That's a decision about the colour field, not the engine.

### 5.5 Bricks, pages and the cover tree

Bricks are deduplicated by (node id, lod). Base-layer ids are the same in every region, so base parts' bricks would be shared across all kits, which is more dedup than today. A region's tail ids need the region in the key. The cover tree is built per view (16,384 nodes) and doesn't care how many regions the view spans.

### 5.6 Memory and residency

There are three caches where there used to be one:
- regions (the built DAGs, per worker and on the main thread);
- chunks (as now);
- GPU pages and bricks (as now).

A region not touched by the last N cuts is dropped. Its chunks go with it, unless they're resident and drawn. The streamer's LRU and budgets carry over, with a new budget: region bytes.

### 5.7 Turns at the region level (for C)

A turned kit is a new DAG all the way down: turns cost the plain kit 8.8× its nodes (the kit sketch, 715 → 6,273). In the Oh-labelled view they cost one class (325 → 326). To place a whole world turned, without copying it, an edge would have to carry the turn and the cut and the jobs apply it when they cross. That's SSVDAG's labelled edges at the meta level, an engine change of its own. Upright regions first.

## 6. Physics and entities

You mentioned them in occlusion question 5: hidden chunks should stay resident, because physics and entities would need them. A universe adds two things:
- **Collision is a DAG walk.** A point or box query against a region's DAG is cheap, and works on regions that aren't drawn. Entities need their region resident, not their chunks.
- **Positions should be region-relative**, a double origin plus a float offset, for the same float32 reasons as §5.1.

Neither is needed for a first universe, but both argue for regions, not chunks, as the unit of residency.

## 7. A first sketch to measure (proposed)

Like the kit's and the caves' sketches, `experiments/universe-sketch.mjs`, Node only, no viewer:

1. **A universe of kits**: D = 24, regions of D = 16 kits (a 256³ grid of them), placed by a hash with some empty, each with its own seed. Layered stores: a base of parts and specimens, a tail a region.
2. **Measure**:
   - the cut from a few eyes (a street inside a region, a rooftop, between regions, far above): how many regions it touches, and at which depths;
   - how many nodes of each it needs, against the region's whole;
   - region build time in a fresh store, with the base shared, against today's kit;
   - the base's share of a region's nodes (how much layering saves);
   - bytes per worker for the regions a view holds.
3. **Previews** from the CPU ray caster: a street with a neighbouring region in view, and the universe from far above (grey or not).
4. **Then caves as a second kind**: a D = 10 cave region among kits, with the build as its own job, to see what a slow region costs.

What it would tell us: whether a view's region count stays small (§3.4's guess), whether layering's sharing is real, and whether workers can rebuild regions from names fast enough. If those hold, the viewer work is §5's list in roughly that order.

## Questions

1. **Which universe** (§2)? A, one deeper kit (cheap, repetitive); B, a tiled universe of unique worlds (what you described); or C, a kit of worlds (B's regions, composed and turned like parts). My recommendation: B, with C later.

[BPT: B I agree tiled (or overlapped) ]

2. **Flat or full?** Regions side by side on a ground, a landscape of worlds where the kit's and the caves' gravity make sense. Or stacked in all three axes, a space packed full where you fly. The kit has a ground, the caves a sea level, and neither has a top.

[BPT: I think world tile placement can be a lattice or a plane, most likely they will be on a plane]

3. **What's in it, and how often?** Kits, caves and mountains, specimen fields, lattices, IFS monuments (the testbed rows at L = 8 are 65,536³ in a few hundred nodes). Uniform, or in districts? Rare landmarks (a D = 20 kit tower)?

[BPT: yes the universe of tiled worlds should support any .vdag ]

4. **How big is endless?** My recommendation: finite, D = 24 to start (16.7M voxels a side, about two hours across at street speed), D = 32 later if it isn't enough.

[BPT: D=24 is huge, and yes finite dimensions for each world but lattice of worlds could support what seems like endless ]

5. **Gaps between regions to start?** One empty chunk between regions keeps the apron and the seams inside a region (§5.3). Neighbours that touch come second.

[BPT: gosh the goal is seamless, but different lod's or D= settings for worlds poses some interesting challenges ]

6. **Unique or repeated?** With names, a repeated region costs nothing (the same descriptor is the same nodes). A universe could be a few hundred unique regions placed many times, or every region its own seed. Repeats are cheaper and look tiled; unique is what "packed full" suggests to me.

[BPT: instanced worlds or unqiue should support both ]

7. **Layers for the stores** (§3.3)? My recommendation: a shared base (parts, specimens, detail materials) and a tail per region, rebuilt from names in each worker.

[BPT: layers ]

8. **The far view's colour** (§5.4): a tint per region at coarse lods, so the universe from afar shows where the kits end and the caves begin?

[BPT: tints per region sounds fine ]

9. **Physics and entities**: in scope for the first universe, or after it streams?

[BPT: entities after we get it working, moving from world to world seems necessary eventually to make things seem like a whole place ]

10. **What massive means** (ifsandwhats.md Q2, still open): a universe is the moment to set targets. View distance, frame time on your Mac, memory. The engine's cost is per view, so these are what decide it.

[BPT: limited by memory and machine speed ]

11. **Start with the sketch** (§7)?

[BPT: perhaps start with simple world instancing with different transforms ]

## After the answers (2026-11-19)

The plan that follows from them is [universe-plan.md](universe-plan.md): worlds as instances with exact transforms, grounds lined up, and the demo of moving from world to world.
