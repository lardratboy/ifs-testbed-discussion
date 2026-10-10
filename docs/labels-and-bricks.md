# Edge labels and 8³ bricks: the two design questions from step 2

Open questions 2 and 3 from [hashcons-findings.md](hashcons-findings.md), explained at more length because the short form wasn't clear. Numbers are from [hashcons-results.md](hashcons-results.md).

## Q2. What "6-bit Oh labels on every pointer" means, and what it costs

### What a pointer holds today

In a sparse voxel DAG (SVDAG), a node is a child mask plus one pointer per non-empty child. Hash-consing means two children that are *identical* subtrees get the same pointer, so the subtree is stored once.

An SSVDAG (symmetry-aware SVDAG) goes one step further: two children that are the same subtree *up to a rotation or mirror* also share storage. The pointer then has to say which transform turns the stored copy into the child you actually have:

```
 SVDAG pointer:   [ ............ 32-bit node index ............ ]
 SSVDAG pointer:  [ label | ...... 26- or 29-bit node index ..... ]
                    3 bits: one of 8 mirrors        (the original SSVDAG paper)
                    6 bits: one of 48 cube symmetries (Oh, what the specimens fold by)
```

The label is the `pose` that `dag-core.js`'s `createClasses` computes for every node.

### What it buys (measured)

"Oh gain" is DAG nodes ÷ Oh classes, i.e. how much smaller the labelled DAG is than the plain one:

| content | Oh gain | mirror-only gain |
|---|---|---|
| block-showroom specimens folded by Oh, R=256 | 39× | 8.0× |
| specimens folded by Td | 20× | 4.0× |
| specimens folded by C3 (a 3-fold rotation) | 4.2× | 1.3× (mirrors can't express rotation) |
| unfolded specimens (C1) | 1.3× | 1.1× |
| sphere / shell / gyroid, R=256 | 36–37× | — |
| torus | 15× | — |
| terrain, blob, half-space, box | 1.0–3.6× | — |

So labels are worth a lot for anything symmetric and close to nothing for asymmetric content.

### What it costs

1. **Bits.** None, as long as the label is packed into the pointer. 26 bits of index allows 67M nodes per DAG. Step 2 found that one DAG per 64³ chunk is enough, and a chunk has tens of thousands of nodes at most.
2. **Traversal.** This is the real cost. When a ray (or a point query) descends through a labelled pointer, everything below that pointer is in a rotated frame. The traversal keeps a **running transform**, one byte, and each descent step does two small table lookups:
   - compose: `g = MUL[g][label]` (a 48×48 table);
   - find the child: `stored octant = OCT[g⁻¹][octant you want]` (a 48×8 table).

   With mirrors only, both lookups become XORs of 3 bits, which is why the SSVDAG paper stopped at mirrors. With all 48 elements, axis permutations need the tables, or a swizzle of the ray direction. In a shader that's a few instructions per step in the innermost loop. It's probably small next to the memory fetch it accompanies, but it is not free, and it hasn't been measured.
3. **Leaves.** A 4³ leaf (a 64-bit mask) is stored in its canonical pose. Rather than rotating 64 bits on every read, you transform the *query coordinate* into the leaf's frame. That costs the same as one more descent step.
4. **Building.** The class pass costs about 1 s per 256³ specimen for both label sets (measured, [hashcons-log.md §3](hashcons-log.md)).
5. **Editing.** Changing one voxel inside a shared subtree means un-sharing it. Labels make the subtree's sharers harder to find. That only matters if the engine becomes editable (Q4).

### So the decision is

*Do we accept a running-transform byte and two table lookups per step in the traversal loop, in exchange for |G|× smaller symmetric content?*

My recommendation is yes, with the full 48 labels. The data says the payoff is large exactly where this project's content lives, and mirrors alone give it up for every rotation.

A cheap hedge: put the label field in the format now, and decode it in the first traversal prototype. Then measure the per-step cost on real hardware before committing the shader to it. Content with no symmetry simply always has label 0.

## Q3. A 64×64 tile holding eight 8³ bricks: why might we not want it?

You asked why we wouldn't. Mostly we would. There are three things to get right, though, and one of them could reverse the brick-size answer.

### The layout

A 16³ brick, sliced, is 16 slices of 16×16. Arranged 4×4, that's exactly a 64×64 tile, which is stratum's mode 1. An 8³ brick is 8 slices of 8×8, which fits a 32×16 rectangle. Eight of them, 2 across and 4 down, fill a 64×64 tile again:

```
 64×64 tile = one 16³ region, eight 8³ slots in Morton order
 ┌────────┬────────┐
 │ slot 0 │ slot 1 │   each slot: 32×16 texels = one 8³ brick
 ├────────┼────────┤   (8 slices of 8×8, laid out 4 across, 2 down)
 │ slot 2 │ slot 3 │
 ├────────┼────────┤
 │ slot 4 │ slot 5 │
 ├────────┼────────┤
 │ slot 6 │ slot 7 │
 └────────┴────────┘
```

### 1. The tile must be a container of slots, not the unit of residency

If the tile were the unit, all eight 8³ bricks of a 16³ region would load and evict together. Empty or unneeded siblings would still hold their slots, and we'd have bought back exactly the 16³ waste the measurement says to avoid. So:

- each slot is allocated, filled and evicted on its own;
- the tile is just how the atlas packs slots.

With deduplication there's a further reason. A unique brick is shared by many positions, so it has no fixed set of neighbours to travel with.

### 2. Hardware filtering would need an apron, and that changes the answer

If attributes are sampled with hardware trilinear filtering, every brick needs a one-voxel border copied from its neighbours, or the seams show.

| brick | stored with apron | overhead |
|---|---|---|
| 8³ | 10³ | +95% |
| 16³ | 18³ | +42% |

That flips part of the brick-size result. For the porous specimens at R=256, attributes were 205 MB at 8³ against 261 MB at 16³. With aprons they become about 400 MB against 372 MB, so 16³ wins slightly.

For smooth content (the shapes), 8³'s lead survives the apron: 18.0 MB against 31.2 MB without it, 35.2 MB against 44.4 MB with it ([hashcons-findings.md](hashcons-findings.md), Step 2b).

If voxels are drawn as cubes with nearest sampling, which is what the testbed and block-showroom do, no apron is needed and 8³ wins outright.

**This is worth a decision from you: do we ever want filtered (smooth) attributes, or always crisp cubes?**

> **Decided (2026-10-09): crisp.** Voxels are drawn as cubes with nearest sampling, so no brick carries an apron and 8³ wins on every corpus. Q16 is closed at 8³.

### 3. 8³ sits between the 64-tree's levels

The 64-tree (4³ nodes, two binary levels each) has nodes at 4³, 16³ and 64³. An 8³ brick is at the odd level in between, so a 16³ node can't point at 8³ bricks as its 4×4×4 children.

The tile above is the fix. Make the bottom of the 64-tree a **16³ page node**: an 8-bit mask saying which octants have a brick, plus up to eight brick pointers. The page node is just the binary 2³ step that 8³ needs, and it maps one-to-one onto the 64×64 tile's eight slots. Morton order inside the tile then matches Morton order everywhere else, which is follow-up 8 from step 1: bricks should be Morton, too.

### So

Yes to the 64×64 tile of eight 8³ slots, provided that:

- slots are independent;
- the 64-tree bottoms out in a 16³ page node;
- attributes use nearest sampling.

~~If you want filtered attributes, the brick size should be re-measured with aprons included before Q16 is closed.~~ Not needed: attributes are crisp (decided 2026-10-09), so Q16 is closed at 8³.
