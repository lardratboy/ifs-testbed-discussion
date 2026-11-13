# One log for blocks and drops: a plan (2026-11-12)

A plan. Its four questions (§7) were answered on 2026-11-12, and **steps 1 to 4 are built**: see [onelog-log.md](onelog-log.md). Step 4's pictures of the carved knight are in its §4, and §5's tables are now `node experiments/knight-inside.mjs`. Where an answer changed the plan, the change is marked *(answered)*:

- both tools only on clay and flat ground (Q1); the kit, the shapes, the rows and files keep the world tool alone;
- a carved knight's inside is the baked field's mean for now (Q2, A);
- the block tool moves to the free cursor and the orbit camera, so the two tools feel like one (Q3);
- one undo stack for both kinds (Q4).

You moved this ahead of the scatter and the caves (2026-11-12): "the flatworld (the one with block editing) would probably be better than (scatter and caves)". In [gizmo-plan.md](gizmo-plan.md) §7 it was step 6, after step 5's imports. It's next now, and step 5 waits. The plan said this step needs a plan of its own first. This is it.

**Short version:**

- **What you get:** flat ground and clay take worlds as well as blocks, and a dropped knight can be carved with the block tool. `Tab` switches between the two tools there. *(Answered, Q1: the other worlds keep the world tool alone.)*
- **One log.** Every edit, a block or a drop, goes into one list in the order you made it. Undo is one stack: `Z` takes back the latest edit of either kind. The world's shape is the edits applied in order.
- **One colour rule:** a voxel takes the colour of the latest edit that made it solid. That's what each tool does now on its own. The only new thing is comparing a block's place in the list against a drop's.
- **A carved knight's inside has no colours of its own.** Measured on the D = 8 knight: 85% of its voxels are inside, and the file has words only for the skin. Today they'd show an average of the skin around them, taken over aligned cubes, so the inside looks blocky and muddy. That's Q2, and I'd build with it first and look at it before choosing.
- **Most of this is in the pure cores**, tested in Node. The two old logs stay as oracles: a history of blocks only must give exactly what the block log gives, and a history of drops only what the scene log gives.

## 1. What changes for you

| | today | after |
| --- | --- | --- |
| clay, flat ground | blocks only | blocks and worlds, `Tab` to switch |
| the kit, the shapes, the rows, files | worlds only (`Tab` says blocks wait) | worlds only, as now *(answered, Q1)* |
| the block tool | pointer lock, crosshair, first person | the free cursor and the orbit camera, as the world tool *(answered, Q3)* |
| `Z` / shift-`Z` | undo / redo the tool's own log | undo / redo the latest edit of either kind. Undoing a drop still picks it up into its box |
| colour | the latest block, or the latest drop | the latest edit of either kind that made the voxel solid |
| flat ground off the shelf (gizmo-log §10.2) | takes worlds by the general rule | no longer a special case: flat ground itself does |

Which tool a world opens with: blocks on clay and flat ground, worlds everywhere else, as now. `B` enters edit mode in whichever tool you last used there.

## 2. The log

Today there are two logs:

- **edit-core's `createEditLog`** holds blocks: five int32 words a block (level, X, Y, Z, colour, or BREAK). A click that changes no voxel isn't an op.
- **scene-core's `createSceneLog`** holds drops: seven words a drop (world, at x y z, turn, scale, the prepared child's id). A drop into solid rock *is* an op, since it recolours what it covers.

Both keep the root after each op, an undo stack with an epoch (so a worker can tell "undo then something else" from "nothing new"), and a delta a worker follows. They're the same design twice.

**The one log** keeps that design, with eight words an op: a kind, then the block's five words or the drop's seven. Everything else carries over:

- **The root** is the ops applied in order: a block by `place` (one path of interns), a drop by `bakeScene` of that one placement onto the root so far. A drop after a break fills the hole it covers. A break after a drop cuts the child. So "replay" is the ops in order. It isn't "bake every live drop, then the blocks", which is what the scene log's twin does now.
- **What isn't an op**: a block that changes no voxel, and a drop with no voxel in the world. As now.
- **Paint** (which chunks may now read a different colour): a block paints its block, a break nothing, a drop its bounds. Undo and redo paint the same as the op they move past. As now.
- **Worlds dropped** are registered once and cross to a worker once, as now.

**Undo picks up drops only.** `Z` undoes the latest op. If it was a drop, its box opens where it stood, as now. If it was a block, it's just undone.

## 3. The colour rule

"A voxel takes the colour of the latest op that made it solid":

- **A block** colours every voxel of the block, if the block was an op (it changed something).
- **A drop** colours every voxel the child is solid in, even where the world was solid already.
- **A break** colours nothing. A voxel is solid after a break only if a later block or drop filled it, and that op is later. This is why the block log's colour table never needed breaks, and it stays true with drops in the list.
- **Nothing covers it**: the world's own colour.

Each side has this rule already. The block table answers "the latest block over this point" and the scene field "the latest drop solid in this cell". The new part is that **both carry the op's place in the one list**, and a cell takes whichever is later. So the follower in a worker keeps one block table and one drop list, numbered in one sequence.

**Coarse cells** keep each side's present rule: a block if it covers the cell's centre, a drop if the child is solid anywhere in the cell, and the later of the two if both. A coarse cell half block and half knight takes the later one's colour. That's a choice at lod 1 and above, never at lod 0, and it's the same choice the two tools already make on their own.

**Measured cost**: none yet. The block table is one hash probe a block size in use, and the drop list is filtered by a 64-voxel block, so I expect the colour job to cost what the slower of today's two does. Step 2 measures it.

## 4. Where it lives

| | change |
| --- | --- |
| `log-core.js` *(new, as built)* | the one log (`place`, `erase`, `drop`), its follower and `replayLog`. A file of its own, not scene-core: scene-log.test.js's 18 mutants must each occur once in scene-core.js, and a second log in the same idiom repeats their text. It imports edit-core and scene-core (neither imports it) |
| `scene-core.js` | `createSceneLog` stays, as the oracle for histories of drops only. `sceneField` takes the block table as an optional fourth argument and weighs it by `seq` |
| `edit-core.js` | `createEditLog` stays, as the oracle for histories of blocks only, until nothing else uses it. The block table's `lookup` says which op answered (`seq`) |
| `stream-core.js` | the tailer follows one log, a tail carries one delta, and the runner's refusal ("blocks in a world with drops in it need one log for both") goes |
| `stream-viewer.html` | every editable world gets the one log and both tools; `Tab`; `Z`; the HUD's edit line |

## 5. The carved knight's inside

A baked file has a word for each skin voxel: every voxel that can show, before any edit. A break into a knight shows voxels that were never skin.

The baked field answers those today. A voxel with no word takes the mean of the **smallest aligned cube around it that has skin**, up to 64 on a side. That rule was made for the seam tail and coarse cells, which are rare (glb-colour-log §2). Carving makes it common. Measured on `worlds/scene/knight-d8.vdag` (a throwaway script, every voxel of the shape):

| | voxels | share |
| --- | ---: | ---: |
| the shape | 1,552,629 | |
| skin (has its own word) | 229,788 | 15% |
| **inside (no word)** | 1,322,841 | **85%** |

What an inside voxel's colour would be averaged over, by the cube it climbs to:

| cube side | 2 | 4 | 8 | 16 | 32 | 64 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| share of the inside | 8% | 15% | 23% | 29% | 20% | 5% |

How far an inside voxel is from the nearest skin voxel (steps through the shape): 1–2: 18%, 3–4: 15%, 5–8: 22%, 9–16: 27%, 17 or more: 17%.

So **half the inside would take the average of a 16³ cube or larger**. Carving into a knight would show square patches of a muddy mean of whatever skin the cube holds (armour, cloth and skin all at once), changing at cube edges, not at anything in the knight. It's correct by the rule and wrong to look at.

Ways to give the inside colour, cheapest first:

- **A. Leave it** (the mean above). Free, and it's what you'd see with no more work.
- **B. A chosen inside colour** for the world, set when it's dropped. One word, no file change. A knight would be one colour inside, like a carved apple.
- **C. The nearest skin voxel's word, at bake time.** The asset script already finds the nearest triangle for every skin voxel. It would bake a word for every voxel of the shape, which is 6.8× the words for this knight (and the ATTR section with it). It's what labels-mesh-log §6 called "nearest interiors", the rule you leaned to for materials.
- **D. The nearest skin voxel's word, looked up when drawn.** No file change, but a search of up to 17+ voxels for each carved voxel shown, in every job that draws one.

I'd build with A, look at a carved knight, and then choose. Q2.

## 6. Steps

Each ends tested, and I stop for you to try after 4.

1. **The one log and its follower** (scene-core). Node only. Tests:
   - a history of blocks only gives the block log's ops, roots, paint and colours, op for op;
   - a history of drops only gives the scene log's;
   - mixed histories at D = 8 against a dense twin: the twin applies each op to a byte grid (fill a box, clear a box, stamp a turned child) and keeps, for every voxel, the op that last made it solid, so every root is the twin's by id and every voxel's colour is the twin's, through undo and redo;
   - the follower fed deltas at random against the log, and the epoch's trap (undo, then the other kind of op);
   - mutants of the new text.
2. **The road** (stream-core). One delta in a tail, the runner following it, the refusal gone. `test/stream-core.test.js`'s flights with mixed clicks and drops on a moving eye: one root a frame, same stamp same bytes, and the frame at rest equal to a world baked from scratch. Then the colour job's cost with both kinds in a world, against each alone.
3. **The page.** One log in every editable world, both tools on clay and flat ground, `Tab`, `Z` that picks up only drops. The block tool on the free cursor: the pointer aims, a click acts on release, a drag is the camera *(answered, Q3)*. `editSelftest` and `sceneSelftest` gain flat ground with both kinds mixed, byte for byte against a twin, raster only and ray only; real input for `Tab`. Page mutants.
4. **The carved knight.** Drop the knight on flat ground at D = 20, carve into it with blocks, and screenshot it. The inside as A gives it.
   - Then you try it, and we choose the inside (Q2).
5. **The inside**, by your answer to Q2.

**Then** gizmo-plan's step 5 (the scatter, the lattice and the caves take worlds), whose import works the same for the one log.

## 7. Questions

1. **Both tools everywhere?** Every world that can be edited gets blocks and worlds, with `Tab` (recommended: it's one code path, and blocks in the kit and the shapes come free). Or only clay and flat ground get both, and the kit and the shapes keep worlds alone?

[BPT: only clay and flat ground get both ]

2. **A carved knight's inside** (§5): A, the mean as it is (build with it first and look); B, one chosen colour; C, the nearest skin colour baked into the file; or D, the nearest looked up when drawn? I'd start with A and expect to want C.

[BPT: the mean is working let's go with it for now ]

*After step 4's pictures (2026-11-12): A stays. "I don't want to eat 6.8x as many words for something that doesn't bother me that much." Step 5 has nothing to build.*

3. **The block tool and the new camera.** The block tool still takes the pointer lock and looks first person: the crosshair aims, left breaks, right places, and holding a button keeps digging. The world tool has the free cursor and the orbit camera. With `Tab` between them in one world, the lock comes and goes as you switch. Should the block tool move to the free cursor too? Then a block is aimed by the pointer, a click acts on release (as the world tool's does), drags are the camera, and holding still keeps digging. Or keep the lock for blocks? I'd move it, so the two tools feel like one mode, but it changes the block tool you've used most.

[BPT: let's make them feel like one tool, I wasn't entirely happy with the block tool so it is fine to change to work like the gizmo ]

4. **One `Z` for both.** Undo takes back the latest edit, block or drop, in one stack (recommended: "latest" is what the colour rule means, so the stack and the colours agree). Or a separate undo for each tool?

[BPT: one stack one undo ]
