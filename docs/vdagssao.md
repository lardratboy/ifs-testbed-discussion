# Screen-space ambient occlusion on a voxel DAG (a study, 2026-11-13)

*While you think about colour and [densecolor.md](densecolor.md), you asked me to research and experiment with screen-space ambient occlusion: "I am curious to how this would affect our rendering speed and quality." This doc is the answer so far.*

*Nothing changed by default. I ran two experiments:*

- *A quality sketch, [experiments/ssao-sketch.mjs](../experiments/ssao-sketch.mjs) (~3 min, CPU). It holds SSAO to the ambient occlusion the world really has, traced in the DAG itself. Most SSAO write-ups have no ground truth; a DAG gives one for free.*
- *A prototype in the stream viewer, off unless asked for. `Y`, the new "AO" button or `?ssao=1` turns it on, and `?ssaoshow=1` shows the AO alone. [experiments/ssao-bench.mjs](../experiments/ssao-bench.mjs) (~6 min) times it on the GPU in headless Chrome, as `?ssaobench` does in any browser.*

*Recommendations are marked; §10 is the questions only you can answer.*

## The short version

- **Our worlds want AO more than most.** The shading has six normals, so every face that looks the same way is the same shade, however deep it sits. Looking down a cave tunnel, every terrace facing you is one tone, and the wall reads as a flat smear. AO puts back the contact shadow at each step (§1, and the caves pictures in §5).
- **SSAO plugs in almost for free.** The raster pass already draws into a depth *texture* (the ray fix needed one), and every face is axis-aligned, so normals rebuild from depth and snap to an axis exactly, wrong on 3–7% of pixels where voxels are several pixels wide. The prototype is two passes after `renderView`: no frame the tests compare changes (§3).
- **Quality against the truth** (§4): GTAO, the horizon-based kind, beats the classic hemisphere kernel on every view, for the same 16 depth reads a pixel.
  - Where voxels are 3 px wide or more, GTAO correlates **0.81–0.90** with the real AO. That's the caves and a kit street at the sketch's 400×250, and hills and the knight at 1200×750 (§4.1). The viewer at 2560×1600 has more pixels than either.
  - Where voxels are 1–2 px, the small creases fall under a pixel: 0.40–0.67 at a radius of 2. At the kit's opening view (a fifth of a pixel a voxel) it switches itself off.
  - 32 reads instead of 16 buy almost nothing (+0.00 to +0.03 correlation).
- **SSAO errs light, almost never dark.** Occluders it can't see go missing: anything behind the front surface, off screen, or under a pixel. At R = 8 voxels, 10–20% of pixels come out more than 0.2 too light. Under 0.5% come out too dark.
- **Voxel corner AO**, block games' trick, comes from the DAG exactly (three neighbours per face corner). It correlates **0.91–0.96 with the real short-range AO on every view**, far ones included, and costs nothing per pixel. It needs 20 more bits a record and a stamp of 27 nodes instead of 7 (§7).
- **Speed** (§5, an M2 Max in Chrome at 2560×1600, on a machine that was drawing other pages too):
  - GTAO 2×4 at half resolution adds **1.1–1.9 ms** in the caves (a 0.9 ms frame), 0.3–1.3 ms on hills, and 0.2–0.3 ms at the kit's opening view.
  - Full resolution adds 2.4–3.6 ms in the caves, and 32 reads a pixel 3.9–5.5 ms.
  - Heavy frames hide some of it: the GPU overlaps the next frame's vertex work with it.
  - GPU timer queries over-charge SSAO on this GPU, so the bench uses the wall clock.
  - **In Safari** (your bench, §5.4) the default adds **1.25 ms** in the caves (a 0.75 ms frame), the same as Chrome. The blur is 0.75 ms of it.
- **Three bugs, all found by flat ground**, which has nothing to occlude: clamping before the blur, a blur that kept one row of its tile at grazing angles, and half-resolution noise with 4 of its 16 rotations. Flat ground went from 0.91 to 0.99 (§5.3). They're the kind a first SSAO ships with.
- **The traps specific to us** (§6): the ray pass writes no depth, so traced chunks get no AO. A near plane at 0.05 voxels makes 24-bit depth coarser than a voxel by 900 voxels out, well inside SSAO's reach. And AO multiplies the whole lit colour, because shading happens before AO exists.
- **Recommended:** keep SSAO as the opt-in it is now, try it in Safari (`Y`, and `?ssaobench`), and make **corner AO in the job** the next experiment. It's what the DAG is good at, it's view-independent, and it would give both paths the same answer (§8).
- **Decided (2026-11-13, §5.4):** SSAO stays off by default while the lod jumps and acne are still being evaluated. It stays as built: no corner AO sketch, the multiplied look, R = 8.

---

## 1. Why a voxel world wants AO more than most

`shadeOut` (stream-viewer.html) lights a face by its normal alone:

```
shade = 0.55 + 0.45 · max(n · L₁, 0) + 0.12 · max(n · L₂, 0)
```

There are six normals, so there are six shades of each colour. Two faces looking the same way get the same shade whatever is around them. The only cue for depth is the fog, which is set for whole worlds (`1 / (1.5 × side)`).

So wherever the view runs *along* terraces, they vanish. The caves are the worst case. The start chamber looks down a tunnel, and every riser faces the eye. Without AO it's one smear of brown; with it, each terrace has a dark line at its foot:

| off | GTAO, the prototype's defaults |
|---|---|
| ![caves, no AO](images/ssao-gpu-caves-off.jpg) | ![caves with AO](images/ssao-gpu-caves-on.jpg) |

([The AO alone](images/ssao-gpu-caves-ao.jpg).)

Hills have the same terraces, seen from above. They already show as lines (a riser is a different shade from a top), and AO makes them read as steps:

| off | on | AO alone |
|---|---|---|
| ![hills, no AO](images/ssao-gpu-hills-off.jpg) | ![hills with AO](images/ssao-gpu-hills-on.jpg) | ![hills, the AO](images/ssao-gpu-hills-ao.jpg) |

Block games found the same thing early: Minecraft's "smooth lighting" is per-vertex AO. So the question isn't whether AO helps here. It's which AO, and what it costs.

## 2. SSAO on one page

Screen-space AO estimates, for each pixel, how much of the hemisphere above its surface is blocked nearby. It uses only what the frame drew: the depth buffer, a normal, and some noise.

- **The hemisphere kernel** (Crytek 2007, as LearnOpenGL teaches it): N points in a hemisphere about the normal, each projected to the screen. A point is occluded if the depth buffer is nearer than it is there, with a range check so far-off surfaces don't count.
- **Horizon-based** (HBAO 2008; GTAO, Jimenez et al. 2016; Intel's XeGTAO is the reference code): a few screen directions ("slices") a pixel. Along each, step outward both ways and keep the highest horizon. Integrate the visible arc against the cosine, exactly, per slice. It's what current engines use.

Both read N depths a pixel, typically at half resolution, then blur away their noise. Both share four failure modes:

1. Only the front layer exists. Nothing behind a visible surface, and nothing off screen, can occlude.
2. Depth is taken as infinitely thick, which draws halos behind thin edges.
3. The answer depends on the view.
4. The radius is in world units. Where it's under a pixel, the AO stops.

## 3. Where it fits in our frame

`renderView` draws the raster pass into `rasterTarget`: an RGBA8 colour renderbuffer and a **DEPTH_COMPONENT24 texture**. The texture exists because the ray pass stops each ray at the raster's depth (docs/ray-depth-plan.md). Then the stencil marks the traced chunks, the ray pass runs on those pixels, and the colour is blitted out.

- **The depth is already a texture.** SSAO needs no new render target to try.
- **Normals come from depth, exactly enough.** Every face is one of six, so the normal rebuilt from depth (of each pair of neighbours, the one on the same plane, crossed) can be **snapped to the nearest axis**. In the sketch the snapped normal is wrong on 3–7% of pixels where voxels are 5 px wide (pixels at edges), 17% at 1.7 px (the knight), and 35% at 1 px (hills). A normal buffer would be one more attachment the raster pass writes.
- **The ray pass writes no depth.** Its first version wrote `gl_FragDepth` and lost early depth rejection (ray-findings.md), so it was taken out. To SSAO, traced chunks are sky. Raster only is the default since 2026-11-09, so the prototype is right by default and wrong under `?ray=density` (§6.1).
- **Shading happens first.** The frame is shaded in the forward pass, so AO can only multiply the finished colour, direct light included (§6.4).

**The prototype** (`drawSSAO`, after `renderView` like the wireframe): two full-screen passes reading the depth texture and nothing else.

1. **AO**, at full or half resolution into an RG8 target: GTAO with `slices × steps` reads each way, the normal rebuilt and snapped, its code (1–6) in G.
2. **Blur and multiply**, at full resolution: the 4×4 AO texels the noise tiles over, kept only if they're **the same face**: the same normal code, and on this pixel's plane, `|(P_t − P₀) · n| < 0.05 + 0.002 z` (§5.3). The result is faded by the frame's fog and multiplied onto the canvas (blend `ZERO, SRC_COLOR`).

Defaults: 2 slices × 4 steps (16 reads), half resolution, R = 8 voxels. `?ssao=slices,steps,scale,radius` picks others. Nothing in `renderView` changed, so no frame a test compares can change. The HUD shows the passes' GPU time beside the raster's, where the browser has timers.

## 4. Quality: SSAO against the AO the world really has

**The method** ([experiments/ssao-sketch.mjs](../experiments/ssao-sketch.mjs)):

- **The G-buffer:** one ray a pixel through the DAG at lod 0 (kit-sketch's walk), giving depth and face normal, as the raster would. 400×250 pixels.
- **The reference:** at each hit, **128 cosine-weighted rays marched voxel by voxel through the DAG** for R voxels. AO is the share that escape. That's exactly the quantity SSAO approximates, here computed exactly.
- **Measured against it:**
  - the hemisphere kernel (8, 16, 32 samples);
  - GTAO (2×4 and 4×4, the page's algorithm);
  - GTAO again on the depth the viewer really has: quantized to 24 bits at the view's own near plane and at 0.05, with normals rebuilt from depth;
  - voxel corner AO (§7).

  All screen-space kinds get the same noise and the same-face blur.
- **The figures:** the correlation with the reference (1 is perfect, independent of overall darkness), the mean absolute error, and the share of pixels more than 0.2 off either way.

Pictures, one per view: the top row is shaded (none, the reference at R = 8, GTAO, hemisphere, corner AO), the bottom row the AO alone (reference, GTAO, hemisphere, corner, GTAO on 24-bit depth at near 0.05).

![kit, close](images/ssao-kitnear.png)
![caves](images/ssao-caves.png)
![the knight](images/ssao-knight.png)

(Also [the street](images/ssao-kit.png), [hills](images/ssao-terrain.png), [the kit's opening view](images/ssao-kitfar.png), [flat ground](images/ssao-flat.png).)

**R = 8 voxels** (the prototype's radius), 16 depth reads a pixel each:

| view | a voxel is | real AO, mean | hemisphere 16: correlation, error | GTAO 16: correlation, error | GTAO too light by > 0.2 | GTAO too dark by > 0.2 |
|---|---:|---:|---|---|---:|---:|
| caves, the start chamber | 5.8 px | 0.661 | 0.80, 0.151 | **0.86**, 0.097 | 10.6% | 0.0% |
| kit, a street (D = 10) | 5.5 px | 0.862 | 0.79, 0.090 | **0.81**, 0.080 | 14.2% | 0.3% |
| kit, close | 4.8 px | 0.795 | 0.77, 0.134 | **0.84**, 0.105 | 20.0% | 0.1% |
| the knight (D = 8) | 1.7 px | 0.737 | 0.79, 0.129 | **0.82**, 0.100 | 16.4% | 0.1% |
| hills (terrain, D = 10) | 1.0 px | 0.750 | 0.52, 0.138 | **0.77**, 0.103 | 16.7% | 0.1% |
| kit, the viewer's opening view | 0.2 px | 0.863 | 0.32, 0.186 (29% too dark) | 0.46, 0.117 | 22.3% | 0.1% |
| flat ground (nothing to occlude) | 32 px | 1.000 | mean 0.982 | mean **0.997** | 0% | 0% |

**R = 2 voxels**, with corner AO beside it (it reaches one voxel):

| view | hemisphere 16 | GTAO 16 | **corner AO** |
|---|---|---|---|
| caves | 0.82, 0.196 | 0.89, 0.096 | **0.95**, 0.119 |
| kit, a street | 0.66, 0.055 | 0.84, 0.034 | **0.94**, 0.028 |
| kit, close | 0.76, 0.085 | 0.89, 0.049 | **0.94**, 0.053 |
| the knight | 0.56, 0.135 | 0.67, 0.115 | **0.94**, 0.091 |
| hills | −0.02, 0.190 | 0.40, 0.168 | **0.96**, 0.093 |
| kit, opening view | off (under a pixel) | off | **0.91**, 0.027 |

(Correlation, then mean absolute error. Corner AO's error is its brightness scale, a choice: `0.4, 0.6, 0.8, 1` for 0–3 open neighbours. Its correlation is the fair comparison.)

What the tables say:

1. **GTAO over the hemisphere kernel, everywhere.** Same reads, closer every time, and the hemisphere's errors include real halos: at the kit's opening view it's too dark on 29% of pixels, where GTAO is on 0.1%. **(Recommended: GTAO.)** The prototype is GTAO.
2. **More reads don't help.** 32 against 16: +0.00 to +0.03 correlation for either kind. Where SSAO is wrong, it lacks *information* (what's hidden), not samples.
3. **It errs light.** "Too light" is 10–22% of pixels at R = 8 and "too dark" under 0.5%. The missed occluders are behind the front surface (an overhang's underside, a gap behind a pillar) or off the frame's edge. Its darkening is believable; it's just less than the truth.
4. **Pixels per voxel decide it.** At 5–6 px a voxel, correlation 0.81–0.89 at either radius. At 1–2 px, 0.77–0.82 at R = 8, where the occluders span several pixels, but 0.40–0.67 at R = 2, where they don't. **At 2560×1600 you have 6.4 times the sketch's pixels**, so a view's voxels are 2.5 times wider there than in these tables, and §4.1 shows that's enough to lift the knight and hills to 0.86–0.90.
5. **24-bit depth costs nothing on these views.** The rows on 24-bit depth match the float rows to ±0.01, at the view's near plane and at 0.05. These views never look further than 640 voxels. §6.2 has where it does break.
6. **Corner AO is the most faithful short-range AO.** 0.91–0.96 on every view, at any resolution, including the 0.2 px opening view, where screen space has nothing. It sees what's behind and beside, because it asks the world, not the screen. But it reaches one voxel. The 8-voxel occlusion of a tunnel or a doorway is beyond it, which is where SSAO does well.

### 4.1 At three times the resolution

The views above are 400×250. The viewer at 2560×1600 has 6.4 times the pixels, so the same view's voxels are 2.5 times wider. The same three views again at **1200×750** (3× each way, `--size=1200x750`), correlation and error:

| view | a voxel is | GTAO 16, R = 2 | GTAO 16, R = 8 | hemisphere 16, R = 8 | corner AO | normals from depth wrong |
|---|---|---|---|---|---|---|
| kit, close | 4.8 → 14.5 px | 0.89 → **0.90**, 0.046 | 0.84 → **0.84**, 0.105 | 0.77 → 0.77 | 0.94 → 0.94 | 3.4% → 1.0% |
| the knight | 1.7 → 5.2 px | 0.67 → **0.86**, 0.085 | 0.82 → **0.89**, 0.090 | 0.79 → 0.88 | 0.94 → 0.94 | 17% → 2.8% |
| hills | 1.0 → 3.0 px | 0.40 → **0.76**, 0.107 | 0.77 → **0.90**, 0.073 | 0.52 → 0.84 | 0.96 → 0.96 | 35% → 18% |

GTAO's "too light by > 0.2" at R = 8 falls with it: the knight 16% → 10%, hills 17% → 8%.

So **the low resolution was the sketch's handicap, not SSAO's.** Once a voxel is 3–5 px wide, GTAO correlates 0.86–0.90 on all three views, and the knight and hills join the caves and the kit. Kit-near barely moves, because its voxels were wide already. What stays is what more pixels can't fix: occluders behind the front surface, which keep GTAO 8–20% too light on some pixels.

Corner AO doesn't move at all. It never looked at the pixels.


## 5. Speed: the prototype on the GPU

`ssaoBench()` converges the view, then times each setting against none. [experiments/ssao-bench.mjs](../experiments/ssao-bench.mjs) runs it in headless Chrome on the M2 Max (ANGLE on Metal) at **2560×1600** (1280×800 at 2×, a retina laptop's window). It measures frames by the wall clock: off and on in alternating batches of four, each batch finished with a read-back, and the median of each pair's difference.

**A caveat first: the machine wasn't idle.** Your own Chrome sat at 100% CPU and Safari's GPU process was busy (a page drawing every frame, I think), with a load average of 5–7 throughout. The caves' frame without SSAO measured anywhere from 0.84 to 1.66 ms across runs. So every number below is a range over three to five runs, and the lowest are the most trustworthy. **Please run `?ssaobench` in Safari** for numbers that are yours.

What SSAO adds to a frame, ms (ranges over runs; "off" is the frame itself):

| view | cubes | AO on | mean AO | off | passes alone, half | GTAO 1×4, half | **GTAO 2×4, half** (default) | GTAO 2×4, full | GTAO 4×4, full | GTAO 2×8, full | 2×4, R = 32, full |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| caves | 0.04M | 100% | 0.82 | 0.84–1.2 | 0.7–1.9 | 0.9–1.9 | **1.1–1.9** | 2.4–3.6 | 3.9–5.5 | 3.8–5.3 | 3.1–4.9 |
| hills | 0.80M | 44% | 0.91 | 3.6–6.3 | 0.1–1.2 | 0.3–1.1 | **0.3–1.3** | 0.6–2.1 | 1.1–1.8 | 0.9–2.4 | 0.6–1.8 |
| kit, opening view (two calm runs) | 1.5M | 42% | 1.000 | 6.9–7.0 | 0.0–0.3 | 0.3–0.5 | **0.2–0.3** | 0.5–0.6 | 0.5–0.6 | 0.3–0.4 | 0.8–1.0 |
| kit street, D = 14 | 5.6M | 100% | 0.94 | 22–32 | noise | noise | **1.3–1.5** | noise | 1.9–2.7 | 0.8–1.9 | 1.2–2.5 |
| flat ground, D = 20 | 1.9M | 52% | 0.99 | 7.7–11.8 | noise | noise | noise | noise | noise | noise | noise |

("noise": runs disagreed by more than the effect, some by negative differences. The street's 22–32 ms frame and flat ground's 8–12 ms swing by more than SSAO costs. The ranges run over every run, before and after the fixes in §5.3; the same-session A/B there says the fixes cost 0–0.5 ms, inside the spread.)

### 5.1 What the numbers say

1. **The cheapest useful setting is 2×4 at half resolution: 1.1–1.9 ms where the whole screen is close geometry** (the caves), less where much of the screen is sky or far away. The AO pass at half resolution is a quarter of the pixels, and in the caves crop below half and full look the same, apart from a few light pixels on step edges where a half-resolution texel came from the neighbouring face.

   | half resolution | full resolution |
   |---|---|
   | ![half](images/ssao-gpu-caves-ao-half.jpg) | ![full](images/ssao-gpu-caves-ao-full.jpg) |

2. **The passes cost about as much as the AO.** The two passes with no AO work in them (no slices) are 0.7–1.9 ms in the caves, most of what 2×4 costs. That's the blur: 16 taps at full resolution, each reading the depth texture. Carrying each texel's depth in the AO target (RGBA16F) so the blur needn't read the depth texture saved 0.05 ms, so I dropped it. A separable or half-resolution blur would be the next thing to try.
3. **Cost follows the pixels AO works on, not the cubes.** The caves (40K cubes, every pixel near) cost the most. The kit's opening view (1.5M cubes) costs almost nothing, because AO is off wherever 8 voxels is under a pixel, which there is everywhere: its mean AO is 1.000. **SSAO is free exactly where it does nothing.**
4. **Heavy frames hide some of it.** On the street (5.6M cubes, 22+ ms), 2×4 adds about 1.3 ms, not the caves' cost scaled up. While SSAO's fragments run, the GPU starts the next frame's vertex work, and this frame is vertex-heavy. The street is also where AO shows least: a dense jumble in gamut colours, whose AO is fine speckle ([on](images/ssao-gpu-street-on.jpg), [the AO alone](images/ssao-gpu-street-ao.jpg)).
5. **GPU timer queries over-charge SSAO here.** The first bench used `EXT_disjoint_timer_query_webgl2`, which headless Chrome offers on Metal. It said the passes alone cost 3.6 ms on the street and 1.0 ms in the caves, growing with the raster pass before them. Apple's GPUs defer a render pass's work, and the timer that brackets SSAO absorbs part of the raster's. The wall clock is the default (`--clock=timer` keeps the other). The HUD's "ssao" timing has the same bias.

### 5.2 Against a frame budget

At 60 Hz a frame has 16.7 ms. The caves draw in about 1 ms, so 1–2 ms of SSAO is a doubling that doesn't matter. Flat ground and hills (3–8 ms) have room. The D = 14 street was already over budget at 22–29 ms, and SSAO is 5% of it. Safari has been about half Chrome's cost on the same GPU in every earlier bench (path-cost results), so on your machine I'd expect under a millisecond. That guess was wrong: §5.4 has your Safari numbers, and SSAO costs Safari what it costs Chrome.

### 5.3 Three bugs flat ground found

Flat ground at D = 20 has nothing to occlude, so its AO must be 1 everywhere. The first prototype gave **0.91**: a smooth grey, darkest where the ground was seen most obliquely. Three separate causes:

1. **Clamped too early.** Unoccluded GTAO is 1 only *on average over slice directions*; one slice alone ranges about ±0.5 at grazing angles (checked numerically). Clamping each pixel to 1 before the blur cuts off the top of that spread, which biases dark: 4% at grazing angles with two slices. Now the AO target holds half the unclamped value, and the blur clamps after averaging.
2. **The blur kept one row.** It accepted a texel within 2% of the pixel's depth. At a grazing angle each row of the 4×4 tile is more than 2% further than the one below, so only the pixel's own row passed: 4 of the tile's 16 noise rotations, not a fair average. A voxel world has a better test. Same normal code, and the texel lies on this pixel's plane. That's exact at any angle. It costs 0–0.5 ms by a same-session A/B (`depthBlur: true`), within the noise once AO is on.
3. **Half-resolution noise took 4 of its 16 values.** The noise index came from the frame pixel, `p = 2q`, whose coordinates are always even. So the tile held rotations 0, 0.18, 0.24 and 0.94 of π, bunched to one side. Indexed by AO pixel, it holds all 16.

After all three: **0.982 with the eye 64 voxels up, 0.989 at 2 up** ([the AO alone, eye 2 up](images/ssao-gpu-flat2-ao.jpg)). The remaining 1–2% is GTAO's own: slices taken in the screen plane aren't evenly spread around a view ray that's off the screen's centre (−1.4% under the centre, +4.5% in the corners, before the clamp). XeGTAO shares it. The CPU sketch's flat ground is 0.997.

These are the bugs a first SSAO usually ships with, and they show as "AO looks a bit dirty". A scene with a known answer, here flat ground, caught all three. If SSAO ever becomes a default, that case should be a probe in the page's tests (§6.6).

### 5.4 Your Safari numbers (2026-11-13)

Your `?ssaobench` from Safari on the M2 Max. The page doesn't say which world it was. The "off" frame of 0.75 ms matches the caves' (Chrome's was 0.84–1.2; hills' was 3.6 or more), so I read it as the caves.

| setting | frame, ms | SSAO adds, ms | Chrome, caves (§5) |
|---|---:|---:|---:|
| off | 0.75 | n/a | 0.84–1.2 |
| passes, no slices, half | 1.50 | 0.75 | 0.7–1.9 |
| passes, no slices, full | 1.75 | 1.00 | n/a |
| GTAO 1×4, half | 1.75 | 1.00 | 0.9–1.9 |
| **GTAO 2×4, half** (default) | **2.00** | **1.25** | **1.1–1.9** |
| GTAO 2×4, full | 3.00 | 2.25 | 2.4–3.6 |
| GTAO 4×4, full | 4.00 | 3.25 | 3.9–5.5 |
| GTAO 2×8, full | 3.75 | 3.00 | 3.8–5.3 |
| GTAO 2×4, R = 32, full | 3.50 | 2.75 | 3.1–4.9 |

**Every number is a multiple of 0.25 ms, and that is Safari's clock.** Safari rounds `performance.now()` to whole milliseconds on a page that isn't cross-origin isolated. The bench times batches of four frames, so a frame's share comes in quarters. Each row is good to about ±0.25 ms, which is enough to read.

What it says:

1. **SSAO costs Safari about what it costs Chrome.** The default adds 1.25 ms in the caves, at the low end of Chrome's busy-machine range. Safari's raster frame has been about half Chrome's in every earlier bench, but SSAO is two full-screen fragment passes with almost no draw calls, so there's no driver overhead for Safari to save. That explains why the advantage doesn't carry over.
2. **The blur is most of it.** The passes with no AO work in them cost 0.75 ms of the default's 1.25. The AO itself, 2 slices of 4 steps at half resolution, is the other 0.5. §5.1's point 2 holds in Safari: a separable or half-resolution blur is where to cut first.
3. **Full resolution roughly doubles it** (2.25 ms), and more slices or steps cost as Chrome's did. Half resolution stays the right default.
4. **Against the frame**, the caves draw in 0.75 ms, so the default more than doubles their frame and still leaves 14 ms of a 60 Hz budget. On hills and the kit it would be a smaller share.

**Your answers to §10:** keep it off by default while you evaluate the lod jumps and acne; you're fine with how it is now (no corner AO sketch, the multiplied look kept, R = 8 for now); you need more time with it before having a real opinion. So it stays as built: an opt-in prototype, nothing further planned.

## 6. Traps specific to this engine

### 6.1 The ray pass has no depth

Traced chunks write colour only. To SSAO they are sky: they get no AO, and the raster beside them isn't occluded by them. The default has been raster only since 2026-11-09, so this bites only under `?ray=density` or `?ray=<lod>`.

The fix: the ray pass writes its hit distance into a second colour attachment (R32F) that SSAO reads instead of the depth texture where it's set. `gl_FragDepth` was the expensive way: it costs early depth rejection (ray-findings.md, the third bench).

### 6.2 24-bit depth and a near plane that follows clearance

`view.near` is half the clearance, between 0.05 and 64 voxels: small near rock, large in the open. Window depth steps by 2⁻²⁴, which at forward distance z is about z² / (near · 2²⁴) voxels. SSAO at R voxels stops where R is under a pixel, at z = R · (height / 2) / tan 0.45:

| near | depth step at 100 voxels | at 1,000 | at 10,000 | a 0.1-voxel step at | a 1-voxel step at |
|---:|---:|---:|---:|---:|---:|
| 0.05 | 0.012 | 1.2 | 120 | 290 | 916 |
| 0.5 | 0.0012 | 0.12 | 12 | 916 | 2,896 |
| 4 | 0.00015 | 0.015 | 1.5 | 2,591 | 8,192 |
| 32 | 0.000019 | 0.0019 | 0.19 | 7,327 | 23,171 |

| screen height | AO off past (R = 2) | R = 8 | R = 32 |
|---:|---:|---:|---:|
| 1,000 px | 2,070 | 8,281 | 33,123 |
| 1,600 px | 3,312 | **13,249** | 52,996 |
| 2,160 px | 4,472 | 17,886 | 71,545 |

So with the eye against a wall (near 0.05) on a 1600 px screen, depth is coarser than a voxel from 916 voxels out, and R = 8 AO keeps running to 13,249. In that band AO works from noise.

No view I measured reached it. The sketch's views stop at 640 voxels, and on flat ground the far band is a few rows under the horizon. So it's a prediction, not a picture. Two cures:

- fade AO where the depth step passes about R / 10 (two lines of shader);
- give the raster a linear depth to write (an R32F attachment, the same as the ray pass would need).

`EXT_clip_control` would allow reversed-Z, but WebGL support for it is uneven.

### 6.3 Level of detail

A coarse cell is 2^lod voxels drawn as one cube, and SSAO sees the cubes, so a lod-3 street gets AO at the scale of 8-voxel cells. Mostly that's right: the cell is what's on screen. Two things follow:

- **AO changes when a chunk changes lod**, a small pop on top of the geometry's own.
- **Lod acne's holes** (lodacne.md) are depth holes too. A see-through hole in a coarse brick shows the sky or what's behind, and AO around it does whatever that depth says.

### 6.4 Multiply, or ambient only

`shadeOut` is 0.55 of ambient plus up to 0.57 of direct light, so a sunlit top face is about 60% ambient. AO should darken only the ambient part. The prototype multiplies the finished colour, so lit faces darken by AO rather than by `0.6 · AO + 0.4`: up to 40% too much on sunlit faces in the darkest corners.

Doing it right needs AO before shading: a depth-only pre-pass, or the raster pass writing albedo and normal for a deferred shade. Either is a bigger change than this prototype wanted. The look you see now is the stronger version.

### 6.5 Noise and stability

The noise is a fixed 4×4 tile in screen space and there's no temporal filter, so AO is stable while still and shimmers a little while moving (the tile slides over the world). Temporal accumulation is the usual cure, and it needs motion vectors we don't have.

### 6.6 Tests

Nothing SSAO draws is in a frame a test compares, so every suite is as it was. I ran `stream.test.js` and `camera.test.js` (the button sits beside the wireframe's) and both pass (§9).

If SSAO ever became a default, it would need a probe of its own, the way `previewSelftest` holds the preview:

- the page's AO on flat ground (1 everywhere);
- a single step against the sketch's CPU twin;
- mutants of the three bugs above.

## 7. What the DAG offers that a mesh engine doesn't

### 7.1 Corner AO in the job (recommended next)

A face corner is darkened by its three neighbours in the layer in front of the face: two sides and the diagonal, 0–3 of them solid. Interpolated across the face, that's the familiar soft crease. The sketch's correlation with the real short-range AO (R = 2) is 0.91–0.96 on every view at any resolution, against GTAO's 0.40–0.90 (0.76–0.90 once voxels are 3 px wide), and it costs nothing per pixel. What it needs:

- **The neighbourhood.** A cell's 26 neighbours. The record holds the 6 face bits (`shownMask`), so 20 more are needed: 12 edges and 8 corners. The attribute word has 14 reserved bits, not enough. So one more 32-bit word a record: records go from 8 bytes to 12, +50% of the cache's records and the upload. The vertex shader turns 20 bits into each vertex's AO, or the job packs the 24 corner values.
- **The stamp.** A cell at a chunk's edge or corner has diagonal neighbours in the 12 edge-adjacent and 8 corner-adjacent chunks. **The stamp goes from 7 nodes to 27** (stream-core §2c), and an edit repaints chunks across corners too. It's the one real change to the streamer's rules, and "same stamp, same bytes" holds it.
- **Coarse lods.** The job emits coarse cells by the lod rule. Their neighbours are the coarse cells of the same rule, so AO comes out at the cell's scale, consistent with what's drawn. The shadow rule's kept cells would need their neighbours to be the kept ones, not the occupancy (the brick's rule is a function of the node, so it's computable).
- **The ray pass.** A traced hit would need the same bits. Its bricks are deduplicated 8³ bricks whose neighbours vary, so it would read the cover tree for the apron, or keep AO per page like the attribute block.
- **Cost of the job.** Not measured. The fast job already computes the face mask from a cached grid, and 20 more lookups a kept cell is perhaps 2–3× that part, which isn't the expensive part. `job-speed.mjs` would say.

Corner AO reaches one voxel. SSAO's strength is the 8-voxel tunnel. Together they'd cover both: corner AO always, SSAO for the mid-range where you want it.

### 7.2 World-space AO from the DAG's counts

`createCounts` gives every node its voxel count, so the DAG is already a density pyramid at every level, which is what voxel cone tracing (Crassin et al. 2011) builds by hand. A clipmap of occupancy around the eye, a few 64³ levels uploaded as 3D textures from the counts, would let each pixel trace four to six cones a few samples long. That gives view-independent AO at any radius, seeing behind and off screen. It's the most "DAG" answer, and the biggest build: a new texture set that follows the eye and edits. Not measured.

### 7.3 Distance fields

dagconvolutions.md's truncated distance field gives AO by a few reads along the normal, the classic distance-field trick. It needs the same 3D texture the cones would.

## 8. Recommendation

1. **Keep SSAO as an opt-in**, as it is: `Y`, the button, `?ssao=1`. GTAO 2×4 at half resolution, R = 8: about 1 ms where it matters on this machine in Chrome, nothing where it can't show, a big improvement in the caves and on hills, and an honest look elsewhere: never too dark, sometimes too light. **(Recommended.)**
2. **Before it could be a default:**
   - the ray pass writes its distance (§6.1);
   - AO fades where 24-bit depth runs out (§6.2);
   - a probe test with the three bugs as mutants (§6.6);
   - your Safari numbers (done: §5.4, 1.25 ms in the caves).
3. **Next experiment: corner AO in the job (§7.1).** Measure the job's cost and the bytes, change the stamp to 27 nodes, and draw it in both paths. It's exact, stable, view-independent, and costs no per-pixel time, which suits a renderer whose frame is mostly raster cost. **(Recommended as the next step if you want AO at all.)**
4. Not now: ambient-only AO (a deferred shade), temporal filtering, cone tracing. Each is a bigger change than what it would buy today.

## 9. What was run

- `node experiments/ssao-sketch.mjs`: seven views at 400×250, R = 2 and 8, all kinds above, with pictures. `--size=1200x750 --only=kitnear,knight,terrain --print` for §4.1.
- `node experiments/ssao-bench.mjs`: six views at 2560×1600, four times through as the bugs were fixed and to see the spread, then `--only=caves,hills,flat2` twice more with medians, and once with the `depthBlur` A/B.
- `node --test test/browser/stream.test.js test/browser/camera.test.js`: 8 tests, 8 pass on the GPU (the viewer boots, `streamSelftest`, the wireframe, actors, the HUD button; the mouse camera and its 11 page mutants).
- Not run: Safari, the other browser suites (they don't load the new passes unless asked), `npm test` (no core file changed).

## 10. Questions for you

1. **Does the look earn its place?** Fly the caves and hills with `Y` on and off in Safari. Should it stay an opt-in, or become a default once §8.2 is done?

[BPT: keep it off by default, the lod jump/acne I'm still evaluating ]

2. **Your numbers:** `stream-viewer.html?world=caves:1&ssaobench` (and `world=shape:hills`) in Safari on an idle machine. The HUD shows the table.

[BPT: see image paste ] (Transcribed in §5.4.)

3. **Corner AO in the job:** worth the sketch? It costs 4 bytes a record and a stamp of 27 nodes, and it's the AO that matches the world best.

[BPT: I'm fine with how it is now ]

4. **Ambient only, or the whole colour?** The stronger look is what you see now. The right one needs shading split from AO.

[BPT: I'm fine with how it is now ]

5. **The radius.** R = 8 voxels suits the caves and steps. Would you want larger (R = 32 costs the caves about 1 ms more), or a radius that grows with the lod?

[BPT: I think it is fine right now need to think ]

---

**Files.** [experiments/ssao-sketch.mjs](../experiments/ssao-sketch.mjs) (quality, prints, pictures `images/ssao-*.png`), [experiments/ssao-bench.mjs](../experiments/ssao-bench.mjs) (speed, pictures `images/ssao-gpu-*.jpg`), and in [stream-viewer.html](../stream-viewer.html): `SSAO_FS`, `SSAO_BLUR_FS`, `drawSSAO`, `ssaoBench`, `setSSAO`.
