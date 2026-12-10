# Depth precision in deep worlds (the z-fighting past D ≈ 24)

*2026-12-09. You saw what looked like z-fighting in the grammar worlds at D ≥ 26, the same in Chrome, Firefox and Safari. This is the debugging: the cause, the measurement and the fixes on the table. Step 1, the near plane uncapped, was built the same day (§6), and step 2, reversed Z, after it (§7): with both, no view measured shows a wrong face, from outside or inside.*

**What changes a decision: dive-alternatives.md §3 predicted the raster's depth buffer would not break with depth ("perspective depth precision is set by the near plane, which already follows the clearance"). It does break.** The near plane is half the clearance but capped at 64 voxels, and the depth buffer is 24-bit with the usual perspective mapping. So the depth step at distance z is about z² / (near · 2^24) voxels, while a cell at distance z is z / 256 to z / 512 voxels across (a chunk splits under detail × its side, and the viewer's detail is 4). The step reaches a whole cell at about near · 2^24 / 400 voxels from the eye: 2.7 million with the cap of 64. D = 20 opens 2.1 million voxels out, so it's just inside. D = 26 opens 136 million out, 50 times past it. The faces behind a front face then win the depth test on scattered pixels, which is the speckle you saw. 21% of the covered pixels at D = 26's opening view are wrong, and 60% at D = 38's. It's in every browser because it's arithmetic, not a driver.

**Two fixes, one cheap and partial, one complete.** Taking the cap off the near plane (half the clearance, however large) fixes every view from outside the world: all six opening views drop to 0 wrong pixels, from a change to one line. From inside, near a surface, the near plane is small because something is near, and far surfaces seen through the holes still fight: 0.01–0.15% of pixels, at grazing angles millions of voxels off, which is the sparkle while flying in. Only a different depth mapping fixes those. A log depth written from the fragment shader fixes them, but it costs 20–30% of the raster pass on heavy views, because writing `gl_FragDepth` turns off the GPU's early depth test. Reversed Z into a float depth buffer gives the same precision for nothing, through `EXT_clip_control`. Chrome (158 here), Safari (since about 17) and Firefox (159 on) have it, and today's mapping is the fallback (all three of yours report it, Q3, answered 2026-12-09). But every reader of the raster's depth changes with it (§4).

## 1. How it was measured

A mutant copy of the page (gitignored, removed after) with two hooks that change nothing else. One overrides the near plane. The other is a uniform in the raster's fragment shader that writes `gl_FragDepth = log2(|rel| / near) / log2(far / near)`, a log depth from the fragment's distance to the eye. At 24 bits over the ~45 octaves from 0.05 to 2^40 that resolves about 2 × 10⁻⁶ of the distance, hundreds of times finer than any cell, so **it is the reference**: a pixel where the page's frame differs from it is a depth error. Each view is drawn raster only (`renderPixels`, 801 × 545), resident, in three ways: as the page draws it now, with the near plane uncapped, and with the reference. A pixel counts as wrong when its RGBA differs from the reference's by more than 24 in sum.

The world is frame10. The views are its opening view (outside the low corner, aimed at a solid voxel deep inside, grammar-deep.mjs's `solidAt`) and two points on the line to that voxel, 2^16 and 2^8 voxels from it. Headless Chrome on the M2 Max's GPU. Scripts in the session's scratchpad. They should become a permanent check if a fix is built (§5).

## 2. Wrong pixels against the reference

| D | view | eye to the aimed voxel | near | far | wrong now | wrong, near uncapped (its near) |
|---:|---|---:|---:|---:|---:|---:|
| 20 | opening | 2.1 × 10⁶ | 64 | 5.8 × 10⁶ | 0.24% | 0% (4.1 × 10⁵) |
| 20 | 2^16 | 65,536 | 64 | 5.2 × 10⁶ | 0.00% | 0% (1.9 × 10⁴) |
| 20 | 2^8 | 256 | 24 | 5.3 × 10⁶ | 0% | 0% (24) |
| 24 | opening | 3.4 × 10⁷ | 64 | 9.2 × 10⁷ | **9.7%** | 0% (6.6 × 10⁶) |
| 24 | 2^16 | 65,536 | 64 | 8.4 × 10⁷ | 0.01% | 0% (2.3 × 10⁴) |
| 24 | 2^8 | 256 | 0.43 | 8.5 × 10⁷ | 0.12% | 0.12% (0.43) |
| 26 | opening | 1.4 × 10⁸ | 64 | 3.7 × 10⁸ | **21%** | 0% (2.6 × 10⁷) |
| 26 | 2^16 | 65,536 | 64 | 3.4 × 10⁸ | 0.03% | 0% (1.8 × 10⁴) |
| 26 | 2^8 | 256 | 59 | 3.4 × 10⁸ | 0% | 0% (59) |
| 28 | opening | 5.4 × 10⁸ | 64 | 1.5 × 10⁹ | **34%** | 0% (1.0 × 10⁸) |
| 28 | 2^16 | 65,536 | 64 | 1.4 × 10⁹ | 0.07% | 0% (6.1 × 10³) |
| 28 | 2^8 | 256 | 15 | 1.4 × 10⁹ | 0.01% | 0.01% (15) |
| 32 | opening | 8.7 × 10⁹ | 64 | 2.4 × 10¹⁰ | **52%** | 0% (1.7 × 10⁹) |
| 32 | 2^16 | 65,536 | 64 | 2.2 × 10¹⁰ | 0.14% | 0.15% (84) |
| 32 | 2^8 | 256 | 60 | 2.2 × 10¹⁰ | 0.00% | 0.00% (60) |
| 38 | opening | 5.6 × 10¹¹ | 64 | 1.5 × 10¹² | **60%** | 0% (1.1 × 10¹¹) |
| 38 | 2^16 | 65,536 | 64 | 1.4 × 10¹² | 0.13% | 0.09% (784) |
| 38 | 2^8 | 256 | 33 | 1.4 × 10¹² | 0.02% | 0.02% (33) |

Percentages are of the pixels either frame covers. The opening views follow the arithmetic: wrong pixels start where the distance passes ~2.7 million (D = 20 is at 2.1 million and has a few), then climb with D. The views from inside have far fewer, and the diff pictures put all of them in one place: far walls seen at a grazing angle through holes, where the gap behind a front face is a cell or two and the depth step is larger.

![frame10 at D = 26, the opening view: the page now (left) and the log-depth reference (right)](images/depth-precision-frame10-d26.png)

*frame10 at D = 26 from its opening view. Left, the page as it draws now: the frames' far faces speckle through the near ones (the purple and blue behind the green face, right of centre). Right, the reference.*

## 3. What the fixes cost

**Uncapping the near plane** costs nothing at draw time. The cap of 64 came with the viewer's first commit (8a1e5b8, 2026-10-09) and no reason was written down. What it changes: with the eye far from everything, the near plane goes far out. Everything that clips at `view.near` moves with it: the edit outline, the occlusion's near-eye rule (`nearRadius`), the ray pass's start and the stencil pass. All of those already work at any near; it's the clearance that keeps them right. The one place a large near can now cut something it didn't is **the locked lod**: a locked cell is 2^lock voxels and can stand up to √3 · 2^lock nearer the eye than the voxel inside it, which half the clearance doesn't allow for. Today the cap hides that for clearances over ~128. A shadow cell can stand where no voxel is at all. So the near plane would need the locked cell size taken off the clearance when the lod is locked (`near = ½ (clear − √3 · 2^lock)`, floored at 0.05). That's a decision for a test, not a guess.

**A log depth from the fragment shader**, timed raster only, the same views, each page by itself (the medians of 9 runs of 4 draws, two rounds):

| world | D | view | cubes | depth as now | log `gl_FragDepth` |
|---|---:|---|---:|---:|---:|
| flakecube | 32 | opening | 0.56M | 2.5 ms | 3.0–3.4 ms |
| flakecube | 32 | 2^16 | 7.84M | 19.8 ms | 25.3–26.0 ms |
| flakecube | 32 | 2^8 | 6.99M | 17.6 ms | 22.4–22.5 ms |
| frame10 | 26 | opening | 0.59M | 2.3–2.5 ms | 3.8–4.4 ms |
| frame10 | 26 | 2^16 | 1.69M | 5.9–6.6 ms | 7.2–7.3 ms |
| frame10 | 26 | 2^8 | 1.78M | 5.7–6.3 ms | 7.4–7.8 ms |

20–30% on the passes that matter, in every world, for an error only deep worlds have. Not a default. It stays useful as the test's reference.

A log depth from the vertex shader (`gl_Position.z` set from log w) costs nothing but is only approximately right: depth is interpolated linearly across a triangle, which a log isn't, and near-plane clipping no longer happens at the near plane, so triangles crossing it come out stretched. Near the eye, where cells are a voxel at a voxel or two, that's where it would show. I wouldn't build it.

**Reversed Z** (`EXT_clip_control` with `ZERO_TO_ONE` and `LOWER_LEFT`, a `DEPTH_COMPONENT32F` target, the projection mapping near to 1 and far, or infinity, to 0, `depthFunc(GREATER)`, `clearDepth(0)`): float32's exponent then follows 1/z, which gives about the same relative precision at every distance, ~10⁻⁷. That's the reference's precision with nothing written by the shader. Support: Chrome has it (158 here, the extension reported); WebKit shipped it with Safari 17; Firefox from 159 by caniuse, with a Windows gap reported in Mozilla bug 1908745. A browser without it keeps today's mapping, so it can only get better, which fits "no platform shrinking": nothing is lost where it's missing.

## 4. What reversed Z would touch

Every reader of the raster's depth knows today's mapping, `f(1 − z) + z·n` style (GLSL_RAY_BOUND's comment). Each would take the mapping as a uniform, or be written twice:

- `rasterTMax` (the ray pass and `markTraced`) and its float64 copies in `boundProbe` and `maskProbe` (a CLAUDE.md twin).
- The stencil pass's box program (`boxProg`, `uNearFar`) and its depth state (`LEQUAL`, `LESS` at lines ~1137, 1154).
- Occlusion: the query pass's depth state, and `depthRunner`'s tile maximum (with reversed Z the farthest depth is the minimum) with occlusion-core's `hiddenByTiles`, which compares boxes against those tiles.
- SSAO's depth-to-position (`drawSSAO`, both programs) and its blur.
- The preview (`drawPreview`: its own depth buffer, `clearDepth(1)`, `LESS`/`LEQUAL`, and its read of the raster's depth).
- The bodies (`drawActors`), the wireframe and the outline, which share the depth target or its state.
- `renderDistances` (tooling) and colour mode 5 (which writes distance as colour, so it's unaffected).
- `viewProj`, used for culling (`frustumPlanes`) as well as drawing. The culling planes would come from a separate matrix, or `frustumPlanes` would read the reversed one.

The rule a change like this would add: **the depth mapping is decided in one place**, a JS function and a GLSL string, and the probes hold the GLSL to the JS.

## 5. Questions

1. **Uncap the near plane now?** It's the bulk of what you saw (every view from outside), it's one line plus the locked-lod bound (§3), and it changes no frame drawn within 128 voxels of a surface. The check is permanent: a browser test opening frame10 at D = 26 (or deeper) from its opening view and holding the raster to the log-depth reference, with a mutant restoring the cap. *My recommendation: yes, as step 1.*
2. **Reversed Z through `EXT_clip_control`, with today's mapping as the fallback?** It fixes the views from inside, the remaining sparkle, for nothing at draw time, but touches every depth reader in §4. *My recommendation: yes, as step 2, after step 1 is merged and you've flown it. If the sparkle from inside doesn't bother you once step 1 is in, leave step 2 parked here.*
3. **Can you check `EXT_clip_control` on your machines?** In each browser's console: `document.createElement('canvas').getContext('webgl2').getExtension('EXT_clip_control')`. An object means yes, null means no. Firefox's version matters most.
   **Answered 2026-12-09: all three have it.** You saw "(reversed Z)" in the HUD in Chrome, Safari and Firefox, so every browser you use draws with reversed Z, and the 24-bit mapping is only the fallback for other machines (§7).

Sources for §3's support: [the Khronos spec](https://registry.khronos.org/webgl/extensions/EXT_clip_control), [WebKit moving it out of draft, Nov 2023](https://lists.webkit.org/pipermail/webkit-changes/2023-November/293264.html), [caniuse, `clipControlEXT`](https://caniuse.com/mdn-api_ext_clip_control_clipcontrolext), [Mozilla bug 1908745](https://bugzilla.mozilla.org/show_bug.cgi?id=1908745), [web3dsurvey](https://web3dsurvey.com/webgl/extensions/EXT_clip_control).

## 6. Step 1, built

*2026-12-09, your answer to Q1: "yes, push it and build step 1".*

**One thing differs from what §3 said, and it's a bug the cap already had.** §3 said the cap hid the locked lod's problem for clearances over 128. It didn't hide it below that. On the sphere at D = 12 under lock 6, with the eye 38 voxels off the surface, the old near plane was 19 (half the clearance, under the cap), and the 64-voxel cell holding the nearest voxel stands 26 voxels proud of it, so its face was 12 voxels off the eye: the page cut the whole frame away. The new bound draws it.

**The near plane** is `nearOf` in stream-viewer.html: half the nearest distance anything drawn can have, with no cap. It's the smallest of three bounds:

- **The clearance, less how far the eye has moved since it was measured.** `view.clear` is read at the top of `move()`, before the eye moves, and a push-through or `camTo` can move the eye a long way in one frame. With the cap that cost at most 64; without it, one frame could have the near plane at half a clearance measured from far away. So `view.clear` is now an accessor that records the eye (`view.clearEye`) whoever sets it, `move()` and the twenty-odd selftest lines alike. By the triangle inequality, clear − |eye − clearEye| is still a lower bound.
- **Each drawn chunk coarser than lod 0: the larger of its box distance and clear − √3 · (cell − voxel).** Every lod rule keeps only occupied cells (shadow's columns pick the best *occupied* cell), so a drawn cube holds a voxel at least `clear` off, and none of its points is farther than √3 · (cell − voxel) from that voxel. At lod 0 a cube is a voxel. Under the viewer's rule the box distance is hundreds of cells, so this term only bites under the locked lod.
- **The nearest actor**, as before.

An empty world keeps 64. Nothing else changed: the far plane, the projection and the 24-bit target are as they were, so every reader of the depth (§4) sees the same mapping with a different near plane, which each already took as a uniform.

**The check is permanent** (`test/browser/depth.test.js`, testing.md): `depthSelftest()` draws each view as the page does, with a log-depth reference, and with the reference and the near plane at 0.05. It covers frame10 at D = 26 (with a jump inside), frame10 at D = 38, and the locked sphere. The result:

| view | near | wrong faces | cut |
|---|---:|---:|---:|
| frame10 D = 26, opening | 2.6 × 10⁷ | 0 | 0 |
| after the jump inside (7.1 × 10⁷ voxels) | 0.05 | 179 (step 2's) | 0 |
| frame10 D = 38, opening | 1.1 × 10¹¹ | 0 | 0 |
| the sphere, lock 6, 38 off | 0.05 | 0 | 0 |

Four page mutants each fail: the cap back (18,533 of 48,530 pixels the wrong face), the cell not taken off (the sphere cut whole), the eye's move not taken off (the jump cut whole), and another world's clearance carried (below).

**What the full browser suite found** (96 tests, 63 min). Two failures, one ours:

- **ray.test.js, from this change.** raySelftest's inner probe saved `view.clear`, moved the eye into a traced chunk, then put the eye back and assigned the saved number. The accessor stamped it with the eye it was assigned under, but it had been measured at the boot view, 2,300 voxels away: 2,381 voxels of clearance on an eye 66 from the row, the near plane at 1,178, and the ray pass started past 71% of the surface. With the cap, the same mistake cost at most 64. So **assigning `view.clear` says "measured here"**, and a selftest that puts the eye back measures again (`clearance()`). Two sites did the restore (raySelftest and occlusionSelftest), both fixed. The clearance also records its world now (`view.clearWorld`: W, the streamer's world, the universe), and `nearOf` measures again under any other: the inequality says nothing across worlds, and raySelftest loads its cases one after another without a `move()`. The locked view gets a swap for it: the clearance measured at the same eye in the sphere at D = 13 (1,767 voxels), that world loaded back, and nothing may be cut (the mutant cuts the whole frame, near 829).
- **edit.test.js, older than this branch.** The mutant "clay takes blocks alone" named a line that became a ternary's second arm when the grammar worlds joined it (3eb31cb, 2026-12-08), so its text was no longer found. The text is updated; the mutant is caught again.

I also checked whether traced pages need their own term (the ray pass starts at the near plane). They don't: a page entry keeps `gpu` buffers for the marking pass, so it is in the list `nearOf` reads already. With the eye inside a lod-6 page (`?ray=0` on the locked view) the near plane is 0.05 either way.

Q2 (reversed Z, for the sparkle left from inside) and Q3 (whether your browsers have `EXT_clip_control`) are still open.

## 7. Step 2, built: reversed Z

*2026-12-09, your answer to Q2: "merge please, then build step 2 reversed Z". Step 1 merged as PR #187.*

**From inside, nothing fights any more.** After the jump deep inside frame10 the old mapping still showed 179 wrong pixels at D = 26 and 246 at D = 38 (far walls through the holes, millions of voxels off, with the near plane at 0.05). Under reversed Z both are 0, against the same log-depth reference, and every view from outside stays 0. Where a browser lacks `EXT_clip_control` it draws exactly as after step 1.

| view | old mapping (24-bit) | reversed Z |
|---|---:|---:|
| frame10 D = 26, opening | 0 | 0 |
| after the jump inside (7.1 × 10⁷ voxels) | 179 | **0** |
| frame10 D = 38, opening | 0 | 0 |
| after the jump inside (2.9 × 10¹¹ voxels) | 246 | **0** |
| the sphere, lock 6, 38 off (and the swap) | 0 | 0 |

**The mapping is decided in one place**, the top of stream-viewer.html, before any shader:

- `DEPTH`: whether it is reversed (the extension is there and the link doesn't say `?reversez=0`), and with it the clear (0 or 1), the compare (`GREATER`/`GEQUAL` or `LESS`/`LEQUAL`) and the target's format (`DEPTH_COMPONENT32F` or 24). `clipControlEXT(LOWER_LEFT, ZERO_TO_ONE)` is called once there. It's the context's state, so every pass draws in the one mapping, the canvas's too (the preview sorts its cubes there).
- `forwardOfDepth(z, n, f)` (JS) and `GLSL_DEPTH`'s `forwardOfDepth` (GLSL): a window depth back to the forward distance. Reversed, it's n·f / (z(f − n) + n), written so that the tiny z of a far surface keeps its bits; a 1 − z anywhere would round them away. Today's is the old f(1 − z) + z·n.
- `viewProj`'s z row: reversed, z = n(f − t) / ((f − n) t), near 1 and far 0. The far plane stays finite, so clipping is what it was, and x, y and w are the same in both, so `pointerRay` and the tests' copies of the camera don't change.

**What reads depth now goes through it:** `rasterTMax` (the ray pass, `markTraced`), SSAO's `linearAt`, boundProbe's and maskProbe's float64 copies (now `forwardOfDepth` itself, so CLAUDE.md's twin is one function), and boundProbe's "an uncovered pixel reads the clear", which said 1. **What writes or compares it:** the query pass, the preview (its clear and both its compares), `frustumPlanes` (reversed, the far plane is z ≥ 0, not z ≥ −w).

**The depth tiles** (`?occlusion=depth`) needed the most thought. They held each tile's farthest depth as a 24-bit integer. Reversed, the farthest is the least, and a far surface's depth is a small float that 24 integer bits would round to 0: no tile would hide anything past a few thousand voxels. So `TILE_FS` takes the minimum and sends the float's 32 bits, and `hiddenByTiles` (occlusion-core) has a `reversed` option. It compares the box's nearest corner (the largest depth, no remapping from −1…1) against each tile with a relative margin of 2^-16, since the GPU's float32 and the core's float64 projection of the same corner differ in the last bits. The old path is untouched.

**It costs nothing measurable.** `streamBench` on §3's views (GPU timer, Apple M2 Max, Chrome 158, 1000 × 680, two rounds a mapping, interleaved), raster alone and with the depth tiles:

| view | cubes | raster, old | raster, reversed | hidden by the tiles (both) |
|---|---:|---:|---:|---:|
| flakecube D = 32, opening | 0.56M | 1.92–1.96 ms | 1.93–1.94 ms | 0 |
| at 2^16 | 7.84M | 20.4–20.5 ms | 20.7–21.1 ms | 211 |
| at 2^8 | 6.99M | 17.7–17.8 ms | 17.8 ms | 190 |
| frame10 D = 26, opening | 0.59M | 2.22–2.25 ms | 2.24–2.26 ms | 0 |
| at 2^16 | 1.69M | 5.6–5.7 ms | 5.5 ms | 15 |
| at 2^8 | 1.78M | 4.8–5.2 ms | 5.5–5.7 ms | 38 |

The spread between rounds is as large as the gap between the mappings. The tiles hide exactly the same chunks in both, so the float bits lose nothing to the integers they replace.

The full browser suite passes under reversed Z: 96 tests in 50 min.

**Two things the tests turned up:**

- **On the Apple GPU, `DEPTH_COMPONENT24` is float32.** Metal has no 24-bit depth (occlusion-core already said so). So the mutant "reversed Z into a 24-bit target" draws the same frames here and can't be caught on this machine. It isn't in the test. On a GPU with a real 24-bit depth it would lose most of the gain.
- **The old mapping's far plane never culled in deep views.** Its z row is −(f + n)/(f − n) = −1 − 2n/f, and viewProj's matrix is float32: 2n/f keeps a digit or two (the locked view's far plane is a few percent out), and past f/n ≈ 10⁷ it rounds to 0 and the plane is lost. It's harmless, because the GPU clips there anyway, and it's as old as the viewer. Reversed, the z row is n/(f − n) and keeps its bits, and the planes are held exactly.

**The checks are permanent.** `depth.test.js` runs every view in both mappings and asserts the mode it got. Under reversed Z it also holds the jumps to the reference, and `frustumPlanes` to points 0.1% either side of the near and far planes. Seven page mutants each fail: the four of step 1 (under the old mapping, since reversed Z would hide a near plane at 64), the matrix reversed with clip space not (117 wrong pixels after the jump), and today's far plane under reversed Z. `occlusion-core.test.js` holds the reversed tiles: a wall, a hole and the near plane, a wall 10⁸ off with the near plane at 0.05, the same no-point-shows property test, and three mutants of the reversed branch. ray.test.js's boundProbe holds the GLSL `forwardOfDepth` to the JS one. A wrong reversed formula in the GLSL alone fails it, checked once by hand.

Q3 was whether your browsers have the extension. The HUD says it: next to the near plane it reads "(reversed Z)" or "(24-bit depth)". **Answered 2026-12-09:** Chrome, Safari and Firefox all read "(reversed Z)". Nothing in this note is open any more.

