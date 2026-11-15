# Instant voxels: a regular 3D scene, shown as crisp voxels (a discussion starter, 2026-11-14; parked the same day)

*You asked, as pie in the sky: could a regular 3D scene stack (animations, collision detection and the rest) run as it always does, with what we've built voxelizing any scene into a crisp voxel look, at something like our D = 10 resolution?*

*This doc is my thoughts, and a first sketch so the thoughts have numbers. The sketch ([../experiments/instant-sketch.mjs](../experiments/instant-sketch.mjs)) skins a real animated glTF, voxelizes every frame of its walk, and holds its records to `expandChunk`'s. Everything about the GPU is reasoning and says so. Numbers from older notes are cited where they're used.*

*Recommendations are marked; §12 is the questions only you can answer.*

*Parked (2026-11-14), your call after reading §12: the questions made you ask what you'd use it for, and nothing came up. Nothing was built beyond the sketch. The questions wait, unanswered, for a use to bring it back.*

## The short version

- **Yes, and most of it is built.** The trick is to ask "instant" only of what moves. A scene is mostly things that never move, and those are a world file already: `convert/` turns a `.glb` into a `.vdag` in seconds, once. Everything after that (streaming, lods, walking, editing, actors) is what the viewer does today.
- **What moves is small.** A D = 10 scene is 1,024 voxels across. If that's 50 m, a voxel is 5 cm and a person is 37 voxels tall. A moving character is one 64³ chunk, not a world.
- **A crisp look puts a ceiling on resolution.** A voxel only reads as a cube at 4 to 6 pixels. So nothing on a 1,600-pixel screen ever needs more than about 300 voxels up its height, however detailed the mesh is. Live voxelizing never has to be big.
- **Measured: a skinned character 61 voxels tall is voxelized in 3.9 ms a frame**, one thread, plain JS, nothing clever (the goblin's walk, 8,274 triangles, 156 joints). 125 tall is 20 ms, 253 tall is 237 ms. The sketch's records are `expandChunk`'s, cell for cell and mask for mask.
- **The DAG is the wrong road for a frame that lives 66 ms.** Building a DAG from the frame and expanding it costs 5 to 7 times going straight from the grid to records. The DAG's place is everything that lasts: the static scene, files, lods, collision, and clips baked ahead.
- **A clip can be baked ahead: a flipbook.** The goblin's walk at 15 Hz is 20 frames: 0.7 MB of record buffers at 61 tall, 13.5 MB at 253. Then a frame costs nothing but choosing a buffer. A world file already holds several worlds sharing nodes, and the frames share about 30%.
- **The look is a real choice, and it decides the build.** One lattice for everything (a moving thing is re-voxelized, and "swims": a quarter-voxel move changes 16% of its shown voxels), or each thing voxelized once and moved freely (Teardown's way: smooth, but cubes at odd angles). My preference is one lattice, moves in whole voxels, poses at 12 to 15 Hz under a 60 Hz camera: stop-motion.
- **Collision is the easy half.** What you see is what you hit, because box against DAG is what `walk-core.js` and `actor-core.js` already do. An animation never changes what a character collides as, which is how every engine treats a capsule.
- **Voxelizing the whole scene every frame is possible and I wouldn't.** It throws away the cut, the lods and the cache, which are what make D = 10 to 20 drawable at all. It's a different renderer, on WebGPU compute.
- **Recommended:** five steps (§11), each small, none needing anything outside core WebGL2. The first is a clip in a world file. The third is the live road, `instant-core.js`.
- **Parked (2026-11-14).** No intended use yet, so no reason to build. If one comes, start from §12's first question, the look; most of the rest follows from it.

---

## 1. What the question splits into

"A regular stack with a voxel look" means the simulation stays continuous and the picture is quantized. Meshes, bones, clips and physics proxies live in floating point, as in any engine. Only the last step differs: where an engine would rasterize triangles, this draws the cubes those triangles touch.

How hard that last step is depends entirely on how a thing moves:

| a thing that… | example | how it becomes voxels | cost a frame | built? |
|---|---|---|---|---|
| never moves | the level, buildings, terrain | voxelized once, into the world's DAG | none | **yes**: `convert/`, `mesh-vdag.mjs`, the viewer |
| moves rigidly, on the grid | a lift, a door sliding, a crate carried | voxelized once, placed at a whole-voxel offset and one of 48 turns | none | mostly: scene-core's overlays, the preview's draw, actors' bodies |
| moves rigidly, freely | a tumbling crate, a swinging door | once, drawn off the grid (§3 B), or re-voxelized as it turns | none, or a live frame | no |
| deforms by a clip | a walk cycle, an idle | every frame of the clip voxelized ahead: a flipbook | none | no (the sketch does it) |
| deforms by nobody's plan | blended clips, ragdolls, IK, cloth | voxelized live | 2–20 ms a thing (§6) | no (the sketch does it) |

So the word "any" in "any 3D scene" has two meanings. Any *content* is nearly here: a `.glb` with a level in it becomes a world today. Any *motion* is the open part, and it's the bottom two rows.

One gap sits under both: **glb-core reads no skins and no clips.** `glbMesh` places meshes by their nodes and stops. The sketch's reader for joints, weights, inverse bind matrices and animation samplers is about 120 lines of pure JS, and the pose and skin of the goblin take 0.25 ms a frame, so nothing about it is hard. It's just not written where the importer can use it.

## 2. What D = 10 means for a scene

Our D = 10 assets (the knight) are one object 1,024 voxels tall. A D = 10 *scene* is a whole place 1,024 voxels across, which is a different thing:

| the scene is across | a voxel | a 1.8 m person |
|---:|---:|---:|
| 25 m (a room and a corridor) | 2.4 cm | 74 voxels |
| 50 m | 4.9 cm | 37 voxels |
| 100 m (a level) | 9.8 cm | 18 voxels |
| 200 m | 19.5 cm | 9 voxels |

Teardown, the game most people picture for this look, uses 10 cm voxels as I understand it: the 100 m row. And nothing ties a scene to D = 10: the streamer flies D = 20, so a 200 m level at 5 cm is D = 12, which a level asset already builds at (SwampB: 2.6 s and 86,781 nodes at D = 10, 15.7 s and 703,281 at D = 12, [colororgeneralfields.md](colororgeneralfields.md) §3).

**The crisp look bounds the resolution of anything live.** A voxel has to cover 4 to 6 pixels before the eye reads a cube and not a noisy mesh. On a 1,600-pixel-tall screen that's 270 to 400 voxels up the whole view. A character filling the screen needs about 256 voxels of height and no more. Further away it needs fewer, and the right number is the world's own: draw it at the lod the cut draws the ground it stands on, so its cubes are the size of the cubes round it.

That's why the sketch stops at 256³, and why the D = 10 knight (2.2 million shown voxels, [glb-colour-log.md](glb-colour-log.md) §1) is not a live target and doesn't need to be: at the distance where all of it is on screen, its voxels are a pixel and a half.

## 3. The look: one lattice, or cubes at any angle

This is the choice that decides most of the rest, and it's a matter of taste.

**A. One lattice.** Every cube on screen sits on the world's grid, always. A thing that moves is voxelized again where it now is. Nothing is ever at an odd angle. This is the strict reading of "crisp", and it's what re-voxelizing gives.

Its trap is **swim**. Slide a shape a fraction of a voxel and its voxel set changes, though the shape didn't. Measured on the goblin, one pose moved along x (§6.1, table 4):

| moved by | shown voxels that change |
|---:|---:|
| ¼ voxel | 15–17% |
| ½ voxel | 30–34% |
| 1 voxel | none in its own frame: the same cubes, one cell over |

So a character drifting slowly boils. The cure is the pixel artist's: **move in whole voxels.** At a walk (1.5 m/s) on 5 cm voxels that's 30 voxels a second, a hop every other frame, which the eye joins up. Then translation costs nothing and changes nothing, and only turning and deforming make new voxels.

And those can be slow on purpose. **Poses at 12 to 15 Hz under a 60 Hz camera** is stop-motion, the look of a claymation film or a sprite animated on twos. It's cheaper by four and I think it's better: a pose held for four frames is crisp for four frames.

**B. Rigid pieces, moved freely.** Each thing is voxelized once in its own frame and then moved and turned like any rigid body. Motion is smooth and free. The cubes are still cubes, but a tumbling crate's are at whatever angle it's at, off the world's grid. This is Teardown's look. Our fliers are a mild case of it: bodies turned by the 24 rotations only, but placed to 1/256 of a voxel.

**C. Puppets.** A character is a dozen rigid voxel pieces, one a bone, each moved by its joint: Minecraft's mobs. Smooth, almost free, and no skinning at all. Joints gap or overlap, which is the style.

They mix. I'd take **A for characters** (whole-voxel moves, stop-motion poses), and for rigid things **the axis-aligned part of B**: whole-voxel offsets and the 48 turns, which is exactly what a scene-core placement is. A crate that tumbles freely is the one case that forces a choice between B's odd angles and A's live voxelizing, and it can wait for physics (§7).

## 4. What's built already

| the stack's part | what we have | where |
|---|---|---|
| a scene file | `.glb`: meshes, nodes, materials, textures. **Not** skins or clips | `experiments/glb-core.mjs` |
| the static scene as voxels | exact conservative voxelization with baked colour, in a page | `convert/`, `bakeDepth` |
| drawing it | the streamer: the cut, lods, the cache, occlusion | `stream-core.js`, the viewer |
| the player | walking with gravity, steps and jumps, in any world | `walk-core.js` |
| other movers | fliers colliding as boxes, at 1/256 voxel, order-free | `actor-core.js` |
| drawing a small moving voxel thing | a record buffer a body, turned and placed by uniforms, one draw | `body-core.js`, `BODY_VS` |
| a world inside a world | placements by offset, turn and scale, baked or as overlays that collide | `scene-core.js` |
| drawing a placed child before it's baked | its records at a lod, turned by uniforms | `drawPreview`, `previewMap` |
| the world changing | edits as transactions, undo, a flip in a few frames | `edit-core.js`, `log-core.js`, stream-core §3 |
| many worlds in one file, sharing nodes | `writeVdag(worlds)` | `vdag-core.js` |

The record is the thing to notice. Four bytes (a Morton cell in a 64³ chunk, six face bits) and a colour word is all the raster shader wants, and it doesn't care where they came from. A chunk job makes them from the DAG. `bodyRecords` makes them from a dense 16³. A voxelizer can make them from triangles. **The drawing half of instant voxels exists; it's the body path.**

## 5. The static scene: not instant, and it shouldn't be

A level is voxelized once, when it's imported or when it loads. The helmet and the barbarian take 4.5 and 14.6 s for five depths in the convert page ([convert.md](convert.md)); the level asset is 2.6 s at D = 10. That's exact (winding numbers, a dense oracle at D = 8) and it bakes the texture into a word a skin voxel.

It isn't instant, and making it instant would buy nothing: the result is a world, and a world is what gets everything else. It streams. It has lods. A walker stands on it. It can be dug into, which no mesh level can. Voxelizing it again every frame would produce the same voxels sixty times a second and none of that.

What the importer would need for whole scenes, as against single assets:

- **Which nodes are static.** A node no clip touches and no skin uses goes into the world. The rest become movers. That's a reading of the file's animations, plus a way to overrule it.
- **A scale.** Today's fit puts an asset at 92% of the cube. A scene wants "a voxel is 5 cm" and a D that follows.
- **Instances.** A level places one mesh many times (SwampB: 49 meshes placed 371 times). Voxelized separately and placed by `bakeScene`, copies on the same 2^k grid share their nodes; off it they don't ([scenegraph.md](scenegraph.md) §3.1). Voxelizing the whole level in one go, as now, ignores the question and is fine.

## 6. Things that move

### 6.1 The sketch's numbers

`node experiments/instant-sketch.mjs`: `goblin_animations.glb` (from `test-3d-models/convert/`, not ours to publish), 8,274 triangles, 5,329 vertices, one skin of 156 joints. Its walk is 1.33 s. The box is fitted to the whole clip's bounds with a voxel of air round it, and stays put while the goblin moves in it. M2 Max, one thread, Node 22, at a load average of 4, so read the times as within a factor of two.

**Table 1. A frame, live** (median ms of 24 frames across the clip):

| box | tall | shown voxels | pose | skin | voxelize | flood | records | **total** | **shell only, no flood** | records + words |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 64³ | 61 | 4,825 | 0.10 | 0.12 | 1.71 | 1.58 | 0.38 | **3.89** | **2.31** | 38 KB |
| 128³ | 125 | 20,217 | 0.12 | 0.13 | 4.88 | 13.0 | 1.86 | **20.0** | **6.99** | 158 KB |
| 256³ | 253 | 88,286 | 0.12 | 0.13 | 18.5 | 207.9 | 10.4 | **237.0** | **29.1** | 690 KB |

The stages:

- **pose, skin**: the clip sampled, 156 joint matrices, every vertex blended from four joints. A quarter of a millisecond whatever the box.
- **voxelize**: each triangle marks the cells it touches (conservative: Schwarz and Seidler's test, the triangle's plane and nine edge functions against the cell). Held to a second test, the triangle clipped by the cell's six planes: 21,550 touches agree at n = 32, none differ.
- **flood**: outside air from a corner, so what it doesn't reach is solid. This is the naive part: it visits every air cell, 16 million at 256³. A flood that skips empty 4³ blocks would be several times faster. I haven't written it.
- **records**: for each marked cell, the face mask from its six neighbours and the Morton cell, packed as chunk-core packs them.

"Shell only" skips the flood and draws the shell's inside faces too: 1.4 to 1.7 times the quads (278,572 against 160,498 at 256³), all of them hidden.

**Table 2. The same frame through the DAG** (`fromDense`, then `expandChunk` for each chunk, lod 0):

| box | nodes | chunks | `fromDense` ms | `expandChunk` ms | records | same as the direct road |
|---|---:|---:|---:|---:|---:|---|
| 64³ | 625 | 1 | 1.24 | 0.62 | 4,874 | yes, every chunk |
| 128³ | 2,075 | 8 | 6.34 | 4.16 | 20,602 | yes, every chunk |
| 256³ | 7,278 | 30 | 48.9 | 27.5 | 88,944 | yes, every chunk |

(One frame, 37% of the way through the clip; table 1's counts are another frame's.) Two things. The direct road's records are the engine's, as sets of (cell, mask), on every chunk: the sketch stops otherwise. And the DAG road costs 1.9, 10.5 and 76 ms where the direct records step costs 0.38, 1.86 and 10.4: **5 to 7 times**, for a structure thrown away a frame later.

**Table 3. A flipbook**: the walk at 15 Hz, 20 frames, each a world:

| box | nodes, each frame alone | nodes, one store | shared | chunks | distinct chunks | as record buffers |
|---|---:|---:|---:|---:|---:|---:|
| 64³ | 12,494 | 8,464 | 32% | 20 | 20 | 0.7 MB |
| 128³ | 41,339 | 29,969 | 28% | 158 | 154 | 3.1 MB |
| 256³ | 145,511 | 97,679 | 33% | 598 | 595 | 13.5 MB |

**Table 4. How much changes** (voxels solid in one and air in the other, as a share of the shown voxels):

| box | a 15 Hz frame to the next | a 60 Hz frame to the next | the same pose moved ¼ voxel | ½ voxel |
|---|---:|---:|---:|---:|
| 64³ | 70% | 20% | 17% | 34% |
| 128³ | 123% | 36% | 16% | 32% |
| 256³ | 220% | 69% | 15% | 30% |

(Over 100% because a swinging limb sweeps volume, and volume grows faster than the shown surface.)

### 6.2 What I read from them

- **Live is cheap at the sizes §2 says matter.** A 61-voxel character is 3.9 ms. At 15 Hz poses a worker has 66 ms a tick, so about 17 such characters a worker with nothing optimized, or three at 125 tall. On the main thread at 60 Hz, one is a quarter of the frame, so it belongs in a worker.
- **253 tall isn't live as written**, and the flood is why (208 of 237 ms). Shell only, it's 29 ms. With a better flood my guess is 40 to 50 ms: live at 15 Hz for one or two hero characters. A guess.
- **The voxelizer itself has slack.** It allocates nine small arrays a triangle and tests every cell of a triangle's bounds. At 61 tall only 6% of triangles fit in one cell, so nearly all take the slow path. I'd expect two to four times from an afternoon's work, and haven't done it.
- **There's nothing to update incrementally.** A fifth to two thirds of the shown voxels change every sixtieth of a second, and at 15 Hz most or more than all of them. A frame is a new buffer: 38 KB at 61 tall, 690 KB at 253. That's small beside a chunk flip (0.5 to 4 MB, [scene-log.md](scene-log.md) §5).
- **Frames share nodes but not chunks.** One store holds the clip in about 30% fewer nodes than twenty stores would, yet 595 of 598 chunks are distinct. So hash-consing helps a flipbook's *file*, and does nothing for its *buffers*: every frame's records are its own.
- **A flipbook is small.** 0.7 MB for a walk at 61 tall. A character with ten clips of that length is 7 MB of GPU buffers and no work a frame.

### 6.3 Three roads

**Flipbooks (recommended first).** At import, every frame of every clip is voxelized by the exact importer, colour baked, and written as one world a frame into one `.vdag`. At run time a frame is a buffer. It suits anything whose poses are known ahead, which is most of what a character does. It can't blend two clips, aim a head at a target or fall down stairs.

It's also where the DAG earns its place among moving things. A frame that's a world has lods (a far character drawn from the frame's own coarse cells, by the any rule), baked colour with exact coarse means, a file format that already shares nodes, and a `dagWorld` if anything ever needs to ask what's solid in it.

**Live, on the CPU (recommended second).** The sketch's road, in a worker: posed triangles in, records and words out, no DAG. A pure module, so it gets a dense oracle and mutants like everything else. It handles any pose, including ones nobody planned.

Its lod is free. A triangle touches a coarse cell exactly when it touches one of the cell's eight children, so **voxelizing at half the resolution is the any rule applied to the shell**. A far character is voxelized in a 32³ box at a quarter of the cost, and its cubes match the world's at that distance.

**Live, on the GPU (not recommended yet).** Not measured; this is from what I know of the API.

- *In core WebGL2.* There are no geometry or compute shaders, shaders can't write to images, there are no logic ops, and integer targets don't blend. That rules out the well-known one-pass tricks (XOR slicing, conservative rasterization through a geometry shader). What's left is drawing the mesh once a slice, each slice clipped to its slab, into an atlas or the layers of a 3D texture: 64 draws for a 64³ box, three times that to catch triangles edge-on to the slicing axis. The mesh's own vertex shader does the skinning and its own material gives the colour, which is the attraction. The cubes then come from the texture by a fetch in the vertex shader, or the bytes are read back a frame or two late. It isn't conservative, so thin things flicker.
- *In WebGPU compute.* Everything is possible: triangles binned into a sparse voxel list with atomics. [computedags.md](computedags.md) found compute exact in three browsers and fast, and readback cheap enough to feed this renderer. It's the road if there are ever thousands of live things. It's also a second platform beside the first, which you've said to avoid until something needs it.

At a few milliseconds a character on the CPU, nothing needs it.

### 6.4 Drawing them

A mover is a body: one buffer, one draw, placed by a uniform, in the raster target after the occlusion queries and before the ray pass, exactly where fliers are drawn now. What changes:

- **A body is up to a chunk, not 16³.** The Morton cell has 18 bits, so 64³ fits one buffer. A bigger thing is several buffers, which the preview already does (`aChunk`).
- **A body has frames.** A flipbook is a buffer a frame (or one buffer and an offset). A live body's buffer is rewritten when its worker answers.
- **A body has a lod**, the cut's at the place it stands.
- **One draw an actor is today's limit** ([actors-log.md](actors-log.md) step 3 says so): fine for dozens, to be watched at a thousand.

A mover never hides a face of the world, and the world never hides a face of a mover. A goblin standing on a floor draws its soles and the floor draws under them. That's a few hundred quads of overdraw and it keeps the two apart, which is what lets a chunk's records stay a function of its stamp.

## 7. Collision

The regular stack's collision can come two ways.

**Voxel-native (recommended).** Everything collides with the voxels that are drawn. The static world is a `dagWorld`: is anything solid in this box, 3 to 5 µs a question and 10 to 13 µs for a box swept 8 voxels ([computedags.md](computedags.md) §7). `walk-core.js` walks any world that way, with gravity, steps and jumps; `actor-core.js` moves a hundred fliers in 0.2 to 0.5 ms a tick. A mover collides as a box, and its clip never changes the box, which is what a capsule is in any engine. Movers against movers are boxes against boxes. Rigid overlays (a lift you can stand on) are `compositeWorld`, measured at 1.3 times a baked world ([scenegraph.md](scenegraph.md) §11.2).

What you see is what you hit, to the voxel, and it's built.

**A physics engine on proxies.** Rigid bodies that tumble, stack and break want a real solver, and none of ours is one. It would run on boxes and hulls as usual, with the voxel world handed to it as boxes near each body (full DAG nodes *are* boxes). That brings §3's choice back: a tumbling crate is either B's cubes at an angle or a live voxelization every frame it turns. And it's a dependency, where the repo has none.

There's a loop worth naming for later, because every piece of it exists. A thing at rest is baked into the world (`bakeScene`: 6 ms for a snapped repeat, 130 to 344 ms for a first knight, a flip of 4 to 30 chunks). A piece of the world that starts to move is erased from it and becomes a mover. Static to dynamic and back is Teardown's destruction, and here both directions are an edit.

## 8. Colour

- **Static scene**: baked words, a skin voxel each, as the importer does now.
- **Flipbooks**: the same, a frame. The knight's D = 8 skin is 229,788 words, 0.9 MB raw a frame; at 61 tall it's a sixteenth of that. The texture stays stuck to the mesh as the mesh moves through the grid, so a stripe on a sleeve travels with the arm.
- **Live**: each marked cell remembers a triangle that marked it; its word is the texture at the cell's nearest point on that triangle. The sketch writes a stand-in word and doesn't sample a texture, so this cost isn't in table 1. The exact nearest-triangle bake was 1 to 3.6 s for a D = 10 mesh ([colororgeneralfields.md](colororgeneralfields.md) §4), far too slow; the live one isn't exact, and takes whichever triangle got there first unless it's told to pick.
- **Coarse lods of a live thing** are voxelized coarse, so a cell's colour is one sample, not a mean of its children. On the world that distinction took work to get right ([attrs-findings.md](attrs-findings.md)); on a goblin thirty voxels tall I doubt it shows.

## 9. The pie in the sky proper: everything, every frame

The full dream is no import at all: hand over triangles each frame, get voxels.

The arithmetic says why not. A D = 10 scene's shown surface is millions of voxels: the level asset alone is 2.13 million solid voxels at D = 10, nearly all of them thin sheets and so nearly all shown. The viewer's own measurements say 5.6 million cubes take 22 to 32 ms just to *draw* in Chrome ([vdagssao.md](vdagssao.md) §5). So before a single triangle is voxelized, the frame is spent.

What makes D = 10 to 20 drawable is that the world holds still. The cut picks what's worth drawing, lods shrink the far field, the cache keeps what was made, occlusion skips what's hidden. Each of those is a memory of earlier frames. A renderer that voxelizes everything every frame has none, so it has to voxelize *per view*: nested grids round the eye, each twice as coarse, refilled as the eye moves. That's how voxel-based global illumination does it, and it needs compute shaders to be fast.

It can be built. It would be a second renderer on a second platform, and the vdag would shrink to a file format for the parts that didn't need it. Splitting the scene into what stays and what moves gets the same picture and keeps everything.

## 10. Traps I can see from here

- **Conservative is fat.** A cell is marked if a triangle so much as touches it, so a mover is up to a voxel thicker than its mesh on every side. At 253 tall nobody will see it. At 18 tall a goblin's arm is two voxels where the mesh says one. Centre sampling is thinner and flickers. The importer has both modes; a mover probably wants conservative, with the mesh's own proportions drawn for it.
- **Thin open things** (capes, cards, hair) have no inside, so the flood finds none, and they're one voxel thick from both sides. Fine, and it means the flood is optional for them.
- **A lod change pops.** A character crossing from lod 0 to lod 1 halves its resolution in one frame. The world does too, and the streamer has seams and fallbacks for it; a mover has only the pop.
- **A mover in the ray path.** Fliers are raster only and the ray pass stops at their depth, so this works today. It's also why the ray path can't draw movers itself without more work.
- **Time.** A flipbook at 15 Hz and a camera at 60 need a rule for which frame is showing, and that rule must not depend on the frame rate, or two machines see different poses. Actors already tick at a fixed 60 Hz; a pose is a function of the tick.
- **A clip that travels.** Some walk cycles move the root. The sketch's box is fitted to the whole clip, so a travelling walk would get a long box and a small goblin. Root motion wants taking out at import and handing to the mover as whole-voxel steps.
- **Blending is where flipbooks end.** Two clips mixed 30/70 is a pose in neither book. Either the look forbids blending (cut between clips, which stop-motion does anyway) or that's what the live road is for.

## 11. A build order to argue with

Each step is small, stays in core WebGL2, and leaves every existing frame as it was.

1. **A clip in a world file.** Skins and clips in glb-core, with a fixture of its own (two joints, positions worked out by hand). `mesh-vdag.mjs --clip=Walk --fps=15`, and the convert page after it, write one world a frame. The viewer opens it as shelf worlds, so the frames can be stepped through by hand. No new drawing.
2. **A flipbook body.** An actor whose body is a clip: body-core holds a buffer a frame, a chunk in size; the pose is a function of the tick; the mover steps in whole voxels. The first thing worth seeing is the walker in third person as a goblin, in the dungeon.
3. **`instant-core.js`, the live road.** Posed triangles to records and words, pure, held to a dense oracle and to `expandChunk` as the sketch is, with mutants. A worker runs it at the pose rate. First use: a pose no clip holds, say a head that looks at the camera.
4. **Rigid movers.** A world placed in a world that moves: a lift, a door. Scene-core's overlay drawn by the preview's shader, colliding through `compositeWorld`. [scenegraph.md](scenegraph.md) §11.3 and §11.4 are its plan.
5. **Resting and waking.** A mover that stops is baked; a piece that's knocked loose becomes a mover.

Not planned: voxelizing on the GPU, a physics engine, voxelizing the static scene at run time.

## 12. Questions for you

*Unanswered: parked before they were (2026-11-14). A use for the idea is the question before these.*

1. **Which look?** One lattice with whole-voxel moves (A), free rigid cubes at any angle (B), puppets (C), or a mix? My preference is A for characters and the axis-aligned part of B for things. This decides more than any other answer.
2. **Stop-motion?** Poses at 12 to 15 Hz under a smooth camera, as a style. Or should a pose change every frame?
3. **What does D = 10 mean to you here?** A scene 1,024 across, with people 18 to 74 voxels tall? Or characters as fine as the D = 10 knight, which is a different project and, by §2's argument, one the screen can't show?
4. **Is a clip enough?** If characters only ever play clips, flipbooks cover it and step 3 can wait. If you want blends, ragdolls or anything that reacts, the live road is the point.
5. **What is "the regular stack"?** Our own reader for glTF scenes and clips, with no dependency, as everything here is? Or a real engine beside the viewer (three.js for the scene, a physics library), with us as its display?
6. **Collision.** Are boxes against voxels enough (what walking and fliers do)? Or is tumbling rigid-body physics part of the dream?
7. **What should the first thing on screen be?** I'd pick the goblin walking through the dungeon in third person.
8. **Where does a scene come from?** One `.glb` holding level and characters, split by which nodes are animated? Or a level file and character files brought together in the viewer, as shelf worlds are now?

---

## How far to trust this

| | |
|---|---|
| **Measured today** | Tables 1 to 4, on one asset and one clip, one thread, a loaded machine. The direct road's records equal `expandChunk`'s on every chunk at three sizes. The voxelizer agrees with a second triangle/box test on 21,550 touches |
| **Read from older notes** | Import times, the level's sizes, cube draw times, box probes, bake and flip costs, overlay collision |
| **Reasoned, not run** | Everything about GPU voxelizing in §6.3 and §9. That a better flood brings 253 tall to 40–50 ms. That the voxelizer has two to four times in it. The workers' budgets (table 1 divided into a tick) |
| **Not looked at** | Live colour from a texture. How any of it looks: no frame of a voxelized goblin has been drawn. Any asset but the goblin |
| **Taste** | §3, and the whole-voxel and stop-motion recommendations |

## Reproduce

```
node experiments/instant-sketch.mjs                        # ~45 s, prints the four tables
node experiments/instant-sketch.mjs --clip=Run --sizes=64,128
node experiments/instant-sketch.mjs --asset=<file.glb>     # any .glb with a skin and a clip
```

It needs `test-3d-models/convert/goblin_animations.glb`, which is gitignored; without it, it says so and stops.

**Would change (nothing has):** `experiments/glb-core.mjs` (skins, clips), `experiments/mesh-vdag.mjs` and `convert/` (a clip's frames), `body-core.js` and the viewer's `drawActors` (bodies with frames), a new `instant-core.js`, and for step 4 `scene-core.js`'s overlays in the viewer.

**Read for this:** [scenegraph.md](scenegraph.md) (§3, §4, §11), [actors.md](actors.md) and [actors-log.md](actors-log.md), [computedags.md](computedags.md), [convert.md](convert.md), [colororgeneralfields.md](colororgeneralfields.md) §3, [glb-colour-log.md](glb-colour-log.md) §1.
