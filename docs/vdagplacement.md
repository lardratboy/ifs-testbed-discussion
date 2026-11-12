# Placing a .vdag anywhere, turned any way (2026-11-10)

A discussion, not a plan yet. Nothing in the engine or the viewer changed. The numbers come from one new print-only sketch, `node experiments/placement-sketch.mjs` (~2 min; the D = 12 scatter rows are `--only=ab --D=12`, ~2 min more, run with an 8 GB heap), which calls scene-core, scatter-core and edit-core unchanged.

**What you asked:**

1. Drop shelf worlds into worlds other than the kit: hills, and hills with specimens (the scatter).
2. Shouldn't the scatter's specimens already be added that way?
3. Flat ground should take drops too.
4. The other rotations, not only the four about y.

**Short answers:**

- **Any world with a named colour can take drops.** A world needs three things (§1). Hills has two of them already and needs about a line. The scatter needs the import the kit got, which is 0.03 s at D = 10 and 1 s at D = 12. Flat ground has everything, but its tool is blocks, so it needs a rule for which tool a world gets (§2.2).
- **The scatter's specimens are placements already, in everything but the code path.** Hills plus one `bakeScene` placement a specimen, from the scatter's own table, gives **the same root id** as the scatter's build at D = 10, 11 and 12 (§3). But building it that way is 3.3–3.9× slower and one thread, because every specimen is unique and off the grid, which is the case scene-core's memos can't help. I'd keep the build and make the equality a test.
- **All 24 turns work below the page today.** scene-core takes any of the 48. The viewer offers four. What's to decide is the keys and what they mean (§5). The 24 turns are six "which way is down" times four spins, which suggests a mode where the child's underside follows the face you aim at.
- **The finicky drop has one measured cause** (§4): a drop on a top face *stands* on it, and a drop on a side face *hangs* centred on it. On hills at a low pitch 28% of aims hit a side face (a one-voxel riser), where the copy lands 45% buried, and one pixel of crosshair movement changes the face 15% of the time. In the kit 69–82% of aims hit a side face. On flat ground none do. So **flat ground is the control**: if drops feel right there, the face rule is the problem.

## 1. What a world needs to take drops

Three things, all of which the kit got in step 4 of [scene-plan.md](scene-plan.md):

1. **A store that interns, on the main thread.** A bake makes nodes. A `storeView` can't.
2. **A named colour to fall back on.** `sceneField(store, base, list)` asks the parent's field wherever no child is solid. It throws on a parent with no colour, and on a parent with `mean` (a baked parent).
3. **A scene log and a tailer made with the snapshot** (`newSceneEdit`), so `W.edit.kind` is `'scene'`.

Everything else is the world's own and doesn't care what the parent is: `pick`, `dropAt`, the log, `setRoot`'s paint, the tail, the workers' scene table, the ghost, undo.

| world | store on the main thread | named colour | poses in the tail | `W.edit` today | what's missing |
| --- | --- | --- | --- | --- | --- |
| kit | real (identity import, step 4) | yes | yes | scene | nothing |
| a shape (hills, sphere, …), D ≤ 12 | **real already** (`fromField` in the page) | yes | yes, to 300,000 nodes | none | `newSceneEdit` |
| a testbed row | real already (`fromRadix4`) | yes | yes | none | `newSceneEdit` |
| clay, flat ground, D = 20 | real already | yes | no | **blocks** | the tool rule (§2.2) |
| scatter | a view (the assembler's pruned keys) | yes | no | none | the identity import, then `newSceneEdit` |
| lattice, caves | a view | yes | no | none | the same |
| a file with a named colour | a view | yes | as its kind | none | the same |
| a file with baked colour (the knight) | a view | **`mean`** | – | none | `sceneField` refuses it; see CLAUDE.md's `editedField` note |
| a file with no colour | a view | **none** | – | none | a base field (the gamut would do) |

So the rule could be general: **every world with a named colour gets the world tool.** The page wouldn't know hills from the scatter.

## 2. World by world

### 2.1 Hills (any shape)

The store is real already. Giving it `newSceneEdit(store, root, counts, classes, keys)` is the whole change.

Measured by the page's path (pick down, `dropAt`, the scene log) at D = 10:

- the knight's first drop is a 286 ms bake and 10,165 new reachable nodes, the same as in the kit;
- **the tail is 241 ms**, because a shape world keeps poses and the tailer classifies every new node. That's the kit's first-drop stall (scene-log §5.5 Q2, "leave it until it annoys"). It comes along to every world with poses. Hills at D = 12 is 228,490 nodes, under the 300,000 where the page stops making classes, so it has them too.
- a second copy on the 16 snap is 11% of the first. The ground under it is at another height, so contact differs. On a flat roof in the kit it was free.

### 2.2 Flat ground and clay

This is the best parent there is for a drop:

| on flat ground, D = 20 | bake ms | store + | root + | tail ms | a second copy, snapped | a third, on the voxel snap |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| a specimen (64³) | 66 | 4,157 | 2,515 | 1.1 | 0.2 ms, 18 nodes (1%) | 54 ms, 2,160 (86%) |
| the D = 8 knight | 334 | 30,795 | 10,667 | 2.8 | 0.7 ms, 41 nodes (0%) | 284 ms, 9,042 (85%) |

- **A snapped copy is free**, because the ground under every copy is the same and y is the same.
- **No pose stall.** Clay is poseless, so the tail is 3 ms where hills and the kit pay 240.
- **Every aim lands on a top face** (§4), so the landing rule never flips.
- D = 20 costs the bake nothing: it's the child's cost, whatever the parent's depth.

**What's in the way is the tool.** Flat ground is a clay world, its `W.edit.kind` is `'blocks'`, and blocks and drops in one world are refused until one log orders both (scene-plan §4 Q3; stream-core's runner refuses it). Three ways:

- **A. The tool is chosen while the log is empty.** `Tab` switches a clay world between blocks and worlds until the first edit, and after it `Tab` says why it won't. Undo everything and it's free again. The tailer is made once with both logs, and one of them is always empty, so the runner's refusal never fires. This is small.
- **B. One log for both** (Q3's real answer). An op is a block or a drop, the latest op over a voxel wins its colour, and undo is one stack. Then you could carve a dropped knight, which is the fun part. It's a step of its own: the log, the follower's table, `editedField` over `sceneField` or one field for both, and the mutant suites of both logs.
- **C. A second flat world that's for scenes.** A menu entry. I wouldn't.

I'd do A now and B when you want to carve what you dropped.

One trap for B, already in CLAUDE.md: `editedField` wraps a field without its `mean`. That matters the day a *baked* world is the parent. It doesn't here, since clay's colour is named.

### 2.3 The scatter (hills and specimens)

The assembler hands the page pruned keys as a view. The kit's fix carries over unchanged: import them into a `createStore()` and check that every node kept its id.

| world | nodes | import ms | ns a node | keys MB | ids |
| --- | ---: | ---: | ---: | ---: | --- |
| the kit, D = 14 (scene-log §4.2) | 6,261 | 1.4 | 220 | 0.2 | every id kept |
| scatter, D = 10 | 113,004 | 31 | 270 | 3.9 | every id kept |
| scatter, D = 11 | 432,230 | 124 | 286 | 14.8 | every id kept |
| scatter, D = 12 | 1,643,104 | 994 | 605 | 56.4 | every id kept |

- **At D = 12 it's a second on the main thread.** The build is already many seconds with a toast, and the page already stops there to prepare the nodes for the chunk workers, so I'd do it at install, as the kit does. The alternative is to import when `B` is first pressed. That saves the second for people who never edit, but then the tailer isn't made with the snapshot, and CLAUDE.md's rule about that exists for a reason. A lazy import is possible (a view can't have grown in between), only more to get right.
- **No pose stall**: the scatter is poseless. The knight's tail is 1.9 ms.
- **A drop can stand on a specimen.** In the sketch's run the second copy came down on one of the scatter's own specimens, 46 voxels over the ground. It's just more world to the pick.
- The lattice and the caves are the same change. The caves' D = 10 world is 83,692 nodes.

**Not kept across a rebuild.** A new seed, or a kit control that rebuilds the world, starts a new world with no drops, as in the kit today. `SCNE` is what would carry them.

## 3. Are the scatter's specimens placements already?

In everything but the code path, yes. The scatter's table is a placement list: a row is (recipe, turn, x0, y0, z0), which is (world, turn, at). Its colour field is a scene field written for one child a cell. Its `restingY` is a landing rule. It was built before scene-core existed.

**The check** (sketch section a). Build the scatter its own way. Then, in another store, build hills with `fromField` and call `bakeScene` with one placement a specimen, read from the scatter's table: each specimen a 64³ world of its own, its `at` and `turn` the table's, scale 0. Import the scatter's keys into that store and compare roots.

| D | specimens | its own way: pass B + graft ms | as a scene: `bakeScene` ms | a specimen | the store after | reachable | place memo | root |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 10 | 64 | 588 | 1,949 | 30 ms | 235,129 | 113,004 | 210,152 | the same id |
| 11 | 256 | 2,432 | 8,475 | 33 ms | 899,100 | 432,230 | 851,040 | the same id |
| 12 | 1,024 | 8,671 | 33,869 | 33 ms | 3,454,809 | 1,643,104 | 3,436,640 | the same id |

What it says:

- **They're the same world.** The same id means the same voxels, node for node. So `rotateOcc` + `splitBlocks` + `graft` and `transform` + `placeRoot` + `union` are two routes to one answer, at 1,024 real turns and offsets. Neither test suite holds that today.
- **The scene route is 3.3–3.9× slower, and one thread.** Pass B runs in the workers' own stores and the assembler merges them. `bakeScene` interns in one store.
- **It's the worst case for scene-core, by design.** The memos (the import, the prepared child, the place memo) pay off on *repeats*. Every scatter specimen is unique and sits at a hashed offset, so nothing repeats. The place memo ends at 3.4 million entries for D = 12, near its cap of 2²² (4.2 million), having saved nothing.
- **Half the store is left over**: 3.45 million nodes interned for 1.64 million reachable (the unturned imports and the pieces the union replaced). The scatter's own build drops 3–4% in its prune.
- The dense route is the right one for unique, unaligned content. The scene route is the right one for a knight dropped forty times.

**What I'd do with it:**

1. **Keep the scatter's build as it is.** It's faster, parallel, and pinned by `stream.test.js`.
2. **Make the equality a test.** At D = 9 (16 specimens, about 2 s) in `test/scene-core.test.js`: the scatter is hills plus its table's placements, by root id. It's a second oracle for `bakeScene` that shares nothing with the dense stamp there, and a first one for the scatter's graft against something that isn't its own stamp. This is the natural test you meant, and it costs nothing in the page.
3. **Put specimens on the shelf**, so they can be dropped into anything. Two ways:
   - a lattice of one (`?lattice=64,1,1,1,…`) and "add this world" may already do it, since a lattice world carries the gamut colour in the specimen's own frame. **I haven't tried it in the page**;
   - or a "specimen" shelf button that makes recipe n as a 64³ world. That needs a colour kind of its own (the gamut over R), which `vdag-core`'s print has to know, since a shelf world can be exported.

**What I wouldn't do yet: make the scatter a scene at run time** (hills, plus a scene log of 1,024 drops, coloured by `sceneField`). It would let you undo or move a specimen. But the workers would each hold a table of 1,024 worlds, and the scene field has only been costed to 16 placements (1.15–1.5× a job's colour, scene-log §2.2). Its 64-voxel candidate list should hold at 1,024, since a block meets a few boxes at most. That's a guess until measured.

## 4. Where a drop lands, measured

Your note in scene-log §5.5: "currently dropping is quite unpredictable, where I click and where the instance goes seems finicky". It hadn't been looked at. This section is a first look, in Node, with no GPU: it can find rules that jump, and it can't feel what you felt.

**The rule today** (`dropAt`): along the hit face's axis the box touches the face from the open side. Along the other two its centre is the hit voxel's centre. So:

- on a **top** face the copy *stands*: its feet are where you clicked;
- on a **side** face the copy *hangs*: its **middle** is where you clicked, and its feet are half its height below that.

**The measurement** (sketch section c). An eye 40 to 200 voxels over the surface at a pitch, any yaw, 1,500 aims a row, the voxel snap. "Next pixel" is the same aim one pixel right and one pixel up, in a window 1,000 high. "Buried" is the share of the knight's voxels that were solid already, on a sample of the aims.

| parent | pitch | on a top face | on a side face | next pixel: another face | next pixel: lands over a quarter of the box away | largest move | buried, top face | buried, side face |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| flat ground, D = 20 | −60° | 100% | 0% | 0% | 0% | 1 | 0% | – |
| | −30° | 100% | 0% | 0% | 0% | 1 | 0% | – |
| | −15° | 100% | 0% | 0% | 0% | 3 | 0% | – |
| hills, D = 10 | −60° | 96% | 4% | 2% | 2% | 118 | 1% | 50% |
| | −30° | 87% | 13% | 7% | 7% | 118 | 1% | 45% |
| | −15° | 72% | 28% | 15% | 15% | 119 | 1% | 45% |
| kit, D = 12 | −60° | 64% | 36% | 5% | 5% | 2,136 | 2% | 9% |
| | −30° | 31% | 69% | 8% | 8% | 560 | 5% | 7% |
| | −15° | 18% | 82% | 9% | 9% | 1,074 | 6% | 6% |

What it says:

- **Hills are a staircase of one-voxel risers.** Looking along the ground, 28% of aims hit a riser. `dropAt` treats it as a wall: the knight hangs off a face one voxel high, centred on it, so its lower half is in the hill (45% buried). The pixel beside it hits a tread, and the knight stands. The 118 is half the knight's height: the copy jumps by that between two pixels.
- **In the kit most of what you aim at is a wall**: 69% at −30°. Those aren't risers, they're real walls, and the copy hangs centred on the click. The large moves (560 to 2,136) are silhouettes: the crosshair leaves a near roof's edge and the pick goes on to whatever is behind it, since the world tool picks at any distance.
- **Flat ground has none of it.** One pixel moves the landing 1 to 3 voxels.

On hills the scatter's own rule is there to compare with (`restingY`: the lowest y at which no voxel of the specimen is in the ground), 12 specimens, 702 drops:

| face hit | drops | `dropAt` buries (median) | p90 | worst | resting would lift it by (median) | p90 | worst |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| top | 631 | 1% | 4% | 9% | 3 voxels | 8 | 17 |
| side | 71 | 45% | 51% | 64% | 32 voxels | 37 | 41 |

A top-face drop is nearly right already: a few voxels of the uphill side are in the slope. A side-face drop is half a specimen wrong.

**Other suspects, not measured**, because they're about what you see, not where it lands:

- **The 16 snap moves the copy up to 8 voxels from the click**, to a grid you can't see: it's relative to the first live copy of the same (world, turn, scale).
- **Each turn has its own grid.** Press `Q` or `E` and the reference changes to the first copy *at that turn*. If there is none, the ghost goes to the voxel snap. So a turn can also slide the ghost.
- **The ghost is a box.** For the knight it's 134 × 236 × 230, and nothing shows which way he faces or where his feet are inside it.

**What could change**, each on its own:

- **A. A riser isn't a wall.** A side face counts as a wall only if it's tall: if the column over the hit voxel is open within some step (4 voxels, or a share of the child's height), the drop goes on top of the step and stands. Small, and it's a `dropAt` decision, so Node holds it. It would fix hills. It does nothing for the kit's real walls.
- **B. Rest, as the scatter does.** After `dropAt`, move the child out along the face's normal until none of it is in the world, up to its own depth. On hills that's `restingY`, and the scatter's table is a free oracle: resting each specimen from its own x and z has to give the table's y0. It needs a test scene-core doesn't have, "does this placed child meet the world at this corner", walking both DAGs and interning nothing. Its cost isn't measured. In the kit it would push a hung knight out past whatever ornament sticks out of the wall, which may or may not be wanted.
- **C. A wall drop that stands.** Scene-log §5.5 Q1's other choice: aimed at a wall, the child lands on the floor at the wall's foot with its back to the wall. It needs the floor found, a pick down the wall.
- **D. A ghost that is the child.** Draw the child itself, translucent, at a coarse lod, the way an actor's body is drawn (one buffer, turned in the shader). Then the turn, the feet and the fit are all visible before the click, whatever the rule. It has to stay out of `renderView`, as the outline does, so it would draw over the frame without depth.
- **E. Show the snap.** Draw the 16 grid on the face under the ghost, or make the voxel snap the default wherever the ground isn't flat.

**My recommendation:** try flat ground first, since it removes the face rule from the question. If drops feel right there, build A and B. If they still feel wrong there, it's the snap or the box, and D or E comes first.

## 5. The other rotations

**Below the page nothing changes.** A placement's `turn` is any of dag-core's 48 Oh elements. `bakeScene` and `compositeWorld` are tested over the 24 proper turns (`test/scene-core.test.js`'s scenes draw from `PROPER`), `sceneField` with a mirror among them (`scene-field.test.js`), and the scatter check in §3 is 1,024 more of the 24. Only the page says four: `edit.turn` is an index into `Y_TURNS`.

**The turn becomes an element, and keys compose it.** `edit.turn` holds one of the 24. A key applies a quarter turn about a world axis after it: `turn = MUL[g * 48 + turn]`. The sketch found the three quarter turns (elements 10, 44 and 17, about x, y and z) and checked that composing them reaches all 24.

**Which axis a key means.** Your keys from scene-log §5.5 Q3: `U I O J K L`, laid out as `Q W E A S D`. Two ways to read them:

- **World axes**: `J`/`L` about y, `I`/`K` about x, `U`/`O` about z. Simple, and wrong half the time: facing along x, "tip it away from me" is a turn about z.
- **View-relative (recommended)**: the camera's heading is rounded to the nearest of the four horizontal directions, and the keys mean what they look like.
  - `J` / `L` spin it left and right, about y. That's today's `Q` / `E`.
  - `I` / `K` tip it away from you and toward you, about the horizontal axis nearest your right.
  - `U` / `O` roll it left and right, about the horizontal axis nearest your forward.
  - `Q` and `E` fly again.

**The 24 turns are six downs times four spins.** Sorted by where a turn sends the child's underside (sketch section e):

| the underside goes toward | the four turns |
| --- | --- |
| −y (it stands) | 0, 5, 41, 44 (`Y_TURNS`) |
| +y (it hangs from a ceiling) | 3, 6, 42, 47 |
| −z | 9, 10, 32, 35 |
| +z | 12, 15, 37, 38 |
| +x | 17, 23, 27, 29 |
| −x | 18, 20, 24, 30 |

Each row is one tip followed by the four spins about the child's own y (checked: each is a coset of `Y_TURNS`).

That gives a second way to reach all 24 with no new keys at all:

- **"Underside to the face."** A toggle. When it's on, the face you aim at chooses the row: on a floor the child stands, on a wall its underside is against the wall and it sticks out like a sconce, under a ceiling it hangs like a lamp. `J` / `L` spin it about the face's normal.
- When it's off, the child is upright wherever it lands, as today, and the free keys turn it.

The two fit together: the toggle for the common case, the six keys for anything else.

**Mirrors.** The other 24 elements are mirror images: a knight with his sword in the other hand. The core takes them, and `scene-field.test.js` holds one mirrored child's colours; `scene-core.test.js`'s bakes don't use any, so offering them would add mirrors to its scenes first. One key (`M`, which is free) would do. Each costs what a new turn costs.

**What turns cost.** The D = 8 knight on flat ground, each turn dropped once, then a second copy 400 over on the snap:

| turns used | bake ms, all | store + | root + | a turn, of the upright one | second copies, all |
| --- | ---: | ---: | ---: | ---: | ---: |
| upright alone | 337 | 30,919 | 10,783 | 100% | 3 ms |
| the four about y | 1,437 | 77,973 | 36,789 | 85% | 13 ms |
| all 24 | 9,913 | 329,652 | 175,143 | 68% | 204 ms |

- **Each new turn pays most of a copy, once**: 0.3 to 0.45 s of bake for this knight, then copies of that turn are a few ms. That's what scenegraph §11.1 and scene-log §5.2 found for the four, and it holds for the rest.
- **A session that uses all 24 turns of one knight holds 16 knights' worth of nodes** (175,143 against 10,783). Nothing frees them: undo doesn't prune.
- A lying knight's box is 134 × 230 × 236 or 230 × 134 × 236. `dropAt` takes any box, so the landing needs nothing new.
- A specimen made from a symmetry group costs less: specimen 0's 24 turns are 30% each, because several of its turns are the same shape.
- **The snap has a grid per turn** (§4), so 24 turns are 24 grids. That argues for showing the grid, or for one grid a (world, scale) on the cube's corner whatever the turn. Whether copies at different turns share anything on a common grid isn't measured. §11.1 says they share almost nothing, so one grid would be for the eye, not for the nodes.

## 6. What a drop costs, by parent

The page's path, the 16 snap, each row in a fresh world (sketch section d):

| parent | its nodes | child | bake ms | root + | paint | tail ms | poses | second copy | third, voxel snap |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- | --- | --- |
| flat ground, D = 20 | 20 | specimen | 66 | 2,515 | 4 | 1.1 | no | 0.2 ms, 1% | 54 ms, 86% |
| | | knight | 334 | 10,667 | 60 | 2.8 | no | 0.7 ms, 0% | 284 ms, 85% |
| hills, D = 10 | 22,543 | specimen | 56 | 2,758 | 8 | 26 | yes | 4.8 ms, 20% | 53 ms, 92% |
| | | knight | 286 | 10,165 | 75 | 241 | yes | 15 ms, 11% | 280 ms, 85% |
| scatter, D = 10 | 113,004 | specimen | 59 | 2,361 | 8 | 0.3 | no | 53 ms, 103% (on a specimen) | 54 ms, 104% |
| | | knight | 281 | 8,008 | 75 | 1.9 | no | 15 ms, 13% | 286 ms, 93% |
| kit, D = 12 | 4,935 | specimen | 16 | 2,140 | 4 | 29 | yes | 0.2 ms, 3% | 65 ms, 120% |
| | | knight | 126 | 10,487 | 48 | 248 | yes | 104 ms, 87% | 288 ms, 81% |

- **The parent hardly matters to the bake.** A knight is about 10,000 nodes and 0.13 to 0.33 s wherever it goes. What it stands on decides the rest.
- **Poses are the stall**, wherever the world keeps them. Poseless worlds (clay, scatter, lattice, caves) tail in milliseconds.
- **The snap is worth the most on flat ground** (0%) and the least where the ground differs under each copy (11–13% on hills, 87% on this rough spot of the kit).

## 7. Steps, if we go on

In the order I'd build them. Each ends tested, and each check the sketch ran by hand becomes a test.

1. **The scatter equality as a test** (§3): D = 9, by root id, in `test/scene-core.test.js`. No page change.
2. **Flat ground and clay take worlds** (§2.2 A): the tool chosen while the log is empty. `sceneSelftest` gains flat ground: every drop undone is the ground's frame, a twin baked from scratch is the edited frame, byte for byte.
   - Then you try it. It's the control for §4.
3. **The landing** (§4), by what step 2's try says: A and B in scene-core with `scene-drop.test.js`'s kind of mutants, and the scatter's table as B's oracle.
4. **The turns** (§5): the turn as an element, the six keys view-relative, `Q` / `E` flying again, the underside toggle. The tables go in scene-core beside `Y_TURNS`, held by `applyG` against `PROPER`.
5. **Every named world** (§1): shapes and rows get `newSceneEdit`; the scatter, lattice and caves get the import. `sceneSelftest` gains hills and a D = 9 scatter, and the pinned counts in `stream.test.js` must not move.
6. **Specimens on the shelf** (§3).

Left for later, each with a plan of its own first: one log for blocks and drops (§2.2 B), a baked or colourless parent (§1's last two rows), `SCNE`, a ghost that is the child (§4 D) if step 3 doesn't settle the feel.

## 8. Questions

1. **Is the general rule right: every world with a named colour gets the world tool?** Or only the ones you named (hills, the scatter, flat ground)?

[BPT: I'm actually flexible as long as we can express the combinations that we currently have ]

2. **Flat ground's tool** (§2.2). A (chosen with `Tab` while there are no edits), or go straight to B (one log, so a dropped knight can be carved)?

[BPT: go straight to B I really want to see a carved knight ]

3. **The scatter's build** (§3). Keep it and add the equality test, as I recommend? Or do you want the scatter to *be* a scene (hills plus 1,024 drops you can undo), knowing it builds 3.3–3.9× slower on one thread and its colour cost at 1,024 placements isn't measured?

[BPT: I think we can avoid anything that is almost 4x slower, keep it as is just add the ability to drop a shelf item ]

4. **Specimens on the shelf.** Is a lattice of one, added to the shelf, enough (if it works), or do you want a button that makes specimen n?

[BPT: no we actually need to really think about how the shelf is managed - also our dropdown combo box is out of control it also needs help - this is a future discussion]

5. **The drop's feel** (§4). Does it match what you saw: the copy standing in one place and hanging half-buried or in mid-air a pixel over? Or was it something else (the snap sliding it, the box not showing the knight, a far pick)? Trying flat ground after step 2 would tell.

[BPT: I'm wondering if we shouldn't have a placement box that has a 3d gizmo that lets the user select a position, size orientation etc and have an intuitive interaction metaphor - imagine a cube with handles that can be moved by clicking and dragging. the selected vdag will be positioned inside the placement box ]

6. **A drop on a real wall.** Hang centred on the click (today), stand at the wall's foot (C), or stick out of the wall underside first (§5's toggle)?

[BPT: see 8.5's answer ]

7. **Burying.** Should a drop be pushed out until none of it is in the world (B), or is a knight's foot in a slope fine? In the kit, should a hung knight clear the ornaments?

[BPT: A knight's foot in a slope is fine it can be undone if it isn't liked - also see 8.5's answer ]

8. **The turn keys.** View-relative `U I O J K L` as in §5, and the underside toggle as well? Which key for the toggle? `F` freezes the streamer already; `V`, `X`, `C` and `N` are free, and so are all six of yours and `M`.

[BPT: your proposal is good ]

9. **Mirrors.** Offer them (`M`), or leave the 24?

[BPT: I think we need the mirrors and also see 8.5's answer ]

10. **The scatter's import at D = 12 is a second.** At install, or when `B` is first pressed?

[BPT: I'm thinking when `B` is pressed - if `B` is expected to be a long time a progress like all the other long indicators ]

11. **The order.** Step 2 (flat ground) before the landing and the keys, so there's a control to try them on? Scene-log §5.5 said the drop's feel comes before anything new on the tool. This puts one small thing ahead of it.

[BPT: agree, we need to make our placement and transform gizmo and I believe it will take care of our issues ]
