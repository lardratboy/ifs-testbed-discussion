# The placement gizmo: a plan (2026-11-11)

**Status, 2026-11-11: the questions in §8 are answered, and steps 1 to 4 are built. See [gizmo-log.md](gizmo-log.md), which also lists where the build differs from this plan (§5 there; step 3 is its §9, step 4 its §10, and the preview's detail, asked for after step 3, its §11).** What follows is the plan as it was written.

A plan, with questions at the end. The gizmo isn't built. Two tests that don't wait on your answers are (§7 step 1). It follows your answers in [vdagplacement.md](vdagplacement.md) §8, where five of the eleven say the same thing: a placement box with handles, as in Blender, Maya or Unity, with the chosen `.vdag` inside it.

**Short version:**

- **A gizmo edits one placement before it's baked.** Today a click is a drop. With the gizmo a click opens a box, handles and keys change it, and `Enter` bakes it. Nothing below the page changes: the gizmo's whole output is the `{ world, at, turn, scale }` that `log.drop` takes now.
- **Every handle snaps, because the engine has nothing in between** (§2). Moves are whole voxels, turns are quarter turns (24, or 48 with mirrors), and size is uniform and a power of two. So it's a box that clicks into places, not Blender's free transform.
- **The decisions go in a new pure module, `gizmo-core.js`**, tested in Node with mutants like `dropAt` was. The page draws handles and passes rays.
- **The box has to show the child**, or a turn is invisible. Measured: the D = 8 knight at the lod where it's 64 cells across is one buffer of 7,800 cubes, made in 3 ms (§5).
- **One fork is yours before I build the page side** (§4, Q1): a free cursor while the world tool is on, or dragging with the crosshair under pointer lock. I recommend the free cursor.

## 1. What your answers decide

| question | your answer | what I take from it |
| --- | --- | --- |
| 1, which worlds | flexible, if today's combinations still work | the general rule: every world with a named colour gets the world tool. The kit with drops and clay with blocks stay as they are |
| 2, flat ground's tool | straight to B, a carved knight | one log for blocks and drops. No `Tab`-while-empty stopgap. It needs a plan of its own (§7 step 6) |
| 3, the scatter | keep its build, let it take shelf drops | no scene-built scatter. I'd still add the equality test, since it's a free oracle for `bakeScene` |
| 4, specimens on the shelf | a later discussion, with the shelf and the world menu | parked, not in this plan |
| 5, the drop's feel | a placement box with a 3D gizmo | this plan |
| 6, drops on walls | the gizmo | no wall rule. You move it where you want it |
| 7, burying | a foot in a slope is fine | no resting pass (§4 B of that doc is dropped) |
| 8, turn keys | my proposal | view-relative `U I O J K L`, `Q` / `E` fly again, the underside toggle. I've picked `V` for the toggle |
| 9, mirrors | wanted | `M`, and the turn becomes one of 48 |
| 10, the scatter's import | when `B` is pressed, with progress | a lazy import with the toast. One thing to get right (§7 step 5) |
| 11, the order | the gizmo | below |

**Dropped because of these:** landing rules A, B and C of vdagplacement §4. The gizmo replaces them. `dropAt` stays as the rule for where a box first appears.

**One consequence for the control.** Flat ground was going to be the place to try the drop's feel. With B instead of A it takes drops only after the one log exists. Hills takes them with one line (vdagplacement §2.1), so I'd use hills and the kit to try the gizmo.

## 2. What a gizmo can change here

A placement is four things, and each is discrete:

| | what it is | what a handle can do |
| --- | --- | --- |
| `at` | the child cube's corner, whole parent voxels | move in steps of 1 voxel, or 16 on the snap |
| `turn` | one of dag-core's 48 Oh elements | quarter turns about x, y, z (24), and a mirror (the other 24) |
| `scale` | 2^k parent voxels a child voxel, k from −2 to 2 as it fits | ×2 or ÷2, the same on every axis |
| `world` | a shelf entry | the "place" picker, `1`–`8` |

So there's **no free rotation, no stretching one axis, and no half voxels.** A baked child is nodes in the parent's DAG, and a DAG of voxels has no way to hold any of the three. A child that sits at any angle would be an overlay (scenegraph.md §11.3–11.4), which isn't built.

I'd have the box snap **while you drag**, not on release. What you see is then always something that can be baked, and the box you let go of is the box you get.

**"Positioned inside the placement box."** I read the box as the child's own content box: its size is the child's size at the current turn and scale, and it's never empty or loose. If you meant a box of any size that the child is then fitted into, that's different (the fit would pick the largest power of two, and the box would mostly be air). It's Q3.

## 3. The flow

1. `B`, the world tool, a world chosen on the shelf. A ghost follows the pointer where `dropAt` puts it, as today.
2. **Click: the box opens there.** It isn't baked. Handles appear.
3. Drag handles or press keys. Fly and look as usual: the box stays.
4. **`Enter` bakes it** (one `log.drop`, one flip, as today). `Esc` closes the box and bakes nothing.
5. The next click opens a new box with the same turn and scale.

Also:

- **`shift`-click drops at once**, as today's click does, for stamping many copies.
- **Clicking the world while a box is open moves the box there** (`dropAt` again), so "no, over there" is one click.
- **`Z` right after a bake reopens the box** where it was. That's undo, plus the pose kept. It's how you pick a copy back up, for the latest one only (Q4).

**What a bake costs hasn't changed** (vdagplacement §6): 0.13–0.33 s for a knight's first copy at a turn, milliseconds for a snapped copy. That's why nothing is baked during a drag: the box and its preview are drawn, and the DAG is touched once.

## 4. The pointer

Edit mode today takes the mouse (pointer lock): the mouse looks and the crosshair is the pointer. A gizmo in Blender or Unity has a free cursor. Two ways to have handles:

- **A. Free cursor (recommended).** While the world tool is on, the pointer isn't locked. Left on a handle drags it. Left-drag anywhere else looks, as the viewer does outside edit mode. `W A S D` fly. This is Unity's scene view, and the page's own look outside edit mode. The block tool keeps the lock.
- **B. Crosshair drag.** Stay locked. Aim the crosshair at a handle (it lights up), hold the button, and turn your head: the handle follows the crosshair. Nothing new to learn after the block tool, but every drag also swings the view, and small handles far away are hard to aim at.

`gizmo-core.js` is the same for both: it takes a ray and doesn't know where the ray came from. Only the page's wiring differs.

A has one cost. Right click is "undo" in the world tool today. With a free cursor I'd keep right *click* as undo and make right *drag* look, told apart by a few pixels of movement.

## 5. The box and its handles

One gizmo with every handle on it, not a separate mode for each kind:

- **Six arrows**, one a face, pointing out. Drag one and the box moves along that axis only. This is what lifts a knight out of a slope or pushes it into a wall.
- **The body.** Drag the box itself and it slides over the world under the pointer (`dropAt` at the pointer's pick). This is "put it there", the same rule as the first click.
- **Three rings**, one an axis, about the box's centre. Drag one and the box turns in quarter turns.
- **Eight corner cubes.** Drag one away from the opposite corner and the box doubles. Toward it, it halves. The opposite corner stays where it is.
- Handles on the far side of the box are hidden. A ring seen edge on is hidden too: a ray nearly in the ring's plane meets it at a point that jumps.
- Handles keep one size on screen, whatever the distance.

Keys do the same things, with or without a box open:

| key | does |
| --- | --- |
| `J` / `L` | spin left and right, about y |
| `I` / `K` | tip away from you and toward you |
| `U` / `O` | roll left and right |
| `M` | mirror, left for right as you see it |
| `V` | underside to the face: on a wall the box opens with the child's underside against the wall |
| `-` `=`, wheel | halve and double |
| `G` | snap 16 or 1, as today |
| `Enter` / `Esc` | bake / close |
| `Q` / `E` | fly down and up again |

`I K U O M` read the camera's heading, rounded to the nearest of the four horizontal directions (vdagplacement §5). There are no nudge keys: the arrow keys look already, and an arrow handle on the voxel snap moves one voxel at a time.

### 5.1 The rules the core has to state

Each of these is a decision a test can hold, and each is a place the feel could go wrong:

- **A drag is a function of where it started and where the pointer is now.** Never a sum of small moves. So dragging out and back gives exactly the start, and a slow drag and a fast one end the same.
- **An arrow drag** finds the point on the arrow's axis nearest the pointer's ray, and snaps the difference from the grab point. On the 16 snap it lands on the same grid `snapRef` gives a drop today.
- **A turn keeps the box's centre**, to within half a voxel (a box of odd size turned on its side can't keep it exactly; the half goes the way `dropAt`'s does).
- **A scale keeps the opposite corner exactly.** It can, since both are whole voxels.
- **A mirror keeps the box.** The content box of a mirrored child is the same size, so nothing moves but what's inside.
- **Every answer is a placement the log accepts**: whole voxels, one of the 48, a scale in range. A drag that would leave the range stops at its end.

### 5.2 Seeing the child

A wire box can't show which way a knight faces, and with 48 turns that's most of what you're choosing. So the box needs the child drawn in it. Bodies do this already: one buffer of records, turned in the vertex shader (`BODY_VS`).

Measured this morning (a throwaway script; the knight's files in `worlds/scene/`, every chunk of the child's own cube through `expandChunk` with its baked colour):

| child | lod | cells across | chunks | cubes | buffer | made in |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| knight, D = 8 | 0 | 256 | 34 | 133,620 | 1.0 MB | 115 ms |
| | 1 | 128 | 8 | 32,377 | 253 KB | 18 ms |
| | 2 | 64 | 1 | 7,784 | 61 KB | 3 ms |
| knight, D = 10 | 2 | 256 | 34 | 133,615 | 1.0 MB | 113 ms |
| | 3 | 128 | 8 | 32,372 | 253 KB | 24 ms |
| | 4 | 64 | 1 | 7,788 | 62 KB | 6 ms |

(*any* rule. The shadow rule is 2–3× the time for about the same cubes.)

- **At 64 cells across a preview is one chunk, about 7,800 cubes, a few ms, once a world.** Turns, mirrors and scale are uniforms. That's the plan.
- At 128 across it's eight chunks and 18–24 ms, still fine if 64 looks too coarse up close.
- Lod 0 of the D = 10 knight is 2.2 million cubes and 5 s. Not that.

Three things to get right:

- **It stays out of `renderView`** (CLAUDE.md: nothing edit mode draws goes in it), so it's drawn after the blit like the outline. The outline has no depth test. A solid preview without one would draw over nearer walls. The ray pass's `markTraced` already tests depth by hand against the raster's depth texture, and the preview can do the same: in front of the world it's solid, behind it it's dim. The dim part is also how you see how much is buried.
- **A mirror flips the winding** of every triangle, so the preview draws with culling off or flips the front face. Bodies never mirror, so `BODY_VS` hasn't met this.
- **The canvas has no depth buffer of its own**, so the preview needs a small target with one to sort its own cubes, then a composite. To be measured in its step, not guessed here.

This is also the first overlay the page draws that isn't an actor: a world drawn with a transform, not baked. Moving overlays (scenegraph §11.3) start from the same draw.

## 6. `gizmo-core.js`

Pure, like `dropAt`. It imports dag-core's `MUL` and `applyG` and nothing else. Boxes come in through a callback, since the page already memoizes `childBox` per (world, turn, scale).

- `handlesOf(box, eye, pixel)`: the handles to draw and to hit, with their sizes. Hidden ones left out.
- `hitHandle(handles, ray)`: the nearest handle the ray meets, or the body, or nothing.
- `startDrag(state, handle, ray)` and `dragTo(drag, ray)`: the placement for the pointer's ray now.
- `turnAbout(state, axis, quarters)`, `mirrorAcross(state, axis)`, `scaleBy(state, k, anchor)`: what the keys call, and what the drags end in.
- `viewAxes(yaw)`: which world axes "right" and "forward" are for the view-relative keys.
- The tables: quarter turns about x, y, z (elements 10, 44 and 17, found by the sketch), the three mirrors, the six downs. Held against `applyG` on probe points.

**Tests** (`test/gizmo-core.test.js`), with arithmetic of their own:

- an arrow drag against a brute force: of all snapped positions along the axis, the answer is the one whose handle is nearest the ray;
- a drag out and back is the start, and a path of many rays ends where one ray does;
- turns: the 24 reached by composing, the centre kept within half a voxel, four quarter turns are the identity, and the box is `childFrame`'s box of the answer (on real children from scene-core's test scenes);
- scales: the opposite corner exactly, the range's ends;
- mirrors: the box unchanged, twice is the identity, any mirror times the 24 gives all 48;
- `hitHandle` against a dense sample of rays over each handle's own shape;
- every answer accepted by `createSceneLog().drop`, and baked equal to a dense stamp at that pose (scene-core.test.js's oracle);
- mutants made from the module's text, each caught, each text occurring once.

`scene-core.test.js`'s bakes used only the 24 proper turns. Mirrors are in its scenes now (§7 step 1), before the page offers them.

## 7. Steps

Each ends tested, and I stop for you to try after 2 and 3.

1. **`gizmo-core.js` and its test.** Node only. Two parts of this step are done already (2026-11-11), since no answer below changes them, in `test/scene-core.test.js` (35 s now, 9 tests):
   - **mirrors**: six scenes, four mirrored children each, every one of the 24 mirror elements once, against the dense stamp, the composite and the fliers. 1.3 s. They passed first time: the core had nothing to fix;
   - **the scatter is a scene**: hills plus one `bakeScene` placement a specimen from the scatter's table is the scatter's root id, at D = 9 (16 specimens, at least 8 different turns among them). 1.7 s.
   - Each was checked by hand to fail: one mirrored child baked with another turn, and one specimen a voxel higher. Neither has a mutant of the core's text: no line of scene-core is special to a mirror or to the scatter.
2. **The gizmo in the kit and in hills.** The turn becomes an element of 48. The box opens on a click, with arrows, body, rings and corners, the keys of §5, `Enter` and `Esc`, `shift`-click, `Q` / `E` flying. Shapes get `newSceneEdit`, so hills takes drops. A wire box with its underside and front marked, no preview yet. `sceneSelftest` gains: real mouse drags on each kind of handle give the core's placement; `Enter` is a twin baked from scratch, byte for byte; `Esc` is the frame before, byte for byte.
   - Then you try it.
3. **The preview** (§5.2): the child drawn in the box. A browser test holds its pixels to a CPU cast of the turned child, as `actorSelftest` holds a body's 24 turns, with mirrors.
   - Then you try it again.
4. **Rows and files with a named colour** get the tool (the general rule, where the store is real or small).
5. **The scatter, lattice and caves**: the identity import when `B` is first pressed, in slices with the toast. CLAUDE.md says a snapshot and its tailer are made together. What that protects is that the tailer starts where the snapshot ends, and `createTailer` starts at `store.maxId + 1`. An import that keeps every id (checked, as the kit's is) gives the same start later. I'll hold that with a test before relying on it: tails from a late tailer against tails from one made at install.
   - *Done 2026-11-12* ([gizmo-log.md](gizmo-log.md) §14): `importSame` and `setStore`, made real at the first `B`, a file over the limit too; the late tailer's tails are the install-time ones byte for byte.
6. **One log for blocks and drops**, so a knight can be carved, and flat ground and clay take worlds. Its own plan first. Two things I can already see: the log's undo is one stack over two kinds of op, and a carved knight shows voxels that were never skin, so they have no baked words. The baked field already answers those with a nearby mean (`climb`), so a knight's inside would be the colour of the skin near it. And `editedField` must keep `mean` before it wraps a scene field with baked children (CLAUDE.md's note).

**Reordered 2026-11-12**: you put step 6 (the one log, flat ground with worlds, the carved knight) ahead of step 5 (the scatter and the caves). Its plan is [onelog-plan.md](onelog-plan.md).

**Parked, by your answers:** the shelf and the world menu (Q4), `SCNE`, picking up any older copy (Q4 below).

## 8. Questions

1. **The pointer** (§4). A free cursor while the world tool is on (A, recommended), or crosshair drag under the lock (B)?

[BPT: I agree with your recommendation A ]

2. **Baking.** A click opens the box and `Enter` bakes, with `shift`-click to drop at once. Or the other way round: a click drops as today, and `shift`-click (or a key) opens the box for the careful ones?

[BPT: yes `A click opens the box and `Enter` bakes, with `shift`-click to drop at once` ]

3. **The box is the child's content box**, so its size only doubles and halves, and it turns in quarter turns (§2). Is that what you pictured? Or a box you size freely, with the child fitted inside it?

[BPT: yes this is what I picture ]

4. **Picking a copy back up.** `Z` after a bake reopens the box, so the latest copy can be moved. Moving an older one means baking the scene again without it, and with one log (step 6) it's tangled with whatever was carved from it. Is the latest enough for now?

[BPT: neat I hadn't consider using it as a pickup brush ]

5. **All handles at once** (arrows, rings, corners on one box), or one kind at a time as Blender's `G` / `R` / `S` do? I'd start with all at once and see whether it's cluttered.

[BPT: all at once if it's too much we can adjust ]

6. **The preview behind the world**: dim (recommended, it shows what's buried), or hidden?

[BPT: sure let's try it ]

7. **The order.** Gizmo first (steps 1–3), the other worlds next (4–5), the one log and the carved knight after (6)? Or the carved knight sooner?

[BPT: yes your proposed order is good ]
