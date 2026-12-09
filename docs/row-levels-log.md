# The testbed rows' colour at every level: log

*2026-12-08, on `feature/row-levels`. You asked whether the grammar's "gamut per level" could colour sol-v4's 194 rows. Zooming into a row is one colour, and it might make zooming more interesting there too. You said to build step 1: the levels look for the rows in the stream viewer, opt-in. sol-v4's shader is step 2, not built.*

**What changed a decision: the rows needed a different term from the grammar's, and the first build cost too much.** The grammar's levels colour gives each axis its own channel, R from the point's place along x, G along y and B along z. A dense row's flat faces showed that as a plaid of stripes, because every term depended on one coordinate (row 100, 80% full, §2). On the grammar it never shows, because its worlds are porous and its copies turn. So each channel now takes the point's place along a diagonal, (5, 3, 2) as the old gradient runs, and the diagonal turns at every radix-4 level. Each copy then reads as a tile with its own sloped ramp. The first build also made chunk jobs on a row about 2.5× as long as the gradient did (§3). With a multiply in place of a divide, and each level's weights in a table made once a field, the arithmetic and the colours are the same, at 0.16–0.17 µs a sample against the gradient's 0.14. A row's chunk jobs now take 5–14% longer than in the gradient.

**What's built.** `colours.js` has `rowLevels(D)`, chosen by `{ kind: 'row', D, look: 'levels' }`. The default look leaves `look` out, so a gradient row's descriptor, words and file print are what they were, and three samples are pinned to main's values. A row is a radix-4 automaton with no turns, so its copies at level k are the aligned 4^k blocks. The point's own digits name them, and there is no search; the grammar's takes 3–10 µs a sample. The fade and the gamut are the grammar's, from the same `LEVELS`: from 2^4 to 2^12 cells of the sample's level, amplitude 0.5. The stream viewer has a row panel, `#rowCtl`, with the gradient or the levels look. It's `?rowcolour=levels` in a link, kept from row to row, and a change rebuilds the world with the eye kept. Zoomed in to a box of side 2^10, the gradient's spread of colour is 8–15, almost one hue. The levels look's is 40–107 at every zoom. The pop when a cell changes lod has a mean of 21–47, about the grammar's 30–36. Your answers to the three questions in §5 (2026-12-08): keep it opt-in, no sol-v4 shader yet, accept the pop. Nothing more is built.

## 1. What a row's copies are

A testbed row is `automatonOf`'s automaton (testbed-rows.js). At each radix-4 level it keeps or drops each of a cell's 64 children, by a rule stack, a graph's state or planes. Nothing in it turns. So every copy of the rule at level k is an aligned block of side 4^k, whatever kind the row is. The copies a point is in are the blocks its base-4 digits name, so a field of position alone colours every row the same way, with nothing to look up.

The binary levels between them (blocks of side 2^(2k+1)) aren't copies of anything: they're the first half of a radix-4 level (`fromRadix4`'s `d = 8·k + j`). So only even n adds a term. D is 2L and so even; an odd D throws.

A term for the block of side 2^n is the point's place in it, centred (−½ to ½ an axis), along a direction, times the fade min(1, (n − level − 4)/8). It is nothing for a block 2^4 cells of the sample's level across, and the whole term from 2^12. Each channel is LIFT + SPAN·tri(PHASE + A·Σ), the grammar's triangle-wave gamut.

## 2. An axis or a direction

The first build was the grammar's terms exactly, channel c from axis c. `experiments/row-levels.mjs` draws a row from above, as `experiments/grammar-colour.mjs` draws a grammar (its `panel`, imported). On row 146 (0.13% full) that looked like the grammar, but on row 100 (80% full) a zoom is one flat face, where a sum of single-axis sawtooths is a plaid. The grammar never shows it, because its faces are lace and its copies turn, which mixes the axes between levels.

Each channel now takes the place along a unit direction, (5, 3, 2)/√38 and its two turns, (2, 5, 3) and (3, 2, 5). Channel c takes turn (c + k) % 3 at level k. It's a unit vector, so a term is an axis term's size and A means what it means in the grammar. Prototyped side by side on rows 100 and 146:

| row 100, zooms 2^16 … 2^10: spread / pop / grain | 2^16 | 2^14 | 2^12 | 2^10 |
|---|---:|---:|---:|---:|
| an axis a channel (first build) | 59 / 44 / 6 | 69 / 28 / 5 | 56 / 55 / 6 | 77 / 25 / 6 |
| a diagonal, the same at every level (prototype) | 70 / 51 / 7 | 80 / 28 / 8 | 74 / 55 / 8 | 97 / 36 / 8 |
| a diagonal turned every level (prototype) | 66 / 44 / 7 | 87 / 27 / 8 | 78 / 56 / 8 | 95 / 33 / 8 |

The prototype's diagonal was the weights over their sum, times 2, a little larger than a unit vector, so its spreads run high. The numbers barely separate the three; the pictures do. With a diagonal, the plaid becomes tiles with sloped ramps. Turning it every level makes neighbouring scales differ in hue, as the grammar's symbol turn does. The unit-length version built has the spreads in §4.

## 3. The cost, and the speed-up

The first build divided by 2^n and branched on the turn for each term. It took 0.45–0.52 µs a sample (a million voxel centres at D = 16), against the gradient's 0.14. A chunk job asks for up to 8 samples a record (`cellAttr`'s walk at meanDepth 1), so its colour took 2.1–2.9 µs a record against 0.83–0.92. That made a job 2.4–3.2× the gradient's. The field now multiplies by 2^−n (exact, as the divide was) and reads each level's nine weights from a table made once a field. The products are the same, so the colours are the same bit for bit, and the oracle and the pictures didn't move. `fastChunk` with the viewer's *shadow* rule over 160 chunks at lods 0–6, best of two, idle machine:

| row | records | job ms: no colour, gradient, first build, now | colour µs a record: gradient, first, now |
|---|---:|---|---|
| 146, #42.0 uniform, 0.13% full | 426,076 | 27, 387, 1,004, 427 | 0.84, 2.29, 0.94 |
| 142, Oh:octa-48 uniform, 0.04% | 145,968 | 10, 131, 317, 137 | 0.83, 2.10, 0.87 |
| 100, ·FEV/OFEV, 80% | 5,199,792 | 1,628, 6,437, 16,743, 7,082 | 0.92, 2.91, 1.05 |
| 61, OFET twist g48, 60% | 15,819,793 | 1,415, 14,542, 46,117, 16,594 | 0.83, 2.83, 0.96 |

A row's job is mostly colour either way: `cellAttr`'s walk, not the field, is most of the gradient's 0.83 µs. In the page, row 146 at L = 7 came to rest in the levels look 572 ms after the switch (streamSelftest, Apple GPU). The sketch's own µs column is on a few thousand points and noisy; the table above is the one to read.

## 4. What it looks like

`node experiments/row-levels.mjs` (~27 s). Each picture is the gradient (top) and the levels look (bottom), boxes of side 2^16, 2^14, 2^12, 2^10 and 2^8 round a solid voxel, from above. Spread / pop mean, 99th percentile (RGB distance, 0–255 an axis):

| row | look | 2^16 | 2^14 | 2^12 | 2^10 | 2^8 |
|---|---|---:|---:|---:|---:|---:|
| 146 | gradient | 99.7 / 6.7, 21.1 | 28.4 / 4.2, 11.3 | 8.7 / 3.7, 9.7 | 10.8 / 0.0, 0.0 | 10.6 |
| | levels | 71.4 / 26.9, 67.3 | 74.8 / 25.7, 65.2 | 62.2 / 40.8, 84.1 | 107.2 / 35.2, 86.0 | 59.5 |
| 142 | gradient | 76.6 / 6.8, 21.5 | 24.8 / 5.9, 17.6 | 9.0 / 5.0, 14.6 | 15.4 / 0.0, 0.0 | 15.0 |
| | levels | 55.4 / 23.5, 54.8 | 60.5 / 20.6, 60.4 | 51.8 / 26.7, 59.1 | 46.7 / 22.1, 61.4 | 39.7 |
| 100 | gradient | 88.3 / 6.8, 20.6 | 21.4 / 5.3, 15.5 | 7.6 / 4.2, 12.1 | 13.2 / 0.0, 0.0 | 13.2 |
| | levels | 56.7 / 36.4, 82.2 | 74.8 / 22.7, 62.0 | 62.1 / 46.6, 88.8 | 82.7 / 27.1, 67.6 | 53.8 |
| 61 | gradient | 85.8 / 6.8, 20.9 | 21.4 / 5.3, 15.5 | 7.6 / 4.3, 12.2 | 13.1 / 0.0, 0.0 | 13.0 |
| | levels | 58.6 / 34.3, 77.0 | 74.6 / 22.5, 60.4 | 59.6 / 44.5, 81.6 | 84.2 / 27.3, 68.6 | 66.7 |

![row 146](images/row-levels-146.png)
![row 142](images/row-levels-142.png)
![row 100](images/row-levels-100.png)
![row 61](images/row-levels-61.png)

- **The gradient is one hue zoomed in.** Its spread falls from 77–100 over the whole world to 8–15 inside a box of 2^12 or less, and the 4³ jitter is most of what's left. The pictures show the blue-violet the dense rows go to. I didn't find a grey in the stream viewer's rows; sol-v4's own colour (`colorize`, the hit position as RGB) is mid-grey at the cube's centre, which may be the grey you meant.
- **The levels look keeps 40–107 at every zoom**, like the grammar's.
- **The pop is the price, about the grammar's.** A cell against its children one lod finer moves by a mean of 21–47 (frame10's 30–36 in grammar-findings §13.5), up to 89 at the 99th percentile. It's highest at the 2^12 zoom on the dense rows (45–47), where whole faces change lod at once. Judged by flying, as the grammar's was.
- **The grain** (a cell against its neighbour) is 5.5–10 for the levels look, the gradient's 5–18: no speckle.

## 5. Questions

**Answered 2026-12-08** ("go with your recommendations on R1, R2 and R3"): R1 (a), the rows open in the gradient and levels stays opt-in; R2 (b), sol-v4's shader not yet; R3 (a), the pop is accepted. Nothing to build.

- **R1. Which look do the rows open in?**
  - (a) The gradient, with levels opt-in, as built and as the grammar does.
  - (b) Levels by default.
  I recommend (a) until you've flown it. If you like it, (b) is the page's default and the selftest's expectations, a small change.

[BPT: (a) keep it opt-in for now ]

- **R2. sol-v4 (step 2)?** There the colour is a fragment shader, `colorize(W)`. The same sum over L levels fits in GLSL, with the fade taken from the pixel's footprint since sol-v4 has no lods. Nothing in it has a CPU twin.
  - (a) Build it, opt-in (a key, as the testbed's other modes are).
  - (b) Not yet.
  I recommend (b) until R1 is answered: if the look doesn't earn the default in the viewer, it won't in the testbed either.

[BPT: (b) not yet ]

- **R3. The pop on dense rows.** It's the grammar's size, but a dense row's flat face shows it over a large area.
  - (a) Accept it.
  - (b) Lengthen the ramp for rows, 2^4 to 2^14, so each copy arrives over ten levels instead of eight and the pop falls (measured first).

  I recommend (a), judged in flight.

[BPT: (a) yup, accept it ]

## 6. Tests

`test/row-colour.test.js` (~3 s): an oracle of its own (doubled integers, BigInt remainders, the turns written out) at D = 4–40 and every sample level, the pins, the refusals, a file round trip ('same'; 'changed' to a reader that ignores the look), the spread zoomed in on row 100, and 15 mutants. `test/browser/stream.test.js`: streamSelftest's step 14 (the panel, the descriptor, the link, the eye kept, the look kept across rows, and back). Details in testing.md.
