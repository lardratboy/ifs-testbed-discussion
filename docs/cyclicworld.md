# The cyclic grammar world: a plan

*Written 2026-12-08, following [zoomify.md](../../../../designs/zoomify/zoomify.md) §5.1, §5.2 and §6. It's a plan for `bimoblocks/claude/ifs-testbed-discussion`. Nothing here has been built or measured yet. Each number is either cited from the testbed's docs or labelled as a prediction.*

**In short.** This plan adds a new world kind, `grammar:<name>`. A world of this kind is a small set of rewriting rules: a symbol becomes copies of symbols, each at half or a quarter of its size, at a dyadic offset, with any of the 48 Oh turns. The world is built into the DAG with a memo over each node's *situation*, meaning which copies cross its box and where, so it costs a constant number of nodes per level. Prediction: a D = 20 world builds in milliseconds and takes hundreds of nodes. The store stays acyclic, as CLAUDE.md requires. The cycle lives in the grammar, where a symbol can name itself, and it's unrolled to depth D when the world is built. It shows up twice: as constant nodes per level, and, in step 4, as a *re-root*. When the eye dives far enough, the world is rebuilt from the situation around the eye and the eye is scaled up by a power of two, exactly. That makes the dive endless at a fixed D, and it never reaches the D ≈ 22 point where the float eye starts to show ([clay-log.md](clay-log.md) §3).

**Why now.** The testbed was named after this idea and then built around everything else. `ifsandwhats.md` §1 says a graph-directed IFS and a sparse voxel DAG are the same data structure, and §6's phase 2 was "cycles and transforms in the pool". The engine went another way, for good reasons: an acyclic store, worlds of fixed D, and content from kits, caves and cities. Only two IFS results came out of it. The testbed rows are cell-aligned, single-scale automata. The octahedral IFS from the fractal study (484M voxels in 277 nodes, +28 per level) was parked on 2026-12-01 together with the escape-time fractals, with the note "here if the IFS side ever comes back". Meanwhile zoomify's `grammars.md` measured nine rule systems and called lazy, view-dependent expansion "the single highest-value direction". The testbed now has every piece that needs: a streamer whose per-view cost doesn't depend on world size, `fromRadix4`'s memo, `transform`, `union`, Oh classes, and worlds as descriptors. This plan joins them.

---

## 1. Motivations

1. **Go back to the namesake with an engine that can carry it.** The equivalence between an IFS and a DAG is the founding claim (`ifsandwhats.md` §1). The rows test it only where copies sit in grid cells. A grammar tests the general case: overlapping copies, two scales at once, several symbols, and turns that compound with depth.
2. **The one fractal result that worked was dropped with the ones that didn't.** [fractal-findings.md](fractal-findings.md) settled which content the DAG suits: "only the IFS whose copies sit at power-of-two offsets". The Mandelbulb is 17.6M nodes at D = 12, while the octahedra are 277. The parking decision was about escape-time shapes ("solid masses with noise"). It wasn't about the dyadic IFS, whose page (§8 Q1 (a)) was recommended and simply never taken up.
3. **The study already named the build.** "A dyadic IFS wants a memo on each node's situation (which copies cross its box, at which offsets: a bounded set, since the DAG is), the way `fromRadix4` memoizes the testbed's automaton states. Then a build costs the DAG and D = 20 is instant" (findings §5). `fromField` took 17 s to walk 2.6×10⁸ tree nodes for 277 unique ones at D = 12. This plan builds the memo.
4. **zoomify's grammars never reached an engine.** `grammars.md` §5 imagined expansion driven by projected size, with a budget, hysteresis and identity by path. The streamer already does each of those things, for every world: the cut, the lod and the stamp. A grammar world gets lazy expansion for free, because the streamer is already lazy.
5. **Porous content is where voxel lod fails, and this is the cleanest test bed for it.** `ifsandwhats.md` §5.4 predicted that "any child occupied" turns a sponge into a cube as you back off and makes it darker and heavier, and called this "probably the most interesting research question in the project". Grammar worlds give porous content at any D with an exactly known coverage per node.
6. **Unbounded scale, the cheapest way there.** zoomify §5.5 (InfiPoint's bands, unlimited dive, outward growth) has no home in the testbed. Its worlds stop at D = 20 because past D = 22 the ray pass's float32 eye shows. A self-similar world can re-root exactly, by a power of two, so the dive never reaches that wall. If re-rooting works here, it's the first form of the universe's "unbounded coordinates" (`universekit.md` §4.1).
7. **It's where zoomify's ideas about types meet the DAG.** In `grammars.md` §8 a grammar is a type and its expansion is the type's instances. In the DAG, each symbol at each level is one node shared by every copy. So "edit the type" has a concrete meaning here (step 5).

## 2. What a grammar is, in the testbed's terms

Adapted from `grammars.md` §1 for a binary engine. The adaptation is mostly about what's left out.

- **A grammar** is a list of symbols, an axiom, and for each symbol a **body** and a list of **rules**.
- **A rule** is `{ sym, e, off, k }`:
  - `sym` is the child's symbol;
  - `e` is an Oh element, in dag-core's encoding;
  - `off` is the child's offset in the parent's frame, rotated by the *parent's* orientation (the trap `grammars.md` §1 found);
  - `k ≥ 1` gives the child's size as 2^−k of the parent's.
- **The body** is what a copy draws once it's small enough to stop: a 2^m-cube bitmask with m ≤ 2, so at most one 64-bit mask, which is one radix-4 node. The smallest drawn copy is 2^m voxels across, and every offset lands on a whole voxel at that size. **Everything is integer arithmetic.** That's the same discipline as the city and the dungeon, and the reason is the same: Chrome and Node must build identical worlds (the Costa's-surface trap, `math-world.md` §9.5).
- **The validator rejects** non-dyadic sizes, any offset that doesn't land on a voxel at the body's size, and any copy whose box leaves its parent's box. So everything a grammar makes stays inside the root. Outward growth is a separate mechanism (step 5).
- **What's out.** Ratios that aren't powers of two, such as the √2 − 1 Jerusalem cube, base-3 Menger and the dendrite's 0.40–0.74, appear only as sampled controls in step 1, because the fractal study showed they stop sharing at 32³. Continuous rotations and context-sensitive rules are out too, for `grammars.md` §4's reasons. So is Hilbert, which is an ordering, not a set.

**The situation memo.** A node at level k has a box. Its *situation* is the sorted list of copies that cross that box: each copy's symbol, turn, offset relative to the box and size relative to the box. Any copy bigger than the node has already been expanded into its children. The build is `fromRadix4`'s shape:

- memoize on `level | situation`;
- for each octant, clip the situation to the child box, expanding copies that are now bigger than the child;
- intern the eight results.

At the body level, a copy's body bits fill the voxels. Since offsets are dyadic and copies can't overlap without bound, the set of situations is finite, which gives a constant number of nodes per level away from the top and bottom. Ids are interned children first, as every builder does. The memo's size is the bound hash-consing should meet or beat, the role `states` plays in `fromRadix4`.

**The oracle is independent of the memo.** `voxelOf(g, D, x, y, z)` descends from the axiom keeping only the copies that contain the voxel, down to body size, and then reads the body bit. It never forms a situation. At D = 6–9 a world built with `fromDense` over `voxelOf` must have the same root id as the memo's build in the same store, the check the fractal study used ("equal ids are equal voxel sets").

## 3. The first catalogue

All of these are binary-native. Two of them have a second, independent implementation already in the repo, which is a better check than any test I'd write.

| grammar | rules | what it exercises | cross-check |
|---|---|---|---|
| **octahedron flake** | 6 copies at ±½ on each axis, k = 1, octahedron body at 4³ | overlap at half-cell offsets, the fractal study's control | `fractal-shapes.mjs`'s `octahedral(D − 2)`: same root id, and 28 nodes a level |
| **the 56/64 sponge** | 56 copies at k = 2, cube body (m = 0), core dropped | single scale, cell-aligned | the shells row that keeps face, edge and corner cells: same root id as `fromRadix4` on that row |
| **Sierpinski tetrahedron** | 4 alternate corners, k = 1 | Td symmetry, dim 2, the binary Td axis | a Td row, if its rule is the same at every level |
| **twisting lattice** | copies turned by the three quarter turns, an asymmetric body so the turns show | turns compounding with depth (`grammars.md` found 24 of 48 reached: the proper rotations) | root stabilizer and DAG ÷ Oh classes |
| **two-scale** | half-size and quarter-size copies in one rule set | mixed scales, the dyadic stand-in for the Jerusalem cube | `voxelOf` only |
| **alternating pair** | A → B → A, two symbols with different rule sets | a periodic graph-directed system (the λ trap in `port-log.md`) | transfer-matrix voxel count where copies don't overlap |
| **dendrite, dyadic** | trunk, branch and leaf, k = 1 and 2, contained | several symbols doing real work | `voxelOf` only |

Sampled controls, measured but not in the world menu: Menger in base 3, and the Jerusalem cube at √2 − 1.

## 4. Steps

Each step ends with something measured or visible, and step 1 decides whether the rest is worth doing, as it did in the fractal study.

### Step 1: the sketch and the core (a measurement, no page)

- **`grammar-core.js`**, pure: the grammar format and its validator, `buildGrammar(store, g, D, start)` with the situation memo, `voxelOf` (the oracle), the catalogue, and a colour field (below).
- **`experiments/grammar-sharing.mjs`**, which generates `docs/grammar-results.md`. For every grammar and every D from 6 to 20 it records:
  - nodes, situations and Oh classes per level;
  - the root stabilizer;
  - voxels and skin;
  - build time;
  - the SVDAG byte model from `fractal-results.md`.
- **`test/grammar-core.test.js`**:
  - the memo's build matches the oracle by root id at D = 6–9;
  - the two cross-checks in §3;
  - each stabilizer matches the group argued from the rules;
  - the validator's rejections;
  - mutants of the core's text.
- **Go or stop.** Go if the catalogue grows by a constant number of nodes per level and D = 20 builds in under a second. If a grammar's situations keep growing, find out why before building a page on it.

### Step 2: the world, at fixed D ≤ 20

- `grammar:<name>` in the stream viewer, in a "grammars" group of the world menu, with depth 8 to 20. It's built on the main thread the way a row is (`fromRadix4` today), since it should take milliseconds.
- A `colourOf` kind `grammar` that works from the descriptor alone, as the file rule requires. It colours by symbol, with a gamut by turn, by descending the grammar to the copy that drew the voxel. It takes the sample's level, as fields must.
- Pinned counts in `stream.test.js`, a `file.test.js` case, a card on the front page, a line in `index-shots.mjs`, and the `modules.md` and `testing.md` entries.
- A grammar world saves as an ordinary baked `.vdag`, which works today (Q4, decided 2026-12-08). The file format doesn't change.

### Step 3: how porous worlds look at lod

Draw each catalogue world under `any`, `adaptive`, `shadow` and the viewer's default, from near and far. This tests §5.4's prediction: does the flake fill in and darken as you back off? Exact coverage per node is known, because counts are float64 and `isFull` exists. If the current rules fail, this is where a coverage-aware rule would be argued, following the lod-rule rule's checklist. This step produces pictures and readings, not necessarily code.

### Step 4: the dive (re-rooting)

This is the part that's cyclic at runtime.

- **The move.** When the eye's clearance falls below a threshold, take the aligned box of side 2^(D−p) that holds the eye with the most margin, and compute that box's situation. Build a new world from it at the same D, and scale the eye about the box's corner by 2^p. Offsets are dyadic and the scale is a power of two, so the move is exact: the eye's double loses no bits. To the user, D never changes; the world just has more detail wherever they look.
- **The hypothesis that makes it invisible.** Suppose each body is the *fixed point of the lod rule*: the coarse image of its own expansion, found by iterating from the full cube until it stops changing, which must happen because the lattice is finite. Then the chunk at lod l + 1 of the new world should equal, byte for byte, the chunk at lod l of the old world, over the same space, and only lod-0 chunks gain detail. This is a conjecture. Test it byte for byte in Node before any page work. It should hold for `any`, and I don't know whether it holds for the per-brick rules.
- **The engine questions it raises.** A re-root is a world switch, and `setWorld` flushes the cache. Two things to measure:
  1. **The hitch**, from the flush to the first full frame.
  2. **Whether the new world's edge shows.** The old world's content outside the new box is gone.
  
  For the hitch, the fix if needed is to build the next world early and swap when its cut is resident. That's the universes' "many DAGs active at once" in its smallest form. For the edge, options are a margin, re-rooting by one level at a time, or drawing the old world behind the new one as a scaled instance. Each re-root needs a frame invariant in `frameChecker` and the page's `invariants()`, as every new streamer decision does.
- **Coverage as alpha, measured here** (findings Q8, parked until this step). The dive spends its time at lods 4 and coarser on a world it can't draw at lod 0, which is where step 3's fill-in either shows or doesn't. Look for it on the dive first; if it shows, the next move is findings §10.5 option (a), a Node sketch on the coverage corpus, before any viewer work.
- **What's off.** An edited grammar world doesn't re-root, because an edit breaks self-similarity. That's a new `W.noEdit`-style reason in the other direction, with its case in `toolSelftest`.

### Step 5: options, each decided after step 4

- **Outward growth.** For a rule with a fixed point (a corner copy of the whole), zooming out re-roots around that point forever. That's bimoverse's outward growth, exact.
- **Stochastic families.** Each symbol gets m variants, chosen by a hash. The key decides the cost: by `(seed, level)` it's bounded at ×m, by situation it's bounded but larger, and by position it's a tree with no sharing. Measure the curve of variety against nodes (§5, H5) before choosing.
- **Detail materials.** `ifsandwhats.md` §4: graft a grammar under a baked world's leaves, so that the kit's stone turns out to be porous at depth. `graft` and `union` exist.
- **Edit the type.** Paint on one copy and every copy of that symbol changes, at every scale. In the DAG that means rebuilding with a changed body, a few hundred nodes. It's living-scriptorium's type and instance, made concrete.
- **Walking.** `walk-core` on a fractal floor: is the Sierpinski tetrahedron a stair at every scale?

## 5. What we expect to discover

Each item is a prediction, and the step that tests it.

| | prediction | how it's measured | step |
|---|---|---|---|
| **H1** | every dyadic grammar grows by a constant number of nodes per level, equal to its reachable situations. The flake is 28 per level, as `fromField` found, and reaches D = 20 in milliseconds and ~500 nodes, against 17 s for D = 12 before | nodes per level, build time | 1 |
| **H2** | overlap costs situations, not depth: more overlap means a bigger constant, still constant | situations against the overlap per copy | 1 |
| **H3** | mixed scales (k = 1 and 2 in one grammar) stay bounded, so the heap `grammars.md` §3 needed becomes nothing more than the body-size cutoff | nodes per level for the two-scale grammar | 1 |
| **H4** | the twisting lattice's DAG is up to 24× the untwisted one, and its Oh classes fold it back; its stabilizer is the proper subgroup's share | DAG ÷ Oh, root stabilizer | 1 |
| **H5** | variety has a price per key: per level ×m, per situation more, per position a tree. There is a knee where a world looks varied and is still small | nodes against m and key; pictures | 1, 5 |
| **H6** | non-dyadic grammars share like surfaces above 16³ (the fractal study, confirmed cheaply) | sampled controls | 1 |
| **H7** | per-view cost is the porous worst case: more cubes per pixel than the kit, and the "by density" path chooses rays for near chunks | the stream HUD, the bench's `VIEWS` | 2 |
| **H8** | `any` turns porous worlds solid and dark from afar (§5.4). The per-brick rules do better, but not everywhere | pictures at each lod rule | 3 |
| **H9** | with bodies at the lod rule's fixed point, a re-root changes only lod-0 chunks | byte comparison in Node | 4 |
| **H10** | the hitch of a re-root is the flush, and early building hides it | frame times around a swap | 4 |
| **H11** | the edge after a re-root sits far enough into the fog that one level at a time doesn't show it | pictures at the swap | 4 |

**And what would be the surprise.** A grammar whose situations don't settle would mean the "bounded set, since the DAG is" argument has a hole for overlapping copies. H9 failing would mean every re-root has to pop, which would make the dive a feature to hide rather than to show off. Either finding is worth more than a pretty world, so both go in the findings doc first.

## 6. Traps already known

- **Integers only**, or the world differs between Chrome and Node. Every offset and body bit is exact, and no float touches the build.
- **The lod-rule rule.** A colour field reads only inside its own chunk. The grammar colour descends from the root to *a* voxel, which is position-only, so that rule holds.
- **Pinned counts move** whenever the catalogue changes. Regenerate them from the Node build, as for every world.
- **Draw order.** With stochastic choices, adding a draw anywhere moves every later choice, as in the kit. Key by hash of reasons (`actor-core`'s `mix`), never by a stream.
- **Don't add the re-root to `expandChunk`.** It belongs to the page and the streamer. `expandChunk` and `fastChunk` should never learn that grammars exist, and the stamp rule ("a stamp is the seven nodes a job reads") holds unchanged.
- **`fromField` walks the tree.** Don't use it for grammars beyond the oracle's small D: that's the 17 s the memo exists to remove.

## 7. Questions for you

**Answered 2026-12-08:** Q2 the flake, the 56/64 sponge and the twisting lattice first; Q3 the dive lives in the stream viewer; Q4 a grammar world saves as its baked DAG, so the file format doesn't change. Then, after the replies below: Q1 bodies are cubes by default, with a voxel pattern only where a cross-check needs one (the flake's octahedra); Q5 stochastic families are a later project. **Step 1 is built and measured: go** ([grammar-findings.md](grammar-findings.md), [grammar-log.md](grammar-log.md)). **Step 2 is built** (2026-12-08): `grammar:<name>` in the stream viewer, five grammars, colour kind `grammar` (log §9, findings §9). **Step 3 is measured** (2026-12-08): porous worlds at lod, findings §10 and log §10. No code changed. §5.4's fill-in is exact along the axes and mostly hidden in perspective, and coverage as alpha is argued there (Q8). **Step 4 is built and measured** (2026-12-08): the dive, log §11, findings §11. H9 holds under *any* and fails under the per-brick rules; the hitch is the flush, seconds long; the edge shows through the holes; questions Q11–Q15 wait on you.

1. **Bodies.** Should they be the cube (m = 0, simplest, equal to a row) or each symbol's own shape at 4³ (the flake's octahedron), with the fixed-point body added in step 4? I'd do both: the cube for the cross-check, and a shape for the look.

[BPT: not sure I understand, the rendering shape being a cube makes things consistent with the rest of the rendering, what advantage would be each symbol having its own shape have? ]

**Reply.** My wording made this confusing. A body isn't a rendering shape: everything still draws as cubes. A body is *which voxels* the smallest copy fills, a pattern of up to 4³ voxels. With a cube body the smallest copy fills its whole box. With an octahedron body it fills the 4³ voxels whose centres lie inside an octahedron, still drawn as cubes. Only two things need anything but the cube:

- **The flake's cross-check.** The fractal study's octahedral IFS stops at octahedra 4 voxels across. A flake with cube bodies is a different set (a cross of crosses, not a cluster of octahedra), so it can't be compared with `fractal-shapes.mjs` by root id.
- **The seamless dive (H9).** A re-root can't be seen only if a body equals the coarse image of its own expansion. For the 56/64 sponge under `any`, the cube already does: each 2³ block of the 4³ pattern keeps cells. For a grammar whose copies leave octants empty, the cube isn't that image, and every re-root would pop.

So, **my recommendation:** the cube is the default. Allow a body pattern only where one of those two needs it, and say which in the catalogue. That keeps the look consistent with the rest of the testbed, as you said.

2. **Which three first?** I'd do the flake, the 56/64 sponge and the twisting lattice: one overlap, one row cross-check, and one with turns.

[BPT: agree they each test a different area ]

3. **Where does the dive live?** In the stream viewer behind a toggle, or on a page of its own (`dive/`) until it's smooth? I'd lean toward the viewer, so the streamer's invariants check it from day one.

[BPT: I also lean towards the viewer ]

4. **Files.** Should a grammar world save as its baked DAG (works today) or as its grammar (a new `.vdag` section, a few hundred bytes, needing a reader rule that validates it like any outside input)?

[BPT: Baked DAG sounds correct ]

5. **Stochastic families in scope,** or a later project?

[BPT: how is this different from pure noise? ]

**Reply.** Noise chooses *per position*: every voxel or cell is its own draw, nothing carries across scales, and nothing repeats, so the DAG can't share. A stochastic grammar chooses *per copy, among a few rule sets*. A branch symbol might pick one of three branching patterns, for example. Every copy is still a whole member of the family, with structure at every scale, exact and on the grid. Only the choice varies. The difference that matters for the testbed is what the choice is keyed by:

- **By `(seed, level)`:** every copy at a level makes the same choice. The world looks designed rather than random, like the rows' rule per level, and costs ×m nodes at most.
- **By situation:** copies in the same context match and copies in different contexts differ. Still bounded, so it still shares.
- **By position:** every copy differs. This is the closest to noise (structured noise: a grammar's shapes with no repeats), and the DAG becomes a tree that grows like the Mandelbulb's.

So the question is whether something "varied but not noisy" exists between the first two at a node cost worth having. That's a measurement, and it's easier once steps 1 and 2 exist. **My recommendation: a later project**, after step 2, with H5 measured in the step 1 sketch only if it's cheap.
