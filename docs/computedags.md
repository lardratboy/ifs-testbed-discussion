# Compute DAGs: the GPU as a chunk worker, and actors that live in the graph

*A discussion starter, 2026-11-06, written to be molded into a plan. You asked whether it's time to look at WebGPU or compute shaders for the parts that can be made embarrassingly parallel, and said that real-time CSG got you thinking about entities or actors that navigate this world.*

*Nothing in the engine changed. To replace guesses with numbers I wrote [experiments/compute-probe.html](../experiments/compute-probe.html) (three WGSL kernels, each held exactly to its CPU code) and [experiments/compute-sketch.mjs](../experiments/compute-sketch.mjs) (actors, connectivity, diggers, with dense oracles). Recommendations are marked. §10 is the questions only you can answer.*

## Abstract

webgpuquest.md, five days ago, reduced the WebGPU question to one spike: port the lod-0, colourless chunk job to WGSL, hold it to `expandChunk`, and go ahead only at ≥ 10× over four workers. I ran that spike on your M2 Max, in Chrome and in Safari.

- **The job came out exact and about 16–27× faster than four ideal workers** on five worlds, in all three browsers (63–109× one thread). That's the dumbest possible kernel, visiting every cell of every chunk. The first, cold pass is 11–19× in Chrome and Safari.
- **The renderer doesn't have to move.** webgpuquest said generating on WebGPU and drawing on WebGL2 "throws away much of the gain". On this machine reading a dense chunk's records back costs about 0.04 ms in Chrome and 0.1 ms in Safari, against 2–8 ms to make it in JS, so that claim was wrong here. A GPU job runner can sit beside the JS ones in `stream-pool.js`, with the streamer, the renderer and the tests left as they are.
- **Hash-consing fits in WGSL with nothing wider than a 32-bit atomic**, because our keys never live in the table. It's 13–29× a JS thread, even with 4M candidates fighting over 26 slots. **Safari can't compile `atomicCompareExchangeWeak`**, a fault in WebKit's generated Metal, so the portable version uses `atomicExchange` and a second pass.
- **The next limit is ours.** The streamer's install budget tops out near 1,900 chunks a second, and the kernel ran at 12,000–32,000.
- **Actors don't need the GPU at first.** Collision is a DAG walk that needs no chunks, no counts and no residency. Connectivity, which realtimecsg.md §7 said a DAG can't memoize, largely can be, and that's checked against a dense flood.
- **Actors that dig are a different problem.** They collide with the streamer's one-edit-at-a-time transaction, and they leave 95–98% of the nodes they make as garbage.

**What this doesn't show.** It's one machine, lod 0, no colour, no seams, no poses, and no frame being drawn at the same time. §4 lists what's missing.

---

## 1. Where the time goes, again

Rendering hasn't asked for a new API. webgpuquest's three benches stayed under 3.5 ms in their best mode on your Mac, and the slow views since have been fixed by algorithms (path by density, the stencil, occlusion queries). What's left is chunk jobs, measured again here on real jobs (adaptive rule, seams, no colour; one thread; the cut at rest):

| world | leaves | lods | job ms, median / p95 | `child` reads | occupied | records | reads per record | 8³ bricks: non-empty / distinct |
|---|---:|---|---:|---:|---:|---:|---:|---:|
| hills D=12 | 144 | 3–4 | 17.3 / 22.1 | 561,456 | 262,144 | 4,197 | 134 | 512 / 1 |
| gyroid D=11 | 1,018 | 0–3 | 11.8 / 15.2 | 154,869 | 57,802 | 5,372 | 29 | 204 / 140 |
| kit D=14 | 427 | 0–6 | 7.4 / 15.2 | 89,810 | 24,919 | 19,034 | 4.7 | 224 / 109 |
| kit D=16 | 682 | 1–8 | 7.8 / 16.5 | 99,927 | 15,858 | 15,483 | 6.5 | 196 / 82 |
| caves D=12 | 439 | 2–3 | 21.1 / 31.7 | 573,743 | 253,413 | 5,162 | 111 | 512 / 110 |

Two readings:

- **Terrain and caves spend their jobs inside rock.** The median hills chunk has 262,144 occupied cells and shows 4,197: 98% of the walk finds nothing to draw, and all 512 of its bricks are the same node. webgpuquest's solid-brick skip and boundary walk are still undone, and they'd help here on any processor.
- **The kit is different.** Most of what it walks, it draws (4.7–6.5 reads per record). No skip saves it, so that's where parallel hardware has to earn its place.

## 2. What's embarrassingly parallel, and what isn't

| work | shape | verdict |
|---|---|---|
| Chunk job, lod 0 and coarse `'any'` | one thread a cell, reads seven nodes, variable output | **Yes. Measured.** A coarse cell is a node at level `lod`, so nearly the same kernel should serve every lod (not yet run) |
| `'adaptive'` rule | per brick: sort the cells by count, keep the top k | Yes, with one idea: see §5 |
| Seam tail, poses | per cell; needs `isFull` and classes in buffers | Yes, routine |
| Pages (ray path) | per brick, plus brick dedup | Yes: dedup is the intern kernel again |
| Colour words | per shown cell, but see below | **The hard part** |
| Interning a level | find-or-insert with massive duplication | **Yes. Measured** |
| `createCounts`, `createClasses` | per node, level by level, children first | Yes in principle, but counts are float64 and WGSL has none (§5) |
| A field build (`fromField`) | a frontier per level, a dispatch per level | Probably, and it changes worlds: see below |
| Point, box and ray queries | read-only walks | **Yes. Measured** |
| A 16³ node's air flood | per unique node | Yes, not run |
| Cut, cover, admission, eviction | priority queues, a few ms at most | **No.** Serial by nature and already cheap; `stream-core.js` stays pure |
| Graph edits | a path of interns, 3 µs | **No need**, at this edit size (§8) |
| `.vdag` writing | first-use order over the graph | No |

**Colour is where webgpuquest was too hopeful.** It called the fields "pure arithmetic of position, so they port to WGSL directly". That's true of the shapes, but not of the world:

- `kitColour` walks the plan, and `caveColour` rebuilds one.
- The edited field is a hash of the log.
- Shape fields use `Math.sin` in float64 and WGSL has float32, so words won't match exactly. With only 6 bits a channel most will, which suggests an oracle of ±1 step rather than byte equality. That would be the first inexact twin in this repo.

### Colour in float32: how different, measured (2026-11-07, for Q6)

*You asked what ±1 means and on what scale.*

**The scale is 0–63.** A word keeps 6 bits each of red, green and blue (`attr-core.js`), and the shader shows `rgb / 63`. So one step is 1/63 of the range, about 1.6%, or about 4 levels of a screen's 0–255. **That's smaller than the jitter some worlds paint on purpose.** The rows vary brightness ±12% per 4³ block, about ±4 steps. Clay varies ±5% per voxel, about ±2 steps.

**How often.** There's no WGSL colour yet, so [experiments/colour-f32.mjs](../experiments/colour-f32.mjs) emulates one. It runs each world's own field (`colourOf`, unchanged) with Math's transcendentals patched, and compares the 6-bit channels with the plain run's, on 200,000 random voxels a world (D = 12, the caves at D = 10). There are two settings:

- **f32**: each `sin`, `cos`, `atan2`, `sqrt`… result rounded to float32, about what good hardware gives.
- **worst**: that plus the error WGSL allows, as I remember the spec: sin and cos ±2⁻¹¹ absolute, atan2 4096 ulp. The fetch never reached the spec's accuracy section (§15.7.4), so check this before relying on it.

| world | words differing, f32 | words differing, worst | largest, steps |
|---|---:|---:|---:|
| sphere | 0.0005% | 4.3% | 1 |
| shell | 0.001% | 2.7% | 1 |
| torus | 0 | 4.8% | 1 |
| half-space | 0.0005% | 0.8% | 1 |
| **gyroid** | 0 | 0.34% | **32** |
| box, blob, terrain, hills | 0 | 0 | 0 |
| rows, kit, caves, clay | 0 | 0 | 0, *but see below* |

Reading it:

- **Drift is how many words differ, never how far.** The hardware's error sets the share that differ. Each of them is a value sitting on a rounding edge that tips to the next step, so it stays one step. Good hardware gives about 1 word in 100,000. Hardware at WGSL's limit gives a few in 100.
- **A branch on a float breaks the ±1 bound.** The gyroid is warm on one side of its sheet's middle (`g ≥ 0`) and cool on the other, so a tiny error at `g = 0` picks the other side: 32 steps. Those voxels are mostly buried inside the sheet, but a ±1 oracle still fails on them. The caves' "is this water?" test (`caveF(...) <= 0`) is the same kind of switch, and no sample here landed on it.
- **The zeros on the last row prove nothing.** The emulation keeps plain arithmetic in float64, and those four fields use only that: integer hashes (`Math.imul` is a u32 multiply in WGSL too), the kit's integer walk of its plan, ramps and a few multiplies. They look portable byte for byte, perhaps with care at a rounding edge (`188 · n` in clay, the ramps' `u`). WGSL's `round` may also differ from `Math.round` at exact halves, so a port would use `floor(x + 0.5)`. Only a WGSL port with its oracle can say.
- **Coarse cells should drift less.** Their word is the count-weighted mean of the voxels under them, so per-voxel tips mostly average out. This table is lod 0 only.

**What it means for Q6.** It isn't really "give up exact colour". The choice is three ways:

- **rows, kit, caves (outside the water test), clay, box, blob, terrain, hills**: exact on the GPU, held byte for byte like every other twin, if the port bears that out;
- **the sin and cos shapes**: a ±1 oracle, or kept in JS;
- **fields with a float switch** (gyroid, the caves' water): kept in JS, or rewritten so the switch reads integers.

That leaves the cost question pointing the right way. The kit, where colour cost the most (kit-core.js: colour once made a D = 14 street job 30 ms against 6.4 without, before its frame cache), looks like the exact case: its cached maps hold "an integer or a half" and its test already compares colours exactly. The shape fields, which matter least, are the inexact ones.

**A field build gives up exact worlds.** The same float32 problem means a GPU-built gyroid is a slightly different gyroid, so `stream.test.js`'s pinned counts would no longer hold. The width of each dispatch is real work, though. Here's a build level by level, cells asked / nodes interned / nodes kept:

| level | hills D=12 (5.4 s on one thread) | gyroid D=11 (20.7 s) |
|---:|---|---|
| 6 | 31,248 / 15,288 / 4,972 | 32,768 / 22,528 / 872 |
| 4 | 484,528 / 233,928 / 71,991 | 886,784 / 530,432 / 16,617 |
| 3 | 1,871,424 / 873,987 / 127,582 | 4,243,456 / 1,983,232 / 49,579 |
| 2 | 6,991,896 / 2,996,367 / 2,623 | 15,865,856 / 6,759,424 / 28,051 |
| 1 | 23,970,936 / 7,991,421 / **26** | 54,075,392 / 18,138,880 / **103** |

Eighteen million interns to find 103 nodes shows why deduplication is such a large part of Molenaar & Eisemann's pipeline too (§3). Level 1 and level 2 are almost pure duplication. A 64-bit 4³ leaf, as they use, would skip those interns entirely, but it changes the store.

## 3. What others have done

**Molenaar & Eisemann, "Editing Compact Voxel Representations on the GPU" (Pacific Graphics 2024)** is the closest work, and the only one here I read in full. The whole edit runs on the GPU:

1. Build a temporary octree top-down, one level per kernel, with an atomic counter copied to the CPU after each level to size the next.
2. Going bottom-up, remove the octree's own duplicates through a second hash table, which tolerates occasional duplicate inserts and then elects a "leader" for each group.
3. Find or insert the survivors in the main table, and update the parents.

On an RTX 4080 they place spheres of radius 1,140–1,820 (the largest about 25 billion voxels) in a 128K³ scene in 15–18 ms. The CPU HashDAG takes 52.6 ms on 32 threads, plus **192.8 ms to copy the result to the GPU**. "Almost a dozen compute kernels." Garbage collection is a button, a "proof-of-concept" with "a momentary pause".

We differ from them in ways that make our version easier, and one that makes it harder:

| | Molenaar & Eisemann | here |
|---|---|---|
| What the GPU reads to draw | the DAG itself | records and pages; it never sees a node |
| Items in the table | variable size, stored in the table | fixed 36 bytes, in a separate array; the table holds indices |
| Atomics | 8-byte CAS for empty slots, a spinlock against half-written items, warp-wide cooperation (CUDA) | WGSL: 32-bit only. Safari offers no `subgroups` and can't compile a CAS |
| Pointer stability | forces closed addressing (SlabHash) | ids aren't addresses, so open addressing and a rehash are fine |
| Edit size | huge brushes | one block (so far), 3 µs in JS |
| After the graph changes | visible at once | **chunk jobs: this is our hard half** |

So **their contribution solves a problem we mostly don't have, and we should borrow the shape rather than the code**: level-synchronous, bottom-up, dedupe before merge.

**Aokana (Fang, Wang & Wang, 2025).** I read about two thirds of it. It has 256³ chunks, each a shallow SVDAG, because "multiple SVDAGs with smaller depths" cut indirect jumps, and every pass runs in compute (chunk select, 8×8 tile select against last frame's Hi-Z, march to a 64-bit visibility buffer, colour resolve). Ten-billion-voxel scenes at about 6 ms on an RTX 3060 Ti. It composites after the opaque pass, beside meshes. It looks static (one summary says so; I didn't read that part myself). Its chunk-and-LOD structure is close to ours, which is some comfort, and its renderer is what a WebGPU rewrite would aim at. Our benches say we don't need that yet.

**Parallel decision diagrams.** A hash-consed DAG is a BDD (realtimecsg.md says this), and that field has been parallel for decades: Sylvan's lock-free unique table, with fewer CAS operations per created node in later versions, plus parallel GC. Hegeman et al. (2024) give a compact lockless GPU table with a proved find-or-put. I've only read abstracts, but "GPU BDD unique table" turned up nothing direct, so a level-synchronous hash-cons in WGSL may be a small original result.

**Prefix scan.** Variable output (only shown cells become records) needs a scan to get records into per-chunk, Morton-ordered places. Merrill & Garland (2016) is the standard method, and it depends on forward-progress guarantees WGSL doesn't obviously give. There's a "decoupled fallback" variant, and Vello is said to carry current work. I haven't checked either.

**Actors.** The literature is mostly navmeshes, not voxels. I found no published flow fields over sparse voxel octrees.

- 3D flight navigation is octree A* in shipped plugins (Nav3D, AeroNav 3D, LCM), all commercial or sample code, and from memory in Warframe's GDC 2015 talk.
- GPU fields: the Fast Iterative Method (Jeong & Whitaker 2008) and an improved GPU variant (Huang & Chopp 2021).
- Conijn's TU Delft thesis on GPU crowds on multi-layer 3D surfaces looks directly relevant, but the host refused me, so that's one search snippet.
- Teardown is the obvious voxel-physics reference, and I found interviews rather than internals.

## 4. The spike: three kernels, on your machine

Each kernel's result is compared to CPU code, exactly, not statistically. An M2 Max with a 30-core GPU and 32 GB, in Chrome 156 (headless) and Safari 27.2 (a visible tab). Median of 7 passes, wall clock through a mapped fence. On passes past about 5 ms that agrees with the GPU's own timestamps within about 10%. Safari's clock reads whole milliseconds, so its short passes are coarse. Data: [Chrome](data/compute-probe.json), [Safari](data/compute-probe-safari.json), [Firefox](data/compute-probe-firefox.txt).

### The job

For each of 64³ cells: walk six levels from the chunk's node. If solid, test six neighbours, using the six neighbouring chunks' nodes across the border (the same seven nodes as a job's stamp). Emit `morton | mask << 18` through one atomic counter. No brick skip, no frontier: it visits every cell, where `expandChunk` skips empty subtrees. Held to `expandChunk`'s records as a set, chunk by chunk, on 256 surface chunks a world.

| world | records / chunk | | JS, ms / chunk | GPU, ms / chunk | chunks / s, GPU | × one thread | × 4 ideal workers | × 4, first pass | bad chunks |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|
| hills D=12 | 983 | Chrome | 8.31 | 0.084 | 11,900 | 99 | **25** | 16 | 0 |
| | | Safari | 7.36 | 0.082 | 12,200 | 90 | **22** | 19 | 0 |
| gyroid D=11 | 3,182 | Chrome | 3.65 | 0.043 | 23,300 | 85 | **21** | 14 | 0 |
| | | Safari | 3.41 | 0.043 | 23,300 | 79 | **20** | 15 | 0 |
| kit D=14 | 23,472 | Chrome | 2.31 | 0.032 | 31,600 | 73 | **18** | 11 | 0 |
| | | Safari | 2.22 | 0.035 | 28,400 | 63 | **16** | 11 | 0 |
| kit D=16 | 23,550 | Chrome | 2.31 | 0.032 | 31,600 | 73 | **18** | 11 | 0 |
| | | Safari | 2.21 | 0.035 | 28,400 | 63 | **16** | 11 | 0 |
| caves D=12 | 1,861 | Chrome | 6.39 | 0.069 | 14,500 | 93 | **23** | 15 | 0 |
| | | Safari | 6.38 | 0.066 | 15,100 | 96 | **24** | 19 | 0 |

**The two browsers are level on this kernel.** CLAUDE.md's "Chrome costs about twice Safari on the same GPU" came from drawing, and it doesn't show up here.

"4 ideal workers" is JS ÷ 4, generous to the workers, as no hop or contention is charged. The JS column here is lighter than §1's real jobs, because this is lod 0 with no seams.

**That meets webgpuquest's rule, on the job as that rule stated it.** It is not yet the job the viewer runs:

| still missing | why it could change the answer |
|---|---|
| `'adaptive'` above lod 0 | per-brick rules cost 2–4× `'any'` on the CPU, mostly sorting; §5 has an idea |
| Colour | can add 6–200% on the CPU, and it's the hard part (§2) |
| Seams, poses, pages | routine, but a real share of the work |
| Morton order, per-chunk placement | a prefix scan, not run; the page's words rely on record order |
| Drawing at the same time | two contexts on one GPU. 256 chunks is 8–21 ms of GPU, so it must come in slices. **The real unknown** |
| Other GPUs | a 30-core M2 Max is a very good place to be. A weak integrated GPU may not beat its CPU. Software, below, is about level with JS |

In the other direction, there's headroom: this kernel is the slow algorithm. A frontier that descends only into non-empty cells would skip what `expandChunk` skips, and on terrain most of the invocations do nothing.

### Readback: why the renderer can stay

| world | records read back | Chrome | Safari | per chunk, Chrome / Safari |
|---|---:|---:|---:|---:|
| kit D=16 | 46 MB | 9.6 ms | 22 ms | 0.04 / 0.09 ms |
| gyroid D=11 | 6.2 MB | 1.7 ms | 4 ms | 0.006 / 0.016 ms |
| caves D=12 | 3.6 MB | 1.0 ms | 2 ms | 0.004 / 0.008 ms |

That's about 4.8 GB/s in Chrome and 2 GB/s in Safari on unified memory, and these are 8 bytes a record (the chunk's index comes along for the oracle), so a real job's would be half. A discrete GPU over PCIe will be slower, and Molenaar & Eisemann's 192.8 ms is the warning (going the other way, in a much larger structure). On dense chunks in Safari the readback costs more than generating them, but it's still about 5% of what the job takes in JS.

### Interning with 32-bit atomics

The paper needs 8-byte atomics because its items live in the table, and a reader might see one half-written. WGSL has no 64-bit atomics, but we don't need them. Candidates are already in a buffer, written by an earlier dispatch, and the table holds indices into it, so comparing reads immutable words:

```wgsl
let r = atomicCompareExchangeWeak(&table[h], 0u, i + 1u);
if (r.exchanged) { leader[i] = i; return; }      // this candidate is the first of its kind
if (r.old_value == 0u) { continue; }             // a weak CAS may fail spuriously
let j = r.old_value - 1u;
if (same(i, j)) { leader[i] = j; return; }       // keys are immutable
h = (h + 1u) & p.mask;
```

**Safari won't compile that.** Your run is what found it. WebKit's generated Metal helper instantiates a result struct with `decltype(compare)`, which comes out as `thread unsigned int`, and Metal refuses a field with an address space. It's in the helper and not in how this kernel calls it, so I'd expect any CAS to fail in Safari 27.2, though only this one was tried. I found WebKit's commits on that helper, and no report of this failure. It looks worth filing (§10).

So here's a version with no CAS, which is the one to build on. Insert holds an item and walks:

```wgsl
let seen = atomicLoad(&table[h]);
if (seen != 0u && same(item, seen - 1u)) { return; }     // your key is here
let old = atomicExchange(&table[h], item + 1u);
if (old == 0u || same(item, old - 1u)) { return; }       // an empty slot, or your key
item = old - 1u;                                         // a different key: it's yours to carry
h = (h + 1u) & p.mask;
```

Then a read-only pass, once all that's over: each candidate walks from its hash to the first slot with its key, and that occupant is the leader. Why it's right with no locks:

- Slots never go empty once filled, and an item only moves forward along a path it was already on, so no gap ever opens between a key's hash and its place.
- A key is dropped only on seeing a copy of itself, and a swap moves that copy into a hand, never loses it. So every key survives.
- Races can leave a key in two slots, but search takes the first, and the table is frozen by then, so every candidate with that key names the same leader.
- Each candidate fills at most one empty slot, so a table of 2n never fills up.

That argument is mine, and it's backed by the oracle and two mutants, not by a proof anyone has checked. Both are held to `createStore`'s intern: the same number of unique keys, each candidate pointing to a winner with its own key.

| world, level | candidates | unique | JS, M/s (Safari) | exchange, Safari: fence / stamp | exchange, Chrome: fence | CAS, Chrome: fence |
|---|---:|---:|---:|---:|---:|---:|
| hills, 1 | 4,000,000 | 26 | 23 | 571 / 1,020 | 571 | 421 |
| hills, 3 | 1,969,183 | 22,731 | 22 | 394 / 996 | 532 | 419 |
| gyroid, 3 | 1,063,927 | 48,564 | 19 | 266 / 822 | 332 | 313 |
| kit D=16, 1 | 4,000,000 | 249 | 21 | 500 / 934 | 541 | 455 |
| caves, 1 | 4,000,000 | 122 | 22 | 571 / 1,113 | 519 | 342 |
| caves, 3 | 1,733,971 | 97,457 | 21 | 433 / 1,067 | 482 | 394 |

M/s throughout. The fence includes clearing the table, which is why it reads about half the stamp. **Giving up the CAS costs nothing, and heavy duplication doesn't hurt**: 4M candidates fighting over 26 slots ran as fast as 2M over 22,731, because a key that's already there only reads. The paper's insert benchmark found high load helping too. On SwiftShader exchange is the slower of the two (about 34 M/s against 56), so that's a hardware result.

Not done, and needed for a real build: merging with an existing store, growing the table, and handing out ids. Allocating a level after the levels below it keeps ids children-first. The winner of a group is a race, so ids would differ from run to run unless each group takes its lowest candidate (an `atomicMin`, not yet tried).

### Point walks

Root to voxel, 2M surface points repeated 32× in one pass, held to `store.query`: **0.08–0.28 ns a walk warm in Chrome, and 0.12–0.36 ns in Safari**. That's about 3–12 billion a second. JS takes 73–141 ns on V8 and 30–58 ns on JavaScriptCore, so Safari's JS is more than twice as fast here. The 32 repeats mean the caches are warm, so treat the GPU figure as a ceiling: the first pass of 64M walks took 13–39 ms. Even so, "how many queries can actors afford?" is not the limit on the GPU.

### Do the oracles work?

Mutants, each caught:

| mutant | caught by |
|---|---|
| `+z` border reads the wrong neighbour | job: bad chunks |
| `+z` mask bit set as `−z` | job: bad chunks |
| point walk stops a level short | point: 94,725 wrong |
| key compare reads only the level | intern: wrong key, and winners ≠ unique |
| a lost CAS still claims itself | intern: 200,000 winners, 12 unique |
| exchange: a displaced key is dropped | intern: wrong keys, winners ≠ unique |
| exchange: search takes the first slot, unread | intern: wrong keys, winners ≠ unique |

And an accident: a fence copying from a buffer without `COPY_SRC` made validation reject every command buffer. Nothing ran, the clocks read beautifully fast, and every oracle went red. A rejected submit now fails the probe.

One mutant survived, and it's useful to know why: a key compare that skips only the last word never fired. Keys that differ must also collide in the table for the compare to matter, so a compare missing one word is nearly invisible at a low load. A real test needs a table small enough to force collisions.

### CI

webgpuquest worried about headless WebGPU. It works on SwiftShader, exactly, though getting the flags right took a few tries:

```
--headless=new --enable-unsafe-webgpu --use-webgpu-adapter=swiftshader
--use-angle=swiftshader --enable-unsafe-swiftshader --use-gpu-in-tests
```

Without the ANGLE flags and `--use-gpu-in-tests`, the first `mapAsync` aborts. With `--disable-gpu`, there's no adapter. The quick run takes 15 s, with 0 bad results, and its speed is about JS's (5.4 and 3.8 ms a chunk), so a software adapter is a real test bed and a usable fallback. Only macOS was tried; other platforms have their own flags.

**The platform, for the record:**

| this machine | Chrome 156 | Safari 27.2 | Firefox 159 |
|---|---|---|---|
| largest binding | 4 GiB | 2 GiB | 2 GiB |
| invocations a workgroup | 1,024 | 1,024 | 1,024 |
| `timestamp-query` | yes | yes | offered, reads 0 |
| `subgroups` | yes | **no** | **no** |
| `atomicCompareExchangeWeak` | yes | **won't compile** | yes |
| adapter and device in a worker | yes | yes | yes |
| time from submit to a mapped result, doing nothing | 0.4 ms | not yet measured | **99 ms**, or 4 ms with empty submits |

- Chrome since 113, Safari since 26 on all its platforms. Firefox since 141 on Windows and 145–147 on Mac, with Linux still Nightly as of the status wiki's 2026-10-02 edit.
- WGSL has i32, u32, f32 and optional f16: no 64-bit types. Atomics are u32 and i32.
- Default limits are 128 MiB a binding and 256 invocations a workgroup.
- At 36 bytes a node, the default binding holds 3.7M nodes: the D=12 caves (61 MB) fit, a 24M-node lattice doesn't unless the adapter allows more.
- A worker can get a device in both browsers (checked), which plan A needs. No dispatch has been run from one yet.

### Firefox: exact and just as fast, behind a poll you can beat

Your two runs in Firefox 159: **every kernel exact on all five worlds, and CAS compiles there.** The short-pass times are a different matter. The fence reads 100 ms for 64M walks and for one batch of jobs alike, and timestamps read 0, so the ratios the page prints in Firefox mean nothing. Mozilla's [bug 1870699](https://bugzilla.mozilla.org/show_bug.cgi?id=1870699) describes a timer polling all devices ten times a second, and the second run tested that directly:

| fence on an empty pass | Firefox |
|---|---:|
| straight after the last one | 99 ms |
| after waiting 37 ms first | 63 ms |
| with an empty `queue.submit([])` every 2 ms | **4 ms** |

99 − 37 = 62, so it is a fixed 100 ms tick. And the submits beat it, as [bug 2008103](https://bugzilla.mozilla.org/show_bug.cgi?id=2008103) suggested.

To read speed through the tick, the page runs 64 batches in one pass. That's 0.5–1.4 s, so the tick can add up to 100 ms and these are floors:

| world | JS, ms / chunk | chunks / s, Firefox | × 4 ideal workers | chunks / s, Chrome, same pass |
|---|---:|---:|---:|---:|
| hills D=12 | 9.23 | 11,800 | 27 | 12,200 |
| gyroid D=11 | 4.25 | 24,100 | 26 | 24,600 |
| kit D=14 | 2.67 | 31,500 | 21 | 34,600 |
| kit D=16 | 2.71 | 30,600 | 21 | 34,600 |
| caves D=12 | 7.18 | 13,700 | 25 | 15,100 |

**So all three browsers are level on the GPU.** The kernel is the same speed, on the same hardware, whichever translator it went through. Firefox's higher multiples come from its JS, which is the slowest of the three here (interning at 10 M/s against 20).

**The fix for a GPU worker** is to measure the fence on an empty pass at startup and, if it reads high, submit empty work every couple of milliseconds, only while jobs are waiting. There's no browser sniffing, it costs Chrome nothing (0.9 ms pumped against 0.4), and it stays harmless if Mozilla replaces the timer. What the empty submits cost the CPU isn't measured, and intern and point walks in Firefox haven't been read at all, as they aren't in the long pass.

## 5. Two ideas this suggests (not built)

**The kept-cell mask, memoized.** `'adaptive'` sorts a brick's cells by count on every occurrence, in every job. But CLAUDE.md already rests on the fact that *a brick's cells are a function of its DAG node and lod*. So the choice can be computed once per (node, lod), as a 512-bit mask, 64 bytes. A GPU job then becomes "for this brick, look up what's kept, then test faces", with no sort on the GPU at all. §1's table says bricks repeat (caves: 512 in a chunk, 110 distinct), and across a view they'd repeat more. **It would help the CPU job as well, and it's a change you could take with no WebGPU in the picture.** How many masks a view needs isn't measured.

**Exact count comparisons without f64.** If the masks are made on the GPU after all: a positive double's bit pattern sorts in the same order as its value, so counts stored as two u32 words compare correctly, lexicographically. Ties break on `TIE_RANK` as now, so the order would stay byte-exact.

## 6. An architecture to argue with

```
          today                                 proposed first step

 streamer ── job ──▶ StreamPool                 streamer ── job ──▶ StreamPool
    ▲                  │  4 JS workers             ▲                  ├─ JS workers (fallback, colour)
    │                  ▼                           │                  └─ GPU worker: a batch of jobs,
    └── records ── results                         │                     dispatch, readback
          │                                        └── records ── results
          ▼                                              │
   WebGL2 upload + draw                                  ▼
                                                  WebGL2 upload + draw  (unchanged)
```

**(Recommended) A: the GPU as a chunk worker.** A worker owns a `GPUDevice` and takes the same jobs, batched, and returns the same buffers. `stream-core.js` doesn't change, the renderer doesn't change, every frame invariant stands, and with no adapter the JS workers carry on. Every test that holds a frame to its bytes still means what it means, because the records are the same bytes. That's why I'd take it over anything grander.

**B: a WebGPU renderer as well**, later and only if readback or upload proves to be the limit. It removes the copy, but needs a WGSL twin of `GLSL_DECODE`, `GLSL_ATTR`, `GLSL_RAY` and `GLSL_RAY_ATTR`, and WebGL2 becomes a second renderer. Nothing measured asks for it. Rendering is already fast.

**C: GPU-driven everything** (Aokana's shape): compute raster, Hi-Z, visibility buffer. A different engine. I'd say no unless the benches change their minds.

**What A runs into next: our own budgets.** From `stream-core.js:449`:

| budget | value | at 60 Hz |
|---|---:|---:|
| `maxInstalls` | 32 a frame | **1,920 chunks a second** |
| `uploadBytes` | 8 MB a frame | 480 MB a second |
| `installMs` | 1 ms a frame | |
| `resultLimit` | 64 jobs | |

The workers do 90–1,500 chunks a second, so these have never been what binds. The kernel does 12,000–32,000. A cut holds at most 1,024 chunks, so a whole view could be regenerated in tens of milliseconds, and most of the frame-time cost would be getting it into WebGL2. `bufferData` is on the main thread, and that's the next thing to measure. It may be that A's real benefit isn't "more chunks a second" but "a job's latency is 1 frame", which is what flying and clicking feel like.

**Firefox needs one small thing.** A 100 ms poll would make a click wait six frames, but empty submits while jobs are waiting bring it down to 4 ms (§4).

**What it buys beyond flying.** realtimecsg.md's edit-the-part sweep dirties 1,248 chunks, about 9 s across four workers. At the rates above that's about 40–100 ms of GPU, an estimate at lod 0 with no colour. A break on the ground is 72–101 ms and 5–6 frames, for 11–14 chunks (your `?editbench`), and how much of that is jobs is what this would find out.

## 7. Actors

### Things the DAG makes different

1. **Collision doesn't need chunks.** Every worker holds every node (`storeView`), whatever's on screen. So the reason in your answer to occlusion.md Q5, keeping hidden chunks resident because physics and entities would need them, doesn't apply: an actor can walk behind a hill, or a kilometre away, with no chunk resident anywhere. universekit.md §6 got this right. Only a universe with regions changes it.
2. **A box query needs no counts or classes.** EMPTY is the only id that holds nothing, so a non-empty node lying wholly inside the box answers yes at once. That also avoids the float64 trap (`isFull`).
3. **Geometry is shared. Everything else isn't.** A node stands in millions of places, so anything per-place can't live on a node: visited sets, scent, flow fields, which actor is standing here. **Those need their own sparse structure keyed by place.** This is the trap I'd expect to hit first. (One refinement, from [dagconvolutions.md](dagconvolutions.md) §7: a per-place value *can* share if it's a function of a finite neighbourhood, like a truncated distance. Goal-dependent data still can't.)
4. **An actor isn't CSG** (realtimecsg.md §7). A moving body is its own small DAG with a transform. A kit part or a specimen is already one: `expandChunk` makes its records once, and it's drawn many times.

### What a query costs on one thread

| world | nodes | point | box 1×2×1 | box 16×32×16 | box 256×512×256 | swept 8 voxels |
|---|---:|---:|---:|---:|---:|---:|
| hills D=12 | 228,490 | 58 ns | 3.0 µs | 3.5 µs | 4.2 µs | 11.8 µs |
| kit D=14 | 6,261 | 77 ns | 3.8 µs | 4.2 µs | 4.5 µs | 9.5 µs |
| kit D=16 | 6,990 | 85 ns | 4.4 µs | 4.8 µs | 5.1 µs | 11.3 µs |
| caves D=12 | 1,764,273 | 114 ns | 3.2 µs | 3.7 µs | 4.3 µs | 11.4 µs |
| clay D=20 | 12,985 | 98 ns | 3.8 µs | 4.1 µs | 4.4 µs | 13.1 µs |

**Size barely matters**: a box 256 times wider costs 15–40% more, and world size hardly shows. These are points near a surface; the box walk is plain and starts from the root, so a walk that starts at the box's enclosing node should do better.

So, with half a frame of one worker (8 ms), estimated from these:

| kind of actor | queries a tick | cost | how many |
|---|---|---:|---:|
| walker with full swept boxes | 3 sweeps | ~35 µs | **~230** |
| simple walker or flier | 16 point probes | ~1.6 µs | **~5,000** |
| GPU swarm | 16 probes a tick | 5 ms of GPU | **millions on paper** |

*Measured since, in [actors.md](actors.md) §5:*
- The walker estimate held. Walkers with exact swept boxes cost 15–32 µs, so 250–530 fit in 8 ms.
- The flier estimate was 3–8× too high. A flier whose moves are swept exactly needs box probes at 3–6 µs each, not points at 100 ns. It costs 6–14 µs a tick (2–14 with a room cache), so 600–1,500 fit in 8 ms.
- Point probes stay right for things that really are points.

The swarm's limit isn't collision. It's getting a million positions into WebGL2: 32 bytes each is 32 MB a frame, about 7 ms of readback in Chrome and 16 ms in Safari, and four times the upload budget. Under plan A, I'd guess around 100K. Past that is where plan B would start to earn its keep.

### Drawing them: there's a slot for it

`renderView` does raster, then the occlusion queries (`stream-viewer.html:2521`), then `markTraced` (`:2536`), then the ray pass, bounded by the raster's depth. So **an actor drawn in the raster target between those two lines composites with raster and ray alike, with no new code in the ray pass**:

- After the queries, because a chunk hidden only by an actor must not be skipped: when the actor moves it would leave a hole for a frame or two.
- Before the mask, because `markTraced` reads depth, so the ray pass stops at the actor.
- With no actors the frame is byte-for-byte the same, so the frame-comparison suites are unaffected. CLAUDE.md's rule that edit mode's drawings stay out of `renderView` was about things that aren't in the world. An actor is.

One draw per actor at about 2 µs of submission (your bench) is 2 ms per 1,000.

### Navigation, and a correction to my own note

realtimecsg.md §7 said "connected components aren't a function of a node, since whether two voxels connect depends on everything around them, so this is a flood fill, not a memoized walk". True of the world's components, but most of the work is memoizable:

- **A 16³ node's own air components, and which face cells each touches, are a function of the node.** One flood per unique node.
- **Which components join across a shared face is a function of the pair of nodes** (and the axis). Memoize it like a BDD apply.
- **What's left is a union-find over places**, which is the part that doesn't scale.

Checked against a dense flood at D = 8 (component count and largest size) on hills, gyroid, kit and caves.

| world | 16³ places | unique | pairs asked | unique pairs | whole world | air components | largest, % of air | summaries |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| hills D=12 | 16.8M | 71,991 | 50.1M | 298,102 | 9.3 s | 1 | 100 | 213 MB |
| gyroid D=11 | 2.1M | 16,617 | 6.2M | 69,150 | 2.0 s | 2 | 50 | 49 MB |
| kit D=12 | 16.8M | **84** | 50.1M | **8,604** | 3.9 s | 4,914,561 | 99.8 | < 1 MB |
| caves D=10 | 262K | 10,647 | 774K | 42,532 | 1.0 s | 15 | 99.92 | 31 MB |
| caves D=12 | 16.8M | 358,778 | 50.1M | 1,491,177 | 39.8 s | 2,830 | 99.8 | 1,058 MB |

Reading it:

- **The kit is the DAG's dream**: 84 unique 16³ nodes for 16.8M places, and floods totalling 17 ms. Most of its 3.9 s is the union-find. It also has **4.9 million sealed air pockets**, which is 0.2% of its air. An actor spawned at random can land in one. That's worth knowing before spawning anything.
- **The caves' 99.8% is mostly sky**, so it doesn't say whether the chambers connect to it. What it does say is that 2,830 pieces of air aren't connected to the largest. caves-plan counts 1,428 connected chambers by its own graph, and tying the two together, chamber by chamber, is a cheap check this now makes possible.
- **A flood is about 80 µs, per unique node**, and that's a natural compute job.
- **An edit adds one 16³ node on its path**, so one more flood and a handful of joins. Splitting a component when a wall goes up is the hard direction; that's decremental connectivity, and it's not solved here.
- **The memory is naive**: 3 KB of face labels a node. Most nodes have one component, so a bitmask would do. At 1 GB for the caves, this matters.
- **Not done: going up.** Union-find over places can't reach kit D = 16 (2³⁶ places). A summary of a level-k node (its boundary partition) composed from its children, memoized up the DAG, would. It's the natural next question, and I don't know how big those boundaries get.

From there, the navigation layers would be:

| layer | what | for whom |
|---|---|---:|
| reachability | the summaries above | "can I get there at all?" and spawning |
| coarse route | A* over a graph of components (HPA*'s idea) | walkers, fliers |
| flight | octree A* over empty nodes: an empty node is a free corridor at any scale | fliers |
| local | flow fields per chunk, in a compute dispatch | crowds |
| steering | Boids, ORCA, position-based crowds | swarms |

A conjecture for the flow fields: **a field inside a chunk toward one of its faces is a function of that chunk's nodes**, so copies in a kit could share them, the same trick again. Not measured.

### One, two, N

You said that once you go past one, you can handle any N. **For the code, yes, and it's the right way to build it. For the budget, no.** Going from one to two is where all the structure appears, and past that nothing new does:

| what appears at N > 1 | how to build it so that any N works |
|---|---|
| Who goes first? | Ticks read last tick's state and write the next, so order can't matter. **A test can shuffle the actors and demand the same bytes** |
| Do they meet? | A sparse index by place (§7's third point), or 1,000 actors is a million pairs. Its oracle is the brute-force pairs |
| Storage | Arrays per field, not objects, from the first line: JS is faster, and the same arrays become a GPU buffer |
| Bodies | Shared. Twenty actors of a type are one small DAG expanded once |
| The player | Just another actor, with its input coming from the keys, so there's no special case |

But each actor still costs something per tick, and those costs add up (estimates from the measurements above, half a frame of one worker):

| N | what it takes |
|---:|---|
| up to ~200 | full swept collision on one worker, one draw each (0.4 ms). Nothing clever |
| up to ~5,000 | cheaper probes for most, or more workers, and drawing starts to matter (10 ms at 2 µs a draw, so they'd need batching) |
| past that | compute shaders and batched draws, which is where this doc's first half meets its second |

The cheapest thing N can buy is the same trick the world already uses: **a cut for actors**. Actors near the eye tick every frame with full collision, and far ones tick rarely with probes, or as a statistic until you arrive. Nobody can see the difference, and the budget follows the screen rather than the population. How that squares with a world where things keep happening out of sight is a design question for when we talk about types.

So: several actors from the first commit, all through one code path, and the N you can afford is a number we measure, not a rewrite.

### Keep it testable: fixed point

The repo's discipline is an exact oracle, and GPU floats don't offer one. **(Recommended)** Positions and velocities in int32 fixed point, ticks that read last tick's state and write the next (no atomics, no order dependence). Then a WGSL tick and a JS tick can match byte for byte, as `classify` and `classifyCPU` do, and an actor's step can be replayed like the edit log. It also sidesteps the ray pass's float32 limit near D = 20.

## 8. Diggers: where CSG and actors meet

You came to this through real-time CSG, so here's an actor that edits. Each tick it walks one voxel and breaks the voxel underfoot, on flat ground at D = 20. 20 ticks, run as fast as they'd go. If a tick is 100 ms, each actor makes ten edits a second:

| actors | spread | µs an edit | new nodes an edit | bytes an edit | lod-0 chunks dirtied, per tick | nodes made | prune keeps |
|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | | 11 | 14.8 | 533 | 1 | 316 | 65 |
| 100 | 512² | 3.7 | 12.2 | 441 | 52 | 24,519 | 819 |
| 100 | 16K² | 2.8 | 12.2 | 441 | 100 | 24,506 | 1,309 |
| 1,000 | 512² | 2.7 | 11.7 | 420 | 70 | 233,419 | 4,064 |
| 1,000 | 16K² | 2.9 | 11.8 | 423 | 988 | 235,167 | 9,813 |

**The graph half is nothing.** A thousand diggers at ten edits a second each cost about 30 ms a *second*. There's no need to edit on the GPU at this scale; that's only for brushes the size of Molenaar & Eisemann's.

What breaks is everything around it:

1. **The transaction.** "While an edit is open, nothing else is dispatched" (`stream-core.js:411`), and an edit holds all its results for one flip. With a world under constant edit, an edit is always open: **flight jobs starve**, and every flip waits for a group spread over wherever the actors happen to be. One root per frame was the right call for one player clicking. It needs rethinking for a world that never rests, perhaps a world tick (5–10 Hz) with a dispatch quota, or per-region flips. `oneRoot` is the invariant that would have to move.
2. **The job rate.** 988 chunks a tick is 9,880 jobs a second at lod 0, about 2.5 s on four workers for every 100 ms tick. That's impossible on the workers and borderline on the kernel (30–80 ms). Far actors are at coarse lods, where realtimecsg.md found 96% of jobs at lod 2+ change nothing, so the true number is lower. Only a simulation with the real cut can say.
3. **The garbage.** Each edit leaves 420–530 bytes, and **only 2–4% of the nodes made by 1,000 actors are still reachable** (with no undo history holding the rest). At 1,000 edits a second that's about 1.5 GB an hour, and at this table's 10,000, ten times that. `prune` itself is cheap (1.3 ms for 235K nodes). But it renumbers every id, so every stamp, every cache entry and the undo history all move, and workers would need the new keys. A free list breaks children-first. Molenaar & Eisemann have only a button and a pause. This is an open design question, not a detail.
4. **Who sees what.** An actor should read the log's root like the aim does, so it can't stand on a floor already broken. That means for a few frames it's visibly falling through a floor still drawn. Probably fine, but it's a choice.

Saving stays where it was, too: edit mode's worlds can't yet export.

## 9. A strawman order

To argue with. Each step can stop the whole thing.

| # | step | gate |
|---:|---|---|
| 0 | ~~The probe in Safari~~ **Done: rates level with Chrome, device in a worker works.** Any other machine you have is still worth a run | Passed on this Mac |
| 1 | ~~CPU quick wins: solid-brick skip, boundary walk, memoized kept masks (§5)~~ **Built 2026-11-07** ([job-speed-log.md](job-speed-log.md)): shells for full nodes, masks per node, a cached seam test; 4–12× uncoloured, exact. With colour, colour is now most of the job | They help everyone, so the GPU's real margin gets measured against a faster JS |
| 2 | `gpu-core`: the full colourless job in WGSL (frontier, `'adaptive'` through masks, seams, poses, scan), held to `expandChunk` **byte for byte**, every lod, every world | Still ≥ 10× |
| 3 | The GPU worker, `?gpu=1`, real flights with colour left to JS | **Frame time holds while jobs run.** Measure `bufferData`, raise budgets |
| 4 | Colour on the GPU, where fields allow, under a ±1-step oracle | Your call on giving up exact words |
| 5 | `actor-core.js`, pure, fixed point: **several actors** through one code path, on real worlds, drawn in the raster slot | It feels right; tick against a dense oracle; shuffled order gives the same bytes |
| 6 | Navigation: reachability, then coarse routes | Summaries fit in memory |
| 7 | Swarm in compute, with a JS twin | Readback and upload hold |
| 8 | Diggers: the transaction, then GC | Only after you've seen 5 |
| later | GPU world builds; plan B | Only if something asks for them |

Steps 2–4 and 5–7 are independent: actors don't need WebGPU to start, and you could do either first.

## 10. Questions for you

### Your answers (2026-11-07)

- **Q3, faster worlds or living ones:** living, and multiple from the start: "once you go > 1 then you can handle any N". See "One, two, N" in §7.
- **Q4, what's an actor:** each character is an actor, and there'd be several. Types come later.
- **Q1, reporting the CAS failure to WebKit:** no need, since nothing depends on it. It's noted in project memory.

The rest stand. Q5 (do they walk?) is part of the types talk.

### The questions

1. **Should the CAS failure go to WebKit?** It's a small, clear report, and a minimal shader would confirm "any CAS" first. Nothing here depends on it now, so it's only worth doing if you'd like it fixed. Say so and I'll write it up for you to file.
2. **What other GPUs do you care about?** The probe page runs anywhere (`npm run serve`, `/experiments/compute-probe.html`, press run). An M2 Max is the best case. If this must run well on a weak integrated GPU, plan A's fallback does a lot of work, and that argues for step 1 before step 2.
3. *Answered above.* **Which first: faster worlds or living ones?** Compute jobs make flight and edits faster. Actors make a different kind of thing. They don't depend on each other.
4. **What is an actor, for you?** A few characters with behaviour, a flock or swarm in the thousands, a crowd of millions, or diggers and builders that change the world? These have very different costs (§7, §8). Are they voxel-bodied (kit parts, specimens), and do they turn freely or in 90° steps?
5. **Do they walk?** Your edit mode decided on flying, no gravity. A walker needs gravity and step-up, and a world with floors: kit streets, caves, flat ground. Fliers need none of that, and are a smaller first step.
6. **Would you give up exact colour words** for GPU colour, under a ±1-step oracle? Or keep colour on the CPU, at the price of the job's largest remaining cost? *You asked how different they'd be. §2, "Colour in float32", measures it: one step is 1/63 of a channel, about 1 word in 100,000 on good hardware, and most worlds' fields look exact. So the question is now narrower: a ±1 oracle for the sin and cos shapes, or keep them in JS?*
7. **Do diggers matter?** That reopens the paused editor work (realtimecsg.md §11.8), and changes the streamer's transaction. I wouldn't start there, but if the vision is a world that its inhabitants reshape, it should steer early choices.
8. **Does this replace universekit's question,** or join it? A universe with regions changes §7's "every worker holds every node", and a universe with actors is a bigger idea than either.
9. **WebGPU as a requirement or an accelerator?** Plan A keeps it an accelerator: no adapter, same world, slower. A swarm in the millions would make it a requirement. So would plan B.
10. **Is the small original result worth pursuing?** Connectivity through hash-consed summaries and a level-synchronous 32-bit hash-cons both look unusual. Are they just means to an end here, or something you'd want to write up? It would change how carefully I'd check the literature, which so far has been a search, not a survey.

## How far to trust this

| | |
|---|---|
| **Exact, repeatable** | every oracle result, node and record counts, unique counts, components |
| **Measured, one machine** | all GPU times: Chrome 156 and Safari 27.2, M2 Max, 30-core GPU, load average 2–5, median of 7 passes; JS on one thread, load 2–5, except §2's two build times, taken at a load near 10 |
| **Under the clock's floor** | anything under about 1 ms on the fence, which has a floor near 0.7 ms and counts intern's table clear. Short passes' stamps run well under it, so I've quoted fence times where it matters |
| **Estimates, mine** | 40–100 ms for the part sweep, actors per worker and the N tiers in §7, ~100K in a swarm, 1.5 GB an hour |
| **Emulated, not run on a GPU** | §2's colour in float32: transcendentals rounded or perturbed in JS, plain arithmetic left float64, WGSL's error bounds from memory |
| **Not checked by anyone else** | the exchange protocol's correctness argument (§4) |
| **Not read** | Firefox's short passes, intern and point walks, which sit behind its 100 ms poll. Its job rates come from a long pass, so they're floors |
| **Not run** | any other GPU, a frame being drawn during jobs, a dispatch from a worker, any real viewer integration |

## References

**Read in full:** Molenaar, Eisemann. [Editing Compact Voxel Representations on the GPU](https://doi.org/10.2312/pg.20241310). Pacific Graphics 2024. Code: [GPU-SVDAG-Editing](https://github.com/mathijs727/GPU-SVDAG-Editing).

**Read in part:**

- Fang, Wang, Wang. [Aokana: A GPU-Driven Voxel Rendering Framework for Open World Games](https://arxiv.org/abs/2505.02017). 2025. About two thirds.
- W3C. [WGSL](https://www.w3.org/TR/WGSL/) and [WebGPU](https://www.w3.org/TR/webgpu/). Candidate Recommendation Drafts, 2026. The types, atomics and limits sections, some through an extract. Checked against what the adapter reports here.
- [WebGPU implementation status](https://github.com/gpuweb/gpuweb/wiki/implementation-status), edited 2026-10-02.

**Abstracts or search results only; check before relying on them:**

- Careil, Billeter, Eisemann. [Interactively Modifying Compressed Sparse Voxel Representations](https://doi.org/10.1111/cgf.13916) (HashDAG). CGF 2020.
- van Dijk, van de Pol. [Sylvan: multi-core framework for decision diagrams](https://link.springer.com/article/10.1007/s10009-016-0433-2). STTT 2017.
- Hegeman, Wöltgens, Wijs, Laarman. [Compact Parallel Hash Tables on the GPU](https://arxiv.org/abs/2406.09255). 2024.
- Merrill, Garland. [Single-pass Parallel Prefix Scan with Decoupled Look-back](https://research.nvidia.com/publication/2016-03_single-pass-parallel-prefix-scan-decoupled-look-back). NVIDIA 2016. And [GPUPrefixSums](https://github.com/b0nes164/GPUPrefixSums).
- Jeong, Whitaker. Fast Iterative Method for eikonal equations. SIAM 2008. Huang, Chopp. [Improved FIM for GPUs](https://arxiv.org/abs/2106.15869). 2021.
- Conijn. GPU crowd simulation on multi-layer 3D environments, TU Delft thesis. The file wouldn't load; title and author from a search snippet.
- Gustafsson on Teardown: [Software Engineering Daily, 2025](https://softwareengineeringdaily.com/2025/01/02/teardown-and-voxel-based-rendering-with-dennis-gustafsson/). Architecture, not collision internals.
- Plugins: [Nav3D](https://github.com/darbycostello/Nav3D), AeroNav 3D, LCM 3D Navigation (forum and product pages).
- WebKit's [`atomicCompareExchangeWeak` support](https://github.com/WebKit/WebKit/commit/12712ac1de89eec1221f96b462cf4fd770fb9ea1) and a [January 2024 fix](https://lists.webkit.org/pipermail/webkit-changes/2024-January/296086.html) to the helper. Neither mentions this failure.
- Mozilla bugs [1870699](https://bugzilla.mozilla.org/show_bug.cgi?id=1870699) (the poll timer) and [2008103](https://bugzilla.mozilla.org/show_bug.cgi?id=2008103) (its latency, and a submit polling). Both of those are confirmed by your runs (§4); I didn't read the source.

**From memory, not looked up this time:** Bryant, BDDs (1986). Kämpe et al., SVDAG (2013) and Villanueva et al., SSVDAG (2016), both also cited by Molenaar & Eisemann. Ashkiani et al., SlabHash (2018), same. Botea et al., HPA* (2004). Treuille et al., Continuum Crowds (2006). Reynolds, Boids (1987). van den Berg et al., ORCA (2011). Weiss et al., position-based crowds (2017). Brewer, "Getting Off the NavMesh", GDC 2015.

## Reproduce

```
node experiments/compute-sketch.mjs                 # a–f, ~6 min, oracle first
node experiments/compute-sketch.mjs --only=a        # the oracle, ~5 s
node experiments/compute-sketch.mjs --gpu --only=z  # the probe in headless Chrome, ~2 min
node experiments/compute-sketch.mjs --gpu --only=z --swiftshader   # software adapter, ~15 s
node experiments/colour-f32.mjs                     # §2's colour in float32, ~3 s
```

For Safari, `npm run serve`, open `/experiments/compute-probe.html` and press run.

The sketch measures job times, so run it on an idle machine. Mutants ran as an edited copy of the page under `--page=<file in experiments/>`, and aren't kept. One change outside the sketch: `launchChrome(chrome, gpuFlags)` in `test/browser/harness.js`, with the old flags as the default.
