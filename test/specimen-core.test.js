/* specimen-core.js, the port of block-showroom's generator, against the
   sibling itself (docs/scatter-plan.md, decision 1; docs/lattice-plan.md,
   decision 16). A port checked against itself proves nothing, so:
   - with ../block-showroom checked out, every build is compared with the
     sibling's own buildBlock, byte for byte (occupancy, and the winning
     fold element on every occupied voxel), over every group, archetype,
     field and lift, both ways of folding (tierSymmetry off and on) and
     both binary stacks at R = 64 (2⁶ and 4³);
   - without it, FNV goldens recorded here (from builds that matched the
     sibling) still hold the port to what it was;
   - the recipe sampler is held to experiments/showroom-corpus.mjs's copy,
     which feeds the hash-cons experiment. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSpecimenCore, sampleRecipe, binaryLevels } from '../specimen-core.js';
import { showroomAvailable, loadShowroom, STACKS, sampleRecipe as corpusRecipe } from '../experiments/showroom-corpus.mjs';

const core = createSpecimenCore();
const skip = showroomAvailable() ? false : '../block-showroom not found (BLOCK_SHOWROOM=/path)';
const fnv = a => { let h = 0x811c9dc5; for (let i = 0; i < a.length; i++){ h ^= a[i]; h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };

// [n, stack, tierSymmetry, filled, FNV-1a of occ], recorded 2026-11-02 from
// builds equal to block-showroom de33159's. 49, 418, 488 and 895 are the
// first of four pairs of recipes that give the same specimen (scatter-plan
// fact 3).
const GOLDEN = [
  [0, 'bin6', false, 84252, 'e3696341'],
  [1, 'bin6', false, 21004, '0479d721'],
  [2, 'bin6', false, 127140, '8b13cfbd'],
  [3, 'bin6', false, 62405, 'cb87598e'],
  [4, 'bin6', false, 24418, '96837415'],
  [5, 'bin6', false, 31814, 'b7da0f97'],
  [6, 'bin6', false, 127140, 'd1700ec5'],
  [7, 'bin6', false, 44940, 'c3074ab1'],
  [49, 'bin6', false, 12192, '0359ff29'],
  [418, 'bin6', false, 10488, 'e1c08695'],
  [488, 'bin6', false, 29733, '5765ec02'],
  [895, 'bin6', false, 21260, 'f7dacb29'],
  [10, 'quad3', false, 39192, '292a2015'],
  [11, 'quad3', false, 25928, '4d7fd025'],
  [20, 'bin6', true, 6656, '31dc17c5'],
  [21, 'bin6', true, 45056, '24877dc5'],
];

test('goldens: the port builds what it built when it matched the sibling', () => {
  for (const [n, stack, tier, filled, hash] of GOLDEN){
    const r = sampleRecipe(core, n, STACKS[stack], tier ? { tierSymmetry: true } : {});
    const b = core.buildBlock(r.P, r.levels);
    assert.equal(b.R, 64);
    assert.equal(b.filled, filled, `recipe ${n} ${stack}`);
    assert.equal(fnv(b.occ), hash, `recipe ${n} ${stack} tier ${tier}`);
  }
});

test('binaryLevels is the corpus stack bin6', () => {
  assert.deepEqual(binaryLevels(6), STACKS.bin6);
});

test('the port against the sibling: every group, archetype, field and lift, byte for byte', { skip, timeout: 300000 }, async () => {
  const sib = await loadShowroom();
  assert.deepEqual(core.GROUPS.map(g => [g.name, g.els]), sib.GROUPS.map(g => [g.name, g.els]));
  assert.deepEqual([core.ARCH_NAMES, core.FIELD_NAMES, core.LIFT_NAMES], [sib.ARCH_NAMES, sib.FIELD_NAMES, sib.LIFT_NAMES]);
  // Each trait swept on its own over the sampled others, so every value of
  // each appears, on both R = 64 stacks and with tierSymmetry on and off.
  const cases = [];
  const sweep = (trait, count) => { for (let v = 0; v < count; v++) cases.push({ n: 1000 + cases.length, fix: { [trait]: v } }); };
  sweep('sym', core.GROUPS.length); sweep('arch', core.ARCH_NAMES.length);
  sweep('field', core.FIELD_NAMES.length); sweep('lift', core.LIFT_NAMES.length);
  for (let n = 0; n < 24; n++) cases.push({ n, fix: {} });
  let compared = 0;
  for (const { n, fix } of cases) for (const stack of ['bin6', 'quad3']) for (const tierSymmetry of [false, true]){
    if (tierSymmetry && stack === 'quad3' && n % 3) continue;      // a third of the tiered quad3 builds: time
    const r = sampleRecipe(core, n, STACKS[stack], tierSymmetry ? { ...fix, tierSymmetry } : fix);
    const a = core.buildBlock(r.P, r.levels), b = sib.buildBlock(r.P, r.levels);
    const what = `recipe ${n} ${JSON.stringify(fix)} ${stack} tier ${tierSymmetry}`;
    assert.equal(a.filled, b.filled, what);
    assert.ok(Buffer.from(a.occ).equals(Buffer.from(b.occ)), `${what}: occupancy differs`);
    // The sibling keeps orbit only inside its instance arrays; compare it
    // through the per-voxel orbit there (one entry per occupied voxel, in
    // scan order).
    const occupied = [];
    for (let i = 0; i < a.occ.length; i++) if (a.occ[i]) occupied.push(a.orbit[i]);
    assert.deepEqual(occupied, Array.from(b.instances.orbitIdx), `${what}: orbit differs`);
    compared++;
  }
  assert.ok(compared >= 200, `only ${compared} builds compared`);
});

test('the recipe sampler equals the corpus copy', { skip }, async () => {
  const sib = await loadShowroom();
  for (let n = 0; n < 2000; n++) for (const fix of [{}, { tierSymmetry: true }])
    assert.deepEqual(sampleRecipe(core, n, STACKS.bin6, fix), corpusRecipe(sib, n, STACKS.bin6, fix), `recipe ${n}`);
});
