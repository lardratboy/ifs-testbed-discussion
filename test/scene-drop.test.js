/* Where a drop lands (scene-core.js's dropAt, snapRef, Y_TURNS; docs/scene-plan.md
   §1.3, step 4), against its promises stated without its arithmetic.

   - **Against the face.** Along the hit face's axis, the placed box's near side is
     the face, from the open side: low side at v + 1 for a face looking up the axis,
     high side at v for one looking down. So the box never holds the hit voxel.
   - **Centred on the hit.** Along the other two, the box's centre is within half a
     voxel of the hit voxel's centre, in (−½, ½], the half rounded up (the same hit
     always gives the same corner).
   - **Snap to 16, relative.** With a reference corner, those two axes sit on it
     plus a multiple of 16, and within (−8, 8] of where the voxel snap put them;
     along the face's axis nothing moves.
   - **snapRef** is the first live copy of the same world, turn and scale.
   - **Y_TURNS** are four proper turns, each fixing y, each a quarter turn on from
     the one before (applied twice, the first quarter is the second, and so on).

   Then 7 mutants of that text, the scene-core way: each a replaced string, which
   must occur exactly once in scene-core.js, written to a temp file, imported, run
   through this suite, and caught. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as core from '../scene-core.js';
import { applyG } from '../dag-core.js';
import { PROPER } from '../scatter-core.js';

const rng = seed => () => (seed = (Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 2 ** 32;

function dropSuite(M){
  const { dropAt, snapRef, Y_TURNS } = M;
  // The turns.
  if (Y_TURNS.length !== 4 || new Set(Y_TURNS).size !== 4) throw new Error('Y_TURNS: four different turns');
  for (const e of Y_TURNS){
    if (!PROPER.includes(e)) throw new Error(`Y_TURNS: ${e} isn't a proper turn`);
    if (applyG([0, 1, 0], e).join() !== '0,1,0') throw new Error(`Y_TURNS: ${e} moves y`);
  }
  if (Y_TURNS[0] !== 0) throw new Error('Y_TURNS: the first is the identity, so a drop starts upright and unturned');
  for (let i = 0; i < 4; i++){
    const v = [1, 2, 3], twice = applyG(applyG(v, Y_TURNS[i]), Y_TURNS[1]).join(), next = applyG(v, Y_TURNS[(i + 1) % 4]).join();
    if (twice !== next) throw new Error(`Y_TURNS: a quarter on from ${Y_TURNS[i]} isn't ${Y_TURNS[(i + 1) % 4]}`);
  }
  // The landing.
  const q = rng(17);
  let snapped = 0, halves = 0;
  for (let n = 0; n < 20000; n++){
    const v = [0, 1, 2].map(() => Math.floor(q() * 512) - 64), axis = Math.floor(q() * 3), normal = q() < 0.5 ? 1 : -1;
    const lo = [0, 1, 2].map(() => Math.floor(q() * 40)), hi = lo.map(l => l + 1 + Math.floor(q() * 60));
    const ref = q() < 0.5 ? [0, 1, 2].map(() => Math.floor(q() * 1000) - 300) : null, grid = q() < 0.7 ? 16 : 1;
    const hit = { x: v[0], y: v[1], z: v[2], t: 1, axis, normal };
    const at = dropAt(hit, { lo, hi }, { grid, ref });
    const label = `dropAt(${JSON.stringify(hit)}, ${lo}..${hi}, grid ${grid}, ref ${ref})`;
    if (!at || at.length !== 3 || !at.every(Number.isInteger)) throw new Error(`${label}: ${at} isn't a corner`);
    const L = at.map((a, i) => a + lo[i]), H = at.map((a, i) => a + hi[i]);
    if (normal > 0 ? L[axis] !== v[axis] + 1 : H[axis] !== v[axis]) throw new Error(`${label}: the box isn't against the face (${L}..${H})`);
    for (let i = 0; i < 3; i++){
      if (i === axis) continue;
      // The voxel snap's corner, by its own rule: the nearest whole corner, half up.
      const mid = (lo[i] + hi[i]) / 2, c0 = Math.floor(v[i] + 1 - mid), d0 = c0 + mid - (v[i] + 0.5);
      if (!(d0 > -0.5 && d0 <= 0.5)) throw new Error('the oracle\'s own centre');
      if (d0 === 0.5) halves++;
      if (grid > 1 && ref){
        snapped++;
        const off = at[i] - c0;
        if ((((at[i] - ref[i]) % 16) + 16) % 16 !== 0 || !(off > -8 && off <= 8)) throw new Error(`${label}: axis ${i} at ${at[i]} isn't the nearest of ref + 16k to ${c0}`);
      } else if (at[i] !== c0) throw new Error(`${label}: axis ${i} at ${at[i]} isn't centred on the hit (${c0})`);
    }
  }
  if (snapped < 5000 || halves < 500) throw new Error(`the sample: ${snapped} snapped axes, ${halves} half-voxel ties`);
  if (dropAt({ x: 1, y: 1, z: 1, t: 0, axis: -1, normal: 0 }, { lo: [0, 0, 0], hi: [2, 2, 2] }) !== null) throw new Error('an eye inside the voxel has no face to drop on');
  if (dropAt(null, { lo: [0, 0, 0], hi: [2, 2, 2] }) !== null) throw new Error('no hit, no drop');
  // The reference.
  const a = {}, b = {}, list = [
    { world: b, at: [1, 1, 1], turn: 0, scale: 0 }, { world: a, at: [2, 2, 2], turn: 41, scale: 0 }, { world: a, at: [3, 3, 3], turn: 0, scale: 1 },
    { world: a, at: [4, 4, 4], turn: 0, scale: 0 }, { world: a, at: [5, 5, 5], turn: 0, scale: 0 },
  ];
  const ref = (l, w, e, s) => snapRef(l, w, e, s)?.join() ?? null;
  if (ref(list, a, 0, 0) !== '4,4,4') throw new Error(`snapRef: ${ref(list, a, 0, 0)}, not the first copy of the same world, turn and scale`);
  if (ref(list.filter(p => p.at[0] !== 4), a, 0, 0) !== '5,5,5') throw new Error('snapRef: with the first copy undone, the next one');
  if (ref(list, a, 41, 0) !== '2,2,2' || ref(list, a, 0, 1) !== '3,3,3' || ref(list, b, 0, 0) !== '1,1,1') throw new Error('snapRef: by world, turn and scale');
  if (ref(list, a, 5, 0) !== null || ref([], a, 0, 0) !== null) throw new Error('snapRef: no copy, no reference');
}

test('a drop lands against the face, centred, snapped to its first copy', () => {
  dropSuite(core);
});

const MUTANTS = [
  ['through: the box through the face', 'hit.normal > 0 ? v[i] + 1 - box.lo[i] : v[i] - box.hi[i]', 'hit.normal > 0 ? v[i] - box.lo[i] : v[i] - box.hi[i]'],
  ['normal: snapped along the face\'s axis too', 'if (i === hit.axis){ at[i] =', 'if (i === hit.axis && !(grid > 1 && ref)){ at[i] ='],
  ['floor: the snap floors', 'ref[i] + grid * Math.round((c - ref[i]) / grid)', 'ref[i] + grid * Math.floor((c - ref[i]) / grid)'],
  ['corner: centred on the low corner', 'Math.round(v[i] + 0.5 - (box.lo[i] + box.hi[i]) / 2)', 'Math.round(v[i] + 0.5 - box.lo[i])'],
  ['last: the last copy, not the first', 'for (const p of placements) if (p.world === world', 'for (const p of placements.slice().reverse()) if (p.world === world'],
  ['scale: the reference forgets the scale', ' && (p.scale ?? 0) === scale) return p.at;', ') return p.at;'],
  ['tilt: a turn that moves y', 'export const Y_TURNS = [0, 41, 5, 44];', 'export const Y_TURNS = [0, 41, 5, 42];'],
];
test('every mutant of the drop is caught', async t => {
  const src = readFileSync(new URL('../scene-core.js', import.meta.url), 'utf8');
  const href = f => pathToFileURL(new URL(`../${f}`, import.meta.url).pathname).href;
  const dir = mkdtempSync(join(tmpdir(), 'scene-drop-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in scene-core.js`);
      const file = join(dir, `${k}-${name.split(':')[0]}.mjs`);
      writeFileSync(file, src.replace(from, to).replace(/from '\.\/([a-z-]+\.js)'/g, (_, f) => `from '${href(f)}'`));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try { dropSuite(M); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
