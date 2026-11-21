# The math world

Asked for on 2026-11-20:

> I think we should add a new world type, this one is similar to the specimen on hills only I want famous math surfaces and interesting solids, they can be rendered into voxels at (32 to 128)^3 and placed on a hills crust. The coloring for the surfaces can be simple gamut or like the kits cyclic gamuts (gamut repeats over the unit cube of the object.

`?world=math:<seed>` in the stream viewer, "math: famous surfaces and solids on hills" in the world menu (its own group, "mathematics"). D = 9 to 12; D = 11 by default (100 objects), coloured by one plain gamut an object by default (§10).

![The D = 11 world, seed 1, a gamut per unit cube](images/math-world-d11.png)

## 1. What was built

| file | what |
|---|---|
| `math-shapes.js` | the catalogue: 45 objects (36 at first, nine more from §8's answers), each written once in its own frame, each with the sizes it reads best at. Pure, no imports |
| `math-core.js` | voxelizing an object at any R and yaw, the layout, the placement, the build, the colour field. Pure (dag-core, specimen-core's hash, scatter-core, the shapes) |
| `scatter-build.js`, `scatter-worker.js` | the page's build across workers (the scatter's pool, no pass A) |
| `colours.js` | the colour kind `math` (descriptor and table) |
| `stream-viewer.html` | the menu entry, a panel (colour, sizes, what was built), the link `?math=repeat,rMin,rMax`, the seed, the world tool at `B` |
| `test/math-core.test.js` | every promise against an oracle of its own, 18 mutants |
| `experiments/math-sketch.mjs` | the catalogue measured, and the contact sheet below |

The scatter world is the template. The same hills crust (`groundOf`), the same resting rule (`restingY`: no voxel at or under its column's ground top, one just over it), the same cut into blocks (`splitBlocks`), graft and prune. What differs is where the voxels come from: a formula instead of a block-showroom recipe. So there is no uniqueness pass (pass A). And an object can be turned by **any yaw**, not only the cube's 24 turns, because it is voxelized already turned.

## 2. The catalogue

![Every shape at R = 96, a gamut per unit cube](images/math-shapes.png)

In catalogue order, six a row (`node experiments/math-sketch.mjs`). The nine in bold came with §8's answers (§9). Until 2026-11-20 this picture was upside down: the sketch's camera had y down, so the heart stood on its lobes.

| family | shapes | kind |
|---|---|---|
| polyhedra and solids | dodecahedron, icosahedron, compound of five cubes, stella octangula, Steinmetz tricylinder, Reuleaux tetrahedron, sphericon, **oloid** | solid |
| fractals | Menger sponge, Sierpinski tetrahedron, Mandelbulb (power 8), **quaternion Julia set**, **Apollonian packing** (a quarter cut away), **Alexander's horned sphere** (as rings) | solid |
| algebraic | Taubin's heart, the tanglecube (solids), Barth's sextic, **Kummer's quartic**, **Clebsch's diagonal cubic** (sheets) | solid, sheet |
| minimal and periodic | gyroid, Schwarz P, Schwarz D, monkey saddle, hyperbolic paraboloid, **Scherk's tower** | sheet |
| parametric surfaces | Klein bottle, Möbius strip, Boy's surface (Bryant–Kusner), Enneper, Dini, seashell, Steiner's Roman surface, helicoid, catenoid, **Costa's surface**, **a Calabi–Yau section** (25 patches) | surface |
| knots and curves | trefoil, figure-eight, (3,7) torus knot, Lissajous knot, Borromean rings, Lorenz attractor, 3D Hilbert curve, double helix, ruled hyperboloid (both families of rods) | curve (tubes) |

**The frame.** Every object lives in (−1, 1)³ with y up. One turned by any yaw (most of them) must also lie inside the unit cylinder x² + z² ≤ 1, so no yaw carries it out of its box. One marked `axial` (the sponge, the stella octangula, the tanglecube, Schwarz P, the Hilbert curve: their faces are the point) is turned by quarter turns only and may fill the cube. Quarter turns are exact: `yawOf` returns 0 and ±1 for them, not `Math.cos(π/2)` = 6e-17, so a quarter turn's voxels are the unturned voxels moved.

**Four kinds, four voxelizers** (`voxelize(shape, R, yaw)`):
- **solid**: `inside(p)` at every voxel centre, the box's frame turned back by the yaw.
- **sheet**: an implicit surface f = 0, kept where |f| ≤ τ|∇f|, a slab of half thickness τ to first order. f is sampled once a voxel (and a voxel round the box), and ∇f is read off that grid by central differences: one evaluation a voxel, not seven.
- **surface**: a parametric surface on a grid. Each grid quad is cut in the box's voxels into steps of at most 0.45 voxel, and every step puts down a ball. A ball goes down once per half-voxel cell (a bitset of (2R)³ bits), centred on the cell's centre. So dense sampling costs the cells it visits, not the samples.
- **curve**: polylines, each segment cut and balled the same way, the ball the tube's radius.

A surface's or curve's raw formula is the textbook one; `fitted` turns it so its `up` axis is y (a proper turn, never a mirror), centres it, and scales it into the cylinder (or cube) less the shell's or tube's reach.

**Thickness.** A sheet or surface is a shell of half thickness max(1.1, R/44) voxels: 2.2 voxels at R = 32, 5.8 at R = 128. Thinner, and a coarse lod opens holes in it ([lodacne.md](lodacne.md)); thicker, and the small objects become lumps. A tube is its shape's radius, never under 1.2 voxels.

**Dust.** After voxelizing, 26-connected pieces under 1% of the largest are dropped. The Mandelbulb at R = 128 was one piece of 418,885 voxels and 213 specks of 1 to 9 voxels (its tendrils, caught by a centre here and there), which would hang in the air over the hills. The Borromean rings are three pieces of about a third each, and stay three.

## 3. Traps on the way

- **The Sierpinski tetrahedron was dust.** At five levels it is 1/32 of the tetrahedron's volume, a copy 2.6 voxels on an edge at R = 96, and voxel centres caught 0.2% of the box. Its levels now stop where a copy is 8 voxels across (2 to 4). Then it was **39 pieces** at R = 64: its copies touch only at corners, and centres miss points. Each barycentric test now has three quarters of a voxel of slack (δ in λ, doubling a level as λ does), and the copies join. The slack grows the tetrahedron by 1 + 4δ about its centre, which carried its corners out of the cylinder at R = 32 and 48 (the padded-box test found it), so its size now shrinks with R: a base radius of 0.985 − 4.25/R.
- **Barth's sextic was five pieces** as the solid f ≥ 0: its twenty cones meet only at the 65 nodes, which are points. As a sheet (the surface thickened, which is how it's usually drawn) it passes through every node.
- **An axial shape said yes outside its cube.** The sponge clamped its coordinates into the cube, so a padded box asked outside it found more sponge. Schwarz P's clip was `() => true`. Neither ever happens in a world (the box is never padded), but "inside the cube" is the contract, and both say no outside it now.
- **The exact quarter turn has nothing in the catalogue to catch it.** Its mutant (use `Math.cos` at quarter turns) survived: a 6e-17 wobble only moves a centre that sits exactly on a cut, at x = 0 for an odd R, and the sphericon's two halves agree on their cut plane. A half cube (x ≥ 0) at R = 25, a test-only shape, catches it.
- **The sampling step was invisible to the first checks.** Steps of 2.5 voxels instead of 0.45 thinned shells by 4–35%, but at R = 40 a shell is 1.1 voxels, too thin for a coverage check to see. A voxel count doesn't see it either: the balls' half-cell centres scatter it from 0.96 to 1.25 of the voxels within the radius of the surface. What does: every dense sample of the surface must lie in or beside a half-voxel cell the core put a ball on (`voxelize(…, { cells: true })`).

## 4. The world

`mathDesc({ seed, D, pitch: 192, rMin: 32, rMax: 128, margin: 4, ground: 'hills', repeat: 1 })` (`repeat: 2` until §10).

- **Cells of 192** across the hills, one object a cell: D = 9 holds 4, 10 holds 25, 11 holds 100, 12 holds 441. A cell holds the largest object with 28 voxels to spare each side at most, so the field reads as objects with room between, not a crowd.
- **A deck**: every shape once in a hashed order, then every shape again in another, so each appears ⌊N/45⌋ or ⌈N/45⌉ times and no seed leaves one out. D = 11's 100 cells show all 45.
- Each cell hashes its object's **R** (uniform in the shape's own size range within [rMin, rMax], §9.2; uniform in [rMin, rMax] at first), its **yaw** (a 4,096th of a turn; a quarter turn for an axial shape) and where its box sits in the cell.
- **Blocks of side B**, the power of two at least rMax (128), so a box meets at most two blocks an axis; grafted at that level, then pruned.
- **The table**, seven int32 a cell (shape, R, yaw, x0, y0, z0, voxels), goes into the colour descriptor and so into a `.vdag`'s TBLE, like the scatter's.

What it costs, measured on an idle machine. On one thread in Node (`buildMath`):

| D | objects | nodes | voxels | ground | placing | total |
|---|---|---|---|---|---|---|
| 9 | 4 | 17,252 | 1,284,573 | 0.14 s | 0.77 s | 0.9 s |
| 10 | 25 | 65,604 | 4,490,443 | 0.6 s | 2.3 s | 3.0 s |
| 11 | 100 | 216,505 | 18,521,377 | 2.5 s | 8.4 s | 10.9 s |
| 12 | 441 | 738,158 | 78,134,353 | 9.7 s | 36.4 s | 46.3 s |

Nodes and voxels with the ground's crust 2 deep (§11; the times are from §9's crust of 8, and the ground is no slower to build thin). The 45 shapes and their sizes since §9 (the first catalogue was 15,945 nodes and 2,444,105 voxels at D = 9, 35.4 s at D = 12: placing costs more now because the big objects are the slow ones, and they're the ones drawn big). In the page (Chrome, 9 threads): §9.5.

One object (`node experiments/math-sketch.mjs --print`): at R = 128 most take 15–150 ms; the triply periodic sheets ~200 ms (one f a voxel of a 130³ grid); the Mandelbulb 0.8 s (ten iterations of a power-8 map, inside a ball that skips half the box). Under 30 ms each at R = 64.

## 5. Colour

The ground is the hills' own colour. Inside an object's box above the ground, the colour is the gamut of the point's place in the **object's own frame**, turned with it, and lifted as the kit's is (40 + 215·t a channel, so no corner is black). The panel's colour control is `repeat`:

- **1, one gamut over each object's cube** (the default since §10): red along its x, green up, blue along its z.
- **2, a gamut per unit cube** (the default until §10): the kit's cyclic gamut, a sawtooth, with the object's cube as the frame. The object's frame is (−1, 1)³, so this is one gamut per unit cube of it, eight to the object, which is how I read "gamut repeats over the unit cube of the object".
- **4, cyclic ×4**: 64 to the object.

![The same view, one gamut over each object's cube](images/math-world-d11-gamut.png)

The colour isn't in the voxels, so changing it rebuilds nothing: `buildWorld` reuses the last build when only `repeat` changed, and hands the workers a new snapshot with the new descriptor.

## 6. In the page

- The world menu's "mathematics" group; the depth menu (D = 9 to 12, with the object count); the seed box, `[`, `]` and `R` (a new seed keeps the eye); the panel's colour and sizes (32–128, 32–64, 64–128, all 128). The link holds `?world=math:<seed>&depth=<D>&math=<repeat>,<rMin>,<rMax>`.
- It opens looking at the first row's second object from in front and above. A first view along the field over the hills put the horizon at the screen's centre, where `streamSelftest`'s 96-pixel patch saw only sky.
- **The world tool**: like the scatter, it's a view of the workers' keys until `B` makes it real (`makeReal`), then it takes drops.
- **Files**: "export this world" writes it with its table, and it opens back drawing the same frame, byte for byte.
- Occlusion queries are off by default, as on every open world.

## 7. Tests

`test/math-core.test.js` (~75 s): every promise against an oracle written in the test, which shares only the shapes' formulas and the ground's predicate with the core:

- every shape at R = 32 and 128 and three yaws, in a box padded by four voxels, puts nothing in the pad;
- solids voxel for voxel against `inside` at the centre turned back by a rotation written in the test (and without the cylinder skip, which holds the skip to the promise);
- sheets against |f| ≤ τ|∇f| with a fine central difference at the point: disagreeing only within 5% of the shell's edge, and on under 6% of voxels (the gyroid at R = 32 is a period of 12.8 voxels, where the grid's gradient is ~4% off);
- surfaces and curves against a dense sampling made in the test: the fit is the raw formula turned (no mirror) and scaled, no sample is farther than a half-voxel cell from a ball, every voxel lies within the ball's radius plus 0.65 of the surface, and every voxel within the radius less 0.8 is kept;
- quarter turns voxel for voxel against an index map written in the test, for every solid and sheet, and the half cube;
- dust removed by a labelling of the test's own; then every shape one piece at R = 32, 64 and 128 (the Borromean rings three);
- the Hilbert curve: every point once, a unit step at a time, orders 1 to 4;
- the layout's promises, and two D = 8 worlds (16 objects each) against a dense stamp of the crust and every object at its table row, by root id, with the resting rule checked in the test;
- a three-part build is the one-part build; the colour field against a formula written in the test at repeats 1, 2 and 4; a `.vdag` round trip; the page's D = 9 world pinned;
- **22 mutants** of math-core.js's text, each caught by the quick suite (18 at first; §9 added the size rule's two, the patches' and the fit's undrawn points).

And since §9: `stream.test.js` builds the D = 11 world (all 45 shapes) in the page's workers and holds it to `buildMath` row for row (§9.5); `scatter-core.test.js` holds the ground's column parts to the dense crust, with 5 mutants; `universe-core.test.js` holds the math tile (§9.4).

In the browser: `streamSelftest` builds `math:1` at D = 9 in the workers and holds it to Node's pin (1,284,573 voxels, 17,252 nodes since §11; 2,857,437 and 21,109 at §9, 2,444,105 and 15,945 at first), with every frame held to the streamer's invariants; then it recolours from the panel, which must reuse the build (same root, same store). `fileSelftest` writes it to a file and opens it back to the same frame, raster and ray. `toolSelftest` makes it real at `B` and drops a sphere into it and undoes it.

## 8. Questions

1. **More shapes?** The catalogue is easy to extend: a solid is one `inside`, a surface one `at(u, v)`, a curve a polyline. Candidates I left out: Costa's surface (no closed form), Kummer's quartic, the Clebsch cubic, a quaternion Julia set, the oloid, a Calabi–Yau cross-section, Alexander's horned sphere, Apollonian gaskets. Any you want first?

[BPT: those all sound great, I don't know some of them but more sounds great ]

→ All eight, and Scherk's tower besides: §9.1.

2. **Only yaw.** Objects turn about y (any angle) and stand in their textbook pose. A tilt would show more sides of the flat ones (the Möbius strip, Enneper) but some would lie oddly on the hills. Leave as is?

[BPT: textbook pose is good for now ]

→ Left as is.

3. **Size.** Uniform in 32 to 128. Should the big ones be rarer, or should the size follow the shape (the knots read best large, the Platonic solids fine small)?

[BPT: size should follow shape ]

→ Each shape has its own range: §9.2.

4. **Colour.** The gamut shows each object's frame and its turn. Some objects have a natural colour of their own: the parameters (u, v) of a surface, the arc length along a knot, the iteration count of the Mandelbulb, the level of a fractal. A third colour mode, "the object's own field"?

[BPT: let's keep the gamut for now and let me think for a bit on this one ]

→ Open: nothing built.

5. **D = 12 is long** (14.6 s in the page), and the hills' ground on one worker is most of it, as it is for the scatter. Building the ground in column parts (as the caves do) would spread it. Worth doing for both?

[BPT: sounds with doing ]

→ Built for both: §9.3.

6. **The universe.** `mathGround` (the scatter's datum rule on the same hills) is there, so the math world could join the universe and the endless lattice as a tile kind. Want it there?

[BPT: yes part of the universe endless lattice please ]

→ A tile kind of `endless:<seed>`: §9.4.

## 9. The answers, built (2026-11-20)

### 9.1 Nine more shapes

![The nine, at R = 128](images/math-shapes-new.png)

| shape | family | kind | how | R = 128 |
|---|---|---|---|---|
| oloid | polyhedra and solids | solid | the hull of two unit circles in perpendicular planes, each through the other's centre. The hull of two discs is the union of λD1 + (1 − λ)D2, and for a fixed λ that's a test on one coordinate; the slack over λ is concave, so golden section finds its largest value (stopping at the first λ that says yes) | 143 ms |
| quaternion julia | fractals | solid | q ← q² + c, c = (−1, 0.2, 0, 0), the slice where the fourth coordinate is 0: near the basilica turned about the real axis, beads on beads, lying along x. Twelve iterations | 59 ms |
| apollonian packing | fractals | solid | spheres in the unit sphere by the Soddy–Gosset theorem (in a quintuple of mutually tangent spheres, trade sphere i for k' = Σ_{j≠i} k_j − k_i, and the same for k·centre), down to a voxel and a half, each grown by ¾ voxel so tangent spheres are one piece, a quarter cut away so the inside shows | 251 ms |
| horned sphere | fractals | solid | Alexander's horned sphere as rings: a ring with a gap, and at every gap two rings hanging from its tips, each through the other's centre (so linked), each with a gap of its own; levels while the finest tube is a voxel across (3 at R = 32, 5 from 96) | 76 ms |
| kummer surface | algebraic | sheet | (x² + y² + z² − μ²)² − λpqrs = 0, μ² = 1.69: sixteen double points | 40 ms |
| clebsch cubic | algebraic | sheet | the diagonal cubic in affine coordinates, its axis x = y = z up, in the unit ball: all 27 lines real | 75 ms |
| scherk tower | minimal and periodic | sheet | Scherk's second surface, sin y = sinh x sinh z: two periods of saddles, in a cylinder | 130 ms |
| costa surface | parametric surfaces | surface | Gray's form by Weierstrass's ζ and ℘ for the square lattice, by Jacobi's θ1 (q = e^{−π}, eight terms). Checked on the way: e1 = ℘(½) = 6.8751858 and g2 = 189.07273, every account's values. Its three ends go to infinity, so it's clipped at a radius of 3.2 and a height of 1.6 (a point past it NaN, a quad with one undrawn), on a grid crowded ten times toward the ends | 83 ms (the fit 160 ms more, once) |
| calabi-yau | parametric surfaces | surface | z1⁵ + z2⁵ = 1 in C², Hanson's picture: 25 patches, z1 = e^{2πik1/5} cos(ξ)^{2/5}, z2 = e^{2πik2/5} sin(ξ)^{2/5}, seen as (Re z1, Re z2, Im z1 cos α + Im z2 sin α) | 118 ms |

What the core needed for them: a surface may have **patches** (one grid a patch: the Calabi–Yau's 25), and a surface's point may be **undrawn** (NaN: left out of the fit, its quads out of the voxels). Every shape may say how many **pieces** it is (the Borromean rings 3; the rest 1). All nine are one piece at R = 32, 64 and 128.

On the way:
- **The Apollonian packing ran out of memory.** "Trade every sphere but the one you were made by" lists a 2D gasket's circles once each; in 3D a sphere is reached along many paths, and the tree grew past 4 GB. Each quintuple is now visited once, keyed by its five spheres (a sphere named by its rounded centre and curvature).
- **Whole, the packing is a ball**: its surface is the four big spheres and the small ones between them, and nothing inside shows. So a quarter is cut away, by centres (a sphere is drawn whole or not at all).
- **The horned sphere was small and low** in its box at first (the rings hang inside the first ring's gap); it's fitted into its frame now as the surfaces are, by a box round every ring. It is a stylised reading: the linking is there at every level, but it looks like a cup with linked rings round its rim more than the textbook drawing of horns. Say if you'd like it drawn another way.
- **Two Julia constants were dust**: (−0.2, 0.8, 0, 0) and (−0.125, −0.256, 0.847, 0.0895) at twelve iterations; (−1, 0.2, 0, 0) is a solid body.
- **The Calabi–Yau reads best with its raw y up** (Re z2): with z up it was a lump.
- **The contact sheet was upside down**: `math-sketch.mjs`'s camera took f × right as up, which points down. The voxels were always right way up (the heart's widest rows are its upper ones); the pictures are redrawn.
- **The Clebsch cubic at R = 32**: 16 of its 3,782 voxels are up to 5.6% of the shell's half thickness off the fine gradient (coefficients near 200, a voxel a sixteenth of the frame), so the test's bound per voxel is 6% now, not 5%. Still under 6% of the voxels, as before.
- **A mutant that changes nothing**: drawing the quads with an undrawn corner. Their steps come out NaN and their loops never run, so the voxels are the same; the skip stays, said and not needed, and the mutant isn't in the list.
- **Two holes in the surface oracle** a mutant found (a fit that put NaN everywhere passed): a drawn raw point fitted to NaN went unchecked, and an empty object passed the count's ratio as 0/0. Both are checked now.

### 9.2 Size follows shape

Each shape has `size: [lo, hi]`, the R it reads best at (`math-shapes.js`):

| sizes | shapes |
|---|---|
| 32–72 | dodecahedron, icosahedron, Steinmetz, Reuleaux tetrahedron (32–80: sphericon) |
| 40–88 | stella octangula, oloid, heart; 40–80 the saddle |
| 48–96 | tanglecube, monkey saddle, catenoid |
| 56–112 | helicoid (56–104); five cubes, Möbius strip, Enneper, Roman surface, trefoil, Borromean rings, double helix, Scherk's tower (64–112) |
| 64–128 | Menger sponge, Schwarz P, Hilbert curve |
| 72–128 | Sierpinski tetrahedron, Dini, seashell, figure-eight knot |
| 80–128 | quaternion Julia, Kummer, Clebsch, gyroid, Schwarz D, Klein bottle, Boy's surface, ruled hyperboloid |
| 96–128 | Mandelbulb, Apollonian packing, horned sphere, Barth's sextic, Costa, Calabi–Yau, torus knot 3,7, Lissajous knot; 104–128 the Lorenz attractor |

The reasoning: plain solids say all they have small; anything whose detail is a fraction of its size (fractal levels, thin tubes, folds, ends, patches) needs room. The world's own range (the panel's sizes, `?math=repeat,rMin,rMax`) still holds: R is drawn uniformly from the shape's range within the world's (`sizeRange`), and when the two don't meet, it's the world's end nearer the shape (in a world of 32 to 64 a Mandelbulb is 64; in "all 128" everything is 128). The test holds every cell's R to that rule written out by itself, on a world of 100 to 128 as well, and two mutants of it.

### 9.3 The ground in column parts

`scatter-core.js`: `groundParts` cuts the world into 64 columns of level-(D − 3) blocks, `buildGroundPart` builds one by `fromField` over the hills' field moved to its corner (the empty blocks, the air over the crust and the hollow under it, left out), and `assembleGround` grafts them into an empty world. By hash-consing that's the whole build's node, id for id in one store: `scatter-core.test.js` holds it against the dense crust by root id on the hills and on terrain at D = 6, 7 and 8, and against the whole `fromField` at 9 and 10, with 5 mutants of the parts' text.

In the page (`scatter-build.js`), the ground is a queue of 64 parts any worker drains, each part tagged `g<i>` to the assembler, merged first in order:
- **the math world**: one queue for every worker, the ground's parts first, then each object alone, biggest first, so the last tasks are the small ones (it was the ground on one worker and the objects dealt over the rest by `dealCells`, which Node's parts build still uses);
- **the scatter**: the first worker starts on the ground while the others run pass A; each joins the ground once its pass B is done.

Measured: §9.5.

### 9.4 In the endless lattice

`endless:<seed>` has a sixth kind of district, `math` (weight 2 of 21, of 25 with files; D = 9: four objects on the hills, any seed, two a district), built by `tile-worlds.js`'s `buildTile` in the world workers with its table in the colour descriptor, its datum `mathGround`, which is the scatter's rule on the same hills and so the same number (195 at D = 9). `universe-core.js` lists the kinds that bring a ground as `GROUNDED`, and `endlessOf` asks a datum of each. The far view tints it teal. Adding a kind changes the weights' sum, so every district's kind moved: `endless:1` is a different universe from before (the plane's height is the same, 195).

The tests: `universe-core.test.js` reads the math world's datum off its own DAG at seeds 1 and 2 (every edge column the ground's, the lowest plus one), holds it to the scatter's and to `tileGrounds`, `buildTile`'s world to `buildMath`'s by root id with the table in its colour, and the lattice's 6,400 cells must hold a math district; two more mutants (the datum not asked, no math districts).

### 9.5 Measured, and Chrome against Node

`node experiments/build-bench.mjs` (new: the page's `buildScatterInWorkers` in headless Chrome, three runs, the median; `--root=` serves another checkout, here a worktree of fe84fc1, the commit before). 12 cores, idle; the math world on 8 build threads, the scatter on 4 as the page runs them:

| world | D | before | after | |
|---|---|---|---|---|
| math | 10 | 1.07 s | 0.77 s | |
| math | 11 | 2.69 s | 1.89 s | |
| math | 12 | 13.26 s | **6.67 s** | 2.0× |
| scatter | 10 | 0.98 s | 0.81 s | the same world, voxel for voxel and node for node |
| scatter | 11 | 3.74 s | 2.34 s | |
| scatter | 12 | 14.40 s | **9.15 s** | 1.6× |

The math world's "before" is the first catalogue and "after" the 45 with their sizes, which cost more in Node (35 s to 46 s on one thread), so the ground's share of the gain is if anything larger than the table says. The scatter's world is the same before and after (177,899,945 voxels, 1,816,613 nodes at D = 12), so its row is the ground alone: its pass A still runs on 4 workers while one starts the ground, and the rest join after pass B.

**Chrome against Node.** Measuring this found the page's D = 11 math world 4 voxels off Node's (D = 12: 11 voxels and a node), all of it Costa's surface: Chrome's `Math.atan2` and Node's differ by an ulp here and there, up to 9e-15 in Costa's coordinates. Two ways that moved voxels: its fit was read off its extreme points, which lie near its ends where ζ divides by a θ1 near zero, so the whole surface moved a hair; and points on its planes of symmetry, which should be exactly 0, came out as ±1e-16, on the box's half-cell boundaries. Now Costa's fit is given (the clip's cylinder about 0), and every surface and curve sample is snapped to 2⁻²⁰ of a voxel before it's placed, so an exact value stays exact in both engines. The new `stream.test.js` test (the D = 11 world, all 45 shapes, in the page's workers against `buildMath` row for row) passes, and with the fix undone it fails on cells 20 and 72, Costa's.

## 10. The default colour: one gamut an object (2026-11-20)

> I think I would like to change the default color field for our math objects to be gamut with 0 repeats, the user can choose the other afterwards if they wish

Read as the gamut not repeated: `repeat` 1, one gamut over each object's cube (red along its x, green up, blue along its z), which the panel already listed first. `MATH_DEFAULTS.repeat` is 1, so a link with no `?math=` and the world menu both open in it; the panel's other two (a gamut per unit cube, cyclic ×4) are a choice away, and the build isn't redone for them (§5). Nothing in the voxels moved: the pins are the same. `streamSelftest` now recolours from 1 to 2 (it recoloured from 2 to 1), and the link it reads is `1,32,128`.

## 11. The hills 2 deep (2026-11-20)

> I think we need to change the default crust thicknes to 2. nobody can dig on these worlds and the numbers are just hiding the real voxel count for objects, the hills just dominate the counts

`CRUST` (shapes.mjs) is 2, so the hills under the objects are 2 voxels a column: 2·side² in all, a quarter of what 8 made. It is the scatter's ground too, and the stream viewer's terrain and hills, and the universes' flat ground follows it (`FLAT_DEPTH` = 2). The surface is the same, so every object stands where it stood; only the rock under the top two voxels is gone. The counts, the world and how much of it is the objects:

| D | world at 8 | world at 2 | the ground at 2 | the objects |
|---|---|---|---|---|
| 9 | 2,857,437 | 1,284,573 | 524,288 | 760,285 (59%, 27% at 8) |
| 10 | 10,781,899 | 4,490,443 | 2,097,152 | 2,393,291 (53%) |
| 11 | 43,687,201 | 18,521,377 | 8,388,608 | 10,132,769 (55%) |
| 12 | 178,797,649 | 78,134,353 | 33,554,432 | 44,579,921 (57%) |

**Still closed.** A crust only 2 deep would open a slit into the hollow under it wherever a column stands more than 2 above a neighbour. None does: the hills step 1 at most between face neighbours and the terrain 2, at every depth from 9 to 12 (the slope in voxels is the shape's own, the same at any D). `scatter-core.test.js` now holds that. Where the hollow does show is a universe tile's edge standing above the plane (a hills world meets the plane at its lowest edge, steps and all): there, steps of 3 to 8 that were closed are open now.

The pins moved: the D = 9 math world 1,284,573 voxels and 17,252 nodes, the D = 9 scatter 1,343,365 and 31,748 (`stream.test.js`, the page's `fileSelftest` and `toolSelftest`, `math-core.test.js`). The log of the crust's depths is [clay-log.md](clay-log.md) §7.

