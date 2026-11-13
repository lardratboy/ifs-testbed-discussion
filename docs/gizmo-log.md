# The placement box: a log (2026-11-11)

Steps 1 to 4 of [gizmo-plan.md](gizmo-plan.md) are built, on your answers there (all seven went the recommended way). Steps 1 and 2 (the box, merged as PR #75) are §1–8. Step 3, the child drawn in the box, is §9. **Step 4, rows and files, is §10. Your answer to §9.5, the preview's detail, is §11.** This is what was built, what went wrong on the way, where it differs from the plan, and what I'd like you to try.

**Short version:**

- **A click opens a box, and Enter bakes it.** In the kit and in every shape (hills among them): `B`, pick a shelf world, click. Drag an arrow to move it, a ring to turn it, a corner to double or halve it, the box itself to slide it over the world. `Esc` closes it and bakes nothing.
- **The pointer is free while the world tool is on.** No lock and no crosshair. A drag that isn't on a handle looks, as outside edit mode. `Q` and `E` fly again.
- **`Z` picks the last one up.** It undoes the latest drop and opens its box where it stood.
- **All 48 turns are in the page now**, by `U I O J K L` (as you see them), `M` (mirror) and `V` (underside to the face).
- **The decisions are `gizmo-core.js`**, pure, held in Node with 39 mutants. The page's wiring is held in the browser with 15 more.
- **The child is drawn in the box** (step 3, §9), in its own colours, turned, mirrored and scaled with it, and in the ghost before a click. Whatever is buried in the world is drawn faint. `P` turns it off.
- **Testbed rows and files with a named colour take worlds too** (step 4, §10). A file with baked colour or none doesn't yet, and `B` says why.
- **The preview sharpens to the voxels a bake will make when the box stops** (§11), and shift-`-` / shift-`=` choose how far.

![The box open on hills](images/gizmo-open.png)

*The knight's box on hills, just opened by a click, seen from behind him. Red, green and blue are x, y and z. The orange diagonals are under his feet, and the white arrow is on the face he looks out of (the far one here).*

## 1. How to try it

`npm run serve`, then `http://localhost:8000/stream-viewer.html?world=shape:hills&depth=10`. Drop `worlds/scene/knight-d8.vdag` on the page (it opens the knight; pick hills again in the world menu, or use the kit). Then `B`.

| input | does |
| --- | --- |
| move the pointer | a ghost box follows it, with the two marks |
| click | opens the box there. With a box open: moves the box there |
| drag an arrow | moves the box along that axis, 16 voxels a step (1 on the voxel snap) |
| drag a ring | turns it about that axis, a quarter turn for a quarter of the ring pulled |
| drag a corner | doubles or halves it. The opposite corner stays |
| drag the box | slides it over the world under the pointer |
| drag anything else, or right drag | looks |
| `Enter` | bakes the box: one drop, as before |
| `Esc` | closes the box. Again: leaves edit mode |
| shift-click | drops at once, as a click used to |
| `Z`, or a right click | undoes the last drop and opens its box. On a box a click opened: only closes it |
| shift-`Z` | redo |
| `J` / `L` | spin left and right (the near side goes that way) |
| `I` / `K` | tip away from you and toward you |
| `U` / `O` | roll left and right |
| `M` | mirror, left for right as you see it |
| `V` | underside to the face: on a wall the box opens with the child's underside against the wall |
| `-` `=`, wheel | halve and double. An open box grows from the face it rests on |
| shift-`-`, shift-`=` | the preview's detail at rest: a lod coarser, a lod finer (§11) |
| `P` | the preview on and off |
| `G` | snap 16 or 1 |
| `1`–`8`, the "place" menu | which shelf world. An open box takes the new world where it stands |
| `W A S D`, `Q` / `E` | fly |

The keys work with or without a box. With none they turn what the next box will open as, and the ghost shows it.

**The marks.** Orange diagonals are on the face the child's underside is on. The white arrow is on the face its front (+z, a glTF asset's front) is on, and points the child's up. The flag on the arrow points the child's +x, so a mirror moves it to the other side. The bar under the view says the same in words ("upright, front to +z, mirrored").

**Colours.** Red, green and blue handles are x, y and z. Corners are yellow. The handle under the pointer is white.

| | |
| --- | --- |
| ![](images/gizmo-ring-turned.png) | ![](images/gizmo-baked.png) |
| *After a pull on the green ring: a quarter turn about y, and the box is 230 wide where it was 134.* | *Baked with `Enter`. The ghost beside him is the next box, turned the same way.* |
| ![](images/gizmo-picked-up.png) | ![](images/gizmo-kit-open.png) |
| *`Z`: the drop is undone and its box is open where he stood.* | *In the kit, with `V` on: opened on a wall, underside to the wall.* |

The pictures are what the page drew for real mouse and key events (`node test/browser/gizmo-shots.mjs`).

## 2. `gizmo-core.js`

Pure, like `dropAt`. It imports dag-core's `MUL`, `INV` and `applyG`. The child's boxes come in through a callback, since the page memoizes them per world.

A state is `{ c2, turn, scale }`. `c2` is **the pivot, doubled**: twice the point the box is centred on, as three integers. The corner the log wants follows from it (`placementOf`).

| function | what it decides |
| --- | --- |
| `fromPlacement`, `placementOf`, `boxAt` | a state from a placement and back, and its box in the world |
| `settle` | a box wholly outside the world comes back until one voxel of it is in |
| `moveBy`, `turnAbout`, `mirrorAcross`, `scaleBy` | what the keys do and what the drags end in |
| `handlesOf(ctx, state, view, held)` | the handles to draw and to hit, sized in screen pixels |
| `hitHandle(handles, ray, box)` | the handle a ray is on, nearest the eye, else the box, else nothing |
| `startDrag`, `dragTo` | the state for the pointer's ray now, from where the drag began |
| `viewAxes`, `viewTurn` | what a key means from a heading |
| `upTo`, `openTurn`, `closeTurn` | "underside to the face" |
| `frameOf`, `marksOf` | where a turn sends the child's underside and front, and the marks for them |
| `clipSegments` | lines cut at the near plane, for the page's line shader |

### 2.1 What went wrong, and what it became

**Four quarter turns moved the box two voxels.** The first design kept the corner and re-centred the box on each turn. A box 3 by 4 can't keep its centre on a quarter turn: one side's centre is on a half voxel and the other's isn't. So each turn rounds, and the rounding always goes up. The plan's own test ("four quarter turns are the identity") would have failed. The pivot fixes it: the corner is a function of (pivot, turn, scale), a turn doesn't touch the pivot, and four quarters are exactly the start. The box's centre is on the pivot or half a voxel above it, never below.

**The ring you want most couldn't be dragged.** The plan said a ring drag is the angle about the axis of where the pointer's ray meets the ring's plane, and that a ring seen edge on is hidden because that point jumps. Standing on the ground and looking at a knight, the ring about y is nearly edge on. It's the one for "face him the other way". In the first screenshot it wasn't there at all. Now a ring drag is **how far the pointer has gone along the ring's tangent where it was taken**, as an arc of the ring: a quarter of the way round is a quarter turn. A line across the view has no such trouble, so no ring is ever hidden for its angle. An edge-on ring is a line across the box, and you pull along it.

**Standing in front of a knight there was one arrow, and it pointed at you.** The plan hid arrows on faces that look away from the eye. With the eye inside the box's width and height, four of the six faces look away. Now an arrow is hidden only when the face *across from it* looks at the eye. With the eye level with the box, both arrows of that axis show, sticking out to either side.

**The arrow in your hand vanished.** Pull an arrow until the eye is past the box's far face, and the hiding rule hid the arrow being dragged. The drag went on, with nothing drawn. `handlesOf` now takes the held handle's id, and hides it for nothing but being behind the eye.

**A pointer past an axis's vanishing point threw the box to the world's edge.** The point on an axis nearest a ray is found for the ray's whole line. Past the vanishing point that point is behind the eye. A ray that can't say (behind the eye, or parallel) now gives the start back.

**A ring that didn't close.** `Math.sin(2 * Math.PI)` is −2.4e−16, so the last segment's end wasn't the first one's start. The test's "is it closed" check found it.

### 2.2 The test

`test/gizmo-core.test.js`, about 7 s. Its boxes are real children's: three 32³ worlds with lopsided content (every size odd, every size even, off their cubes' centres), through scene-core's `childFrame` as in the page. Beside it runs a dense oracle that shares only `rotateOcc` with anything.

- **Tables**: a quarter turn about each axis against a rotation written out in the test; the three reach 24 turns and a mirror the other 24.
- **A state's box** is the dense box at its placement, and a bake of that placement into an empty world fills exactly that box (`contentBox`).
- **Turns** keep the pivot, compose in the world's frame, and four quarters are the same state. **Mirrors** keep the box. **Scales** keep the faces the anchor names and come back.
- **Every answer** has a voxel's width in the world, and the scene log takes it.
- **Handles**: sizes in pixels at their depth, what's hidden and what isn't, far to near.
- **`hitHandle`** against a dense sample of each handle's own shape.
- **An arrow drag** against a brute force: of every step of the grid still in the world, the answer puts the grabbed point nearest the ray. Over 1,200 drags, over 800 that moved, some at the world's edge.
- **A ring drag** and **a corner drag** against the tangent and the diagonal worked out by cross products.
- **The keys** from 400 headings: after "tip away", the child's up is your forward.
- **39 mutants** of the module's text, each caught.

One thing the test taught me about its own claim. I'd written "a bake fills exactly the box". A box cut by the world's edge shows only the part of the child inside, and an L-shaped child's slice at the edge needn't span the box. So only a box wholly in the world is held exactly.

## 3. The page

Everything is in `stream-viewer.html`'s edit mode section, under "the placement box".

- **The pointer's ray** (`pointerRay`) is the same arithmetic as `viewProj`. With no pointer yet it's `fwd()` itself, so `sceneSelftest` aims as the crosshair did.
- **A press is a click or a drag.** Four pixels tell them apart. So the world tool acts on release. The block tool still acts on press.
- **Nothing is baked during a drag.** The box is lines. Opening, turning and dragging a box interns nothing in the world's store, and the selftest holds that.
- **The gizmo is drawn after the blit**, in `drawOutline`, with the outline's line shader. It's on no frame the tests compare. Handles go far to near, since there's no depth test.
- **Hills takes worlds.** Every shape gets a scene log (`newSceneEdit`). The edit button and the picker show for them.
- **Edit mode drops when the tool changes with the world.** `edit.test.js` held that going from clay to a sphere leaves edit mode, because a sphere couldn't be edited. Now it can, with the other tool, and the mode stayed on with the block tool's pointer lock and nothing to aim. So a world with another tool ends the mode, and the test checks both that and a world that still can't be edited (a testbed row).
- **`Z` and the box.** No box: undo, and open the undone drop's box. A picked-up box: close it, and pick up the one before. A box a click opened: close it only, since nothing of it is in the log.
- **After a bake**, the next box opens turned and sized as that one was.

**The body drag isn't out-and-back exact.** It's a new landing each time, by `dropAt` on what's under the pointer. So the box doesn't jump when you take it, the pick goes through where the box's foot would be, not through the pointer. On flat ground a box that hasn't moved picks the voxel it stands on.

## 4. Tests in the browser

`test/browser/scene.test.js`, about 8 minutes on the GPU (the two selftests are 5 of them, the mutants 1.5):

- **`sceneSelftest`** sends every other drop in through a box: opened by the click's function, turned by the keys' functions to any of the 48, sized, moved, baked. The comparisons it already made hold them: undone is the kit's frame, a twin baked from scratch is the edited frame, byte for byte, raster and ray. It also opens a box, changes it and closes it (the root, the store's size and the frame are what they were), and picks the last drop up and bakes it back (the same root id).
- **Real input**, in the kit and on hills: the keys, a click, a drag on an arrow, the ring about y and a corner, the body, `Enter`, `Z`, a right click, shift-`Z`, shift-click, `Esc`.
- **A drag is held to the core in the test file, not in the page.** The test asks the page for its camera and the child's boxes, works out the rays itself, and runs `startDrag` and `dragTo` in Node. The page's box must be that state while the button is down and after.
- **15 mutants of the page's wiring**, each a copy of the page that must fail the hills run: the ray forgetting the page's shape, the snap not handed to the core, a click that drops at once, `Enter` baking what's under the pointer, an undo that picks nothing up, keys that forget the heading, a drag that's a sum of moves.

Two traps there. A drop on a tower that reaches the kit's top lands wholly outside the world, and the first input test stood on one. And at a steep view a corner's diagonal can point so near the eye that no pull along it changes the scale, so the test picks a corner and a pull that does.

## 5. Where it differs from the plan

| the plan said | what's built | why |
| --- | --- | --- |
| a ring drag is an angle in the ring's plane, and an edge-on ring is hidden | a pull along the ring's tangent, and no ring hidden | §2.1: the ring about y is edge on from the ground |
| arrows on far faces are hidden | hidden only when the face across looks at the eye | §2.1: one arrow left |
| an arrow on the 16 snap lands on `snapRef`'s grid | 16 a step from where the box started | out and back has to be the start. A box `dropAt` put on the grid stays on it, and a box on a floor comes back to the floor |
| rings about the box | rings a fixed 64 pixels about the pivot | a ring round a knight you're standing by is off the screen |
| `Z` after a bake reopens the box | `Z` reopens any last drop, and walks back through them | it's the same rule, and it didn't need "right after" |
| the body drag is `dropAt` at the pointer's pick | at the pick through where the box's foot would be | the box jumped by its own height when taken by the top |

## 6. What I'd like you to try

I've only seen this through headless Chrome and screenshots. It hasn't been felt.

1. **The ring's pull.** A quarter of the ring is 100 pixels. Is that too much hand for a quarter turn, or too little?
2. **The sizes.** Arrows are 46 pixels long, rings 64 in radius, corners 9 across. On a retina screen they're the same in CSS pixels.
3. **A corner pulled down grows the box into the ground**, since the opposite corner stays. The top corners grow it upward, and `=` grows it from the face it rests on. Is that what you'd expect, or should a corner drag keep the resting face too?
4. **A knight's box fills the view if you click near your feet.** The handles sit on the box, so they spread. Fly back, or tell me the arrows should come from the pivot instead.
5. **`V`** on a wall, then `J` / `L`: the spin is about the wall's normal. `I K U O` are as you see them.
6. **Is the wire box enough to work with until the preview?** If not, step 3 comes first and I'd leave the rest of the feel until the knight is in the box.

## 7. What was run

- `npm test`: 310 tests pass (5 minutes), `test/gizmo-core.test.js` among them.
- `npm run test:browser` on the Apple GPU: 43 of 44 on the full run. The one failure was the clay-to-sphere check above. After its fix, `edit.test.js`, `scene.test.js`, `stream.test.js` and `file.test.js` were run again and pass (19 tests). The chunk, lockstep, occlusion, ray and ui suites weren't rerun after that fix, which is three lines in `buildWorld` about leaving edit mode.
- Not run: SwiftShader (`TESTBED_GL=software`), and any browser but headless Chrome.

## 8. Next (written before step 3)

Step 3 of the plan: the child drawn in the box (one chunk at 64 cells across, the turn and mirror as uniforms, depth tested by hand against the raster so the buried part is dim), with a browser test that holds its pixels to a CPU cast of the turned child. Done: §9.

## 9. Step 3: the child in the box (2026-11-11)

![Pushed into the hill](images/gizmo-buried.png)

*The box pulled 48 voxels down by the arrow on his feet. His legs and sword tip under the ground are drawn faint through the hill.*

The child is drawn in the open box, and in the ghost that follows the pointer before a click, so a turn key shows its turn before you place anything. It's in its own colours: a baked knight's words, a named world's field, or a pale blue-grey for a world with none.

### 9.1 What's drawn

- **One chunk of the child's records**, made by `expandChunk` with the *any* rule and the child's own colour, once a world and lod, and kept while the shelf entry lives. The D = 8 knight is 7,800 cubes at lod 2, made in about 3 ms, 61 KB.
- **The lod is gizmo-core's `previewLod`**: at most 64 cells across (plan §5.2), and never a cell smaller than a parent voxel. At ½ or ¼ the second rule binds (lod = −scale), and then **the cells are exactly the voxels the bake makes**: a child at ½ is baked by the *any* rule a level down, which is the *any* lod 1 of the child. Above that, the preview is coarser than the bake and holds all of it.
- **The turn, the mirror, the scale and the place are uniforms** (gizmo-core's `previewMap`, the shader's twin). Dragging, turning and scaling the box cost nothing; only a new world or a new lod makes records.
- **Faint behind the world.** Each fragment turns the raster's depth texture back into a distance along its pixel's ray, as `markTraced`'s boxes do, and is solid in front of the world and 30% opaque, tinted blue, behind it. A copy that `Z` picked up sits exactly on the baked one still in the frame until the flip; level counts as in front, so it looks solid.
- **Two draws.** The canvas's own depth buffer, which nothing else uses, sorts the child's cubes: a depth pass, then the colour where each cube is the nearest, blended. So a pixel shows one surface of the child, never two faint ones stacked. Its near and far planes are its own, about the child's cube, so a knight far away isn't sorted in a depth range made for the whole world.
- **A mirror turns every triangle inside out**: the cube's winding is the unmirrored one, so for the other 24 turns the front face is the clockwise one. Bodies are never mirrored, so their shader never met it.
- **Outside the frame.** It's drawn on the canvas after the frame, before the box's lines, never in `renderView`, so no frame the tests compare holds it.

### 9.2 What it doesn't do

- **Ray content doesn't hide it.** The ray pass writes no depth, so with a path that traces chunks (`?ray=density`, or a lod) the preview shows through what they draw. The viewer is raster only by default, and there it's exact.
- **It's coarser than the knight you'll get**, above ½: 64 cells across where the bake has 256. Plan §5.2 measured 128 across (8 chunks, 18–24 ms), if 64 looks too blocky up close.
- **Its GPU buffers aren't freed** when a world leaves the shelf (the map is weak, the buffers aren't). A knight's is 61 KB. *(Freed since §11, where a knight's can be 35 MB.)*

### 9.3 Tests

- **Node** (`test/gizmo-core.test.js`, now ~12 s): `previewLod` by its promises at D 0–16, scales −3 to 3 and four cell counts (at most that many across, never less than a parent voxel, and no finer than those need). Then 160 placements of four lopsided children, 48 of them in all 48 turns: every cell `expandChunk` keeps, through `previewMap`, stamped into a dense D = 7 world, is **the bake of the same placement by root id** when the cells are parent voxels, and holds it when they're coarser. Seven mutants more (46 in all).
- **Browser** (`previewSelftest()`, in `test/browser/scene.test.js`, ~4 s): on hills at D = 9, the box's content centred on the ground under the middle pixel, so about half of it is buried. The oracle shares nothing with the shader or the map: the child's occupancy coarsened by the *any* rule in the test, turned by scatter-core's `rotateOcc`, set at the box's corner, and cast by a DDA for every pixel in float64. Every pixel the cast hits must show the cast's distance, solid in front of the frame's own surface and faint behind it; every pixel it misses, nothing. At lod 0 every pixel's word must be the hit voxel's, found back through the turn by `unturn`. 60 cases: a D = 5 tripod (arms of three lengths, so no turn looks like another and a mirror isn't a turn) at ×2 in all 48 turns, and a D = 7 one with a fin one voxel thick at ½ and ×1 (lod 1). About 41,000 covered pixels, 25,000 in front and 16,000 behind, 26,000 words, no bad pixel. Then the ghost has a preview, a real frame draws one, and `P` off draws nothing.
- **8 mutants of the page's preview code**, each a copy of the page that must fail it: a mirror drawn inside out, the turn transposed, half a voxel off, everything in front, nothing faint, the adaptive rule, no words, a near plane inside the child.

The adaptive-rule mutant survived the first run. The coarse child was all thick arms, where adaptive keeps every cell too; the fin, one voxel thick, is where the two rules part.

And the real-input test now waits for the child to be drawn in the box a click opens.

### 9.4 What was run

- `npm test`: 311 pass.
- `npm run test:browser` on the Apple GPU: all 46 pass, the preview's two among them.
- Not run: SwiftShader, and any browser but headless Chrome.

### 9.5 What I'd like you to try

1. **Is 64 cells across enough** for the knight up close, or should it be 128?

[BPT: I think `-` and `=` or some key combination should control the preview LOD choice, when moving it can be low when stopped it should show the actual size that will be placed ]

*Built: §11. shift-`-` and shift-`=` (plain `-` and `=` are the size). Still, it sharpens to the voxels a bake makes.*

2. **Is the faint part right**: 30% and a blue tint? Too strong and it clutters a wall drop; too weak and you can't see what's buried.

[BPT: it is fine, no complaints yet ]

3. **Does the ghost's preview help or get in the way** while you aim? `P` turns both off.

[BPT: preview is good and useful ]

## 10. Step 4: rows and files take worlds (2026-11-11)

Plan §7 step 4: "rows and files with a named colour get the tool (the general rule, where the store is real or small)". It's one rule in the page now, `takesWorlds`, and one function that says why a file doesn't, `fileWhyNot`.

| world | tool | how its store is real | if not, what `B` says |
| --- | --- | --- | --- |
| clay, flat ground | blocks | built here | |
| the kit | worlds | imported at install (step 2 of scene-plan) | |
| a shape | worlds | built here (step 2) | |
| **a testbed row** | **worlds** | built here, by `fromRadix4` | |
| **a file with a named colour**, up to 2^19 nodes | **worlds** | **imported at install** | |
| a file with baked colour (the knight) | none | | "a world with baked colour can't take worlds yet: the scene's colour needs a parent with a named one" |
| a file with no colour | none | | "a world with no colour can't take worlds yet: …" |
| a larger file | none until step 5 | | its node count, and step 5 |
| a file that holds a node twice | none | the import would renumber it | "this file holds a node twice, …: it's shown, and takes no worlds" |
| the scatter, the lattice, the caves | none until step 5 | views | "…take worlds with gizmo-plan §7 step 5" |

### 10.1 Rows

A row's store was real already: `fromRadix4` builds it in the page. So it's one line, the same as a shape's. Rows are tiny DAGs (10 to 45 nodes at L = 5, a 1,024³ world), so they have poses and the tail classifies a drop's new nodes, as in the kit.

A row isn't ground. Row 20 (`O·EV uniform`, a tenth full) is a sponge: the lowest "top" a ray from above finds is the floor of a shaft, 687 up. The test stands in that shaft. Rows that are mostly air (`OF·· uniform`, 3% full) give most rays nothing to hit, and the bar says "nothing to drop on that way" until you aim at something.

Which row the test uses was a matter of time. Row 4 (half full) passes every comparison and takes 4.5 minutes, because a sponge that full has a great deal of surface to stream. Row 28 (3% full) takes 38 s and fails the "second copy snaps to the first" check, because the second aim finds no ground. Row 20 takes 1 minute 45.

### 10.2 Files

A file's world is a `storeView` over the file's keys, which can't intern. The kit's fix carries over: import the keys into a `createStore()` and check that every node kept its id.

- **Cost.** About 290 ns a node (vdagplacement §2.3). The limit is 2^19 nodes, about 150 ms, inside a load that already stops to prepare the nodes for the workers. `W.file.realMs` says what it was. The D = 10 kit off the shelf (3,092 nodes) is under a millisecond.
- **A file that doesn't import as itself takes nothing.** A file this page wrote has pruned keys, unique and children-first, so the import is the identity. A file from elsewhere may hold the same node twice. Then the import merges the two, every later id moves, and the root and every tail would name the wrong nodes. That file stays a view, is drawn as before, and `B` says why. The test makes one: the sphere's keys with its root written a second time, and the copy named as the root.
- **Baked and colourless files wait**, as vdagplacement §1 said. `sceneField` refuses a parent with `mean`, and a parent with no colour has nothing for the scene field to fall back on. Both are step 6's neighbours ("a baked or colourless parent", each with a plan first).

Three things follow from the rule that I didn't plan, and I'd like you to know before you find them:

1. **The kit off the shelf takes worlds.** CLAUDE.md said "a clay world or a kit off the shelf is a read-only view". The kit's file isn't any more. Its drops aren't saved with it (no `SCNE` yet), as in the kit.
2. **The scatter off the shelf takes worlds, at D ≤ 11.** Add the D = 10 scatter to the shelf (113,004 nodes) and open it from there: it's a file with a named colour under the limit. The scatter itself still waits for step 5. At D = 12 (1.6 million nodes) the file waits too.
3. **Flat ground off the shelf takes worlds, at D = 20.** The clay world takes blocks. Its file is a named world like any other, so it takes worlds. That's option C of vdagplacement §2.2 ("a second flat world that's for scenes"), which I said I wouldn't build, arriving by the general rule. I've left it in and tested it (a sphere stands on the ground, the flip, the undo), since it lets you see a knight on flat ground today. It isn't the carved knight: that's still step 6. Say if you'd rather a clay file took nothing until then.

### 10.3 What went wrong

- **`editSelftest` used a row as "a world that can't be edited".** It can now. The check stands on a file with no colour.
- **"Export is back after every undo" asked for the shelf's add button too.** A world that is a file is on the shelf already, so its add button is always off. The check knows a file now.
- **The edit button didn't know about files.** It was shown by the world's id (`kit:`, `shape:`), before the world is built. A file's id says nothing, so `takesWorlds` asks the shelf entry: its colour and its size. The one thing only the import can tell, a node held twice, leaves the button showing, and `B` says why.

### 10.4 Tests

- **`sceneSelftest({ parent: 'row' })`** and **`({ parent: 'file' })`**, in `test/browser/scene.test.js`: the kit's whole selftest with row 20 at L = 5 as the parent, and with the D = 10 kit added to the shelf and opened from there. Drops through the box and at once, any of the 48 turns, undos, a worker killed; then, raster only and ray only, byte for byte: a box closed is the parent's frame, every drop undone is the parent's frame, redone is the frame before, and a twin baked from scratch in its own store is that frame too.
- **`toolSelftest()`** (a few seconds): a row and a named file have the tool, the button and the picker. The file's store is real, with the file's root and exactly its nodes; a drop into it reaches the frame with no job failed, and undone it's the file's root. The four files that take none (baked, colourless, over the limit, a node twice) refuse `B` with their own reason in the bar, and are still drawn. Flat ground off the shelf at D = 20 takes a sphere, which stands on the ground. The D = 9 scatter takes none and says "step 5"; added to the shelf and opened from there, it takes worlds (29,773 nodes, the root and every id kept).
- **7 mutants of the page** (`TOOL_MUTANTS`), each a copy that must fail `toolSelftest`: the tool given over the view, a renumbered store given the tool, a baked parent, a colourless parent, no size limit, rows left out, `B` not saying why.

## 11. The preview's detail (2026-11-11)

Your answer to §9.5 Q1: keys should choose the preview's lod; "when moving it can be low, when stopped it should show the actual size that will be placed".

| | |
| --- | --- |
| ![](images/gizmo-detail-knight-d8-coarse.png) | ![](images/gizmo-detail-knight-d8-fine.png) |
| *Step 3's preview: 64 cells across. The bar says "preview 64 across of 256".* | *The same box left still: 256 across, the voxels `Enter` will bake. 180 ms after it was asked for.* |

![The D = 10 knight at 1,024 across](images/gizmo-detail-knight-d10-fine.png)

*The D = 10 knight's box on hills, at rest: 2.2 million cubes, every one a voxel the bake will make.*

### 11.1 What it does

- **Just opened or moving, it's coarse**, as in step 3: one chunk, 64 cells across, made in a few ms.
- **Still for 0.2 s, it sharpens**, a lod at a time (128 across, 256, …), down to **the voxels a bake makes**. Each lod is made in the background, 6 ms a frame, and shown when all of it is there.
- **Moving again, it draws the finest lod it has of at most 262,144 cubes.** So a small child doesn't change at all when you drag it (the D = 8 knight's finest lod is 134,000 cubes), and a large one drops to a lod that's cheap to draw.
- **"Moving"** is a handle held, or the placement or the camera changed in the last 0.2 s.
- **shift-`-` and shift-`=`** step where it rests: a lod coarser, a lod finer. All the way down is the default. All the way up is step 3's 64 across.
- **The bar says what you're looking at**: "preview 256 across, as baked", or "preview 128 across of 1,024, sharpening 40%".

"The voxels a bake makes" has an exact meaning. At ×1 and larger a child voxel becomes a cube of 2^scale parent voxels, and lod 0 draws that cube whole. At ½ and ¼ the bake keeps a cell if anything is in it (the *any* rule), which is the *any* lod 1 or 2 of the child. Step 3's Node test already holds those cells to the bake by root id. So at rest the preview isn't close to the bake. It's the bake.

### 11.2 What it costs

`node test/browser/preview-detail.mjs`, headless Chrome on the Apple GPU, 1000 × 680, the knight's files on hills at D = 10. "Shown after" is from the key press that asked for the lod to the frame that drew it.

| child | lod | cells across | cubes | its jobs, ms | shown after, ms | one draw, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| knight, D = 8 | 2 | 64 | 7,784 | 6 | (at once) | 0.18 |
| | 1 | 128 | 32,377 | 18 | 63 | 0.46 |
| | 0 | **256** | 133,620 | 80 | 180 | 1.01 |
| knight, D = 10 | 4 | 64 | 7,788 | 9 | (at once) | 0.20 |
| | 3 | 128 | 32,372 | 24 | 73 | 0.27 |
| | 2 | 256 | 133,615 | 96 | 230 | 1.02 |
| | 1 | 512 | 544,450 | 544 | 1,042 | 3.28 |
| | 0 | **1,024** | 2,197,149 | 3,660 | 6,477 | **11.4** |

- **The D = 8 knight is as baked about a quarter of a second after it's asked for** (63 + 180 ms through both steps; add the 0.2 s rest when it's the box stopping that asks), and a draw of it is a millisecond. With an arrow held it stays at 256 across.
- **The D = 10 knight takes 7.8 s in all to reach 1,024 across**, sharpening four times on the way (the last step is 6.5 s of it). A lod is made once and kept, so the second time it's there at once.
- **Its lod 0 costs 11.4 ms a draw.** A frame at rest went from 60 fps to 33. That's why "moving" matters, and why the camera counts as moving: with an arrow held, or flying, it's drawn at 256 across (1 ms), and it's back at 1,024 across 0.2 s after you stop.
- A lod's jobs take about twice as long to show as they take to run, because they get 6 ms of each 16 ms frame.
- Memory: 12 bytes a cube on the GPU. The D = 10 knight's five lods are 35 MB, kept while the knight is on the shelf. They're freed when it's removed from the shelf (they weren't in step 3: §9.2's last point is fixed).

### 11.3 How

- **The decisions are `gizmo-core.js`'s** (`previewPlan`, `previewFine`, `detailStep`), pure, as the box's are. The page tells the plan which lods are complete and whether the box is moving, and makes what it's asked for.
- **A budget.** The plan won't ask for a lod it estimates at more than 2^22 cubes (four times the last one). The D = 10 knight's lod 0 passes it. A D = 12 child's wouldn't, and then the bar says "as fine as its budget goes".
- **A finer lod is many chunks**: 34 hold anything of the D = 8 knight at lod 0. The page lists the chunks that can show something by a walk down the child's DAG (`previewChunks`). It skips what's empty, and what's full with six full neighbours, so the inside of a solid child costs nothing.
- **One buffer a lod**, with a third word a cube saying which chunk it's in, so a lod is still one draw (two, with the depth pass).
- **Chunks need no seams.** They're all one lod, and `expandChunk` hides a face against the next chunk's cell as it would inside one chunk.
- **No lod is more than 65,536 cells across**: a chunk's place is 10 bits an axis. Only a child deeper than D = 16 meets that (flat ground from a file).

### 11.4 Where it differs from what you asked

- **The keys are shift-`-` and shift-`=`**, since `-` and `=` are the size. Say if you'd like others.
- **"Low while moving" is "cheap while moving".** I read the reason for low as speed. So a child whose finest lod is cheap to draw isn't made coarser when you drag it. If you'd rather it always went to 64 across while it moves, that's one number (`PREVIEW_MOVE_CUBES` = 0).
- **The camera moving counts as moving.** You didn't ask for that. I added it when the D = 10 knight halved the frame rate.

### 11.5 Tests

- **Node** (`test/gizmo-core.test.js`, 61 mutants now): `previewPlan` against a plan written out in the test as a filter and a minimum, over 6,000 random states (which lods exist, their cubes, the budgets, the keys, moving or not, some exactly on the budget's edge). Then it's run: from nothing, making whatever it asks for, it ends at the bake's lod one lod a step, or is held by the budget and nowhere else. The keys step one lod a press and come back to "all the way". 15 mutants more.
- **Browser** (`previewSelftest`): the D = 7 tripod at ×1 at lod 0, eight chunks, in eight turns (two of them mirrors), every pixel against the DDA cast and every word against the voxel's, as in step 3. Then a solid block (D = 8, 224 across, 298,000 cubes at lod 0) in a box, by the page's own plan and clock: just opened it draws lod 2 and starts nothing; still, it goes 2, 1, 0 and stops; each lod's cubes are those of every chunk of its grid made one by one in the test (63 chunks made of 64, the buried one skipped); moved, held, or with the camera turned, it draws lod 1; the keys step it.
- **Real keys** (the input test): shift-`-` and shift-`=` change the detail and not the size.
- **7 mutants more of the preview's code** (15 in all), and 2 of the keys' wiring: every chunk drawn at the first one's place, a chunk's y and z swapped, a full chunk at the world's edge skipped, never resting, never moving, a held handle at rest, a turning camera at rest, shift-`-` halving the size.

### 11.6 What went wrong

- **The first full run failed on 2 words of 2,498**, in one of the eight-chunk cases (turn 46). The page was right. The test skipped a pixel's word when the hit was within 2% of its cell's edge, which was plenty in step 3, where a cell was two or more pixels wide. In the eight-chunk cases a cell is one voxel and about a pixel wide, and on a face seen at a low angle the rasterizer's 256th of a pixel is more than 2% of a voxel along the face. The rule is now in pixels: a word is held where rays a 32nd of a pixel either way hit the same cell. 46,345 words are checked, all right.
- **The frame rate at rest.** I only saw it because the screenshot script's picture of the D = 10 knight had "33 fps" in its corner. That's where the camera counting as moving came from (§11.4).
- **A first plan that would have flashed.** My first draft drew the coarse lod whenever anything moved. A key turn is a move, so every `J` would have flashed the knight blocky for a fifth of a second. The moving budget replaced that before any of it was built.

### 11.7 What I'd like you to try

1. **Is 0.2 s the right rest?** It's how long the box must be still before the preview sharpens, and how long a big preview stays cheap after you stop.
2. **The steps on the way down.** The D = 10 knight sharpens four times over 8 s. Is that pleasant, or would you rather it waited and changed once?
3. **The D = 10 knight at rest costs half the frame rate here in Chrome.** Safari was about twice as fast on this GPU in the benches. If it's too much on your screen, shift-`-` once (512 across, 3 ms) is the fix today, and a lower default budget is one number.
4. **The keys.**

## 12. What was run (steps 4 and §11)

- `npm test`: 312 pass (6.5 minutes), `test/gizmo-core.test.js`'s 61 mutants among them.
- `npm run test:browser` on the Apple GPU: all 50 pass (18 minutes). `test/browser/scene.test.js` is 11 of them and about 11 minutes: the selftest in the kit, on the main thread, in a row and in a file; `toolSelftest` and its 7 mutants; the real input in the kit and on hills and its 17 mutants; `previewSelftest` and its 15 mutants.
- After that run two things changed in the page: the bar's hint line was shortened (it ran under the frame rate tag once "shift - = detail" was in it), and a comment's number. The hills input test was run again and passes.
- `node test/browser/gizmo-shots.mjs` into a scratch folder: it still drives the box end to end. The pictures in §1 weren't regenerated, so they show step 3's 64 across.
- Not run: SwiftShader, and any browser but headless Chrome. **I haven't felt any of this**: every number above is from headless Chrome, and the frame rates are Chrome's, which was about half Safari's on this GPU in the benches.

## 13. Next

**Changed 2026-11-12**: the one log for blocks and drops comes first (plan step 6, your call), planned in [onelog-plan.md](onelog-plan.md). What was written here before that:

Step 5 of the plan: the scatter, the lattice and the caves take worlds, by an import when `B` is first pressed, in slices with the toast (and a file over the limit with them). The thing to hold first is in the plan: tails from a tailer made late against tails from one made at install. *Done: §14.*

## 14. Step 5: the scatter, the lattice and the caves take worlds (2026-11-12)

They're built in workers as read-only views: the assembler's pruned keys, a `storeView`. A view can't intern, and a drop interns. So their keys are made real **when `B` is first pressed**, as the plan said: in slices, with the toast. Then the world tool opens. A file over `tool.importMax` (2^19 nodes) now goes the same way. It used to say it waited for this step.

### How to try it

1. `npm run serve`, then `http://localhost:8000/stream-viewer.html?world=scatter:1` (or the lattice, or the caves, from the world menu).
2. Open a world to drop: `worlds/scene/knight-d8.vdag`, or any shelf world with a named or baked colour. The page shows the file, so pick the scatter again from the world menu.
3. `B`. The toast says "making N nodes real for the world tool" and fills; then the world tool is in hand. Click, `Enter`, `Z`: everything in §1.

At the default D = 12, the scatter is 1.6 million nodes. In Node the import is 140 to 180 ns a node (113,004 nodes at D = 10 in 15 ms; 432,230 at D = 11 in 75 ms), so about a quarter of a second, in 25 slices of 65,536 with a frame between. In headless Chrome on the toolSelftest's worlds it was 17 to 34 ms, frames included (29,773 to 83,692 nodes).

### What's there

- **`importSame(store, keys, from, to)`** (dag-core): nodes `from` to `to − 1` of a snapshot's keys interned into a store that holds exactly the first `from`, each checked to land on its own id. It returns −1, or the first node that didn't land on its own id, meaning the keys hold that node twice. It needs no map: while every id is its own, a key's children are already this store's ids. The kit's and the small files' imports at install are the same thing in one go (`importKeys`, then an id check).
- **`setStore(store)`** (stream-core's streamer): the same world in a store with the same nodes under the same ids. No reset and no new revision, so no chunk is dropped or rebuilt: every id means what it meant. It refuses while an edit is open or waiting, and refuses a store of another size. The caller checks the ids.
- **`makeReal()`** (the page): the slices, the counts a slice at a time (`createCounts` is incremental), poses for a file small enough to have had them, then `setStore`, `W.store`, `W.counts` and `W.edit` (one log, the world tool alone). A new world while it runs ends it, and `B` again does nothing more. If it finds a node twice, the world stays a view and `B` says why, as a small file says at install.

### The tailer made late

CLAUDE.md says a world's snapshot and its tailer are made together. What that protects is where tails start: `createTailer` starts at `store.maxId + 1`, which must be where the workers' snapshot ends. An import that keeps every id has the same `maxId`, so a tailer made at `B` starts at the same place as one made at install. I held that with a test before relying on it, as the plan said:

- **`made real late`** (`test/stream-core.test.js`, ~6 s): one pruned world (flat ground with a lump standing in for the scatter), imported at install into one store and in random slices later into another. Each gets a one log and a tailer, and the same 80 random ops (blocks, breaks, drops, undos, redos). Tails are compared after random ops: `from`, the keys, the counts and the ops, byte for byte. Then a streamer settled on the view goes through `setStore`. It keeps its revision, every entry object and what it draws, and refuses a store of another size and a second `setStore` with an edit open. Then a flight of random ops with an eye that moves, using the late tailer. It rests byte for byte equal to the ops replayed from scratch. A `setStore` that keeps the view fails it.
- **`importSame`** (`test/dag-core.test.js`): slices of up to 1, 7, 100 and all nodes give the keys back exactly and the same voxels; a node written twice is found where it is; a slice that doesn't start where the store stops is refused.

### In the browser: `toolSelftest` (~2 s more, 15 s in all)

- The scatter at D = 9, the lattice that `stream.test.js` pins (3,184 nodes) and the caves at D = 10 (83,692) are views with the button until `B`. Then they're real stores with every id kept: the streamer has the real store, the same root, and the same revision (nothing flushed). A sphere at ½ dropped into the scatter and into the caves reaches the frame with no failed job, and undone it's the root it was.
- The torus file over a lowered limit (100 nodes) is a view until `B`, then real, and takes a drop the same way. The file that holds a node twice, over the same limit, is found at `B` and says so.
- **11 mutants** now (`TOOL_MUTANTS`; 7 before, one dropped with the size reason): a large file made real at install, the scatter left a view, the streamer left on the view, an import that renumbers given the tool, and `B` that imports but never opens the tool. Each is caught.

### What changed for you

- `B` works on the scatter, the lattice, the caves and large files. The first `B` in a world takes the import (the toast), and every `B` after it is immediate.
- The message `B` gives on a world with no tool now says the tool works on "every world with a named colour". The ones it still refuses: no colour, baked colour, a node held twice.

### Not done

- **The scatter's own ground is the scatter's colour**, as for every named world. A drop on the hills is coloured by the drop, and everything else by the scatter's field. I haven't looked at it in the scatter with a real knight; that's for you to try.
- **The import isn't cancelled by `Esc`**, only by a new world. At a quarter of a second it doesn't seem worth a key.

### What was run

- `npm test`: 331 pass (8 minutes), the jump tests and `made real late` among them.
- `npm run test:browser` on the Apple GPU: all 56 pass (21 minutes), `mixedSelftest` jumping with an edit open among them. The page changed once after that run (the counts a slice at a time), and `toolSelftest` and its 11 mutants were run again on it: both pass.
- Not run: SwiftShader, any browser but headless Chrome, the D = 12 scatter in the page. **I haven't tried `B` in the scatter by hand.**
