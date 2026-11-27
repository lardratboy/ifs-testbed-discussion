# Follow-ups and questions worth asking

*Historical, archived 2026-11-26 ([maintenance.md](../maintenance.md) §3). Written at the end of the radix-4 port (October 2026) and kept as it was then. Item 3 (commit) was done that month, and item 4 (the real-GPU selftest) now runs headless on the GPU (`npm run test:browser`). Items 1–2, the v3 backport and the other 112 Td pairs, are still open and are kept in [open-questions.md](../open-questions.md) §7.*

Open threads from the port, roughly in the order I'd raise them.

## Decisions for you

1. **Backport the tracer fix to v3?** v3 still truncates rays at L=6–7 (8,681 in the probe's 5.1M rays), visible as scattered black pixels. The fix is v4's `traceTower` loop, which is radix-agnostic. Doing it would change v3's line numbers below `traceTower` (around line 252 on), and ifsandwhats.md cites lines 112–142, 164, 265–345 and 312–332. Options:
   - leave v3 as the historical record (the current state);
   - backport and update those citations;
   - add the fix without moving lines (awkward).
2. **The other 112 Td pairs.** The axis shows 8 of 120. A second Td axis (or a toggle) could show the splits of the core, face and edge shells. It would be the first place the Sierpinski tetrahedron (`0069690069000069`) appears as a row. Which subset is worth a row each?
3. **Commit.** Everything new is untracked: `sol-v4-tower-contact-sheet.html`, `test/`, `docs/`, `package.json`, `CLAUDE.md`. Nothing has been committed. block-showroom works on a branch; say if you want the same here.

## Measurements still worth taking

4. **Real-GPU run of `?selftest=full`.** All numbers so far are SwiftShader. An integer-path driver bug would only show on real hardware, and the trace graze counts may differ.
5. **Real-GPU frame rate**, v3 against v4 at matched sides (v3 L=6 = 729, v4 L=5 = 1024). The headless numbers cap at 60.
6. **Default quality.** At 384 steps, 6 of 5.1M probed rays truncate (polyhedra 4, Td 2). It's probably fine; the probe can say exactly which rows if you want the budget tuned.

## Toward step 2 (the hash-cons experiment)

7. **The Morton byte property is ready to use.** Byte k of a rule is octant k's octree mask, so splitting radix-4 content into octree nodes for hash-consing needs no re-indexing. `stackMask(st, l)` gives one level's two words, and `(word >> 8k) & 0xff` gives an octree node.
8. **Bricks are row-major** (`x + 16y + 256z`). If step 2 measures 8³ bricks, those are a single level pair *within* a 16³: a sub-brick. Decide whether the engine's brick should be Morton too. Only `brickIndex` and `classifyBricks` would change.
9. **`classifyCPU` as the engine oracle.** It now runs under Node through `load-core.js`, so a DAG point query can be compared with it directly (ifsandwhats.md §8.5 step 1: "its oracle test: a DAG point query must equal `classifyCPU`").

## Smaller things noticed

10. The L=1 column is coarser than base 3's (no centre cell). The L=1 octahedron is a single 2³ block, which is correct but surprising.
11. Polyhedron HUD counts stop at L=4 (`-` beyond). An O(S) closed form per column pair would allow L=5+, but nobody may care.
12. `classify`/`classifyCPU` still use `/ 4^k` and `% 4`, not shifts. Integer division by a power of two is exact, so this is clarity over speed. The engine should use shifts and `firstLeadingBit` (ifsandwhats.md §10.1).
13. The trace probe's float32 grazes rise with L (66 at L=2, 658 at L=7 in 1.28M rays each). That's the float cliff ifsandwhats.md §3 describes, and region-local integer coordinates are the engine's answer.
