/* ================== CHUNK CORE (pure) ================================
   expand(chunk, lod): one 64³ chunk of a dag-core DAG, as instance records.
   ifsandwhats.md §8.5 step 3, under §10.3's binary numbers
   (docs/expand-plan.md). No DOM, no gl; the only import is dag-core.js, so
   a module worker can load it as is, which is the job §8.1 gives
   block-showroom's GenerationPool.

   The record is block-showroom's instance record (instanceArrays) with
   the 12-byte centre dropped, because the shader can rebuild a centre from
   the cell index, the chunk origin and the cell size:

     bits  0–17  cell index inside the 64³ chunk, Morton (octant-major)
     bits 18–23  face mask, +X −X +Y −Y +Z −Z (block-showroom's FACE_D order)
     bits 24–29  Oh pose of the 8³ brick the cell sits in (dag-core's `e`)
     bits 30–31  spare

   4 bytes per drawn voxel, against block-showroom's 14 (12 centre + mask +
   orbit), and buried voxels (mask 0) are not emitted at all.

   Morton because the DAG's octant order is Morton (octant = bx | by<<1 |
   bz<<2), so a depth-first walk emits records already sorted by index, and
   `index >> 9` is the 8³ brick. Bit 3k of the index is bit k of x, 3k+1 of
   y, 3k+2 of z.
   ===================================================================== */
import { EMPTY, FIRST_NODE } from './dag-core.js';

export const CHUNK_LEVELS = 6, CHUNK_SIDE = 64;
export const BRICK_LEVELS = 3;                  // the pose is the 8³ brick's (Q16)
export const MASK_SHIFT = 18, POSE_SHIFT = 24;
export const CELL_MASK = (1 << MASK_SHIFT) - 1;

/* ---- Morton, 6 bits per axis ------------------------------------------
   Two 64-entry tables beat bit tricks here: they are what the decode in
   the shader does too (three shifts and masks per axis), written out once
   so both sides can be read against each other. */
const SPREAD = new Uint32Array(64);
for (let v = 0; v < 64; v++){
  let s = 0;
  for (let b = 0; b < 6; b++) if (v >> b & 1) s |= 1 << (3 * b);
  SPREAD[v] = s;
}
export const mortonOf = (x, y, z) => SPREAD[x] | SPREAD[y] << 1 | SPREAD[z] << 2;
export function mortonXYZ(i){
  let x = 0, y = 0, z = 0;
  for (let b = 0; b < 6; b++){
    x |= (i >> (3 * b)     & 1) << b;
    y |= (i >> (3 * b + 1) & 1) << b;
    z |= (i >> (3 * b + 2) & 1) << b;
  }
  return [x, y, z];
}

export const packRecord = (cell, mask, pose) => (cell | mask << MASK_SHIFT | pose << POSE_SHIFT) >>> 0;
export const cellOf = r => r & CELL_MASK;
export const maskOf = r => r >>> MASK_SHIFT & 63;
export const poseOf = r => r >>> POSE_SHIFT & 63;

const popcount6 = m => (m & 1) + (m >> 1 & 1) + (m >> 2 & 1) + (m >> 3 & 1) + (m >> 4 & 1) + (m >> 5 & 1);

/* ---- addressing --------------------------------------------------------
   A DAG of depth D has, at level l, a grid of side 2^(D−l) nodes. A chunk at
   lod l is a node at level l + 6, i.e. 64³ level-l cells. When the whole
   world is smaller than one chunk (D < l + 6, every specimen below R=64 at
   lod 0), chunk (0,0,0) holds the world in its low corner and every other
   chunk is empty: the walk below starts at the root, and the Morton index
   simply has its high bits zero. */
function nodeAt(store, root, D, level, X, Y, Z){
  const side = 2 ** (D - level);
  if (X < 0 || Y < 0 || Z < 0 || X >= side || Y >= side || Z >= side) return EMPTY;
  let id = root;
  for (let k = D - 1; k >= level && id >= FIRST_NODE; k--){
    const b = k - level;
    id = store.child(id, (X >> b & 1) | (Y >> b & 1) << 1 | (Z >> b & 1) << 2);
  }
  return id;
}
function chunkNode(store, root, D, lod, cx, cy, cz){
  if (D >= lod + CHUNK_LEVELS) return { id: nodeAt(store, root, D, lod + CHUNK_LEVELS, cx, cy, cz), level: lod + CHUNK_LEVELS };
  return { id: (cx | cy | cz) === 0 ? root : EMPTY, level: D };
}

/* The occupancy grid is 66³ bytes: the chunk plus a one-cell apron on every
   side, so the face test below never branches on a border. 287 KB, reused
   across calls (a worker expands one chunk at a time). */
const G = 66, GG = G * G;
const gIndex = (x, y, z) => (x + 1) + G * ((y + 1) + G * (z + 1));
let grid = null;

/* Depth-first, octant order, so cells come out in Morton order. `lo`/`hi`
   clip the walk to a box of cells (inclusive, chunk-relative): the whole
   chunk for the interior, a one-cell slab for an apron, so an apron costs a
   walk of the neighbour's facing side and nothing else. */
function walk(store, id, k, lod, X0, Y0, Z0, lo, hi, visit, poseAt, classes, pose, index){
  if (id === EMPTY) return;
  if (k === poseAt && classes && id >= FIRST_NODE) pose = classes.pose(id);
  if (k === lod){ visit(X0, Y0, Z0, index, pose); return; }
  const h = 1 << (k - 1 - lod);
  for (let o = 0; o < 8; o++){
    const x = X0 + (o & 1) * h, y = Y0 + (o >> 1 & 1) * h, z = Z0 + (o >> 2) * h;
    if (x > hi[0] || y > hi[1] || z > hi[2] || x + h <= lo[0] || y + h <= lo[1] || z + h <= lo[2]) continue;
    walk(store, store.child(id, o), k - 1, lod, x, y, z, lo, hi, visit, poseAt, classes, pose, index << 3 | o);
  }
}

/* The six apron slabs: which neighbour chunk, where its corner sits
   relative to ours, and the one-cell box of it that faces us. */
const APRONS = [
  { d: [ 1, 0, 0], lo: [64, 0, 0], hi: [64, 63, 63] },
  { d: [-1, 0, 0], lo: [-1, 0, 0], hi: [-1, 63, 63] },
  { d: [ 0, 1, 0], lo: [0, 64, 0], hi: [63, 64, 63] },
  { d: [ 0,-1, 0], lo: [0, -1, 0], hi: [63, -1, 63] },
  { d: [ 0, 0, 1], lo: [0, 0, 64], hi: [63, 63, 64] },
  { d: [ 0, 0,-1], lo: [0, 0, -1], hi: [63, 63, -1] },
];
const WHOLE_LO = [0, 0, 0], WHOLE_HI = [63, 63, 63];

/* Expand one chunk.
     chunk  { lod, cx, cy, cz }: chunk coordinates on the lod's grid
     opts   classes  createClasses(store, OH48) result, for poses (else 0)
            border   'apron' (default): faces against a neighbouring chunk's
                     cells are hidden exactly as in the whole world;
                     'closed': outside the chunk counts as empty, so every
                     border face is emitted (the cheap option of §8.2)
   Returns the records plus what it cost and what it skipped. `origin` is
   the chunk's low corner in level-0 voxels and `cellSize` a cell's side in
   voxels; the shader's centre is origin + (cell + 0.5) · cellSize. */
export function expandChunk(store, root, D, chunk, opts = {}){
  const { lod = 0, cx = 0, cy = 0, cz = 0 } = chunk;
  const classes = opts.classes || null, border = opts.border || 'apron';
  if (!grid) grid = new Uint8Array(G * G * G);
  grid.fill(0);

  const start = chunkNode(store, root, D, lod, cx, cy, cz);
  const poseAt = Math.min(lod + BRICK_LEVELS, start.level);
  // Occupied cells in walk order: index, packed xyz, pose.
  let cells = new Uint32Array(4096), xyz = new Uint32Array(4096), poses = new Uint8Array(4096);
  let n = 0;
  walk(store, start.id, start.level, lod, 0, 0, 0, WHOLE_LO, WHOLE_HI, (x, y, z, index, pose) => {
    if (n === cells.length){
      const c2 = new Uint32Array(n * 2); c2.set(cells); cells = c2;
      const x2 = new Uint32Array(n * 2); x2.set(xyz); xyz = x2;
      const p2 = new Uint8Array(n * 2); p2.set(poses); poses = p2;
    }
    grid[gIndex(x, y, z)] = 1;
    cells[n] = index; xyz[n] = x | y << 8 | z << 16; poses[n] = pose; n++;
  }, poseAt, classes, 0, 0);

  if (border === 'apron' && n > 0){
    const mark = (x, y, z) => { grid[gIndex(x, y, z)] = 1; };
    for (const a of APRONS){
      const nb = chunkNode(store, root, D, lod, cx + a.d[0], cy + a.d[1], cz + a.d[2]);
      walk(store, nb.id, nb.level, lod, 64 * a.d[0], 64 * a.d[1], 64 * a.d[2], a.lo, a.hi, mark, -1, null, 0, 0);
    }
  }

  // Face masks, and the records for every cell that shows a face.
  const records = new Uint32Array(n);
  let count = 0, quads = 0;
  for (let i = 0; i < n; i++){
    const p = xyz[i], x = p & 255, y = p >> 8 & 255, z = p >> 16;
    const g = gIndex(x, y, z);
    const m = (grid[g + 1] ? 0 : 1)  | (grid[g - 1] ? 0 : 2)
            | (grid[g + G] ? 0 : 4)  | (grid[g - G] ? 0 : 8)
            | (grid[g + GG] ? 0 : 16) | (grid[g - GG] ? 0 : 32);
    if (!m) continue;
    records[count++] = packRecord(cells[i], m, poses[i]);
    quads += popcount6(m);
  }
  const cellSize = 2 ** lod, span = CHUNK_SIDE * cellSize;
  return {
    records: records.slice(0, count), count, quads, occupied: n, buried: n - count,
    lod, chunk: [cx, cy, cz], origin: [cx * span, cy * span, cz * span], cellSize,
    bytes: count * 4,
  };
}

/* Every non-empty chunk of the world at one lod, in chunk raster order. */
export function expandWorld(store, root, D, lod = 0, opts = {}){
  const side = Math.max(1, 2 ** (D - lod - CHUNK_LEVELS));
  const out = [];
  for (let cz = 0; cz < side; cz++) for (let cy = 0; cy < side; cy++) for (let cx = 0; cx < side; cx++){
    const c = expandChunk(store, root, D, { lod, cx, cy, cz }, opts);
    if (c.occupied) out.push(c);
  }
  return out;
}

/* A record's cell in voxel units: its low corner and side. The CPU side of
   the shader's decode; the viewer's probe holds the two to each other. */
export function cellBox(chunk, r){
  const [x, y, z] = mortonXYZ(cellOf(r)), s = chunk.cellSize, o = chunk.origin;
  return [o[0] + x * s, o[1] + y * s, o[2] + z * s, s];
}
