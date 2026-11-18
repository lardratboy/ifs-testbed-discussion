# The wireframe

Asked for on 2026-11-06: a toggle to see the wireframe of all the geometry being rendered, with a triangle count in the lower left.

## What it does

- `T`, or the **wireframe (T)** button at the top right, draws every triangle the raster pass shows as lines. `?wire=1` opens with it, and the switch writes that itself, so a reload keeps it.
- While it's on, the lower left corner shows the triangle count.
- It works with the HUD on or off and under the pointer lock (where `T` still works and the buttons go).

## What "all the geometry" turned out to mean

The viewer has two paths, and only one of them has geometry.

- **A raster chunk** is instanced cubes. Its lines are the real triangles, diagonals included.
- **A traced chunk has no triangles of its own.** The ray pass is one full-screen triangle, stencilled to a box per chunk. So a traced chunk shows as that box's outline, in the blue the path colour gives traced chunks. By density, far dense chunks are traced, so a wireframe of a dense world really does thin out into boxes in the distance. That isn't a bug: it's the picture of what each path costs.

## What the count means

```
49.2K triangles
raster 49.2K exposed of 285.8K sent
traced 8 chunks: 96 in boxes, 1 full-screen
```

- **Sent** is 6 a cube, because that's what the draw call issues. A cube is 18 indices whatever it shows, the three faces that can face the eye (12 a cube, 36 indices, before 2026-11-18: [city-frame-cost.md](city-frame-cost.md) §3): the vertex shader collapses a hidden face to a point after it has been sent. So sent is the raster's vertex cost.
- **Exposed** is 2 a shown face. It's exact, and it's the number to read for what can reach the screen. That block sent about 6 triangles for each one it exposed (the count above is from then), and sends about 3 since three faces a cube.
- **The headline** is exposed, plus 12 a stencil box, plus the ray pass's one triangle.

Two things it doesn't count, on purpose:

- **Back faces are in "exposed", and the wireframe doesn't draw them.** The GPU culls them after the count, so they're counted and not drawn, exactly half on the test block (24,576 faces, 12,288 of them drawn). Counting them exactly would need every record on the CPU, every frame, for each eye.
- **Occlusion's boxes aren't in it.** They ask a question and draw nothing.

## Decisions

1. **A pass after the whole frame, on the canvas**, like edit mode's outline. `renderView` runs exactly as it would, so occlusion keeps its depth, the streamer its choices, and the tests their frames. Skipping the solid frame would have saved time, but with no depth occlusion would call everything visible, and the wireframe would show geometry the frame doesn't draw. The cost is that the frame is paid for twice, and the fps corner shows that, so **don't read performance from the wireframe**. The HUD's `gpu` line still times only the normal passes.
2. **`gl.LINES` from a second range of the same index buffer.** WebGL2 has no polygon mode. A chunk's VAO holds its element buffer, so the 60 line indices sit after the 36 triangle indices, and a draw just starts at an offset. No VAO changes, and nothing extra per chunk.
3. **Its own program, with the same vertex shader plus one condition.** Lines have no `CULL_FACE`, so `WIRE_VS` drops back-facing faces itself. It's a second program so that the raster pass's shader, which every byte-for-byte test compares through, stays the same string.
4. **See-through, far chunks first.** Nothing here is solid, so depth would mean nothing but the order lines were drawn in. Drawing far chunks first lets near lines paint over far ones, at chunk granularity.
5. **One pixel**, because that's all `gl.LINES` gives in WebGL. The traced boxes use the outline's line program, so they're one CSS pixel too.
6. **The count is exact without keeping records.** The main thread drops records after upload, and a seam's extra faces depend on which sides are open that frame. But an open side adds only the boundary faces its cells didn't already show, and each face lies on one side, so the sides simply add up: `expandChunk` reports `quads` and `openQuads[6]`, and `quadsShown` adds the open ones. It costs a few additions a chunk a frame, whether the wireframe is on or not.

## Tests

- `chunk-core.test.js`: `quadsShown` against `shownMask` on every record, for all 64 sets of open sides.
- `stream.test.js`, "the wireframe": real keys and a real click, then the page's `wireSelftest()`:
  - An oracle projects every front-facing shown face's edges in float64, from `shownMask`. On a block seen from a corner, no lit pixel may be more than a pixel from an edge, and no edge's middle more than a pixel from a lit one (143,145 lit pixels, 61,440 edges, 0 stray, 0 missing).
  - The count against the records, on that block and on a sphere with seams between lods (38 of 48 chunks with an open side, 408,920 triangles).
  - A frame with the wireframe on, after it has run, equals the frame without it, byte for byte.
  - With only traced chunks: no raster, a box per chunk, and the count says so.
- `edit.test.js`, the pointer lock: the button goes with the mouse.

Mutants, each caught: back faces drawn too (799 stray pixels); only back faces drawn; no diagonals (2,284 edges missing); the count ignoring open sides (403,564 against 408,920); GL state left behind for the next frame.

## Trouble

The test's first run hung for 35 minutes at 0% CPU, with no Chrome left, and was killed. It then passed four times, three of them in a row on purpose, and the hang didn't come back, so its cause is unknown. `harness.js`'s `evaluate` has no time limit, so a Chrome that dies mid-test would hang like this. That guess is untested. If it happens again, run the suite under `timeout`.
