# Open questions

*Collected 2026-11-26 from every "Questions", "Open" and "Not done" section in `docs/*.md`, `vdb/README.md` and `destroy/README.md` (about 95 sections). Questions you answered aren't repeated here; each item links to the doc it came from, so the details are a click away.*

**Saving an edited world: answered and built (2026-11-27).** You chose road 2: a saved world opens as a plain file anywhere, with no undo across a save, and a world too large to save is refused. "Export this world" and "add this world" now flatten an edited world into a baked one (`flatten-core.js`, [save-edits-log.md](save-edits-log.md)). Referenced children, `ACTR`, ARGS and the zip container wait for later discussions. §1 keeps the costing and your answers. It was asked four times before that: densecolor §12 Q4, scene-plan Q4, scenegraph §11.5 and convert.md's "we should discuss SCNE again".

**Several decisions were made and never built, and a few docs have gone stale.** The word's RGB888 + material byte, typed leaves, E4, the ARGS section and the player as an actor were all decided and none was started (§2). The old ledger in ifsandwhats.md §11 said "start static" and "WebGPU core" while the engine edits in WebGL2; it was brought up to date on 2026-11-26 and points here now. The rest are grouped by subject, with your "let me think" items marked. Maintenance I'd suggest, which you haven't asked about, is in [maintenance.md](maintenance.md).

**How to read the tags:**

- **unanswered**: asked, with no reply.
- **thinking**: you said you'd come back to it.
- **parked**: you parked the whole topic.
- **decided, not built**: the answer is in, and no code exists.
- **overtaken**: later work answered it in practice; confirm and it closes.

---

## 1. Saving edited worlds (the one you flagged): answered, built

**Answered 2026-11-27, built the same day** ([save-edits-log.md](save-edits-log.md)). Road 2, flattened: the shape plus one colour word for every voxel that can show, sampled from the field the workers draw. It opens as a baked world in the stream viewer, export/, explore/ and destroy/. No undo across a save, and the file holds only what the edited root reaches. **The limit is on the skin, not on D**: at most 2^26 (67M) voxels that can show. Clay at D = 20 (a 170,000-voxel skin), the kit at D = 10, the city at D = 11 and clay at D = 12 on its ground all save. The kit at D = 12, the city at D = 13 and D = 20 flat ground don't (flat ground's top alone is 2^40), and the page says how many voxels it would take. At lod 0 the file draws the session's frame byte for byte; coarse lods average the skin. **Q6 below, built the same day:** a saved world takes edits again ([edit-saved-log.md](edit-saved-log.md)), which left Q7, answered and built the same day: A″, a block owns a coarse cell by any voxel in it.

**Where it stood** (before 2026-11-27). In the stream viewer, `fileExport` and `shelfAdd` are disabled while a world has edits (`hasEdits()`, stream-viewer.html). CLAUDE.md gives the reason: neither could hold the edits' colours. Each of these deferred it:

- [realtimecsg.md](realtimecsg.md) §11.8 step 9 planned "an edited world, with its op log as a new section".
- [scene-plan.md](scene-plan.md) §4 Q4: export stays off until `SCNE` (you agreed).
- [scenegraph.md](scenegraph.md) §11.5 designed `SCNE` (placements, children embedded or referenced, the recipe kept so a baked child can be taken out) and `ACTR` (a population). You answered "both, and yes ACTR". Neither was built.
- [densecolor.md](densecolor.md) §9 compares the three roads; its §12 Q4 asks which one. **Unanswered.**
- [convert.md](convert.md) "Questions (2026-11-18)" Q3: "We should discuss SCNE again."

**What's changed since those were written:**

- **The one log** ([onelog-log.md](onelog-log.md)): blocks and drops are one list, eight int32 words an op (`LOG_WORDS`). `replayLog(store, D, base, ops, worlds)` rebuilds the root in a fresh store, and `one-log.test.js` holds it to a dense twin. A drop op *is* a placement (world, at, turn, scale), so for baked children the log already is `SCNE`.
- **A `.vdag` holds several worlds sharing nodes**, each with its descriptor. So a base and the children dropped on it can travel in one file.
- **Large drops bake in steps** ([scene-log.md](scene-log.md) §6), so replaying a heavy log when a file opens doesn't freeze the page.
- **destroy/ already flattens** ([destroy/README.md](../destroy/README.md), "Saving an arena"): its shape goes through `fromField`, its colours into a baked field whose skin is every solid voxel, and it reopens exactly. That's road 2, done for a dense grid.

**The three roads, costed against what exists now:**

| road | the file holds | new code | reopens as | limit |
|---|---|---|---|---|
| **1. The op log** | the base (a named descriptor, or the file's world embedded), each dropped world, and the ops as a new section | a vdag-core section with its reader checks, hand-written bytes, damage cases and a golden hash; the viewer opens it through `replayLog` | the same session, **undo and redo included** | the file keeps every op, undone ones too (32 bytes each); opening replays the drops |
| **2. Flattened** | the edited shape (NODE) and a baked ATTR: the skin's words from the one table's field | the skin of the edited root, then words sampled through `createOneTable`'s field; the rest is today's ATTR | a plain baked world that export/, explore/ and destroy/ can open | words a skin voxel: fine to about D = 12, **impossible for D = 20 clay or flat ground** (a 2²⁰ square of ground is 2⁴⁰ skin voxels). A baked file can't be edited again (`W.noEdit`) |
| **3. Layers (`COLR`)** | the shape, a colour DAG overlay and the base's own colour | typed leaves in dag-core, then the overlay as a fourth colour road through stream-core (densecolor §11 steps 3–5) | an edited world that's still named, sharing nodes | the largest: it's the colour work you've been weighing |

**My recommendation:** road 1 first. It's the smallest change, it's exact by construction (the file is the session), it works at every D, and it keeps undo. Road 2 can come after it as an export option ("bake everything") for worlds small enough, which is also how an edited world becomes a shelf or library item. Road 3 waits on the colour decisions in §3.

**Questions:**

1. **Road 1 first?** Or would you rather a saved world open as a plain file anywhere (road 2), and accept the depth limit?

[BPT: I think saved world opening as a plain file anwhere (road 2) and accepting the depth limit for things that can't be reasonably saved is fine ]

2. **Undo across a save?** Road 1 keeps it for free. Or should a save drop undone ops and the undo stack, which makes the file smaller?

[BPT: No undo across save, bake/prune for efficency on save ]

3. **Referenced children.** Your `SCNE` answer was "both" (embedded and referenced). Embedding is all road 1 needs. Is referencing another file (`{ ref, print }`) wanted soon, or later?

[BPT: Actors can be ignored for now, and referencing other files is a future discussion ]

4. **`ACTR` with it?** Should a population save with its world in the same step, or later?

[BPT: not saved for now ]

5. *(from [lodacne.md](lodacne.md) §8, **decided, not built**)* **ARGS** (string keys and values a world, for its lod rule and the like) would be the natural place for a saved view's settings. When it's built: should export write every setting, or only those set on purpose? And should ARGS record what made the file (mesh-vdag's `hollow`, `bits`)?

[BPT: Let's hold off and discuss later we can add it when we need it no need to engineer things that aren't used ]

Related: you parked the idea of a zip container for `.vdag` (the same sections as zip entries) on 2026-11-12. It was never written up in a doc, and nothing above needs it.

[BPT: future discussion ]

6. **unanswered** *(new, 2026-11-27, [save-edits-log.md](save-edits-log.md) §5)* **Editing a saved world again.** A saved world is baked, and a baked world takes no blocks or drops: scene-core's `sceneField` refuses a parent with `mean`, and `editedField` drops it (CLAUDE.md's note). Building on a saved world means keeping the baked parent's mean under the edits, plus an oracle in scene-field.test.js. Wanted soon, or is a save a finished world for now?

[BPT: I would like to be able to edit worlds that have already been edited and saved, let's discuss ]

*Discussed in [edit-saved-plan.md](edit-saved-plan.md) (2026-11-27): the real blocker is the chunk cache, and the fix is a `mean` on `sceneField` over a baked base that equals the base's wherever no op touches. Its five questions were answered the same day: every editable file gets both tools, option A, insides keep the fallback, every baked file opens, `editedField` stays for the explainer.* **Built 2026-11-27** ([edit-saved-log.md](edit-saved-log.md)): edit, save, open, edit, save works in the viewer, held by Node and browser tests.

7. **answered 2026-11-27: (c), A″, built the same day** ([edit-saved-log.md](edit-saved-log.md) §5: a block owns a coarse cell by any voxel in it, through the block table's `latestIn`; the small blocks keep their colours at lods 2–3, and nothing else moved). *(new, 2026-11-27, [edit-saved-log.md](edit-saved-log.md) §3)* **Coarse lods over an edited baked world: A, A′ or a third.** The pictures (lods 1–3, A | A′ | diff) show two things the plan didn't predict: under A a *named* drop differs from a named parent's across its whole inside, not only its edge (asked once a cell, not eight times), and **a block smaller than the lod's cell that misses the cell's centre draws the baked fallback** (a uniform brown on the clay pictures), under A and A′ alike, where a named parent draws the block's colour. Keep A; A′; or A″ (A, but a block owns a coarse cell as a drop does, by any voxel in it: a box query on the block table where today it's one probe at the centre)?

---

## 2. Decided, not built

Each has its answer. Should any of them come back, or close?

- **The word, version 2: RGB888 + material byte**, in place of 6:6:6. [colororgeneralfields.md](colororgeneralfields.md) §10. Needs `attr-core.js`, `GLSL_ATTR` and both tests changed together.
- **Typed leaves in dag-core**, so a label DAG can have real label leaves. [multidag-attributes.md](multidag-attributes.md) §10, [labels-mesh-log.md](labels-mesh-log.md) §8.
- **E4: the word's material byte from the label DAG**, the first label DAG to reach the renderer. You answered "E4?" and it was set as next ([labels-mesh-log.md](labels-mesh-log.md) §8), then the glTF colour goal took over.
- **Solidify on import** (fill below ground sheets, thicken thin ones): decision 6 in [multidag-attributes.md](multidag-attributes.md) §10. Lod acne went the shadow rule's way instead ([lodacne.md](lodacne.md)), so this may be **overtaken**.
- **The ARGS section** (§1 Q5). [lodacne.md](lodacne.md) §8.
- **You as an actor:** "an invisible actor in FPS mode and a specimen in third person". [actors.md](actors.md) §10 Q9. Walking covers the first half. No third-person camera exists.
- **`ACTR`** (§1 Q4). [scenegraph.md](scenegraph.md) §11.5.
- **Kit colour (c), a two-scale gamut** (the fine frame blended with a coarse one, so far views read as gradients and not as grey): you picked it in [kit-findings.md](kit-findings.md) §4 Q1. `kitColour` still reads one frame level, and the colour-frame control is the fix by hand ([kit-log.md](kit-log.md) §6).

---

## 3. Colour and attributes

- **densecolor §12, all six unanswered** ([densecolor.md](densecolor.md)). Q4 is §1 above. The others:
  1. Which dense source first: a carved asset's inside, saving edits, a paint tool, voxel art, or baked procedural worlds? *(Voxel art has partly arrived: convert/ reads `.vox`.)*
  2. The inside: E (a coarser grain, 1.42× the skin's words), C, or still A? *You kept A for the carved knight ([onelog-plan.md](onelog-plan.md) Q2): "I don't want to eat 6.8x as many words".* Does that close it?
  3. Paint as its own op: recolour without changing shape?
  5. Cross-origin isolation (COOP/COEP), so workers can share one copy of the words: is that fine for where you host?
  6. "A label names a word" (colour and material as one table), or separate DAGs?
- **The math world's own colour**: a third mode coloured by each object's (u, v), arc length or iteration count. **Thinking** ("let me think for a bit"). [math-world.md](math-world.md) §8 Q4.
- **Vector fields**: to look at, or to drive actors and debris? That decides between a skin field (cheap, now) and an inside field (densecolor's work first). **Unanswered.** [vdb/README.md](../vdb/README.md) "Future discussion", [morebricks.md](morebricks.md) §4 and §7 Q2. *(There's a reminder in my memory to raise this on or after 2026-11-28.)*
- **A reply to Astra's proposal**, or is morebricks.md enough? [morebricks.md](morebricks.md) §7 Q3. *(You've since said the colour field system stays as it is.)*
- **Mean depth, sparse masks, a heap budget, boundary-only walks, Q14 images**: five technical questions with no reply. [attrs-findings.md](attrs-findings.md) "Questions this raises". All are my call unless you have a view; the heap budget only matters on the ray path, which is off by default.
- **Colour as the job's floor**: keep exact words and accept colour as the largest cost, or look at the kit's field again? [job-speed-log.md](job-speed-log.md) §4.
- **Colour in the simulated flights.** You asked "10 minutes of what? not sure I understand", and I don't see a reply. Here is one: `experiments/stream.mjs` runs the streamer on a virtual clock and writes [stream-results.md](stream-results.md). Its jobs make no colour, which hides that colour makes a kit job about 3× slower. Turning colour on means running that script for about 10 minutes and regenerating every row. Still wanted? [kit-findings.md](kit-findings.md) §4 Q3.
- **Exact flat patches, item resolution**: you were "still noodling". Multidag decision 5 then chose the exact shown index for imports, and the baked skin words are that, so this is probably **overtaken**. [colororgeneralfields.md](colororgeneralfields.md) §9 Q2–3.

---

## 4. LOD and rendering

- **Oblique views**: *shadow* promises nothing for a ray at an angle. Measure tilted sheets before trusting it on levels full of slopes? **Unanswered.** [lodacne.md](lodacne.md) Q6.
- **Per-axis *adaptive*** (the fix for one-voxel sheets and dust): deferred twice. With *shadow* the default, is it still wanted? [coverage-findings.md](coverage-findings.md) Q1, [multidag-attributes.md](multidag-attributes.md) §7.
- **Partial coverage** (alpha or dithering in the record's last two spare bits): **parked**. [coverage-findings.md](coverage-findings.md) Q3, [ray-findings.md](ray-findings.md) Q4.
- **Share ray bricks across rotations** (the atlas keyed by Oh class, the pose in the grid word): the first real use of the labels in a shader. **Unanswered.** [ray-findings.md](ray-findings.md) Q3.
- **Per-face records for smooth chunks** (3–5× fewer vertices). Three faces a cube took some of that win. [expand-findings.md](expand-findings.md) Q1.
- **A better stand-in for a ray's cost than occupancy.** The viewer is raster only since 2026-11-09, so probably **overtaken** unless the ray path comes back. [path-occupancy.md](path-occupancy.md) Q4; the same goes for [stencil-pass.md](stencil-pass.md) Q3–4.
- **Page jobs on `fastChunk`'s shortcuts**, if the ray path comes back: page jobs still run `expandChunk` for their cells and now cost up to 6× a record job (2026-11-27). Nothing to do while the viewer is raster only. [ray-findings.md](ray-findings.md), re-run.
- **Occlusion**: does pop-in show when flying fast round a corner (Q2)? Are hierarchical queries needed (Q6)? Should the depth readback stay as an experiment or go? [occlusion.md](occlusion.md).
- **Depth precision** (2026-12-09): steps 1 and 2 built (the near plane uncapped, reversed Z). Only Q3 is open: does each of your browsers have `EXT_clip_control`? The HUD says, next to the near plane; Firefox's matters most. [depth-precision.md](depth-precision.md) §5, §7.
- **SSAO's radius**: R = 8, larger, or growing with the lod? **Thinking** ("need to think"). You're still weighing whether it earns its place. [vdagssao.md](vdagssao.md) §10 Q1 and Q5.
- **Buried chunks with no jobs**, and counting-sort selection: both waiting for content that needs them. [stream-findings.md](stream-findings.md) Q4, [coverage-findings.md](coverage-findings.md) Q5.
- **Deferred rendering, all eight questions: parked** by you on 2026-11-14 (lights, SSAO done right, leaks, the dungeon's mood). [deferredrendering.md](deferredrendering.md) §12.

---

## 5. Universes and scenes

- **Overlapping worlds**: support them, but "the rule is decided later". **Unanswered** since 2026-11-19. [universe-plan.md](universe-plan.md) §9 Q2.
- **Seamless neighbours**: "the goal is seamless, but different lods or D settings pose some interesting challenges". Gaps of zero are built; the lod seam between two worlds isn't discussed. [universekit.md](universekit.md) Q5.
- **The far tint is faint, the endless fog is thick**: each was "say if". [universe-log.md](universe-log.md) steps 3 and 5.
- **A flier entering a ×2 world** whose size doesn't halve evenly: waits for the 1/256 step. [scenegraph.md](scenegraph.md) §12.
- **Moving overlays, 1/256 placement, world-against-world collision** ("can wait till version 2"): designed, not planned. [scenegraph.md](scenegraph.md) §11.3–11.4.
- **Edit the part** (an edit that changes every copy of a shared node), and **edits in a universe** (do a region's edits survive leaving it?). Both **unanswered** since the first editing doc. [realtimecsg.md](realtimecsg.md) §9 Q5–6.
- **The half-space tool** (cut a world by a plane, the half-space automaton as a modifier): measured at 81 nodes for an oblique plane across 65,536³, then dropped from the edit plan "for now", with edit the part. Wanted? [realtimecsg.md](realtimecsg.md) §2.3 and §10, [ifsandwhats.md](ifsandwhats.md) §11 Q7.
- **The shelf and the world menu**: "we need to really think about how the shelf is managed; our dropdown combo box is out of control, it also needs help; this is a future discussion". The row picker fixed the 194 rows ([world-picker.md](world-picker.md)); the shelf itself was never discussed. [vdagplacement.md](vdagplacement.md) §8 Q4.
- **The first drop's stall** (0.4–2 s for a world's poses): "leave it until it annoys". [scene-log.md](scene-log.md) §5.5 Q2. Also **the turn of a large child as its own pass** (1.5 s for the scatter) and **the landing's 0.35 s**. [scene-log.md](scene-log.md) §6.6.
- **The scatter's ground under a drop** takes the scatter's colour; never looked at with a real knight. [gizmo-log.md](gizmo-log.md) §10, "Not done".
- **Tools not connected** (explore this world, export to .glb from the viewer): "for now" twice. Worth revisiting once saving lands? [explore.md](explore.md) Q6, [export.md](export.md) Q5.

---

## 6. Actors and walking

- **Vehicles in the kit** don't find streets, and in the city some spawn on roofs. A spawn rule for the lowest floor, or navigation? [actors-log.md](actors-log.md) step 4, "Open".
- **Explorers climb 3 walls in 4.** Keep them to floors more? **And the speeds** (explorer 15, vehicle 30 voxels a second) are guesses. Same section.
- **A leash with a preferred distance** (a pull toward a shell), if "on average half a chunk off" is what you meant. [actors-log.md](actors-log.md) "More room".
- **One draw an actor**: instancing per body if 1,000 turns out to cost. Nobody has run `?actors=1000` on your Mac. [actors-log.md](actors-log.md) steps 2–3.
- **Bodies collide as boxes**, and poke out of their box by up to 2.3 voxels mid-turn. [actors-log.md](actors-log.md) step 4.
- **The walker's size and speed** (1.5 × 4.5, eye at 4, 12 voxels a second). Do they feel right? Should walking scale with the world, as flying does? **Unanswered.** [dungeon-log.md](dungeon-log.md) §12 Q3.
- **What an actor is, in the end** (characters, a swarm, diggers that reshape the world): [computedags.md](computedags.md) §10 Q4 and Q7. You said "types come later"; diggers would reopen the transaction question.

---

## 7. Worlds

- **The dungeon's second round, all five unanswered** ([dungeon-log.md](dungeon-log.md) §12):
  1. Is 37% corridor enough, or should rooms join through rooms?
  2. Should secret doors give themselves away (a cracked brick, an unlit torch)?
  3. The walker (§6 above).
  4. Click to break while walking with the pointer locked? **Overtaken**: both tools keep the free cursor and the lock is for looking only (onelog-plan Q3). Confirm.
  5. Rebench the second round's dungeon, or let §9 stand?
- **The scatter: how does it look and feel**, and poses computed in a worker so the "pose" colour mode isn't grey? **Unanswered.** [scatter-findings.md](scatter-findings.md) Q2–3.
- **Shuffle the lattice's repeats** so a lattice past 2^18 recipes has no fixed period? **Unanswered.** [nodesastuples.md](nodesastuples.md) §9 Q6. Also **reuse a repeat's block in pass B** ([lattice3d-findings.md](lattice3d-findings.md) Q7): open, though nobody asked for a faster build.
- **The repeat-offset atlas and "how often"**: **parked**, "much later". [nodesastuples.md](nodesastuples.md) §8–9.
- **The lattice viewer plan**: **parked**, four questions. [lattice-plan.md](lattice-plan.md).
- **The city**: **paused**, five second-round questions answered "I have what I need now". [city-log.md](city-log.md) §11.
- **The testbed**: show the other 112 Td pairs (the Sierpinski tetrahedron as a row)? Backport the tracer fix to v3 (CLAUDE.md says v3 is frozen, so probably no)? [archive/follow-ups.md](archive/follow-ups.md) Q1–2.
- **DataPrism views of `.vdag` files**: only if you're curious. [binaryoutput.md](binaryoutput.md) Q4.
- **The cyclic grammar world** ([cyclicworld.md](cyclicworld.md) §7, 2026-12-08; Q1–5 answered the same day: cubes by default with a pattern only where a cross-check needs one, stochastic families later). Step 1 measured, go; findings Q1–Q5 answered (even D only, the twisting frame, the flake's dive body as a second grammar, ··EV in the menu); step 2 built; Q6–Q7 answered (colour as built until step 4, the sealed sponge kept last). **Step 3 measured** ([grammar-findings.md](grammar-findings.md) §10); Q8–Q10 answered 2026-12-08: coverage as alpha parked until step 4's dive, then a Node sketch on the coverage corpus; the thread stays under the viewer's rule; no per-world rule for the sealed sponge. **Step 4 built and measured** ([grammar-findings.md](grammar-findings.md) §11, 2026-12-08): Q11–Q15 open (the hitch: build early and swap; *any* while diving; the colour `fixed` or `root`; the edge; coverage as alpha parked). Those wait on [dive-alternatives.md](dive-alternatives.md) (2026-12-08): the dive read as the world being lost, so which way endless detail goes first (a deep D, recommended), then what to keep of step 4's page code. Answered: try a deep D, remove the page's dive, hold the branch. **The deep D works to D = 38** (findings §12); Q16 answered (b), built (findings §12.4: the menu to 38, no tools past D = 30, no walking past 22 as before); Q17 answered (a Node sketch), sketched (findings §13: a colour at every level works, at a lod pop of about a third of its variation and 6–25× the cost a sample). Q18 answered (b), built opt-in (findings §13.3: `?grammarcolour=levels`, the panel; frame10's stops fill in 2–5 s, flakecube's in about a minute); Q19 answered (a), left. **Q20 (prune the flake's search by its octahedra, recommended) and Q21 (the far speckle: start the fade at 2^4 cells) open.**
- **The testbed rows' colour at every level** ([row-levels-log.md](row-levels-log.md) §5, 2026-12-08: built opt-in in the stream viewer, `?rowcolour=levels`). **Answered 2026-12-08**: R1 (a), the gradient by default and levels opt-in; R2 (b), sol-v4's shader not yet; R3 (a), the pop accepted. Nothing to build.

---

## 8. Converters

All answered. What's left is marked "future" or "hold off":

- Clouds deeper than D = 10 ("D ≤ 10 for now"); a splat's size in the scan's own units ("will eventually need to be upgraded"). [convert.md](convert.md) "Questions (2026-11-18)".
- VDB volumes that aren't cubes in the world (resample in world space) and runs of frames: held until a file needs them. [vdb/README.md](../vdb/README.md) Q3–4.
- destroy/: bigger arenas paged from the DAG ("I do want to stream eventually"). [destroy/README.md](../destroy/README.md) Q4.

---

## 9. The big picture

- **What "massive" means** (voxels a view, view distance, frame and memory budgets): open since the first doc. Your latest answer: "limited by memory and machine speed". Is that the answer, or do you want targets? [ifsandwhats.md](ifsandwhats.md) §11 Q2, [universekit.md](universekit.md) Q10.
- **Which GPUs matter** besides the M2 Max? A weak integrated GPU changes what comes first. [computedags.md](computedags.md) §10 Q2.
- **WebGPU: chunk generation on the GPU or not?** That's the real question about WebGPU. If yes, WebGPU becomes required (against your preference for ideas that don't need optional extensions or drop browsers), and a swarm in the millions would make it required too. [webgpuquest.md](webgpuquest.md), [computedags.md](computedags.md) §10 Q6 and Q9.
- **Write up the original results?** Connectivity through hash-consed summaries, and a level-synchronous 32-bit hash-cons. [computedags.md](computedags.md) §10 Q10.
- **Detail synthesis**: how is a material chosen per leaf below the data? [ifsandwhats.md](ifsandwhats.md) §11 Q8.
- **Parked ideas**, each with its questions: [instantvoxels.md](instantvoxels.md) §12 (8, "a use for the idea comes first"), [dagconvolutions.md](dagconvolutions.md) §9 (6, "just a tangent"), deferred rendering (§4 above).

- **Fractals at depth** (2026-12-01, [fractal-findings.md](fractal-findings.md) §8, **parked** the same day: too compute-heavy to play with regularly, "solid masses with noise" without something amazingly clever, best left to other approaches; the results stay as a reminder). The questions were: step 2's direction (a dyadic IFS page built by a memo, escape-time fractals as worlds at D ≤ 11, both, or stop); an "all in" test for escape-time shapes; the Mandelbox as its estimator's shape; and whether the Mandelbulb's step count should follow D.

---

## 10. Maintenance

Upkeep nobody asked for (CLAUDE.md's size, this ledger's stale twin in ifsandwhats.md §11, the stale notes, CI, a surviving mutant, the old results and stream-core's dead roads, all done; what's never been on a real screen) has its own note: [maintenance.md](maintenance.md).
