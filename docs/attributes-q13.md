# Q13: the attribute word

**Decided (your call, 2026-10-10):** every voxel's attribute is **one 32-bit word**. 18 bits hold RGB at 6 bits per channel, and 14 bits are reserved for later.

This replaces the earlier suggestion of an 8-bit palette index ([ifsandwhats.md](../ifsandwhats.md) §11 Q13). Q16 already decided that attributes are **crisp** (nearest-sampled, never filtered, so pages carry no apron), and that still holds.

This note records the decision, the bit layout, what the word costs against numbers already measured, the storage layout that follows from it, and what it changes elsewhere. *Step 6 built it ([attrs-findings.md](attrs-findings.md)); §6's estimates are measured there (§3).*

## 1. What the word gives up and gains

- **6 bits per channel** is 262,144 colours, with 64 steps per channel. A slow gradient across a large surface steps every 1/64. Under lighting that can band in dark ramps, and the 14 reserved bits are where more precision could go if it shows.
- **No palette.** Content doesn't need a palette built per chunk or per world, and a coarse cell can take the *mean* of its children's colours instead of the mode of their indices (§4).
- **No "0 = empty".** The palette suggestion reserved index 0 for empty space. Occupancy lives in the DAG (§5.5), so the attribute never has to say "empty", and a zero word is just black.

## 2. Bit layout: decided, A

**Decided (your call, 2026-10-10): layout A**, colour in the high 6 bits of each colour byte.

Two candidates:

| | A: RGBA8 bytes | B: one packed uint32 |
|---|---|---|
| colour | top 6 bits of bytes R, G, B | bits 0–5 r, 6–11 g, 12–17 b |
| reserved | low 2 bits of R, G, B (6) + all of A (8) | bits 18–31, contiguous |
| texture format | `RGBA8UI` (or `RGBA8`), in every API | `R32UI` |
| image codecs (Q14) | each channel stays in its own byte | g straddles bytes 0 and 1, b straddles 1 and 2 |
| decode | `texel.rgb >> 2` | three shifts and masks |

**Why A.** PNG's filters and WebP-lossless's transforms (subtract-green, the colour transform) predict per byte and per channel. B mixes two channels in each of its low bytes, so those predictors see noise. I haven't measured this; it was the reason to prefer A, and it's worth one measurement when the first attribute images exist. A also leaves a whole byte (A) for the first reserved field, which is the likely home of a material id.

B's case is that the 14 bits are contiguous and that it reads like the instance record (`packRecord`). A's reserved bits come in pieces (2 + 2 + 2 + 8).

If A is sampled as normalized `RGBA8`, the low 2 bits shift a colour by up to 3/255. That's invisible, but it isn't exact, so the decode should read integers (`RGBA8UI`) and shift.

When the code lands, the layout gets the same rule as the record: decided in one JS function and one GLSL string, changed together, and held by a probe.

## 3. Reserved bits

- **Writers write 0 and readers ignore them**, so anything baked before a field is defined stays valid after.
- **Each future field must declare three things:** its bits; its reduction for coarse lods (§4), since a mean is wrong for an id; and whether it survives lossy compression (§5).

Candidates mentioned so far, none decided: a material id (8 bits, byte A), an emissive flag, a coverage level for Q6's parked partial-coverage question (the record also has 2 spare bits for that), or extra colour precision.

**Decided 2026-11-08, not built: version 2, RGB888 + Material8** ([colororgeneralfields.md](colororgeneralfields.md) §10). The low 2 bits of R, G and B complete the colour to 8 bits a channel, and the A byte is a material id. The three things this section asks of a field:

- **Bits:** the low 2 of each colour byte, then all of A.
- **Reductions:** colour keeps the count-weighted mean. The material takes the count-weighted plurality of the points the mean samples. That's an approximation, chosen to start with.
- **Compression:** colour may be lossy, but A must be lossless.

Words written before stay valid: zero low bits, material 0. The coverage level now has only the record's 2 spare bits.

## 4. Coarse lods

[coverage-findings.md](coverage-findings.md) question 4 planned "the mode of the children's palette indices", computed in the same per-brick pass that picks the kept coarse cells. With RGB the natural reduction is the **mean of the occupied children's colours**. "Crisp" constrains how a colour is *sampled* when drawing, not how a coarse colour is *built*, so averaging at build time is fine. The reserved fields each bring their own reduction (§3).

## 5. Image streaming (Q14)

ifsandwhats.md §9.1 said colour attributes "can tolerate lossy WebP or AVIF". With this word, that only holds while the reserved bits are unused: a lossy codec would garble an id or a flag. So **attribute images are lossless** (PNG or lossless WebP). If lossy colour is ever wanted, colour and the reserved bits would have to go in separate images.

## 6. What it costs

A 4-byte word is 4× every attribute figure quoted so far, which were all at 1 B per voxel. Attributes now dominate memory everywhere, so *where* they are stored matters more than the word's size.

**Whole specimens** (step 2, [hashcons-findings.md](hashcons-findings.md) §4 and step 2b), stored as full 8³ tiles of surface bricks:

| corpus | at 1 B/voxel | at 4 B/voxel |
|---|---|---|
| porous specimens, R = 256 | 205 MB | 820 MB |
| simple shapes, R = 256 | 18.0 MB | 72 MB |
| §5.7's budget, 48M resident voxels | 48 MB | 192 MB |

**A view** (step 5, [ray-findings.md](ray-findings.md) §1), two ways of storing it:

| world | occupancy pages (traced) | attributes as full 8³ tiles per slot (2 KB each) | attributes per shown voxel (one per raster cube) |
|---|---|---|---|
| seed row #42.0 | 1.02 MB | 151 MB | 7.1 MB |
| Oh uniform row | 0.53 MB | 58 MB | 1.1 MB |
| graph row ·FEV/OFEV | 1.19 MB | 628 MB | 61.6 MB |
| terrain D = 11 | 2.73 MB | 736 MB | 5.4 MB |
| sphere D = 12 | 1.14 MB | 124 MB | 1.4 MB |
| half-space D = 12 | 0.67 MB | 267 MB | 2.9 MB |

(Full tiles: slots used × 2 KB. Per shown voxel: raster cubes × 4 B. Both computed from ray-findings' table, not measured on their own.)

What that says:

- **Full 8³ tiles per brick slot are out at 4 B.** They cost about 100–500× the traced occupancy. Surface fill at 8³ is 7–12% on smooth shapes and 32% on porous specimens (step 2), so most of a tile describes voxels nobody sees.
- **Storing only shown voxels is the workable layout, and it's decided (your call, 2026-10-10)** for both paths. Each brick slot keeps an offset into a flat attribute buffer, and a voxel's index is the rank of its cell among the brick's shown cells (a popcount over the brick's shown mask below the cell). This is the standard compaction of ESVO and Dado et al. It needs the shown mask per brick, which the ray path doesn't store yet (it stores occupancy).
- **Attributes don't share the bricks' dedup.** The ray atlas keeps one brick per (DAG node, lod), so a row's view needs 26–44 distinct bricks. A stored colour belongs to a place in the world, not to a node, so it can't ride that dedup: the attribute pool grows with slots (or shown voxels), not with distinct bricks. That's §5.5's split (occupancy deduplicated, attributes not), now with numbers. Colours generated from the address (as `colorize` does on the testbed) cost nothing to store, and stay the cheap case.
- **Raster records double.** If the raster path carries one word per record, a view's 1–100 MB of records becomes 2–200 MB. Fetching the word by (brick slot, rank) instead keeps the record at 4 bytes.

## 7. Questions this raises

1. ~~**Layout A or B** (§2)?~~ Decided: A, colour in the high 6 bits of each colour byte.
2. ~~**Shown-voxel compaction** (§6) as the storage layout, for both paths?~~ Decided: yes. It's the only option above that fits a browser budget on porous views. The cost is that "which voxels are shown" becomes part of the page format: a ray page must carry a shown mask per brick beside its occupancy, and the raster path must find a record's word by (brick slot, rank) rather than by its position in the record buffer. Both are for when attributes get code.
