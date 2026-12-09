# Alternatives to the dive

**Measured the same day: alternative 1 works.** frame10 and flakecube dive to the voxels at D = 20 to 38 with the same frame times, cubes and chunks, and the D = 38 world is the D = 20 world 18 lods coarser, byte for byte. Two caps were in the way (fixed); the first real limit is D = 39. The page's dive is removed, as you chose. [grammar-findings.md](grammar-findings.md) §12, with Q16 (what the page offers) and Q17 (the colour at depth).

*2026-12-08, after step 4 of [cyclicworld.md](cyclicworld.md) was built and measured ([grammar-findings.md](grammar-findings.md) §11, [grammar-log.md](grammar-log.md) §11) and you flew it. Nothing here is built. The engine facts are from reading the code, cited by line; what a deep world actually does is unmeasured, and each prediction says so.*

**What changed a decision: you found the dive worse than no dive.** In your words, the hitch "just looks like it is losing context/geometry": the frame holds still for a moment, then the world changes all at once, and nothing tells you why. That's what findings §11 measured (2.4–21 s to a resident cut behind a 400 ms hold, up to 27% of the frame popping under *shadow*, the edge showing through holes), but measured, it read as three engine questions (Q11–Q14). Flown, it's one verdict: a re-root can't be shown until all three are fixed, and fixing them is most of an engine project. So this doc steps back to the question the dive answered (how does a fixed-D world get endless detail?) and lists the other answers. Questions Q11–Q15 wait on this one.

**My recommendation, and yours: try alternative 1, a deep D with no re-root, as a measurement first.** A grammar costs a constant number of nodes per level, so a D = 32 world is a few thousand nodes and builds in milliseconds. The raster already draws eye-relative in float64, and the streamer's per-view cost doesn't depend on the world's size. If it holds, a world 2^32 voxels across is about 20 more levels of zoom than today's D = 12, with no swap at all: no hitch, no edge, no pop. Reading the code, nothing obviously breaks up to D = 37; at 38 chunk coordinates stop fitting 32-bit shifts. Five softer things probably change on the way (§3): the fog, the colour, the cut's size, the gamut colour mode and the ray path. Which of them actually shows is what the measurement is for.

## 1. What the dive was for, and why it shows

At a fixed D the world runs out after D levels: fly close enough and you reach its voxels. The re-root was the plan's answer (cyclicworld.md §4 step 4): when you get close, swap the world for the box around you, p levels deeper, and scale the eye so the swap is exact. It makes the world endless without D ever growing. The plan's own surprise clause said "H9 failing would mean every re-root has to pop, which would make the dive a feature to hide rather than to show off."

H9 held, but only under *any*. And even where it held, the swap still shows, for reasons that aren't H9:

- **The flush.** A new world is a new cache. Every chunk is made again, so the cut takes seconds to fill. The 400 ms hold can only keep the last frame up while that starts.
- **The edge.** The new world is only the box. Through a porous world's holes you can see past it, and what was there is gone.
- **The colour.** A colour tied to the root changes when the root does; one fixed in the grammar fades.
- **The rule.** The viewer's *shadow* reads counts, and the counts under a cell change when there are p more levels under it.

Each is fixable alone (findings Q11–Q14). All four need fixing before a re-root is invisible, and until then it reads as the engine losing your world.

## 2. The alternatives

### Alternative 1: a deep D, no re-root

Build the grammar at D = 24 to 32 or more and fly into it like any world. The streamer refines as it always does, one lod at a time, chunk by chunk.

- **What it gives.** No swap: no hitch, no edge, no colour jump, no rule question. The world is one world, saved and linked like the others. Everything the step 2 world has (the link's eye, the world tool, walking, actors) keeps working, because nothing changes under it.
- **What it costs.** Probably little code: lifting the depth cap, plus whatever the measurement finds (§3). The grammar's nodes grow by a constant a level (the flake +28, frame10 +216 every two levels), so frame10 at D = 32 is around 2,800 nodes, extrapolating the measured growth to D = 20.
- **What it doesn't give.** Endlessness. D = 32 is 20 levels deeper than today's D = 12 opening, and D = 36 is 24. At a fly speed that follows the clearance, a level is a second or two, so that's a minute or more of steady diving. That's long enough that the end may not matter, but it is an end.
- **What's unknown.** §3.

### Alternative 2: keep the re-root, make it seamless

Fix the four things in §1, as findings Q11–Q14 proposed:

1. draw under *any* while a world can dive (the pop);
2. build the next world early and fill its cut in the background, swapping when it's resident (the flush), or carry the cache across, which H9 says is byte-exact under *any* where the chunk grids line up;
3. draw the old world behind the new one as a scaled instance, as a universe draws one (the edge);
4. a colour that doesn't change across a re-root and doesn't fade (unsolved: findings Q13 (c) is a sketch).

- **What it gives.** Truly endless, at a fixed D.
- **What it costs.** Two worlds resident and drawn at once, a background cut, a cache re-key and a colour design: the most work here, and each part answers one symptom. The universes have pieces of it (instances, scale), but not a second cut filling in the background.

### Alternative 3: depth that isn't fixed

The cut asks the grammar for deeper nodes only where the eye is, so the world has no D: it's as deep as you've looked. That's what zoomify's grammars.md called lazy, view-dependent expansion, "the single highest-value direction".

- **What it gives.** Endless, with no swap.
- **What it costs.** It goes against the engine's two foundations: a world is a cube of side 2^D in fixed coordinates, and the store interns children before parents (CLAUDE.md, "The DAG"), so a node can't later grow children below it. It would need an eye-centred frame that rolls like the endless lattice's (`shiftOrigin`), but in scale rather than position, and a store that can deepen. It's a new engine, not a feature.
- **When.** Only if alternative 1 runs out of depth for something you want to do.

### Alternative 4: make the swap a deliberate transition

Keep the re-root, and show it: a fade through the fog, or a portal you fly through, so the pause reads as intended. The refill happens behind it.

- **What it gives.** Something you can understand, cheaply: a page-only change.
- **What it costs.** The seamless zoom, which was the point. It turns "more detail wherever you look" into a sequence of rooms.

## 3. Alternative 1: what might break, read from the code

None of this has been run. Each row is a reading of the code and a prediction.

| what | where | when it breaks | why |
|---|---|---|---|
| the depth cap | grammar-core.js:383 (`GRAMMAR_D.max = 20`), the depth menu | at once | a limit, not a fault: the measurement needs a link that can ask for more |
| chunk coordinates in 32-bit shifts | chunk-core.js:105 (`nodeAt`: `X >> b`), stream-core.js:477 and 486 (the cover's `X >> s`) | **predicted at D = 38** | JavaScript's `>>` works on 32-bit integers. A chunk coordinate at lod 0 is below 2^(D − 6), which fits up to D = 37 |
| voxel coordinates in 32-bit shifts | dag-core.js:237 and 477 (`query`: `x >> k`) | predicted past D = 31, but not on the flying path | a voxel coordinate below 2^D, and a shift by k ≥ 32 wraps. Flying doesn't call `query` (edit, walk and the explainers' tools do), so a dive is safe from it; editing a deep world isn't |
| the fog | stream-viewer.html:2548 (`fogDist`: 1.5 × the world's side) | from the first deep level | the fog is a fraction of the world. Deep inside a D = 32 world it's billions of voxels away, so nothing fogs and the far field is drawn in full: a look, and a cost |
| the cut's size | the streamer's lods (D − 6 of them) | predicted to grow slowly with D | the cut draws a ring of chunks per lod, so a deeper world draws more rings. How much more, and whether the far rings are visible at all, is the measurement |
| the colour | grammar-core's `grammarColour` (c = D − 2) | from the first deep level | the gamut spans the root's 4³ cells, so deep inside, the world is one smooth gradient: the `fixed` fade of findings §11, without a re-root. Findings Q13 (c), a colour that varies at every level, would answer both |
| the gamut colour mode | stream-viewer.html:5570 (`uEyeN`: the eye ÷ the side, float32) and its shader at 444 | predicted to band past D ≈ 30 | float32 has 24 bits, so the eye ÷ the side rounds to 2^(D − 24) voxels. Only the gamut mode reads it; the grammar's own colour is an attribute |
| the ray path | the ray pass's float32 eye ([clay-log.md](clay-log.md) §3) | measured at D = 22–24 | off by default. It needs an eye-relative ray pass to be used deep |
| the raster's precision | stream-viewer.html:5530–5534 (`placeChunk`: corner − eye in float64) | not predicted to break | already eye-relative: a chunk's corner less the eye goes to the GPU, so near chunks are exact, and a far chunk's float32 error is smaller than its cells |
| the eye itself | `cam.eye`, float64 | past D ≈ 45 | a float64 at 2^32 still resolves 2^−20 of a voxel |
| the depth buffer | stream-viewer.html:5559–5563 (near 0.05–64, far = 4 × side + the eye's distance) | not predicted (**wrong**, 2026-12-09: z-fighting from D ≈ 24, [depth-precision.md](depth-precision.md)) | perspective depth precision is set by the near plane, which already follows the clearance. But the near plane is capped at 64, and the error at z grows as z², so from outside a deep world the far faces win the depth test |
| a world file | [fileformat.md](fileformat.md) (`u8 D` per root) | not predicted below 255 | a byte |

So the prediction is: **D = 24 to 32 flies, with the fog and the colour wrong and the cut somewhat bigger, and the first hard break is at D = 38.** The measurement is to find where that's wrong.

### The measurement

1. A link that lifts the cap for this test only (say `?depth=` up to 38 for grammar worlds), nothing else changed.
2. frame10 and flakecube at D = 20, 24, 28, 32, 36 and 38 (to see the predicted break): open, fly from the opening view to the voxels at a fixed pace, and record per frame the cubes, the lods in the cut, the frame time and the clearance; pictures at a few depths along the way.
3. Look for, in order: the frame time and cubes against D (the cut's growth); anything that jitters, swims or tears (precision); what the fog and the colour look like deep inside.
4. Then the fixes for whatever showed, each its own decision.

It's a few hours, and it can stay a script and a findings section if it fails.

## 4. What to keep from step 4

Step 4 is committed on `feature/grammar-dive` (36e5095) and isn't pushed. Whatever you choose, its findings stay true, and three of them carry over to alternative 1:

- **Under *any* a coarser lod is exactly the finer world seen coarser** (H9, by Node, cell for cell). Alternative 1 is the same zoom without the swap, so its lod transitions are the ones findings §11.1 measured: exact under *any*, popping under *shadow*. Those are the lod changes every world has as you fly, one chunk at a time and far off, which haven't read as a fault anywhere; the dive's pop was all of them at once, at your feet.
- **The colour** (findings §11.2, Q13). A deep world has the `fixed` fade from its first deep levels.
- **`flakecube`**, the flake that's its own coarse image, which matters for alternative 1 for the same reason it did for the dive.

What could go: the page's dive (the re-root, the hold, `?dive=`, the fog scaling), `dive.test.js` and toolSelftest's grammar case. Or it could stay off by default behind `?dive=on`, for comparison.

## 5. Questions

1. **Which alternative?** *My recommendation: 1, measured first, as you lean; 2 only if a deep D can't go deep enough; 3 is a new engine; 4 gives up the point.*

[BPT: my thoughts are that we try 1 if it has any problems we just cut our losses and keep to our D=20 limits which I am more than happy with ]

2. **Step 4's page code.** (a) Remove the dive from the page, keeping the Node findings, `flakecube`, the experiments and the docs; (b) keep it off by default behind `?dive=on`; (c) keep it as it is. *My recommendation: (a) once alternative 1's measurement is in. Until then (b), since a comparison costs nothing.*

[BPT: (a) seems the safest to prevent breaking unrelated things ]

3. **Step 4's branch.** Merge it as the record of the experiment (findings and log), with the page's dive off by default; or hold it until the deep-D measurement and merge both together. *My recommendation: hold it, and merge once with whatever the measurement decides, so main never carries a dive you found worse than none.*

[BPT: let's go with your recommendation ]
