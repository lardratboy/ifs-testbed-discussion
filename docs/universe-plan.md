# Universe plan: worlds as instances, from world to world (2026-11-19)

Your answers to [universekit.md](universekit.md)'s eleven questions, and to what came after (2026-11-19): tiled worlds, on a plane, any `.vdag` a tile, instanced and unique alike, layers for the stores, a tint a world in the far view, entities later. **The short-term goal is to show that we can move from world to world in a universe of worlds.** Start with "simple world instancing with different transforms". Exact turns first, and line the grounds up.

This is the plan for that. Nothing in it is built yet. It ends with four questions.

## The short version

- **A world is drawn as an instance: its own DAG, in its own frame, with a transform.** It is not baked into a universe DAG. A transform is scene-core's placement: a whole-voxel offset, one of the 48 turns, a power-of-two scale. It is the scene graph's third meaning, "overlay with a transform" ([scenegraph.md](scenegraph.md)), drawn at last.
- **A world drawn twice costs its chunks once.** The chunk cache is keyed by (world, chunk). Records stay in the world's own frame, and the vertex shader turns them, as it already does for the preview and the actors' bodies.
- **The cut runs over every instance at once**, with the eye mapped into each one's frame and **one heap for the whole forest**, so one budget is spent where it shows most. Splitting by distance over size gives the same answer in either frame, so worlds of different depths and scales each get the right lod with nothing added.
- **Grounds line up.** Each world kind says where its ground is, and the layout puts every ground at one height. Flat ground fills the rest of the plane as instances of a few flat worlds, never under a world that brings its own.
- **Walking across** is scene-core's `compositeWorld`, which already asks each world in its own frame.
- **The oracle:** instances that a bake could also make must draw **the bake's frame, byte for byte**. One world as one plain instance must draw today's frame, byte for byte.
- **Five steps:** the forest cut in Node; many worlds in the pool and the workers; the page drawing a fixed universe; walking across it; then a lattice made by a hash, endless to anyone flying it.

## 1. Why instances, not a bake

The world tool already puts worlds in a world: `bakeScene` unions a placement into the parent's DAG. For a universe that is the wrong road. Each measurement below is from [scenegraph.md](scenegraph.md) §11 or [scene-log.md](scene-log.md) §5:

| | bake into one DAG | instances |
|---|---|---|
| a turned copy | a new DAG all the way down (a turn pays most of a copy) | one uniform |
| an offset off the child's grid | cuts every node it crosses (a knight 2 voxels over costs 85% of a copy) | free |
| a hundred copies of a world | a hundred placements in the store, the colour field scanning them | one world, its chunks once |
| when worlds are made | all of them before the first frame | each world when it's needed (step 5) |
| size of the universe | the parent's D, and the ray path's float32 near D = 20 | each world's own D; the universe only sets the far plane |
| editing a placed world | yes, it's one DAG | not at first: an edit would change every copy |

Baking stays what it is: the way to make a placement part of a world (a knight in the kit), and the oracle for instances (§6).

## 2. An instance

```
instance = { world, at, turn, scale }   // scene-core's placement, checkPlacement's rules
  world   a key into the universe's worlds: 'kit:2', 'city:1', 'file:3', …
  at      the world's cube corner in whole universe voxels
  turn    one of dag-core's 48 Oh elements (the 24 proper ones by default)
  scale   2^scale universe voxels a world voxel (a power of two, negative too)
```

A universe is `{ worlds, instances }`. Each world appears once in `worlds`: its store, root, D, colour descriptor, and its ground (§4). It can be named by any number of instances.

The turns are exact on purpose, as you chose. With a whole-voxel offset, a quarter turn and a power of two, a box stays a box in every frame. So the cut, collision, occlusion boxes and the walker stay exact, with nothing approximated. An arbitrary angle would draw fine, but would end exact collision. It can come later as a drawn-only transform.

The mapping is `childFrame`'s (scene-core), written once in a new pure **`universe-core.js`**: `toLocal(inst, p)` takes a universe point to the world's voxels, `toUniverse` the other way, and `boxOf(inst)` gives the world's box in the universe. It imports dag-core and scene-core and nothing with a DOM.

## 3. The cut over a forest

Today `selectChunks(world, eye)` grows one tree from one root, in a heap ranked by `dist / size`, and stops at `maxChunks`.

**`selectForest(universe, eye, cfg)`** does the same over every instance's root at once:
- Each root chunk carries its instance. Its distance is measured from `toLocal(inst, eye)`, in the world's voxels.
- `dist / size` is the same number in either frame: a scale multiplies both, and a turn changes neither. So one heap ranks a near chunk of a small world against a far chunk of a big one correctly, and one `maxChunks` covers the whole universe.
- Every promise of `selectChunks` holds per instance: the cut is a partition of each world, and face neighbours differ by at most one lod. That is what the seam tail rests on.
- With one world and one instance at the identity, it is `selectChunks` exactly. The test holds it to that, key for key.

**Keys.** A chunk of the cache is `world/lod:x,y,z`. A chunk drawn is `instance/lod:x,y,z`, since two copies of one chunk sit in different places on screen (occlusion asks about each box separately). `keyOf` is unchanged. A universe adds the prefixes, and a plain world keeps today's keys.

**The cover** is `coverOf` per instance, unchanged, asked whether a chunk is resident by its world's key. Copies of a world share residency: a chunk made for the near copy is already there for the far one.

**The streamer** takes `setUniverse(universe)` beside `setWorld`. Its queue, admission, budgets and LRU work on world keys. Its pinned chunk becomes each world's top chunk, so every instance always has something to draw. **Edits are refused while a universe is set** (`setRoot` throws), so the edit transaction and the stamps keep one world each. The page's `B` gives the reason in `W.noEdit`.

**The minimum** is one chunk an instance: a far world is its top chunk. Under 1,024 chunks that allows about a thousand instances in view. Step 5 adds the horizon that drops the rest.

## 4. Grounds lined up

Each kind of world says where its ground is: a **datum**, the y a walker stands on at its edges. Each core exports its own, since only it knows:

| world | datum (to be checked by each core's test) |
|---|---|
| kit, grounded | 4 (solid for y < 4, edge to edge) |
| city | the road's top, a step below the sidewalks (ty = 0 is the ground layer) |
| flat ground (clay) | the slab's top, at the centre plane |
| dungeon | its top floor's floor (the top floor is roofless) |
| caves | sea level |
| scatter, hills | the crust's height at the edge (it varies; `groundOf` gives it) |
| a file, a shape, a lattice, a testbed row | **none**: it stands on the plane, its content box's bottom at the datum |

**The layout** (`planeOf` in universe-core) puts every datum at one universe height Y. It lays worlds out on a grid of cells of side 2^g, each world at an aligned spot in its cell. It turns worlds only about y by default (`Y_TURNS`), so a ground stays a ground. The other turns are there for worlds with no ground.

**Filling the plane.** Between and around worlds, the plane is flat ground: instances of flat worlds of side 2^k, a quadtree of them filling each cell around its world. Six or so flat worlds stand in for the whole plane. That's instancing earning its keep at once.
- **Not under a world that brings its own ground.** The kit's 4 voxels of ground lie exactly where the filler's top would be. Two coincident top faces in different colours would flicker, so the filler leaves a hole for it.
- **Under a world with no ground, it stays.** A knight's bottom faces and the filler's top faces lie in one plane but face opposite ways, so only one of them is ever drawn.

**What "seamless" means here.** No cracks, at any lod. A world's edge counts as empty to its own jobs ("a neighbour outside the world is empty", stream-core), so every world draws its own edge faces. Where two worlds touch, those faces are drawn and hidden: overdraw, never a hole, because cubes share no vertices. A lod jump at a world's border looks like one between two chunks inside a world. What can still show is the content: a city's road beside a kit's courtyard is a step, not a cliff, once the datums agree.

**Overlap** (you said "tiled, or overlapped"): two worlds on the same space are drawn as a union, and collide as one (`compositeWorld` already does). Where both have a face in exactly the same place, the two faces flicker. Not in the first universe. Question 2 is how overlaps should decide.

## 5. The draw

`renderView`'s raster loop already draws each chunk relative to the eye (`uOrigin`). For an instance:
- `uOrigin` is the chunk's corner less `toLocal(inst, eye)`, in the world's voxels, so the vertex shader's choice of three faces (`c[k] < 0`) is made in the world's frame, where it's right.
- A new `uTurn` (a mat3: the turn times 2^scale) takes the eye-relative point and the normal to the universe. For the identity it is the identity, and `1·x + 0·y + 0·z` is `x` exactly, so `facesSelftest` and every frame a test compares stay byte for byte. That gets checked, not assumed (§6).
- Gamut colour and fog use the instance's world (`uEyeN`, `uInvSide` per world). The **tint** you asked for (Q8) is a per-instance uniform mixed in from a coarse lod up, so a far view shows where the kits end and the caves begin.
- **Occlusion** asks about each instance's chunk boxes, turned into the universe. A turned box is still a box.
- **The far plane** is 4 × the universe's extent plus the eye's distance: the same arithmetic as now, with the universe's side for the world's. A universe of D ≤ 20 is what clay's flat ground already draws.
- **The ray path is off in a universe.** Raster only has been the default since 2026-11-09, and pages would need the cover tree to know about instances. `?ray=` says so.

**The pool and the workers** hold many worlds. `stream-pool.js` posts `{ type: 'world', id, snap }` once a world, and a job names its world. A restarted worker gets every snapshot again, as it gets every tail today. `chunk-worker.js` keeps a runner per world. Each worker holds every world's snapshot. That is fine for a fixed universe and is what layers (Q7) improve later.

**The HUD** names the world the eye is in (`kit:2, copy 3 of 5`) and the instances and worlds in view. That's the demo's "moving from world to world", made visible.

## 6. Tests

As for every step so far, the oracles come first:
- **`test/universe-core.test.js`** (Node): `toLocal` / `toUniverse` against `childFrame` and a dense stamp of `rotateOcc`, in all 48 turns and several scales. `selectForest` against `selectChunks` key for key (one identity instance), and against each instance's own `selectChunks` on its mapped eye (any instances, cap not binding). Each instance's cut a partition, face neighbours within a lod, the cap spent largest-first across the forest. `planeOf`'s datums all at Y, the filler and the worlds never overlapping, the filler leaving no gap. Each core's datum against its own voxels (solid below at the edge, air above). Then mutants of universe-core's text, the way every pure core has them.
- **`test/stream-core.test.js`**: simulated flights through a universe, every frame checked by `frameChecker` per instance (the cover a partition of each world, the cache keyed by world, one pinned chunk a world), and `setRoot` refused.
- **`universeSelftest()`** (`test/browser/universe.test.js`):
  - one world as one identity instance is today's frame, byte for byte, raster only;
  - **instances against their bake**: worlds placed apart, upright and turned, at eyes whose coordinates are exact in float32, must draw the frame of the same placements baked into one DAG (`bakeScene`, in a store of its own) at lod 0;
  - two copies of a world share their chunks (the cache's world keys);
  - every frame keeps the page's `invariants()` per instance;
  - then mutants of the page's wiring (`UNIVERSE_MUTANTS`), the scene-test way.
- **Walking** (step 4): walk-core's scenes on a universe of three worlds, a walk from one to the next and back, never inside, the datums meeting flush.

## 7. Steps

1. **`universe-core.js` and the forest cut** (Node only): instances, `toLocal`, `boxOf`, `selectForest`, `planeOf`, each core's datum; the streamer's `setUniverse`. The tests above, and the flights.
2. **Many worlds in the pool and the workers**, held by `stream.test.js`'s real workers: a universe of two worlds, one worker killed part way.
3. **The page draws a fixed universe**: `?world=universe:<seed>`. A demo universe: kits at a few seeds and depths, a city, the dungeon, the caves at D = 10, and the knight's file from the shelf four times at four turns, all on the plane with the filler. The shelf gets "add to the universe". The tint, the HUD's world name, `universeSelftest`. **This is the demo you asked for: fly from the kit to the city to the dungeon without a load.**
4. **Walking across worlds**: `compositeWorld` over the universe as the walker's world, the dungeon's secret doors as holes turned into the universe, the walker following the eye across a border. (actor-core works to D = 22, so a universe stays under that until positions become relative, universekit §6.)
5. **The lattice by hash**: `universe:<seed>` without a fixed list. A cell's world (kind, seed, depth, turn, or a shelf file) is a function of (i, j), with districts from a slow field, as you said ("a lattice of worlds could support what seems like endless"). Worlds are built as the eye comes near and dropped when it leaves (a new cache: regions, under a byte budget), with a horizon past which instances aren't drawn. The eye's origin rolls with it, so no coordinate grows.

After these, in the order you pick: **layers** (Q7: worlds of several seeds sharing parts, starting with the kit's ornament library, which is one library for every seed already), entities moving between worlds (Q9), a universe in a file (the parked `SCNE` section; you asked to discuss it again in convert.md), and overlaps.

## 8. What this leaves alone

- `bakeScene`, the world tool and the one log: a universe doesn't edit, and a world opened on its own edits as today.
- Every world kind's build: a universe builds each world the way `loadWorld` does now, one after another, with the toast.
- The ray path, the colour fields, the files.

## Questions

1. **The demo universe** (step 3): kits, a city, the dungeon, the caves and the knight four times. Is that the set, and should some worlds be scaled up or down (a D = 8 kit at ×4 beside a D = 10 city)?
2. **Overlaps**, when they come: a union drawn as both (flicker where faces meet), the later world winning inside its box (needs a cut in the draw), or baked into one world on the spot?
3. **What lies between worlds:** flat ground everywhere (as planned), or gaps of void you'd fly over?
4. **The endless lattice's worlds** (step 5): only the kinds a seed makes (kits, cities, dungeons, caves), or the shelf's files placed by the hash too?
