# The mouse camera (2026-11-12)

You asked for the stream viewer's mouse camera to work like the one in `sol-v4-tower-contact-sheet.html`, with the left, middle and right buttons, before we go back to the gizmo. It does now.

**Short version:**

- **Left drag orbits, right drag pans, middle drag dollies, the wheel dollies.** Shift and left pans, as in sol-v4. Two fingers pinch and pan.
- **It orbits about what the middle of the view is on.** Sol-v4 always orbits the tower at the origin. A world here has no middle, so the camera picks the voxel at the middle of the view when you start, and orbits, pans and dollies about that point until something else moves the camera.
- **The wheel goes through walls**, as sol-v4's goes into the tower (push-through).
- **The fly speed moved to alt-wheel**, which is what it already was in edit mode. WASD, Q/E, shift, the arrows and the pad are unchanged.
- The decisions are a new pure module, `camera-core.js`, held in Node with 20 mutants. The page's wiring is held in the browser with real mouse, wheel and touch input, and 11 mutants.

## 1. The controls

| input | does |
| --- | --- |
| left drag | orbit about the target. A drag the view's height is a whole turn |
| right drag, or shift and left drag | pan. The target's point stays under the pointer exactly |
| middle drag | dolly. Up is out, down is in |
| wheel | dolly, eased (it glides to a stop) |
| two fingers | spread or pinch to dolly, move together to pan |
| alt-wheel | the fly speed (was the plain wheel) |
| WASD, Q/E, shift, arrows, pad | as before: fly and look from where you stand |

In edit mode:

- **The world tool** (the kit, shapes, rows, files) uses this camera for any drag that isn't on a handle. Before, a drag off the handles was a first-person look. A right click (no drag) still undoes and picks up, shift-click still drops at once, and a middle click does nothing. The wheel is still the scale.
- **The block tool** (clay, flat ground) is unchanged: it holds the pointer lock, and the mouse looks first person, like a game.

## 2. How it maps onto this viewer

Sol-v4's camera is an orbit camera: a target, a distance, an azimuth and an elevation. The stream viewer's camera is a fly camera: an eye, a yaw and a pitch. WASD, the pad, links, edit mode, actors and every selftest read and write those three. So I didn't add a second camera. The orbit camera is a way of moving the fly camera:

- **The target is `radius` along the view.** An orbit turns the yaw and pitch and puts the eye back at `radius` from the target. A pan slides eye and target together. A dolly changes `radius`.
- **The radius is picked, and kept.** The first gesture after anything else moved the camera casts a ray down the middle of the view (edit-core's `pick`, on the DAG, so it's exact at any lod) and takes the distance to the first voxel. Gestures after that keep it, so two drags in a row orbit the same point, as in sol-v4. Looking at nothing, it keeps the last radius (or the distance to the nearest voxel, at least 16).
- **What counts as "something else":** the page remembers the camera it last left. If the eye, yaw or pitch differ from that at the next gesture, the target is picked again. A wheel glide still running when the keys move the eye stops there.
- Sol-v4's azimuth is the yaw less π, and its elevation is minus the pitch. So its "drag right, azimuth goes down" is the same turn here, and the near side of what you're orbiting follows your hand.

## 3. Push-through

In sol-v4, dollying in never stops: once the camera is within a threshold of its target, the target is pushed on, so the wheel takes you into the tower. Here that takes you through walls and the ground, which is a fly camera's habit anyway.

The threshold had to follow the world's scale. Sol-v4's is a fixed 0.5 in a scene about 6 across. Here a world is 256 to a million voxels across. I made it **half a second of the fly keys**: the speed WASD flies at, which is the distance to the nearest voxel (clamped), times alt-wheel's speed. So it's large in open air and small in a cave, as flying is.

**One thing went wrong.** I first measured the threshold as the eye moved. Near a wall the distance to the nearest voxel goes to nothing, so the threshold fell to a voxel just as you reached the wall, and the wheel all but stopped there. Now it's measured where the target was picked and kept, as sol-v4's is constant. The test wheels into the ground from 200 away and must come out more than a hundred voxels past it. The version that measured as it went got 9 voxels past (that's one of the mutants).

The pace through: once at the threshold, a wheel notch (100 px, e^0.1) moves the eye about a tenth of the threshold. From 140 over the hills, the threshold is about 70, so that's 7 voxels a notch.

## 4. Choices you may want to change

1. **The target is the middle of the view, not the point under the pointer.** That's sol-v4's camera. Blender has an option to orbit about the point under the mouse instead. It's a one-line change (one of the mutants is that), if you'd rather.
2. **The wheel no longer sets the fly speed**; alt-wheel does. The HUD's speed line still shows it.
3. **The rates are sol-v4's**: a whole turn for a drag the view's height; e^0.001 a wheel pixel, e^0.005 a middle-drag pixel; the wheel's glide takes 1 − e^−8 of what's left each second.
4. **A pan is an exact grab** of the target's depth, by this viewer's field of view. Sol-v4's constant (2·radius/1.8) was for its own field of view.
5. **No click is taken outside edit mode**, so there's no "moved four pixels" rule there. Every move is a move.

## 5. Tests

- **`test/camera-core.test.js`** (~1 s), with arithmetic of its own: the basis against the page's written out; an orbit keeps the target and the radius, turns by 2π/height a pixel, comes back, stops at the pitch's ends, and takes the near side the way the hand goes; a pan moves the target's point on the page by exactly the drag, by the page's projection written in the test; a dolly keeps the target above the threshold, never comes nearer than it, and below it goes along the view by what the radius gave up; the glide's steps add up to exactly what was asked, at any frame times; buttons, wheel units, two fingers. Then **20 mutants** of the module's text.
- **`test/browser/camera.test.js`** (~11 s) drives the real mouse, wheel, keys and touch through DevTools on hills at D = 9, and holds the page's camera after each gesture to `camera-core` run **in the test file** from the page's camera before it: left, right, shift-left and middle drags, the wheel out and in, alt-wheel, a click that changes nothing, no context menu. The radius it picks must be the **raster's own distance** at the middle pixel, which the GPU drew and the page's pick never saw. After `D` flies the eye, it must be picked again. Wheeling into the ground must come out the other side. A pinch from 80 to 120 px must take the radius to two thirds. In the world tool: right, middle and left drags, and a middle click that opens no box. Then **11 mutants** of the page's wiring, each a copy of the page that must fail it.

## 6. What was run

- `npm test`: 314 pass (5 minutes), `test/camera-core.test.js`'s two among them.
- `npm run test:browser` on the Apple GPU: all 52 pass (19 minutes), `camera.test.js`'s two among them. The other suites that drive the mouse (the box's handles and its drags off the box in `scene.test.js`, the block tool in `edit.test.js`, the HUD's buttons in `stream.test.js`) pass unchanged.
- Not run: SwiftShader, any browser but headless Chrome, a real trackpad, a real touch screen. **I haven't felt it.** Headless Chrome's touch events are DevTools', not fingers.
