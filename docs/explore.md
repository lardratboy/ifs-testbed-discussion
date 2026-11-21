# The vdag explorer: the DAG, its chunks and its colour in 3D

Asked for 2026-11-21: "a new visualization tool (./explore/) for visualizing the dag, chunks and color fields. I would like to draw the graphs in 3D and show lines showing how things reference. The user will select files or drag and drop them onto the tool."

Built: [explore/index.html](../explore/index.html), with [explore-core.js](../explore/explore-core.js) (pure, every number) and [explore-worker.js](../explore/explore-worker.js) (the file and the colour field). Serve the repo root (`npm run serve`) and open `/explore/`. Pick one or more `.vdag` files, or drop them anywhere on the page. Each file stays in a list down the panel; a click on one shows it, and × removes it. A file of several worlds gets a world menu.

![the D = 10 kit, its DAG above it](images/explore-kit.png)

## 1. The picture

One scene, one frame, y up:

- **the world** below: a cube of side 2 at the origin, drawn as its occupied cells at one lod (the surface ones: a cell is drawn if one of its six neighbours is air or outside). They're coloured by the world's colour field, as the stream viewer's words (`cellAttr` at meanDepth 1), or by place (gamut), by the cell's node, or by that node's places or refs;
- **the graph** above it: a layer a level, the root on top (level D) and level 0 (`FULL`, the solid voxel, one node) at the bottom. A node is a dot. A **reference** is a line from a parent down to a child it names, one line for each distinct (parent, child) pair, brighter when the parent names the child in several octants. Lines are added on, so where many references cross the picture whitens, and a node many parents share is one dot that many lines meet. That's hash-consing seen from the side;
- **links** between the two: from a picked node down to every place it occurs in the world, from a picked cell up through the nodes on its path to the root, from a picked chunk to the seven nodes its job reads.

Four layouts for the graph (the last two since §8's answers, [§9](#9-the-answers-built)):

- **over its first place** (the default): a node sits over its first place in the world (its x and z are the centre of the node's block there), so each layer is a map of where its nodes first occur, and the lines down from a node to its places are short where it stays local and long where it's reused far away. The caves' layers, coloured by the field at each node's first place, are maps of the terrain at each scale ([below](#the-caves)). In the kit the lowest levels pile into a corner: a part used everywhere first occurs near the origin, since that's where Morton order starts;
- **a grid a level**: a level's nodes on a square grid in Morton order of their first places, back and forth row by row so neighbours stay neighbours, every level the same width. The top levels are sparse and the bottom ones dense, and the references fan out between them;
- **classes**, over their first place or on a grid a level: the class graph, SSVDAG's, one dot an Oh class and each reference coloured by its pose ([§9.1](#91-the-class-graph-q2)).

![a level-4 node of the kit picked: its places boxed in the world, a line to each](images/explore-kit-places.png)

## 2. The words

The panel and the code use these the same way:

| word | what it is |
|---|---|
| **refs** | the parents' child slots that name a node. A parent naming it in two octants is two refs |
| **parents** | the distinct nodes that name it |
| **places** | how many times it occurs in the world: the paths from the root to it, Σ over its parents of their places, once a slot. Float64, so exact to 2⁵³: FULL's places are the world's voxels, and past D = 17 a solid world's are rounded, as `createCounts`' are |
| **first place** | the corner, in voxels, of the place that comes first in Morton order (octant x \| y << 1 \| z << 2, the order every walk in this code goes in) |
| **cells a node** | a level's cells over its nodes: how much the level shares. 1 means no node occurs twice |
| **chunk copies** | the chunks holding the same node at a chunk lod: its places, when the chunk level is lod + 6 |

A node's first place is the least, in Morton order, over its parents' first places plus the slot's offset. That's right because a parent's places are disjoint aligned blocks of one size, and an offset inside such a block keeps their Morton order. The test holds it to a walk that simply meets every place in order.

## 3. Picking

A click (a press and release within 4 pixels) picks the nearest dot within 9 pixels (in the class graph, its class). If no dot is that close, it picks the first cell the ray meets at the shown lod (Amanatides and Woo's walk through the DAG, `rayCell`), or in a pyramid layer, whichever is nearer. Holding Ctrl shows what a click there would pick in a tooltip ([§9.3](#93-the-tooltip-q5)). A drag is the camera, camera-core's, as in the stream viewer and export/. Esc lets go, and F frames the scene again.

- **A node**: it turns white, its parents and children grow, and every reference that leads to it or from it lights up: white for its own, half-lit for the rest of what reaches it and what it reaches. Everything else dims. The world gets a box at each of its places, the first 4,096 in Morton order, each with a line from its dot. The panel lists its level, voxels, places, refs and parents, first place and Oh class, its children with the octants that name them, and its parents, each a button that picks that node. It also shows **its colour at its first 32 places** as swatches: a named colour field is a function of place, not of the node, so one node can be many colours. The kit's parts show it best, since each part is the gamut in its own frame.
- **A cell**: a white box, and the nodes on its path from the root, joined by a white line that runs down to the cell. The panel lists the path, each node a button.
- **A chunk**, when the chunk boxes are shown: the chunk holding the picked cell at the chunk lod. Its box is white, and its six neighbours' boxes are drawn in their nodes' colours, each with a line to its node in the graph. Those seven nodes are the stamp, stream-core's `stampOf`: what its job reads, and so what decides whether a cached result is still right. **Run its job** runs `expandChunk` with seams and the world's colour, under the rule the menu picks (shadow, any, adaptive). The world's cubes in that chunk then give way to the job's records, each cube showing only the faces its mask shows. The panel gives the records, faces, seam tail, kept and buried cells, bytes and time.

![a cell's path to the root, and its chunk's stamp](images/explore-kit-path.png)

## 4. Chunks and colour

**Chunks** (show → chunks): every occupied chunk at the chunk lod is a box in its node's colour. With **copies** on, a line runs from each chunk to the first chunk holding the same node. The D = 10 kit at chunk lod 1 has 320 chunks of 144 nodes.

![the kit's chunks at lod 1, a line from each copy to its first](images/explore-kit-chunks.png)

**Morton order** (show → Morton order): one line through every occupied cell at the shown lod, in the order the walk meets them, its hue running along it. It's drawn through the cubes. It's the order of a chunk's records, and of a baked world's words when the lod is 0 and the cells are its skin.

![the kit at lod 6 with its Morton order](images/explore-kit-order.png)

**Colour** shows up in three places: the world's cubes (its field, the viewer's six-bit words), the graph's dots (colour by → the field at each node's first place, `cellMean` at meanDepth 1, eight bits, asked of the worker for the levels shown) and a picked node's swatches. A file's colour status is in the facts at the top: named and checked against the file's print, changed, unknown, baked (with its bits) or none.

<a id="the-caves"></a>
![the D = 10 caves, nodes coloured by the field at their first place](images/explore-caves.png)

## 5. How big a world

The graph draws at most **250,000 nodes and 1.5 million references** to start with. Below that, the lowest levels are left out: they hold the most nodes, and the levels' table shows the cut. The slider and a click on a level's row go as low as four times that. The world's cells come from a walk of at most 4 million cells and a surface bitset of at most 512³; the lod menu lists the lods that fit, and starts at the finest of at most a million cells. Chunks stop at 32,768 a lod. Oh classes are worked out up to a million nodes (`createClasses` costs about 3 s a million).

Opening times in headless Chrome on the M2 Max (read, analyse, first cells coloured):

| file | nodes | references drawn | open | analysis |
|---|---:|---:|---:|---:|
| kit, D = 10 | 3,093 | 14,492 | 0.26 s | 19 ms |
| knight, D = 8 (baked) | 10,726 | 39,508 | 0.26 s | 107 ms |
| caves, D = 10 | 83,693 | 353,118 | 0.76 s | 396 ms |
| scatter, D = 10 | 113,005 | 532,159 | 0.83 s | 555 ms |
| lattice r 5, 128³, D = 10 | 3,005,680 | 200,727 (levels 4–10) | 3.0 s | 969 ms, no classes |

## 6. The code

- `explore-core.js` (pure; imports dag-core, chunk-core's `nodeAt`, stream-core's `stampOf`): `analyse` (one sweep down the ids for places, refs, parents and first places, one up for voxels, then each level sorted by first place), `graphRange`, `layoutOf`, `edgesOf`, `relativesOf`, `placesOf`, `pathTo`, `cellsAt`, `viewLod`, `rayCell`, `chunksAt`, `stampWith`, and the picture's colours (`identity`, `heat`). Ids are children-first, so every pass is one sweep with no stack, as dag-core's census is.
- `explore-worker.js`: reads the file (`readVdag` with colours.js), runs `analyse` and sends the keys and the analysis. It stays alive for the world's life to answer what needs the field: the cells' words, the graph's colours, a node's colours at its places, a chunk's job. Every reply carries its request's number, so the page drops stale ones. A new file or world is a new worker.
- `index.html`: lays out, draws and picks. A node's place, colour and flags (picked, parent, child, ancestor, descendant) live in three textures indexed by id, so a reference is two ids (8 bytes), a dot is one, and a change of layout or of selection uploads a texture. Five programs: dots, references (an instanced line, which reads both ends' flags to decide how lit it is), cubes (36 vertices an instance, a face dropped where a record's mask says), boxes, and lines.

## 7. Tests

- `test/explore-core.test.js` (~16 s): every number against oracles that share nothing with the sweeps. A walk of every path in octant order gives places, first places (where it first meets a node), the cells at each level and the reached nodes. Scanning the reached nodes' children gives refs, parents and the distinct pairs. `createCounts` gives voxels, and a BigInt key with the bits interleaved by hand gives Morton order. A dense grid gives the cells and their surface, and the slab test against every occupied cell gives a ray's first cell. `chunkNode` gives the chunks and the stamp, and reachability over the walk's edges gives the relatives. The worlds are random blobs at D = 5 to 7, a world of one tile repeated (shared to the hilt, with a tile that names one child in several octants) and the D = 8 kit. Then **27 mutants** of explore-core.js's text, each caught.
- `test/browser/explore.test.js` (~5 s, plus 24 mutants ~90 s): the page by its real controls. Two files are picked at once, a third is dropped, and then the file list, the world menu, a level's row, real clicks on a dot and on a cell, the panel's buttons, the job button and its rule, Esc, and a reload are all exercised. Every number is held to explore-core in Node for the same file read by `readVdag`: a picked cell is the cell `rayCell` gives for the ray the page's camera makes at the pixel clicked, a job is `expandChunk`'s counts and words, and colours are `cellMean`'s. Then **12 mutants of the page's wiring** (`EXPLORE_MUTANTS`), each caught.
- `node test/browser/explore-shots.mjs [outdir]` (~30 s) builds the D = 10 kit and caves with their cores and writes this note's pictures (§9's too).

## 8. Questions

Decisions made without asking, open for answers:

1. **The default layout.** "Over its first place" ties the graph to the world, but in a world built from reused parts (the kit) the lowest levels crowd into one corner. "A grid a level" spreads them. Which should open?

[BPT: I am fine with the current default layout ]

2. **A graph of classes.** The Oh classes are only a colour today. Should there be a third layout where the 48 turned copies of a node are one dot (SSVDAG's graph), with each reference labelled by its pose? That's the graph the hashcons experiment measured.

[BPT: yes I would like to have the thrid layout with the Oh 48 shown ]

3. **EMPTY and FULL.** EMPTY isn't drawn, and FULL is one dot at level 0, whose references (every level-1 node's) are drawn only when level 0 is in range. Should the empty slots show, say as short stubs, so a node's eight octants can be read off its dot?

[BPT: EMPTY/FULL doesn't need to be shown at this time ]

4. **The colour pyramid.** The graph shows a node's colour at its first place. Should there be a view of the field's means level by level, the cells at each lod in their mean colour stacked like the graph, to show what a coarse lod draws?

[BPT: yes ]

5. **Hover.** Nothing happens on hover; only a click picks. A tooltip with a node's numbers under the pointer would make the graph faster to read, at the cost of a pick every pointer move (about 10 ms over 250,000 dots).

[BPT: maybe if the CTRL key is held down it does this tooltip ]

6. **From the stream viewer.** Should the stream viewer have "explore this world", handing its world to explore/ the way the shelf hands files around? Today a world gets here as a file (file → export, then open it).

[BPT: For now I'm fine with the tools not being connected ]


## 9. The answers, built

Answered 2026-11-21: Q1 keep the default layout, Q3 no EMPTY stubs, Q6 the tools stay unconnected. Built: Q2, Q4 and Q5.

### 9.1 The class graph (Q2)

"Yes I would like to have the third layout with the Oh 48 shown." The layout menu has two more entries, **classes over their first place** and **classes on a grid a level**: one dot an Oh class, which is a node and its 48 turned and mirrored copies, SSVDAG's labelled DAG, the graph the hashcons experiment measured.

- **The labels.** `createClasses` gives each node a class and a pose (`n = pose · rep`). A class's node in the labelled DAG is its representative's eight children, each as (child class, pose), where the pose turns the child class's representative into the child. `analyse` reads that off a class's first member m, with t its pose: rep = t⁻¹·m, so the rep's child at octant t⁻¹(o) is t⁻¹·pose(c)·rep(class of c), c being m's child at o. That pose is only defined up to the child rep's stabilizer (a symmetric child is the same subtree under several poses), so it's taken as **the least element of its coset**, `createClasses`' new `normPose` (dag-core.js, a read of the table it already kept). With that, the label is the same whichever member it was read from, and it's what an SSVDAG edge would carry. The test holds every label to the store's own `transform`: the label turns the child class's rep into the rep's actual child, and no smaller pose does.
- **The dot** is the class's first member's (the one whose first place is the class's), so the textures stay indexed by node id and the layouts are the node layouts over those ids alone (`layoutOf`'s `only`).
- **A reference** is a distinct (parent class, child class, pose), coloured by the pose (`poseColour`: the identity white, the others a hue each, mirrors darker). Two octants naming one class in two poses are two lines.
- **The 48** are a table in the panel while a class layout is on: a row a permutation of the axes, a column a sign pattern (which of the turned frame's axes are negated), each pose's colour and number, faded where no slot carries it; hover one for where it sends (x, y, z) and whether it's a rotation or a mirror. A picked class outlines the poses it uses (its children's labels, its copies' poses). Below the table: how many of the 48 label the graph, and how many slots are the identity.
- **A picked class** lists its level, its stabilizer (so how many distinct copies the class has, 48 over it), its places (all its members'), its refs and parent classes, **its copies in this world**, each node with its pose of the rep, and its children in the rep's frame, octant → class and pose, each class a button. The world gets a box at every copy's places, coloured by that copy's pose, so the turned copies of a part read apart.
- Colour by → **turned copies** colours a dot by its class's members here (either graph), and refs, parents and places are the class's in the class graph.
- Classes stop at a million nodes, as before; past that the class layouts say so and the node graph stays.

On the D = 10 kit from level 3 up, 900 nodes are 169 classes and their 2,206 references are 602. All 48 poses label some slot of the kit's class graph: 1,462 slots, 429 of them the identity.

![the D = 10 kit's class graph from level 3, references coloured by pose](images/explore-kit-classes.png)

![the 48 poses in the panel](images/explore-kit-poses.png)

A level-4 class with six copies in the kit (stabilizer 8, so six distinct copies of 48 / 8), its 2,101 places boxed in its copies' poses, with the Ctrl tooltip over its dot:

![a class's copies, boxed by pose, and the tooltip](images/explore-kit-tip.png)

`explore-core.js`: `classGraph(A)` (reps, members, places, refs, parents, references a level, slots by pose), `classEdgesOf`, `classRelativesOf`, `classPlacesOf`, `poseName`, `poseDet`, `poseColour`; `analyse` adds `pose`, `stab`, `ckids` and `cpose` per class.

### 9.2 The colour pyramid (Q4)

"Yes." Show → **colour pyramid**: the world at each lod of the graph's levels, its surface cells in the world's colour (the field's words at meanDepth 1, what the viewer draws for a coarse cell), each lod **squashed into a slab under its level's layer of dots** (`layerOf`: the slab's top a little under the dots, its bottom over the layer below's, and over the world). So a level-k node sits over lod k's cells, and seen from above each slab is the colour a lod draws; from the side, the stack shows the colour coarsening. The lods are the graph's range less any over a million cells or 512 across (`pyramidLods`), asked of the worker a lod at a time; a click on a level's row (a new range) asks again. The world colour menu colours it too (gamut, the cell's node, its places or refs).

On the D = 10 caves the pyramid is lods 3 to 10 (lods 0 to 2 are over a million cells or 512 across), 86,828 cubes; the snow, grass and water thin out up the stack until the root's one cell is the world's mean:

![the D = 10 caves' colour pyramid under the graph's dots](images/explore-caves-pyramid.png)

![the pyramid alone](images/explore-caves-pyramid-alone.png)

A click picks a pyramid cell as it picks a world cell: the ray is unsquashed into each layer (a layer is an affine map of the world in y, so the same t), and the nearest of the layers' and the world's first cells wins. The box is drawn squashed, with the path down from the root's dot. Chunks are the world's only.

### 9.3 The tooltip (Q5)

"Maybe if the CTRL key is held down it does this tooltip." Holding Ctrl over the view shows what a click there would pick (`pickAt`, once a frame at most): a node's level, voxels, places, refs and parents, and its class and pose; a class's copies, stabilizer, places and refs; a cell's place, lod (and whether it's in the pyramid), node and its colour word, found by a binary search of the surface list in Morton order (`cellIndex`; a cell inside is said to be). Ctrl pressed over a still pointer shows it; Ctrl let go, or a move without it, hides it.

### 9.4 Tests

- `test/explore-core.test.js`: the class graph's oracle, in a store the keys are imported into. Every member turned back by the inverse of its pose is one node, the representative, and each of the rep's children is the label's turn of the child class's rep, with no smaller pose doing it. Then the rest by brute force over the labels: reps, members, places, refs, parents, references by range, the layouts of the reps alone, relatives by reachability, a class's places member by member. The 48 names once each, handedness by the permutation's parity and the minus signs; the pyramid's lods against a filter at three budgets and its layers' places against the dots; `cellIndex` for every surface cell, no buried or outside one. Then **42 mutants** (15 new).
- `test/browser/explore.test.js`: the class layout on the sphere (dots, references and their poses against `classGraph` and `classEdgesOf`, the 48 shown), the root's class by a real click, down by the class buttons to a class of several copies (its copies, places, who, relatives), the tooltip by a real Ctrl and pointer over a class and over a pyramid cell (its word `cellAttr`'s), the pyramid from level 2 by a row click (`pyramidLods`, every layer's surface cells drawn) and a real click on a cell of its second layer (the nearest of every layer's and the world's `rayCell` for the page's own rays). Then **24 mutants** of the page's wiring (12 new).
