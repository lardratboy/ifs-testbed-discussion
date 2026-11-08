/* Actors' bodies (body-core.js) against plain answers.

   - The library: every body fills its R on each axis and is one piece, by a
     flood of its own here, R = 3 + k % 9, and it's the specimen its recipe
     builds (specimen-core, which is held to block-showroom byte for byte).
   - Turns: turnMap sends each voxel where scatter-core's rotateOcc puts it,
     all 24 are rotations (determinant +1) and different, and turnedBox is
     the tight box of the turned occupancy.
   - The draw: every record is a voxel with an empty neighbour, its mask is
     exactly the faces whose neighbour is empty, its word is the colour at
     that voxel, and no shown voxel is missing. Checked on every body.
   - An actor's body is a function of (seed, slot). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../body-core.js';
import { createSpecimenCore, sampleRecipe } from '../specimen-core.js';
import { stackOf } from '../lattice-core.js';
import { rotateOcc } from '../scatter-core.js';
import { mortonXYZ, cellOf, maskOf } from '../chunk-core.js';

const at = (R, x, y, z) => x + R * (y + R * z);
const solid = (occ, R, x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < R && y < R && z < R && occ[at(R, x, y, z)] === 1;
// +X −X +Y −Y +Z −Z, the record's mask order (chunk-core's shownMask).
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

function onePiece(occ, R){
  const cells = [];
  for (let i = 0; i < occ.length; i++) if (occ[i]) cells.push(i);
  if (!cells.length) return false;
  const seen = new Set([cells[0]]), todo = [cells[0]];
  while (todo.length){
    const c = todo.pop(), x = c % R, y = Math.floor(c / R) % R, z = Math.floor(c / R / R);
    for (const j of cells){
      if (seen.has(j)) continue;
      const u = j % R, v = Math.floor(j / R) % R, w = Math.floor(j / R / R);
      if (Math.abs(u - x) <= 1 && Math.abs(v - y) <= 1 && Math.abs(w - z) <= 1){ seen.add(j); todo.push(j); }
    }
  }
  return seen.size === cells.length;
}

test('the library: 64 bodies, each fills its R and is one piece, and is its recipe\'s specimen', () => {
  const core = createSpecimenCore(), perR = new Map();
  for (let k = 0; k < B.BODY_TYPES; k++){
    const b = B.bodyOf(k), R = 3 + k % 9;
    assert.equal(b.R, R, `body ${k}'s R`);
    assert.equal(B.bodyOf(k), b, 'the library caches');
    for (let a = 0; a < 3; a++){
      let lo = R, hi = 0;
      for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) if (b.occ[at(R, x, y, z)]){ const v = [x, y, z][a]; lo = Math.min(lo, v); hi = Math.max(hi, v + 1); }
      assert.ok(lo === 0 && hi === R, `body ${k} doesn't fill its R on ${'xyz'[a]}`);
    }
    assert.ok(onePiece(b.occ, R), `body ${k} is in pieces`);
    const r = sampleRecipe(core, b.recipe, stackOf(R)), built = core.buildBlock(r.P, r.levels);
    assert.deepEqual(built.occ, b.occ, `body ${k} isn't recipe ${b.recipe}'s specimen`);
    perR.set(R, (perR.get(R) || 0) + 1);
  }
  assert.equal(perR.size, 9, 'every R from 3 to 11');
  // piecesOf by hand: corner-sharing is one piece, a gap is two.
  const two = new Uint8Array(27); two[0] = two[26] = 1;
  assert.equal(B.piecesOf(two, 3), 2);
  two[13] = 1;
  assert.equal(B.piecesOf(two, 3), 1);
  assert.equal(B.goodBody(two, 3), true);
  const slab = new Uint8Array(27); slab.fill(1, 0, 9);
  assert.equal(B.goodBody(slab, 3), false, 'a slab doesn\'t fill its R');
});

test('turns: each is rotateOcc\'s map, all 24 are rotations and different, the turned box is tight', () => {
  assert.equal(B.TURNS.length, 24);
  const seen = new Set();
  for (const e of B.TURNS){
    const { M } = B.turnMap(e, 5);
    const det = M[0] * (M[4] * M[8] - M[5] * M[7]) - M[1] * (M[3] * M[8] - M[5] * M[6]) + M[2] * (M[3] * M[7] - M[4] * M[6]);
    assert.equal(det, 1, `turn ${e} isn't a rotation`);
    seen.add(M.join());
  }
  assert.equal(seen.size, 24, 'two turns are the same map');
  for (const k of [0, 1, 5, 13, 40, 63]){
    const b = B.bodyOf(k), R = b.R;
    for (const e of B.TURNS){
      const T = B.turnMap(e, R), rot = rotateOcc(b.occ, R, e), mine = new Uint8Array(R ** 3);
      for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
        if (!b.occ[at(R, x, y, z)]) continue;
        const w = B.applyTurn(T, [x + 0.5, y + 0.5, z + 0.5]).map(v => v - 0.5);
        mine[at(R, ...w)] = 1;
      }
      assert.deepEqual(mine, rot, `body ${k}, turn ${e}: turnMap isn't rotateOcc`);
      const t = B.turnedBox(b, e), tb = B.tightBox(rot, R);
      assert.deepEqual(t, { lo: tb.lo, size: tb.hi.map((v, a) => v - tb.lo[a]) }, `body ${k}, turn ${e}: turnedBox`);
    }
  }
  // A lopsided body, so a box that's the same every way can't hide a wrong turn.
  const occ = new Uint8Array(4 * 4 * 4);
  for (const v of [[0, 0, 0], [1, 0, 0], [2, 0, 0], [0, 1, 0]]) occ[at(4, ...v)] = 1;
  const L = B.makeBody(occ, 4), sizes = new Set(B.TURNS.map(e => B.turnedBox(L, e).size.join()));
  assert.equal(sizes.size, 6, 'a 3×2×1 box should take all six orders');
});

test('the draw: records are the shown voxels, masks their open faces, words their colour', () => {
  const bodies = Array.from({ length: B.BODY_TYPES }, (_, k) => B.bodyOf(k));
  const odd = new Uint8Array(5 ** 3); odd[0] = odd[124] = odd[62] = 1;           // three voxels on a diagonal
  bodies.push(B.makeBody(odd, 5), B.makeBody(new Uint8Array(27).fill(1), 3));
  for (const b of bodies){
    const { R, occ } = B.bodyRecords(b), seen = new Set();
    for (let n = 0; n < b.records.length; n++){
      const r = b.records[n], [x, y, z] = mortonXYZ(cellOf(r));
      assert.ok(solid(occ, R, x, y, z), `R ${R}: a record on an empty voxel`);
      let want = 0;
      SIDES.forEach((d, f) => { if (!solid(occ, R, x + d[0], y + d[1], z + d[2])) want |= 1 << f; });
      assert.equal(maskOf(r), want, `R ${R}: the mask at (${x}, ${y}, ${z})`);
      assert.equal(b.attrs[n], B.bodyWord(R, x, y, z), `R ${R}: the word at (${x}, ${y}, ${z})`);
      seen.add(at(R, x, y, z));
    }
    for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
      if (!solid(occ, R, x, y, z)) continue;
      const shows = SIDES.some(d => !solid(occ, R, x + d[0], y + d[1], z + d[2]));
      assert.equal(seen.has(at(R, x, y, z)), shows, `R ${R}: voxel (${x}, ${y}, ${z}) ${shows ? 'shows a face but has no record' : 'is buried but has a record'}`);
    }
  }
});

test('an actor\'s body: a function of (seed, slot), its box R³', () => {
  const kinds = new Set();
  for (let i = 0; i < 200; i++){
    const a = B.actorBody(1, i), b = B.actorBody(1, i);
    assert.deepEqual([a.k, a.e, a.size, a.off], [b.k, b.e, b.size, b.off]);
    assert.deepEqual(a.size, [a.body.R, a.body.R, a.body.R]);
    assert.deepEqual(a.off, [0, 0, 0]);
    kinds.add(a.k);
  }
  assert.ok(kinds.size > 40, `only ${kinds.size} kinds of body in 200 actors`);
  assert.notDeepEqual(Array.from({ length: 20 }, (_, i) => B.actorBody(2, i).k), Array.from({ length: 20 }, (_, i) => B.actorBody(1, i).k), 'the seed picks the bodies');
});
