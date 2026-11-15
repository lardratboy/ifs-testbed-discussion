# Deferred rendering for the vdag renderer (a discussion starter, 2026-11-14; parked the same day)

*You held the dungeon's lights back until we'd talked about deferred rendering ([dungeon-log.md](dungeon-log.md) §8 Q3), and asked what it would take to make it an option in the stream viewer, with SSAO supported in it. This doc is that talk's opening: what the frame is today, what a deferred frame would be, what it buys and costs here, and a build order to argue with.*

*Nothing was built for it. Every claim about today's frame is read from [stream-viewer.html](../stream-viewer.html). The timings are the ones [vdagssao.md](vdagssao.md) and the benches already measured. Two counts were run today (the dungeon's torches, the caves' lava). Every cost of the deferred frame itself is a guess and says so: step 1 of §11 is what measures it.*

*Recommendations are marked; §12 is the questions only you can answer.*

## The short version

- **What it means here.** Today the raster pass and the ray pass each shade a pixel as they draw it. Deferred, they'd write down what the pixel *is* (its base colour, which of six faces, how far away), and one full-screen pass would shade afterwards.
- **Our G-buffer is small.** A voxel face has no UVs, no normal map and no material: it's a colour word, one of six normals and a distance. That's **8 bytes a pixel** beside the depth texture we already have. A mesh engine's is 16 to 32.
- **The usual objections don't apply.** Deferred loses MSAA, and ours went with the ray fix (`antialias: false`). It can't draw transparent things, and the frame has none. The preview, the outline and the wireframe are already drawn after the frame.
- **It won't make today's frame faster.** Our fragments cost almost nothing; the heavy frames are heavy in vertices. Deferred adds a second attachment and one full-screen pass (which replaces the blit). My guess is under half a millisecond at 2560×1600. It's a guess.
- **What it buys:**
  1. one shading function for raster, ray and actors, where today four shader families each call `shadeOut`;
  2. SSAO done properly: three of the traps in vdagssao §6 close at once (traced chunks get AO, depth precision stops mattering, AO darkens only the ambient light);
  3. lights whose cost follows the pixels they touch, not the cubes or the number of shaders;
  4. later: glowing voxels, sky, anything else that works on the finished picture.
- **It doesn't give shadows.** A light with no shadow shines through walls onto any face that looks its way. The D = 10 dungeon has 2,087 cells with torches. §7.3 has four answers, from free to large: a torch in your hand (exactly right with no shadows), lights boxed to their room, light flood-filled in the chunk job (Minecraft's way, and not deferred at all), cones in the DAG.
- **Optional is cheap to promise.** `?deferred=1` and a button. Off, the frame is today's call for call, and every suite is as it was.
- **Recommended:** four steps (§11). The first changes no pixel on purpose: the G-buffer and the resolve, held to the forward frame, with a bench. Then SSAO moves in, then lights.
- **Parked (2026-11-14).** Your call after reading this: the changes are large for what they buy today, and the float extension would shrink the platform the viewer runs on. Simpler work comes first. Nothing was built, §12's questions wait for when it's re-opened, and the dungeon's lights stay held with it.

---

## 1. The frame today

`renderView` draws forward, in this order:

1. **Raster**, into `rasterTarget`: an RGBA8 colour renderbuffer and a DEPTH_COMPONENT24 **texture**. Chunks front to back, one instanced draw each.
2. **Occlusion queries** against that depth (the caves, the kit, the dungeon).
3. **Actors**, the same target, one draw a flier.
4. **Ray** (only when a chunk is traced; raster only is the default since 2026-11-09): the traced chunks' boxes marked in a stencil, then one full-screen triangle that marches the cover tree on the marked pixels. Each ray stops at the raster's depth, so a hit is always nearer and just overwrites the colour. A miss writes `vec4(0)` with blending, so nothing changes (the no-`discard` fix, [stencil-pass.md](stencil-pass.md) §7).
5. **Blit** the colour to the canvas.

After `renderView`, on the canvas: SSAO (if on), the wireframe, the preview, the outline.

Every surface is shaded where it's drawn, by one function, `shadeOut(base, normal, rel)`:

```
shade  = 0.55 + 0.45 · max(n · L₁, 0) + 0.12 · max(n · L₂, 0)
colour = mix(base · shade, background, 0.85 · (1 − exp(−|rel| / (1.5 · side))))
```

An ambient term, a sun, a fill light from below, and fog. Four shader families include it: the raster's `FS`, the ray pass's `rayFS` (two variants), the actors' `BODY_FS` and the preview's `PREVIEW_FS`. Each works out its own `base` first: the attribute word in the default colour mode, the gamut for a world with no colour, or a debug tint (lod, pose, chunk, path).

So a light added today is added four times, and every shader that draws a surface has to carry the whole light list. That's the forward way, and with a sun and a fill it's fine. It's also why SSAO, which exists only after the frame, can do nothing but multiply the finished colour (vdagssao §6.4).

## 2. What deferred is, and why this renderer suits it

Deferred rendering splits the frame in two:

- **The geometry passes** write, for each pixel, what's there: the **G-buffer**. No lighting.
- **The lighting passes** are full-screen (or cover a light's reach on screen). They read the G-buffer and work out the colour. Their cost is pixels × lights, whatever the geometry was.

### 2.1 The G-buffer is nearly a word

A mesh engine's G-buffer holds albedo, a normal in two or three channels, roughness, metalness, an emissive colour, sometimes motion: three or four full-screen textures. Ours needs:

| a pixel's | bits | why so few |
|---|---:|---|
| base colour | 24 | the attribute word's colour is 18 bits; the gamut and the debug tints want 8 a channel |
| normal | 3 | there are six |
| flags | 5 | spare: glows, is an actor, was traced |
| distance along its ray | 32 | a float; the position is the eye plus the pixel's ray times this |

One RGBA8 texture and one R32F texture. The depth texture stays what it is.

### 2.2 The objections that don't apply

- **MSAA.** Deferred shading and multisampling don't mix cheaply, which is the usual reason to stay forward. The canvas has had no MSAA since the ray fix: a depth resolve picks an implementation-defined sample, which fringed raster edges in front of ray content (the comment over `rasterTarget`). Nothing to lose.
- **Transparency.** A G-buffer holds one surface a pixel. Nothing in the frame is see-through: the caves' water is opaque voxels. The one blended thing, the preview's faint "behind the world" surface, is drawn after the frame and stays there.
- **Many materials.** A deferred renderer's pain is fitting every material into one buffer layout. We have one material.

### 2.3 The geometry is the expensive part, and deferred draws it once

SSAO with correct lighting needs AO *before* shading. The forward way to get that is a depth pre-pass: draw everything twice. Our heavy frames are heavy in vertices, not pixels. The D = 14 kit street sends 5.6M cubes and takes 22–32 ms in Chrome, while the caves fill every pixel with 40K cubes in under a millisecond (vdagssao §5). Drawing the cubes twice would double the frames that can least afford it. Deferred draws them once and puts everything new in screen passes, which cost what SSAO's passes cost: something like a millisecond, on any world.

## 3. A G-buffer layout **(recommended)**

| target | format | holds | written by |
|---|---|---|---|
| `gBase` | RGBA8 | rgb: the `base` that `shadeOut` is handed today. a: the normal's code 1–6 in the low 3 bits, flags above; 0 means nothing was drawn (sky) | raster, actors, ray |
| `gDist` | R32F | `length(rel)`: the distance from the eye along the pixel's ray, in voxels | raster, actors, ray |
| depth | DEPTH_COMPONENT24 texture | the z-buffer, as now | raster, actors |

**Why a distance and not just the depth texture?** Three reasons, and each is a trap vdagssao already hit:

1. **The ray pass can't write depth.** It samples the depth texture for its bound, and WebGL forbids sampling a texture attached to the framebuffer being drawn (the comment over `rasterTarget`). A colour attachment is the only place its hits can say how far they are. vdagssao §6.1 proposed exactly this attachment.
2. **24-bit depth runs out.** With the eye against a wall the near plane is 0.05 voxels, and depth is coarser than a voxel from 916 voxels out (vdagssao §6.2). A float32 distance steps by 0.00006 voxels at 1,000 and 0.06 at a million, D = 20's far side.
3. **Fog reads it.** Forward's fog is a function of `length(rel)`. With that very float in the G-buffer, the resolve hands `shadeOut` the same number.

**The colour comes back exactly.** In attribute mode a channel is k / 63. RGBA8 stores it as round(255k / 63), and round(63 · that / 255) is k again: the worst error is 0.12 of a step. So the resolve can rebuild `attrColour`'s float exactly. The gamut and the debug tints are quantized to 8 bits one pass earlier than today; they can differ from forward by one step of 255.

**What WebGL2 asks for:**

- **`EXT_color_buffer_float`**, to render to R32F. It isn't core. I believe every current desktop browser has it, but the page must ask, and say so plainly if it's missing. **(Recommended: no fallback. Without the extension the option is refused with a message, as sol-v4 refuses v3's links.)**
- **Every shader that draws into the G-buffer must write every attachment.** An output a shader leaves unwritten is undefined. So the raster, body and ray programs each get a G-buffer sibling; the vertex shaders don't change.
- **The G-buffer is cleared by `clearBufferfv`, an attachment at a time**, since `gBase`'s alpha must clear to 0 (sky) whatever the frame's background is.
- **Nothing that reads the G-buffer can draw into it.** The lighting passes write to another target or the canvas.
- **The depth texture can hang on two framebuffers.** The G-buffer's framebuffer attaches `rasterTarget`'s own depth texture, so occlusion queries, `markTraced`, `rasterTMax` and the preview read what they always read.

**Memory at 2560×1600** (4.1M pixels): today's targets are about 37 MB (colour, depth, stencil). The G-buffer adds `gDist`, 16 MB, and turns the colour renderbuffer into `gBase`. A half-float light target (§7.2) is 33 MB more, and the ray pass's own pair (§5) another 33 MB when chunks are traced. About 55 MB with nothing optional, 120 MB with everything.

## 4. The deferred frame, pass by pass

1. **Raster** into the G-buffer: the same draws, the same vertex shader, a fragment shader that ends in "write base, code and distance", not `shadeOut`.
2. **Occlusion queries**: unchanged. They need only the depth.
3. **Actors** into the G-buffer.
4. **Ray**: stencil and march as now, writing base, code and its `t` (§5).
5. **SSAO** (if on): reads `gDist` and the codes, writes the AO target (§6).
6. **Lights** (if any): each light's box, additive, into a light target (§7).
7. **Resolve**, one full-screen triangle onto the canvas: `shadeOut`'s arithmetic with the ambient term times AO, plus the lights, then fog. It replaces the blit.

Then, as now: the wireframe, the preview, the outline.

With no lights and SSAO off, step 7 is `shadeOut` called with what steps 1–4 wrote. That is the first test (§9): **the deferred frame with nothing switched on is the forward frame.**

## 5. The ray pass: its blend trick meets the G-buffer

The ray pass must not touch a pixel it misses. Today a miss writes `vec4(0)` under blend (ONE, ONE_MINUS_SRC_ALPHA), which leaves the raster's colour alone. A `discard` would say the same thing, but it made Metal run the shader before the stencil test: the scatter view went from 2.86 to 6.07 ms ([stencil-pass.md](stencil-pass.md) §7).

A G-buffer breaks the trick twice. The blend factor is the source's alpha, so alpha must be 1 on a hit, and `gBase`'s alpha is where the normal lives. And blending into a 32-bit float target needs a second extension (`EXT_float_blend`).

Three ways out:

| | how | costs |
|---|---|---|
| **A. A target of its own** | The ray pass draws into its own `gBase` and `gDist`, cleared each frame that traces. A miss writes zeros: no blend, no `discard`. Every reader takes the ray's texel where its alpha isn't 0, else the raster's. A ray hit is always nearer (the bound), so "the ray wins where it hit" is today's overwrite. | 33 MB, and two more fetches a pixel in each reader, only on frames that trace. |
| B. Alpha as the written flag | Three RGBA8 targets, data in rgb only, alpha 1 on a hit; distance packed into 24 bits as a logarithm. All core WebGL2, blending as now. | One more fetch in every reader on every frame; the distance isn't the float `shadeOut` had. |
| C. `discard` | The ray program that already exists (`rayProgDiscard`). | 2× on Apple GPUs, measured. |

**(Recommended: A.)** Raster only is the default, so the default frame pays nothing for it, and `gDist` stays a float. The pick lives in one GLSL function every reader prepends. If the density path becomes the default again, B is worth a bench.

**(Also recommended: step 1 is raster only.)** With `?deferred=1` and a path that traces, the first build says it can't yet, and the ray pass joins in step 2.

## 6. SSAO in this renderer

### 6.1 Today

The prototype ([vdagssao.md](vdagssao.md)) is forward SSAO: two passes after `renderView`, reading the depth texture and nothing else. GTAO, 2 slices × 4 steps, half resolution, R = 8 voxels, off by default (`Y`, `?ssao=1`). It adds 1.25 ms in the caves in Safari at 2560×1600, of which the blur is 0.75.

It stays as it is, whatever happens here: forward mode keeps `drawSSAO`. You asked for it to stay as built while you evaluate lod jumps and acne (vdagssao §5.4), and nothing below changes that.

### 6.2 What a G-buffer changes

| vdagssao's trap | forward SSAO | with the G-buffer |
|---|---|---|
| §6.1 traced chunks get no AO | they write no depth: they're sky to it | the ray pass writes `gDist`, so they occlude and are occluded like anything else |
| §6.2 24-bit depth | AO works from noise past about 900 voxels with the eye near a wall | reads the float distance |
| §6.4 the whole colour darkens | AO multiplies the finished frame, sun included: up to 40% too dark on a sunlit face in a corner | AO scales the ambient term only, inside the resolve |
| §3 normals rebuilt from depth | snapped to an axis, wrong on 3–7% of pixels at 5 px a voxel, 35% at 1 px | read from `gBase`, exact |

Three of §8.2's four conditions for SSAO as a default are met by the first two rows and a test (§9). The fourth, your Safari numbers, is done.

The same passes do it, with different inputs:

1. **AO pass**, half resolution: position from `gDist` times the pixel's ray, normal from the code. The horizon search is unchanged. The neighbour reads and the cross product that rebuilt the normal go away.
2. **Blur**, full resolution: the same 4×4 tile and the same-face test (same code, on this pixel's plane), writing an AO texture and not blending onto the canvas.
3. **The resolve** reads it: `base · (0.55 · ao + sun + fill + lights)`.

What stays as it was: the noise tile and its shimmer while moving (vdagssao §6.5), the radius, AO following the lod of what's drawn (vdagssao §6.3), and the cost. The AO pass saves four depth reads a pixel and the blur's work is the same, so I'd expect the 1.25 ms to hold. A guess.

**The look changes.** Ambient-only AO is the weaker, more correct look: a sunlit face in a corner darkens by `0.6 · ao + 0.4`, not by `ao`. You said the stronger look is fine for now (vdagssao §10 Q4), so the resolve should keep a switch: AO on the ambient, or on everything. With point lights the difference grows: a torch-lit corner darkened by AO looks dirty, which is why engines apply it to ambient alone.

### 6.3 SSAO without deferred

If lights turn out not to be wanted, SSAO's fixes don't need the whole of deferred. `gDist` alone, written by both passes as a second attachment of the forward frame, closes the first two rows of the table. Only "ambient only" needs shading split from drawing. That is deferred's step 1 with the resolve left out, so nothing is lost by starting down this road.

### 6.4 Corner AO

vdagssao §7.1's corner AO (three neighbours a face corner, from the job) is still the most faithful short-range AO, and still a job and stamp change you've set aside. In a deferred frame it would arrive as one more interpolated value written into `gBase`'s spare bits, and the resolve would multiply the two. Nothing here blocks it or needs it.

## 7. Lights

### 7.1 What there is to light

Counted from the plans today (a throwaway script over `dungeonPlan`'s codes and `cavePlan`'s chambers):

| world | sources |
|---|---|
| dungeon, D = 10, 4 floors, seed 1 | 2,087 cells with torches (one to four each), 79 braziers |
| dungeon, D = 12, 4 floors | 33,701 cells with torches, 1,100 braziers |
| dungeon, D = 12, 12 floors | 98,872 and 3,163 |
| caves, D = 12, seed 1 | 107 lava pools of 323 pools (D = 10 seed 1 has none; seed 9 has one) |
| any world | the eye; a flier; a block you place |

So the dungeon is the world for it, and thousands of lights is the size to plan for. That's the case for deferred over forward: no forward shader can loop over 2,000 lights a fragment, and the nearest eight would have to be chosen per chunk and carried by four shader families.

### 7.2 A light's arithmetic, and how lights get to pixels

For a light at `x` with colour `c` and reach `r`, on a surface point `p` with normal `n`:

```
l = x − p,  d = |l|
light = c · max(n · l, 0) / d · (1 − (d / r)²)²        (0 past r)
```

With six normals, `n · l` is one component of `l` with a sign. The window reaches zero at `r` exactly, so a box of side 2r holds everything the light touches.

Two ways to bring lights to pixels:

- **Light volumes.** Each light's box is drawn (instanced, back faces, no depth test), and its fragment shader reads the G-buffer, rejects a pixel whose surface isn't in the box, and adds the light. The page has nearly all of it: `BOX_VS` draws instanced boxes for `markTraced`, and `BOX_FS` already tests a box against the frame by hand. Lights add into a half-float target (RGBA16F, renderable under the extension `gDist` needs), which the resolve reads.
- **Tiles.** The CPU sorts the frame's lights into screen tiles and uploads the lists as a small texture; the resolve loops over its tile's list. One pass, no blending, no light target. More code, and it's the one that wins when dozens of lights overlap a pixel.

**(Recommended: light volumes first.)** The machinery exists, and a light far away costs the few pixels its box covers. From above the open top floor, a thousand torches are a thousand small boxes.

The frame's list is the page's to choose: lights in the frustum whose reach is more than a pixel or two, nearest first, capped. The dungeon's plan is a grid, so "near the eye" is a loop over cells and no search.

### 7.3 Shadows: what deferred doesn't give

A deferred light knows the surface and the light. It doesn't know what's between them. So a torch lights the floor of the next room through the wall. A face that looks away from the light is safe (`n · l` is negative); floors, ceilings and side walls aren't. In a dungeon of 16-voxel cells with a 24-voxel reach, that's most rooms.

The answers, cheapest first:

1. **A torch in your hand.** A light at the eye lights exactly what the eye sees, so it has no visible shadows to get wrong. It's one more term in the resolve: no pass, no list, no leak. With the ambient turned down, it's most of a dungeon's mood, and it goes well with walking (`C`). **(Recommended as the first light.)**
2. **Lights boxed to their room.** The plan knows the cell a torch is in and which of its sides are open. If the light's box is its room, not its reach, it can't leak, by construction. Light stops at a doorway with a hard edge, or spills a fixed distance through open sides. It's dungeon-only, in the way `secretDoors(plan)` is: a `dungeonLights(plan)` that lists boxes. **(Recommended as the second.)**
3. **Flood-filled light, in the job.** Minecraft's way: light spreads from each source through air, a step a voxel, fading; walls stop it and corners bend it. Each record carries a light level (4 bits of the attribute word's 14 spare ones), so both paths and every lod get it, with no cost a pixel. It's not deferred rendering at all, and it has corner AO's price: a job that reads beyond its chunk (a stamp of 27 nodes, or a paint revision reaching as far as the light does), and a coarse-lod reduction with its own oracle. It's the principled answer for lights that don't move.
4. **Screen-space shadows.** A short march through `gDist` toward the light. It catches what's on screen, costs 8–16 reads a light a pixel, and is right for one or two lights at most.
5. **Cones or rays in the DAG** (vdagssao §7.2): an occupancy clipmap from `createCounts`, uploaded as 3D textures. Real shadows and real AO at any reach, and the largest build of anything in this doc.

These don't exclude each other. A frame could have flood-filled torchlight from the job, a deferred torch in the hand, and SSAO on the ambient.

### 7.4 The ambient and the sun are part of this

Lights show only against dark. Today's 0.55 ambient plus the sun lights every upward face of every floor, since the sun has no shadow either. So the first light needs two knobs with it: the ambient level, and where the sun reaches. For the dungeon the honest version is "the sun stops at the top slab" (one height from the plan; the open roof you kept stays sunlit), and an ambient near 0.1 below it. Other worlds keep today's values, so a deferred frame with no lights is still the forward frame.

### 7.5 Glowing voxels

A flame should be bright whatever lights it. That's a bit a voxel: in the G-buffer, one of `gBase`'s flags; in the world, one of the attribute word's reserved bits, which CLAUDE.md's rule prices: its own coarse reduction and its own oracle in `test/attrs.test.js`, and the colour fields have to say which voxels glow. A step of its own, after lights exist to make it worth it.

## 8. What it would cost

**Time.** Not measured. What I'd expect, and why:

| | expect | from |
|---|---|---|
| the G-buffer's second attachment | little on vertex-bound frames; more in the caves, whose 0.75 ms is all pixels | nothing; step 1's bench |
| the resolve | 0.1–0.3 ms at 2560×1600, less the blit it replaces | SSAO's two passes with no AO in them cost 0.75 ms, and their full-screen pass makes 32 reads a pixel where the resolve makes 2 |
| SSAO | 1.25 ms in the caves, as now | vdagssao §5.4 |
| a light | its box's pixels × 2 reads | the same |

Apple's GPUs render in tiles and keep a pass's attachments in fast memory until the pass ends. WebGL can't read them from there, so a G-buffer is stored and loaded again, which a native engine on the same GPU would avoid. That's the part of the guess I trust least.

**Code.** In the page: one GLSL string for the G-buffer's pack and unpack, a G-buffer sibling of three fragment shaders, a target, the resolve, and the branch in `renderView`. Then the light pass, and SSAO's two shaders taking their inputs from the G-buffer. The `base` selection each fragment shader works out inline today would move into shared strings, so that forward and deferred can't drift apart. No core file changes for steps 1–3: the streamer, the job and the records don't know how they're shaded.

**What doesn't change:** records, attribute words, the stamp, world files, the workers, `chunk-viewer.html`, sol-v4. The film has its own GL. [renderer-explainer.html](../renderer-explainer.html)'s passes are a copy of `renderView`'s and wouldn't follow; it would want a section, later.

## 9. Keeping it optional, and held

**The switch.** `?deferred=1`, a button beside the wireframe's and AO's, and a key. `renderView` takes it as an argument that defaults to off, and `renderPixels` passes off unless asked. So:

- **Off, the frame is today's call for call**: the same programs, the same targets, the same blit. It's the rule actors follow ("with none, the frame is today's"). No existing test can change.
- **The probes stay forward.** Colour modes 5, 7, 9 and 10 write distances, draw indices, words and the mask in place of a colour. They have no shading to defer.

**Tests it would need**, in the project's way:

1. **The G-buffer against forward's own probes.** Read back, `gBase`'s colour must be mode 9's words exactly, `gDist` must be mode 5's distance to its 24 bits, and the code must be the face a CPU cast hits (`previewSelftest` and `actorSelftest` both have one).
2. **The resolve against the forward frame**, raster only and ray only, with nothing switched on. The aim is byte for byte in attribute mode. One thing may stand in the way: forward's normal is interpolated across a face and the resolve's is exact, so a shade could differ in its last float bit. If it does, the test says how many pixels and by how much, and the fix is a `flat` normal.
3. **SSAO's probe**, the one vdagssao §6.6 asks for: flat ground is 1 everywhere, a single step against the sketch's CPU twin, the three bugs as mutants. And one more that only deferred can pass: on the checkerboard of raster and traced chunks, AO doesn't stop at a chunk's edge.
4. **A light against a twin**: the page's lit pixels against the light formula run in JS over the G-buffer read back, as [colorfields-explainer.html](../colorfields-explainer.html) runs `shadeOut`.
5. **Page mutants** of the wiring (`DEFERRED_MUTANTS`), as every other option has.
6. **A bench row**: forward against deferred on `ssaoBench`'s six views, by the wall clock, off and on interleaved.

**A rule it would add to CLAUDE.md:** the G-buffer's layout is one GLSL string that every writer and reader prepends, like `GLSL_DECODE`.

## 10. The alternatives

- **Stay forward, with a short light list.** The sun, the fill and the torch in hand need no G-buffer: three more lines in `GLSL_SHADE`. It stops at a handful of lights, and SSAO keeps its traps. If the torch in hand is all the lighting you want, this is the cheapest way to have it.
- **Bake light into the colour** (dungeon-log §8 Q3's "cheapest real thing"): a falloff from each torch in `dungeonColour`. No renderer change at all. Unshadowed like a deferred light, fixed forever, and it spends the colour's 6 bits a channel on both jobs.
- **Flood-filled light in the job** (§7.3). The voxel-native answer for static light. A different project from this one, and compatible with it.
- **WebGPU.** Nothing here needs it. It would add tile culling in a compute pass, which thousands of lights might one day want. The earlier conclusion stands: rendering needs nothing it offers ([webgpuquest.md](../webgpuquest.md)).

## 11. A build order

Each step is a branch and a log, and each ends with something to look at.

1. **The G-buffer and the resolve, with no new look.** `?deferred=1`, raster only. Tests 1, 2, 5 and 6 of §9. It answers "what does it cost" with a number, and if that number is bad, the talk ends cheaply here.
2. **The ray pass and SSAO.** The ray pass writes its own pair (§5 A). SSAO reads the G-buffer and the resolve takes its AO, ambient only or all (§6). Test 3.
3. **Lights.** The ambient and sun knobs, then the torch in hand, then `dungeonLights(plan)` boxed to rooms, through light volumes (§7). Test 4.
4. **Glowing voxels** (§7.5): the attribute word's first new field.

Not planned: shadows beyond the room boxes, tone mapping and bloom, temporal filtering, antialiasing in the resolve. Each wants its own talk once there's a lit frame to look at.

## 12. Questions for you

1. **What do you want it for first?** Lights (then step 3 is the point and SSAO can wait), SSAO done right (step 2 is the point), or the tidier frame? If it's only the torch in hand, §10's first alternative is a day's work and needs none of this.

[BPT: will answer when we re-open, I think we should park deferred rendering for now ]

2. **Your research.** You've been reading about deferred rendering. Did it point at something specific (clustered lights, a visibility buffer, a particular engine's layout) you'd like held against §3?

[BPT: will answer when we re-open, I think we should park deferred rendering for now ]

3. **Leaks.** Are lights boxed to their rooms good enough for the dungeon (§7.3, answer 2), with a hard edge at doorways? Or is real shadowing the point, in which case flood-filled light in the job deserves a sketch before any of this?

[BPT: will answer when we re-open, I think we should park deferred rendering for now ]

4. **The dungeon's mood.** Dark below the top floor, lit by torches and yours (§7.4)? That changes how the world looks by default in deferred mode, which the forward frame can't match.

[BPT: will answer when we re-open, I think we should park deferred rendering for now ]

5. **AO on the ambient only, or on everything?** Deferred makes the correct one natural. You said the stronger look was fine for now. A switch, and which is the default?

[BPT: will answer when we re-open, I think we should park deferred rendering for now ]

6. **The ray path.** Is it right to build step 1 raster only and refuse `?ray=density` with `?deferred=1` until step 2?

[BPT: will answer when we re-open, I think we should park deferred rendering for now ]

7. **The float extension.** Without `EXT_color_buffer_float` the option is refused with a message. Acceptable?

[BPT: will answer when we re-open, I think we should park deferred rendering for now ]

8. **Could it ever be the default?** If so, §9's tests are the price of admission and worth writing in full from step 1. If it's an option for good, lighter will do.

[BPT: will answer when we re-open, I think we should park deferred rendering for now ]

---

**Would change (nothing has):** [stream-viewer.html](../stream-viewer.html): `GLSL_SHADE`'s users, `rasterTarget`, `renderView`, `drawSSAO`'s shaders, `BOX_VS`/`BOX_FS` for lights; `test/browser/` for the selftests; for step 3, `dungeon-core.js` (`dungeonLights`) and its Node test; for step 4, `attr-core.js`, `chunk-glsl.js` and `test/attrs.test.js`.

**Read for this:** [vdagssao.md](vdagssao.md) (§3, §5.4, §6, §8), [stencil-pass.md](stencil-pass.md) §7, [ray-depth-plan.md](ray-depth-plan.md), [dungeon-log.md](dungeon-log.md) §8.
