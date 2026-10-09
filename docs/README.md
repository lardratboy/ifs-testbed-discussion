# Notes on the radix-4 port

Step 1 of [ifsandwhats.md §11](../ifsandwhats.md): port the tower contact sheet from base 3 to radix 4 (two binary levels per testbed level), keep every axis working, and keep `classifyCPU` in lockstep with the shader.

The port is [sol-v4-tower-contact-sheet.html](../sol-v4-tower-contact-sheet.html). [sol-v3-tower-contact-sheet.html](../sol-v3-tower-contact-sheet.html) is byte-for-byte unchanged, because ifsandwhats.md cites its line numbers.

## Reading order

| File | What it's for |
|---|---|
| [radix4-port-plan.md](radix4-port-plan.md) | The approved plan, ticked off. Decisions, and where the work departed from the plan and why |
| [radix4-addressing.md](radix4-addressing.md) | The arithmetic: Morton digits, centres, 64-bit masks, the `4S − A·e` recursion and its tail bound, bricks, uniform packing, permalinks |
| [radix4-axes.md](radix4-axes.md) | Each contact-sheet axis, what changed and the numbers it now produces |
| [lockstep-verification.md](lockstep-verification.md) | How `classifyCPU` and the shader are proven to agree, and how the CPU side is proven *right*. Mutation results |
| [tracer-cell-carry.md](tracer-cell-carry.md) | The one real tracer bug found on the way (a v3 bug), how it was found, and why the planned fix wouldn't have worked |
| [measurements.md](measurements.md) | Every number quoted anywhere, with the command that produced it |
| [port-log.md](port-log.md) | What happened, in order, including my own mistakes the tests caught |
| [follow-ups.md](follow-ups.md) | Open threads and questions worth asking |
| [images/](images/) | v3 and v4 screenshots of every axis (`v3-axisN.png`, `v4-axisN.png`) |

Also: [../CLAUDE.md](../CLAUDE.md) (commands and rules for this folder) and [../test/smoke.md](../test/smoke.md) (a 3-minute manual check in a real browser).

## The short version

- **Radix 4, Morton digits.** Each level splits a cell into 4×4×4. A cell's digit is `8·octant(q>>1) + octant(q&1)`, so each byte of a 64-bit rule is one octree child mask ([radix4-addressing.md](radix4-addressing.md)).
- **All six axes carry over.** Shells become 8/24/24/8 (still 15 rows), and Td keeps its 8 rows. Polyhedra are unchanged, and the planes are exact. The graph systems keep their recipes but their λ changes (computed now, not hard-coded). Groups, seed scan, depth modes and g48 all work ([radix4-axes.md](radix4-axes.md)).
- **Lockstep is proven three ways** ([lockstep-verification.md](lockstep-verification.md)):
  - **CPU invariants** check that the CPU side is right: 12 tests, 1.6 s.
  - **The GPU classify probe** checks that the shader agrees with the CPU *exactly*: 315M cells, 0 mismatches.
  - **The GPU trace probe** checks that rays hit the right cells: 5.1M rays, 0 bad, 0 truncated.
  - Every planted bug was caught by at least one of them.
- **A tracer bug was fixed on the way.** v3 re-derived the ray's cell from a rounded point, so rays could stall until the step budget ran out. At radix 4 that would have truncated 34% of rays at L=7. The cell is now carried as an integer ([tracer-cell-carry.md](tracer-cell-carry.md)).

## Commands

```
npm test                 # CPU invariants under Node (1.6 s)
npm run test:browser     # headless Chrome: lockstep (~75 s) + UI (~15 s)
TESTBED_QUICK=1 npm run test:browser       # short settings matrix (~20 s)
npm run serve            # then http://localhost:8000/sol-v4-tower-contact-sheet.html
                         #  ?selftest      quick probe in your real GPU's browser
                         #  ?selftest=full the whole matrix (~1 min)
```
