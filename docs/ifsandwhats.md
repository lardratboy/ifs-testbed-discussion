# IFS and what's next: from tower contact sheet to streaming voxels

*A discussion starter. It covers what `sol-v3-tower-contact-sheet.html` already is, what it is close to becoming, and the decisions we need to make before turning it into a streaming voxel engine that works like a virtual texture.*

> **Revision 2:** I added **§8, What block-showroom brings**, after reading `../block-showroom`. It changes the recommendation in §5.6 (raster first) and the path in §6. §1–§7 are otherwise as they were.
>
> **Revision 3:** I added **§9, What stratum-showroom brings**. Its centrepiece is the tiled-2D layout as the page format, which makes this a virtual *texture* system in the literal sense. §9 also covers WebGPU ingest as a voxel source and the through-zoom camera.
>
> **Revision 4:** I added **§10, Radix: should the engine go octal?** (recommendation: yes for the engine, keeping base 3 for content) and **§11, Where the questions stand**, a running answer for every open question so far. Where §10 changes a number in an earlier section, §10.4 lists the substitution rather than rewriting that section.
>
> **Revision 5:** **Decided: binary throughout** ("I'm not tied to the 3³ bimoblock system: a dense, organized grid of 2×2×2s"). §10.4 is rewritten. Base 3 is no longer kept for content, and the testbed itself ports to binary without losing any of its axes. §11 is updated to match.
>
> **Revision 6:** **Step 1 is done.** The radix-4 port is `sol-v4-tower-contact-sheet.html`, with Morton digits and all six axes. `classifyCPU` is held in lockstep by GPU probes plus independent CPU invariants (`npm test`, `npm run test:browser`). The notes are in `docs/`, starting at `docs/README.md`. `sol-v3-tower-contact-sheet.html` is unchanged, so every line number cited below still points at base 3. Two things found on the way change numbers quoted here:
> - v3's tracer stalls rays at L=6–7 (`docs/tracer-cell-carry.md`);
> - at 4³, Td splits every shell into 120 chiral pairs, not 8 (`docs/radix4-axes.md`).
>
> §11 Q18 is updated; nothing else is rewritten.
>
> **Revision 7:** **Step 3 has started** (§8.5): `chunk-core.js` expands a 64³ chunk of the DAG at any lod into 4-byte records (18-bit Morton cell, 6-bit face mask, 6-bit Oh pose of the 8³ brick), and `chunk-viewer.html` draws them as instanced cubes in raw WebGL2, decoding the centre in the vertex shader. block-showroom's `expandInstances` gives byte-identical meshes from its own record and from ours. The notes are in `docs/expand-*.md`. Q16 is decided (8³, crisp attributes); §11 is updated.
>
> **Revision 8:** **Step 3b: which coarse cells to draw (Q6).** dag-core carries a voxel count per node, and `expandChunk` takes a `lodRule`. Five rules were measured over 218 worlds. *any*, *majority*, a volume-preserving rule and `siteTier`'s opacity target each fail on some class of content. A fifth, *adaptive*, estimates the content's correlation per 8³ brick and holds coverage within 3% (medians) everywhere except 1-voxel sheets and lattice dust, where correlation depends on direction. The notes are in `docs/coverage-*.md`. §11 Q6 is updated.
>
> **Revision 9:** **Step 4 is done: the chunk virtualiser** (§8.5). `stream-core.js` cuts the chunk octree by distance (the §8.4 clipmap, as a partition), covers each region with the finest complete set of resident chunks while replacements arrive, and runs block-showroom's pool, budgets and LRU, keyed by (chunk, lod). `stream-viewer.html` flies through 65,536³ testbed rows and 4,096³ shapes on module workers. Lod transitions draw a seam tail, so they can't crack. §6 phase 3's tiny-cache test passes: no holes, graceful degradation, recovery. A view costs 0.3–15M cubes and 1–100 MB; near a surface the workers, not the bookkeeping, set the speed limit; dense porous rows are the ray path's case. The notes are in `docs/stream-*.md`. §11 Q2, Q9 and Q12 are updated.
>
> **Revision 10:** **Step 5 is done: the ray path** (§8.5). Chunks at lod ≥ `rayLod` stream as pages (an 8³ grid of brick slots plus 8³ occupancy bricks) on the same streamer and workers. Bricks are deduplicated by DAG node in a GPU atlas, so a 65,536³ row's view needs 26–44 distinct bricks. One full-screen pass marches the cover with sol-v4's skip march and composites with the raster by depth. A view costs 0.5–2.7 MB as pages, against up to 103 MB as records. The GPU classifier matches its CPU twin exactly, the tracer has no bad rays, and raster and ray draw the same voxels up to sub-pixel grazes. The notes are in `docs/ray-*.md`. §11 Q2 and Q9 are updated.
>
> **Revision 11:** **Q13 is decided: one 32-bit attribute word per voxel**, 18 bits of RGB (6:6:6) and 14 bits reserved. At 4 B every attribute figure here grows 4× (§5.7's 48 MB becomes 192 MB), and attributes now outweigh occupancy everywhere. The bit layout (colour in the high 6 bits of each RGBA8 colour byte) and storing only shown voxels are decided too; coarse colours are proposed as the mean of the children (`docs/attributes-q13.md`). §11 Q13 and Q14 are updated.
>
> **Revision 12:** **Step 6 is done: attributes** (§8.5). Every world names a colour field, and every shown voxel carries Q13's word on both paths: one word per raster record, and per ray page a run per brick (a shown mask, then the words) in a global heap. A coarse cell's word is the count-weighted mean of its children, descending one level and sampling below; that keeps every word within one 6-bit step of the exact mean at lods 1–3, except on the gyroid. Colour costs a job 6–200%. Words double raster bytes, and on the ray path they outweigh the occupancy pages 2–100×, so tracing the densest porous row now saves 1.7× of memory, not 86×. GPU and CPU agree exactly on every word, and so do raster and ray on the same cell. The notes are in `docs/attrs-*.md`. §11 Q13 is updated.
>
> **Revision 13:** **The ray fix** (follows your 2026-11-01 benches). Each ray now stops at the raster's depth: the raster draws offscreen into a depth texture, and the ray pass reads it as `tMax`, so a pixel the raster covers no longer marches its whole ray (the fixed full-screen cost that kept every hybrid slower than raster only). And the streamer picks **raster or ray per chunk, by density**: records per pixel of the chunk's footprint on screen, above 0.2 traced, with hysteresis, since your benches showed density decides (seed row: raster 4× faster; graph row: ray ~100× faster), not lod. A chunk switches kind without a blank frame. The canvas loses MSAA. The notes are in `docs/ray-depth-*.md`. §11 Q9 is updated.
>
> **Revision 14:** **The path by occupancy** (ray-depth-findings question 3). The density threshold now falls with how full a chunk is, since a ray stops sooner in a full chunk: 0.26 cubes a footprint pixel for an empty chunk, 0.015 for a full one, fitted to the three real-GPU benches (a ray costs 0.90 ns a footprint pixel through dust and 0.05 through a full chunk; a cube 3.4 ns). The count leaves out the seam tail, which raster draws only at an open side. The graph row is now fully traced. The terrain's full surface chunks would be traced too, which pays only once the ray pass covers just the traced chunks (question 2). The notes are in `docs/path-occupancy.md`. §11 Q9 is updated.
>
> **Revision 15 (2026-11-26):** **§11 is brought up to date and retired as the ledger.** Open questions are kept in [open-questions.md](open-questions.md) now. Five rows had come to say the opposite of what's built: Q1 and Q15 (everything is WebGL2), Q4 (editing is built), Q7 (the half-space is a source in the testbed rows; as a modifier it was measured and not built) and Q9 (the viewer is raster only by default since 2026-11-09). Q3, Q6 and Q11 are updated too. Q1, Q4 and Q9 close with what they used to say; Q9's measurements stay in Revisions 9–14. Nothing else is rewritten, and the line numbers into sol-v3 are untouched.

---

## 1. The short version

The contact sheet looks like a fractal toy, but it is already most of a **sparse-voxel-DAG ray caster**. The difference is that its DAG is tiny, generated from a formula, and always fully resident:

| What the testbed calls it | What it is in general voxel-engine terms |
|---|---|
| base-27 digit address `d_0 d_1 … d_L` | path through a 27-ary tree (a "27-tree"; an octree is the 8-ary version) |
| per-level rule `uRules[l]` | a DAG with **one node per level**: every node at level *l* is the same node |
| graph-directed system (`uGraphKeep` / `uGraphNext`) | a DAG with **N nodes per level and cycles**. "State" and "node pointer" are the same thing here |
| `compileGraphBricks` + `uBrickNext` | a **node pool**: each 9³ brick holds occupancy bits plus 4-bit child pointers into the pool |
| `uSolidTail` | a per-node "fully solid below here" flag |
| `classify()` returning the extent of the empty subcube | hierarchical empty-space skipping, as in every SVO/SVDAG tracer |
| depth mode `twist g48` / `transformRule` | edges labelled with a **symmetry transform**, as in SSVDAG (Villanueva et al. 2016) but with all 48 elements of Oh instead of 8 mirrors |
| half-space residual recursion, clamped to ±(U+1) | a **finite-state automaton** that rasterizes a plane into the tree exactly, at any depth |
| `classifyCPU` | a reference oracle for correctness testing |

The claim behind the table: **a graph-directed IFS and a sparse voxel DAG are the same data structure.** If you hash-cons (deduplicate) a voxel tree you get the minimal DAG for it. That minimal DAG is the smallest automaton over the digit alphabet that accepts exactly those voxels. The IFS rows are the special case where that automaton happens to be tiny and to contain cycles, which is why the detail never runs out.

The proposal follows from that:

> **Generalize the node pool, and make residency partial.**
> Every geometry source (IFS, SDF, mesh, scan, noise, hand-edited) becomes something that *produces nodes and bricks on request*. The renderer stops caring where nodes come from. It only walks a pool, and it reports which parts of the pool it wanted but couldn't find.

That is a virtual texture applied to a volume. The rest of this document works through what that means.

---

## 2. What the current code does well (and we should keep)

**Address arithmetic in base 3.** Each level is a 3×3×3 split, and a 27-bit child mask fits in a `uint32` with **5 bits left over for flags** (resident / solid / procedural / transform-present / leaf). A 64-tree (4³) needs a `uint64` mask and an octree wastes the word. This is a real engineering advantage of base 3, beyond the bimoblock identity.

**The 9³ brick as the unit of work.** `compileRuleBrick` already flattens two levels into a 729-bit brick (23 words, 92 bytes). The coarse 27-bit parent mask is used to decide "skip 3 or skip 1" when a brick rejects a cell (`classifyBricks`, lines 112–142). So each brick already carries a two-level occupancy hierarchy. **T(2), the bimoblock, is exactly one brick.** That makes the bimoblock a natural page size for the virtual system.

**Stateless restart traversal.** `traceTower` re-classifies from the root at every step, and the result names the coarsest empty ancestor, which gives a big skip. This is simple, and robust in a way stack-based traversals often aren't. It costs O(L) fetches per step. That's fine at L ≤ 8 with uniforms, but it will hurt once nodes live in memory reached through dependent texture fetches (see §5.3).

**Solid-interior skipping (`solidExtent`).** This is the same idea as "this subtree is full, stop descending". Real scan and mesh data has a lot of this.

**The convexity shortcut** (lines 312–332). When an analytic bound rejected the cell, it jumps to that bound's plane, offset by the conservative half-cell. In general terms: *let any source supply an analytic distance bound, and the tracer can use it to skip.* This is the hook through which SDF sources get sphere-tracing speedups inside the voxel tracer.

**The CPU mirror (`classifyCPU`) and the contact sheet.** In a streaming engine, correctness bugs show up as holes, cracks and popping that are hard to attribute. A pixel-exact oracle plus a grid of parameter sweeps is a ready-made regression harness. **Keep the contact sheet. Make it a test page instead of the product.**

**Permalinks as source specs.** `L.rule.rule…` is a 27-bits-per-level description of an entire world. Generalized, a source ID plus its parameters is a reproducible, cacheable key for generated bricks.

---

## 3. What has to change

| Current constraint | Why it blocks scaling | Direction |
|---|---|---|
| `MAXL 8`, `uRules[8]`, `uGraphKeep[8]`, `uGraphNext[32]` as **uniforms** | the whole world description fits in a few hundred bytes of uniforms, which only procedural sources can do | node pool and brick pool in textures (WebGL2) or storage buffers (WebGPU) |
| world = one cube in `[-1,1]³`, float ray math | float precision in `[-1,1]` runs out around L≈13–14 (cell ≈ 2/3^L approaches the float ULP near 1) | integer addresses; camera-relative float math only *inside* a root region; a grid or clipmap of root regions for large worlds |
| `int` cell coordinates | 3^19 fits in int32 and 3^20 does not (uint32 reaches 3^20) | per-region local coordinates; regions addressed separately |
| always descends to the leaf | at distance, voxels are sub-pixel; that wastes steps and aliases badly | stop descending when the node's projected size drops below a pixel (§5.4) |
| colour = hit position, normal = cell face | no materials, no filtered normals | attribute bricks alongside occupancy (§5.5) |
| plane clipping bypasses the brick path (line 164) | clip volumes are slow when they're the only thing on | treat clip planes as a *modifier* over any source, applied at brick-compile time where possible |
| one draw per contact-sheet cell, all uniforms re-uploaded (`drawOne`) | fine for 60 thumbnails, irrelevant for one big view | single view, persistent GPU state |
| everything in one HTML file | can't test sources, the pool and the tracer independently | split into modules (§6, phase 0) |

None of these are design flaws. They are the right choices for a fully procedural, fully resident testbed, and they are the things that change once data is no longer free.

---

## 4. The architecture, in virtual-texture terms

Sparse virtual texturing (Barrett 2008; id Tech 5 "MegaTexture") has five parts. Each one maps directly onto a volume:

```
   VIRTUAL TEXTURE                       VIRTUAL VOLUME (proposed)
   ───────────────                       ─────────────────────────
   virtual UV space (huge)        →      digit address space (3^L per axis, per region)
   page table / indirection mips  →      node pool: 27-ary DAG, child mask + child pointers
   physical page cache (atlas)    →      brick pool: 9³ occupancy (+ attributes) slots
   feedback pass (wanted pages)   →      tracer writes "wanted node X, wasn't resident"
   page loader + LRU              →      worker(s): fetch or generate bricks, upload, evict
   fallback to coarser mip        →      render the deepest resident ancestor (coverage/colour)
```

```
             ┌──────────────────────── SOURCES ────────────────────────┐
             │  IFS / graph automaton   SDF / noise   mesh voxelizer   │
             │  scan / point cloud      .vdb import   hand edits       │
             └───────────────┬─────────────────────────────────────────┘
                             │  produce(nodeAddress) → empty | solid | brick | children
                             ▼
      ┌──────────────┐   ┌──────────────────┐   ┌───────────────────────────┐
      │ brick store  │◄──┤  bake / dedupe   │   │  generate-on-demand       │
      │ (disk / HTTP │   │  (hash-cons →    │   │  (worker or compute pass, │
      │  range reqs) │   │   DAG offline)   │   │   procedural VT analogue) │
      └──────┬───────┘   └──────────────────┘   └─────────────┬─────────────┘
             └──────────────────────┬─────────────────────────┘
                                    ▼
                      ┌───────────────────────────┐
                      │ residency manager (LRU)   │◄──── feedback (wanted nodes)
                      └─────────────┬─────────────┘                   ▲
                                    ▼                                 │
           GPU:  node pool  +  brick pool (occupancy, attributes)     │
                                    │                                 │
                                    ▼                                 │
                      ray tracer (descend until pixel-sized or ───────┘
                      not resident; draw the fallback; log the miss)
```

There are two kinds of source, and they share **one cache and one page table**:

- **Baked sources** (meshes, scans, edits): converted offline into bricks, deduplicated into a DAG, and stored in chunks that can be range-requested.
- **Generated sources** (IFS automata, SDFs, noise): bricks are computed on demand into the same cache. This is the analogue of procedural virtual texturing. The IFS is the cheapest possible generated source: compiling a brick from two 27-bit masks is about 729 bit operations.

### The "extreme levels" answer

You said the extreme levels are off the table unless we have mathematical models for that space. The DAG framing lets us keep them anyway: **a leaf of baked data can point into a procedural automaton.** Data provides the top of the tree; a rule or graph system provides the infinite tail. In texture terms this is a detail map; in voxel terms it is *detail synthesis*. The 27-bit rule masks and graph-directed systems this testbed explores become a library of **detail materials**, things like "porous stone at dim 2.88" or "Td-lattice", that can be attached to any leaf. Because they're cyclic DAGs they cost a few hundred bytes and never run out.

---

## 5. The hard parts, one at a time

### 5.1 Node and brick layout

A starting proposal, meant to be argued with:

```
node  (8 bytes + 4 per child):
  word0:  [27-bit child mask][5 flag bits: RESIDENT, SOLID, LEAF_BRICK, PROCEDURAL, HAS_XFORM]
  word1:  child base index  (children packed contiguously, indexed by popcount below the digit)
          — or brick slot if LEAF_BRICK
          — or procedural-system id + state if PROCEDURAL
  per child (optional, if HAS_XFORM):  6-bit Oh element (48 transforms)

brick (one 9³ = two levels):
  coarse mask : 27 bits   (already used by classifyBricks for the 3-vs-1 skip)
  fine mask   : 729 bits  (23 words — today's format)
  attributes  : 729 × N bits, separate pool, only for occupied voxels if we compact
```

Children are packed and indexed by popcount, as in ESVO (Laine & Karras 2010). That keeps a node small without 27 explicit pointers. With deduplication, children are shared (Kämpe et al. 2013). Transforms on the edges let mirrored and rotated subtrees share storage. The `transformRule` / `g48` work here is a head start on that, with a bigger group than SSVDAG uses.

*(§9.1 shows how to store the same brick as a 27×27 2D tile, which turns the brick pool into an ordinary 2D texture atlas.)*

**Open question: brick size.** We could use 9³ (two levels, 92 B occupancy), which matches the current code and the bimoblock and is fine-grained, so little is wasted on surfaces. Or we could use 27³ (three levels, about 2.4 KB occupancy), which means fewer nodes, fewer page-table hops and bigger uploads. Base-3 bricks don't tile power-of-two atlases neatly, so storing words in a buffer may be easier than a 3D texture.

### 5.2 Feedback and residency

- **WebGPU:** the tracer atomically appends `(nodeId, wantedDepth)` to a storage buffer when it hits a non-resident node. Read back asynchronously.
- **WebGL2:** render a low-resolution (for example 1/8) request pass into an `R32UI` target, then `readPixels` into a PBO behind a `fenceSync`. This is clunky but proven (it's how most VT systems shipped).
- Requests are deduplicated and prioritized by screen coverage and distance to the camera, then serviced by workers. LRU eviction runs over brick slots. A parent can't be evicted while any child is resident.
- **The fallback is what makes this a VT system rather than a loading screen:** a missing node renders as its resident ancestor's summary. That forces every node to carry a summary (§5.4).

### 5.3 Traversal cost

Today every step re-walks from the root. With nodes in memory that is L *dependent* fetches per step. Options:

1. **Keep restart, start from a cached ancestor.** Remember the node containing the current ray position, and only climb when the ray leaves it. This is cheap and keeps most of the robustness.
2. **Short stack** of ancestors in registers. At L ≤ 14, with two levels per brick, that is about 7 entries.
3. **Direct top-level lookup:** a dense grid (for example 81³ or 243³ entries) over each region, giving O(1) entry to level 4–5, then tree below. This is the "mip'd indirection texture" trick from VT.

I'd prototype 1 + 3 first, because they keep the current tracer's shape.

### 5.4 LOD, and the fractal problem

Stopping descent when a node is about a pixel wide is standard. **What to draw** for that node is not obvious for this content:

- A binary "any child occupied" summary makes porous sets look **solid**. A Menger sponge seen from far away becomes a cube, and the image gets darker and heavier as you zoom out.
- The exact coverage of an IFS node is known in closed form (`Π k_l / 27` over the remaining levels; for graph systems it comes from the transfer-matrix power that `countGraphVoxels` already computes). For baked data it's a simple count.
- So nodes should carry **coverage**, and probably an average colour and a normal distribution. The coarse hit then becomes partially transparent, or stochastic, or a density-integration step (an "aggregate" or volumetric LOD).

This is a design decision with visible consequences. It's probably the most interesting research question in the project, because the testbed's content is exactly the case where naive voxel LOD fails.

### 5.5 Attributes

Geometry deduplicates beautifully. Attributes (colour, material) mostly don't, which is the known weak point of DAGs. Dado et al. (2016) separate the two streams. Proposal: occupancy lives in the DAG, and attributes live in a separate, non-deduplicated brick pool, indexed by the leaf brick slot. Procedural detail materials can generate attributes from the address (as `colorize` does today) without storing anything.

### 5.6 How to put pixels on screen

| Approach | Scales with | Fits this code | Notes |
|---|---|---|---|
| **Full-screen ray cast** (today) | pixels × steps | already done | no geometry pipeline; divergence and empty-space cost are the risks |
| **Raster brick boxes, march inside** (Teardown-style) | visible bricks + pixels | medium | the hardware handles depth and coarse culling; each fragment marches only 9³ or 27³ |
| **Meshed chunks** (greedy meshing) | triangles | low | best for editable, Minecraft-scale worlds; poor for porous fractal content |
| **Hardware RT** (AABB per brick) | — | native only | not available in WebGPU today |

My bias: keep the ray caster as the core, because the traversal is what this code is good at. Add box rasterization later as an acceleration and culling layer if empty-space cost dominates.

> **Revised in §8.5:** block-showroom already has a tested, budgeted, instanced raster pipeline. Raster-first on that pipeline is now the lower-risk order. The ray caster becomes the far-field and porous-content path, fed from the same DAG.

### 5.7 Rough budget

These are back-of-envelope numbers, to make "massive" concrete:

- A 1080p frame is about 2M pixels. A flat surface crossing a 9³ brick exposes about 81 surface voxels. At pixel-sized LOD that is **roughly 25K visible bricks**, and around 64K with prefetch margin.
- 64K bricks × 92 B occupancy ≈ **6 MB**. With 1 byte of attribute per voxel, add about 48 MB. That's about 48M resident voxels, comfortably within a browser GPU budget.
- Node overhead is small: about 1/26 of the brick count per level above, a few bytes each.

The working set is bounded by **screen resolution, not world size**. That property is the whole point of doing this as a VT-style system.

---

## 6. A possible path

Each phase ends with something visible and testable against the oracle. (§8.5 has a revised version of this path that reuses block-showroom.)

0. **Split the file.** Separate `addressing` (digits, Oh group, transforms), `sources` (rule stack, graph, half-space), `pool` (node/brick packing), `tracer` (GLSL), and `ui/contact-sheet`. No behaviour change. Pixel-diff the result against the current page.
1. **Generic node pool, fully resident.** Unroll the existing rows (rule stacks, graph systems) into the pool format of §5.1 and trace the pool instead of the uniforms. Success means the contact sheet renders **identically** through the generic path. That proves the special case is a subset of the general one.
2. **Cycles and transforms in the pool.** Allow back-edges and Oh edge labels. Now an infinite-depth IFS fits in a pool of a few nodes. `uRules`, `uGraph*` and `MAXL` go away.
3. **Residency.** Add the RESIDENT flag, the feedback buffer, the worker loader, LRU eviction and the ancestor fallback. Test this by *forcing* a tiny cache on the IFS rows: the image should degrade gracefully, never show holes, and recover.
4. **New sources.** Start with an SDF/noise generator (generated), then a mesh voxelizer and a chunked file format (baked). Each source must provide a `classifyCPU`-equivalent oracle.
5. **LOD and attributes.** Add pixel-footprint termination, coverage summaries, attribute pool and filtered normals.
6. **World scale.** Add a clipmap or grid of root regions, camera-relative math and region streaming.

Phases 1–3 can run entirely on content we already have, which de-risks the engine before any new data pipeline exists.

---

## 7. Questions to settle first

1. **Platform.** WebGL2 (the current target), WebGPU (storage buffers, atomics and compute make feedback and on-GPU generation much easier), or native? This decides a lot of §5.2 and §5.6.
2. **What does "massive" mean?** Give a target in voxels per view, view distance in voxel units, frame budget, and memory budget.
3. **Primary source data.** Procedural only? Meshes? Scans? Something bimoblock-specific? The first non-IFS source shapes the brick format.
4. **Static or editable?** Editing argues for HashDAG-style structures (Careil et al. 2020) and smaller bricks. Static allows aggressive offline deduplication.
5. **Stay in base 3?** The arguments for: the 27-bit mask plus 5 flags fits one word, bimoblock = brick, the Oh symmetry work carries over, and every cell has a centre. The arguments against: the rest of the GPU world is power-of-two, and `/3` and `%3` cost more than shifts. I lean towards keeping it, and I'd like to hear the case against.
6. **LOD semantics for porous content** (§5.4): coverage-as-alpha, stochastic, or volumetric?
7. **Is the half-space automaton a source, a modifier, or both?** It is an exact any-depth CSG primitive, which is rare. Cutaway and clip volumes over streamed data seem like its best use.
8. **Detail synthesis** (§4): do we want leaves of real data to continue into procedural automata? If so, how is the "material" chosen per leaf: authored, or fitted to the data?

---

## 8. What block-showroom brings

*Added after reading `../block-showroom`.*

block-showroom has already built, tested and measured most of the **CPU half** of the §4 diagram. That includes the worker pool, the LRU cache, per-frame upload budgets, and the rule that an address fully determines its content, so evicted content can be rebuilt exactly. It also has a compact instanced raster path. The testbed has the **GPU traversal**. The streaming engine is largely the two joined together, with a DAG between them.

### 8.1 What to adopt more or less as-is

| block-showroom piece | What it already does | Its role in the streaming engine |
|---|---|---|
| `createBimoblockCore()` ([bimoblock-core.js](../../block-showroom/src/core/bimoblock-core.js)) | a pure factory with no DOM or THREE, shared by the worker, the main thread and the Node tests | the shape for every **source** and for the **DAG codec**: pure, deterministic, testable without a browser |
| `GenerationPool` ([generation.js](../../block-showroom/src/lattice/generation.js)) | bounded module workers, nearest-first jobs, revision tokens that discard stale results, two-strike failure, a `?workers=0` fallback, `INSTALL_MS` / `UPLOAD_BYTES` per-frame admission, `RESULT_BYTES` reservation through `job.estimate`, transferable buffers | the **loader** from §4. The job changes from `build(i, j)` to `expand(chunk, lod)`. `isDemanded()` is the CPU-side version of the feedback buffer |
| `Virtualiser` ([virtualiser.js](../../block-showroom/src/scene/virtualiser.js)) | LRU by `seenTick`, count and byte budgets, never evicts anything visible or focused, keys that carry an epoch so invalidation needs no bookkeeping | the **page cache**. Keys become `chunk address @ lod @ source epoch` |
| upload metering in [layout.js](../../block-showroom/src/scene/layout.js) | first draws are capped per frame, and the previous representation is kept while a new one waits | this is the **VT fallback rule** from §5.2, already working |
| `instanceArrays()` + `InstancedSpecimen` ([instancing.js](../../block-showroom/src/scene/instancing.js)) | 6 B/voxel on the CPU and 14 B on the GPU, face masks applied in the vertex shader, four render modes over one buffer | the **raster page format** (§8.2) |
| `siteTier()` LOD proxy | keeps a coarse cell if enough children are occupied, with the threshold picked to preserve expected coverage `1 − (1 − p)³` | a working, coverage-preserving answer to the binary-LOD bloat in §5.4, at least for raster |
| tests: golden FNV hashes, a CPU model of the vertex shader, headless-Chrome pixel tests, the `Perf` ring buffer and `showroomPerformance()` | — | the **regression harness** for every phase. The testbed's `classifyCPU` becomes one more oracle |
| buildless ES modules + import map, `refactorplan.md` phases | — | the template for phase 0 (splitting the testbed) |

### 8.2 The 14-byte record as the page format

The instance record already has the right shape for a streamed page. A build reduces a region of occupancy to three things: which cells, which faces, and which symmetry move. Then it ships just that. A DAG fits naturally in front of it:

```
  DAG (compressed, in worker memory) ──expand(chunk, lod)──► instance records ──► GPU (instanced cubes / faces)
        backing store                        worker job              GPU page
```

This is the same split VT uses between the compressed format on disk and the format of a page on the GPU. Going from *specimen* to *chunk* changes these things:

- **Drop the 12-byte centre.** It exists only because tier gaps make the centre table non-uniform. But `tierAxisLayout` defines a centre as `Σ (d_i − (r_i−1)/2) · stride_i`, so a shader can rebuild it from the cell's digits and a small per-level stride uniform, gaps included. Add a per-chunk origin uniform, camera-relative, and the float-precision problem from §3 goes away too.
- **A 4-byte record.** An 81³ chunk (four base-3 levels, a bimoblock of bimoblocks) has 531,441 cells, which is under 2²⁰. So the record fits in 32 bits:

  ```
  bits  0–19  cell index inside the 81³ chunk
  bits 20–25  face mask (+X −X +Y −Y +Z −Z, as today)
  bits 26–31  Oh element 0..47 (the orbit byte, generalized; see below)
  ```

  That is 32 bits exactly, against 14 B today. Colour or material, if stored, goes in a separate one-byte stream. *Caveat:* three r128 has no integer vertex attributes. A float attribute holds the 20-bit index exactly (any integer below 2²⁴ is exact), with a byte each for the mask and the transform. That makes 6 B under r128, or 4 B on raw WebGL2 with `vertexAttribIPointer` or a newer three.
- **The orbit byte becomes the path transform.** In a symmetry-aware DAG, every edge carries a transform. Composing them down the path to a leaf gives the Oh element that maps the stored, canonical subtree to where it actually sits. That is what `orbitIdx` records today: the group element that carries a cell to its canonical representative. It's the same 48 values in the same byte, and the same colouring mode works. Now it reads as "which shared subtree, in which orientation", which makes a very good debug view of deduplication.
- **Don't emit buried voxels.** `instanceArrays` records every occupied cell, including mask 0. That's harmless for porous specimens, but in solid streamed data most cells are interior. Emit only `mask ≠ 0`.
- **Consider one instance per face.** block-showroom's `discussion.md` §7.5 measured the cost of submitting whole cubes: 3.34× wasted triangles at zero gap. Surface-heavy data has 1–2 visible faces per voxel, so a per-face record (cell index plus a 3-bit face id, 2 triangles) is cheaper. Porous fractal content has about 6 faces per voxel, so per-cube wins there. The choice can be made per chunk from `quads / count`, which the record already carries.
- **Face masks across chunk borders** need the neighbouring chunk's boundary slice. The worker can ask the DAG for a one-voxel apron, since point queries on a DAG are cheap. The alternative is to emit border faces conservatively and accept a little overdraw.

### 8.3 Converting an SSVDAG: the radix catch

Published SSVDAGs are octrees: radix 2, with 3 mirror bits per pointer. **2^k never equals 3^m**, so an octree DAG can't be regrouped into 27-ary nodes. Options:

1. **Re-voxelize imports onto the 3^L grid** at ingest. This is the simplest option and keeps one grid everywhere.
2. **Allow a mixed radix per level.** block-showroom already supports this (`levels: [{radix, gap}]`, radix 2..16). A node's child mask is r³ bits (8 for radix 2, 27 for radix 3, 64 for radix 4), and the side length is `Π r_i`. The record above still works, because the cell index is just a mixed-radix number.
3. **Build our own symmetry-aware DAG on the base-3 grid**, with full Oh edge labels. In the existing encoding (`e = perm << 3 | signs`, with perm 0 = XYZ), SSVDAG's eight mirror transforms are exactly **elements 0–7**. So SSVDAG is the sign-flip subgroup of what we would store, and the other 40 elements add the axis permutations.

I lean towards option 3 for generated content and option 1 for imported data, with option 2 in reserve. *(§10 revisits this: if the engine itself goes binary, the catch disappears for imports and moves to base-3 content instead.)* It's also worth knowing that **the DAG node itself is a separate record** from the instance record. §5.1's node is 8 B plus 4 B per child, and nodes stay in worker memory. Only the expanded leaves become 4–6 B instance records on the GPU.

### 8.4 Where the two projects don't line up

- **Scale of a unit.** Specimens are small (R up to about 64) and built dense: `occ` is an `R³` byte array. 81³ chunks need bit-packed occupancy (66 KB instead of 531 KB), and they're built by **expanding the DAG**, not by evaluating a dense field.
- **Visibility.** The virtualiser keeps a 2D disc of the `MAX_VISIBLE` nearest cells. Streaming needs a 3D, multi-resolution version of that: a **clipmap** in which ring *k* is expanded at DAG depth `L − k`. The visible list becomes `(chunk, lod)` pairs, still ordered nearest-first.
- **Draw calls.** The showroom does one mesh per specimen, about 134 draws. One draw per chunk is fine up to a few hundred chunks. Past that, chunks need to share instance buffers (WebGL2 has `WEBGL_multi_draw` as an extension, not in core).
- **Where the DAG lives.** Workers have to be able to read it. The simplest arrangement is a copy per worker. A `SharedArrayBuffer` avoids the duplication, but it needs cross-origin isolation (COOP/COEP headers), and `python3 -m http.server` doesn't send those.

### 8.5 Revised path

Given what already exists, I'd reorder §6 like this:

0. **Split the testbed** the way block-showroom was split: same `refactorplan.md` approach, goldens first.
1. **`dag-core.js`**, a pure factory in the `createBimoblockCore` style. It builds DAGs from IFS rows and graph systems (with cycles and Oh edge labels) and from showroom specimens. Its oracle test: a DAG point query must equal `classifyCPU` / `occ`.
2. **First experiment:** hash-cons block-showroom's specimens. Cut each into 3³ and 9³ subtrees and count unique nodes with and without Oh-labelled edges. Specimens are built by orbit folding, so symmetric ones should shrink by close to |G|. That gives a cheap, real number for how much the symmetry work buys as compression.
3. **`expand(chunk, lod)` into 4–6 B records**, drawn by a fork of `InstancedSpecimen` that decodes the centre in the shader. Golden test: the same occupancy through `instanceArrays` and through `expand` must produce identical expanded meshes. *Started (Revision 7), under binary numbers: 64³ chunks, a 4-byte record, raw WebGL2 with an integer attribute. The golden test passes byte for byte, and a transform-feedback probe holds the GPU decode to the CPU's exactly (`docs/expand-findings.md`).*
4. **Chunk virtualiser**: the 3D clipmap over `GenerationPool` and `Virtualiser`, with the existing byte and upload budgets and the keep-old-while-waiting fallback. *Done (Revision 9): a distance-refined cut of 64³ chunks with the whole cut resident (split chunks too, the mip chain), a complete-cover fallback, seam tails at lod transitions, and §6's tiny-cache test passing (`docs/stream-findings.md`).*
5. **Ray path for the far field and porous content.** The same DAG and the same worker jobs, emitting 9³ brick pages (§5.1) instead of instance records. *Done (Revision 10): 8³ brick pages with bricks shared by DAG node, traced past `rayLod` and composited with the raster by depth (`docs/ray-findings.md`).*
6. *Added after the fact:* **attributes** (Q13, §5.5). *Done (Revision 12): a 32-bit word per shown voxel from a colour field per world, the count-weighted mean at coarse lods, one word per record for raster and a run per brick in a heap for ray (`docs/attrs-findings.md`).*

### 8.6 New questions this raises

9. **Raster first or ray first?** (I now lean raster-first, see §8.5.)
10. **Chunk size:** 27³ (15-bit index) or 81³ (20-bit index, exactly one 32-bit record)?
11. **Upgrade three.js** past r128 to get integer attributes, or move the voxel path to raw WebGL2 alongside three?
12. **Is the showroom lattice itself a streaming test case?** Each lattice cell is already a chunk-sized unit with a deterministic source, so it could run phase 4 before any new data exists.

---

## 9. What stratum-showroom brings

*Added after reading `../stratum-showroom`.*

stratum-showroom answers three questions the earlier sections left open. How do you store a volume so that ordinary 2D texture machinery can stream it? How do you turn arbitrary data into voxels on the GPU? How do you move through something you're inside? It's also raw WebGPU, which matters for §7 Q1.

### 9.1 The tiled-2D layout as the page format

Stratum's mode 1 ("Tiled 2D", `worldFromTiers` in [common.js](../../stratum-showroom/src/shaders/common.js)) flattens a 3D tier by laying its z-slices out as a grid of 2D tiles. It then repeats that at the next tier inside each tile:

```
fx = (z % ZCOLS) · D + x        fy = ⌊z / ZCOLS⌋ · D + y        (D = 16, ZCOLS = 4 in stratum)
```

The result is a **bijection from a hierarchical volume to a hierarchical image**, where every subtree is a contiguous square. With base 3 the same rule falls out cleanly for a **level pair**, which is exactly the 9³ brick (D = 9, ZCOLS = 3):

```
brick (9³ = 729 voxels)                      tile (27×27 = 729 texels)
  x, y, z ∈ 0..8                               u = (z % 3)·9 + x
                                               v = ⌊z / 3⌋·9 + y
                                         inverse: x = u % 9, y = v % 9, z = 3·⌊v/9⌋ + ⌊u/9⌋

  z=0  z=1  z=2          each square is one 9×9 z-slice;
 ┌────┬────┬────┐        the 3×3 arrangement is the z digit pair.
 │ 0  │ 1  │ 2  │        Nest it: an 81³ chunk is 9³ bricks → 729×729 texels,
 ├────┼────┼────┤        and every brick is one contiguous 27×27 square.
 │ 3  │ 4  │ 5  │
 ├────┼────┼────┤
 │ 6  │ 7  │ 8  │
 └────┴────┴────┘
```

This has to be a level *pair*. A single base-3 level has 3 z-slices, which can only tile as a 3×1 strip. Two levels give 9 slices, which tile as a 3×3 square. That's one more reason the bimoblock/brick is the natural unit: **it is the smallest base-3 cube whose tiled form is square.**

Why this matters for streaming:

- **The brick pool becomes a plain 2D texture atlas.** A 4096² R8 texture holds 151² = 22,801 pages of 27×27. An 8192² one (64 MB) holds about 91K, which covers the §5.7 budget. `TEXTURE_2D_ARRAY` multiplies capacity again. Every 2D VT technique (indirection textures, page tables, atlas packing, debug overlays) now applies without translation, and we avoid 3D textures, whose size limits and driver support are worse in WebGL2.
- **Pages can be streamed as images.** A brick's attributes (palette index or material per voxel, 0 = empty) form a 27×27 image, and a chunk forms a 729×729 one. These can be stored as lossless PNG or WebP, served by any CDN, cached by the browser, and **decoded off the main thread by the browser's own image decoder** (`createImageBitmap` in a worker), then uploaded with `texSubImage2D` straight from the `ImageBitmap`. That makes the decompressor and the upload path free. Colour attributes can tolerate lossy WebP or AVIF. Occupancy can't, and stays as the 729-bit mask (§5.1) or the zero/non-zero test.
- **Occupancy and attributes split cleanly.** The tracer skips using the bit bricks (`uBrickBits`, unchanged). On a hit, it fetches the voxel's attribute from the tiled atlas at `page origin + (u, v)`. The raster path can do the same thing (§8.2): if the 20-bit cell index in the 4-byte record is the **tiled** index `v·729 + u` rather than `x + 81y + 6561z`, the same bits address both the voxel's 3D position (through the inverse above) and its texel. Then there's no per-instance colour byte at all.
- **One caution: 2D mipmaps are not 3D LODs.** Mipmapping the tiled image averages within slices and bleeds across tile borders. Coarser LODs must be built in 3D and then tiled themselves. Conveniently, an 81³ chunk's 9³ LOD is exactly one 27×27 page, so **a chunk's coarsest LOD is a single page**, which is a natural fallback entry for the page table. Intermediate odd levels (27³) tile as 3:1 strips, which is workable but less tidy.
- **It's the best debug view we could ask for.** Drawing the physical atlas on screen shows every resident brick as nine readable slices, with no occlusion: what's loaded, at what LOD, and what's missing. The contact sheet already uses a grid of thumbnails; this is the same idea applied to the cache itself.

Stratum's mode 2 ("Atlas 3D") is a useful companion: coarse cells laid flat, each holding its fine 3D sub-cube. For us, that's a **brick explorer**, showing a chunk's bricks side by side, each rotatable. Mode 5 ("Scale Atlas", one tile per bit-shift) is the same idea as the contact sheet's L columns: one picture per scale.

### 9.2 WebGPU ingest: arbitrary data as a voxel source

Stratum's compute pass ([compute.js](../../stratum-showroom/src/shaders/compute.js), [Extractor.js](../../stratum-showroom/src/gpu/Extractor.js)) is a GPU voxelizer in all but name:

```
bytes (15 formats, chunked 128 MB windows) → normalize to u32 → companding curve
  → quantize to grid cell → atomicOr into a bit table (dedup = occupancy)
  → atomicAdd into a count table (density = coverage)
  → workgroup-local compaction (one global atomicAdd per workgroup) → drawIndexedIndirect
```

Every stage maps onto something we need:

- **The bit table is occupancy, and the count table is coverage.** The count gives §5.4 exactly what it asked for: how much of a coarse node is occupied, measured directly from the source rather than guessed.
- **Workgroup-local compaction plus indirect draw** means the GPU decides how many points exist and draws them without a CPU readback. The same pattern compacts "non-resident node requested" entries into a feedback list (§5.2), or emits instance records (§8.2) entirely on the GPU.
- **The radix again (§8.3):** stratum's tiers are base 16 (4-bit nibbles). For us the quantizer should target 3^L directly. A happy coincidence: **3^15 = 14,348,907 < 2^24**. So stratum's existing 2^24-bit table (16 MB) holds a dense 243³ region, five base-3 levels and three 81³ chunks per axis, in one ingest pass. Larger sources sweep 243³ windows.
- **The domain selector** (`scrubOffset` + `scrubWindowMB`, [00-MEDIA-BRIEF.md](../../stratum-showroom/docs/00-MEDIA-BRIEF.md) §2) is the idea that a source exposes *which subset is active*. That's the source-side half of a residency request. File slices map to HTTP range requests, video to frame windows, and procedural sources to parameter ranges.

So stratum is effectively **source #2** after the IFS: point clouds, scans, raw binaries, images and video, voxelized on the GPU into bricks that then flow into the same cache.

### 9.3 Through-zoom: already here, and it should scale

The testbed's `PushThroughCamera` already uses stratum's through-zoom: clamped dolly excess becomes forward translation of the target. [filledgap.md](../../stratum-showroom/docs/filledgap.md) §1 adds two things worth adopting:

- **The ratchet unwind** (track `camPushed`, unwind before growing the radius), so a zoom in-and-out round trip returns you to where you started.
- **Derive the threshold from scene scale** (`sceneRadius · 0.05`) and keep it at least 10× the near plane.

In a streaming world there is no single scene radius, but the engine always knows a better one. **The size of the empty node containing the eye**, which is what `classify()` returns, is the local scale. Dolly speed, through-threshold and near plane can all be driven by it. You then slow down automatically near detail and cross empty space quickly, at every level of the hierarchy, with no mode switch. For a world with 10+ levels, that may matter more than anything else on this list.

### 9.4 Smaller things worth taking

- **One source per shared shader fragment.** `RPARAMS_WGSL` and `WORLD_WGSL` are interpolated into every shader that needs them, and `CLAUDE.md` names the "three-copy invariant" (vertex shader, select shader, JS exporter). We'll have the same hazard four times over: tracer, CPU oracle, record decode and tiled-2D inverse. Use stratum's approach (one string, interpolated) for shaders and block-showroom's (golden tests) across the JS/GLSL boundary.
- **Fragment-stage SDF clip with CSG** (slab ∩/∪/− AABB, soft edge) works on any representation and costs a few ALU ops. It's the quick way to do cutaways over streamed data. The half-space automaton (§3) is the exact, skip-accelerating version when a clip becomes permanent.
- **GPU rectangle selection** reuses the world-position function, and **edits with one-level undo** are done by buffer copy. That's a minimal editing model if §7 Q4 (editable?) comes back yes.
- **Sentinels, not flags** (`slabHalfT = 0` means off), and **one positional uniform block** with its index map documented beside the writes. Small habits that stop silent breakage.

### 9.5 What this changes

- **Platform (§7 Q1).** Between the projects we have both stacks: block-showroom on WebGL2/three r128, and stratum on raw WebGPU with compute, atomics, storage buffers and indirect draw. Feedback buffers (§5.2), on-GPU ingest and GPU-side record emission all want WebGPU. I'd now lean towards **a WebGPU core in the style of stratum's `Gpu.js`**, keeping block-showroom's CPU-side pool, cache and tests unchanged on top, since those don't care about the graphics API. WebGL2 becomes the compatibility fallback rather than the target.
- **Page format (§5.1, §8.2).** It's now three views of one brick: **729-bit occupancy** (skipping), a **27×27 tiled attribute tile** (texture atlas, image streaming) and **4-byte instance records** (raster). All three come from the same `expand()` job.
- **Path (§8.5).** Insert **"tiled-2D page atlas + image streaming"** between steps 3 and 4. It can be tested early by dumping the IFS rows as tiled PNGs and checking that their inverse reproduces `classifyCPU`.

New questions:

13. **Attribute format per page:** 8-bit palette index, RGB565, or RGBA8? (This decides PNG vs WebP and how large the atlas gets.)
14. **Should 2D image streaming be the *on-disk* format for baked sources?** It's simple, CDN-friendly and gives free decoding, against a custom binary DAG format with better compression.
15. **WebGPU-first?** Firm this up, given that stratum already proves the stack.

---

## 10. Radix: should the engine go octal?

*Added in response to: "maybe we should use an octal radix system? 2×2×2 still splits into a biunit cube nicely."*

**Short answer: yes for the engine, and keep base 3 for content.** The binary split is not just "also fine". On almost every axis that matters for *streaming and rendering at scale* it's better. Base 3 remains better for the *content* this project grew out of. Those are separable.

> **Decision (Revision 5): binary throughout, content included.** The project is not tied to the 3³ bimoblock. The world is a dense, organized grid of 2×2×2s. §10.1–§10.3 stand as the reasoning. §10.4 now describes how the base-3 work carries over rather than where base 3 survives.

### 10.1 What binary buys

- **The split plane is the parent's centre.** In the biunit cube `[−1,1]³`, the first digit along each axis is just the sign of the coordinate. Every split thereafter is the sign relative to the parent's centre. The base-3 split needs a division and has a centre cell to special-case.
- **Cell boundaries are exact in floats.** Dyadic positions (k/2^L) are representable, and 1/3^L is not. A fair amount of `traceTower`'s defensive code exists because base-3 boundaries round:
  - the `eps` nudges at lines 265 and 277;
  - the explicit `solidCell` carry at lines 333–345 ("near-parallel rays can otherwise round back into the same solid cell").

  In binary, the ESVO trick applies: map a region to `[1,2)³` and **the float mantissa bits are the tree path**, exact to about 23 levels. (With region-local integer coordinates, §3, base 3 can also avoid most of this, but binary gets it free.)
- **Bit tricks for traversal.** The level of the common ancestor of two cells is `firstLeadingBit(a ^ b)`, which is O(1). That's what makes §5.3's "restart from a cached ancestor" cheap. Packed children are indexed by `countOneBits`. Both are native in WGSL. GLSL ES 3.00 (WebGL2) has neither, which is one more point for §9.5's WebGPU-first lean.
- **Finer LOD steps.** Each binary level is 2× per axis and 8× in count. Base 3 is 3× and 27×, and the 9³ level pair is 9× and 729×. With pixel-footprint LOD (§5.4), binary keeps on-screen voxels between 1 and 2 px instead of 1 and 3 px, and residency changes in smaller increments. Virtual texturing uses 2× mips for exactly this reason.
- **Prior art and data import work directly.** SVO, ESVO, SVDAG, SSVDAG, HashDAG, OpenVDB/NanoVDB (power-of-two node sizes) and Morton order are all binary. **§8.3's catch disappears for imports.** SSVDAG's 3 mirror bits are still Oh elements 0–7, and our full 48 still extends them.
- **Power-of-two resources everywhere:** atlases, pages, chunk sizes and Morton-ordered record indices.

### 10.2 What binary costs

- **The centre cell and the shells.** A 2³ split has no centre: the parent's centre is a *vertex* shared by 8 children, all of them in **one Oh orbit**. The O/F/E/V shell structure (1/6/12/8) collapses, and the only Oh-invariant 8-bit rules are "all" and "none". It comes back one level up: a **4³ node** (two binary levels, the "64-tree") has four Oh orbits, **8 / 24 / 24 / 8** (inner core, face-like, edge-like, corners). That gives 16 invariant shell subsets, the same count base 3 has. The Td split survives even at 2³: keep one corner tetrahedron and you get the **Sierpinski tetrahedron** (k = 4, dim = 2), which is the binary counterpart of the Td axis.
- **The base-3 fractal library.** Menger, Cantor dust and every k/27 rule are base-3 objects. They cannot be represented exactly on a binary grid at depth, because 3^m and 2^k never line up. In a binary engine they become **sampled procedural sources**: a binary voxel is occupied iff its centre lies in a kept base-3 cell. Each sample is still exact, and aliasing behaves like any other source. Radix-4 analogues (dim = log k / log 4, for example "remove the inner 8" gives 56/64 and dim ≈ 2.90) are native.
- **The 27-bit-plus-flags word.** An octree mask is 8 bits, and a 64-tree mask needs two `u32`s, so the flags move to the pointer word. This is minor.
- **The bimoblock as the brick.** The natural brick becomes 16³ (or 8³), not 9³ (§10.3). The showroom's specimens remain content, built with whatever radices their `levels` say.

The half-space automaton **carries over**. With binary cell centres `x = Σ e_l 2^-l` and `e_l ∈ {−1,+1}³`, the recursion becomes:

```
S_0 = T,   S_l = 2·S_{l−1} − (A·e_l),   accept iff S_L ≥ 0
```

The unread tail is still bounded by `U = |A|₁`, so the same clamp to ±(U+1) gives the same finite automaton and the same any-depth exactness. (Base 3's `3S − 2(A·e)` came from its centres at 2e/3.)

### 10.3 The binary engine, concretely

The base-3 design had a clean "node, level-pair brick, square tile" ladder. Binary has the same ladder, one notch wider:

| | base 3 (§5.1, §9.1) | binary as a 64-tree (proposed) |
|---|---|---|
| node | 3³, 27-bit mask (+5 flags, 1 word) | 4³ = two binary levels, 64-bit mask (2 words) |
| brick = two node levels flattened | 9³, 729 bits (92 B) | **16³**, 4096 bits (512 B) |
| tiled-2D page | 27×27 (`D = 9, ZCOLS = 3`) | **64×64** (`D = 16, ZCOLS = 4`) — **exactly stratum's mode 1** |
| instance-record chunk (§8.2) | 81³, 20-bit index | **64³**, 18-bit index (+6 mask +6 Oh = 30 bits, 2 spare) |
| dense ingest table (§9.2) | 243³ in 2^24 bits (3^15) | **256³ in 2^24 bits**: stratum's table exactly |

Stratum turns out to be a binary system already: its 4-bit nibble tiers *are* 16³ bricks, and its tiled-2D layout *is* the 16³ tile. Adopting binary means adopting stratum's geometry as it stands.

There's one trade-off to measure, not assume. **16³ bricks waste more on thin surfaces** than 9³ or 8³. A flat surface through a 16³ brick touches about 256 of 4096 voxels. At 1 byte of attributes per voxel, the §5.7 working set (~20K pages) is about 80 MB, against about 48 MB for 9³. **8³ bricks** (512 bits, attribute tile 32×16, rectangular but fine for an atlas) cut that. The §8.5 hash-cons experiment should report deduplication and fill at 8³, 9³ and 16³ before we commit.

### 10.4 How the base-3 work carries over

With binary decided for content as well, the useful move is to **port the testbed itself to binary**, so that the lab and the engine share one radix and one oracle. Nothing important is lost, because a **4³ node is the binary bimoblock**: a 2³ of 2³s, 64 cells, one 64-bit mask, with a square 8×8 tiled form (`D = 4, ZCOLS = 2`). The testbed's natural unit is a radix-4 level, which is two binary levels:

| testbed piece | base 3 today | binary port (radix 4 per testbed level) |
|---|---|---|
| per-level rule | 27-bit keep mask, 1 word | 64-bit keep mask, 2 words; dim = log k / log 4 |
| shells axis | O/F/E/V, 1/6/12/8, 15 non-empty invariant subsets | core / face / edge / corner, **8/24/24/8**, again **15** non-empty invariant subsets |
| Td axis | one corner tetrahedron, 8 chiral pairs | the same construction; at a single 2³ level it is the **Sierpinski tetrahedron** |
| convex polyhedra | `S' = 3S − 2(A·e)`, e ∈ {−1,0,1}³ | `S' = 4S − (A·e)`, e ∈ {−3,−1,1,3}³ (or two binary steps of `2S − A·e`). The tail bound is still `U = |A|₁`, so the clamp, the absorbing states and the convexity shortcut are unchanged |
| graph-directed systems | 27 successors × 4 bits per state | 64 successors × 4 bits per state; the transfer-matrix dimension is log λ / log 4 |
| symmetry groups / depth twists | Oh acting on 27 digits | Oh acting on 64 digits (`transformRule` just iterates 64 cells, centres at ±1/4, ±3/4) |
| compiled brick | 9³, 23 words | 16³ (two radix-4 levels), 128 words |
| reach at `MAXL = 8` | side 3⁸ = 6,561 | side 4⁸ = 65,536, with every boundary exact in floats |

What is genuinely lost is the **classic base-3 fractal family**: the Menger sponge, Cantor dust and the specific k/27 dimensions. In a binary world those can still appear as sampled procedural sources (a voxel is occupied iff its centre is in a kept base-3 cell), but not exactly at depth. Their radix-4 relatives ("drop the inner 8" gives 56/64, dim ≈ 2.90) are exact and look similar. §4's **detail-material** idea survives unchanged: the procedural tail below the data is now a radix-4 rule or graph system, so no radix ever mixes.

The **mixed-radix 9³ leaf** from Revision 4 is dropped (§11, Q17).

**Substitutions for the earlier sections**, if binary is adopted: read §5.1's node as a 4³ / 64-bit node; §5.1, §9.1 and §9.5's brick as 16³ (or 8³) with a 64×64 tile; §8.2's chunk as 64³ with an 18-bit index; §9.2's ingest window as 256³. Everything else (DAG, Oh edge labels, records, cache, pool, feedback, tiled atlas) is radix-agnostic and stands as written.

---

## 11. Where the questions stand

*As of 2026-11-26.* This was the running answer for every open question until [open-questions.md](open-questions.md) took that over. Open questions are kept there now, and a row here changes only when its question closes. On 2026-11-26 the rows that had come to say the opposite of what's built (Q1, Q4, Q7, Q9 and Q15) were brought up to date, along with Q3, Q6 and Q11. Q1, Q4 and Q9 close with what they used to say, and Q6 keeps its text and adds the new default. **"Proposed"** means my recommendation, waiting on yours. **"Open"** needs input I don't have.

| # | Question | Status | Current answer |
|---|---|---|---|
| 1 | Platform | **WebGL2, as built** | Everything is WebGL2: the testbed, the stream viewer's raster, ray, occlusion and SSAO passes, and every tool page. The real-GPU benches (2026-11-01) showed the rendering side doesn't need WebGPU: it needed a per-chunk path and a march that stops at the raster's depth, both plain WebGL2 (`docs/webgpuquest.md`). What WebGPU would buy is chunk generation on the GPU, measured at 16–27× four workers for the plainest kernel (`docs/computedags.md`); whether to take it is open ([open-questions.md](open-questions.md) §9). *Until 2026-11-26 this row read: WebGPU core in stratum's `Gpu.js` style, WebGL2 as fallback (§9.5), with `firstLeadingBit` / `countOneBits` as a further reason (§10.1).* |
| 2 | What "massive" means | **open** | Needs your targets: voxels per view, view distance, frame and memory budgets. Step 4 gives numbers to set them against: a view at the default detail costs 0.3–15M cubes and 1–100 MB of records, whatever the world's size, and 4 workers expand 90–1,500 chunks a second (`docs/stream-findings.md` §1–2). As pages (step 5), the same views cost 0.5–2.7 MB. You measured about 14 ms a frame (2026-10-10), which reads as display-bound; `stream-viewer.html?bench` now reports GPU time per pass |
| 3 | Primary source data | **all three built** | Radix-4 rules and graph systems from the ported testbed came first, exact on the binary grid (§10.4): all 194 rows stream as worlds. Then worlds built in code (scatter, lattice, kit, caves, dungeon, city, clay, math). Meshes and scans arrived too: `convert/` turns glb, PLY and MagicaVoxel .vox into `.vdag`, and `vdb/` reads OpenVDB. stratum's GPU ingest (§9.2) wasn't needed |
| 4 | Static or editable | **editable, built** | Blocks (place and break, snapped, a colour per op from a palette) and drops (a `.vdag` world placed with the placement box) go through one log (`log-core.js`) with undo and redo, and every frame draws one root (`docs/realtimecsg.md`, `edit-mode-log.md`, `onelog-log.md`, `gizmo-log.md`). The engine's shape didn't change: an edit is a new root interned into the same DAG, and its jobs are ordinary jobs. Saving an edited world isn't built ([open-questions.md](open-questions.md) §1). *Until 2026-11-26 this row read: start static; stratum's selection plus buffer-copy undo if editing is wanted (§9.4); HashDAG later.* |
| 5 | Stay in base 3? | **decided: no, binary throughout** | Your call: a dense, organized grid of 2×2×2s. Stored as a 64-tree (4³ nodes = the binary bimoblock) with dense bricks at the bottom; content included (§10) |
| 6 | LOD for porous content | **decided: adaptive** (measured; your call 2026-10-10) | *Which* cells: a voxel count per node (`createCounts`, a Float64, since the deepest rows pass 2^32), and per 8³ brick of coarse cells keep the `k = n·(1 − (1 − p)^m)` fullest. m is measured from the brick's occupied share q: `m = (log(1 − q) / log(1 − p))^(1/3)`. Step 3b (`docs/coverage-findings.md`) measured five rules on 218 worlds. *any* over-covers (up to 3.6×), *majority* erases thin and sparse content, *volume* (m = 1) under-covers it, and `siteTier`'s target (m = 2^l) acts like *any*. *adaptive* holds coverage at 0.97–1.02 (medians) on solids, porous specimens and all 194 testbed rows at lods 1–3. It fails where correlation depends on direction: 1-voxel sheets (0.45–0.64) and lattice dust (3.7×). Per-axis measurement would fix both, but it's deferred: ordinary walls stay right out to lod 5 (0.96 on the shell where its wall is under half a cell). Dust isn't expected content (the fields will likely be custom), so *how* to draw partial coverage (alpha, stochastic, 2 spare record bits) is parked. **Since 2026-11-10 the viewer's default is *shadow*** (*adaptive*, plus the fullest cell of every column of each 8³ brick along x, y and z), which closes the see-through holes *adaptive* left at coarse lods along the axes (`docs/lodacne.md`). *adaptive* stays a rule (`?rule=adaptive`) and the measurement above stands |
| 7 | Half-space automaton: source or modifier | **source: built; modifier: measured, not built** | As a source it's in every testbed row with convex half-spaces, and those stream as worlds. As a modifier it was measured in the CSG sketch: 81 nodes describe an oblique plane exactly across 65,536³, and it's the one brush that's cheaper as a DAG than as a field (`docs/realtimecsg.md` §2.3). The half-space tool was then dropped from the edit plan "for now" (realtimecsg §10), so no world can be cut by a plane on screen, and the fragment-stage SDF clip for cutaways (§9.4) wasn't built either. Whether the tool is wanted is in [open-questions.md](open-questions.md) §5 |
| 8 | Detail synthesis below data | proposed: yes | A radix-4 rule or graph system continues below the last data level, so no radix mixes (§10.4). How a material is chosen per leaf is open |
| 9 | Raster or ray first | **raster only, by default** (your call 2026-11-09) | Both paths are built on one cache and one set of workers (steps 4–5). The streamer can pick per chunk by records per footprint pixel, with a threshold that falls with occupancy, and each ray stops at the raster's depth (Revisions 13–14, `docs/ray-depth-findings.md`, `docs/path-occupancy.md`). But since 2026-11-09 the viewer opens with the ray path off: raster only looked better and felt snappier (`docs/lodacne.md`, Decisions), and `?ray=density` brings the hybrid back. Raster has since got cheaper: three faces a cube halves its pass (`docs/city-frame-cost.md`), and occlusion queries skip hidden chunks (`docs/occlusion.md`). *Until 2026-11-26 this row ended: the path is chosen per chunk, by density.* |
| 10 | Chunk size | proposed | 64³ (18-bit index, 30-bit record) under binary (§10.3). Measured on block-showroom specimens (step 2): a 64³ chunk is about 16 KB as an SVDAG and 3 KB with Oh-labelled edges (medians; `docs/hashcons-findings.md` §5) |
| 11 | Upgrade three.js | **moot** | The engine draws in raw WebGL2 and no page loads three.js. block-showroom's CPU side carried over unchanged |
| 12 | Showroom lattice as a streaming test | answered differently | The testbed rows (65,536³ in a few hundred DAG nodes) and simple shapes built top-down by `store.fromField` (to 4,096³) are the streaming worlds, and both build in the browser (step 4) |
| 13 | Attribute format per page | **decided: one 32-bit word** (your call 2026-10-10); **built in step 6** | 18 bits of RGB (6:6:6) and 14 bits reserved (written 0, ignored on read). Attributes are **crisp**, sampled nearest, never filtered, so pages carry no apron (Q16). **Bit layout (decided):** RGBA8 bytes, colour in the high 6 bits of R, G and B; the reserved bits are the low 2 of each colour byte plus all of A. **Storage (decided): only shown voxels**, each found by its rank among its brick's shown cells. **Coarse lods (decided):** the mean of the children, weighted by voxel count; it descends one level and samples below, within one 6-bit step of exact at lods 1–3 (except the gyroid). Measured in step 6: words double raster bytes, and outweigh traced occupancy 2–100× (`docs/attributes-q13.md`, `docs/attrs-findings.md`) |
| 14 | Tiled 2D images on disk | proposed (partly) | Yes for attributes (PNG/WebP, decoded free by the browser), **lossless** once any reserved bit of Q13's word is used; occupancy and the DAG in a custom binary format |
| 15 | WebGPU-first | **no, WebGL2** | Same as Q1 |
| 16 | Brick size under binary | **decided: 8³** (measured) | Attributes decide it, and they are **crisp** (nearest-sampled cubes, your call 2026-10-09), so no brick needs a filtering apron. 16³ needs 1.5–2.1× the attribute memory of 8³ on smooth shapes (a planar cut fills 5.9% of a 16³, as §10.3 predicted) and 1.27× on porous specimens. Aprons would have flipped porous content to 16³ by 7%; crisp attributes take that case off the table (`docs/hashcons-findings.md` §4 and Step 2b, `docs/labels-and-bricks.md`) |
| 17 | Mixed-radix 9³ leaf | **dropped** | Not needed now that content is binary too (Revision 5) |
| 18 | Port the testbed to binary? | **done** (Revision 6) | `sol-v4-tower-contact-sheet.html`: radix 4 per testbed level, Morton digits (byte k of a rule = octant k's octree mask), every axis kept (shells 8/24/24/8; Td as 8 of the 120 chiral pairs; polyhedra via `4S − A·e`; graph systems with recomputed λ; Oh twists). `classifyCPU` runs under Node and is verified against the shader (`docs/lockstep-verification.md`) |

**The next concrete steps** are these two, done in this order:

1. ~~**Port the testbed to radix 4** (Q18).~~ Done (Revision 6, `docs/`). It's a contained change: 64-bit masks, `S' = 4S − A·e`, 16³ bricks. It gives the engine an exact, binary-native oracle and content library before any engine code exists, and the contact sheet becomes the regression harness for everything after it.
2. **Run the hash-cons experiment** (§8.5, step 2) on binary content only. *Done on block-showroom specimens (`dag-core.js`, `docs/hashcons-findings.md`). Oh-labelled edges shrink a |G|-folded specimen by close to |G| (39× for Oh at R=256), plain dedup is small above 16³, and 8³ bricks beat 16³. The testbed rows followed (step 2b): all 194 build straight from their automata, at most 64 binary nodes per rule row at L = 8, checked against `classifyCPU`.* Use the ported testbed rows and block-showroom's radix-2/4 specimens (its `tower4` preset is already radix 2 × 4), at 8³ and 16³ bricks. It reports deduplication with and without Oh edge labels, surface fill per brick, and node counts. That answers Q16, puts a size on Q10, and shows how much the symmetry work buys as compression.

---

### References to orient by

- Crassin et al., *GigaVoxels: Ray-Guided Streaming for Efficient and Detailed Voxel Rendering*, I3D 2009: the closest existing design to this proposal (N³-tree, brick pool, ray-guided requests).
- Laine & Karras, *Efficient Sparse Voxel Octrees*, I3D 2010: compact nodes, traversal, contours.
- Kämpe, Sintorn & Assarsson, *High Resolution Sparse Voxel DAGs*, SIGGRAPH 2013: deduplication.
- Villanueva, Marton & Gobbetti, *SSVDAG: Symmetry-aware Sparse Voxel DAGs*, I3D 2016: transform-labelled edges.
- Dado et al., *Geometry and Attribute Compression for Voxel Scenes*, Eurographics 2016: decoupled attributes.
- Careil, Billeter & Eisemann, *Interactively Modifying Compressed Sparse Voxel Representations* (HashDAG), Eurographics 2020: editing.
- Museth, *VDB* (2013) and *NanoVDB* (2021): production sparse volumes and GPU layout.
- Barrett, *Sparse Virtual Textures*, GDC 2008: the VT pattern itself.
