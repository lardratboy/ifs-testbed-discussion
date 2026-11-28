# Real-time CSG: geometry that changes while you fly (a what-if, 2026-11-05)

*You asked: "let's discuss what it would take to make geometry dynamic - the ability to add and subtract voxels in realtime. this is just a what if discussion/deep dive on how we could add runtime modified graphs. Big question is can we do csg?"*

This is a discussion, not a plan. Nothing in the engine changed. To replace guesses with numbers I wrote one Node-only sketch, [experiments/csg-sketch.mjs](../experiments/csg-sketch.mjs), which adds the missing operations beside `dag-core.js` without touching it, and holds them to a dense oracle before it measures anything. My recommendations are marked. §9 is the questions only you can answer. **You've since answered the first: it's for sculpting with simple brushes, so §10 redoes the plan around that. Then you answered §10.7: mostly Minecraft-style block editing, so §11 narrows it again, and its order is the current one.**

## The short version

- **Yes, we can do CSG, and the DAG is unusually good at it.** A hash-consed voxel DAG is structurally a binary decision diagram, and booleans on those are a solved, memoized walk (Bryant, 1986). `dag-core.js` already has one of the three: `union`. Difference and intersection are the same dozen lines. They're exact, with none of mesh CSG's tolerance and non-manifold failures, because a voxel set is just a set.
- **An edit doesn't change the graph. It makes a new root.** Nodes are immutable, so an edit rebuilds the path from the brush up to the root and shares everything else. The old root stays valid, so undo is one assignment.
- **The cost follows the brush, not the world.** Carving a ball of radius 16 costs 71–122 new nodes and about 0.5 ms, in a 100K-node gyroid or the 1.76M-node caves alike. Radius 256 takes 35 million voxels out of the caves in 110 ms and 322 KB.
- **The graph isn't the bottleneck. The chunks are.** That radius-16 carve then asks workers for 37–63 chunk jobs, 700–1,700 worker-ms: about three orders of magnitude more than the edit. Most of that work is wasted: 76–86% of those jobs produce exactly what was already on screen. This is where the real engineering is (§3).
- **Two operations only a DAG can do cheaply:**
  - *Edit the part, not the place.* Cutting a hole in every copy of a kit part, all 104,709,753 of them in a D = 16 world, takes **1 ms** (§2.5).
  - *An exact cut across a whole world.* An oblique plane through 65,536³ of kit takes **10 ms** and 10K new nodes (§2.3).
- **What stays expensive or awkward:**
  - moving a whole kit by an unaligned offset (118× its nodes, §2.4);
  - booleans between two differently structured worlds (the result can have 38× the nodes, §2.2);
  - colour on added voxels, because the fields don't know about them (§5);
  - free rotation of a DAG, which isn't a DAG operation at all, only a resample (§2.4).
- **What would have to change:** a streamer that can swap a root without flushing, a job that names its root, a store that takes appended tails, and a colour field that knows about edits. None of it contradicts a decision already made. §8 has an order to do it in.

**Where these numbers come from.** Node 22, one thread, on your M2 Max, with the load average at 17–22 throughout (Chrome's GPU helper was at 640% CPU when I looked). So read the times as ratios, not absolutes. Node and voxel counts aren't affected. **No browser ran**: end-to-end latency, GPU upload, and what any of this looks or feels like are all unmeasured, and I say so where it matters.

## 1. What an edit is

A world today is `(store, root, D)`. Nodes are interned forever, and a node's id stands for one exact set of voxels. So you can't "change a voxel", because the node holding it may stand in 8.6 million other places ([binaryoutput.md §1](binaryoutput.md)). What you can do is build the node you wish you had:

```
   before                        after carving one voxel in the kit

   root ─┬─ a ─┬─ b ─┬─ c        root' ─┬─ a' ─┬─ b' ─┬─ c'      ← new: one node a level
         │     │     └─ d               │      │      └─ d       ← shared, same id
         │     └─ e                     │      └─ e              ← shared, same id
         └─ f                           └─ f                     ← shared, same id

   c stays in the store, unchanged, for every other place that uses it, and for undo.
```

This is path copying, the way persistent data structures work. It's what `graft` does today for the scatter world and the lattice. Four properties come free with it:

- **Sharing survives.** Only the path is new. Carving through a kit doesn't unshare the kit, and the 8.6 million other places are untouched.
- **Answers are canonical.** Equal voxel sets are equal ids, because an edit goes through `intern` like any other builder, and a solid block has one id however it was made. The oracle checks each boolean's result against `fromDense`'s id, and `(A − b) ∪ (A ∩ b)` comes back as **A's own id**. So stamping and un-stamping leaves no trace, and an edit that changes nothing is detected by `newRoot === root`.
- **Undo is a root.** A history is a list of root ids, and each step costs exactly the nodes it made.
- **Ids stay children-first**, because a parent is interned after its children. `createCounts`, `createClasses` and `prune` keep working. `createCounts.update()` took a median of under 0.01 ms a stamp.

## 2. Can we do CSG? Yes, in several forms

### 2.1 What I tested

Before any measurement the sketch checks, against dense byte grids at D = 7: union, intersection, difference, complement, field carve and add (a ball and a turned box), the half-space, shift at five offsets, and canonical ids. On the big worlds it checks `|A∪B| + |A∩B| = |A| + |B|` and `|A−B| + |A∩B| = |A|`, and the part edit's voxel loss against path multiplicities. All pass. This is a sketch's oracle, not the test suite the engine would need (§8).

### 2.2 World against world: booleans on two DAGs

The operation is union's sibling, memoized per pair of nodes:

```js
const rec = (a, b) => {
  if (a === EMPTY || a === b) return EMPTY;      // nothing left to subtract from
  if (b === EMPTY) return a;                     // nothing to subtract: keep a, unwalked
  if (a === FULL) return a;
  const k = store.levelOf(a);
  if (b === store.solid(k)) return EMPTY;        // the trap: see below
  const key = a * 67108864 + b, hit = memo.get(key);
  if (hit !== undefined) return hit;
  const c = ch[k];
  for (let o = 0; o < 8; o++) c[o] = rec(store.child(a, o), kidOf(b, o));
  const out = store.intern(k, c);
  memo.set(key, out);
  return out;
};
```

The bound is the number of reachable pairs: at most |A_k|·|B_k| per level, far fewer in practice. Both worlds must sit on the same grid, which is §2.4's problem.

| A | op | B | ms | pairs walked | nodes A / B | result reaches | voxels |
|---|---|---|---|---|---|---|---:|
| kit D=12 | ∩ | hills D=12 | 10 | 16,999 | 4,935 / 228,490 | 17,209 | 1,720,298,537 |
| kit D=12 | ∩ | sphere D=12 | 52 | 79,243 | 4,935 / 723,786 | 67,220 | 506,715,709 |
| kit D=12 | ∩ | gyroid D=12 | 307 | 372,392 | 4,935 / 302,334 | 274,321 | 348,151,081 |
| terrain D=12 | − | gyroid D=12 | 296 | 346,183 | 371,336 / 302,334 | 618,417 | 28,591,738,908 |
| caves D=12 | − | kit D=12 | 371 | 216,477 | 1,764,273 / 4,935 | 1,793,007 | 22,990,208,419 |
| kit D=14 seed 1 | ∪ | kit D=14 seed 2 | 208 | 257,975 | 6,261 / 6,221 | 235,733 | 128,494,200,216 |
| kit D=14 seed 1 | − | kit D=14 seed 2 | 345 | 342,131 | 6,261 / 6,221 | 236,766 | 81,935,742,096 |

Reading this:

- **A city cropped by a landscape takes 10 ms.** Booleans this fast could be a way of *building* worlds: at load, or live from the panel.
- **The result stays near the larger operand until two structures interfere.** The caves barely grow from carving a whole kit out of them (1.76M → 1.79M).
- **Two kits are the warning.** Two 6,000-node worlds make a 236,000-node result, **38× larger**. Their repeats don't line up, so almost every combination of the two is a new node, and that's the kit's whole economy lost. It's still only 345 ms, so it isn't a disaster. It's just no longer a kit-sized world.
- **The trap, which I hit.** My first version had no solid test, on the reasoning that a solid is an ordinary node and the walk is right without one. It was right and very slow: subtracting the half-space from the D = 12 caves took **1,294 ms and made 7,731 nodes**, walking everything under the plane's solid half just to come out empty. With the one-line test, **13.7 ms and the same voxels**. `union`'s comment in `dag-core.js` warns about exactly this.

### 2.3 A plane through everything: the half-space automaton

ifsandwhats.md §7 Q7 called the half-space automaton "an exact any-depth CSG primitive, which is rare". Here's what that's worth. A half-space `a·i ≤ c` is a DAG whose nodes are named by (level, residual), built with a memo on that pair, and it's tiny:

| world | normal | plane nodes | cut ms | new nodes | voxels left |
|---|---|---|---:|---:|---:|
| kit D=16 | 1,2,3 | 81 | 10.1 | 10,143 | 1,437,535,732,292 |
| kit D=16 | 37,61,101 | 2,137 | 369 | 225,856 | 1,479,955,312,816 |
| caves D=12 | 1,2,3 | 43 | 13.7 | 7,732 | 6,923,717,012 |
| caves D=12 | 37,61,101 | 1,212 | 12.6 | 9,528 | 7,387,423,494 |
| terrain D=12 | 1,2,3 | 47 | 3.3 | 2,199 | 11,608,406,698 |

**81 nodes describe an oblique plane exactly across 65,536³.** The cut's cost depends on the normal's arithmetic only where the content repeats: the kit at a messy normal costs 36× the simple one, and the caves don't care. So Q7's answer looks like "both": a source and a modifier. As a modifier it's the one brush that's cheaper as a DAG than as a field (§2.6), because a field brush has no memo and would walk the plane's whole area in the kit, with no repeats to save it.

### 2.4 Placing a brush or a world: what's free, what isn't

Booleans need both operands on one grid. There are four cases, in rising cost.

**Aligned to a power of two: nearly free.** `graft` already does this.

**The 48 turns of the cube: exists.** `store.transform(id, e)` is memoized. Turned copies are real nodes, though (a turned kit costs 8.8× its nodes, [universekit.md §5.7](universekit.md)).

**An arbitrary integer offset: possible, and it depends on the content.** A node of the moved world straddles 8 nodes of the source, so the memo is on 8 ids. Below the offset's lowest set bit the grids line up again, and the rest is free:

| world | nodes | offset | ms | new nodes | new ÷ nodes |
|---|---:|---|---:|---:|---:|
| kit D=14 | 6,261 | 1,0,0 | 6,926 | 58,621 | 9.4× |
| kit D=14 | 6,261 | 5,3,7 | 7,209 | 740,667 | **118×** |
| kit D=14 | 6,261 | 64,0,0 | 89 | 6,749 | 1.1× |
| kit D=14 | 6,261 | 1024,0,0 | 0.6 | 167 | 0.03× |
| gyroid D=11 | 100,057 | 5,3,7 | 1,911 | 77,506 | 0.8× |
| gyroid D=11 | 100,057 | 64,0,0 | 1.2 | 267 | 0.003× |

The kit's sharing *is* its alignment: shift it by an odd offset and each part straddles its neighbours, so every pair of neighbours becomes new nodes. Smooth content minds much less: most of one more copy of its nodes, at any odd offset. (The ms are pessimistic, since the sketch's memo key is a joined string. The node counts are the finding.)

**So: place kits on their own grid, at multiples of a part or more. Slide smooth things anywhere.**

**A free angle: not a DAG operation.** A rotated voxel set isn't a function of the source's nodes, so nothing can be memoized. You'd resample it. That's why the free-angle tool is §2.6's field brush, not a turned DAG.

### 2.5 Edit the part, not the place

The one here no other representation offers. Swap a node for another node, everywhere, in one sweep up the ids:

```js
for (let id = FIRST_NODE; id <= top; id++){
  if (swap.has(id)){ map[id] = swap.get(id); continue; }
  for (let o = 0; o < 8; o++) ch[o] = map[store.child(id, o)];
  map[id] = store.intern(store.levelOf(id), ch);   // an unchanged node returns its own id
}
```

| world | part | copies changed | ms | new nodes | voxels lost |
|---|---|---:|---:|---:|---:|
| kit D=12 | frame | 64,613 | 1.7 | 714 | 3,424,489 |
| kit D=14 | frame | 2,606,903 | 2.7 | 1,956 | 138,165,859 |
| kit D=16 | frame | 104,709,753 | 1.0 | 2,685 | 5,549,616,909 |
| kit D=16 | window | 94,859,871 | 0.9 | 2,697 | 5,501,872,518 |
| kit D=16 | block | 387,410,263 | 0.9 | 3,189 | 61,985,642,080 |

**A hundred million windows changed in a millisecond**, with the voxels lost equal to exactly copies × what one copy lost. An eraser in a kit could have a depth control: *this voxel only*, *this part, everywhere*, or *this building, everywhere*, by choosing how far up the path to the root the swap happens.

Three catches:

- **The view pays in full.** All 1,248 chunks of the cut are dirty, every time. At the median job time that's about 9 s across four workers (an estimate, not a run). The old view stays up meanwhile, so it reads as a wave of change spreading outward, which might even be nice.
- **Symmetric parts can't know their turn.** A block or a frame looks the same in every turn, so its turned copies are one node, and the hole lands on the same absolute corner in all of them. (The window isn't symmetric, so its hole does turn with it.) A symmetric part needs a symmetric hole, or labelled edges ([universekit.md §5.7](universekit.md)).
- **Solid is no longer solid.** Editing the block also edits every solid region built from it, including the ground.

### 2.6 A brush as a field: the everyday tool

For a brush the user moves around, there's no need for a brush DAG at all. A brush is `fromField`'s three-valued cell test, the same interface the shapes and the caves already implement: 0 outside, 1 inside, −1 can't tell.

```js
const rec = (id, k, x, y, z) => {
  if (id === EMPTY) return EMPTY;
  const v = cell(k, x, y, z);
  if (v === 0) return id;          // brush misses: keep the whole subtree, unwalked
  if (v === 1) return EMPTY;       // brush swallows it: gone, unwalked
  const c = ch[k];                 // only the brush's surface gets here
  for (let o = 0; o < 8; o++) c[o] = rec(store.child(id, o), k - 1, 2*x + (o & 1), 2*y + (o >> 1 & 1), 2*z + (o >> 2));
  return store.intern(k, c);
};
```

The brush can sit at any position and any angle, and be anything with a Lipschitz bound: every shape in `experiments/shapes.mjs`, or a noise brush. A turned box passed the oracle. One ball at a surface point, medians:

| world | nodes | | r = 4 | r = 16 | r = 64 | r = 256 |
|---|---:|---|---:|---:|---:|---:|
| kit D=16 | 6,990 | carve ms | 0.06 | 0.28 | 1.8 | 13.5 |
| | | new nodes | 24 | 76 | 535 | 3,976 |
| | | add ms | 0.07 | 0.63 | 11.5 | 190 |
| | | new nodes | 29 | 174 | 2,227 | 23,218 |
| terrain D=12 | 371,336 | carve ms | 0.34 | 0.48 | 6.9 | 107 |
| | | new nodes | 25 | 122 | 1,052 | 11,349 |
| gyroid D=11 | 100,057 | carve ms | 0.05 | 0.46 | 5.9 | 30.7 |
| | | new nodes | 22 | 91 | 823 | 4,272 |
| caves D=12 | 1,764,273 | carve ms | 0.27 | 0.53 | 7.0 | 110 |
| | | new nodes | 20 | 71 | 646 | 9,173 |
| | | voxels gone | 142 | 8,808 | 559,527 | 34,597,301 |

Reading this:

- **World size doesn't appear.** Kit D = 14 and D = 16 are the same to within noise (full table in the script's output). The caves, 18× the gyroid's nodes, cost the same at r = 16.
- **New nodes grow slower than the surface.** Each 4× of radius is 16× the surface, and the nodes grew 3.5×, 9× and 14× on the caves. Hash-consing absorbs some of each cut. At r = 256 it's about 1 µs a cell visited.
- **Carving and adding aren't symmetric in a sparse world.** In the kit at r = 256, add is 14× carve, because a carve stops wherever there's nothing to carve, and most of the kit is air. Adding walks the brush's whole surface. In a solid-ish world they match.
- **A frame's budget holds up to about r = 64 on a single thread.** r = 256 needs a worker (§4).

### 2.7 Where CSG could happen, and why the graph

| where | what it costs | what you get | the catch |
|---|---|---|---|
| **in the shader** (fragment clip, [ifsandwhats.md §9.4](ifsandwhats.md)) | a few ALU ops a pixel; no jobs | a cut you can drag at 60 Hz | **Raster chunks don't hold buried voxels.** They were never emitted, so a clip through a solid shows a hollow shell, not a cut face. The ray path's pages hold every kept cell, so they could cut truly. Nothing real changes: no collision, no save |
| **in the chunk job** (an op list applied on expansion) | the graph stays still | no store growth | The cut, the counts, the neighbours and `clearance` all still read the old world, so empty chunks stay empty and carved ones still draw |
| **in the graph** (this doc) | a new root, then jobs | a real world: LOD, seams, colour means, the ray path, `clearance`, files | The jobs (§3) |

**My recommendation: the graph, as the only source of truth.** A shader clip is good as a *preview* for a live tool (a cutaway plane you drag, committed to the graph on release), but it isn't a substitute.

## 3. What the view must redo

This is the real work. An edit is a new root in well under a frame. Then every chunk the edit touched has to be expanded again.

### 3.1 Which chunks are dirty

A chunk's job reads exactly seven nodes: its own, and its six face neighbours (the apron, and the seam tail's coarser cell). So there are two exact ways to find out what an edit dirtied:

- **Diff the roots.** Walk the old and new graphs together, stopping wherever the ids agree. Equal id means equal voxels, so nothing below can differ. It costs the changed nodes, and finds every lod at once: 0.02–0.07 ms.
- **Compare stamps.** Keep on each resident entry the seven ids it was built from. After a root change, read them again for each chunk of the cut: 1–2.5 ms, naively. It works however wide the edit is. A diff of a part edit (§2.5) would walk the *tree*, hundreds of millions of places.

The sketch checked that the two agree on every chunk of every cut in the table below, and that no chunk outside the dirty set changes at all (1,153 chunks, every lod, on a kit and a porous gyroid; records only, not words).

**My recommendation: stamps as the rule, because it's what "is this entry current?" actually means, and it makes the cache self-validating. A diff is an optimisation for later.**

### 3.2 What a stamp costs the workers

The eye 3r + 32 voxels above a carve, default detail. Jobs are the chunks of the cut, split ones included, that are dirty or neighbour something dirty:

| world | r | cut | jobs | which actually changed | job ms median / max | worker ms | at 4 workers, ms | dirty bricks a chunk (of 512) |
|---|---:|---:|---:|---:|---|---:|---:|---:|
| kit D=14 | 4 | 905 | 36 | 5 | 19 / 48 | 674 | 169 | 5 |
| | 16 | 885 | 50 | 9 | 17 / 85 | 858 | 214 | 15 |
| | 64 | 875 | 65 | 23 | 12 / 64 | 1,008 | 252 | 76 |
| kit D=16 | 4 | 1,230 | 51 | 6 | 29 / 97 | 1,535 | 384 | 8 |
| | 16 | 1,220 | 63 | 9 | 29 / 96 | 1,660 | 415 | 19 |
| | 64 | 1,218 | 92 | 24 | 25 / 98 | 2,183 | 546 | 65 |
| terrain D=12 | 4 | 1,157 | 38 | 4 | 22 / 52 | 871 | 218 | 20 |
| | 16 | 1,080 | 38 | 8 | 20 / 50 | 891 | 223 | 57 |
| | 64 | 843 | 89 | 34 | 18 / 83 | 1,780 | 445 | 114 |
| gyroid D=11 | 4 | 755 | 28 | 4 | 20 / 96 | 639 | 160 | 13 |
| | 16 | 747 | 37 | 9 | 20 / 98 | 728 | 182 | 31 |
| | 64 | 657 | 86 | 30 | 11 / 96 | 1,232 | 308 | 113 |
| caves D=12 | 4 | 1,070 | 35 | 5 | 27 / 132 | 1,261 | 315 | 15 |
| | 16 | 970 | 40 | 8 | 26 / 112 | 1,302 | 326 | 32 |
| | 64 | 725 | 94 | 33 | 22 / 125 | 2,623 | 656 | 119 |

Each stamp's jobs are spread up the whole mip chain, for instance `10,6,6,5,4,3,1` per lod for r = 4 in the caves: a chunk at every lod up to the pinned top. It's the "whole cut is wanted" rule from step 4 ([stream-core.js](../stream-core.js) §3), paid for on each edit.

**Three things stand out.**

1. **The graph is about 2,000× cheaper than the jobs.** r = 16 in the caves: 0.53 ms of graph, 1,302 ms of jobs. stream-findings said the workers were the bottleneck when flying. They're even more so here.
2. **Most jobs change nothing.** At r = 4, 11–14% of them produce different records or colour words; at r = 16, 14–24%; at r = 64, 26–38%. The rest were asked for because a neighbour's id changed, or because a coarse cell's count moved without changing what's drawn. In the caves at r = 16, 9 chunks hold the edit and 54 are dirty once neighbours are counted, so most of the waste looks like neighbours. That's a reading of two columns, not a measurement. A neighbour only matters if the *facing slab* changed, which a diff can tell.
3. **A chunk is far too big a unit for a small brush.** At r = 4, a dirty lod-0 chunk has 5–20 of its 512 bricks dirty, counting the bricks beside them; at r = 16, 15–57. A job that redid those bricks and spliced them into the old records would walk roughly 10–100× fewer bricks. When this was written nobody had written that job, so this was the size of the opportunity, not a measured saving. [§10.3](#103-the-view-a-sharper-test-and-a-real-patch) writes it and measures it.

**A rough latency estimate, not a measurement.** The nearest lod-0 chunks would go first, 20–130 ms a job, then install on the next frame. So: the first visible change near the brush within about 3–10 frames at 60 Hz, and the far lods catching up over 200–650 ms. That's usable. It wouldn't feel like a paintbrush. Faster jobs ([stream-findings.md](stream-findings.md) lists them: selection, solid-subtree shortcut, WASM) help this directly.

### 3.3 A stroke

600 carves of r = 16, one a frame, 2 voxels apart: 10 seconds of dragging.

| world | stamp ms median / max | new nodes a stamp | store growth, MB/s | dead at the end | dirty, summed | distinct | a 100 ms window |
|---|---|---:|---:|---:|---:|---:|---:|
| kit D=14 | 0.14 / 2.5 | 17 | 0.05 | 84% | 36,327 | 473 | 66 |
| kit D=16 | 0.16 / 0.8 | 30 | 0.07 | 82% | 45,572 | 596 | 84 |
| terrain D=12 | 0.30 / 2.9 | 43 | 0.10 | 96% | 42,447 | 471 | 74 |
| gyroid D=11 | 0.28 / 2.8 | 37 | 0.07 | 84% | 22,868 | 419 | 42 |
| caves D=12 | 0.32 / 2.6 | 43 | 0.09 | 96% | 38,469 | 569 | 69 |

- **The graph doesn't care.** A stamp overlapping the last one makes a fifth to three-fifths of the nodes of a fresh one. 0.3 ms a frame, indefinitely.
- **Without coalescing, it's hopeless:** re-expanding after each stamp asks for 2,300–4,600 jobs a second, and four workers at 20 ms a job give 200. **Coalescing is mandatory**, and a stroke is 55–90× smaller once you count each chunk once.
- **Even coalesced per 100 ms, it asks for 420–840 a second.** Cutting to the chunks actually in the cut (64–81%, from §3.2) and to those that actually change (14–24%) would land near 40–160, which fits, but that assumes a test that knows in advance, which doesn't exist yet. So under a continuous stroke the view stays behind and falls back on old chunks, and catches up when you stop. It's the streamer's existing behaviour under flight (it never shows a hole, just lags).

### 3.4 What changes in the streamer

Everything here reuses a mechanism already there. The closest precedent is §2b's "a chunk resident in the wrong kind is drawn until its replacement arrives; nothing flushes the cache". An edit makes chunks stale the same way.

- **`setRoot(root)` beside `setWorld`.** `setWorld` calls `reset()`, which flushes everything and bumps the revision. A new root must do neither.
- **Entries carry a stamp.** `stale(key)` becomes "wrong kind, *or* wrong stamp". `coverOf` keeps drawing the old one.
- **A job names its root.** Today a worker descends from `snap.root`. A job gets `root` and returns its stamp.
- **`complete` installs if newer, not if current.** Requiring an exact match would starve under a stroke: every result would be out of date before it landed. A result from an older root than what's resident is dropped; anything newer than what's resident goes in, even if a yet-newer root exists.
- **Queue order.** Edit-stale chunks rank above kind switches (they're wrong, not just dear), near first. A far lod's chunk can wait, and the old one is nearly right at that distance.
- **New frame invariants**, in `frameChecker` and the page's `invariants()`, per CLAUDE.md's rule: at rest, every drawn chunk's stamp matches the current root; a drawn stamp is never older than one drawn before it.

*(As built, these three traps are gone by another route: an edit's chunks all install together, so no frame mixes two roots. See [edit-stream-log.md](edit-stream-log.md) §2.)*

Then the traps. The first three are real problems for the cover rule, found by reading `coverOf`, none of them measured:

- **Adding to an empty chunk makes a whole region pop coarse.** A chunk that was EMPTY now exists in the cut and isn't resident, so its parent's tiling is incomplete, and "complete beats finer" falls back to the parent: eight fine chunks replaced by one coarse, *old* chunk until the new one lands. For an edit, a missing new child should be treated as complete.
- **Carving a chunk fully empty removes it at once**, since the cut no longer holds it, while its neighbours still draw the old state for a few frames. For the same reason, there will be tears: **a brush spanning several chunks appears piece by piece**, and a chunk's new face can sit against a neighbour's old mask, showing a sliver of sky. So admit one edit's near chunks together, which fights `installMs` and `uploadBytes`. They may need their own budget.
- **A coarse chunk's `open` sides are computed from the new DAG**, and the old entry's tail was built for the old one. It's a brief seam, but `coverOf`'s accounting should be held to it.
- **Evicted and off-cut entries are fine**, with stamps: a chunk re-entering the cut with a mismatched stamp is just stale. No invalidation list is needed. That's the main reason I prefer stamps.

And the good news, each one a rule that already holds:

- **The ray path is nearly delta already.** Bricks are deduplicated by (node id, lod), so a page's unchanged bricks hit the pool and only new ones upload. Undo gets them back as hits, while they're resident. A page's attribute block is rewritten whole (a cell's shown state depends on neighbours).
- **Occlusion is safe by construction.** "A result belongs to the entry it measured", so a new entry starts drawn. A chunk revealed by a new hole in a wall is a reveal like any other: up to 2L − 1 frames, re-asked at once. `occlusion.test.js`'s byte-for-byte rule carries over.
- **`clearance`, the cut, and the density rule** read the DAG or the entry's count, so they follow.
- **Coverage LOD is automatic.** `adaptive` reads counts, which are incremental. A hole too small to see at lod 5 moves no kept cell, which is part of why so many jobs change nothing.

## 4. Who owns the store

### 4.1 Today

Each worker holds a structured clone of the world: keys, counts, poses. The main thread holds a real store only for shapes and rows; every worker-built world (scatter, lattice, caves, kit, file) is a read-only `storeView`, with **no interner to add to**.

| world | nodes | snapshot | clone ms, one worker | a view becoming a store | worst single `intern` | prune ms |
|---|---:|---:|---:|---:|---:|---:|
| kit D=16 | 6,990 | 0.31 MB | 0.07 | 1.2 ms | 0.00 | 0.15 |
| gyroid D=11 | 100,057 | 4.5 MB | 0.6 | 13 ms | 1.5 ms | 2.1 |
| terrain D=12 | 371,336 | 16.7 MB | 2.0 | 63 ms | 5.9 ms | 9.2 |
| caves D=12 | 1,764,273 | 79.4 MB | 16.6 | 437 ms | **37.9 ms** | 47.9 |

The worst intern is the interner doubling its table and rehashing, and it lands on whichever stamp happens to be unlucky.

### 4.2 Tails

Ids are append-only, so an edit's delta is just the new end of the keys array, its counts and its poses. universekit.md §3.3 already notes this. At the stroke's rate that's **0.07–0.12 MB/s**, or about 2 KB per frame, against re-sending 79 MB to each worker per edit.

- **Postmessage is enough.** SharedArrayBuffer would be elegant (one writer, many readers, append-only) but needs COOP/COEP headers, which `serve.py` doesn't send, and which constrain a static host. At these rates it isn't needed. Even r = 256 is about 400 KB a stamp.
- **`storeView` must grow.** Today it closes over one fixed array and one `maxId`. `createCounts` and `createClasses` read `maxId`, so they'd follow.
- **Poses can be dropped.** `createClasses.update` costs 7–8 µs a new node, the slowest thing in the edit path by far, and the viewer's own comment says poses exist "for the pose colour mode only". New nodes can have pose 0, or poses can be off in an edited world.
- **Ordering.** A job must not reach a worker before the tail it needs. Messages are ordered per port, so **route tails through the main thread**: editor → main → workers. A tail and the jobs naming it then share a port.

**My recommendation: one editor worker owns the interner**, from the start, rather than editing on the main thread. Most stamps would fit in a frame there, but the 38 ms rehash, the 190 ms r = 256 add and the 369 ms plane wouldn't. The kit already keeps an assembler worker for the page's life, and this could be that worker. The cost is one message hop, and a ghost brush drawn at once on the main thread hides it.

### 4.3 Collecting garbage

82–96% of a stroke's nodes are dead when it ends: each stamp's interim path is garbage as soon as the next stamp replaces it. If you keep undo, they aren't dead at all, and that's the price of the history.

`prune` is the collector, but it **renumbers**. Bricks are keyed by id, so are resident entries' grids and stamps, and every worker's snapshot. Free-listing dead slots isn't an option either: reused ids would break children-first, and `prune`, `createCounts` and `createClasses` all rest on that.

**My recommendation: don't collect during a session.** The numbers allow it:

- r = 16 strokes grow the store 0.1 MB/s, so six minutes of nonstop dragging is 36 MB, plus a copy a worker.
- `union`'s memo key limits ids to 2^26 = 67M nodes (2.4 GB). At 43 nodes a frame, that's seven hours of nonstop dragging.
- Heavy use (r = 64 and up) is 10× and more. I haven't measured a long session.

Prune at save and load, when ids may renumber anyway. If it's ever needed live, it's a world switch that keeps the eye.

One smaller item: `union` and `transform` keep their memos for the store's life. For a session they should be per operation, or a lossy fixed-size table, which is what BDD packages use for their computed table.

### 4.4 This meets the universe

[universekit.md §3.3](universekit.md) recommends layers, a shared base plus a tail per region, and "no store is shipped" because a region rebuilds deterministically from its name. Edits break the second half: a region's edits aren't in its name. There are two ways back:

- **An edited region's name includes its op list.** It's still deterministic: rebuild from the descriptor, then replay. The stroke above is 600 ops, roughly 19 KB at 32 bytes an op, and a region only replays when rebuilt. Replay is the cost (stamps × ~0.3 ms, here 0.2 s).
- **It keeps its tail**, as a file.

Either way, edits fit layers well: **a tail is what an edit is**. If you take the universe direction, build layers with this in mind.

## 5. Colour

Colour is named, not shipped, and a field is a function of position. That splits the problem cleanly.

**Subtracting just works.** Newly shown voxels ask the field, as any voxel does, and they get the colour of what's inside: strata in the caves, the part's gamut in the kit. Coarse means read the new counts. It should look right with no colour code at all. One oddity is that the caves' water and lava are solid voxels with a colour, so carving beside a pool leaves a standing wall of water. Nothing flows.

**Adding has no answer.** The field was never asked about air, and what it says is arbitrary: `kitColour` returns grey in an empty slot, and `caveColour` calls anything added below sea level in open water *water blue*.

| option | cost | what you get |
|---|---|---|
| **A. Inherit the field** | nothing | Stone added to rock looks like rock. Can't choose a colour. Grey in the kit's empty slots |
| **B. An op list in the descriptor** | an overlap test per shown voxel | Added material has its own colour. Stays "named, not shipped" |
| **C. A paint layer**: a second structure of colours | a new data structure, with sharing only where colours repeat | Per-voxel painting |
| **D. Bake it** | [binaryoutput.md §6](binaryoutput.md): 823× the graph for a whole kit | Anything, at a price, and it fights the architecture |

**My recommendation: B**, as `{ kind: 'edited', base: <the world's descriptor>, adds: [...] }`, resolved by `colourOf` in every worker like any other field. The word layout doesn't change. Two things make it simpler than it sounds:

- **Only adds need listing.** Voxel p's colour is that of the latest add covering p, or else the base's. A carve can't change what colour a surviving voxel has, and anything re-solid after a carve was made so by a later add. So carves cost colour nothing.
- **A coarse spatial grid of op lists** bounds the per-voxel test, if a long list ever shows up in job times.

**The trap.** A stamp says "same voxels", and that's *not* "same colours". Adding a red ball where a grey one was carved returns **the same root id**, by the canonical property from §1, so no chunk looks stale. Painting, with no occupancy change at all, is the same. So a colour op must dirty its chunks by box, and the entry needs a colour revision in its stamp.

A world-on-world boolean (§2.2) has the same structure at larger scale: `{ kind: 'edited', base: caves, adds: [{ world: kit, offset, turn }] }`.

## 6. Files, links, undo

- **A file stores an edited world already.** `writeVdag` writes any graph, and binaryoutput.md §9 anticipated it: "anything edited … can only exist as a file".
- **The history fits too.** Several roots in one file share what they share ([binaryoutput.md §8](binaryoutput.md)): eight kits came out four times smaller. Undo steps could be roots.
- **Colour needs a section**: the op list, under a new tag (readers skip tags they don't know). The file rules' safe failure works: `colourPrint` would come back `'unknown'` in older code, so a world shows without colour, not with wrong colour. A world kind `edited` needs its case in `file.test.js`.
- **A permalink can't hold an edit.** A short op list could fit in a URL; a stroke can't. `sourceOf` and the shelf handle this already, by saving what a world was built from.

## 7. What this isn't

**A moving object isn't CSG.** Carving something out and adding it back one voxel over at 60 Hz would work, and it would dirty a chunk's mip chain each frame for nothing. A moving door or falling block should be its own small DAG with a transform: *multiple active DAGs*, which is [universekit.md](universekit.md)'s question, not this one.

**Destruction needs one thing we don't have**: knowing a piece has come loose. Connected components aren't a function of a node, since whether two voxels connect depends on everything around them, so this is a flood fill, not a memoized walk. Physics is further out still. I haven't looked into it beyond that.

**Soft blends aren't booleans.** A smooth union is a property of two distance fields, and a voxel set has no distance. A *brush* can blend, since it's a field before it's voxels, but it can't blend with the world's existing surface.

**Prior art, briefly.** I only read abstracts and summaries of these, so check before relying on it.

- Careil, Billeter & Eisemann's **HashDAG** (2020) edits compressed voxel geometry interactively without decompressing, with a structure the GPU traverses, and also handles colour. ifsandwhats.md §7 Q4 already pointed here.
- Molenaar & Eisemann (Pacific Graphics 2024) move the whole edit to the GPU with dynamic hash tables, for large real-time edits such as 3D painting.

The difference from us, as I read it: much of their difficulty comes from **tracing the DAG directly on the GPU**, so the live structure itself has to be editable there. Our GPU never sees a DAG node: it sees records, pages and bricks expanded per chunk. So the graph half is easy here and ordinary single-threaded JS suffices, and our hard half is re-expansion, which they don't have in that form. It's a real trade: their edits are visible when the structure is updated, and ours a job later.

## 8. If you wanted to build it

*Written before you answered Q1. §11.8 replaces this order.*

**My recommendation, in order, stopping wherever it stops being interesting.** The first three are small.

1. **Booleans and field brushes in `dag-core.js`**: `difference`, `intersect`, per-op memos, `carve`, `add`. Dense oracles as in `dag-core.test.js`, children-first checks, canonical-id properties. Promoted from the sketch.
2. **A world-building use, no streamer change**: kit ∩ hills or caves − kit as worlds in the viewer, built whole. It's a cheap way to find out whether booleans are *interesting to look at*, and they'd go through every existing suite.
3. **`setRoot` and stamps in `stream-core.js`**, with frame invariants and simulated flights. The test that would matter most: **an edited world at rest must draw its twin's frame byte for byte**, the twin being the same voxels built fresh. It's `file.test.js`'s oracle, and ids differ between the two, so it would catch anything keyed wrongly.
4. **One click in the viewer**: pick a voxel (a CPU ray over the DAG), carve a ball, on the main thread, with whole-chunk jobs. Then you can *feel* it, and measure what §3.2 only estimates. Carve only, inherit colour. Cover-rule traps get fixed here.
5. **The editor worker and tails**, once the main-thread version shows its hitches.
6. **Strokes**: coalescing, far lods late, install groups. Maybe the facing-slab test.
7. **Colour for adds**: the op list, with its dirty-by-box rule.
8. **Undo, then files.**
9. **Faster jobs**, if it still doesn't feel direct: brick patches first.

Separately, at any point, a **half-space tool** and **edit-the-part** for the kit are the two I'd most like to see on screen, and each is a small addition once step 3 is in.

New CLAUDE.md rules it would bring: "edits go through `intern`"; a stamp is "every input of a job", so a new job input has to join the stamp; and colour-only ops dirty by box.

## 9. Questions for you

1. **~~What's it for?~~ Answered: sculpting with simple brushes (§10).** This changes the most. A *sculpting tool* (a person with a brush) needs latency above all. *Gameplay destruction* needs carve only, plus the detached-piece problem. *World composition* (cities cropped by landscapes, caves through kits) mostly doesn't need real time at all, and step 2 alone gives it.
2. **~~Is add needed early?~~ Answered: yes.** You want adding and extending from the start, so §5's colour question and the cover trap on empty chunks both come forward.
3. **What colour should added voxels be?** Inherit, a chosen colour per op (B), or real per-voxel paint (C)?
4. **Is a lag acceptable?** About 3–10 frames near the brush and half a second at far lods, by estimate. Is that a tool you'd enjoy, or does it need to be one frame? If it's one frame, brick-level patch jobs move up the list, and maybe a small GPU overlay for the brush's latest stamps. (§10.3 measures the patches: this looks better than it did.)
5. **Does "edit the part" appeal as a feature?** It's the most distinctive thing here, and it only pays off in worlds with sharing. It also needs a UI for "how far up the path".
6. **Do edits belong to a universe?** If you take that direction, should a region's edits survive leaving it? That decides between op lists and kept tails (§4.4), and whether regions can be dropped at all.
7. **Does this answer ifsandwhats.md §11's Q4 and Q7?** Q4 ("static or editable") looks like *editable is affordable, without changing the engine's shape*. Q7 ("source or modifier") looks like *both, and the modifier is excellent*. I've left §11 as it is until you decide. *2026-11-26: §11 is brought up to date. Q4 reads "editable, built". Q7 reads "source: built; modifier: measured, not built", and whether the half-space tool is wanted is in [open-questions.md](open-questions.md) §5.*

## 10. Sculpting with simple brushes (your answer to Q1)

*You said: "I was thinking sculpting with brushes (sphere, ellipsoid, cubes simple brushes) - like subtracting a brush shaped hole, or adding/extending blocks".*

**What this changes.** All three brushes are cheap, and the graph was never the problem. A cube snapped to its own grid is close to free. And the lag looks much better than §3.2 estimated, because I wrote the brick patch that section could only guess at: at lod 0 it redoes the same chunks 2–28× faster than whole jobs, and the slowest single patch took under 10 ms. So a brush that responds within a frame or two looks possible. Nothing has run in a browser yet, so that's still a projection.

Same conditions as before: Node 22, one thread, load average 16–20. Everything below is section I to L of the sketch.

### 10.1 The brushes

Size s means a ball of radius s, an ellipsoid with semi-axes s, s/2, s, and a cube of side 2s. A snapped block is that cube on a grid of its own side. Each cell is ms, then new nodes, as medians at surface points:

| brush | caves D=12, s=16, carve | caves D=12, s=64, carve | kit D=16, s=64, add |
|---|---:|---:|---:|
| ball | 0.53, 72 | 7.2, 642 | 12.2, 2,476 |
| ellipsoid | 0.27, 55 | 3.3, 470 | 4.9, 1,132 |
| turned ellipsoid | 0.51, 59 | 5.4, 478 | 9.2, 1,150 |
| cube, any position | 0.21, 64 | 2.0, 226 | 4.7, 272 |
| cube, turned | 0.69, 134 | 10.0, 880 | 14.8, 1,296 |
| **block, snapped** | **under 0.01, 7** | **under 0.01, 5** | **0.01, 9** |

(The ellipsoid has half the ball's volume, so those two rows aren't like for like. Kit add is the table's worst column, as in §2.6.)

- **Everything fits in a frame on one thread at these sizes**, though the turned cube and the ball are close to a frame's budget at s = 64 in the kit. That matters for the choice of thread (§4.2), not the choice of brush.
- **An axis-aligned ellipsoid's cell test is exact**, since its squared terms separate by axis, just like the ball's. A turned ellipsoid can only use a Lipschitz bound set by its shortest axis, so a thin one walks more than it needs to. At these proportions it visits about 2× the cells of the same ellipsoid unturned, and about 3× at s = 4, though it still costs only a fraction of a millisecond there. A very thin one would be worse; I didn't measure that.
- **A cube makes few new nodes when large**, since its flat faces repeat. Turning it loses that: 3.9× the nodes at s = 64 in the caves.
- **A snapped block is one path.** Put `solid(b)` or `EMPTY` at one spot: D − b interns, no cell tests. The oracle holds this function, `place`, to `add(box)` and `carve(box)`, id for id. At most 13 nodes each in the kit, so even 10,000 separate blocks are under 5 MB of store.

All of these passed the dense oracle at D = 7. I'd build all of them: they're the same interface, and each is a few lines.

### 10.2 Adding and extending blocks

**Picking is not a problem.** A ray walks the DAG's children front to back and stops at the first voxel: about **7 µs** a ray, 18–20 nodes visited, p99 under 20 µs, and a worst case of 493 µs. It was held to a voxel-by-voxel march on 4,000 rays, and it returns the face the ray entered by, which is the direction "extend" needs. It only reads `child`, so a `storeView` on the page can run it. These rays were all aimed at surfaces from 64 voxels away; I didn't measure long grazing ones. The pick reads true voxels, while a far chunk is drawn at a coarser lod, so what you click and what you hit can differ by up to a coarse cell.

**"Extending" could mean three things, and they cost different amounts.** I need you to say which you meant:

| what you do | how | cost |
|---|---|---|
| **Place a block against the face you clicked** | The block next to the hit one, along the face's normal, then `place` | The cheapest edit we have |
| **Drag out a box from a face** | Each frame, `add(box(start, current))` **starting from the root before the drag**, so the last frame's box vanishes by itself | One cube brush a frame. The interim boxes never reach the world, and only leave dead nodes in the store |
| **Pull a face out along its shape** (extrude the actual outline under the cursor) | Copy the selected layer along the normal, once per layer | Not measured, and it needs a selection tool. An arbitrary offset can be costly in a kit (§2.4) |

### 10.3 The view: a sharper test, and a real patch

§3.2 found that most jobs change nothing, guessed neighbours were why, and guessed a brick-level job would help. Both now have numbers. Medians, the eye 3s + 32 above the edit:

| world | edit | stamp jobs | brick-test jobs | really changed | worker ms, stamp → brick test | lod-0 chunks | lod-0 full ms | **lod-0 patch ms** | slowest patch | KB to upload |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| kit D=16 | extend block 8 | 53 | 20 | 8 | 1,452 → 431 | 2 | 7.8 | **0.28** | 0.27 | 202 |
| | carve ball 4 | 53 | 20 | 6 | 1,554 → 525 | 2 | 11.8 | **2.1** | 2.1 | 200 |
| | carve ball 16 | 66 | 21 | 13 | 1,584 → 596 | 3 | 13.9 | **4.0** | 3.1 | 375 |
| | add ball 16 | 78 | 27 | 18 | 1,893 → 621 | 4 | 17.3 | **7.8** | 3.9 | 391 |
| terrain D=12 | extend block 8 | 36 | 14 | 5 | 826 → 361 | 2 | 12.8 | **0.63** | 0.61 | 35 |
| | carve ball 16 | 42 | 17 | 8 | 885 → 373 | 4 | 45.5 | **7.7** | 6.2 | 70 |
| caves D=12 | extend block 8 | 33 | 14 | 4 | 1,181 → 567 | 2 | 12.9 | **0.62** | 0.59 | 35 |
| | dig block 8 | 33 | 14 | 6 | 1,184 → 587 | 2 | 17.8 | **0.73** | 0.61 | 53 |
| | carve ball 4 | 37 | 15 | 5 | 1,225 → 629 | 2 | 17.7 | **1.9** | 1.9 | 37 |
| | add ball 16 | 44 | 19 | 13 | 1,519 → 655 | 4 | 43.2 | **10.0** | 5.6 | 67 |
| | carve cube 16 | 44 | 19 | 12 | 1,505 → 653 | 4 | 40.8 | **12.4** | 9.1 | 79 |

**The brick test** (`brickDirty`) asks which bricks changed at each lod, grows them by a face, and sees which chunks they land in. A neighbouring chunk only reads the slab facing it, and a brick's cells depend only on its own node (CLAUDE.md's lod-rule rule), so a chunk no grown brick lands in has nothing new to read. That leaves about 2–3× fewer jobs and less worker time. It's sound on what I tried: the sketch throws if a job's output changed and the test didn't ask for it, and that never happened across three worlds and nine edits. That's evidence, not a proof. Some waste remains, probably because a coarse brick can change without moving a kept cell.

**The patch** (`patchChunk`) redoes only a chunk's changed bricks and splices them in. Records are in Morton order, so one brick is one contiguous range of the list, once in the main records and once in the seam tail. Against whole lod-0 jobs:

- **Blocks of side 8: 17–28× faster**, under 1 ms in all.
- **Small brushes (s = 4): 6–12×**, about 1–2 ms.
- **Larger brushes (s = 16, side-32 blocks): 2–6×**, 4–12 ms in all, because they touch about 80–190 bricks. The slowest single chunk was 9.9 ms.

**254 patches equalled `expandChunk` byte for byte**, records and colour words, tail included. I also mutated the patch (wrong slab, no tail) and the brick test (no growth), and those checks caught each one, so they can fail. The code is plain sketch code with arrays and closures, and hasn't been tuned.

**What it leaves unsolved:**

- **Lod 0 only.** A coarse brick also needs `keepCount` and the colour mean. The same trick should apply, because a brick's kept cells depend only on its node, but I haven't written it. Coarse chunks stay as whole jobs for now. All the jobs together, lod 0 included, are 340–680 worker-ms an edit, or roughly 85–170 ms across four workers. Those changes are small on screen, so I'd let them lag.
- **Nobody holds the old records.** `stream-core.js:532` drops a chunk's records after upload unless `keepRecords` is set, so there's nothing to splice into. **My recommendation:** keep CPU copies of a small LRU of lod-0 chunks around the brush. The first touch of a chunk is a whole job, and every later stamp is a patch.
- **A patch must match its base.** The bricks to redo come from diffing the entry's own root against the new one. If a whole job lands in between, the patch's base is wrong. So a patch names its base root, and on a mismatch falls back to a whole job.
- **Uploads re-send the whole chunk**, since an added record shifts everything after it: 33–500 KB an edit here, against the streamer's 8 MB a frame. That's fine for the budget, though I don't know what it costs a real GPU. `bufferSubData` from the first changed record is an obvious saving.
- **Ray-path chunks aren't covered.** A near chunk the density rule draws by ray needs its page rebuilt instead. §3.4 argues that's nearly delta already, but I haven't measured it.

**The latency estimate, revised.** It's still an estimate, because no browser ran. Pick 7 µs, graph under 1 ms at these sizes, slowest patch under 10 ms, then the message hops, the install and the upload, none of which I've measured. That could land **within about 1–2 frames near the brush**, against the 3–10 of §3.2. If it does, you probably won't need the GPU overlay that Q4 mentioned.

### 10.4 Strokes: a trap only a sculpting tool has

**A brush that picks its position from the surface chases itself.** Hold an add brush still and the next pick hits what you just added, so the brush climbs toward the camera. A carve brush does the same in reverse and drills inward.

**My recommendation: pick against the root from before the stroke.** Old roots stay valid and picks are 7 µs, so this needs no extra machinery: the surface you're painting on stays put until you let go. It's a design argument; only trying it will say how it feels. It may want a toggle for building up on purpose, like a clay brush.

Two more things follow from a root being a value:

- **A stroke is one undo step**: remember the root from before it. §4.3's dead nodes are the only price.
- **Undo costs the same jobs as an edit**, unless the replaced entries are still around. Keeping the last few replaced chunks, keyed by stamp, would make undo instant near the brush. I haven't tried this.

### 10.5 Colour for adds comes forward

Since you want adding from the start, Q3 can't wait. Option A (inherit the field) costs nothing, but it's wrong in the worlds where you'd notice: grey in the kit's air, and water blue under the caves' sea level. **My recommendation stays B: each add carries a colour**, with the "only adds need listing" rule from §5.

I'd worried that the per-voxel lookup would slow jobs down, so I measured it, with a coarse grid of 64³ cells holding each cell's list of boxes:

| world | added boxes, side 8, in one 256³ region | lod-0 job ms | lod-2 job ms |
|---|---:|---:|---:|
| terrain D=12 | 0 | 10.5 | 23.6 |
| | 1,000 | 11.7 | 26.6 |
| | 10,000 | 12.2 | 30.1 |
| caves D=12 | 0 | 18.2 | 44.9 |
| | 1,000 | 18.8 | 43.4 |
| | 10,000 | 14.7 | 44.7 |

**It hardly registers.** The caves' differences are noise from a loaded machine: the 100-box row I left out read 59.5 ms at lod 2, higher than 10,000 boxes. The terrain's worst is about 30%. That's with 111 boxes a grid cell, so most lookups scan them all and miss. So the op list is fine for colour, even at 10,000 blocks. Sending a long list to every worker, and the "colour ops dirty by box" trap from §5, are both still open.

A colour per brush also isn't paint. Per-voxel painting is option C, a much bigger job. Would you want it?

### 10.6 The order, for sculpting

This replaced §8's order, and §11.8 has since replaced it. Nothing shows on screen until step 4:

1. **Brushes and picking, in a pure core**: `carve`, `add`, `place`, `pick`, the three brush shapes, turned variants. Dense oracles and the march from the sketch.
2. **`setRoot` and stamps in `stream-core.js`**, with frame invariants, simulated flights, and §8's twin test: an edited world at rest must draw a freshly built copy's frame byte for byte. Fix the cover traps here, the empty-chunk one first, since adding hits it straight away.
3. **The editor worker and tails.** §8 had this later, but a worker-built world's page has no interner, and turning its view into a store takes 437 ms in the caves. Sculpting needs this anyway.
4. **One click on screen**: a ghost brush, click to carve or add, snapped blocks, whole-chunk jobs, per-op colour. **This is the first time you can feel it, and the first real latency measurement.** It would also tell us whether step 6 matters as much as I now think.
5. **Strokes**: coalescing, picking against the stroke's base root, one undo step per stroke, drag-out boxes. Undo goes here, not later, because a sculpting tool without it isn't usable.
6. **The brick test, then lod-0 patches and the small LRU of records.** Promoted from last place in §8, because of §10.3.
7. **Files**: an edited world, with its op list as a new section.

Dropped from the plan for now: world-on-world booleans (§2.2), the half-space tool (§2.3) and edit-the-part (§2.5). They'd reuse the same machinery if you want them later. The part edit is the one I'd still like to see.

### 10.7 What I'd still ask

*All four answered; see §11.*

1. **~~Which "extending" did you mean?~~ Mostly Minecraft-like editing.** Placing a block against a face, dragging out a box, or pulling out the shape under the cursor (§10.2)?
2. **~~Do blocks snap to a grid?~~ Yes.** Snapping to powers of two is what makes them nearly free, and it keeps a kit's alignment.
3. **~~Is a colour per brush enough, or do you want to paint voxels?~~ One colour per brush for now.**
4. **~~Which world do you want to sculpt in?~~ Kit, terrain and caves, and a flat or expanding empty world also makes sense.**

## 11. Minecraft-style editing (your answers to §10.7)

*You said: "1. I was thinking mostly minecraft like editing but in our world. 2. yes, they should snap. 3. One color per brush for now. 4. Honestly I was thinking kit, terrain and caves. But having a flat world or expanding empty world also makes sense."*

**What this changes.** Editing becomes separate clicks rather than a continuous stroke, which removes the hardest part of §10: a click is a few microseconds of graph work, and the view has time between clicks. Three things came out of measuring it:

- **An empty or flat world doesn't need to expand.** Empty space costs nothing, so a deep world from the start is the same thing, at about the same price. Depth has a limit, but it's set by the ray pass, not the graph (§11.4).
- **Almost every far chunk a click redoes comes out the same.** For a single voxel, 96% of the jobs at lod 2 and up changed nothing, so they can wait until you pause (§11.3).
- **My colour plan from §10.5 breaks on single voxels.** Snapping gives a much better one, a hash per block size (§11.5).

The conditions are the same as before: Node 22, one thread, load average about 17. **No browser ran**, so latency and feel are still unmeasured. This is sections M to P of the sketch. Nothing in the engine changed.

### 11.1 What I took your answers to mean

- **A click, not a drag.** Left breaks the block under the crosshair, right places one against the face you're looking at, and holding repeats. I assumed 5 a second, which is my memory of Minecraft's rate. That's the "place against a face" row of §10.2. Drag-out boxes stay as a later convenience, since they're one cube brush. Pulling out a shape is dropped.
- **Blocks snap to their own grid; brushes don't have to.** I took your "yes" to be about blocks, so a ball or ellipsoid still centres on the voxel you hit. Tell me if you meant those too.
- **A placed block is the cell holding the voxel just past the face.** A block larger than a voxel can therefore swallow what's already in its cell, and on a bumpy surface it won't sit flush. That's what snapping means when sizes mix. Every click still changes something, because that voxel was empty: 0 of about 39,000 clicks in the runs below left the root unchanged.
- **Flying stays.** Editing like Minecraft doesn't have to mean walking like it. No gravity, no collision.

### 11.2 A click's graph work

4,000 real picks, each placing (60%) or breaking (40%) a block near the last hit:

| world | block side | pick µs, median / p99 | edit µs, median / p99 | new nodes a click | store MB an hour, at 5 clicks/s |
|---|---:|---|---|---:|---:|
| kit D=16 | 1 | 5.4 / 23 | 3.0 / 9.1 | 14 | 7.1 |
| | 8 | 5.7 / 22 | 2.5 / 4.9 | 12 | 5.6 |
| terrain D=12 | 1 | 4.8 / 28 | 3.2 / 9.3 | 11 | 5.2 |
| | 8 | 5.4 / 24 | 2.4 / 5.7 | 9 | 4.1 |
| caves D=12 | 1 | 5.0 / 22 | 3.5 / 7.5 | 10 | 5.1 |
| | 8 | 5.5 / 28 | 2.9 / 7.4 | 8 | 4.2 |
| flat D=16 | 1 | 3.7 / 17 | 3.0 / 10 | 14 | 7.1 |
| flat D=26 | 1 | 5.4 / 28 | 5.3 / 21 | 25 | 12 |

The graph is effectively free: about 10 µs a click, and an hour of nonstop clicking makes less than a D = 12 terrain's 16.7 MB snapshot. A pick is cheap enough to run every frame on the main thread, for the outline of the block you're aiming at.

**A reach limit answers §10.2's worry** that what you click and what you hit can differ on a coarse chunk. Share of picks closer than r that land in a chunk drawn at lod 0:

| world | r < 128 | < 255 | < 512 | < 1024 |
|---|---:|---:|---:|---:|
| kit D=16 | 100% | 99.7% | 96.7% | 94.3% |
| terrain D=12 | 100% | 100% | 97.0% | 93.6% |
| caves D=12 | 100% | 100% | 96.5% | 92.9% |
| flat D=16 | 100% | 99.8% | 99.8% | 99.8% |
| flat D=26 | 100% | 98.6% | 98.6% | 98.6% |

The cut's rule promises lod 0 to 256 voxels (a lod-1 box holding a closer voxel is itself closer than 2 × 128, so it splits), but the chunk cap of 1,024 can refuse a split, and it was binding at most of these eyes. **My recommendation: a reach of 128 × the block's side.** I only measured side 1. Scaling it up is an argument: a block of side s can hide a cell of side s, and that cell's chunk is s times as far away. Minecraft's reach is about 5 blocks, as I remember it, so this is generous.

### 11.3 A click's view work

The eye is 35 voxels above a single voxel. Medians of 4 surface points, which is few, so read these as sizes:

| world | edit | brick-test jobs | really changed | their worker ms | lod-0 whole ms | **lod-0 patch ms** | KB to upload |
|---|---|---:|---:|---:|---:|---:|---:|
| kit D=16 | place | 20 | 3 | 435 | 7.7 | **0.35** | 200 |
| | break | 18 | 3 | 511 | 12.0 | **1.3** | 185 |
| terrain D=12 | place | 14 | 2 | 332 | 12.0 | **1.0** | 33 |
| | break | 14 | 1 | 324 | 12.5 | **0.78** | 33 |
| caves D=12 | place | 14 | 2 | 572 | 17.4 | **0.81** | 32 |
| | break | 14 | 2 | 603 | 17.9 | **0.82** | 32 |
| flat D=16 | place | 21 | 2 | 272 | 16.9 | **0.28** | 32 |
| | break | 17 | 3 | 406 | 33.8 | **0.88** | 32 |
| flat D=26 | place | 41 | 2 | 523 | 18.5 | **0.25** | 32 |
| | break | 33 | 3 | 839 | 19.3 | **0.78** | 32 |

135 patches across these runs equalled `expandChunk` byte for byte, and the brick test missed nothing.

**Where the waste is.** Each row asks for 14–41 jobs and 1–3 change anything. Summed over those ten rows, the jobs at lod 2 and up changed output **26 times out of 655, or 4%**. That fits a voxel rarely being enough to move a cell 4 or more voxels wide, though I didn't look at why each of the 26 did. For side-8 blocks the changes run up to about lod 3 or 4, then thin out in the same way. The few far changes are real (the kit's lod 8 and 10 had some), so these jobs can be delayed but not dropped: a frame at rest has to stay exact.

**My recommendation: a click redoes lods up to log2(side) + 1 straight away, and the rest after a pause in clicking**, say 300 ms. The numbers for single voxels, per click, in worker time:

| | kit D=16 | terrain D=12 | caves D=12 | flat D=16 |
|---|---:|---:|---:|---:|
| placing, every job | 435 ms | 332 ms | 572 ms | 272 ms |
| placing, lods 0–1 only (whole jobs) | 27 ms | 44 ms | 57 ms | 39 ms |

At 5 clicks a second the second row is 0.14–0.29 worker-seconds a second, comfortable on four workers, and that's before lod-0 patches reduce it further. The first row would be 1.4–2.9, which is 35–70% of those workers while you may also be flying. This changes §10.6's priorities: **deferring the far lods is simpler than patches and saves more**, so it comes first. Patches come second, if the first real measurement says they're needed.

**The latency estimate.** Still not measured: pick and edit about 10 µs, then a message hop, a lod-0 job (6–34 ms whole, about 1 ms patched), the install and an upload of 32–200 KB. So about 1–3 frames without patches and 1–2 with.

### 11.4 Flat and empty worlds: why "expanding" isn't needed

**Flat** here is half the world solid, so there's no floor to dig through. The eye is 64 above the ground:

| D | side | nodes | cut, nodes / leaves | records | first load, worker ms | jobs for one voxel | their worker ms |
|---:|---:|---:|---|---:|---:|---:|---:|
| 12 | 4,096 | 12 | 1,141 / 998 | 2,398,880 | 9,506 | 13 | 154 |
| 16 | 65,536 | 16 | 1,165 / 1,019 | 2,499,995 | 12,576 | 21 | 263 |
| 20 | 1,048,576 | 20 | 1,165 / 1,019 | 2,501,272 | 13,558 | 29 | 370 |
| 24 | 16,777,216 | 24 | 1,165 / 1,019 | 2,763,416 | 15,245 | 37 | 473 |
| 26 | 67,108,864 | 26 | 1,165 / 1,019 | 2,666,008 | 14,851 | 41 | 497 |
| 28 | 268,435,456 | 28 | 1,165 / 1,019 | 2,649,752 | 15,012 | 45 | 570 |

**Empty** here is an empty root with a hollow 16 × 8 × 16 box added one voxel at a time (872 clicks) at the world's centre, the eye 64 off:

| D | new nodes a click | live nodes | every node made | all 872 clicks, ms | cut | records | jobs a click | their worker ms |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 12 | 10 | 513 | 8,987 | 4.6 | 7 | 1,023 | 7 | 0.29 |
| 20 | 18 | 585 | 15,971 | 3.1 | 15 | 1,023 | 15 | 0.39 |
| 26 | 24 | 639 | 21,209 | 4.2 | 21 | 1,023 | 21 | 0.38 |
| 28 | 26 | 657 | 22,955 | 4.9 | 23 | 1,023 | 23 | 0.32 |

What these say:

- **Depth costs one node a level, on a click's path.** D = 28 against D = 12 is 16 more nodes a click, and the jobs along the chain.
- **In a flat world that chain is the cost.** Each level adds two jobs of about 13 ms, because every coarse chunk holds a whole plane. Deferring the far lods (§11.3) removes this from a click.
- **In an empty world the chain costs nothing**, since those chunks hold a speck: 15 jobs, 0.4 worker-ms. **An empty world can skip patches and deferral altogether, at first.** That holds while the build is small, and it'll climb toward the other worlds' cost as the build grows. I didn't measure a large build.
- **A flat world isn't cheap to look at.** About 2.5 million records and 10–15 worker-seconds to load, or 2.5–4 s across four workers. Most of those chunks should be identical, which a job cache keyed by stamp could reuse, though I haven't counted them, and colour that depends on position gets in the way.
- **The cap bends the far detail from D = 16 up**, which is why those cuts all read 1,165.

**Growing, for comparison.** Taking that box's D = 16 world to D = 17:

| how | new nodes | old cut's keys still valid |
|---|---:|---:|
| one-sided: the old root becomes child 0 | 1 | 11 of 11 |
| centred: each old child goes in an inner corner | 2 here, 9 at most | 0 of 11 |

One-sided growth is free, but it only grows toward +x, +y, +z. Centred growth moves every coordinate, so every chunk gets a new key. That's a flush, unless we re-key entries (records are chunk-local, so it could be done) and move colour ops along with it.

**My recommendation: don't build growth.** Start the world deep, build at its centre, and you have ±500,000 voxels at D = 20 with nothing to manage. If you ever hit the edge, one-sided growth is a line of code.

**What limits depth isn't the graph.** These come from reading the code and doing the arithmetic. I haven't seen them on screen:

- **The ray pass takes the eye as float32 voxels** (`uEye`). Raster is eye-relative and doesn't care. At the centre of D = 20 the eye rounds to 1/16 of a voxel; at D = 24, to 1 voxel; at D = 26, to 4. By density the path would trace 116–170 chunks of a flat cut at D ≥ 20, so this does matter. **This is why I'd stop at D = 20 for now.** Going deeper means an eye-relative ray pass, which touches the GLSL and CPU twins, or `?ray=off`.
- **The depth buffer is 24-bit.** Depth's step at distance z is about z² / (near × 2²⁴), and the cell drawn there is z/256 to z/128. So they're equal at about 65,000–131,000 voxels × near. With the eye 2 voxels off a surface, near is 1. A flat plane's coplanar tops won't fight, but far buildings on it might. Reversed Z on a 32-bit float buffer is the fix, and `rasterTMax` and its float64 copies would change with it.
- **Counts are float64**, so a single voxel vanishes from a count above 2⁵³, meaning chunks at lod 12 and up. The buried-chunk shortcut could then call a chunk with a hole "full". By my reading that's harmless, since a hole that small moves no cell at that lod, and the sketch's byte-for-byte comparisons only covered lod 0. A test should hold it. **The test said otherwise: the shortcut did differ from `expandChunk`, by 4 seam-tail records at lods 12–16, and it's fixed. See [edit-log.md](edit-log.md) §2.**

From memory, Minecraft's world is about 60 million blocks wide, which is D = 26. D = 20 is 1/64 of that width, and it's still a very long flight.

**The empty world has one real problem: there's nothing to click.** A pick misses, so the first block has no face. **My recommendation: a visible grid plane at the world's centre that a pick falls through to**, so a miss lands on the plane, and if the ray misses that too, the block goes at reach distance in the air. That also gives you something to see while the world holds nothing, and a flat world doesn't need it. There's a smaller trap too: `clearance` is infinite when empty, so near is 64 and a first block close by could clip until it's next read.

### 11.5 Colour: one per brush, and a better table

§10.5 said the grid of lists hardly registers. That was with side-8 boxes, about 111 to a grid cell. **Single voxels pack far tighter**: up to 262,144 in a 64³ cell, and a lookup that misses scans them all.

Snapping removes the need to scan. A block is on its own grid, so there's no overlap test, just **one hash probe per block size in use**, and the latest op wins across sizes:

| single voxels | packed in | most in one 64³ cell | grid of lists, ns a lookup | **hash, ns a lookup** | hash table MB |
|---:|---:|---:|---:|---:|---:|
| 1,000 | 256³ | 28 | 212 | **49** | 0.09 |
| 10,000 | 256³ | 179 | 1,848 | **36** | 0.75 |
| 100,000 | 256³ | 1,639 | 19,547 | **47** | 6 |
| 10,000 | 64³ | 10,000 | 90,968 | **40** | 0.75 |
| 100,000 | 64³ | 100,000 | **713,572** | **77** | 6 |

The grid of lists would have been up to about 9,000× slower, and a shown voxel makes at least one lookup. With the hash, real jobs barely notice:

| world | single voxels in 256³ | lod-0 job ms | lod-2 job ms |
|---|---:|---:|---:|
| kit D=16 | 0 | 5.5 | 20.1 |
| | 100,000 | 7.0 | 25.2 |
| terrain D=12 | 0 | 11.2 | 23.3 |
| | 100,000 | 10.7 | 27.1 |
| caves D=12 | 0 | 12.6 | 37.0 |
| | 100,000 | 11.9 | 40.4 |

The worst is about 25–30%, the kit's, on a loaded machine. 100,000 blocks is 5.5 hours of nonstop clicking at 5 a second. The table was held to a backward scan of 4,000 mixed-size ops on 40,000 points.

**So the colour of a voxel is:** the latest block covering it (the hash), or else the latest brush covering it (§10.5's list, since those are few and large, with the shape's own test), or else the world's field. A block's colour also wins over whatever it swallows.

**Three consequences of clicking, which I haven't built:**

- **§5's trap becomes the everyday case.** Break a block and place a different colour there, and the root's id returns to what it was, so a stamp sees nothing. That's a normal thing to do in Minecraft. Colour ops have to dirty by box from the first version, and the test should be exactly this: place red, break, place blue, then compare at rest with a twin.
- **The table overwrites, and undo needs what was there.** So the op log is the truth, and the table is an index each worker builds from it. An undo step is (root, op count).
- **Picking a colour off the world** (Minecraft's middle click) comes free: the same field, at the hit voxel. It fits one colour per brush.

### 11.6 Your three worlds

The choice of world moves one big item. §10.6 put the editor worker before anything on screen, because worker-built worlds have no interner. By world, from §4.1's table:

| world | a store on the page | to make one | a bad `intern` |
|---|---|---:|---:|
| flat, empty | would have, built there | none | tiny store, not measured |
| terrain | already | none | 5.9 ms |
| kit D=16 | a view | 1.2 ms | 0.00 ms |
| caves D=12 | a view | **437 ms** | **37.9 ms** |

**So only the caves need the editor worker, and it can come later.** Everything else can edit on the main thread, and the caves can too, with a hitch when you start and occasional dropped frames. That's a much smaller first version.

Things specific to each:

- **Kit:** an edit changes one place, not the part everywhere (§1), so its sharing survives. Occlusion is on here, and a new entry starts drawn (§3.4).
- **Terrain:** the simple one, and the first real world I'd try.
- **Caves:** the field's water is solid, so breaking beside a pool leaves a standing wall of water (§5). Nothing flows. Placed stone under the sea no longer turns blue, because the block's own colour wins.

**A trap in all of them: edits can be lost by accident.** `R` picks a random seed and reloads, `[` and `]` step it, and the world menu reloads too. Today none of that loses anything. With edits it would throw away your work, and a link can't hold edits either (§6). **My recommendation: leaving an edited world puts it on the shelf, automatically, with no dialog**, since the shelf already holds worlds as data. And in edit mode, those keys do nothing.

### 11.7 Input

The viewer's dragging on the canvas looks around, and the wheel sets speed, so clicking needs a mode:

| | fly mode, as now | edit mode |
|---|---|---|
| mouse | drag to look | pointer lock, a crosshair, moving looks |
| left, right | | break, place; held repeats |
| middle | | pick the colour under the crosshair |
| wheel | speed | block side, 1 to 64 |
| digits | | palette |
| `R` `[` `]` | seed | nothing |

The outline shows the block you'd affect, redrawn each frame from a pick. A place that would enclose the eye is refused, as Minecraft refuses a block on the player. Gamepad mapping can wait: the triggers and bumpers are taken ([gamepad.md](gamepad.md)), so it needs some thought.

### 11.8 The order

This replaces §10.6. The first thing to look at arrives at step 1, and the first thing to click at step 4:

1. **The flat and empty worlds, flying only.** New world kinds with `colourOf` fields and their `file.test.js` cases. It's small, and it's the first real look at depth in a browser: the far plane, the cap, and how the ray pass behaves at D = 20.
2. **The pure core**: `place`, `pick`, the colour table and its log, with dense oracles from the sketch, and the test that a coarse job's float64 counts can't hide a real change. *Done: [edit-log.md](edit-log.md).*
3. **`setRoot`, stamps with a colour revision, and tails in `stream-core.js`**, with frame invariants, simulated flights and the twin test, which must include break-and-recolour. The cover traps get fixed here, the empty-chunk one first. *Done, by a different route from §3.4: an edit is a transaction, so `coverOf` didn't change at all. See [edit-stream-log.md](edit-stream-log.md).*
4. **Edit mode in the flat and empty worlds**: crosshair, outline, place, break, a palette, block sizes, undo, whole jobs, on the main thread. **This is when you can feel it, and the first real latency measurement.** *Done: [edit-mode-log.md](edit-mode-log.md). On your GPU a place is about 30 ms and a break on the ground 72 to 101 ms.*
5. **Terrain and the kit**, with the brick test and the far lods waiting for a pause, and the shelf rule for leaving a world.
6. **Lod-0 patches and their small LRU, only if step 4 or 5 shows they're needed.** §11.3 suggests they may not be urgent.
7. **The caves**, with the editor worker if the hitches are as bad as §11.6 suggests.
8. **Brushes**: ball, ellipsoid, a free cube, each a colour, drag-out boxes. The same interface as blocks, and the "pick against the stroke's base" rule from §10.4 applies only here, since a block click re-picks by design.
9. **Files**: an edited world, with its op log as a new section. *(Done another way, 2026-11-27: an edited world saves flattened, as a baked world with no op log; open-questions.md §1, [save-edits-log.md](save-edits-log.md).)*

**What dropped out:** coalescing a 60 Hz stroke as a first concern, and §10.4's self-chasing brush, except for brushes. Holding a place button climbing toward you is what Minecraft does anyway. Not started, and unaffected by your answers: §9's Q5 (edit the part), Q6 (edits in a universe) and Q7 (ifsandwhats.md §11).

### 11.9 What I'd still ask

*Both answered, and you said to start building.*

1. **~~How big is a block, by default?~~ One voxel**, "and give the user some volume to play with and sculpt down from, think clay". So there's a new default world: a lump at the centre of a deep empty world. It also answers §11.4's "nothing to click", since the lump is something to click. The grid plane now only matters if you empty the lump setting.
2. **~~Fly, or walk?~~ Fly.**

Step 1 of §11.8 is done, with clay added: see [clay-log.md](clay-log.md).

## References

- R. E. Bryant, *Graph-Based Algorithms for Boolean Function Manipulation*, IEEE Trans. Computers, 1986: the memoized apply and the computed table.
- V. Careil, M. Billeter, E. Eisemann, [*Interactively Modifying Compressed Sparse Voxel Representations*](https://diglib.eg.org/handle/10.1111/cgf13916), Computer Graphics Forum 39(2), 2020. Code: [HashDAG](https://github.com/Phyronnaz/HashDAG).
- M. Molenaar, E. Eisemann, [*Editing Compact Voxel Representations on the GPU*](https://diglib.eg.org/handle/10.2312/pg20241310), Pacific Graphics 2024.

## The sketch

`node experiments/csg-sketch.mjs` (~25 min; `--quick` uses smaller caves and fewer points; `--only=de` picks sections, `--only=ijkl` is §10's and `--only=mnop` is §11's, about 10 min), printing all of the above and the rows I left out. It's a measurement, not a start on the engine: no tests of its own, nothing imports it, and it can be deleted once this is decided either way. It takes job times, so run it on an idle machine to get better absolutes than these.
