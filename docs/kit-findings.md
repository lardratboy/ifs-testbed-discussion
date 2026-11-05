# The kit world: findings (2026-11-03)

The kit world is built ([kit-log.md](kit-log.md)). Its numbers are in [kit-results.md](kit-results.md), and as a world of the streamer and ray experiments in [stream-results.md](stream-results.md) and [ray-results.md](ray-results.md), all regenerated today. This note reads them against your brief: **big, interesting to look at, and interactive**.

## 1. Big, and cheap

| kit (`?kit=`) | side | voxels | nodes | Oh classes | built |
|---|---|---|---|---|---|
| D = 12, default | 4,096³ | 2.1 billion | 4,935 | 325 | 37 ms |
| **D = 14, default** | 16,384³ | **86 billion** | **6,261** | 353 | 43 ms |
| D = 16, default | 65,536³ | **3.4 trillion** | 6,990 | 371 | 48 ms |

- **The ground costs nothing.** With the ground on, D = 14 has 6,261 nodes; floating, 7,110. The grounded kit has fewer nodes, because the upright levels and the floors use 4 turns instead of 24. It has the same Oh classes (353 against 353), and more voxels (86 billion against 38), because floors are solid.
- **Turning still costs one class.** The sketch's reading holds in the world: under 48 transforms a kit is 5–7% of its nodes, and under SSVDAG's 8 mirrors it's 25–26%.
- **The libraries are the knob that costs.** Nodes grow about linearly with their sizes:
  - one assembly a level: 1,544 nodes;
  - the default: 6,261;
  - libraries of 128, 64, 32 and 16: 42,554 nodes, 118 ms;
  - libraries of 1,024, 256, 64 and 16: 222,949 nodes, 0.5 s.

  The voxels hardly change (77–101 billion), so larger libraries buy variety, not size.
- **The ornaments are the costliest parts.** Each specimen adds ~570 nodes with its turns. With 0 ornaments the D = 14 kit is 3,449 nodes; with the default 4 it's 6,261, so they're 45% of it; with 16 it's 12,529.
- **The plan is free.** Rebuilding every choice from the descriptor takes 0.01–0.2 ms (1.4 ms at the largest libraries), which is why the workers can rebuild the colour field and nothing is shipped.

## 2. Interesting to look at

At street level, yes: see [stream-kit-street.png](images/stream-kit-street.png) in the viewer and [kit-street.png](images/kit-street.png) / [kit-d16-street.png](images/kit-d16-street.png) on the CPU. Assemblies stand at every scale, on floors, each a patch of colour that turns with it. Repeats show as repeated colour, as decision 6 meant them to.

From outside, it depends on the colour frame:
- [kit-far.png](images/kit-far.png) (CPU) and [stream-kit-default-level4.png](images/stream-kit-default-level4.png) (viewer), in level-4 frames (4,096³), read as a court: a floor of nested floors, a low wall, a tower in the middle;
- in the default level-2 frames (256³), the same view is confetti at D = 14 ([stream-kit-default.png](images/stream-kit-default.png)) and grey at D = 16 ([stream-kit-d16.png](images/stream-kit-d16.png)).

The reason: from outside, the cut is 17 leaves at lods 6–9, so a coarse cell is 64–512 voxels. A cell as big as a colour frame averages that frame's whole gamut, and the mean of a gamut is grey. Grey samples from empty slots, which a coarse mean's sub-cell centres can hit, push it further. This isn't a bug: it's what a gamut does when it's seen at a scale coarser than its frame. It is also the view the viewer opens on (question 1).

## 3. Interactive

**Without colour, the kit streams as well as the terrain.** From the street, at detail 2 ([stream-results.md](stream-results.md) §1, §3):

| world | leaves + split | MB | cubes | job ms median | flight at 256 chunks/s, 4 workers: fallback / coarse / holes / settle |
|---|---|---|---|---|---|
| terrain, D = 11 | 387 + 76 | 5.6 | 1.1M | 15.4 | 0.53 / 0.08 / 0 / 0 ms |
| kit, D = 14 | 427 + 91 | 38.1 | 8.4M | 6.4 | 0.35 / 0.10 / 0 / 0 ms |
| kit, D = 16 | 682 + 133 | 55.6 | 12.4M | 7.4 | 0.37 / 0.10 / 0 / 0 ms |

The kit's cut is no bigger than the terrain's and its jobs are faster, but the view holds 8–11 times the cubes. At D = 16 the cut reaches lod 8, so the view falls back up to 5 lods mid-flight; it never shows a hole and settles at once.

**With colour, jobs are about 3× slower.** That's 18 ms median at the D = 14 street and 22 ms at D = 16 ([kit-results.md](kit-results.md) §3). The whole D = 16 street cut is 18 s on one thread, so about 4.5 s on 4 workers from cold. It started at 5× (30 ms); a frame cache in the colour field halved it ([kit-log.md](kit-log.md) §4). What remains is chunk-core's coarse mean (8 sub-cells a record), which every world pays, but the kit pays it on 8–11 times the records.

The flights above come from `stream.mjs`, whose jobs carry no colour, so they're the floor, not the viewer's experience. The viewer will fall back more than they say (question 3).

**The ray path takes the kit as it is.** From the street at D = 14 ([ray-results.md](ray-results.md)):
- the density rule (by occupancy) traces 104 of 427 chunks and rasterizes the rest;
- that holds 26.9 MB against raster's 38.1, and 5.4M cubes against 8.4M;
- the bounded march is 9.2 steps a pixel, and 2.5 over the stencilled pixels alone.

How that compares on a real GPU needs your bench (question 4).

**A cache of copies wouldn't pay.** The plan's §3 suggested a repeated-chunk cache, keyed by node and lod, since most chunks are copies. In the D = 14 and D = 16 street cuts only 58–61% of chunks are distinct (lod, node) pairs, so 40% are copies. But 94–97% of the jobs' outputs are distinct, even without colour (records alone, the *distinct records* column). A chunk's records depend on its neighbours too: the apron hides faces against them, and the seams open where they aren't drawn. The kit's copies rarely have the same neighbours. So such a cache would save 3–6% of jobs, and I'd drop the idea.

## 4. Questions

1. **The colour from a distance.** In the default level-2 frames, the view the viewer opens on is confetti at D = 14 and grey at D = 16. Three ways:
   - **(a)** leave it; the colour frame control fixes it by hand (level 4 from outside);
   - **(b)** default the colour level to L − 3 (so 1, 2 and 3 at D = 12, 14 and 16), and say so in the HUD;
   - **(c)** a two-scale colour: the fine gamut (level 2) blended with a coarse one (level L − 1), so far views read as large gradients and near views keep each assembly's own patch.

   I'd pick (c): it serves both distances without a control. It goes past your "gamut is good enough for now", though, so it's your call.

[BPT: I also pick (c) ]

2. **The opening view.** The viewer opens outside the low corner (the sketch's far view), where the kit is 17 coarse chunks. From a street (`?eye=328,1966,328&yaw=0.78&pitch=-0.05` at D = 14) it is what makes the kit worth flying. I'd open on the street, with the outside one a keypress away. Which do you want?

[BPT: let's open on the street ]

3. **Colour in the simulated flights.** `stream.mjs` flies without colour, which is the floor for every world but hides 3× for the kit. Should its flights carry each world's colour? That regenerates every row of stream-results.md, about 10 min. I'd do it, since it's the number "interactive" rests on.

[BPT: 10 minutes of what? not sure I understand ]

4. *(Benched 2026-11-04, D = 16 street: [path-occupancy.md](path-occupancy.md) §7. Ray ≥ lod 3 was best at 14.23 ms, 14% under raster only; the default rule was worst at 17.93, because the kit's rays cost half what its occupancy predicts. Its question 4 asks what to do about it.)* **A bench on your GPU.** `?bench` runs on the view it opens with:
   - street, D = 14: `stream-viewer.html?world=kit:1&kit=14,8.6.4.3,4,1,2&eye=328,1966,328&yaw=0.78&pitch=-0.05&bench`
   - street, D = 16: `stream-viewer.html?world=kit:1&kit=16,8.6.4.3.2,4,1,2&eye=1311,7864,1311&yaw=0.78&pitch=-0.05&bench`

   The bench times go in `experiments/path-cost.mjs`'s `VIEWS` as before.
5. **Ornaments.** At 4 (the default), specimens are a third of the bottom library and 45% of the kit's nodes. Up close they read as texture on the structure. Do you want more of them, or fewer?

[BPT: I think it looks about right for now ]

## 5. A larger set of ornaments (2026-11-04)

You asked what it would cost to raise the ornaments from 0…16 to 1…2,048. Measured by [experiments/kit-ornaments.mjs](../experiments/kit-ornaments.mjs) (~1 min, prints only), which sets the descriptor past `KIT_LIMITS.ornaments`. Seed 1, default libraries unless given.

**The short answer:** memory and streaming hardly notice, the build gets about 20 times slower, and at the default library sizes the kit loses its structure. Ornaments compete with the 8 structural parts for every slot that isn't a floor, so at 2,048 nearly every such slot holds a specimen.

### The build

| D | ornaments | libraries | nodes | Oh classes | build ms (parts + compose) | ornaments used | ornament share of non-floor level-1 slots |
|---|---|---|---|---|---|---|---|
| 14 | 0 | 8·6·4·3 | 3,449 | 226 | 20 (4 + 12) | 0 | 0% |
| 14 | **4 (today)** | 8·6·4·3 | 6,261 | 353 | 63 (18 + 40) | 4 | 24% |
| 14 | 16 (today's max) | 8·6·4·3 | 12,529 | 542 | 132 (20 + 104) | 16 | 58% |
| 14 | 64 | 8·6·4·3 | 28,959 | 1,139 | 321 (49 + 267) | 55 | 83% |
| 14 | 256 | 8·6·4·3 | 59,606 | 2,212 | 647 (105 + 530) | 125 | 97% |
| 14 | 1,024 | 8·6·4·3 | 61,842 | 2,305 | 928 (356 + 560) | 160 | 98% |
| 14 | 2,048 | 8·6·4·3 | 67,009 | 2,556 | 1,262 (641 + 601) | 166 | 98% |
| 16 | 2,048 | 8·6·4·3·2 | 67,738 | 2,574 | 1,639 (679 + 947) | 166 | 98% |
| 14 | 2,048 | **64**·6·4·3 | 350,079 | 12,944 | 2,505 (616 + 1,814) | 1,042 | 99% |
| 14 | 2,048 | **256·16**·4·3 | 647,765 | — | 3,883 (630 + 3,074) | 1,948 | 99% |

What the table says:
- **Nodes level off.** At the default sizes the level-1 library has only 176 slots that aren't floors, so it can place at most about 166 different ornaments. The rest are generated and then pruned. From 256 to 2,048 ornaments the kit gains only 7,000 nodes. Nodes follow how many ornaments are *placed*, about 360 a placed ornament with its turns, not how many exist.
- **Most of the cost is generating them.** 2,048 block-showroom specimens at R = 16 take 0.63 s to generate and intern: 76,270 nodes, 37 each before any turn. 2,033 are distinct, so 15 repeat, and every distinct one is its own Oh class. The build runs on the main thread, so a 1.3 s build is a 1.3 s freeze on every kit change, not just a new seed.
- **Using them all needs a bigger level-1 library.** At 256 entries the kit places 1,948 ornaments, in 648K nodes and 3.9 s. That is still under the kit's 4M-node limit, but it is a build for workers, not the main thread.
- **The look is the real cost.** The ornament share goes from 24% today to 58% at the current maximum and 98% at 2,048, leaving the structural parts about 2% of the slots that aren't floors. Only the floors stay structural, since they draw from the block, slab and step only. The sketch already showed where that ends: a kit of specimens alone "reads as coral, not structure" (kit-plan.md §1).

### Streaming: unchanged

The D = 14 street (detail 2, colour), as in kit-results.md §3:

| ornaments | chunks | leaves | cubes | job ms median | jobs s | distinct records |
|---|---|---|---|---|---|---|
| 4 | 518 | 427 | 9.95M | 16.4 | 9.5 | 489 (94%) |
| 16 | 518 | 427 | 9.48M | 18.3 | 10.1 | 489 (94%) |
| 256 | 518 | 427 | 8.43M | 17.4 | 9.4 | 487 (94%) |
| 2,048 | 518 | 427 | 7.60M | 16.3 | 8.9 | 488 (94%) |

The cut is the same 518 chunks, because ornaments don't change where anything is, and the jobs cost the same. The view holds fewer cubes as ornaments grow, because specimens are sparser than slabs and blocks. Chunks were already 94% distinct, so a large set doesn't make the views more unique either. Each worker's copy of the store grows with the nodes, about 36 bytes a node: 0.2 MB today, 2.4 MB at 67K nodes, 23 MB at 648K, and the main thread holds one more copy. Not measured: the ray path's brick dedup, where more distinct ornaments would mean fewer shared bricks.

### Questions (answered 2026-11-04; built: [kit-log.md](kit-log.md) §8)

Your answers: a share, yes (a two-entry weighted table for now); cache the ornaments, yes, so random changes where they go and not what they are (one library for every seed); build in workers, yes; the cap 256.

1. **An ornament share, separate from the count?** A slot would draw "ornament or structure" first, at a fixed rate (say 25%, about today's default), then which one. A large set then adds variety without drowning the structure. It adds a draw, which moves every later choice, so the pinned kits (stream.test.js's D = 10 kit at seeds 1 and 2) would need new numbers from `buildKit`. My pick, if you want a big set.
2. **Cache the ornaments by seed?** They depend only on the seed, so changing the libraries, the ground or D would reuse them and skip the 0.63 s.
3. **Build the kit in a worker** when the level-1 library is large enough to place them all? Seconds, not milliseconds, as the lattice and the caves already are.
4. **The cap.** 2,048, or a smaller set such as 256? Today's level-1 library places only about 125–166 ornaments, so past 256 a larger set buys nothing unless the library grows with it.
