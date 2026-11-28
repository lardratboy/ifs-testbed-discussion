# Dense colour: a colour for every voxel (a discussion, 2026-11-13)

*You asked to come back to loading and saving dense colour fields, the modes where every voxel has a colour: "It currently is our weak spot. I love what we have so far but we can take it further." This doc starts that discussion.*

*Nothing in the engine changed. To put numbers under the guesses I wrote [experiments/dense-colour-sketch.mjs](../experiments/dense-colour-sketch.mjs) (~10 s). It gives the D = 8 knight a word for every voxel and stores it four ways: words by rank, packed words, a colour DAG and a lossy octree. It also counts what a coarser inside would cost at D = 8 and D = 10. Recommendations are marked; §12 is the questions only you can answer.*

## The short version

- **Today a colour is a name, a word for the skin, or an op in a log.** Nothing holds a colour for *every* voxel. Six things follow from that (§1): a carved asset's inside is a patchwork of 64³ means; an edited world can't be saved; there's no paint tool; voxel art has no way in; a slow procedural field can't be baked; and an edited baked world would lose its exact means.
- **Dense colour comes in two kinds, and they want opposite storage** (§3):
  - **Textured** colour, where neighbours differ (a mesh's texture, a scan). Words by rank win. A colour DAG costs about the words again, because almost no 2³ block of texels repeats: 72K of the knight's 99K colour-DAG nodes are at level 1.
  - **Painted** colour, regions of one colour (snapped blocks, voxel art, materials). A colour DAG wins by three orders of magnitude: the knight painted in aligned 16³ regions is 120 nodes, 1 KB gzipped, against 6 MB of words.
- **The file already holds dense words** (§4). A baked world whose skin is its own root is "a word for every voxel"; `--hollow` writes exactly that today. No new section is needed. The costs are the bake and memory.
- **Dense words don't scale with depth for a thick asset.** The knight's shape is 6.8× its skin at D = 8, 25× at D = 10 and about 99× at D = 12: volume against area. At D = 8 a word for every voxel is cheap (the file about 1.9×, memory 1.65× packed). At D = 10 it's 94M words, 375 MB a copy raw.
- **What does scale: the skin at the voxel and the inside at a coarser grain** (§7). At D = 10, one word per occupied 4³ cell, the D = 8 knight's own grain, is 1.55M words, under half the skin's 3.7M. A cut then shows 4³ squares coloured by the nearest armour, where today it shows up to 64³ squares of a muddy mean. **(Recommended)** for imported assets.
- **For edits and paint: a colour DAG beside the shape, as an overlay** (§5, §6). It is the label DAG you already chose (multidag-attributes decision 2, shape B), with leaves that name words. A paint is a path copy, as a break is. The chunk's colour node joins the stamp, which retires the break-and-recolour trap by construction. A node carries its own colour sum, so coarse means are exact and free. An edited world then saves as shape plus overlay plus its base (§9).
- **The open questions are yours** (§12): which sources first; whether the coarse inside replaces answer A; paint as its own op; how an edited world saves; and whether the page may be served cross-origin isolated, so the words can be shared memory instead of a copy per worker.

---

## 1. Where colour stands, and what it can't do

| source | what it is | stored | coarse lods | where |
|---|---|---|---|---|
| **named** | a formula of position, rebuilt from a descriptor on every thread | nothing | sampled, `meanDepth` 1, approximate | `colours.js` |
| **baked skin** | one word per skin voxel (every voxel that can show, before any edit), by rank | `ATTR`, six bits a channel | exact means from block sums | `baked-core.js`, glb-colour-log |
| **the one log** | the latest block over a voxel, or the latest drop solid in it, else the base | the op log, replayed into a table per worker | the base's walk, sampled | `log-core.js`'s `createOneTable` |

All three are good at what they were built for. None of them holds a colour for every voxel, and here is what that costs:

1. **A carved asset's inside.** A break into a baked knight shows voxels with no word. They take the mean of the smallest aligned cube around them that holds skin, up to 64³ (onelog-log §4). The pictures are flat squares that change at cube edges, never at anything in the knight. You chose to leave it (answer A) rather than pay "6.8× as many words". §3 shows the 6.8× is memory; the file is about 1.9×, at D = 8.
2. **An edited world can't be saved.** `fileExport` and `shelfAdd` are off while a world has edits (stream-viewer.html disables both when `edited`), because neither can hold the edits' colours. realtimecsg §11.8 step 9 planned "the op log as a new section"; it was never built.
3. **There's no paint.** A colour comes with a block. Recolouring without changing the shape isn't an op.
4. **Voxel-native sources have no way in.** Voxel art (MagicaVoxel's `.vox`), scans, and volumes come with a colour for every voxel, and nothing reads them.
5. **A slow named field can't be baked.** You said in colororgeneralfields §10 that "we can't escape having baked procedural worlds". A world whose field costs too much per job has nowhere to put its words but the skin, and a procedural world has no skin.
6. **An edited baked world would lose its exact means.** CLAUDE.md's colour rule: `editedField` wraps a field without its `mean`, so the job falls back to sampling points that have no word. Edits happen in the world tool today, where a baked child keeps its own field through `sceneField`, so this only bites once a baked file is edited as itself.

## 2. Where dense colour comes from

| source | kind | how many colours | changes after load? | today |
|---|---|---|---|---|
| a carved imported asset's inside | textured, smooth inward | the asset's | no (the asset is fixed; the carving is shape) | the climbed mean (answer A) |
| an edited world, saved | painted: one colour a block | the palette | it *is* the changes | not saved |
| a paint tool | painted | the palette | yes, every click | no tool |
| voxel art (`.vox`) | painted, per voxel | ≤ 255 a model | no | no loader |
| a baked procedural field | textured or smooth | many | no | named only |
| scans and volumes | textured | many | no | none |

Two observations shape the rest of the doc:

- **Two kinds.** *Textured* colour changes voxel to voxel: a mesh's texture, a scan. *Painted* colour is regions of one colour: blocks, voxel art, materials. A store good for one is poor for the other (§3).
- **Fixed and changing.** Most dense sources are fixed once loaded. Only edits and paint change. A fixed field may be read anywhere: stream-core §2c's stamp rule ("a word reads only inside its own chunk's box") exists because an edit elsewhere could otherwise change a word without changing the stamp. A field nothing can edit can't do that. So **the stamp rule binds what edits change, not a fixed baked field**. That frees the asset's inside from the 64³ climb limit (§7), and it doesn't loosen anything an edit touches.

## 3. The sketch: the knight with a colour for every voxel

The D = 8 knight (`worlds/scene/knight-d8.vdag`, six bits a channel, 4,207 colours). Its inside is filled with the **nearest skin voxel's word**: a flood from the skin through the shape, 6-connected, first come. That's onelog-plan §5's answer C. The fields:

- the skin as it is;
- the dense field;
- each again quantized to a 256-colour palette;
- a painted stand-in: the shape in 8 colours by aligned 16³ regions, as snapped blocks or voxel art would paint it.

Each is stored four ways:

- **words by rank**, today's ATTR: raw, and gzipped;
- **packed**, as memory could hold them: blocks of 64 words in rank order, each a palette of its distinct words and then ⌈log₂ k⌉ bits a word, with a 4-byte offset a block;
- **a colour DAG**: leaves are colours, and air is "don't care" (a node whose occupied voxels are one colour collapses to that colour, labels-log §2's masked rule), hash-consed as dag-core's nodes are. Raw is 8 four-byte references a node;
- **a lossy octree** (below the table).

| field | words | colours | words raw | gzip | packed | B a word, packed | DAG nodes | DAG raw | DAG gzip |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| skin | 229,788 | 4,207 | 898 KB | **261 KB** | 446 KB | 1.99 | 55,836 | 1,745 KB | 507 KB |
| skin, 256 colours | 229,788 | 256 | 898 KB | 206 KB | 366 KB | 1.63 | 52,436 | 1,639 KB | 432 KB |
| **dense**, nearest skin | 1,552,629 | 4,207 | 6,065 KB | **636 KB** | **1,482 KB** | **0.98** | 99,179 | 3,099 KB | 886 KB |
| dense, 256 colours | 1,552,629 | 256 | 6,065 KB | 558 KB | 1,355 KB | 0.89 | 94,723 | 2,960 KB | 788 KB |
| **dense, painted 16³ regions** | 1,552,629 | 8 | 6,065 KB | 8 KB | 174 KB | 0.12 | **120** | **4 KB** | **1 KB** |

DAG nodes by level, 1 up to 8: skin 39,617 / 12,199 / 3,082 / 731 / 164 / 34 / 8 / 1; dense 72,167 / 21,612 / 4,373 / 818 / 166 / 34 / 8 / 1; painted 0 / 0 / 0 / 0 / 78 / 33 / 8 / 1.

**A lossy octree**, not shared: a node whose voxels all lie within *t* of their mean (per channel, 8-bit units) becomes one leaf of the mean.

| t | skin leaves (of 229,788 voxels) | dense leaves (of 1,552,629) |
|---:|---:|---:|
| 0 | 204,905 | 1,203,514 |
| 4 (one 6-bit step) | 143,872 | 763,283 |
| 8 | 113,134 | 597,926 |
| 16 | 79,284 | 420,824 |

### Readings

1. **The 6.8× was memory, not the file.** The knight's file today is 368 KB: 50 KB of shape, 57 KB of skin graph and 262 KB of words (glb-colour-log §5). With a word for every voxel, the skin graph goes (the skin is the root, one byte), and the words gzip to 636 KB: **about 690 KB, 1.9× today's file**. The nearest fill pushes each skin colour inward, so the inside is long runs that gzip squeezes. In memory, though, raw words are 6.07 MB against 0.90 MB, the full 6.8×.

2. **Packed, the dense knight is 1.48 MB in memory, 0.98 bytes a voxel.** That's 1.65× today's raw skin words, and a read is still constant time: a block's offset, then its palette, then a few bits. The inside packs better than the skin (0.98 against 1.99 bytes a word), for the same reason it gzips well. Means still come from block sums, which as built add 0.375 bytes a word (three float64 every 64 words). Narrower sums would shrink that, but I haven't tried them.

3. **A colour DAG doesn't suit texture.** On textured colour it costs about the words again: 1.9× the skin's gzipped words, 1.4× the dense field's. Almost nothing repeats at the bottom: 71% of the skin's nodes and 73% of the dense field's are level-1 nodes, 2³ blocks of colours that occur once. A 256-colour palette barely changes that (99K → 95K nodes). The colours are few; their *arrangement* is what doesn't repeat.

4. **A colour DAG suits paint very well.** The painted knight is 120 nodes. Nothing exists below level 5, because every 16³ region of one colour collapses to a leaf whatever shape it holds (air doesn't care). The same field as words is 6 MB raw, 8 KB gzipped and 174 KB packed. *A caution:* aligned 16³ regions are the DAG's best case. Snapped blocks are aligned to their own size, so edits come close to it. Voxel art and free-form paint won't, and §10's X3 should measure one.

5. **Lossy merging doesn't rescue texture.** At t = 16, four 6-bit steps (a visible change), the dense field still needs 420K leaves, only 3.7× fewer than its voxels, and an unshared octree pays structure for each one. Drop it.

**How far this reaches:** one asset, D = 8 only (the tables are dense grids), and one inside rule. The D = 10 counts in §7 come from the DAG alone.

## 4. The file already holds dense words

A baked world's colour is `{ kind: 'baked', skin, words, bits }`, and its skin may be any subset of the shape, the shape itself included. That's how `mesh-vdag.mjs --hollow` writes a world: the skin *is* the root, and ATTR's skin payload is the single byte `01` (glb-colour-log §4).

So **"a word for every voxel" is a baked world whose skin is its own root**, and its words are a word per shape voxel in rank order. The format needs nothing new:

- vdag-core reads it today: the skin ⊆ shape check passes, the counts match, and the print walks the skin.
- baked-core serves it today: every voxel has a word, so the 64³ climb never runs. Coarse means are exact over all the voxels, not only the skin. That's a different coarse colour (§7 discusses which is right).
- A file written this way opens in every reader since ATTR.

What dense words need is a **bake** (mesh-vdag's fill, a voxel-art loader, a procedural sampler) and **memory** (§8). It's the cheapest way in for every *fixed* source in §2, at the depths where volume stays small.

## 5. Two stores, one contract

The job asks a colour field two questions, and a store only has to answer them:

- `field(x, y, z)`: a voxel's word;
- `field.mean(level, x, y, z, out)`: the exact mean under a cell (the hook glb-colour step 3 added to `cellAttr`).

### 5.1 Words by rank, for textured colour

What baked-core is, packed:

- **Memory:** blocks of 64 words with a palette each (§3: about 1 byte a word on the knight's dense field, 2 on its skin), plus block sums.
- **The read:** the same rank walk, then an unpack.
- **Coarse lods:** the block sums, as now.
- **Fits:** imported textures, scans, baked procedural fields. Anything fixed, with colour that varies voxel to voxel.

### 5.2 A colour DAG, for painted colour

This is **the label DAG you already chose** (multidag-attributes decision 2: a bit DAG for shape, and a DAG per field beside it in one store with typed leaves), with one choice made: **a label names a word.**

- **Leaves are indices into the world's table of words**, and a word is the word, version 2: RGB8 and a material byte (colororgeneralfields §10). So a label carries a colour and a material at once. Your answer to multidag-attributes question 4 ("one fact, two consumers") then holds for colour too.
- **Air is "don't care"** (masked, labels-log §2), so a region of one colour collapses whatever shape it holds.
- **Each node carries a summary under a sum** (multidag-attributes §6): its voxel count and its colour sums give the exact mean at any lod as a property of the node. It shares as the node does, and it costs no scan. A histogram of materials gives the exact plurality. Both are reductions the labels work already measured.
- **The read:** walk the colour DAG with the shape's path (baked-core's path memo carries over), and stop at the first leaf.
- **Fits:** paint, edits, voxel art, materials, procedural worlds coloured by region (the kit's parts, the caves' kinds).

| | words by rank | colour DAG |
|---|---|---|
| textured colour | **~1 B a voxel packed; gzips well** | about the words again (§3, reading 3) |
| painted colour | words for every voxel regardless | **a node per region boundary; 120 nodes for the painted knight** |
| a coarse mean | block sums, ≤ 126 words scanned | **the node's own sums, one read** |
| an edit | rewrites words, so ranks shift with the shape | **a path copy, ~D new nodes (§6)** |
| shared across places | never | where regions repeat |
| shape changes under it | ranks move: words belong to the shape *at bake* | unaffected: it's a field over space, masked by the shape |

The last row matters for edits. Words by rank are addressed through the shape they were baked against. That's why a baked skin keeps its *own* skin root, never the edited root. A colour DAG is addressed by position, so the shape can change under it freely.

## 6. Layers: what a stack does for edits

colororgeneralfields §2 already described a world as a stack: an overlay of edits, over baked items, over a named field. The one log is that overlay today, kept as an op list and rebuilt into a table in each worker. The proposal is to **keep the stack, and make the overlay a colour DAG**:

```
colour(v) = overlay DAG's leaf at v, unless it's INHERIT
          → else the base: baked words (skin, dense or coarse inside, §7), or the named field
```

`INHERIT` is one reserved label: "not painted here". An overlay with no paint is a single `INHERIT` leaf.

**Paint becomes an edit like a break.**

- Placing a coloured block writes its label into the overlay over the block's aligned cube: a path of interns, one leaf at the block's level, ~D − level new nodes, as the shape's place is (edit-log §5: 15–19 nodes a click).
- A paint op that changes no shape writes the overlay alone.
- Undo keeps (shape root, overlay root) pairs, as it keeps roots now.

**The stamp takes the chunk's overlay node.** A job's stamp is the seven shape nodes it reads (stream-core §2c); add the overlay's node at the chunk's cell. Then "same stamp, same bytes" covers colour exactly.

- **The break-and-recolour trap goes away.** Today it's handled by colour revisions (`createPaint`, realtimecsg §11.5): place red, break, place blue, and the shape's root id is what it was before, so colour has to dirty chunks by box. With an overlay, placing blue writes a new overlay node, so the stamp differs.
- **The flip installs a tuple.** "Every frame draws one root" becomes "one (shape, overlay) pair", which is multidag-attributes' E5. `frameChecker`'s `oneRoot` checks the pair.

**Drops can live in the same overlay.** The one log's rule is "latest wins" between blocks and drops, counted from op 0. If a drop writes a label meaning "placement *p*" over the child's voxels, the overlay's write order *is* the log's order, and `sceneField`'s owner search becomes a leaf read. That write is a `bakeScene` of the child's shape into a label DAG: the same cost as the shape bake, which a drop already pays once. **Not measured.** It is the part of this doc I'm least sure of.

**Coarse means across layers.**

- Inside the overlay, the means are exact: every node has its sums.
- Where a coarse cell is partly painted and partly `INHERIT`, the base's sum over the unpainted part isn't one rank range or one node. The cheap answer is the base's mean over the whole cell, weighted by the unpainted count. That's wrong only in partly painted coarse cells, and only by how far the paint sits from the cell's average.
- An exact answer exists: flatten (§9) when the world is saved.
- **(Recommended)** Take the approximation, and hold it to a dense oracle with a stated bound, as six bits were held (glb-colour-log §5).

**The old trap closes.** CLAUDE.md warns that `editedField` drops `mean`. A layered field has a `mean` by construction: the overlay's sums plus the base's mean. An edited baked world keeps exact colour where it's painted and the bake's means elsewhere.

**What stays:** the one log as the truth for undo and redo. The overlay is a better *index* than the per-worker table. It shares, it saves (§9), it gives coarse means, and it travels as nodes in the tail, as shape does, instead of as ops every worker replays. realtimecsg §11.5 said "the table is an index each worker builds from the log"; here the index is built once, on the main thread, and shipped.

## 7. An imported asset's inside

Onelog-plan §5 listed four rules for the inside; §3 now gives them costs. One more, E, comes out of the depth problem:

| rule | what a cut shows | D = 8 knight | D = 10 knight | changes |
|---|---|---|---|---|
| **A**, the climbed mean (today) | squares up to 64³ of a mean of mixed armour, dark | 0 more words | 0 more words | nothing |
| **B**, one chosen inside colour | one even colour | 1 word | 1 word | a field in DESC, a fallback |
| **C**, the nearest skin word, baked for every voxel | the armour carried inward | 1.55M words (6.8×); file ~1.9×; memory 1.48 MB packed | **93.8M words (25×)**; 375 MB a copy raw | the bake only (§4) |
| **D**, the nearest skin word, found when drawn | as C | 0 more words | 0 more words | a search of up to 17+ voxels a carved voxel, in every job |
| **E**, the nearest skin colour at a coarser grain | C in 2ᵏ squares that follow the armour | (k = 1) +208K words: 1.9× the skin | **(k = 2) +1.55M words: 1.42× the skin** | a second baked field over coarse cells |

E's counts are the occupied level-*k* cells of the shape, from the DAG (the sketch's last table):

| file | shape voxels | skin words | occupied cells, level 1 | level 2 | level 3 | level 4 |
|---|---:|---:|---:|---:|---:|---:|
| knight, D = 8 | 1,552,629 | 229,788 | 208,478 | 29,718 | 4,617 | 824 |
| knight, D = 10 | 93,816,274 | 3,718,850 | 11,960,677 | 1,552,545 | 208,474 | 29,727 |

**Why E scales.** Pick the grain so the inside is always *D = 8's inside*: level D − 8. Then the inside's words are about the D = 8 knight's 1.55M at any depth, while the skin grows 16× per two levels. At D = 10 that's 4³ squares; at D = 12, 16³. Those squares are coloured by the nearest armour, so a cut through a plate shows the plate. Today's squares are up to 64³, and their colour is a mean of everything in the cube. (The counts are an upper bound: a surface cell is counted, though the skin covers it.)

**How E fits baked-core.** It isn't a new kind of field. It's a better fallback:

- Where a voxel has a skin word, nothing changes: lod 0 and every coarse mean stay the skin's. glb-colour-plan argued that the skin's mean is "the right colour for a coarse cell of an asset", since it's the mean of what can show.
- Where a voxel has none (an inside voxel, the seam tail, a coarse cell the adaptive rule exposes), E's word replaces the climb. A fixed field may be read anywhere (§2), so the 64³ limit can go.
- The words are by rank over level-*k* cells. That needs a count of occupied level-*k* cells per node, a function of the node like `createCounts`. It's the sketch's `cells` memo.
- In the file it needs **a new section**, not a new word encoding in ATTR: today's reader refuses an encoding it doesn't know as "from a newer version", but skips a tag it doesn't know. An older reader then opens the file with the skin's words and climbs as today.

**(Recommended)** E for imported assets, with *k* = D − 8, and C (every voxel) offered as an import option for D ≤ 8, where it's cheap. It's your call whether A's "doesn't bother me that much" still holds once the cost is 1.4× and not 6.8×.

## 8. Memory, and getting words to the workers

Today each worker gets its own copy of the snapshot by structured clone, words included: 14 MB for the knight's skin at D = 10, 56 MB across four workers (glb-colour-log §7). Dense words (rule C) at D = 10 would be 375 MB a copy raw, 1.5 GB across four. Four levers:

1. **Pack** (§3): about 4× on the knight's dense field, ~2× on a skin. A read stays constant time. It's the cheapest, it's local to baked-core, and it helps every baked world. **(Recommended) first.**
2. **Share one copy** (`SharedArrayBuffer`). The page must be served cross-origin isolated (COOP and COEP headers). `serve.py` can send them. A static host that can't set headers can't, unless a service worker adds them. That's a hosting decision, so it's yours (§12).
3. **The job carries its words.** A chunk is an aligned cube, so its voxels are **one rank range**. The pool could slice that range and post it with the job, and workers would hold no words at all. A lod-0 chunk holds at most 262,144 voxels: at most 1 MB raw, ~256 KB packed. A coarse chunk's range is 8^lod times larger, so it would need a pyramid of means per lod in place of the words. That's a bigger change. Only worth it if 1 and 2 aren't enough.
4. **The colour DAG for paint** (§5.2) travels as nodes in the tail, like shape. That's already how edits reach workers, so overlay edits cost nothing new in memory.

## 9. Saving and loading

**An edited world, saved** (§1, item 2). Three ways:

| way | the file holds | size | keeps | loses |
|---|---|---|---|---|
| **the op log** (realtimecsg §11.8 step 9's plan) | the base world, plus the ops | small for few edits; grows with every op, undone ones too | undo and redo | load time (a replay), and every op forever |
| **layers** | the edited shape (NODE), the overlay (a new `COLR` section), and the base's colour as now (named descriptor or ATTR); drops as placements (SCNE, already next on the scene list) | the overlay's nodes: small for blocks (§3, painted) | a named base stays named; a drop stays a placement | undo |
| **flattened** | the edited shape, and one colour field: a colour DAG if it's painted, dense words if it's textured | the field's own size | it opens anywhere, as a plain baked world | the base's name; the layers |

**(Recommended)** layers as the default, since it's the smallest and keeps a named base named. Flattened is an export option ("bake everything"), which is also how a world becomes a library item. The op log as an optional extra section, if you want undo across a save.

**`COLR`, a new section.** A colour DAG goes on from NODE's level tables, as ATTR's skin does (`aside`), with typed leaves (label ids as varints) and the world's table of words, each at six bits a channel as ATTR's encoding 2. Readers skip what they don't know, so older readers open the shape. The reader validates it as outside input (CLAUDE.md): labels within the table, `INHERIT` only where the world has a base. The usual hand-written bytes, truncations, damage and golden hashes apply.

**Loading voxel art.** From memory, to be checked before anything leans on it: MagicaVoxel's `.vox` holds models up to 256³, each voxel a palette index (255 colours plus empty), and a scene graph of transforms, groups and shapes. A transform's rotation is a byte encoding a signed permutation matrix, which is one of dag-core's 48 elements. So:

- a model is shape plus a colour DAG (palette labels);
- a scene is `scene-core` placements, turn for turn.

A loader would be a Node script beside `mesh-vdag.mjs`, as import stays in Node (glb-colour-plan decision 4), writing `.vdag` files.

**Baking a procedural world.** Dense words where the field varies voxel to voxel (a smooth gamut gzips well: binaryoutput §6 measured 0.05–0.09 bytes a shown voxel on the terrain). A colour DAG where it's by region (the kit by part, the caves by kind). Only for worlds whose field is too slow to evaluate per job: the rest stay named, as you decided.

## 10. Experiments that would decide this

Each is a sketch over worlds and assets we already have, like this one.

| # | question | the sketch | decides |
|---|---|---|---|
| X1 | does E look right, and what does it cost? | E at k = D − 8 on the knight, the walker and the pack at D = 10: words, file bytes, and a carve through `carve-shots.mjs` beside today's climb | E over A (§7) |
| X2 | what does a paint session cost an overlay? | replay `mixedSelftest`-like sessions and `carve-shots`' carves into an overlay DAG: nodes per op, against the table; coarse-mean error in partly painted cells against a dense oracle | §6's overlay, and its approximation |
| X3 | voxel art | a freely licensed `.vox` set into shape plus colour DAG: nodes against words, and how it shares across models | the loader, and §3's caution on alignment |
| X4 | packing in a job | baked-core with packed blocks: job time at lods 0–4 on the three assets, beside today's | §8, lever 1 |
| X5 | the tuple flip | `stream-sim.mjs` with a (shape, overlay) pair: stamps, flips, frame invariants | multidag-attributes' E5, now with a reason to run |

## 11. A strawman order

To argue with:

| # | step | gate |
|---:|---|---|
| 1 | **Pack baked words** in memory (baked-core), the format unchanged | every word and mean `===` today's on the dense oracle; job time no worse than X4 says |
| 2 | **E: the inside at a coarser grain** (mesh-vdag's bake, baked-core's fallback, a new payload in the file) | the dense oracle at D = 8 with k = 0, 1, 2; old files still read; the carve pictures |
| 3 | **Typed leaves in dag-core** (decided for labels, not built), with a node's colour sums and material histogram | counts and sums against dense brute force, ids children first |
| 4 | **The overlay**: paint as an op in the one log; the overlay DAG written beside the shape; the stamp and the flip take the pair | stream-core's twin tests, break-and-recolour without `createPaint`; X5 first |
| 5 | **Save an edited world**: `COLR` + NODE + the base, layers by default, flatten as an option | `file.test.js`: an edited world reopened draws its frame byte for byte, raster and ray |
| 6 | **Loaders**: `.vox`, and a procedural bake | a model against a dense oracle; a baked kit draws the named kit's frame byte for byte at lod 0 |

Steps 1–2 are imported assets alone and change no other world. Steps 3–5 are the engine's colour story for edits. Step 6 is new content.

## 12. Questions for you

1. **Which dense source matters most to you first?** A carved asset's inside, saving edited worlds, a paint tool, voxel art, or baked procedural worlds? The order above guesses carving, then edits.

2. **The inside: E, C, or still A?** E costs 1.42× the skin's words at D = 10 and shows 4³ squares of the nearest armour. C costs about 1.9× the file at D = 8 and gets expensive past it. A is free and shows up to 64³ squares of a mean.

3. **Paint as its own op?** Recolouring without changing shape: a brush that paints the surface it hits, with the block sizes you have now.

4. **An edited world saves how?** Layers (small, a named base stays named), flattened (opens anywhere as a plain baked world), or the op log (keeps undo)? Or layers with the op log as an option?

   *Answered 2026-11-27 (open-questions.md §1): flattened, no undo across a save. Built: [save-edits-log.md](save-edits-log.md).*

5. **Cross-origin isolation?** Serving the page with COOP/COEP lets workers share one copy of the words. Is that fine for where you'll host it?

6. **Is "a label names a word" right?** It would make the material byte and the colour one table, so a painted region has one colour and one material. Or should colour and material be separate DAGs?

## How far to trust this

| | |
|---|---|
| **Exact, repeatable** | §3's words, node and leaf counts, and §7's cell counts (`node experiments/dense-colour-sketch.mjs`) |
| **Measured, zlib's** | the gzip sizes (level 9). The file's own gzip landed on the same 261–262 KB for the skin |
| **Arithmetic** | the dense file at ~690 KB (shape + words, headers left out); 375 MB a copy at D = 10; E's share at any depth |
| **One asset, one depth** | everything in §3: the D = 8 knight, nearest fill. A stylized asset (the pack) would pack and share differently |
| **Reasoned, not measured** | the overlay's costs per op, drops as overlay labels, the layered mean's error, the job slices of §8, `.vox`'s details |
| **Not built** | everything here. The sketch is the only new code |

## References

From memory, to be checked before anything leans on them:

- Dado, Kol, Bauszat, Thiery, Eisemann. *Geometry and Attribute Compression for Voxel Scenes.* Eurographics 2016. Attributes in an array addressed by a rank walk, as baked-core does.
- Dolonius, Sintorn, Kämpe, Assarsson. *Compressing Color Data for Voxelized Surface Geometry.* I3D 2017. Compressing that array by blocks: §3's packed column is a plain form of it.
- Careil, Billeter, Eisemann. *Interactively Modifying Compressed Sparse Voxel Representations (HashDAG).* Eurographics 2020. Editing a DAG and its colours in place.
- Molenaar, Eisemann. *Editing Compressed High-resolution Voxel Scenes with Attributes.* Eurographics 2023. Edits that keep attributes.
- The MagicaVoxel `.vox` format, as its author documents it on GitHub (`ephtracy/voxel-model`).
