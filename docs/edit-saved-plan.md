# Editing a saved world: the discussion

**Built 2026-11-27** ([edit-saved-log.md](edit-saved-log.md), pictures and a new question there). **Answered 2026-11-27 (§9):** (a) every file that can be edited gets both tools; build A and look at lod 2–3; insides keep the fallback mean; the gate opens for every baked file, imported assets included; `editedField` stays for the explainer, and CLAUDE.md's note moves to `sceneField`. Q1 widens your onelog-plan Q1 answer: files now take blocks.

*2026-11-27. Your answer to [open-questions.md](open-questions.md) §1 Q6: "I would like to be able to edit worlds that have already been edited and saved." What it takes for a baked world to take blocks and drops, read from the code as it stands at 6c01f87. Nothing is built yet: this doc has options and questions.*

**There is less in the way than the notes say, and the one real obstacle is the chunk cache, not the colour field.** CLAUDE.md names two blockers, `sceneField` refusing a parent with `mean` and `editedField` dropping it. `editedField` hasn't been on the engine's path since the one road (2026-11-27). The job runner, the page's eyedropper and the flatten all colour edits through `createOneTable`, which is `sceneField` with the block table, and only colorfields-explainer.html still imports `editedField`. So the work is one function's worth of colour. Why `sceneField` refuses a baked parent is the thing to get right: a field with `mean` is asked for its mean at every lod, and a field without one is sampled at points. At the first op the runner swaps the base for the scene field. Every chunk the op didn't paint keeps its cached bytes, which were made through `mean`, while every chunk built after that would be made by sampling points, and a baked field sampled at a point reads one voxel (often an inside voxel, which has no word). So coarse chunks would come out one way if they were cached before the first edit and another way if they were built after it.

**The fix is a `mean` on the scene field whenever its base has one**, under one rule the tests can hold: for every cell that no op touches, at every lod, the edited field's mean is the base's mean, `===`. Option A below (the owner rule at the cell, with the base's mean underneath) keeps that rule and does it in about 30 lines of scene-core. Named worlds don't change, because their scene field still has no `mean`. On the page, `fileWhyNot` stops refusing baked files. A baked file then takes drops at once. Blocks are a separate decision: files take the world tool only, by your onelog-plan Q1 answer ("only clay and flat ground get both"). A saved clay world is a file now, so it would take drops but not blocks unless you widen that answer (Q1 below). Two smaller things: digging into a saved world shows the baked field's fallback mean, as a carved knight does today (Q3), and a second save needs the flatten to write the words the job draws, not the field's rounded ones (§6).

## 1. What was asked

The save is road 2 (save-edits-log §1): a saved world is a plain baked file, with no undo across a save. You'd like such a file to be editable again: open it, place and break blocks, drop worlds into it, save again. Nothing about the file changes; this is about what the viewer will do with a baked world.

## 2. What stops it today

Three gates, in the order a click meets them.

**2.1 The page: `fileWhyNot`** ([stream-viewer.html](../stream-viewer.html), next to `tool`). When a file is installed, its `noEdit` is `fileWhyNot(file)`, and a baked file gets "a world with baked colour can't take worlds yet". That's only the messenger. Without it the file would be imported as a real store (it does import as itself: the flatten writes pruned keys that are unique and children-first) and get `newEdit(…, ['scene'])`. The next gate would then throw in every worker.

**2.2 The colour: `sceneField` refuses `base.mean`** ([scene-core.js](../scene-core.js), `sceneField`). This is the real one, and here's why it refuses:

- chunk-core's `cellAttr` takes one of two roads. If the field has `mean`, the word at every lod, lod 0 included, is `mean(lod, corner)`. A baked field's mean is exact: the cell's skin is one rank range, and its mean is a sum over that range. If the field has no `mean`, lod 0 samples the voxel's centre and a coarse cell is `meanUnder`, the count-weighted mean of its sub-cells one level down, each sampled at its centre.
- The scene field has no `mean`. Over a baked base it would therefore send every coarse cell down the point road, where `base(x, y, z, l)` ignores `l`, floors the point to one voxel and returns that voxel's word. If the voxel isn't in the skin it returns the fallback (the mean of the smallest enclosing cell that has skin). Either way that isn't the cell's mean.
- **The chunk cache makes this a correctness bug, not just a look.** stream-core keeps a chunk while its stamp matches and its `colourRev` is at least its paint's (`matches`). An op paints only its bounds. When the first op arrives, the runner swaps in `colour = one.field(base)`. Chunks outside the paint keep the bytes the base made, and any chunk built from then on (a lod switch, a chunk scrolling into view, a restarted worker) is made by the new road. Two chunks of one frame would average their colours by different rules, and "same stamp, same bytes" would fail.

So the refusal is right as things stand. Taking it away safely means giving the scene field a `mean` that agrees with the base wherever no op has reached (§3).

**2.3 `editedField` is off the engine's path.** CLAUDE.md says "`editedField` wraps a field without its `mean`… Make it keep `mean` before a baked world can be edited." That was true before the one road. Now the runner (`createJobRunner`'s `tail`), the page's eyedropper (`edit.colour`) and the flatten (`flattenThis`) all build `createOneTable(…).field(base)`, which is `sceneField(store, base, list, blocks)`. Blocks were folded into `sceneField` itself, under onelog-plan §3's rule of the latest op. A grep finds `editedField` only in edit-core.js and colorfields-explainer.html, which teaches it as the block wrapper. Nothing needs it to keep `mean`. The note should name `sceneField` instead (§7).

**2.4 The tools: files take the world tool only.** `newEdit(…, ['blocks', 'scene'])` is given to clay, the dungeon and the city. Every other world, files included, gets `['scene']`. That's your onelog-plan Q1 answer, widened since for the dungeon and the city. The block tool itself has nothing clay-specific in it: it's the `tools` list, and `toolSelftest` holds "a file of flat ground has worlds alone". So "a saved world takes blocks" is a decision for you, not code (Q1).

## 3. The rule the fix must keep

> **For every cell no op touches, at every lod, the edited field's mean is the base's, exactly.**

The rule comes from the cache. A chunk no op painted keeps the base's bytes, so any rebuild of it has to make those same bytes. It's also what makes undo work: with every op undone, `createOneTable` hands back the base itself (`places ? blocks : null`, and `sceneField`'s empty-list return), so the world draws its own bytes.

"Touches" has to mean what `sceneField` already tests, so that the paint covers it. A placement touches a cell when its placed shape has a solid voxel in the cell (bounds, then `boxHits`). A block touches a cell when it lies over the cell's centre (the table's `lookup`). An op's paint is its bounds, and a coarse chunk meeting those bounds is repainted, so a cell some op touches is always in a repainted chunk. Inside a repainted chunk the rule is free to choose, as long as the choice depends only on the stamp (stream-core §2c): it reads the base's immutable skin inside the chunk, the placements' immutable shapes inside the cell, and the block table at a point. Each of those reads only inside the chunk's box.

## 4. The options for the field

| | a coarse cell an op touches | cost | look at coarse lods |
|---|---|---|---|
| **A. The owner rule at the cell** | `sceneField`'s rule applied once to the whole cell: the latest placement solid in it gives the child's mean, otherwise a block over its centre gives the block's colour; with no owner, `base.mean` | one owner test per cell, the same tests `scene()` already runs; zero for a cell no placement is near | a cell straddling a drop's edge is all drop. A named child is sampled at the cell's centre, once |
| **A′. A, then one level down** | when a cell has an owner, the count-weighted mean of its 8 sub-cells, each by A at l − 1; with no owner, `base.mean` | 8 owner tests per owned cell, and `mean` needs the cell's node to weight the sub-cells, so cellAttr's `mean` call gains an argument (`id`) on the job's hot path | what a named parent does today (meanDepth 1): edges blend |
| **C. Exact** | the mean of the edited world's skin under the cell, the number a re-save would give | the edited skin and its words kept live: a `surfaceOf` and word sums after every op | right, and too dear; a re-save gives it anyway |
| **D. Rewrite the words** | edits go into the baked words themselves | a voxel added to the skin moves the rank of every word after it, so every worker would need a new array and every chunk past the edit would be stale | rejected |

Under A and A′ the base is untouched outside owned cells, so §3 holds by construction. At lod 0 A and A′ are the same, and both are exact: the owner's word, or the base's word for a skin voxel. Under A a baked child placed in a baked parent comes out exactly as it would drawn alone, because its mean can be written unrounded into `out`. That's better than `childColour`'s 8-bit rounding, which stays as it is for named parents.

**My recommendation: A.** It's the existing rule with `base.mean` where it used to call `base(x, y, z, l)`, it adds nothing to the job's hot path, and its test is a dense oracle of a rule already written down (log-core's header: "a block over the cell's centre, a drop solid anywhere in the cell, the later if both"). The difference from a named parent shows only at coarse lods, along a drop's edge. Build A, look at it at lod 2–3, and move to A′ only if the edges bother you. That's how the carved-knight inside was settled (onelog-plan Q2).

What A looks like in scene-core, as a sketch:

```js
// sceneField, after building `kids`: only when the base has a mean.
if (base.mean) scene.mean = (l, x, y, z, out) => {
  const h = 2 ** l / 2, cx = x + h, cy = y + h, cz = z + h;   // corner → centre
  const owner = ownerOf(cx, cy, cz, l);   // the loop scene() runs, factored out
  if (owner === BASE) return base.mean(l, x, y, z, out);
  if (owner === BLOCK) return unpack(block, out);
  return childMean(owner, l, out);        // childColour, writing floats
};
```

`scene()` itself, the point road, stays for lod-0 callers (the eyedropper, the flatten).

## 5. Breaking into a saved world: the insides

A saved world's words cover only its skin (save-edits-log §3: the voxels that can show, not every solid voxel as destroy/ saves). A break exposes voxels that were inside, which have no word. They take baked-core's fallback: the mean of the smallest enclosing cell that has skin, climbing at most 6 levels (so never out of the chunk), else the whole skin's mean. That's exactly what a carved baked child shows today, and you chose to keep it for the knight (onelog-plan Q2: "the mean is working let's go with it for now", and after the pictures, "I don't want to eat 6.8× as many words for something that doesn't bother me that much").

For saved worlds it may look better than it did for the knight, because what saves is mostly clay and ground, whose insides are near the skin's colour anyway. The other choices from Q2 still apply: one chosen colour, the nearest skin word baked into the file (a thicker skin, more words), or the nearest one looked up when drawn. **I'd keep the fallback** (Q3).

One thing changes when a block breaks the skin. The base's mean of a coarse cell is still the old skin's mean, so the broken voxels' words still count in it, until the world is saved again. That's only in painted chunks, and only at coarse lods.

## 6. Saving again

Edit, save, open, edit, save works with nothing new. `flattenThis` builds the base with `colourOf(W.colour, …)`, a baked field over the file's own store, and the one table over it, then flattens the edited root into a fresh store. The old skin is pruned away, and the new file has its own skin and words. Coarse lods start fresh from the new skin's means. There's no undo across any save, as you answered.

**One trap, which a test will hit.** The flatten samples `field(x + ½, y + ½, z + ½, 0)`, the point road, whose answer is rounded to 8 bits (`rgb8`). With A, the session's lod-0 word comes from `mean(0, …)`, unrounded, and is quantized once to 6 bits. For a skin voxel or a block the two agree, because both are integers. For a voxel in the fallback (an inside that a break exposed) they can differ by a 6-bit step: `to6(2.4)` is 1, `to6(round(2.4))` is 0. Today's `savedStep` would see it as "the session's frame byte for byte" failing. The fix belongs in the flatten: when the field has `mean`, take the word from `mean(0, …)`, quantize it as the job does, and store that 6-bit value widened back to 8 bits. That costs nothing, since the file holds six bits anyway (`FLAT_BITS`). The reopened world then draws exactly the session's lod 0 again.

## 7. What it would change

Small, by the counts above. In build order:

1. **scene-core.js, `sceneField`**: the `base.mean` refusal goes, the owner loop is factored out, and `scene.mean` is added under A. The header's "the scene field has no `mean`" paragraph is rewritten. Named parents aren't touched.
2. **flatten-core.js**: sample through `mean(0)` when the field has one (§6).
3. **stream-viewer.html**: `fileWhyNot`'s baked case goes, the colourless case stays, and so does `TWICE`. Files get `['blocks', 'scene']` if Q1 says so. The comments that say a saved world is a finished one go too (by `tool`, by `flattenThis`, `savedStep`).
4. **Notes**: CLAUDE.md's `editedField` sentence becomes one about `sceneField` ("a scene over a baked base keeps a `mean` that is the base's wherever no op touches"). Also edit-core's `editedField` comment, save-edits-log §5, open-questions Q6, and the stream-viewer and flatten-core entries in modules.md.

Not touched: stream-core (the runner already does `one.field(base)` for any base), log-core, chunk-core, baked-core, the file format, the workers.

## 8. What would hold it

Your rule that every check becomes a permanent test, with mutants.

- **`test/scene-field.test.js`**, a baked parent. (1) §3's rule, `===`: random baked worlds at D = 5–6 with random blocks and drops (baked and named children), and every cell at every lod that no op touches equals `base.mean`. (2) Lod 0 against a dense oracle of the owner rule. (3) Owned coarse cells against the same oracle written at the cell (A). Mutants: `scene.mean` left off, `base(x, y, z, l)` in place of `base.mean`, the owner test skipped in `mean`, and a child's mean rounded.
- **`test/stream-core.test.js`**: a simulated streamer (`cost: TEST_COST`) over a baked world taking ops. Every chunk built fresh after the edits equals its cached copy ("same stamp, same bytes"), and `frameChecker` stays clean. This is the test the bug in §2.2 would fail. A mutant that hands the runner a scene field without `mean` must be caught here.
- **`test/flatten-core.test.js`**: a chain of edit, flatten, read, edit (including a break that exposes insides) and flatten, with every lod-0 chunk of each file matching its session word for word. Plus a mutant of §6's fix (the point road's rounded word).
- **The page** (`fileSelftest`'s `savedStep`, carried on): open the saved file, get the tool (no `noEdit`), place a block, break into the inside and drop a world. The main-thread runner against a fresh runner on every lod-0 chunk, and the frame with the lod locked at 0 against a fresh install of the same ops. Then save again and reopen, byte for byte. `toolSelftest` loses the baked case and gains "a baked file has the world tool" (and blocks, by Q1). Page mutants: `fileWhyNot` still refusing baked files, and the tools list left at `['scene']` if Q1 widens it.

## 9. Questions

1. **Blocks on files.** A saved world is a file, and files take the world tool only (onelog-plan Q1). For a saved clay world to take blocks again: (a) every file that can be edited gets both tools, with `Tab`. It's one rule, and the kit and the shapes as files would get blocks too, while the live kit keeps worlds alone. (b) Baked files only: in practice that's saved worlds and imported glTF/PLY/.vox assets. (c) Keep worlds alone for files. The file doesn't say what it came from, and ARGS is held, so "only files that were saved from clay" would mean writing something new into the file. **I'd take (a)**: it's the simplest rule, and you asked for blocks.

[BPT: I agree (a) is what we should do ]

2. **The coarse rule.** A (the owner decides the whole coarse cell), or A′ (blend one level down, as named parents do)? **I'd build A and look at lod 2–3.**

[BPT: Build A and look at lod 2-3 sounds good to me ]

3. **Insides.** Digging into a saved world shows the fallback mean, as the carved knight does. Keep it, or does a saved world want something else (one colour, a thicker skin, the nearest word)? **I'd keep it.**

[BPT: keep it ]

4. **Imported assets too?** Removing `fileWhyNot`'s baked case doesn't only open saved worlds. It opens every baked file: a converted glTF, PLY or .vox, which take drops (and blocks, under Q1 (a) or (b)). Is that wanted, or should the gate open only for saved worlds? Saved worlds can't be told apart without a mark in the file, so I'd open it for all of them.

[BPT: open it for all of them ]

5. **`editedField`.** It now lives only for the explainer. Should it stay as the explainer's teaching wrapper, with CLAUDE.md's note moved to `sceneField`, or should it go, with the explainer moved to `createOneTable`? **I'd keep it and move the note.** It's four lines, the explainer imports it live, and it teaches the block wrapper more plainly than the one table does.

[BPT: keep it and move the note ]
