# Saving an edited world: the log

*2026-11-27. The answers to [open-questions.md](open-questions.md) §1, and what was built from them: `flatten-core.js`, dag-core's `surfaceOf`, and the stream viewer's export and shelf for edited worlds.*

**The "depth limit" you accepted turned out to be a limit on the skin, not on D, and that changed what saves.** A flattened world keeps a colour word for every voxel that can show, so its size is its surface. Clay at D = 20 (the default 256 ball) is a 170,000-voxel skin and saves in a fraction of a second. D = 20 flat ground's top face alone is 2^40 voxels and can never save. The kit at D = 10 is the surprise: 32 million of its 76 million voxels can show, because its parts are thin lattices. The limit is set at 2^26 (67 million) skin voxels, the size of the largest glTF skins the viewer already opens (§2). The kit at D = 10, the city at D = 11 and clay at D = 12 on its ground fit; the kit at D = 12, the city at D = 13 and flat ground at any useful size don't, and the page says how many voxels it would take. Two choices were mine. The skin is the voxels that can show, not every solid voxel as destroy/ saves, because a saved world isn't played from the inside, and the shown voxels are 42% of the kit's and 1% of the caves'. The words are written at six bits, as mesh-vdag and destroy/ write them, since that's what the job draws.

**A saved world draws the session's lod-0 frame byte for byte, and it can't be edited again.** That's held three ways. In Node, every lod-0 chunk of a flattened edited clay world has the session's records and words, before and after the file. In the page, the workers' own job runner and one over the file agree chunk for chunk. The reopened file, with the lod locked at 0, draws the session's pixels exactly, raster and ray. Coarse lods differ: a baked world's coarse cell is the mean of the skin under it, where the session's named field averaged its own samples. The saved world is baked, and a baked world can't take blocks or drops yet (scene-core's `sceneField` refuses a parent with `mean`), so a save is a finished world for now. That is a new question (§5, open-questions §1 Q6).

## 1. What was asked, and the answers

Open-questions §1 costed three roads: the op log as a section (the file is the session, undo included), flattened (the shape and a baked ATTR), and colour layers (`COLR`). It recommended the op log. Your answers, 2026-11-27:

1. **Road?** "I think saved world opening as a plain file anywhere (road 2) and accepting the depth limit for things that can't be reasonably saved is fine."
2. **Undo across a save?** "No undo across save, bake/prune for efficiency on save."
3. **Referenced children?** "Actors can be ignored for now, and referencing other files is a future discussion."
4. **`ACTR` with it?** "Not saved for now."
5. **ARGS?** "Let's hold off and discuss later; we can add it when we need it."
6. **The zip container:** "future discussion."

So nothing new goes into the file format. A saved world is a baked world, as an imported asset is (vdag-core's ATTR, six bits), and every reader that opens one opens this.

## 2. What it costs

Each world the page edits, as the page builds it, with no edits (a few blocks or drops move the skin by their own surface). `node --max-old-space-size=8000 experiments/flatten-cost.mjs`, M2 Max, Node 22:

| world | voxels | skin | skin ms | saved? | words ms | ns a word | write ms | file |
|---|---|---|---|---|---|---|---|---|
| clay D=20 (a 256 ball) | 8.8M | 170.3k | 37 | yes | 25 | 148 | 99 | 0.2 MB |
| clay D=12 on ground | 1.08G | 34.7M | 46 | yes | 2776 | 80 | 8352 | 21.4 MB |
| flat ground D=20 | 70,369G | 2,199G | 1 | no | | | | |
| dungeon D=10 | 46.2M | 7.3M | 71 | yes | 1144 | 156 | 1162 | 8.3 MB |
| kit D=10 | 76.3M | 31.8M | 119 | yes | 2062 | 65 | 1919 | 13.3 MB |
| kit D=12 | 2.14G | 885.5M | 410 | no | | | | |
| city D=11 | 69.6M | 35.4M | 352 | yes | 5165 | 146 | 5585 | 40.7 MB |
| city D=13 | 1.24G | 671.2M | 4649 | no | | | | |
| scatter D=10 | 4.7M | 3.6M | 586 | yes | 419 | 115 | 397 | 5.2 MB |
| caves D=10 | 386.2M | 4.4M | 389 | yes | 1972 | 448 | 502 | 2.5 MB |
| math D=10 | 4.5M | 2.8M | 259 | yes | 325 | 115 | 290 | 2.0 MB |

*The machine wasn't quite idle (load average about 3.6, other sessions), so read the ratios more than the milliseconds. The write is vdag-core's, which the page runs in its file worker.*

**Why 2^26.** The words are a Uint32Array the page holds, and every chunk worker gets a copy when the world is shown (glb-colour-plan step 5: a baked field is data in the snapshot). The glTF assets at D = 12 were 130–230 MB of words, 32–57 million (glb-colour-log §1), and the viewer opened and drew them. So 2^26 words, 256 MiB, is about the largest thing already opened, with four workers. The kit at D = 10 and the city at D = 11 sit at half that.

**The skin is cheap; the words are the cost.** `surfaceOf` is memoized on a node and its six neighbours, so it costs about what the world's distinct surface neighbourhoods are: 0 ms for flat ground (one neighbourhood a level), 35–340 ms for the rest. The words cost what a coloured job's lod-0 colour does: 65–160 ns a voxel through the world's own field, 450 in the caves, whose field is the dearest. That's a few seconds at the limit, and the file worker's write is about as long again (8 s for clay on its ground, whose words gzip worst). The page spreads both over frames with the toast, as it does a large drop, so a big save doesn't freeze it.

## 3. How it's built

**The skin** (dag-core's `surfaceOf(store, root, D)`). The solid voxels with an empty face neighbour, outside the world counting as empty, since chunk-core's apron reads EMPTY past the edge and an edge voxel shows its outer face. That is exactly the set of voxels that get a lod-0 record. Built top down: each node goes with its six face neighbours at the same level, and a child's neighbour is a sibling across the middle or the neighbour's near child. An empty node has no surface. A solid node with six solid neighbours has none either, which is how a world's buried bulk is skipped. Everything else is memoized on the seven ids in an Interner (the store's own table, ~10× a string-keyed Map). The buried test interns the solid node of each level, which a world may not hold, so the flatten prunes once more at the end.

**The flatten** (`flatten-core.js`, a generator so the page can step it):

1. *prune*: the edited root's nodes, copied into a fresh store. The session's store keeps every node any edit made, undone ones included. A fresh store also keeps the skin's nodes out of the live one, whose next tail would ship them to every worker.
2. *skin*: `surfaceOf` over the fresh store, and its count.
3. *refuse*: a skin over `max` throws before any word is sampled, with the count.
4. *words*: the skin walked in Morton order (bit 0 x, 1 y, 2 z: baked-core's rank order), a level-6 subtree a step. Each voxel's word is `field(x + ½, y + ½, z + ½, 0) & 0xffffff`, which is what chunk-core's `cellAttr` asks at lod 0. That's why lod 0 matches: the reopened world's baked field answers each skin voxel with exactly the word the session's field gave it, and the job quantizes both the same way.

**The field is the workers'.** The page builds it as `takeColour` does: a `createOneTable` over the store, synced to the whole log, each dropped world's field built as the runner builds it, over the base's named field. That's what the chunk workers draw, and the browser step holds it to them (§4). A page mutant that samples the base alone loses every block's and drop's colour, and is caught.

**The page** (`flattenThis`, `exportThis`, `addToShelf`). With edits, "export this world" downloads `<world>-edited-d<D>.vdag`, and "add this world" keeps a baked shelf entry named `<world>, edited`. Both buttons are on with edits (they were off before) and off while a flatten runs. The flatten runs `tool.bakeMs` a frame with the toast, on the log's root at the click, so edits made meanwhile belong to the session, not the file. A drop still baking in steps isn't in the log yet, so a save asked for then says to wait for it. A new world ends the save. A file world with edits saves as a new world too. The message after a save says how many voxels were baked, how long it took, and that the result takes no edits.

## 4. What holds it

- **`test/flatten-core.test.js`** (~4 s, in `npm test`). The skin against a dense grid on 24 random worlds (D = 3 to 6, with slabs, so the edge and buried bulk both occur), equal sets compared by root id. D = 20 ground against its closed form, 2S² + 4(S − 1)(g − 2), counted in under a second. My first form forgot that the ring's four corner columns are shared, and the test caught the 248. An edited clay world at D = 8 (a baked and a named child dropped, blocks placed, broken and undone, one on the world's edge): the skin's count is the sum of every lod-0 chunk's main records. Every lod-0 chunk of the flattened world has the session's records and main words, and again after writeVdag at six bits and readVdag. The shape is the session's root pruned, word for word, with nothing else in the keys. The keys check caught the solid nodes `surfaceOf` interns (§3), before the final prune existed. Refusals happen before any word. **10 mutants**: six of `surfaceOf` (the edge as solid, two wrong neighbours, buried by five sides, a memo blind to one neighbour, a voxel needing every face open) and four of the flatten (sampled at the corner, y and z swapped, the limit ignored, the solid nodes kept).
- **`fileSelftest`'s `savedStep`** (`test/browser/file.test.js`, in the full selftest and alone on `?workers=0`, ~8 s). Clay at D = 12 is edited through the one log: a block over the ball, one beside it, one broken out of its top, and the D = 8 sphere dropped into its side, turned. The pool's main-thread runner, fed every tail, is the workers' code over the workers' data. A runner over the flattened world must match it on every lod-0 chunk with skin: the same records, and the same word for every main record (60 chunks, 119,486 records, no difference). Then the buttons on with edits and off mid-flatten (one step a frame), the download's name, the shelf's baked entry, the refusal under a lowered `tool.flatMax` (no download, the count said), and the file opened by a real drop: baked, no edit tool, the session's voxels, and with the lod locked at 0 the session's frame byte for byte, raster and ray. **2 page mutants** (the base's field alone; the buttons left off with edits), both caught.
- **The old asserts turned round**: edit.test.js and scene.test.js held export and shelf *off* with edits. They now hold them *on*.

## 5. What it doesn't do, and a question

- ~~**A saved world takes no edits.**~~ **Built 2026-11-27** ([edit-saved-plan.md](edit-saved-plan.md), [edit-saved-log.md](edit-saved-log.md)): `sceneField` over a baked base keeps a `mean` that is the base's wherever no op touches (option A), every baked file takes edits with both tools, and the flatten samples such a field through `mean(0)` so a second save draws the second session's lod 0. Open-questions §1 Q6.
- **Coarse lods aren't the session's.** A coarse cell of the file is the mean of the skin under it; the session's was its named field's mean of its own samples (`meanUnder`), insides included. How far the shades move hasn't been measured; the selftest compares frames only with the lod locked at 0. The seam tail of a chunk whose neighbour isn't drawn yet (buried voxels, not in the skin) takes baked-core's fallback, the mean of the nearest cell with skin.
- **Memory.** A saved entry on the shelf holds its words (4 bytes a skin voxel) as well as its keys, and when it's shown every chunk worker gets a copy, as for any baked file. At the limit that's 256 MiB a copy.
- **Not built, as answered:** undo across a save, referenced children, `ACTR`, ARGS, the zip container.
