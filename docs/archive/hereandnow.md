# Here and now

*Historical, archived 2026-11-26 ([maintenance.md](../maintenance.md) §3). A snapshot of 2026-11-01, kept as it was then: where things stand now is [README.md](../README.md), and the open questions are in [open-questions.md](../open-questions.md), not ifsandwhats.md §11.*

*A catch-up, written 2026-11-01. The last work landed on 2026-10-10 (PR #12, `52098e3`). This explains each experiment: what it asked, what was built, what it found, and what it decided. Then it covers where the discussion has ended up and what's waiting on you. [ifsandwhats.md](../ifsandwhats.md) is still the design doc, and its §11 is the question ledger. This file is a snapshot and won't be kept up to date.*

---

## Where we are, in one paragraph

The idea from the start was that the tower contact sheet is already a small sparse-voxel-DAG ray caster, and that a streaming voxel engine is that caster with residency made partial: a virtual texture for volumes. After eight merged steps, **the whole §8.5 path exists and is verified**:

- binary content in a hash-consed DAG;
- 64³ chunks expanded into 4-byte instance records;
- a coverage-preserving rule for coarse lods;
- a streamer that flies through 65,536³ worlds on worker threads;
- a ray path for the far field and porous content;
- a 32-bit colour word on every visible voxel, on both paths.

All of it is in raw WebGL2 and plain ES modules. Each piece has a CPU oracle, and each GPU half is held to its CPU twin exactly. **What's missing is mostly your input.** We have no frame and memory targets (Q2) and no real-GPU `?bench` run to set where ray beats raster. One designed piece of work, the lattice viewer, is parked.

---

## The idea underneath everything

[ifsandwhats.md](../ifsandwhats.md) §1 makes one claim, and every experiment since has leaned on it:

> **A graph-directed IFS and a sparse voxel DAG are the same data structure.** Hash-cons a voxel tree and you get its minimal automaton; an IFS is the case where that automaton is tiny and cyclic.

From that follows the architecture (§4): every source *produces nodes on request*, the renderer walks a pool, and residency is partial with a coarser fallback. block-showroom (§8) supplied the CPU half: a worker pool, an LRU virtualiser, per-frame budgets and instance records. stratum-showroom (§9) supplied the tiled-2D page layout and a WebGPU ingest path. Both projects are now used as **oracles and parts bins**, never imported at run time.

---

## Decisions so far

| Decision | When | Where it's argued |
|---|---|---|
| **Binary throughout** (2×2×2), content included; base 3 dropped (Q5, Q17) | 2026-10-08 | ifsandwhats §10 |
| Testbed ported to **radix 4 with Morton digits** (Q18) | 2026-10-09 | [docs/radix4-addressing.md](../radix4-addressing.md) |
| **8³ bricks** (Q16), because attributes decide the size, and **crisp** attributes (nearest-sampled, no filter apron) | 2026-10-09 | [docs/hashcons-findings.md](../hashcons-findings.md) |
| **64³ chunks, 4-byte record** (18-bit Morton cell, 6-bit face mask, 6-bit Oh pose) (Q10) | step 3 | [docs/expand-findings.md](../expand-findings.md) |
| ***adaptive*** is the rule for coarse lods (Q6). Per-axis adaptive is deferred; dust and partial coverage are parked | 2026-10-10 | [docs/coverage-findings.md](../coverage-findings.md) |
| **Raster first, ray for far and porous content**, split by `rayLod` (Q9); the viewer defaults to raster only | 2026-10-10 | [docs/ray-findings.md](../ray-findings.md) |
| **One 32-bit attribute word per voxel**: RGB 6:6:6 plus 14 reserved bits, layout A (RGBA8 bytes), **shown voxels only**, coarse colour = count-weighted mean (Q13) | 2026-10-10 | [docs/attributes-q13.md](../attributes-q13.md) |
| **Lattice viewer parked** ("worth doing one day, but that day isn't today") | 2026-10-10 | [docs/lattice-plan.md](../lattice-plan.md) |

Still only **proposed**, with no call from you yet: a WebGPU core with WebGL2 as the fallback (Q1, Q15); static before editable (Q4); the half-space automaton as both source and modifier (Q7); procedural detail below data (Q8); attribute images that are lossless (Q14).

---

## The experiments, one at a time

### Step 1: the radix-4 port (PR #1)

**The question:** can the base-3 contact sheet go binary without losing its axes, so that the lab and the engine share one radix and one oracle?

**What was built:** [sol-v4-tower-contact-sheet.html](../../sol-v4-tower-contact-sheet.html). Each testbed level is 4×4×4, which is two binary levels. A digit is `8·octant(q>>1) + octant(q&1)`, so **byte k of a 64-bit rule is octant k's octree mask**. That one fact made every later step cheaper. v3 is untouched, because ifsandwhats cites its line numbers.

**What it found:**
- All six axes carry over. Shells become 8/24/24/8 and still give 15 rows. The polyhedra use `S' = 4S − A·e` and stay exact at any depth.
- Lockstep was proven three ways: CPU invariants, a GPU classify probe (315M cells, 0 mismatches) and a GPU trace probe (5.1M rays, 0 bad).
- **A real tracer bug, inherited from v3**: re-deriving the cell from `floor(o + t·d)` stalls rays. At radix 4 that would have truncated 34% of rays at L = 7. The cell is now carried as an integer ([docs/tracer-cell-carry.md](../tracer-cell-carry.md)).

**Left open** ([follow-ups.md](follow-ups.md)): backport the fix to v3? Show the other 112 Td pairs?

### Step 2 / 2b: the hash-cons experiment (PRs #2, #3)

**The question:** how much does deduplication buy, how much more do Oh-labelled edges (SSVDAG with all 48 symmetries) buy, and which brick size wins?

**What was built:** [dag-core.js](../../dag-core.js), a pure, hash-consed binary DAG with Oh classes and a census. It was run on 306 block-showroom specimens, then (2b) on eight smooth shapes and all 194 sol-v4 rows, built straight from their automata.

**What it found:**
- **Symmetry pays almost exactly |G| as compression.** Oh-folded specimens shrink 39× at R = 256 (Td 20×). SSVDAG's 8 mirrors cap at 8× and can't see rotations.
- **Plain dedup is a bottom-of-tree effect** for ordinary content: about 1.0× above 32³. **Tier-folded specimens behave like an IFS**: 151× plain, and 818× for `bin8`. That is §1's claim showing up on content nobody designed as an IFS.
- **8³ bricks beat 16³**: 1.5–2.1× less attribute memory on smooth shapes, 1.27× on porous ones. A planar cut fills 5.9% of a 16³, as §10.3 predicted.
- **The testbed rows are the extreme case**: a 65,536³ rule row is at most 64 DAG nodes, against ~460 GB as an SVO. On polyhedra the DAG beats the automaton itself (478 subtrees against 2,687 states), because the DAG *is* the minimal automaton.
- Sharing between specimens is negligible, so **one DAG per chunk** is enough.

**It decided:** Q16 (8³, crisp). It also put numbers on Q10 (a 64³ chunk is about 3–16 KB of occupancy).

### Step 3: `expand(chunk, lod)` into records (PR #5)

**The question:** can a DAG chunk become block-showroom's instance format, made much smaller?

**What was built:** [chunk-core.js](../../chunk-core.js) `expandChunk` turns a 64³ chunk at any lod into 4-byte records, and [chunk-viewer.html](../../chunk-viewer.html) draws them as instanced cubes in raw WebGL2, decoding the centre in the vertex shader.

**What it found:**
- block-showroom's own `expandInstances` gives **byte-identical meshes** from its record and from ours. The GPU decode matches the CPU's exactly.
- **Records are 3.5–150× smaller than block-showroom's 14 B.** 3.5× comes from the record size; the rest comes from not emitting buried voxels. A 256³ sphere is 425 KB, not 60 MB.
- **The apron is needed**: closed chunk borders add 106–225% more faces on solids.
- **"Any" is the wrong LOD rule for porous content**: it bloats volume 1.2–6.8× and turns a sponge into a solid. That made Q6 the blocking question.
- The testbed rows cost 2–4 MB of records at L = 4, yet their whole DAG is 64 nodes. That was the first number behind "porous content wants the ray path".

**Left open:** per-face against per-cube instances (needs real-GPU timing); a solid-subtree shortcut in the walk.

### Step 3b: which coarse cells to draw (Q6) (PR #6)

**The question:** at lod l a coarse cell holds c of its 8^l voxels. Which ones do you draw so that the coarse version blocks as much light as the real one?

**What was built:** a voxel count per node (`createCounts`, Float64, since the deep rows pass 2^32), and five `lodRule`s in `expandChunk`, measured on 218 worlds for slab coverage and voxel error.

**What it found:**
- **Every simple rule fails somewhere.** *any* over-covers (up to 3.6× on wires). *majority* erases anything thin. *volume* under-covers sparse content. `siteTier`'s target behaves like *any*.
- The per-brick rules are one formula, `k = n·(1 − (1 − p)^m)`, and **m acts like a correlation length**. It varies per world, per lod and per brick, so no constant works.
- ***adaptive* measures m per brick** from data the brick already has: `m = cbrt(log(1−q)/log(1−p))`. Median coverage is 0.97–1.02 on solids, shells, porous specimens and all 194 rows.
- **It fails where correlation depends on direction**: 1-voxel sheets keep 0.45–0.64, and lattice dust over-covers 3.7×. A per-axis measure would fix both. Ordinary walls stay right out to lod 5.

**It decided:** *adaptive* for coarse lods. Per-axis is deferred, and dust is parked, because you expect custom fields rather than dust.

### Step 4: the chunk virtualiser (PR #7)

**The question:** which (chunk, lod) pairs exist right now, and how do they arrive without holes?

**What was built:** [stream-core.js](../../stream-core.js), the pure streamer:
- a distance-refined cut of the chunk octree (the §8.4 clipmap);
- `coverOf`: the finest *complete* resident set, so a region keeps its old version until the new one is whole;
- block-showroom's job order, budgets and LRU.

[stream-pool.js](../../stream-pool.js) and [chunk-worker.js](../../chunk-worker.js) do the threading. [stream-viewer.html](../../stream-viewer.html) flies through testbed rows (65,536³) and shapes built top-down by `fromField` (4,096³). Lod boundaries get a **seam tail** so they can't crack. A virtual-clock simulator ([experiments/stream-sim.mjs](../../experiments/stream-sim.mjs)) runs the real streamer on simulated workers.

**What it found:**
- **§6's tiny-cache test passes**: with a 1-byte cache the view degrades and recovers, with **0 holes**.
- **A view costs what's visible, not what exists**: 3.7–5.6 MB for smooth worlds from 2,048³ to 4,096³. §5.7's "bounded by screen resolution" is measured.
- **The workers are the bottleneck**, not the bookkeeping. A job takes 2–19 ms; the cut and cover take 0.1–2.5 ms a frame. Near a surface, 4 JS workers keep up with ~16 lod-0 chunks a second, and past that the view falls back a lod or two.
- **Keeping the whole cut resident** (split chunks too, not just leaves) removed the worst case: under leaves-only, a flight drew the whole world at its coarsest lod for 7 frames.
- **The densest graph row costs 103 MB, 15M cubes and 19 worker-seconds per view.** That's where raster stops scaling.

### Step 5: the ray path (PRs #8, #9)

**The question:** can the same streamer and DAG feed a ray caster for the far field and porous content?

**What was built:**
- [ray-core.js](../../ray-core.js): chunks at lod ≥ `rayLod` become **pages** (an 8³ grid of brick slots plus 8³ bricks), and bricks are **deduplicated by DAG node** in a GPU atlas;
- [ray-glsl.js](../../ray-glsl.js): one full-screen pass marches the cover tree and composites with the raster by depth;
- `classifyPagesCPU` / `traceCPU`: the CPU twins.

**What it found:**
- **A traced view costs 0.5–2.7 MB whatever the content.** The graph row drops from 103 MB to 1.19 MB.
- **Dedup is where the DAG pays off on the GPU**: the rows' views use 28K–307K brick slots but only **26–44 distinct bricks**.
- The march is short: a median of 2–23 steps a pixel. Dense content is the cheapest; grazing open terrain and sparse dust are the costliest.
- **On your GPU** (2026-10-10), a sparse far view traced in **62 ms**, while raster drew 263K cubes in 1.43 ms (~5 ns a cube). PR #9 then skipped empty 2³/4³ blocks and made the march remember its page, cutting ~450 → ~124 texture reads a ray. It also made **raster the default** until `?bench` says where tracing pays.

### Q13: the attribute word (PR #10)

You chose **one 32-bit word per voxel**: 18 bits of RGB and 14 reserved. Two more choices followed:
- **Layout A**: RGBA8 bytes, colour in the high 6 bits of each, so image codecs predict per channel. This hasn't been measured yet.
- **Store only shown voxels**: full 8³ tiles per brick slot would have cost 58–736 MB a view.

At 4 B, **attributes outweigh occupancy everywhere**, so where they are stored now drives the design.

### Step 6: attributes (PR #11)

**The question:** put Q13's word on screen, on both paths, at every lod.

**What was built:**
- [attr-core.js](../../attr-core.js): the word's layout;
- [colours.js](../../colours.js): each world *names* a colour field, and a descriptor travels instead of a function;
- `expandChunk`'s `colour` / `meanDepth`: the word of a coarse cell is the count-weighted mean, descending 1 level and then sampling;
- one word per raster record;
- for ray pages, a run per brick (a shown mask, then the words) in a global heap.

**What it found:**
- GPU and CPU agree on every word. **Raster and ray show the same word on the same cell**: 37K pixels, 0 differing.
- **meanDepth 1 is enough at lods 1–3**: every word lands within one 6-bit step of the exact mean, except on the gyroid. At lod 4 the error grows where the field has features smaller than a sub-cell.
- **Colour costs a job 6–200%.**
- **The ray path's memory advantage mostly went away.** Occupancy dedups by node, but colour belongs to a place and can't. The graph row is now 206 MB raster against 120 MB ray (1.7×, down from 86×). The ray still saves the 15M cubes a frame.

### Parked: the lattice viewer (PR #12, plan only)

Rebuild block-showroom's endless 2D lattice on this engine. It would test what the big single worlds don't: a world with no root, content that arrives in pieces, and many small worlds sharing one cut.

The key insight in the plan: **a far block can be drawn exactly from a 32³ count grid per specimen**, because `expandChunk` at lod L only reads counts down to L − 1. So the far field needs summaries, not DAGs.

Nothing is built. Four questions for you sit at the end of [docs/lattice-plan.md](../lattice-plan.md): dropping tier gaps, binary R ≥ 64 only, horizon against speed, and pose 0 in the far field.

---

## How the pieces fit now

```
  content                         worker job (pure, tested in Node)              GPU
  ───────                         ─────────────────────────────────              ───
  testbed rows  (fromRadix4) ┐
  shapes        (fromField)  ├──► dag-core ──► expandChunk(chunk, lod,  ──┬──► records + words ──► instanced cubes
  specimens     (fromDense)  ┘    DAG, counts,   lodRule:'adaptive',      │                         (chunk-glsl)
                                  Oh classes     seams, colour)            └──► pages + attr runs ──► ray march
                                                     ▲                          (ray-core)            (ray-glsl)
                                                     │                                                    │
                                  stream-core: cut ─ cover ─ job order ─ budgets ─ LRU ◄─── eye ──────────┘
                                  (stream-pool + chunk-worker move the bytes)       depth-composited
```

Every arrow has an oracle. sol-v4's `classifyCPU` checks the DAG, block-showroom's `expandInstances` checks the records, dense brute force checks the rules and seams, frame invariants check the streamer, and the CPU twins check both shaders.

---

## Where the discussion has led

The thinking has shifted a few times. In order:

1. **From "keep base 3" to binary throughout.** ifsandwhats §7 Q5 leaned towards keeping base 3. Your call to go binary cost the Menger family and bought exact float boundaries, bit-trick traversal, power-of-two everything and SVO/VDB compatibility. The testbed came along with every axis intact.
2. **From "ray caster first" to raster first.** Reading block-showroom flipped §5.6: its pool and records were tested and budgeted. The ray path came back in step 5 as the porous and far-field half of a hybrid.
3. **From "the DAG is for compression" to "the DAG is for sharing".** Step 2's numbers were about memory. By step 5 the payoff was on the GPU: tens of distinct bricks for a view of a 65,536³ world.
4. **From "coverage is the research question" to "solved enough".** §5.4 called porous LOD the most interesting problem. *adaptive* handles every content class you expect. What's left (sheets, dust, partial coverage) is parked behind your remark that the content will be custom fields.
5. **From "occupancy is the cost" to "attributes are the cost".** Once Q13 made the word 4 B, attributes dominate. The ray path's memory story fell from 86× to 1.7×. The next memory wins are on the attribute side: sparse-brick masks, image streaming (Q14), and colour from the address where it can be generated.
6. **From the GPU to the CPU as the limit.** In the simulator, the workers (2–19 ms a job, more with colour) set the flight speed, not the cut or the cover. Your one real-GPU reading says raster is cheap (~5 ns a cube) and sparse tracing is not.

---

## What's waiting on you

These are the things only you can unblock, most useful first:

1. **Run `stream-viewer.html?bench`** on your machine (`npm run serve`). It converges four raster/ray splits and reports GPU ms per pass, which sets the default `rayLod`. The three most telling views are listed in [docs/ray-findings.md](../ray-findings.md) question 1.
2. **Q2: what "massive" means.** Voxels per view, view distance, frame budget, memory budget. Every default (detail K, `maxChunks`, cache and heap sizes, `rayLod`) is a guess until this exists. There's now plenty to set it against: 0.3–15M cubes and 1–200 MB a view; 90–1,500 chunk jobs a second on 4 workers.
3. **Q1 / Q15: WebGPU or not.** It's proposed but has never been decided, and everything so far is WebGL2. Feedback buffers, `firstLeadingBit` / `countOneBits` and GPU-side record emission all want WebGPU. The longer the WebGL2 code grows, the more a port costs.
4. Small yes/no asks scattered through the findings:
   - backport the tracer fix to v3 ([follow-ups.md](follow-ups.md));
   - per-face instances for smooth chunks ([expand-findings.md](../expand-findings.md));
   - a heap budget in the streamer and sparse-brick masks ([attrs-findings.md](../attrs-findings.md));
   - the lattice viewer's four questions, if it's ever unparked.

## Candidate next steps

These need no input from you beyond "go":

| Step | Why now | Size |
|---|---|---|
| **Faster jobs**: counting-sort selection, a solid-brick skip inside the walk, a boundary-only walk for full chunks | Workers are the measured bottleneck, and colour made jobs 6–200% slower. All three changes are local to `chunk-core.js` with existing oracles | small to medium |
| **Oh-class brick sharing** in the ray atlas (pose in the grid word) | The first real use of step 2's labels on the GPU. It should take the sphere's 10,976 bricks towards the rows' tens | medium |
| **Q14: attribute runs as lossless images** | A page's run is already RGBA8 in Morton order. This is the first measurement of layout A against B for codecs, and the obvious on-disk format | medium |
| **Heap budget in the streamer** | Today a page that doesn't fit draws grey. A small change, plus a new frame invariant | small |
| **A second source**: stratum's GPU ingest, or a mesh voxelizer | §6 phase 4. Everything so far is procedural, and real data would test the attribute side hardest | large |

**My recommendation:** do items 1 and 2 of "What's waiting on you" first, because they're cheap for you and they turn every default from a guess into a number. On the engineering side, start with **faster jobs**: the workers are the measured bottleneck, and all three changes are small, local and already have oracles.

---

## Reading map

- **The design and its question ledger:** [ifsandwhats.md](../ifsandwhats.md) (Revisions 1–12 at the top, §11 at the bottom).
- **Every step's notes:** [docs/README.md](../README.md). Each step has a `-plan`, `-log`, `-findings` (start there) and a generated `-results` file.
- **Commands and rules:** [CLAUDE.md](../../CLAUDE.md).
- **Every number with the command that produced it:** [docs/measurements.md](../measurements.md) (step 1) and each step's `-results.md`.
