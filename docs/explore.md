# The vdag explorer: the DAG, its chunks and its colour in 3D

Asked for 2026-11-21: "a new visualization tool (./explore/) for visualizing the dag, chunks and color fields. I would like to draw the graphs in 3D and show lines showing how things reference. The user will select files or drag and drop them onto the tool."

Built: [explore/index.html](../explore/index.html), with [explore-core.js](../explore/explore-core.js) (pure, every number) and [explore-worker.js](../explore/explore-worker.js) (the file and the colour field). Serve the repo root (`npm run serve`) and open `/explore/`. Pick one or more `.vdag` files, or drop them anywhere on the page. Each file stays in a list down the panel; a click on one shows it, and × removes it. A file of several worlds gets a world menu.

![the D = 10 kit, its DAG above it](images/explore-kit.png)

## 1. The picture

One scene, one frame, y up:

- **the world** below: a cube of side 2 at the origin, drawn as its occupied cells at one lod (the surface ones: a cell is drawn if one of its six neighbours is air or outside). They're coloured by the world's colour field, as the stream viewer's words (`cellAttr` at meanDepth 1), or by place (gamut), by the cell's node, or by that node's places or refs;
- **the graph** above it: a layer a level, the root on top (level D) and level 0 (`FULL`, the solid voxel, one node) at the bottom. A node is a dot. A **reference** is a line from a parent down to a child it names, one line for each distinct (parent, child) pair, brighter when the parent names the child in several octants. Lines are added on, so where many references cross the picture whitens, and a node many parents share is one dot that many lines meet. That's hash-consing seen from the side;
- **links** between the two: from a picked node down to every place it occurs in the world, from a picked cell up through the nodes on its path to the root, from a picked chunk to the seven nodes its job reads.

Two layouts for the graph:

- **over its first place** (the default): a node sits over its first place in the world (its x and z are the centre of the node's block there), so each layer is a map of where its nodes first occur, and the lines down from a node to its places are short where it stays local and long where it's reused far away. The caves' layers, coloured by the field at each node's first place, are maps of the terrain at each scale ([below](#the-caves)). In the kit the lowest levels pile into a corner: a part used everywhere first occurs near the origin, since that's where Morton order starts;
- **a grid a level**: a level's nodes on a square grid in Morton order of their first places, back and forth row by row so neighbours stay neighbours, every level the same width. The top levels are sparse and the bottom ones dense, and the references fan out between them.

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

A click (a press and release within 4 pixels) picks the nearest dot within 9 pixels. If no dot is that close, it picks the first cell the ray meets at the shown lod (Amanatides and Woo's walk through the DAG, `rayCell`). A drag is the camera, camera-core's, as in the stream viewer and export/. Esc lets go, and F frames the scene again.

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

- `test/explore-core.test.js` (~13 s): every number against oracles that share nothing with the sweeps. A walk of every path in octant order gives places, first places (where it first meets a node), the cells at each level and the reached nodes. Scanning the reached nodes' children gives refs, parents and the distinct pairs. `createCounts` gives voxels, and a BigInt key with the bits interleaved by hand gives Morton order. A dense grid gives the cells and their surface, and the slab test against every occupied cell gives a ray's first cell. `chunkNode` gives the chunks and the stamp, and reachability over the walk's edges gives the relatives. The worlds are random blobs at D = 5 to 7, a world of one tile repeated (shared to the hilt, with a tile that names one child in several octants) and the D = 8 kit. Then **27 mutants** of explore-core.js's text, each caught.
- `test/browser/explore.test.js` (~3 s, plus 12 mutants ~55 s): the page by its real controls. Two files are picked at once, a third is dropped, and then the file list, the world menu, a level's row, real clicks on a dot and on a cell, the panel's buttons, the job button and its rule, Esc, and a reload are all exercised. Every number is held to explore-core in Node for the same file read by `readVdag`: a picked cell is the cell `rayCell` gives for the ray the page's camera makes at the pixel clicked, a job is `expandChunk`'s counts and words, and colours are `cellMean`'s. Then **12 mutants of the page's wiring** (`EXPLORE_MUTANTS`), each caught.
- `node test/browser/explore-shots.mjs [outdir]` (~15 s) builds the D = 10 kit and caves with their cores and writes this note's pictures.

## 8. Questions

Decisions made without asking, open for answers:

1. **The default layout.** "Over its first place" ties the graph to the world, but in a world built from reused parts (the kit) the lowest levels crowd into one corner. "A grid a level" spreads them. Which should open?
2. **A graph of classes.** The Oh classes are only a colour today. Should there be a third layout where the 48 turned copies of a node are one dot (SSVDAG's graph), with each reference labelled by its pose? That's the graph the hashcons experiment measured.
3. **EMPTY and FULL.** EMPTY isn't drawn, and FULL is one dot at level 0, whose references (every level-1 node's) are drawn only when level 0 is in range. Should the empty slots show, say as short stubs, so a node's eight octants can be read off its dot?
4. **The colour pyramid.** The graph shows a node's colour at its first place. Should there be a view of the field's means level by level, the cells at each lod in their mean colour stacked like the graph, to show what a coarse lod draws?
5. **Hover.** Nothing happens on hover; only a click picks. A tooltip with a node's numbers under the pointer would make the graph faster to read, at the cost of a pick every pointer move (about 10 ms over 250,000 dots).
6. **From the stream viewer.** Should the stream viewer have "explore this world", handing its world to explore/ the way the shelf hands files around? Today a world gets here as a file (file → export, then open it).
