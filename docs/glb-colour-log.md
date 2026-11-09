# Coloured glTF assets: the log

The plan is [glb-colour-plan.md](glb-colour-plan.md); its §3 holds the decisions confirmed at the start (2026-11-08). This log records what each step built, what it measured, and what it changed in the plan.

## 1. Step 1: the bake (2026-11-08)

`node experiments/mesh-vdag.mjs <asset.glb>` now builds the skin and its words beside the shape, in the shape's store, in conservative mode:

- `skinOf` builds the skin, the voxels that get a word.
- `bakeSkin` bakes one word per skin voxel, in rank order.
- `shownOutside` lists the renderer's shown voxels.

All three live in `experiments/mesh-asset.mjs`. The words aren't written to the file yet; that is step 4.

**What it holds to.** The run stops if any of these fails:

- the skin lies inside the shape, by id, at every depth;
- every lod-0 record (fastChunk's records, the renderer's own notion of shown, faces against neighbouring chunks included) lies in the skin, at every depth;
- at D = 8, the skin equals a dense oracle of its own (`skinOracle`, sharing only `triBox` and `keep`);
- at D = 8, every word equals `baker`'s colour at its voxel. The voxels are visited by decoding each rank as a Morton code, not by the walk, so the rank order is checked too.

All held on the pack, the knight and the walker at D = 8, 10 and 12.

### What the plan had wrong: caps

The plan said every voxel that can show is in the skin. With the skin as label-mesh built it (the voxels an asset triangle touches), the pack missed 3 shown voxels of 105,812 at D = 8. The knight and the walker missed none.

The cause is a hole's cap. A cap decides what's inside, but it isn't the asset's surface, so it never makes a voxel.

- **Why the argument fails there.** Take an inside voxel next to an empty one. The surface crosses the segment between their centres. If an asset triangle crosses it, that triangle touches one of the two voxels, and it can't touch the empty one, which would then be filled. So it touches the inside voxel. A cap's crossing, though, can sit in the empty voxel's half of the segment, touching only the empty voxel.
- **The fix.** That half of the segment lies inside the inside voxel's box grown by 0.5. So the skin adds the shape's voxels whose box, grown to half-side 1, touches a cap:

| asset | added by caps, D = 8 | D = 10 | D = 12 |
|---|---:|---:|---:|
| pack (398 cap triangles) | 155 | 3,777 | 75,023 |
| knight (16) | 5 | 7 | 35 |
| walker (0) | 0 | 0 | 0 |

That is 0.1–0.2% of the pack's skin.

**One gap is left:** a closed shell with an alpha-cutout material. Its clear texels make no voxel but still bound the inside. None of these assets has one. The every-record check would catch it as a count.

### The numbers

The pack, the knight and the walker, conservative mode:

| asset | D | skin voxels | of occupied | shown | shown / skin | shape nodes | skin nodes | shape + skin | words raw | words gzip | B a word | bake s |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| pack | 8 | 131,266 | 78.3% | 105,812 | 80.6% | 7,959 | 8,271 | 9,854 | 0.5 MB | 0.1 MB | 1.14 | 2.9 |
| pack | 10 | 2,235,353 | 39.8% | 1,754,311 | 78.5% | 86,841 | 94,262 | 121,806 | 8.5 MB | 1.4 MB | 0.67 | 5.6 |
| pack | 12 | 36,308,923 | 13.1% | 28,419,124 | 78.3% | 720,781 | 774,280 | 1,041,108 | 138.5 MB | 10.7 MB | 0.31 | 16.7 |
| knight | 8 | 229,788 | 14.8% | 133,620 | 58.1% | 10,725 | 13,883 | 21,958 | 0.9 MB | 0.5 MB | 2.18 | 1.6 |
| knight | 10 | 3,718,850 | 4.0% | 2,197,149 | 59.1% | 100,314 | 130,696 | 217,279 | 14.2 MB | 4.7 MB | 1.32 | 3.6 |
| knight | 12 | 59,627,113 | 1.0% | 35,297,803 | 59.2% | 905,073 | 1,080,374 | 1,930,548 | 227.5 MB | 23.9 MB | 0.42 | 22.6 |
| walker | 8 | 132,108 | 17.0% | 75,938 | 57.5% | 6,809 | 8,527 | 13,434 | 0.5 MB | 0.3 MB | 2.16 | 1.4 |
| walker | 10 | 2,133,236 | 4.6% | 1,218,583 | 57.1% | 65,566 | 85,032 | 140,758 | 8.1 MB | 2.8 MB | 1.39 | 2.8 |
| walker | 12 | 34,183,019 | 1.2% | 19,439,573 | 56.9% | 571,789 | 680,670 | 1,214,904 | 130.4 MB | 15.8 MB | 0.49 | 13.8 |

Column notes:

- *Shown* is the lod-0 records of the solid shape.
- Node counts are what the roots reach. *Shape + skin* is both roots in one store: what a baked solid world ships.
- *Words gzip* is the rank-ordered word stream (4 bytes a word, the high byte 0) as one gzip stream.
- For scale, the shape's own file is 476 KB (pack), 677 KB (knight) and 411 KB (walker) at D = 10, and 5.8, 8.0 and 4.9 MB at D = 12.

The run took 0.9 GB (pack) to 1.3 GB (knight) at D = 12.

### Readings

1. **The words cost more than the shape, and the gap closes with depth.** At D = 10 the pack's words gzip to 1.4 MB against a 476 KB shape file; the knight's to 4.7 MB against 677 KB. Per word, gzip falls from 1.1–2.2 bytes at D = 8 to 0.3–0.5 at D = 12. Neighbours in Morton order share a texel more often as voxels shrink. The step-4 file should try a predictor (difference from the previous word, per channel) before gzip, as Q14 expected.

2. **The skin is the right superset, and a surface DAG would save 20–43% of the words.** The shown share is steady across depths: 78–81% of the skin on the pack, 57–59% on the two characters. The characters' skins are thicker than what shows: a conservative surface touches about 1.7 voxels for each one shown. Nothing in the file's shape would change (a bit DAG, words by rank), so a surface DAG stays a later option, as §3 says. It would need a neighbour test over the DAG that doesn't exist yet.

3. **The bake is fast enough for an import tool.** It takes 1.4–5.6 s at D ≤ 10 and 14–23 s at D = 12. The per-voxel `baker` costs 24–72 µs a voxel, which would have been about 45 minutes for the pack at D = 12. The walk's triangle tests per word fall with depth, from 150–590 at D = 8 to 3.5–7 at D = 12, because a voxel's candidate list shrinks to its few neighbouring triangles.

4. **Hollow (`--hollow`, decision 5) ships 26–44% fewer nodes and draws twice the lod-0 quads on the characters.**

| asset, D = 12 | nodes, solid + skin | nodes, hollow | saved | lod-0 quads, solid | hollow |
|---|---:|---:|---:|---:|---:|
| pack | 1,041,108 | 774,280 | 26% | 55.6M | 72.0M (1.30×) |
| knight | 1,930,548 | 1,080,374 | 44% | 59.6M | 119.1M (2.00×) |
| walker | 1,214,904 | 680,670 | 44% | 34.3M | 68.3M (1.99×) |

   - **The extra quads are each shell's inner faces.** They are drawn but hidden behind the outer ones. The characters are thick bodies with a skin about 1.7 voxels deep, so their faces double. The pack is mostly thin pieces and open sheets, where the inside was small to begin with.
   - **Hollow's file alone is a little larger than the solid shape's** (518 KB against 476 KB for the pack at D = 10), because the skin has more nodes than the shape. The saving comes only because a baked solid world must ship both DAGs.
   - **Next to the words, the saving is small.** At the pack's D = 10, the words are 1.4 MB gzipped against about half a megabyte for either DAG.
   - **The far lods aren't measured yet.** The adaptive rule reads counts, and a hollow coarse cell holds fewer voxels. That waits for step 6's screenshots.
   - **My lean:** keep solid as the default and `--hollow` as the option you asked for. Doubling the triangles costs every frame; the node saving is paid once, at load.

5. **The previews barely moved.** The baker's tie rule is now "lowest triangle index", so the walk can be held to it word for word. That changed 10 pixels across the 21 previews of the three assets at D = 8 and 10, each by at most 6 of 255 in one channel. They were exact floating-point ties between neighbouring triangles. Every `.vdag` is byte for byte what it was, and `--hollow`'s previews equal the solid ones byte for byte. Seen from outside, the hollow world shows the same voxels.

### What step 2 takes from this

- **A word is rgb8** (`r | g << 8 | b << 16`, attr-core's field format), so `field(x, y, z)` returns it unchanged. `cellAttr` asks lod 0 at the voxel's centre (`x + 0.5`, …), so the baked field floors its arguments.
- **Rank order is store.child's octant order** (bit 0 x, bit 1 y, bit 2 z), depth first.
- **The all-inside fallback is real at coarse lods only.** At lod 0 every shown voxel has a word, checked at every depth here. A coarse cell can still hold occupied voxels and no skin, a solid world's thick insides at a coarse lod. That needs the fallback.
- **The skin may be the shape itself** (hollow): the core must not assume two different roots.
