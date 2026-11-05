# A seed for every seeded world (2026-11-04)

You asked whether the worlds in the stream viewer's long dropdown have a seed on a key or in the panel. None did. Four worlds took a seed, the number after the colon in the world id, but only a hand-edited URL could change it:

| world | seed before | now |
|---|---|---|
| shapes (sphere, terrain, gyroid, hills …) | none: the fields are fixed, and the terrain's noise is hard-wired (`hash3(i, j, 7)`) | no control (it hides) |
| testbed rows, the seed-scan axis included | sol-v4's seed 42, fixed (`TESTBED.seed`) | no control (it hides) |
| specimens on hills, `scatter:<seed>` | URL only; the dropdown always listed `scatter:1` | the panel and keys |
| specimen lattice, `lattice:<seed>` | URL only | the panel and keys |
| kit, `kit:<seed>` | URL only | the panel and keys |
| caves under mountains, `caves:<seed>` | URL only | the panel and keys |

## What it does

- **The panel** has a *seed* row under *depth*, shown for the four seeded worlds only: a number box, − and +, and *random*.
- **Keys:** `[` and `]` step the seed, `R` picks a random one. They leave modified presses alone, so cmd-R still just reloads.
- **A new seed is a new world id** (`kit:1` → `kit:2`), loaded through `loadWorld` like a choice from the dropdown. The world id, the dropdown, the seed box, the HUD (`seed 2` after the world's name) and the permalink all follow it.
- **The buttons and keys wait 250 ms** (`SEED_DEBOUNCE`) before building, and a seed asked for while one builds supersedes it. So stepping quickly through seeds builds only the one you stop on: two quick presses of `]` from seed 1 built seed 3 and nothing else.
- **The eye:** the kit, the lattice and the scatter keep it, so the new world appears around you. The caves reset it, because their start chamber moves with the seed, and keeping the eye would usually leave it in rock.
- **Seeds wrap within 1…65,535**, the range `kitDesc` and `latticeDesc` check (`wrapSeed`).

Every other knob is kept: the kit at seed 2 has the same libraries, ornaments, ground and colour frame (`?kit=` unchanged), and the lattice the same R, size, gap and turns.

## Checks

- **`stream.test.js`** now steps the self-test's D = 10 kit to seed 2 through the control's own function (`setSeed`) and holds it to Node's `buildKit(kitDesc({ D: 10, seed: 2 }))`: **2,690 nodes and 50,292,494 voxels**, against seed 1's 3,092 and 76,250,785. It also checks the world id, the dropdown, the seed box, that the control is shown, that the other knobs are unchanged, and the permalink.
- **By hand, headless:** `]` `]` then − on the scatter (D = 9), the lattice (R = 11) and the caves (D = 10), and `R` on the kit. Each landed on the seed asked for, with the HUD, URL, dropdown and box agreeing. The shapes hide the control. Seeds are repeatable: the lattice back at seed 1 is 3,184 nodes again.

## One thing seen on the way, not caused by this

Under headless Chrome with software GL, a **rebuild** of a worker-built world takes 3–4 s where its first build took 0.1–0.3 s. The lattice at R = 11, for example, first built in 152 ms, then in 3,298 and 4,054 ms when only its gap changed, and in 4,167 and 4,644 ms for seeds 2 and 1. The gap control is the old path, so the seed control didn't cause this. My guess here was contention. It was wrong. [kit-log.md](kit-log.md) §8 found the cause: once the world is drawing, a software-GL frame holds the main thread for 0.4–0.5 s, and starting a worker and delivering its messages both wait for the main thread. The chunk workers were idle. On a real GPU it shouldn't show.
