/* Step 6's attribute words (docs/attrs-plan.md, "The checks"): the word's
   layout (attr-core.js), the colour fields (colours.js, shapes.mjs), and
   expandChunk's words against a dense oracle.

   The oracle shares nothing with the DAG walk: it scans a dense occupancy
   in raster order, groups voxels by coarse cell (and by sub-cell at the
   mean's floor) with shifts, and quantizes with its own formula. Its sums
   are of integers (counts times 8-bit channels), exact in a double, so
   the two sides must agree word for word, not just closely. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createCounts } from '../dag-core.js';
import { expandWorld, expandChunk, mortonXYZ, cellOf } from '../chunk-core.js';
import { packAttr, attrRGB, attrOf8, to6, rgb8, ATTR_RESERVED, ATTR_COLOUR } from '../attr-core.js';
import { colourOf, rowColour } from '../colours.js';
import { SHAPES, denseShape, colourFieldOf } from '../experiments/shapes.mjs';
import { loadTestbed, rowsOf, denseOf } from '../experiments/testbed-corpus.mjs';

const bytesOf = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

test('word: layout A, all 2^18 colours round-trip, reserved bits stay zero', () => {
  assert.equal(ATTR_COLOUR, 0x00fcfcfc);
  assert.equal(ATTR_RESERVED, 0xff030303);
  for (let r = 0; r < 64; r++) for (let g = 0; g < 64; g++) for (let b = 0; b < 64; b++){
    const w = packAttr(r, g, b);
    if ((w & ATTR_RESERVED) !== 0) assert.fail(`reserved bits set in ${w.toString(16)}`);
    const [r2, g2, b2] = attrRGB(w);
    if (r2 !== r || g2 !== g || b2 !== b) assert.fail(`${r},${g},${b} came back ${r2},${g2},${b2}`);
  }
  // As RGBA8 bytes, little-endian: colour in the high 6 bits of R, G, B.
  const bytes = new Uint8Array(Uint32Array.of(packAttr(63, 1, 32)).buffer);
  assert.deepEqual([...bytes], [252, 4, 128, 0]);
  // Readers ignore the reserved bits.
  assert.deepEqual(attrRGB(packAttr(5, 6, 7) | ATTR_RESERVED), [5, 6, 7]);
});

test('word: 8-bit to 6-bit is round to nearest, ends exact', () => {
  assert.equal(to6(0), 0); assert.equal(to6(255), 63);
  for (let v = 0; v <= 255; v++){
    const q = to6(v);
    // q is the nearest step: no other step is closer to v·63/255.
    assert.ok(Math.abs(q - v * 63 / 255) <= 0.5 + 1e-12, `${v} → ${q}`);
  }
  assert.equal(to6(-3), 0); assert.equal(to6(300), 63);
  assert.equal(attrOf8(255, 0, 128), packAttr(63, 0, 32));
});

test('colour fields: shapes sample voxel centres the way denseShape does, rows are a field of position', () => {
  for (const shape of SHAPES){
    const D = 6, R = 64, f = colourFieldOf(shape, D);
    for (const [i, j, k] of [[0, 0, 0], [63, 63, 63], [17, 40, 5]]){
      const want = shape.colour((2 * i + 1) / R - 1, (2 * j + 1) / R - 1, (2 * k + 1) / R - 1);
      assert.equal(f(i + 0.5, j + 0.5, k + 0.5), want, `${shape.name} at ${i},${j},${k}`);
      assert.ok(Number.isInteger(want) && want >= 0 && want < 1 << 24);
    }
  }
  assert.equal(colourOf(null), null);
  assert.equal(colourOf({ kind: 'row', D: 8 })(3.5, 4.5, 5.5), rowColour(8)(3.5, 4.5, 5.5));
  assert.equal(colourOf({ kind: 'shape', name: 'torus', D: 7 })(9.5, 9.5, 9.5), colourFieldOf(SHAPES.find(s => s.name === 'torus'), 7)(9.5, 9.5, 9.5));
  assert.throws(() => colourOf({ kind: 'shape', name: 'nope', D: 7 }), /no shape/);
  assert.throws(() => colourOf({ kind: 'paint', D: 7 }), /unknown kind/);
});

/* ---- the oracle -----------------------------------------------------------
   The word of every occupied coarse cell at lod l, the mean descending m
   levels: voxels are grouped by their level-f sub-cell (f = max(0, l − m)),
   a sub-cell weighs its voxel count and is coloured at its centre, and the
   cell's word is the weighted mean, quantized. With m ≥ l the sub-cell is
   the voxel, so this is the plain mean of every voxel's colour. */
const q6 = v => Math.min(63, Math.max(0, Math.round(v * 63 / 255)));
function denseWords(occ, R, l, m, colour){
  const f = Math.max(0, l - m), N = R >> l, M = R >> f, sub = new Float64Array(M ** 3);
  for (let z = 0; z < R; z++) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++)
    if (occ[x + R * (y + R * z)]) sub[(x >> f) + M * ((y >> f) + M * (z >> f))]++;
  const acc = new Float64Array(4 * N ** 3), h = 2 ** f / 2, d = l - f;
  for (let z = 0; z < M; z++) for (let y = 0; y < M; y++) for (let x = 0; x < M; x++){
    const w = sub[x + M * (y + M * z)];
    if (!w) continue;
    const c = colour(x * 2 ** f + h, y * 2 ** f + h, z * 2 ** f + h), i = 4 * ((x >> d) + N * ((y >> d) + N * (z >> d)));
    acc[i] += w * (c & 255); acc[i + 1] += w * (c >> 8 & 255); acc[i + 2] += w * (c >> 16 & 255); acc[i + 3] += w;
  }
  const out = new Map();
  for (let i = 0; i < N ** 3; i++){
    const w = acc[4 * i + 3];
    if (w) out.set(i, (q6(acc[4 * i] / w) << 2 | q6(acc[4 * i + 1] / w) << 10 | q6(acc[4 * i + 2] / w) << 18) >>> 0);
  }
  return out;
}

// A per-voxel checker of two colours: the worst case for a sampled mean,
// since every 2³ block averages to the midpoint and no sample lands there.
const checker = (x, y, z) => ((Math.floor(x) + Math.floor(y) + Math.floor(z)) & 1) ? rgb8(250, 30, 10) : rgb8(10, 120, 250);

const cases = () => {
  const tb = loadTestbed(), row = rowsOf(tb).find(r => r.axis === 3);
  const shape = n => SHAPES.find(s => s.name === n);
  return [
    { label: 'sphere R=128', occ: denseShape(shape('sphere'), 128).occ, R: 128, colour: colourFieldOf(shape('sphere'), 7) },
    { label: 'gyroid R=128', occ: denseShape(shape('gyroid'), 128).occ, R: 128, colour: colourFieldOf(shape('gyroid'), 7) },
    { label: 'terrain R=128, checker', occ: denseShape(shape('terrain'), 128).occ, R: 128, colour: checker },
    { label: `row ${row.label} R=64`, occ: denseOf(tb, row.cfgFor(3), 3), R: 64, colour: rowColour(6) },
  ];
};

test('expandChunk: every word equals the dense oracle, tail included (lod 0–3, meanDepth 0–3)', () => {
  let words = 0, tailWords = 0, sampled = 0;
  for (const { label, occ, R, colour } of cases()){
    const s = createStore(), { root, D } = s.fromDense(occ, R), counts = createCounts(s);
    for (const [l, m] of [[0, 1], [1, 1], [2, 2], [3, 3], [2, 1], [3, 1], [3, 0], [2, 0]]){
      const rule = l ? 'adaptive' : 'any', N = R >> l, want = denseWords(occ, R, l, m, colour);
      const chunks = expandWorld(s, root, D, l, { lodRule: rule, counts, seams: true, colour, meanDepth: m });
      for (const c of chunks){
        assert.equal(c.attrs.length, c.records.length, `${label} lod ${l}: one word per record`);
        const o = c.origin.map(v => v / c.cellSize);
        c.records.forEach((r, j) => {
          const [x, y, z] = mortonXYZ(cellOf(r)), k = (o[0] + x) + N * ((o[1] + y) + N * (o[2] + z));
          if (c.attrs[j] !== want.get(k))
            assert.fail(`${label} lod ${l} meanDepth ${m}: cell ${k} has ${c.attrs[j].toString(16)}, oracle ${want.get(k)?.toString(16)}`);
          words++; if (j >= c.borderStart) tailWords++; if (m < l) sampled++;
        });
      }
    }
  }
  assert.ok(words > 200000 && tailWords > 1000 && sampled > 20000, `${words} words, ${tailWords} in tails, ${sampled} sampled`);
});

test('expandChunk: a colour adds words and changes nothing else', () => {
  for (const { label, occ, R, colour } of cases()){
    const s = createStore(), { root, D } = s.fromDense(occ, R), counts = createCounts(s);
    for (const l of [0, 2]){
      const opts = { lodRule: l ? 'adaptive' : 'any', counts, seams: true };
      const plain = expandWorld(s, root, D, l, opts), coloured = expandWorld(s, root, D, l, { ...opts, colour });
      assert.equal(plain.length, coloured.length);
      plain.forEach((c, i) => {
        assert.equal(c.attrs, undefined);
        assert.ok(bytesOf(c.records).equals(bytesOf(coloured[i].records)), `${label} lod ${l}: records moved`);
        for (const w of coloured[i].attrs) if (w & ATTR_RESERVED) assert.fail(`${label}: reserved bits in ${w.toString(16)}`);
      });
    }
  }
});

test('expandChunk: a coarse colour without counts is refused', () => {
  const s = createStore(), { root, D } = s.fromDense(denseShape(SHAPES[0], 64).occ, 64);
  assert.throws(() => expandChunk(s, root, D, { lod: 1 }, { colour: checker }), /needs opts.counts/);
  assert.equal(expandChunk(s, root, D, { lod: 0 }, { colour: checker }).attrs.length > 0, true);
});
