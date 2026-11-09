/* Baked worlds for the tests (docs/glb-colour-plan.md steps 2 and 3): a shape,
   its skin and words in rank order, the way experiments/mesh-vdag.mjs makes
   them for an asset, plus the dense oracle baked-core.test.js holds the field
   to. Shared by test/baked-core.test.js (the field, and expandChunk's words
   against the oracle) and test/job-core.test.js (fastChunk against
   expandChunk with a baked field). Not a test file itself: `npm test` runs
   test/*.test.js.

   The oracle shares nothing with baked-core's walk:
     - ranks come from a Morton decode of every index in turn (bit 3l + a of
       i is axis a's bit l), so a voxel's word is the k-th skin voxel met;
     - a cell's sum and count come from a dense pyramid built with shifts
       over raster arrays;
     - the fallback climbs that pyramid, cell by cell. */
import { createStore } from '../dag-core.js';

export function mulberry(seed){ let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const mortonDecode = (i, D) => {
  let x = 0, y = 0, z = 0;
  for (let l = 0; l < D; l++){ x |= (i >> 3 * l & 1) << l; y |= (i >> 3 * l + 1 & 1) << l; z |= (i >> 3 * l + 2 & 1) << l; }
  return [x, y, z];
};

/* Words in rank order, and each skin voxel's word on the dense grid, by the
   Morton decode. The high byte is random: a material, which the field must
   ignore. */
export function bakeDense(occ, D, seed){
  const R = 2 ** D, rand = mulberry(seed), at = new Uint32Array(R ** 3), list = [];
  for (let i = 0; i < R ** 3; i++){
    const [x, y, z] = mortonDecode(i, D), v = x + R * (y + R * z);
    if (!occ[v]) continue;
    // Clustered colours, so means aren't all near grey, plus noise.
    const w = (((x * 7 + (rand() * 9 | 0)) & 255) | ((y * 5 + (rand() * 9 | 0)) & 255) << 8 | ((z * 3 + (rand() * 9 | 0)) & 255) << 16 | (rand() * 256 | 0) << 24) >>> 0;
    at[v] = w; list.push(w);
  }
  return { words: Uint32Array.from(list), at };
}

/* pyr[l] for l ≥ 1: per level-l cell, [count, r, g, b] sums, raster order.
   Level 0 is the dense grid itself. */
export function pyramid(occ, at, D){
  const pyr = [null];
  for (let l = 1; l <= D; l++){
    const n = 2 ** (D - l), P = new Float64Array(4 * n ** 3);
    if (l === 1){
      const R = 2 ** D;
      for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
        const v = x + R * (y + R * z);
        if (!occ[v]) continue;
        const w = at[v], c = 4 * ((x >> 1) + n * ((y >> 1) + n * (z >> 1)));
        P[c]++; P[c + 1] += w & 255; P[c + 2] += w >> 8 & 255; P[c + 3] += w >> 16 & 255;
      }
    } else {
      const Q = pyr[l - 1], m = 2 * n;
      for (let z = 0; z < m; z++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++){
        const q = 4 * (x + m * (y + m * z)), c = 4 * ((x >> 1) + n * ((y >> 1) + n * (z >> 1)));
        for (let j = 0; j < 4; j++) P[c + j] += Q[q + j];
      }
    }
    pyr.push(P);
  }
  return pyr;
}

/* The oracle's mean of the level-l cell (X, Y, Z): its own skin, else the
   nearest ancestor's within `climb`, else the whole skin's. Returns
   [r, g, b, how] with how = 'own' | 'climbed' | 'world'. */
export function oracleMean(occ, at, pyr, D, climb, l, X, Y, Z){
  const R = 2 ** D;
  if (l === 0 && occ[X + R * (Y + R * Z)]){ const w = at[X + R * (Y + R * Z)]; return [w & 255, w >> 8 & 255, w >> 16 & 255, 'own']; }
  for (let k = Math.max(l, 1); k <= Math.min(D, l + climb); k++){
    const n = 2 ** (D - k), s = k - l, c = 4 * ((X >> s) + n * ((Y >> s) + n * (Z >> s))), P = pyr[k];
    if (P[c]) return [P[c + 1] / P[c], P[c + 2] / P[c], P[c + 3] / P[c], k === l ? 'own' : 'climbed'];
  }
  const T = pyr[D];
  return T[0] ? [T[1] / T[0], T[2] / T[0], T[3] / T[0], 'world'] : [0, 0, 0, 'world'];
}

/* A solid world and its skin, dense, as the plan defines a skin: six balls
   (some cut by the world's faces), and every shape voxel with an empty face
   neighbour (outside the world counts as empty), plus 1% of the inside ones
   at random. So a voxel that shows always has its word, the seam tail and
   coarse cells of thick insides have none, and a few inside words sit where
   no face shows them, as a conservative skin's do. Both DAGs are in one
   store, as mesh-vdag builds them. */
export function solidBaked(D, seed){
  const R = 2 ** D, rand = mulberry(seed), shape = new Uint8Array(R ** 3);
  const balls = Array.from({ length: 6 }, () => [rand() * R, rand() * R, rand() * R, R * (0.12 + rand() * 0.2)]);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
    for (const [a, b, c, r] of balls) if ((x + 0.5 - a) ** 2 + (y + 0.5 - b) ** 2 + (z + 0.5 - c) ** 2 <= r * r){ shape[x + R * (y + R * z)] = 1; break; }
  const filled = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < R && y < R && z < R && shape[x + R * (y + R * z)];
  const skinOcc = new Uint8Array(R ** 3);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
    const v = x + R * (y + R * z);
    if (!shape[v]) continue;
    if (!filled(x + 1, y, z) || !filled(x - 1, y, z) || !filled(x, y + 1, z) || !filled(x, y - 1, z) || !filled(x, y, z + 1) || !filled(x, y, z - 1) || rand() < 0.01) skinOcc[v] = 1;
  }
  const store = createStore(), root = store.fromDense(shape, R).root, skin = store.fromDense(skinOcc, R).root;
  const { words, at } = bakeDense(skinOcc, D, seed + 1);
  return { D, R, shape, skinOcc, store, root, skin, words, at };
}

/* A ball and its shell as the skin, by fromField, at any depth (D = 20 for
   the streamer's cut, where nothing dense fits): the ball is the voxels whose
   centre lies within r of c, the skin those within (r − t, r]. A box's
   centres lie between its nearest point to c (a lower bound) and its far
   corner's centre (attained), which is all a cell test needs. Words are a
   hash of the rank, with a material byte. No oracle: job-core.test.js holds
   fastChunk to expandChunk, and baked-core.test.js holds expandChunk to the
   dense one. */
export function shellBaked(D, r, t, createCounts){
  const c = 2 ** (D - 1), store = createStore();
  const span = (k, x, y, z) => {
    const S = 2 ** k;
    let near = 0, far = 0;
    for (const v of [x, y, z]){
      const lo = v * S + 0.5, hi = (v + 1) * S - 0.5, n = Math.max(lo, Math.min(hi, c)) - c, f = Math.max(Math.abs(lo - c), Math.abs(hi - c));
      near += n * n; far += f * f;
    }
    return [Math.sqrt(near), Math.sqrt(far)];
  };
  const root = store.fromField(D, (k, x, y, z) => { const [n, f] = span(k, x, y, z); return f <= r ? 1 : n > r ? 0 : -1; }).root;
  const skin = store.fromField(D, (k, x, y, z) => { const [n, f] = span(k, x, y, z); return n > r - t && f <= r ? 1 : f <= r - t || n > r ? 0 : -1; }).root;
  const N = createCounts(store).of(skin), words = new Uint32Array(N);
  for (let i = 0; i < N; i++){ let h = Math.imul(i ^ i >>> 13, 0x9e3779b1); h ^= h >>> 15; words[i] = (h & 0xff3f3f3f | (i >> 6 & 0xc0) * 0x10101) >>> 0; }
  return { D, store, root, skin, words };
}
