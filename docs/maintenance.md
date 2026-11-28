# Maintenance

*Written 2026-11-26, beside [open-questions.md](open-questions.md). This is upkeep nobody asked for: nothing here changes what the engine does. Each item says what's wrong, why it matters, what fixing it takes, and what I'd do. Most useful first.*

**The one that costs every session is CLAUDE.md.** It's 187 KB, about 47,000 tokens, and it's read in full at the start of every session before a line of code is. It grew one paragraph a feature, until it became a second design doc. The plan is to archive it as `docs/archive/CLAUDE.md.20261126` and rewrite it down to what a session needs before it starts: the rules, how to run things, and a line or two a file pointing into `docs/` (§1).

**The rest is smaller.** ifsandwhats.md §11, the old question table, no longer described the engine (§2, done). Three notes were stale or missing from the docs index (§3, done). One mutant survived the universe suite (§4, done). Three generated results predated the faster job (§5, done). There was no CI (§6, done: nightly). stream-core carried two message roads nobody used (§7, done). A few things have never been seen on a real screen (§8).

---

## 1. CLAUDE.md is a second design doc

**What's there.** 186,639 bytes in three parts:

| part | bytes | what fills it |
|---|---:|---|
| the file-by-file list | ~85,000 | every module's decisions, history and numbers; the stream viewer's entry alone is 12 KB |
| Commands | 74,351 | the `npm test` entry is 34 KB: every test file's oracles, mutant counts and timings |
| Rules | 25,989 | real rules, plus the pinned world counts with their history ("2,916,229 at 8, 17,596,293 at a crust of 64…"), 20 KB in the `-results.md` entry alone |
| Architecture notes | 702 | |

**Why it matters.** Everything in it is read before work starts, in every session, whether the session touches that file or not. Most of it is already in `docs/` (each feature's log and plan), so the cost buys repetition. And because each entry is written in the middle of a feature, entries carry history ("since 2026-11-10", "8 from commit 5730d19") that only matters to the doc it came from.

**What a session needs from it:**

1. **The rules that stop a silent mistake.** Lockstep pairs (`classify` / `classifyCPU`, the ray twins, the three copies of the path rule), Morton digit order, children-first ids, what keeps stream-core pure, the file format's rules, "a mutant's text must occur exactly once", `specimen-core.js` verbatim, sol-v3 frozen, docs not deployed. These stay, written short.
2. **How to run things.** `npm test`, `npm run test:browser`, `npm run serve`, the page variables (`STREAM_PAGE` and the rest), "run timing scripts on an idle machine", where the suites skip. These stay, without each test's oracle list.
3. **A map.** One or two lines a file: what it is, what it imports, and which doc holds its story. The story itself moves to (or is already in) that doc.
4. **Pinned numbers.** The worlds whose counts the tests pin (scatter, math, lattice, caves, kit, dungeon, city, clay) need one line each: "pinned in `stream.test.js`; regenerate from `buildX` if the layout changes". The history of each number goes.

**What it takes.** A careful rewrite, not a cut: every rule in the old file has to land somewhere, either in the new CLAUDE.md or in the doc that owns it. The way to be sure is to go through the old file entry by entry and say where each fact went. Anything only CLAUDE.md holds (some test details, a few traps) moves into the matching doc first.

**Target.** About 15–25 KB. That's a tenth of today's, and it's still a long CLAUDE.md.

**Done 2026-11-26.** CLAUDE.md is 25 KB: the rules, how to run things, and a line a file. The old file is [archive/CLAUDE.md.20261126](archive/CLAUDE.md.20261126). Its file-by-file list went word for word into [modules.md](modules.md), a section a file with that file's rules after it. Its Commands went into [testing.md](testing.md), with a new table of the pinned world counts. Every line of the old file is in one of the three, checked by script. The one exception is the opening line, which said ifsandwhats.md §11 tracks every open question and now points at [open-questions.md](open-questions.md). [archive/CLAUDE.md.20261126-where.md](archive/CLAUDE.md.20261126-where.md) lists where each entry went.

## 2. The question table in ifsandwhats.md §11 is stale

It was the place every open question lived, and CLAUDE.md still says so. Four rows now say the opposite of what's built:

- **Q1 and Q15** say "WebGPU core, WebGL2 fallback". Everything is WebGL2, and [webgpuquest.md](webgpuquest.md) says WebGPU would buy chunk generation on the GPU and little else.
- **Q4** says "start static". Editing is built: blocks, drops, one log, undo.
- **Q7** was waiting on [realtimecsg.md](realtimecsg.md) §9 Q7, which asked whether editing answers it. It does.
- **Q9** says the path is "chosen per chunk, by density". The viewer has drawn raster only since 2026-11-09.

**What I'd do:** update those rows in place, mark the table "as of 2026-11-26", and point it at [open-questions.md](open-questions.md) as the place open questions are kept from now on. The doc's line numbers into sol-v3 aren't affected.

**Done 2026-11-26.** §11 is marked "as of 2026-11-26", says open questions are kept in [open-questions.md](open-questions.md) and that a row changes only when its question closes, and Revision 15 at the top of [ifsandwhats.md](ifsandwhats.md) records the change. Q1, Q4 and Q9 close with what they used to say (Q9's measurements stay in Revisions 9–14), so §9.5 and §10.1, which the old rows cited, still have their context. The five rows above now say what's built: Q1 and Q15 *WebGL2, as built*, Q4 *editable, built*, Q9 *raster only, by default*. Q7 came out less settled than this section said: realtimecsg §9 Q7 was never answered, and the half-space tool was dropped from the edit plan, so the row reads *source: built; modifier: measured, not built*, and the tool is a new question in open-questions.md §5. Three more rows had drifted and were brought along: Q3 (meshes, scans and VDB are converted now), Q6 (*shadow* has been the default since 2026-11-10) and Q11 (no page loads three.js). Q2, Q8, Q13 and Q14 stand as they were: their open parts are already in open-questions.md. The line numbers into sol-v3 are untouched.

## 3. Stale or unindexed notes

- [follow-ups.md](archive/follow-ups.md) is from the radix-4 port. Its "commit" item was done in October, and the real-GPU selftest it asks for now runs headless on the GPU.
- [hereandnow.md](archive/hereandnow.md) is a catch-up from 2026-11-01 and says it won't be kept up to date.
- Neither of them, nor [webgpuquest.md](webgpuquest.md), is linked from [README.md](README.md). Every other note is.

**What I'd do:** move follow-ups.md and hereandnow.md to `docs/archive/` with a line at the top of each saying they're historical, and link all three from README.md. The open items in follow-ups.md (the 112 Td pairs, the v3 backport) are in open-questions.md §7 already.

**Done 2026-11-26.** Both notes are in [archive/](archive/), each with a line at the top saying it's historical and where its live parts went: follow-ups.md's items 3 and 4 are marked done, and items 1–2 point at [open-questions.md](open-questions.md) §7. hereandnow.md's links were rewritten for its new folder, and nothing else in it changed. One correction to the list above: follow-ups.md *was* linked from [README.md](README.md), in step 1's reading table, so only hereandnow.md and webgpuquest.md were missing. README.md now has a "kept as written" line under the open questions for the archive, an entry for webgpuquest.md before Compute DAGs (which ran the spike it asked for), and the reading table points at the archived follow-ups.md. Five links into follow-ups.md moved with it: README.md, open-questions.md §7, radix4-axes.md, radix4-port-plan.md, and the Td axis comment in sol-v4-tower-contact-sheet.html (a comment only, same line count).

## 4. A mutant that survives

The universe suite's mutant "actors: the twin of fliers" passes on main, so that part of `universeSelftest` can't tell the wiring from a broken copy of it. Found while running the browser suite for the drops in steps ([scene-log.md](scene-log.md) §6.6) and left alone, since it wasn't that change's.

**What it takes:** read what the mutant changes and what the check compares. Either the check is too weak (strengthen it, so the mutant fails), or the mutant makes no observable difference (replace it with one that does). Then run `universe.test.js`.

**Done 2026-11-27: the check was too weak.** The mutant sets every slot of a new population to kind 0 (fliers) in `makePopulation`. The selftest's actor part asks for a mixed crowd of 60, so the mutant does change what's drawn, but each check missed it. The page is held to a twin made by the same `makePopulation`, so the twin had the same wrong kinds and the bytes agreed. Fliers stay out of rock, stay alive and cross between instances at least as well as a mix does. And `byKind` was reported but never checked. The selftest now writes the mix's rule out on its own terms: slot *i* of a mixed crowd is kind *i* mod 3. The mutant fails with "40 of 60 slots aren't the mix's kind", and all 25 universe mutants and 11 endless ones are caught (the file takes 7.5 min). `streamSelftest`'s kinds test was already safe: `stream.test.js` holds its `byKind` to fixed counts.

**The trap, for other selftests:** a twin built by the page's own function checks the code that runs after it, never the function itself. Anything that function decides needs a check written separately.

## 5. Results older than the code they describe

| file | last written | since then |
|---|---|---|
| [stream-results.md](stream-results.md) | 2026-11-03 | `fastChunk` (4–12× the job, 11-07), three faces a cube, the 2-deep crust |
| [ray-results.md](ray-results.md) | 2026-11-03 | the same |
| [scatter-results.md](scatter-results.md) | 2026-11-03 | the 2-deep crust (11-20) changed the scatter's voxels from 17.6M to 1.3M |

Docs that quote these job times are quoting the old job. **What it takes:** an idle machine and about ten minutes (`node experiments/stream.mjs` ~5 min, `rays.mjs` ~80 s, `scatter.mjs` ~2 min), then a reread of the findings docs that quote them. Your call on timing, since they need the machine to yourself.

**Done 2026-11-27.** All three were re-run back to back on your M2 Max with the machine as idle as it gets (load about 1): `stream.mjs` 275 s, `rays.mjs` 111 s, `scatter.mjs` 48 s. All three use `createJobRunner`, so they timed `fastChunk`. The readings went into each findings doc as a dated "Re-run" section at the top, with the old reading kept as written: [stream-findings.md](stream-findings.md), [ray-findings.md](ray-findings.md), [scatter-findings.md](scatter-findings.md), and a note on [webgpuquest.md](webgpuquest.md)'s job-cost row. What moved:

- **Record jobs are 4–10× faster** (median 0.1–1.6 ms, 9 ms on the dense graph row), and flights fall back far less: the sphere at 16 chunks/s keeps 0.01 of its leaves coarse (it was 0.59), and the graph row settles in 1.4–2.4 s (it was 7.5–8.6). Views at rest are unchanged to the digit, since the bytes are the same.
- **Page jobs didn't speed up.** They still run `expandChunk` for their cells, so a traced chunk now costs up to 6× a rasterized one to build. Nothing changes while the viewer is raster only; it's in [open-questions.md](open-questions.md) §4 for if the ray path comes back.
- **The scatter's crust took away the stencil's showcase.** The default view is 208 chunks, not 607, and the rule by occupancy traces 1, not 134. The ground has 20% more nodes than the deep slab had (a crust has two surfaces), though its voxels fell from 28.1 billion to 77 million.

Docs that quote the old numbers as part of a dated experiment (stencil-pass.md, path-occupancy.md, ray-depth-findings.md, computedags.md) are left as they were: they say what was measured then.

## 6. No CI

Nothing runs the tests when a PR opens; every check so far was run by hand here.

- **The Node suite** could run on GitHub Actions. It skips its block-showroom parts when the sibling is missing, and needs nothing else. Its listed times add up to roughly half an hour (stream-core ~5 min, actor-core ~4, vdb ~4, job-core and math-core ~2.5 each, city ~2, and the rest), so a run on each PR or a nightly run, rather than on every push.
- **The browser suite** needs your GPU and stays local.

**What it takes:** one workflow file. It would also show when a test has started to depend on something only this machine has.

**Done 2026-11-27, nightly.** [.github/workflows/nightly.yml](../.github/workflows/nightly.yml) runs `npm test` at 08:23 UTC on GitHub's Ubuntu runner, Node 22, and skips the suite (one billed minute) when main hasn't moved in 26 hours. *Run workflow* on the Actions tab runs it at once. A failed run emails you. The first green run took **48 minutes** (435 tests: 426 pass, 9 skip for block-showroom, 0 fail) on 2 cores and 7.9 GB, so a month with a commit every day is about 1,450 minutes, inside the private-repo allowance of GitHub's free plan (2,000).

**It found something on its first two runs.** Both were cancelled after about 32 minutes with only "The operation was canceled". A memory trace showed `ply-core.test.js` jumping from 250 MB to 6.3 GB in 20 seconds. The cause was in the test, not the code: when a mutant made an `assert.deepEqual` of two long arrays fail (the skin's 23,816 colour words, under "a blur, not the nearest ring"), Node 22 diffed them to write the message, holding 10 GB of buffers for 12 s to make 364,000 characters. On the Mac those pages were mostly never touched, so RSS read 2.7 GB and nobody noticed; on the runner it was out of memory. ply-core's tests now compare long lists with `sameList`, which reports the first difference: the file's peak is 0.4 GB and it runs in 33 s, not 52. The trap is in CLAUDE.md's test rules. The suite's peak is now 5.6 GB, in stream-core (4.8 GB alone), which leaves the runner 2.3 GB; the workflow prints a memory line a minute, so if a run is ever cancelled again the last line names the file.

## 7. Two message roads nobody uses

stream-core's tail still has its old `edits` road (block ops) and `scene` road (drops) beside the one log's `ops`. The page has used only `ops` since onelog step 3. The old roads live on in their tests and in mutants (`ROAD_MUTANTS`), and the old logs (`createEditLog`, `createSceneLog`) as oracles for the one log.

**What I'd do:** keep the old logs: they're independent oracles, and `one-log.test.js` holds the one log to them op for op. Take the two stream-core roads out, with their tests and mutants. That removes code with no user, and a rule in CLAUDE.md ("a world follows one road") becomes true by construction.

**Done 2026-11-27.** stream-core's runner takes only the tail's `ops`, and `createTailer` only `oneLog`: the `edits` and `scene` roads, their refusals of each other, and two imports (edit-core's block table, scene-core's scene table) are gone. stream-core.js lost 54 lines and gained 31, mostly comments saying what went and why. A tailer handed `log` or `scene` now throws, because its tails would carry no ops and the colours would quietly never change. The old logs stay as one-log.test.js's oracles, as planned.

The tests went less simply than "with their tests and mutants". Most tests on the old roads weren't testing the road: they were the edit tests (stamps, flips, the dense twin, clay at D = 20) and the drop tests (a drop into rock, flights against a scene baked from scratch), and they rode the old logs only because those came first. They run on the one log now, which with one kind alone is each old log op for op. Where they need a colour of their own, `blockField` builds editedField over a block table from the log's words, so the oracle still shares nothing with the runner's follower. What went is what tested the roads themselves: the scene road's fed-runner test, "blocks or drops, not both", the block-and-one-log refusals, and the scene road's 6 mutants. One of those mutants (a child's field built at the parent's depth) was the only check on code both roads share, so it moved into `ONE_ROAD_MUTANTS` along with a new one for the throw: 9 there, all caught. stream-core.test.js has 62 tests, down from 65, all passing. The three experiments on the old logs (edit-stream.mjs, placement-sketch.mjs, scene-try.mjs) use the one log and run as before. A tail a click is 0.85 KB, not 0.84, because an op is 8 words, not 5. edit-stream.mjs's NaN cells in the D = 20 rows' job times were on main already.

## 8. Never seen on a real screen

- The [lod](lod-explainer.md) explainer was only checked headless. A look on your Mac would tell whether it works as a page. (The [colour-field](colorfields-explainer.md) explainer has been looked at: you swept its sections in Safari on 2026-11-28, after its refresh, and they seemed good at a glance.)
- The gamepad's look rates are guesses until a real pad tries them ([gamepad.md](gamepad.md)).
- `?actors=1000` has never run on your GPU (actors draw one call each; [actors-log.md](actors-log.md)).
