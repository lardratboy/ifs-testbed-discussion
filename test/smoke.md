# Manual smoke check, v4 (~3 minutes)

Run `npm run serve`, open http://localhost:8000/sol-v4-tower-contact-sheet.html, then:

1. A 15 × 5 sheet of shell subsets appears and orbits. Columns are L=1..5, sides 4³ … 1024³, and L=1 says `bimo`.
2. `a` cycles the six axes: shells → Td (8 rows) → polyhedra (8) → graph-directed (6, λ in the labels) → symmetry groups (10) → seed scan (12). Compare with `docs/images/v4-axisN.png`.
3. Shells: press `t`. The HUD says `inert: g48 fixes every row`. On Td, `t` and `g` visibly change the rows.
4. `=` twice gives L=1..7, with a `16384³` column. It stays responsive, and **no black speckle** in the deep columns (v3 can show some at L=6–7; see `docs/tracer-cell-carry.md`). `-` back down to 1..5.
5. Click a cell: it isolates, the label shows side, k, dim and voxel count, and L=1 says `← bimoblock (4³ node)`. Wheel moves through it; `Esc` returns.
6. Hover a cell, right-click, *copy permalink*. Open the link: "imported rule stack". Its `?t=` starts with `r4.`.
7. Open `…v4…html?t=6.ak8r.ak8r.ak8r.ak8r.ak8r.ak8r` (a v3 link): a toast says it's a base-3 stack from v3, and the sheet shows normally.
8. `j` downloads a `.json` with `"radix": 4`. `o` with a rule cell hovered downloads an `.obj`. `b` downloads a `.glb` of the same cell, and `m` switches the HUD's glb form between *shared + normals* and *smallest*.
9. Open `…v4…html?selftest`. After ~20 s a toast says `selftest ok — 41,148,160 cells, 5,111,808 rays`. This is the one check that runs on **your** GPU rather than SwiftShader, so if it ever fails here and not in `npm run test:browser`, that's a driver difference worth reporting. `?selftest=full` takes ~1 min.
10. Console: `__selftest` holds the report. `await towerSelftest.explain(__selftest.trace.first[0])` explains a ray, if there is one.

Steps 6–8 are also covered by `test/browser/ui.test.js`, and step 9 by `test/browser/lockstep.test.js` (on software GL).
