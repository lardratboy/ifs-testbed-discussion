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
