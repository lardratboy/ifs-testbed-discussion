# The placement box: a log (2026-11-11)

Steps 1, 2 and 3 of [gizmo-plan.md](gizmo-plan.md) are built, on your answers there (all seven went the recommended way). Steps 1 and 2 (the box, merged as PR #75) are §1–8. **Step 3, the child drawn in the box, is §9.** This is what was built, what went wrong on the way, where it differs from the plan, and what I'd like you to try.

**Short version:**

- **A click opens a box, and Enter bakes it.** In the kit and in every shape (hills among them): `B`, pick a shelf world, click. Drag an arrow to move it, a ring to turn it, a corner to double or halve it, the box itself to slide it over the world. `Esc` closes it and bakes nothing.
- **The pointer is free while the world tool is on.** No lock and no crosshair. A drag that isn't on a handle looks, as outside edit mode. `Q` and `E` fly again.
- **`Z` picks the last one up.** It undoes the latest drop and opens its box where it stood.
- **All 48 turns are in the page now**, by `U I O J K L` (as you see them), `M` (mirror) and `V` (underside to the face).
- **The decisions are `gizmo-core.js`**, pure, held in Node with 39 mutants. The page's wiring is held in the browser with 15 more.
- **The child is drawn in the box** (step 3, §9), in its own colours, turned, mirrored and scaled with it, and in the ghost before a click. Whatever is buried in the world is drawn faint. `P` turns it off.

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
- **Its GPU buffers aren't freed** when a world leaves the shelf (the map is weak, the buffers aren't). A knight's is 61 KB.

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
2. **Is the faint part right**: 30% and a blue tint? Too strong and it clutters a wall drop; too weak and you can't see what's buried.
3. **Does the ghost's preview help or get in the way** while you aim? `P` turns both off.
