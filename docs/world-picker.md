# The world menu and the row picker (2026-11-12)

You asked, before the next step: "fix our world selector dropdown, it has way too many items. Perhaps we should put one entry for the IFS/symmetry groups and bring up a popup window that has all the items in a grid or a list."

## What it was

The stream viewer's world menu listed sol-v4's testbed rows one by one: **194 options** in six groups, ahead of everything else. To reach the kit or clay you scrolled past all of them.

| axis | rows | how they come |
| --- | ---: | --- |
| shell subsets | 60 | 15 names × 4 fill variants |
| Td tetrahedra | 32 | 8 × 4 |
| convex polyhedra | 8 | names only |
| graph systems | 6 | names only |
| symmetry groups | 40 | 10 × 4 |
| seed scan | 48 | 12 × 4 |

The variants are uniform, twist g48, alternate and cascade.

## What it is now

The menu has 16 entries or fewer: the 9 shapes, then **IFS testbed rows** with the row on screen (if it is one) and **all 194 rows…**, then the scatter, the lattice, the kit, the caves, clay, and the shelf.

**all 194 rows…** opens a panel over the view:

![the picker](images/world-picker.png)

- **A filter** at the top, focused when it opens. It matches the axis, the name and the variant, every word anywhere, so `td casc` finds the Td tetrahedra's cascades (and the symmetry groups' `Td:tetra-24 cascade`). **Enter** takes the first row shown.
- **A chip an axis** under it, with its count, to jump to its section. A filter hides the chips of axes with nothing left.
- **A section an axis.** Where rows come in variants, a row's name is a line with a button for each variant under the variants' names. The polyhedra and the graph systems, which have none, are a grid of names.
- **The row on screen is lit** and scrolled to.
- **Esc**, the × or a click on the dimmed view closes it and changes nothing. While it's open the page's keys don't fly the camera.

![filtered](images/world-picker-filter.png)

On a phone the variants show as uni, twist, alt and casc, so a line of four fits without scrolling sideways (`world-picker-phone.png`).

Links are unchanged: `?world=row:146` opens a row as before. The selftests set `state.world` directly, and every other world is still an option, so nothing that picked a world through the menu moved.

## What's there

`stream-viewer.html` only:

- `catalogue()` puts the row on screen and the entry (`ROWS_ENTRY`, `'__rows'`) in the menu, not every row.
- The menu's change handler opens the picker for the entry and puts the menu back on the world on screen. Anything else goes to `pickWorld(id)`, which also refills the menu, since a row's option exists only while it's on screen.
- `buildRowPicker()` (once, from `ROWS`), `filterRows()`, `openRowPicker()`, `closeRowPicker()`, `bindRowPicker()`. The page's keydown handler gives the picker the keys first.

## What holds it

`test/browser/picker.test.js` (~10 s, plus 8 mutants, ~35 s). What the panel must show is worked out in the test from sol-v4's own core (`testbed-rows.js`'s `rowsOf`, sliced from the page as the viewer does), not read from the page:

- the menu holds the row on screen and the entry, and no other row;
- every row is a button once, in its axis's section; the row on screen is lit and the filter focused;
- a held W, with the focus on a button of the panel, doesn't move the eye;
- `td casc`, typed for real, keeps exactly the rows holding both words, in the rows' order, with their axes' chips. Enter takes the first, closes the panel and the menu shows it;
- a real click on an axis chip, then on a row, takes that row;
- Esc and a click around the panel close it, with the world unchanged; `zzzz` shows nothing and says so;
- off the rows, the menu holds no row.

Then **8 mutants of the page** (`PICKER_MUTANTS`, `mutant-picker-<k>.html`), each caught: every row back in the menu, the menu left on the entry, keys that fly under the picker, a filter that ignores the axis, Enter taking the last row, nothing lit, the filter not focused, and a click around the panel doing nothing.

`stream.test.js`, `file.test.js`, and scene.test.js's row run and toolSelftest pass as before.

## Not done

- No pictures of the rows in the picker. A thumbnail each would mean rendering 194 worlds; the names are sol-v4's own.
- The other groups stay in the menu: at 16 entries it's short enough.
