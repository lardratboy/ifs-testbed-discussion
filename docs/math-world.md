# The math world

Asked for on 2026-11-20:

> I think we should add a new world type, this one is similar to the specimen on hills only I want famous math surfaces and interesting solids, they can be rendered into voxels at (32 to 128)^3 and placed on a hills crust. The coloring for the surfaces can be simple gamut or like the kits cyclic gamuts (gamut repeats over the unit cube of the object.

`?world=math:<seed>` in the stream viewer, "math: famous surfaces and solids on hills" in the world menu (its own group, "mathematics"). D = 9 to 12; D = 11 by default (100 objects).

![The D = 11 world, seed 1, a gamut per unit cube](images/math-world-d11.png)

## 1. What was built

| file | what |
|---|---|
| `math-shapes.js` | the catalogue: 36 objects, each written once in its own frame. Pure, no imports |
| `math-core.js` | voxelizing an object at any R and yaw, the layout, the placement, the build, the colour field. Pure (dag-core, specimen-core's hash, scatter-core, the shapes) |
| `scatter-build.js`, `scatter-worker.js` | the page's build across workers (the scatter's pool, no pass A) |
| `colours.js` | the colour kind `math` (descriptor and table) |
| `stream-viewer.html` | the menu entry, a panel (colour, sizes, what was built), the link `?math=repeat,rMin,rMax`, the seed, the world tool at `B` |
| `test/math-core.test.js` | every promise against an oracle of its own, 18 mutants |
| `experiments/math-sketch.mjs` | the catalogue measured, and the contact sheet below |

The scatter world is the template. The same hills crust (`groundOf`), the same resting rule (`restingY`: no voxel at or under its column's ground top, one just over it), the same cut into blocks (`splitBlocks`), graft and prune. What differs is where the voxels come from: a formula instead of a block-showroom recipe. So there is no uniqueness pass (pass A). And an object can be turned by **any yaw**, not only the cube's 24 turns, because it is voxelized already turned.

## 2. The catalogue

![Every shape at R = 96, a gamut per unit cube](images/math-shapes.png)

In catalogue order, six a row (`node experiments/math-sketch.mjs`):

| family | shapes | kind |
|---|---|---|
| polyhedra and solids | dodecahedron, icosahedron, compound of five cubes, stella octangula, Steinmetz tricylinder, Reuleaux tetrahedron, sphericon | solid |
| fractals | Menger sponge, Sierpinski tetrahedron, Mandelbulb (power 8) | solid |
| algebraic | Taubin's heart, the tanglecube (solids), Barth's sextic (a sheet) | solid, sheet |
| minimal and periodic | gyroid, Schwarz P, Schwarz D, monkey saddle, hyperbolic paraboloid | sheet |
| parametric surfaces | Klein bottle, Möbius strip, Boy's surface (Bryant–Kusner), Enneper, Dini, seashell, Steiner's Roman surface, helicoid, catenoid | surface |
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

`mathDesc({ seed, D, pitch: 192, rMin: 32, rMax: 128, margin: 4, ground: 'hills', repeat: 2 })`.

- **Cells of 192** across the hills, one object a cell: D = 9 holds 4, 10 holds 25, 11 holds 100, 12 holds 441. A cell holds the largest object with 28 voxels to spare each side at most, so the field reads as objects with room between, not a crowd.
- **A deck**: every shape once in a hashed order, then every shape again in another, so each appears ⌊N/36⌋ or ⌈N/36⌉ times and no seed leaves one out. D = 11's 100 cells show all 36.
- Each cell hashes its object's **R** (uniform in [rMin, rMax]), its **yaw** (a 4,096th of a turn; a quarter turn for an axial shape) and where its box sits in the cell.
- **Blocks of side B**, the power of two at least rMax (128), so a box meets at most two blocks an axis; grafted at that level, then pruned.
- **The table**, seven int32 a cell (shape, R, yaw, x0, y0, z0, voxels), goes into the colour descriptor and so into a `.vdag`'s TBLE, like the scatter's.

What it costs, measured on an idle machine. On one thread in Node (`buildMath`):

| D | objects | nodes | voxels | ground | placing | total |
|---|---|---|---|---|---|---|
| 9 | 4 | 15,945 | 2,444,105 | 0.15 s | 0.24 s | 0.4 s |
| 10 | 25 | 71,257 | 10,894,727 | 0.6 s | 1.9 s | 2.6 s |
| 11 | 100 | 241,214 | 43,910,594 | 2.4 s | 6.2 s | 8.7 s |
| 12 | 441 | 773,854 | 181,170,164 | 9.5 s | 25.7 s | 35.4 s |

In the page (Chrome, 9 threads: the ground on one worker, the objects dealt over the other eight by `dealCells`, biggest first, each to the worker with the least R³ so far): **1.1 s at D = 10, 3.8 s at D = 11, 14.6 s at D = 12**. At D = 12 the ground, alone on its worker, is the long pole; the scatter's is the same.

One object (`node experiments/math-sketch.mjs --print`): at R = 128 most take 15–150 ms; the triply periodic sheets ~200 ms (one f a voxel of a 130³ grid); the Mandelbulb 0.8 s (ten iterations of a power-8 map, inside a ball that skips half the box). Under 30 ms each at R = 64.

## 5. Colour

The ground is the hills' own colour. Inside an object's box above the ground, the colour is the gamut of the point's place in the **object's own frame**, turned with it, and lifted as the kit's is (40 + 215·t a channel, so no corner is black). The panel's colour control is `repeat`:

- **1, one gamut over each object's cube**: red along its x, green up, blue along its z.
- **2, a gamut per unit cube** (the default): the kit's cyclic gamut, a sawtooth, with the object's cube as the frame. The object's frame is (−1, 1)³, so this is one gamut per unit cube of it, eight to the object, which is how I read "gamut repeats over the unit cube of the object".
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
- **18 mutants** of math-core.js's text, each caught by the quick suite.

In the browser: `streamSelftest` builds `math:1` at D = 9 in the workers and holds it to Node's pin (2,444,105 voxels, 15,945 nodes), with every frame held to the streamer's invariants; then it recolours from the panel, which must reuse the build (same root, same store). `fileSelftest` writes it to a file and opens it back to the same frame, raster and ray. `toolSelftest` makes it real at `B` and drops a sphere into it and undoes it.

## 8. Questions

1. **More shapes?** The catalogue is easy to extend: a solid is one `inside`, a surface one `at(u, v)`, a curve a polyline. Candidates I left out: Costa's surface (no closed form), Kummer's quartic, the Clebsch cubic, a quaternion Julia set, the oloid, a Calabi–Yau cross-section, Alexander's horned sphere, Apollonian gaskets. Any you want first?

[BPT: those all sound great, I don't know some of them but more sounds great ]

2. **Only yaw.** Objects turn about y (any angle) and stand in their textbook pose. A tilt would show more sides of the flat ones (the Möbius strip, Enneper) but some would lie oddly on the hills. Leave as is?

[BPT: textbook pose is good for now ]

3. **Size.** Uniform in 32 to 128. Should the big ones be rarer, or should the size follow the shape (the knots read best large, the Platonic solids fine small)?

[BPT: size should follow shape ]

4. **Colour.** The gamut shows each object's frame and its turn. Some objects have a natural colour of their own: the parameters (u, v) of a surface, the arc length along a knot, the iteration count of the Mandelbulb, the level of a fractal. A third colour mode, "the object's own field"?

[BPT: let's keep the gamut for now and let me think for a bit on this one ]

5. **D = 12 is long** (14.6 s in the page), and the hills' ground on one worker is most of it, as it is for the scatter. Building the ground in column parts (as the caves do) would spread it. Worth doing for both?

[BPT: sounds with doing ]

6. **The universe.** `mathGround` (the scatter's datum rule on the same hills) is there, so the math world could join the universe and the endless lattice as a tile kind. Want it there?

[BPT: yes part of the universe endless lattice please ]
