# Radix-4 addressing: the arithmetic

Everything here lives in two places in [sol-v4-tower-contact-sheet.html](../sol-v4-tower-contact-sheet.html): the JS core (`digitOf`, `DIGIT_Q`, `centreOf` and the mask helpers, around lines 80–140) and its GLSL twin (`digitOf`, `has64`, `graphNext`, around lines 192–215). Change one and you must change the other. The lockstep probe will tell you if you forget ([lockstep-verification.md](lockstep-verification.md)).

## Levels, sides, counts

| | base 3 (v3) | radix 4 (v4) |
|---|---|---|
| split per level | 3×3×3 = 27 | 4×4×4 = 64 = two binary levels |
| side at level L | 3^L | 4^L = 2^(2L) |
| sides shown (default) | 3 … 729 (L = 1..6) | 4 … 1024 (L = 1..5) |
| max L (keys `=`/`-`) | 7 → 2187 | 7 → 16384 |
| rule per level | 27-bit mask, 1 word | 64-bit mask, 2 words |
| dimension of k kept | log k / log 3 | log k / log 4 |
| "bimoblock" | 9³ at L=2 (= one brick) | 4³ at L=1 (the node); the brick is 16³ at L=2 |

## Digits: Morton, octant-major

Inside a 4³ node a cell sits at `q = (qx, qy, qz)`, each 0..3. Each `q` is two bits, one per binary level: `q >> 1` says which half (coarse), and `q & 1` says which half of that half (fine). The digit is

```
d = 8 · octant(q >> 1)  +  octant(q & 1)          octant(b) = bx | by<<1 | bz<<2
```

The digit layout, with digits 0..63 and y going up the page:

```
qz=0   qx=0  1  2  3      qz=1   qx=0  1  2  3      qz=2   qx=0  1  2  3      qz=3   qx=0  1  2  3
 qy=3   18 19 26 27        qy=3   22 23 30 31        qy=3   50 51 58 59        qy=3   54 55 62 63
 qy=2   16 17 24 25        qy=2   20 21 28 29        qy=2   48 49 56 57        qy=2   52 53 60 61
 qy=1    2  3 10 11        qy=1    6  7 14 15        qy=1   34 35 42 43        qy=1   38 39 46 47
 qy=0    0  1  8  9        qy=0    4  5 12 13        qy=0   32 33 40 41        qy=0   36 37 44 45
```

Each 2×2×2 block of the same coarse octant holds eight consecutive digits, `8k … 8k+7`. So:

- **Byte k of the 64-bit rule is the octree child mask of coarse octant k.**
- **"Which bytes are non-zero" is the coarse octree mask.**

A radix-4 rule is literally two octree levels, which is what the binary engine and the step-2 hash-cons experiment need (ifsandwhats.md §10.3). Two examples, high byte first:

```
shell O (the inner 2³ core)   0102040810204080   byte k = bit (7−k): each octant's child nearest the centre
shell V (the 8 corners)       8040201008040201   byte k = bit k:     each octant's child in its own corner
```

The alternative was row-major order, `d = qx + 4qy + 16qz`. It is easier to print, but you'd have to re-index it into octree form. The mutation check shows a row-major `classifyCPU` disagreeing with the Morton shader on five of six axes, so a mix-up can't go unnoticed.

## Centres

The centre of a sub-cell, per axis, in units of a quarter of the node's half-width, is

```
e = 2q − 3   ∈ {−3, −1, 1, 3}
```

Base 3 had `e = q − 1 ∈ {−1, 0, 1}`, which includes a centre cell. Radix 4 has **no centre cell**: the node's centre is a corner shared by the eight inner sub-cells (shell O). In world coordinates `[−1, 1]`, a level-L cell `c` has its centre at `(2c + 1 − S)/S`. That is dyadic, so it is exact in doubles and float32 at every L shown here. The polyhedron test uses this property.

Oh acts on `e` by signed permutations (`applyG`), and `digitOfCentre(e)` maps back. `transformRule(mask, g)` is just `d → digitOfCentre(applyG(centreOf(d), g))` applied to every kept digit. `test/core.test.js` checks that this is a group action: it is bijective, and `transformRule(transformRule(m, a), b) = transformRule(m, mulE(b, a))`.

## 64-bit masks

A mask is `[lo, hi]`: digits 0..31 in `lo`, 32..63 in `hi`.

- **JS:** `maskHas(m, d)`, `maskSet(m, d)`, `popcount(m)` (SWAR on each word), `maskEq`, `maskHex` (16 hex digits, high word first), `maskFromHex`.
- **Rule stacks:** a `Uint32Array(2 * MAXL)` with level `l` at `[2l, 2l+1]`, read with `stackHas(st, l, d)` and `stackMask(st, l)`. `gl.uniform2uiv(uRules, stack)` uploads it as it is.
- **GLSL:** `uniform uvec2 uRules[8]`, `uGraphKeep[8]`, and `has64(m, d)`.

**The trap.** In JS, `1 << 31` is negative. A word built that way compares unequal to the same bits read back out of a `Uint32Array`. Every write ends in `>>> 0`, and `maskEq` normalises both sides. The core tests deliberately set bits 31 and 63.

**Why not BigInt.** `classifyCPU` runs 16M times for an L=4 count. BigInt bit operations are tens of times slower than two uint32 tests.

## The half-space recursion

A plane is `A·x ≤ T`, with `A = (A, B, C)` and `T` integer. Write the centre of a level-L cell as `x = Σ_{l=1..L} e_l · 4^(−l)`, with `e_l ∈ {−3, −1, 1, 3}³`. Define

```
S_0 = T,      S_l = 4^l · (T − Σ_{j≤l} A·e_j 4^(−j))  =  4·S_{l−1} − A·e_l
```

All of these are integers, and **the cell is accepted iff `S_L ≥ 0`**. Base 3 had `S_l = 3·S_{l−1} − 2·A·e_l`, from centres at `2e/3`.

**The tail bound.** After level l, the rest of the sum contributes

```
Σ_{j>l} A·e_j 4^(l−j)   with |A·e_j| ≤ 3U, U = |A|+|B|+|C|
          ≤ 3U · Σ_{k≥1} 4^(−k) = 3U · (1/3) = U      (strictly less at finite depth)
```

So `S_l ≥ U` means every descendant is accepted, and `S_l ≤ −U − 1` (that is, `< −U`) means every descendant is rejected. This is the same `U` as base 3. So:

- **The clamp is unchanged.** Clamping `S` to `±(U + 1)` keeps the outcome: `4(U+1) − 3U = U + 4 > U + 1`, so the clamped values are absorbing. It also keeps everything in small integers at any depth.
- **The reject sentinel `v < −U` is unchanged**, and it still means "the whole subcube is outside".
- **`solidExtent`'s `residual ≥ U` test is unchanged.** It still means "the whole subcube is inside".
- **The convexity shortcut is unchanged.** Its half-cell offset `U/S` is the largest `A·(p − centre)` over a cell of half-width `1/S`, which doesn't depend on the radix.

`test/core.test.js` checks the recursion against geometry directly. For every cell at L ≤ 3 of all eight polyhedra, it computes the dyadic centre and tests `A·x ≤ T` in doubles (exact). That is 2.1M cells, with zero disagreements. It also checks `countPolyhedronVoxels`, which counts z-intervals per column and never calls the recursion.

## Bricks

`classifyBricks` (GLSL) handles two levels per texture fetch. A brick is the 16³ = 4096-bit occupancy of a level pair:

| | v3 | v4 |
|---|---|---|
| brick | 9³, 729 bits, 23 words | 16³, 4096 bits, **128 words** |
| successor nibbles (graph rows) | 729 × 4 bits, 92 words | 4096 × 4 bits, **512 words** |
| bit index | `x + 9y + 81z` | `x + 16y + 256z` (row-major) |
| on a rejected bit | parent rejected → skip 3·fine, else fine | parent rejected → skip **4**·fine, else fine |

The brick is **row-major, not Morton**. It is a private cache: `brickIndex()` is its only writer and `classifyBricks` its only reader, and the parent digit is re-derived with `digitOf(q >> 2)`. If the engine later wants Morton bricks, only those two places change. The core tests include a CPU copy of `classifyBricks` that reads the compiled words, so the brick compiler is tested without a GPU.

## Uniform packing

| uniform | v3 | v4 | vectors used |
|---|---|---|---|
| `uRules` | `uint[8]` | `uvec2[8]` | 8 |
| `uGraphKeep` | `uint[8]` | `uvec2[8]` | 8 |
| `uGraphNext` | `uint[32]`, 27 × 4 bits per state | `uvec4[16]`, 64 × 4 bits = 8 words per state, 2 uvec4 per state | 16 |
| `uSolidTail` | `uint[9]` | unchanged | 9 |

`uGraphNext` is packed four words per `uvec4`, so the table costs 16 uniform vectors rather than the 64 that a `uint[64]` would (WebGL2 only guarantees 224 fragment uniform vectors). The lookup is `uGraphNext[w >> 2][w & 3]` with `w = state·8 + (d >> 3)`. GLSL ES 3.00 allows that dynamic vector index. The mutation check moved one nibble in `packGraph` and the probe caught it through `solidExtent`, which is the only reader of `uGraphNext`, because graph rows otherwise classify through bricks.

## Permalinks

```
?t=r4.<L>.<hex16>.<hex16>…          e.g.  ?t=r4.2.ffffffffffffffff.0102040810204080
```

There is one `maskHex` per level, high word first, so a level reads as the 64-bit mask it is: byte k from the right is octant k. The `r4.` prefix matters. A v3 link (`?t=6.ak8r.…`, base 36, 27 bits) starts with a digit, and `decodeStack` returns `{ legacy: true }` for it. The page then says *"that ?t= link is a base-3 stack from v3 — open it in sol-v3-tower-contact-sheet.html"* instead of drawing something unrelated.

## The probe's limits

The trace probe packs the hit cell into 16 bits per axis, which holds cell indices up to 65535: enough for S = 4⁸, the shader's `MAXL`. A `MAXL` above 8 would need another word. So would the shader's `int` cell coordinates, eventually (ifsandwhats.md §3).
