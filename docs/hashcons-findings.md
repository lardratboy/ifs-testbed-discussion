# Step 2 findings: what the hash-cons numbers say

My reading of [hashcons-results.md](hashcons-results.md), which is generated. Every number here is from that file or from [data/hashcons.json](data/hashcons.json): 306 non-empty block-showroom specimens at R = 16, 64 and 256, from block-showroom commit `de33159`, in an 82 s run (1.0 GB peak). The method is in [hashcons-plan.md](hashcons-plan.md), and how it went is in [hashcons-log.md](hashcons-log.md).

"Nodes" means levels 2 and up: 4³ leaves (one 64-bit mask each) and everything above them.

## The short version

1. **The symmetry work pays off as compression, almost exactly by |G|.** With Oh-labelled edges, a specimen folded by a group of order |G| has about |G| times fewer nodes than its plain DAG, and the gap closes as R grows. Oh (48) goes 10× → 30× → 39× at R = 16 → 64 → 256, and Td (24) goes 6.5× → 14× → 20×. Bytes follow nodes closely: 38× for Oh at R=256.
2. **SSVDAG's 8 mirrors aren't enough for this content.** They cap at 8× and miss rotations entirely. For C3 they give 1.1–1.3× where Oh labels give 2.6–4.2×. The full 48 labels cost 6 bits per pointer instead of 3, and here that's worth it.
3. **Without labels, global specimens barely deduplicate above 16³.** Plain hash-consing gives 2.9× over the SVO for the R=256 corpus. Almost all of it is at 2³ and 4³, where the patterns run out; from 32³ up, the ratio is 1.0–1.1×. The labels, by contrast, give a steady ~3.5× at *every* level, because the symmetry is global.
4. **Tier-folded specimens are the reverse: IFS-like.** Folding each tier by its own group makes subtrees repeat as translated copies. Plain hash-consing gives 151× on the R=256 tier corpus (818× is the median for the radix-2 `bin8` stack), and the labels add only 1.0–1.5×. That's ifsandwhats.md §1's claim, seen on content nobody designed as an IFS.
5. **Q16: 8³ beats 16³ on this content.** At R=256:
   - occupancy pages plus the tree above them come to **18.3 MB at 8³ against 26.9 MB at 16³**;
   - attribute pages at 1 B/voxel come to **205 MB against 261 MB**: 16³ costs 27% more;
   - surface fill is 32% against 25%.

   4³ would be smaller still, but at 4³ the "tree above" (9.9 MB) is bigger than the bricks.
6. **Q10: a 64³ chunk of this content is about 16 KB as an SVDAG.** The median over the 120 R=64 global specimens is:
   - SVO tree: 19.4 KB;
   - SVDAG: 16.0 KB;
   - 64-tree DAG: 14.3 KB;
   - SSVDAG-48: **3.1 KB**.
7. **Sharing between specimens is negligible.** Interning a whole corpus together saves 5–14% at 4³ and nothing above 16³. A global node dictionary across chunks isn't worth its complexity for this kind of content. Per-chunk DAGs are fine.

## 1. Does a group of order |G| shrink by |G|? (§8.5's hypothesis)

Yes, approximately, and more closely as R grows. The table shows "Oh gain" (DAG nodes ÷ Oh classes), median per group:

| group | \|G\| | R=16 | R=64 | R=256 |
|---|---|---|---|---|
| C1 | 1 | 1.1× | 1.1× | 1.3× |
| Cs, C2 | 2 | 2.1× | 2.1–2.4× | 2.3–4.2× |
| C2v, C4 | 4 | 3.7–3.8× | 4.2–4.4× | 4.1–4.5× |
| C4v | 8 | 4.8× | 6.5× | 8.2× |
| S6 | 6 | 4.9× | 6.2× | 6.1× |
| Td | 24 | 6.5× | 14.0× | 19.6× |
| Oh | 48 | 10.3× | 29.5× | 39.3× |

Why it falls short of |G| at small R: a class can't be smaller than one node per level, and the levels near the root have only a handful of nodes. The root itself is always 1 node, whatever the group. A cell on a mirror plane or rotation axis is its own image, so it doesn't fold. Both effects shrink as R grows, which is the trend in every row.

Why it can *exceed* |G| (C1 at 1.3×, C2 at 4.2× at R=256): the labels also catch rotated copies the fold didn't force. A free (C1) specimen still has some 4³ leaves that are rotations of each other by chance.

The root's measured stabilizer equals |G| in every group's median, and the tests confirm it against block-showroom's own `autOrder`. So the fold is doing exactly what it claims.

**What this means for the engine:** SSVDAG-style labelled edges should be in the node format from the start, with the full 6-bit Oh label. Content built by symmetric folding, whether showroom specimens or anything procedural that uses `foldOrbit`, gets its |G| back as memory.

## 2. Where plain deduplication happens

At R=256, global corpus, per-specimen DAGs summed:

| level | side | SVO→DAG | DAG→Oh |
|---|---|---|---|
| 1 | 2³ | 3605× | 10.5× |
| 2 | 4³ | 3.1× | 3.4× |
| 3 | 8³ | 1.8× | 3.8× |
| 4 | 16³ | 1.3× | 3.7× |
| 5 | 32³ | 1.1× | 3.5× |
| 6–8 | 64³–256³ | 1.0× | 3.2–1.0× |

Plain hash-consing is a **bottom-of-the-tree** effect: a 2³ has only 255 non-empty patterns, so the 24M 2³ nodes collapse to 6,664. Above 16³ these specimens are unique. Their fields (hash, popcount, xor, conic and so on) don't repeat themselves.

Labels act at **every** level, because a global fold relates subtrees at every scale.

## 3. Tier folds: the IFS case

| R | stack | SVO→DAG | Oh gain |
|---|---|---|---|
| 64 | bin6 (2⁶) | 67× | 1.1× |
| 64 | quad3 (4³) | 14× | 1.1× |
| 256 | bin8 (2⁸) | 818× | 1.0× |
| 256 | quad4 (4⁴) | 118× | 1.4× |

`tierFolder` folds every tier's digit triple on its own and evaluates the field at the folded coordinate. So two cells whose digits fold to the same values are *the same cell*, translated, not rotated. Plain hash-consing finds that.

Radix-2 tiers fold harder (a 2³ collapses toward one corner), so `bin` stacks deduplicate more than `quad` stacks. The same effect left six radix-2 tier specimens completely empty ([hashcons-log.md §6](hashcons-log.md)).

**What this means:** the §1 claim (a hash-consed voxel DAG *is* a graph-directed IFS) shows up on real content. A tier-folded specimen at R=256 is a few KB as a DAG and about 870 KB as an SVO.

## 4. Q16: brick size

R=256, global corpus (40 specimens, 128M voxels):

| | 4³ | 8³ | 16³ |
|---|---|---|---|
| surface fill (seen voxels ÷ voxels in surface bricks) | 39.3% | 32.2% | 25.4% |
| attribute pages, 1 B/voxel | 168 MB | 205 MB | 261 MB |
| unique bricks, per specimen, summed | 1.10M | 269K | 54K |
| plain dedup of bricks (non-empty ÷ unique) | 3.1× | 1.8× | 1.3× |
| occupancy pages (unique bricks) | 8.4 MB | 16.4 MB | 26.6 MB |
| tree above the bricks | 9.9 MB | 1.9 MB | 0.35 MB |
| **occupancy + tree** | 18.3 MB | **18.3 MB** | **26.9 MB** |
| the same, Oh-labelled bricks (tree above still plain) | 12.3 MB | 6.2 MB | 7.6 MB |

R=64 tells the same story: surface fill 29.8 / 21.7 / 14.7%, and occupancy + tree 2.0 MB at 8³ against 2.9 MB at 16³.

My reading: **8³ is the brick size, for occupancy and for attributes.**

- It ties 4³ on occupancy + tree, beats it with labels (6.2 against 12.3 MB), and needs an eighth of the tree.
- It beats 16³ by 1.5× on occupancy and by 1.27× on attributes.

16³'s advantages are layout tidiness (stratum's 64×64 tile, one radix-4 level pair) and the fewest page-table entries. Neither shows up as bytes.

**A caveat that matters.** These specimens are porous: 54% of all voxels at R=256 are surface voxels, against a few percent for a solid object. §10.3's estimate (a flat surface uses 256 of a 16³'s 4096 voxels, 6%) is the *thin-surface* case. This corpus is the *noisy* case, where fill is much higher and the brick-size penalty is smaller. Solid, terrain-like or mesh-derived content would make 16³ look *worse*, not better: fill falls by about 2× per doubling of side for a smooth surface. So 8³ is the safer choice either way. The number for smooth content is still unmeasured (see the open questions below).

## 5. Q10: chunk size

Per-specimen medians (a 64³ specimen is exactly one proposed chunk):

| R | voxels | SVO tree | SVDAG | SSVDAG-8 | SSVDAG-48 | 64-tree DAG |
|---|---|---|---|---|---|---|
| 64 | 38K | 19.4 KB | 16.0 KB | 5.7 KB | 3.1 KB | 14.3 KB |
| 256 | 2.9M | 1.1 MB | 188 KB | 75 KB | 42 KB | 278 KB |

A 64³ chunk of showroom-like content costs about **3–16 KB** of occupancy, depending on labels. If 20K such chunks were resident (the page count §5.7 budgets for), that would be 60–320 MB of occupancy, before attributes. The 18-bit index and 30-bit record of §10.3 aren't affected.

Summed over the R=256 corpus, the 64-tree DAG and the binary SVDAG come to the same size (18.3 MB each). Per specimen it is 1.5× larger at R=256 (278 against 188 KB median). A 64-tree node stores one pointer per non-empty 4³ child, up to 64, while the binary DAG goes through the 8³ level in between and shares those nodes when they repeat. Its draw is traversal (one 64-bit mask per two levels, ifsandwhats.md §10.1), not size.

## 6. Sharing across specimens

At R=256, the corpus interned together has 1.06× fewer 4³ nodes than the specimens' own DAGs summed, 1.03× fewer at 8³, and 1.00× from 32³ up. Labelled: 1.05×, 1.04×, 1.00×. Specimens with different seeds share almost nothing beyond small leaves.

So the streaming design can keep **one DAG per chunk**, with no cross-chunk dictionary to maintain. A small shared table of common 4³ leaves would buy at most ~6%.

## Open questions this raises

1. **Smooth content for Q16.** You chose specimens only, and the specimens are porous. Do you want a second, small run on solid shapes (sphere, torus, a noise heightfield) to put a number on the thin-surface case before Q16 is closed? It's about 30 lines in `experiments/`, using the same census code.
2. **Labels in the node format.** Adopt 6-bit Oh labels on every pointer (26-bit index, up to 67M nodes per DAG)? The data says yes for anything folded. For unfolded content they cost 3 bits more than mirror labels for a 1.1–1.3× gain.
3. **8³ bricks against stratum's 16³ tile.** If 8³ is adopted, does the tiled-2D page stay 64×64 (8 bricks of 8³ per tile, in Morton order), or become 32×16 per brick (§10.3)? Follow-up 8 from step 1 (should bricks be Morton too?) now matters.
4. **The testbed rows.** They weren't in this run. They'd take one more corpus entry: `classifyCPU` into an `occ`, or better, a DAG built straight from the automaton. That's §8.5 step 1's oracle test, and `dag-core.js` is ready for it.
