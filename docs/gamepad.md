# Flying with a gamepad

2026-11-03. You asked for joypad navigation in the stream viewer: WASD works, but a pad should be nicer for flying. The snippet you attached (`simplejoypad.js`) orbits a three.js camera around the scene's origin. The viewer's camera is a fly camera (an eye, a yaw and a pitch) with no centre to orbit, so the pad drives that camera the way the keys do.

## The layout

The Gamepad API's **standard mapping**, which Chrome and Safari report for Xbox and PlayStation pads:

| Control | Does | Keyboard / mouse equivalent |
|---|---|---|
| Left stick | move: forward/back, strafe | WASD |
| Right stick | look: yaw, pitch | drag, or the arrows |
| RT / LT | up / down, analog | E / Q |
| A (cross) or L3, held | ×8 | shift |
| RB / LB | speed ×2 / ÷2 | the wheel |
| Y (triangle) | freeze the cut | F |

The speed now shows in the HUD's `eye` line (`speed ×2.0`), with the pad's name when one is being read.

## How it's built

- **[pad-core.js](../pad-core.js)** is pure, like the other `-core` files. `readPad(pad, held)` takes a Gamepad (or anything shaped like one) and last frame's buttons. It returns the move, the look, boost, the buttons pressed this frame, and whether anything is off rest. All the decisions live there, so [test/pad-core.test.js](../test/pad-core.test.js) can check them with fake pads.
- **The page** ([stream-viewer.html](../stream-viewer.html), `padInput` and `move()`) polls `navigator.getGamepads()` once a frame and applies the result. The Gamepad API has no input events, only a snapshot. A browser lists no pad until a button is pressed with the page focused, so press any button first.
- **Dead zone:** radial, 0.15, then rescaled so the push starts at 0. A radial zone keeps a slight diagonal push diagonal; a per-axis zone would snap it to an axis.
- **Response:** the magnitude is squared, so a half push gives a quarter of the speed. The base speed already follows the local scale (§9.3's clearance), so this is fine control on top of it: creep up on a specimen, then push fully to cross the world.
- **Look rates** at full deflection are 2.2 rad/s (yaw) and 1.6 rad/s (pitch), a little faster than the arrows (1.5 and 1.2). These are first guesses; tell me if they feel wrong. They're `PAD.YAW` and `PAD.PITCH`.
- **Presses are edges**, so holding RB doubles the speed once, not once a frame.
- **The permalink** is saved when the pad comes to rest, just as a drag saves it on release.
- **A pad without the standard mapping** still gets axes 0–3 as the two sticks (the usual order). Its buttons may land elsewhere.

## Testing

- `test/pad-core.test.js`: the dead zone, the square response, the flipped y axes, edges, boost, missing axes, and picking a pad.
- `test/browser/stream.test.js`, "a gamepad flies the camera": headless Chrome has no pad, so the test replaces `navigator.getGamepads` with a scripted one. It checks that the eye moves, that RB's press counts once, that the view is saved at rest, and that the right stick turns without moving the eye.
- **A trap that was hit:** the first version slept 1.5 s and saw no frame read the pad. Right after boot, a SwiftShader frame took 400 ms, and `__stream` is refreshed only every 6th frame. The waits now count the page's polls instead.
- **Mutation check:** a copy of the page that doesn't save at rest fails the test.
- **What a real pad adds:** nothing here touches one, so whether the rates feel right is yours to judge.
