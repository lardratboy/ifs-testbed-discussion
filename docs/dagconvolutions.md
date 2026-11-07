# DAG convolutions: distance fields, and what survives a kernel

*A distraction, 2026-11-07. You asked how we could make something like a signed distance field out of the DAG, if we shot rays through the volume, and imagined it as a convolution filter over all the lods.*

*Nothing in the engine changed, and nothing here is a plan. To replace guesses with numbers I wrote [experiments/dagconv-sketch.mjs](../experiments/dagconv-sketch.mjs), which holds everything to a dense distance transform before it measures. Speculation is marked. §9 is questions.*

## The short version

- **Your picture is right, and more literally than it sounds.** A distance transform *is* a convolution: a min-convolution of the solid set with the distance function. And "over all the lods" is the standard way to make a large kernel cheap: run a small kernel on a coarser grid.
- **Convolving a DAG gives you a DAG, if the kernel is finite.** A cell's output depends only on what's within the kernel's reach, so a node's output is a function of the nodes around it. Hash-consing survives, which is exactly what Hashlife found in 1984. Past ±T a truncated distance saturates, so far air stays EMPTY and the world stays sparse.
- **A world's distance band at ±4 voxels fits in 2–18 MB**, exact at every voxel: 3.4–4.4× the occupancy nodes on smooth worlds. The 1 exabyte a dense D = 20 clay world would take in bytes becomes 1.7 MB.
- **The kit is the surprise.** It's the DAG's best world for occupancy and its worst for this: 108× at D = 12, because a part's distances depend on its neighbours.
- **There's a better way for the kit, and it comes from the algebra.** The distance to a union is the min of the distances to its parts. So each node keeps its own field, the sharing survives whole, and a query takes a min over about 3 nodes. The kit at any depth: **85 fields, 53 ms, 2.2 MB**, where the band took 3 minutes and 18 MB at D = 12, and never finished D = 14. Smooth worlds go the other way, 17–47× *worse* than the band. The two complement each other.
- **Shooting independent rays is the wrong tool for this**, though your instinct was close. A distance transform's three passes *are* rays, along the axes, combined. 256 independent rays cost thousands of times a field lookup and still overestimate.
- **It won't make the ray pass obviously faster.** Sphere tracing the pyramid took 15–25 steps a ray, but about the same time on the CPU as the aligned walk we already have. Speed isn't the reason to want this.
- **The reasons to want it are new abilities:** dilation and erosion as ordinary operations, soft blends with the world's surface (realtimecsg.md said that was impossible), smooth normals and ambient occlusion, and clearance for actors.

---

## 1. Why it's a convolution

For a solid set S, the squared distance at x is

```
d²(x) = min over all y of ( f(y) + |x − y|² )      f(y) = 0 on S, ∞ elsewhere
```

That's a convolution with min in place of the sum and + in place of the product (a *min-convolution*). Three facts about it do all the work below:

1. **It separates.** The 3D transform is three 1D transforms, one axis at a time (Felzenszwalb & Huttenlocher). So it costs n³·3 line operations rather than a kernel the size of the world.
2. **It turns unions into mins:** `d(x, A ∪ B) = min(d(x, A), d(x, B))`. That's §5.
3. **It's 1-Lipschitz.** Moving one voxel changes the distance by at most one voxel, so the field is smooth at large scales, and a coarse lod loses little of it. That's §6.

The sign needs no rays at all. Mesh pipelines shoot rays to find out whether a point is inside (UE4's distance fields count backfacing hits), because a triangle soup doesn't know. The DAG does: `store.query`.

## 2. Three kinds of kernel

We already use convolutions without calling them that:

| kind | output is a function of | examples | in the repo |
|---|---|---|---|
| **Aligned reduction** | one node | any, all, count, mean of what's below | `createCounts`, `isFull`, `cellAttr`, coarse lods |
| **Finite, sliding** | the nodes around it | face masks, blur, normals, AO in a radius, dilation, truncated distance, a cellular automaton | **`shownMask`**: a 7-tap kernel over occupancy |
| **Infinite** | everything | true distance, connectivity | `clearance`, computedags.md §7's flood |

So a chunk job is a sliding kernel already, and **a stamp is its memo key**: "same stamp, same bytes" (CLAUDE.md) says a finite kernel's output is a function of nearby nodes. This doc is that sentence, generalized.

## 3. Rays

Your first thought, so I tested it first. From a voxel, shoot K rays and keep the nearest voxel any of them hits. Each hit is real rock, so the estimate can only be too far.

Mean overestimate, then the share of queries within one voxel of the truth, at D = 8:

| world (true mean) | 6 axis rays | 26 | 64 | 256 | 1,024 | µs, 256 rays |
|---|---:|---:|---:|---:|---:|---:|
| hills (75 voxels) | 2%, 43% | 2%, 43% | 4%, 28% | 1%, 53% | 1%, 87% | 504 |
| gyroid (10.5) | 30%, 25% | 8%, 65% | 3%, 97% | 1%, 99% | 0%, 100% | 1,699 |
| kit (25) | 165%, 30% | 42%, 35% | 14%, 49% | 4%, 72% | 1%, 91% | 945 |
| caves (59) | 41%, 7% | 26%, 10% | 16%, 20% | 8%, 31% | 3%, 46% | 801 |

(Rays that hit nothing are left out of the means, so the low-K kit row is if anything flattering.) Hills' 6 rays probably do well because one of them points straight down at the ground; 64 unaligned rays can miss that.

A field lookup (§5, §6) takes 0.3–0.9 µs and is exact in its band. 256 rays take 500–1,700 µs and are still wrong: **thousands of times the cost**, and caves at 1,024 rays are within a voxel less than half the time. The reason is geometric: from a long way off, the nearest point of a surface subtends almost nothing.

**But the transform's passes are rays.** Pass x is a sweep along every line in x, keeping a lower envelope of parabolas. So your instinct was the right one, as long as the rays are every axis-aligned line through the volume and each pass feeds the next, rather than K separate rays per point.

Independent rays are for what a distance field can't tell you: *direction*. What can this point see, how far along this bearing? That's visibility, probes, shadows (DDGI, from memory), and those rays are cheap on the GPU (computedags.md §4: billions of walks a second).

## 4. A truncated band: one lod, hash-consed

Truncate the distance at ±T voxels, and the kernel is finite. Far air becomes 0, so an all-far node interns to EMPTY, and deep rock is one value. For a level-k node with 2^k ≥ T, the output is a function of the 27 nodes around it. Memoize on those ids, recurse, and at 16³ run the transform over a window of (16 + 2T)³.

The output is a DAG with values at the bottom, an ordinary `createStore` where level 1's children are values rather than ids. In decision-diagram terms it's an ADD or MTBDD. Values here are exact squared distances. This is exact: checked at all 16.8M voxels of four worlds at D = 8, for T = 1, 4 and 8.

| world | occupancy nodes | × occupancy, T = 1 | T = 4 | T = 8 | MB, T = 4 | T = 8 | dense, 1 byte a voxel | build, T = 4 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| hills D=10 | 22,543 | 1.3 | 3.4 | 7.1 | 2.6 | 5.5 | 1 GB | 10 s |
| gyroid D=10 | 35,382 | 1.6 | 4.3 | 9.3 | 5.2 | 11.3 | 1 GB | 9 s |
| caves D=10 | 83,692 | 1.4 | 4.4 | 9.6 | 12.7 | 27.7 | 1 GB | 23 s |
| clay D=20 | 12,985 | 1.3 | 3.8 | 9.8 | 1.7 | 4.4 | **1 EiB** | 2.5 s |
| kit D=10 | 3,092 | 21 | 52 | 100 | 5.5 | 10.6 | 1 GB | 35 s |
| kit D=12 | 4,935 | 45 | 108 | 195 | 18.3 | 33.1 | 64 GB | 184 s |

Bytes here are this store's 36 a node; a real format would pack the leaves much tighter. Rounding distances to whole cells (10 values rather than 34) saves only about 20%, so precision isn't what's expensive. Reach is.

**Why the kit is worst.** At D = 12 it has only 84 different 16³ nodes, in 16.8M places. But the band has 3.45M places with something in them, 105,224 different outputs and 247,463 different inputs. A part's distances change with what's beside it, so "this window, next to that wall" is a different output, and much of the kit's economy goes. There's still a factor of 33 of sharing, and 18 MB against 64 GB, but it's no longer the kit's three orders of magnitude.

Not run: hills and caves at D = 12 (under `--big`), and the kit past D = 12, which I stopped after 21 minutes.

**The memo key is too wide.** 27 whole nodes is more than T needs: a T = 4 window reads only a 4-thick shell of each neighbour. At T = 1 the kit has 247,463 inputs for 46,349 outputs, so a key of just the shell's content would save real work. Hashing window bits, or Hashlife's trick of keying on one interned overlapping node, is worth trying. Neither is built.

## 5. Fields per node: keep the sharing, pay at the query

Fact 2 from §1 changes the kit's answer. For any partition into boxes, the distance to a set is the min of the distances to its pieces. So:

- Each 16³ node keeps **its own** field over (16 + 2T)³: the distance to its own rock, and to its own air. **That's a function of the node alone**, so there's one per unique node, whatever it's next to.
- A query takes the min over the neighbours whose box lies within T: 1 to 8 of them, about 3.4 at T = 4.

It's equally exact: the same 16.8M voxels, both signs. Here it is against §4, at T = 4:

| world | unique 16³ | build | MB | band MB | query | an edit: floods | edit ms | band's edit ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| kit D=10 | 78 | 47 ms | 2.1 | 5.5 | 572 ns | 1 | 0.50 | 22 |
| kit D=12 | 85 | 53 ms | **2.2** | 18.3 | 640 ns | 1 | 0.52 | 23 |
| kit D=14 | 85 | 57 ms | **2.2** | not finished | 700 ns | 1 | 0.51 | |
| kit D=16 | 85 | 53 ms | **2.2** | not finished | 780 ns | 1 | 0.50 | |
| clay D=20 | 1,122 | 616 ms | 29.6 | 1.7 | 952 ns | 1 | 0.51 | 25 |
| hills D=10 | 4,686 | 2.5 s | 123.6 | 2.6 | 650 ns | 1 | 0.47 | 23 |
| gyroid D=10 | 4,322 | 2.4 s | 114 | 5.2 | 719 ns | 1 | 0.46 | |
| caves D=10 | 10,648 | 6.2 s | 280.8 | 12.7 | 700 ns | 1 | 0.47 | 23 |

**A 65,536³ kit gets a distance band for the cost of 85 small floods, in 53 ms**, and it doesn't grow with depth. An edit is at most one flood, since only one 16³ node changes, about 45× cheaper than the band's 27 recomputes.

Smooth worlds lose: 124 MB against 2.6 for hills, as each node's two fields are 27.6 KB of plain bytes, and there are thousands of unique nodes. The two methods are complements:

| | band (§4) | fields (§5) |
|---|---|---|
| Sharing | of whole neighbourhoods; good on smooth content | of nodes; perfect wherever the input has it |
| Query | one walk, 0.3 µs or so (§6) | up to 8 lookups, 0.6–1 µs |
| Output | a DAG you can threshold, walk, save | no tree; a min, recomputed |
| Edit | ~27 recomputes as measured; fewer with a tighter key | at most 1 |

The fields could be hash-consed themselves, which might close the gap on smooth worlds. Not tried.

## 6. All the lods

So far that's ±T around the surface. Beyond it, you asked about the lods. Make the world coarser (a cell is solid if anything's in it, the `'any'` rule), and run the same band on it: ±T cells at every lod. Lod 0 covers T voxels, lod 1 covers 2T, lod l covers T·2^l.

To query: go from fine to coarse and stop at the first lod that sees anything. A distance d at lod l is between cell centres, so:

```
d·2^l − √3(2^l − 1)  ≤  true distance  ≤  d·2^l + √3(2^l − 1)
```

Those bounds hold on every air voxel of the four test worlds. **Precision coarsens with distance**, at roughly constant relative error, and that's the shape a distance needs: being a voxel off matters right beside a wall and not at all 500 voxels out.

| world | T = 4: × occupancy | MB | T = 8: × occupancy | MB | share of lod 0 |
|---|---:|---:|---:|---:|---:|
| hills D=10 | 5.5 | 4.3 | 11.5 | 8.9 | ~62% |
| gyroid D=10 | 6.6 | 8.0 | 14.2 | 17.3 | ~65% |
| caves D=10 | 6.7 | 19.1 | 14.7 | 42.4 | ~65% |
| kit D=10 | 100 | 10.6 | 177 | 18.8 | ~54% |
| kit D=12 | 237 | 40.1 | | | 46% |

All the lods together cost 1.5–2× lod 0: the whole pyramid is little more than its base.

The same in per-node fields costs more on the kit than you'd hope: 4,078 unique nodes and 107.5 MB at D = 16, against 85 and 2.2 at lod 0, because a 16³ node at a coarse lod is a whole assembly, and those aren't few. A mix may be best (fields near, bands far). Not measured.

**How good a safe step?** This is what a march or an actor can move without hitting anything, compared with what we have today, the largest aligned empty node. Random air voxels, D = 8, in voxels:

| world | true distance | aligned empty node | pyramid T = 4 | pyramid T = 8 |
|---|---:|---:|---:|---:|
| hills | 74.5 | 14.3 | 29.0 | 55.3 |
| gyroid | 10.4 | 1.9 | 6.2 | 8.6 |
| kit | 24.9 | 6.1 | 15.8 | 20.9 |
| caves | 58.6 | 9.7 | 24.9 | 42.8 |

So T = 8 gives 3.4–4.5× today's bound, and reaches 73–84% of the truth. It takes about twice as long to read (260–310 ns against 140–170).

**Why "over all the lods" is general.** A big smooth kernel is a small kernel at a coarse lod. Blur of radius 256 costs a kernel of 512³ at lod 0, or a kernel of 2³ or so at lod 8, with little loss when the output is smooth. That's why soft shadows, cone tracing and AO all live on mip chains (Crassin's voxel cone tracing, cited in Molenaar & Eisemann). It applies here to anything 1-Lipschitz, or close.

## 7. What it's actually for

**Not rendering speed.** I'd expected this to win, and it didn't. Rays from near surfaces at D = 10, tracing the pyramid and stepping exactly when close, against `pick`:

| world | walk: reads a ray | trace T = 8: steps | reads | µs: walk | T = 4 | T = 8 |
|---|---:|---:|---:|---:|---:|---:|
| hills | 114 | 19.3 | 291 | 8.2 | 8.4 | 6.5 |
| gyroid | 153 | 17.8 | 284 | 12.2 | 9.4 | 7.0 |
| kit | 83 | 22.2 | 293 | 7.5 | 9.0 | 5.6 |
| caves | 124 | 15.3 | 264 | 9.2 | 9.2 | 6.7 |

All 4,000 rays on each world found exactly the voxel `pick` found, at both T. It's about 20–40% faster than the walk at T = 8 and about level at T = 4, with twice the reads, because each of those steps is a walk of its own. In a texture a step could be one fetch rather than a walk, so a GPU version might do better (speculation). But the ray pass isn't our problem right now (computedags.md §1), and the aligned walk is hard to beat. That's a compliment to the walk.

**Dilation and erosion, as ordinary world operations.** Threshold a band and you have a new DAG, voxel-exact against dense, in tens of milliseconds once the band exists:

| world | nodes | dilate 1 | dilate 4 | erode 1 | ms, dilate 4 |
|---|---:|---:|---:|---:|---:|
| hills D=10 | 22,543 | 22,501 | 22,500 | 23,155 | 30 |
| caves D=10 | 83,692 | 82,678 | 78,790 | 83,500 | 159 |
| kit D=10 | 3,092 | 43,456 | 60,886 | 26,078 | 70 |
| kit D=12 | 4,935 | 148,425 | 234,125 | 94,416 | 265 |

A smooth world keeps its size. Caves *shrink* when dilated, probably because small features fill in. The kit grows 30–47×, the same story as §4. From these you get thicken, thin, shell, closing a gap, opening a crack, and rounding (dilate then erode): a kit of tools for the editor that the block model can't express.

**Soft blends with the world's surface.** realtimecsg.md §7 said a smooth union "is a property of two distance fields, and a voxel set has no distance", so a brush "can't blend with the world's existing surface". Now it has one: smooth-min a brush's field with the band, and feed the result through `fromField`'s cell test. A distance is 1-Lipschitz, which is the bound that test wants. Clay that behaves like clay. Not built.

**Normals and ambient occlusion.** The field's gradient is a smooth normal, on a world of cubes. A few field reads along the normal is ambient occlusion, a well-known trick on distance fields. These are the most visible results of all this, and they'd need a texture the shader can read, so they're also the biggest change. See below.

**Actors.** This may be the most direct link to what you're already thinking about (computedags.md §7):

| what an actor asks | today | with a field |
|---|---:|---|
| Am I touching anything? | box walk, 3–4 µs | one read, 0.3–0.9 µs, for a sphere or capsule |
| Which way is out? | not answerable | the gradient: steering without a search |
| Do I fit through here? | not answerable | the field's value along the path: this tunnel is r wide |
| How far can I safely move? | a box sweep, 10–13 µs | the field's value |

Past T it answers from coarser lods (§6). It also refines computedags.md §7's rule that "anything per-place can't live on a node": a per-place value *can* share, when it's a function of a finite neighbourhood. Goal-dependent data (a route to *here*) still can't.

**The time direction: Hashlife.** This is the far end of the distraction. A cellular automaton step is a finite kernel. Water finding its level in the caves, sand sliding, fire and growth: each is the same memoized recursion over a hash-consed world, and Hashlife runs Life forward astronomically on exactly that basis, wherever patterns repeat. A kit world with a thousand identical fountains would simulate one. Combined with "several living things", that's a world that moves without anyone editing it. How much repeats once water starts to wander, I don't know. Hashlife's own warning is that chaotic patterns use more memory, not less.

**What it would cost the engine,** if any of this reached a chunk job: a stamp is seven nodes because a face mask reaches one cell. Read a field in a job, and CLAUDE.md's rule applies: "a job that reads anything else... makes the cache silently wrong". Up to 27 ids, or a wider apron, and the same stamp test would have to hold it. Used only by actors and brushes, it stays clear of all that.

## 8. Corrections to earlier notes

- realtimecsg.md §7: "a voxel set has no distance". It has one, and it costs 2–18 MB.
- computedags.md §7: per-place data can't live on a node. It can, if it's a finite function of the neighbourhood. I've added a pointer there.

## 9. Questions for you

1. **What drew you to distance?** Smoother-looking surfaces, tools for sculpting, actor clearance, or just the shape of the idea? They point to different first steps.
2. **Should the world stop looking like cubes?** Gradient normals and AO would change its look more than anything since colour. They'd also be the most invasive, as the shader needs the field.
3. **Is clay meant to feel like clay?** Dilate, erode and smooth blends would reopen the paused editor, so only if you want that.
4. **Do actors get a field?** It's the cheapest link: a CPU-side field needs nothing from the renderer. Near the kit's streets, 2.2 MB and one read.
5. **Does Hashlife tempt you?** A world with water that finds its level, at no cost to the rest of the engine until it runs. It's a far bigger distraction than this one.
6. **Does this stay a distraction?** It's fine if it does. If not, I'd try three cheap things next: a tighter memo key for the band, fields hash-consed on themselves, and Oh symmetry (below).

**One thing I didn't test.** A Euclidean ball is symmetric under all 48 rigid turns, so the field of a turned node is the turned field. The Oh classes should carry straight over. That could shrink the kit further, and a turned kit costs 8.8× its nodes today (universekit.md §5).

## How far to trust this

| | |
|---|---|
| **Exact, checked** | the transform against brute force over every pair (28³). Bands and per-node fields against dense at every voxel, T = 1, 4, 8, four worlds at D = 8. Pyramid and aligned bounds on every air voxel. Dilate and erode against dense. Traces against `pick` on every ray. An edited band against a fresh one, by root id. Five deliberate bugs, each caught |
| **Measured, one machine** | all times: M2 Max, Node, one thread, load 2–4. Only the worlds named; nothing at D = 12 for hills or caves. Bytes are this store's format or plain bytes |
| **Not run** | a GPU; the viewer; blends, normals, AO; an actor using a field; Hashlife in 3D; the tighter key; Oh symmetry |
| **Literature** | from search results only (below). I didn't read any of these in full, and "I found no published truncated-SDF DAG" means a few searches, not a survey |

## References

**Search results or abstracts only; check before relying on them:**

- Gosper. [Exploiting Regularities in Large Cellular Spaces](https://doi.org/10.1016/0167-2789(84)90251-3). Physica D, 1984 (Hashlife). And [Rokicki's walkthrough](https://drdobbs.com/cpp/an-algorithm-for-compressing-space-and-t/184406478), Dr. Dobb's 2006; [Wikipedia](https://en.wikipedia.org/wiki/Hashlife).
- Frisken et al. Adaptively Sampled Distance Fields ([TR2000-15](https://shadow.merl.com/publications/docs/TR2000-15.pdf)). SIGGRAPH 2000. An octree of samples, no sharing.
- Wright. [Dynamic Occlusion with Signed Distance Fields](https://advances.realtimerendering.com/s2015/DynamicOcclusionWithSignedDistanceFields.pdf). SIGGRAPH 2015, and [Epic's Mesh Distance Fields docs](https://docs.unrealengine.com/4.26/BuildingWorlds/LightingAndShadows/MeshDistanceFields): rays for sign, built offline.
- Aaltonen. [GPU-based clay simulation and ray tracing in Claybook](https://www.gdcvault.com/play/1025316/Advanced-Graphics-Techniques-Tutorial-GPU). GDC 2018: SDF worlds, compute, a deformable world. Listing only.
- [Plenum: building a voxel engine](https://personal-website-39u.pages.dev/blog/building-a-voxel-engine), a developer's blog that stores SDF edits in a hash-consed DAG. The closest thing I found, snippet only.
- [Deep Implicit Volume Compression](https://research.google/pubs/deep-implicit-volume-compression/) and [NeuralVDB](https://research.nvidia.com/labs/prl/publication/neuralvdb): TSDF compression by other, neural, means.

**From memory, not looked up:** Felzenszwalb & Huttenlocher, Distance Transforms of Sampled Functions (2012). Rong & Tan, Jump Flooding (2006): a GPU distance transform in log n passes with shrinking steps, which is "a kernel over all the lods" in a different sense, and the natural compute version. Hart, Sphere Tracing (1996). Curless & Levoy, truncated SDFs (1996). Museth, VDB (2013): narrow-band level sets. Bahar et al., ADDs (1993). Crassin et al., voxel cone tracing (2011). Majercik et al., DDGI (2019).

## Reproduce

```
node experiments/dagconv-sketch.mjs --only=a      # the oracle, ~3.5 min
node experiments/dagconv-sketch.mjs               # everything, ~35 min
node experiments/dagconv-sketch.mjs --only=g      # fields per node, ~1 min
node experiments/dagconv-sketch.mjs --big         # adds D = 12 hills and caves, and the kit at 14: long
```

It measures job times, so run it on an idle machine. Give it room: `--max-old-space-size=12000`.
