/* The clay worlds (clay-core.js) against a dense stamp with its own arithmetic.

   The stamp doesn't call clayVoxel or clayPlace: it writes each world out from
   the numbers the plan gives, so a slip in clay-core has to be made twice to
   pass. clayVoxel is then held to the stamp as well, because it's the rule the
   three-valued cell test and any later shortcut answer to. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createCounts, createClasses, pruneWorld, EMPTY, FIRST_NODE, OH48 } from '../dag-core.js';
import { clayDesc, clayParam, clayFromParam, clayVoxel, clayCell, buildClay, clayColour, clayPlace, CLAY_LIMITS } from '../clay-core.js';
import { colourOf } from '../colours.js';
import { rgb8 } from '../attr-core.js';
import { createWorld, selectChunks } from '../stream-core.js';
import { expandChunk } from '../chunk-core.js';

// y = c = R / 2 is the plane, and the ground is the 64 layers under it (since
// 2026-11-13: it was everything under it). Everything is worked out here from
// the sides alone.
function stamp(D, lump, shape, ground, depth = 64){
  const R = 2 ** D, c = R / 2, occ = new Uint8Array(R * R * R);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
    let v = 0;
    if (ground && y < c && y >= c - depth) v = 2;
    else if (lump && shape === 'block'){
      const bottom = ground ? c : c - lump / 2;
      if (x >= c - lump / 2 && x < c + lump / 2 && z >= c - lump / 2 && z < c + lump / 2 && y >= bottom && y < bottom + lump) v = 1;
    } else if (lump){
      // Pressed in by r/8 on the ground, so the centre is 7r/8 above the plane.
      const r = lump / 2, cy = ground ? c + 7 * r / 8 : c;
      const dx = 2 * x + 1 - 2 * c, dy = 2 * y + 1 - 2 * cy, dz = 2 * z + 1 - 2 * c;
      if (dx * dx + dy * dy + dz * dz <= 4 * r * r) v = 1;
    }
    occ[x + R * (y + R * z)] = v;
  }
  return occ;
}
const CASES = [];
for (const lump of [0, 64]) for (const shape of ['ball', 'block']) for (const ground of [false, true]){
  if (!lump && shape === 'block') continue;   // no lump, no shape
  CASES.push({ lump, shape, ground });
}
// The slab other depths (the universes' flat ground is 8): one voxel, the crust, one off the grid, and a ball pressed through it.
for (const depth of [1, 8, 13]) CASES.push({ lump: 0, shape: 'ball', ground: true, depth });
CASES.push({ lump: 64, shape: 'ball', ground: true, depth: 3 });

test('every clay world equals a dense stamp at D = 7 and 8, voxel by voxel', () => {
  // At D = 7 the slab reaches the floor; D = 8 has air under it, and its bottom
  // off the grid above level 6, which buildClay's own slab builder must get right.
  for (const D of [7, 8]) for (const { lump, shape, ground, depth } of CASES){
    if (D === 8 && !ground) continue;
    // clayDesc refuses D < 8, which isn't this test's business: the rule doesn't care.
    const d = { kind: 'clay', D, lump, shape, ground, ...(depth ? { depth } : {}) }, occ = stamp(D, lump, shape, ground, depth), R = 2 ** D;
    const { store, root } = buildClay(d);
    let solid = 0;
    for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){
      const v = occ[x + R * (y + R * z)], at = `(${x},${y},${z}) of ${JSON.stringify({ lump, shape, ground })}`;
      assert.equal(clayVoxel(d, x, y, z), v, `clayVoxel at ${at}`);
      assert.equal(store.query(root, D, x, y, z), v ? 1 : 0, `the DAG at ${at}`);
      if (v) solid++;
    }
    assert.equal(createCounts(store).of(root), solid, 'the counts');
  }
});

test('the cell test never contradicts a voxel inside it (D = 8, every level)', () => {
  // The dense test sees the result; this sees the claims along the way. A cell
  // said to be all-solid or all-empty must be, or fromField would quietly fill it.
  for (const { lump, shape, ground, depth } of CASES){
    const d = clayDesc({ D: 8, lump, shape, ground, depth }), cell = clayCell(d), R = 256;
    for (let k = 1; k <= 8; k++){
      const s = 2 ** k, n = R / s;
      for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++){
        const v = cell(k, x, y, z);
        if (v === -1) continue;
        // Its corners and centre are enough to catch a wrong claim about a box or a ball's cell.
        for (const [a, b, e] of [[0, 0, 0], [s - 1, 0, 0], [0, s - 1, 0], [0, 0, s - 1], [s - 1, s - 1, s - 1], [s >> 1, s >> 1, s >> 1]])
          assert.equal(clayVoxel(d, x * s + a, y * s + b, z * s + e) ? 1 : 0, v, `cell k=${k} (${x},${y},${z}) of ${clayParam(d)}`);
      }
    }
  }
});

test('deep worlds cost what the plan says: one path a level', () => {
  const nodesAt = (over, D) => { const b = buildClay(clayDesc({ ...over, D })); return { nodes: b.store.size, b }; };
  // A flat world is one node a level however deep. realtimecsg.md §11.4's table.
  for (const D of [12, 16, 20, 24, 28]){
    const { nodes, b } = nodesAt({ lump: 0, ground: true }, D);
    assert.equal(nodes, D, `flat at D = ${D}`);
    assert.equal(createCounts(b.store).of(b.root), 2 ** (2 * D + 6), `flat at D = ${D}: a slab 64 deep`);
  }
  // Two more levels are the same lump with two more nodes on each of its eight paths down at most.
  for (const shape of ['ball', 'block']){
    const a = nodesAt({ lump: 256, shape }, 16), e = nodesAt({ lump: 256, shape }, 20);
    assert.ok(e.nodes - a.nodes <= 4 * 8, `${shape}: D = 20 has ${e.nodes - a.nodes} more nodes than D = 16`);
    assert.equal(createCounts(a.b.store).of(a.b.root), createCounts(e.b.store).of(e.b.root), `${shape}: the same voxels at any depth`);
  }
  // A block's faces lie on the grid, so it's nothing but those paths.
  assert.ok(nodesAt({ lump: 1024, shape: 'block' }, 20).nodes < 200, 'a block has more nodes than its paths');
});

test('an empty world is an empty root, and the streamer takes it', () => {
  const d = clayDesc({ lump: 0, ground: false }), { store, root } = buildClay(d);
  assert.equal(root, EMPTY);
  assert.equal(createCounts(store).of(root), 0);
  const sel = selectChunks(createWorld(store, root, d.D), [1, 1, 1]);
  assert.equal(sel.nodes.size, 0);
  assert.equal(sel.root, null);
});

test('the lump is at the centre and the chunks hold it, at D = 20', () => {
  // The world is far too big to stamp. Expanding the chunks round the centre at
  // lod 0 finds every cubes' worth of surface, so the walk reached the right place.
  const d = clayDesc({ lump: 64, shape: 'block', D: 20 }), { store, root } = buildClay(d), counts = createCounts(store);
  assert.equal(counts.of(root), 64 ** 3);
  const c = 2 ** 19, out = [];
  for (const cz of [c / 64 - 1, c / 64]) for (const cy of [c / 64 - 1, c / 64]) for (const cx of [c / 64 - 1, c / 64])
    out.push(expandChunk(store, root, 20, { lod: 0, cx, cy, cz }, { counts, lodRule: 'any', seams: true }).count);
  assert.equal(out.reduce((a, b) => a + b), 6 * 62 * 62 + 12 * 62 + 8, 'the surface of a 64³ block, in voxels shown');
  assert.equal(expandChunk(store, root, 20, { lod: 0, cx: c / 64 + 1, cy: c / 64, cz: c / 64 }, { counts, lodRule: 'any', seams: true }).count, 0);
  const placed = clayPlace(d);
  assert.deepEqual(placed.lo, [c - 32, c - 32, c - 32]);
  assert.deepEqual(placed.hi, [c + 32, c + 32, c + 32]);
});

test('ids stay children-first, and pruning changes nothing', () => {
  const b = buildClay(clayDesc({ D: 12, lump: 256, ground: true }));
  for (let id = FIRST_NODE; id < FIRST_NODE + b.store.size; id++) for (let o = 0; o < 8; o++)
    assert.ok(b.store.child(id, o) < id, `a child of ${id} isn't below it`);
  const p = pruneWorld(b.store, b.root), a = createCounts(b.store).of(b.root);
  assert.equal(createCounts(p.store).of(p.root), a);
  // The build makes only what it uses, except the solids below the largest it asked for.
  assert.ok(p.store.size <= b.store.size);
  assert.ok(createClasses(p.store, OH48).size > 0);
});

test('the colour field: clay above the plane, ground below, from the descriptor alone', () => {
  const d = clayDesc({ D: 12, lump: 64, ground: true }), f = clayColour(d, rgb8), g = colourOf(d), c = 2 ** 11;
  const red = v => v & 255;
  assert.ok(red(f(c + 0.5, c + 8.5, c + 0.5)) > 150, 'clay is the warm one');
  assert.ok(red(f(c + 0.5, c - 8.5, c + 0.5)) < 140, 'the ground is the cool one');
  for (let i = 0; i < 200; i++){
    const x = 2000 + i * 3.5, y = c - 100 + i, z = 2000 + i * 1.5;
    assert.equal(g(x, y, z), f(x, y, z), 'colourOf isn\'t the same field');
    assert.equal(f(x, y, z), f(Math.floor(x) + 0.5, y, Math.floor(z) + 0.5), 'a voxel has more than one colour');
  }
  // With no ground, a voxel below the plane is clay: a floating lump straddles it.
  const off = clayColour(clayDesc({ D: 12, lump: 64 }), rgb8);
  assert.ok(red(off(c + 0.5, c - 8.5, c + 0.5)) > 150);
});

test('the descriptor and the permalink', () => {
  assert.deepEqual(clayDesc(), { D: 20, lump: 256, shape: 'ball', ground: false, kind: 'clay' });
  for (const over of [{}, { D: 12, lump: 0, ground: true }, { D: 16, lump: 1024, shape: 'block' }, { D: 14, lump: 64, ground: true }]){
    const d = clayDesc(over);
    assert.deepEqual(clayFromParam(clayParam(d)), d);
  }
  assert.equal(clayParam(clayDesc()), '20,256,ball,0');
  // Short links read as the defaults.
  assert.deepEqual(clayFromParam('16'), clayDesc({ D: 16 }));
  for (const bad of [{ D: 7 }, { D: CLAY_LIMITS.D[1] + 1 }, { D: 12.5 }, { lump: 100 }, { lump: -64 }, { shape: 'torus' }, { D: 8, lump: 256 }])
    assert.throws(() => clayDesc(bad), /clay:/, JSON.stringify(bad));
  // The slab's depth: left out at 64, so every descriptor before it is the same object.
  assert.deepEqual(clayDesc({ lump: 0, ground: true, depth: 64 }), clayDesc({ lump: 0, ground: true }), 'depth 64 is the default, left out');
  assert.equal(clayDesc({ D: 8, lump: 0, ground: true, depth: 8 }).depth, 8);
  for (const depth of [0, -8, 2.5, 129]) assert.throws(() => clayDesc({ D: 8, lump: 0, ground: true, depth }), /clay:/, `depth ${depth}`);
});
