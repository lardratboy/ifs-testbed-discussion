/* vdb-core.js against OpenVDB 10's reading of files that aren't committed
   (their licences are unknown, and they're large): OpenVDB's own samples,
   among them bunny_cloud.vdb, file format 220, which only OpenVDB 12 and
   older read, and a Houdini cache. dump-sample.py writes the oracle in
   Blender. Skipped unless both directories are named:

     VDB_SAMPLES=~/Downloads VDB_ORACLES=<dir> node --test vdb/test/samples.test.js

   Every active voxel and tile must be the reader's (value ===, active), the
   count of active voxels and leaves its, and where the oracle has the whole
   active bounding box (copyToArray), every voxel of it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, openSync, readSync, closeSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const R = await import(join(HERE, '..', 'vdb-core.js'));
const SAMPLES = process.env.VDB_SAMPLES, ORACLES = process.env.VDB_ORACLES;
const skip = !SAMPLES || !ORACLES ? 'VDB_SAMPLES and VDB_ORACLES not set' : false;

function fileSrc(path){
  const fd = openSync(path, 'r'), size = statSync(path).size;
  return { size, read: async (o, n) => { const b = new Uint8Array(Math.min(n, size - o)); readSync(fd, b, 0, b.length, o); return b; }, close: () => closeSync(fd) };
}
const typed = (path, T) => { const b = readFileSync(path); return new T(b.buffer, b.byteOffset, b.length / T.BYTES_PER_ELEMENT); };

test('samples: every voxel OpenVDB 10 reads, as the reader reads it', { skip }, async t => {
  const dirs = readdirSync(ORACLES).filter(d => d.endsWith('.oracle') && existsSync(join(SAMPLES, d.slice(0, -7))));
  assert.ok(dirs.length, `no oracle in ${ORACLES} has its file in ${SAMPLES}`);
  for (const d of dirs){
    const file = d.slice(0, -7), src = fileSrc(join(SAMPLES, file));
    try {
      const vf = await R.inspectVdb(src);
      for (const j of readdirSync(join(ORACLES, d)).filter(f => f.endsWith('.json'))){
        const O = JSON.parse(readFileSync(join(ORACLES, d, j), 'utf8')), what = `${file} ${O.name}`;
        const info = vf.grids.find(g => g.name === O.name);
        assert.ok(info, `${what}: not found`);
        const tr = await R.readGrid(src, vf, info), comps = tr.comps, out = new Float64Array(comps);
        assert.equal(tr.leafCount, O.leafCount, `${what}: leaves`);
        const C = typed(join(ORACLES, d, O.name + '.on.i32'), Int32Array), V = typed(join(ORACLES, d, O.name + '.on.f32'), Float32Array);
        assert.equal(C.length / 6, O.entries, `${what}: the oracle's entries`);
        let voxels = 0;
        for (let e = 0; e < O.entries; e++){
          const lo = [C[6 * e], C[6 * e + 1], C[6 * e + 2]], hi = [C[6 * e + 3], C[6 * e + 4], C[6 * e + 5]];
          voxels += (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1);
          // A voxel, or a tile's corners and middle.
          const pts = lo.every((v, a) => v === hi[a]) ? [lo] : [lo, hi, lo.map((v, a) => Math.floor((v + hi[a]) / 2))];
          for (const p of pts){
            if (tr.probe(p[0], p[1], p[2], out) !== 1) assert.fail(`${what}: (${p}) not active`);
            for (let k = 0; k < comps; k++) if (Math.fround(out[k]) !== V[comps * e + k]) assert.fail(`${what}: (${p})[${k}] is ${out[k]}, not ${V[comps * e + k]}`);
          }
        }
        assert.equal(voxels, O.activeVoxels, `${what}: active voxels`);
        let dense = 0;
        if (O.dense){
          const A = typed(join(ORACLES, d, O.name + '.dense.f32'), Float32Array), [x0, y0, z0] = O.lo, [x1, y1, z1] = O.hi;
          let i = 0;
          for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++, i += comps){
            tr.probe(x, y, z, out);
            for (let k = 0; k < comps; k++) if (Math.fround(out[k]) !== A[i + k]) assert.fail(`${what}: (${x}, ${y}, ${z})[${k}] is ${out[k]}, not ${A[i + k]} (dense)`);
          }
          dense = i / comps;
        }
        t.diagnostic(`${what}: file format ${vf.version}, ${O.entries.toLocaleString('en-US')} active entries${dense ? `, ${dense.toLocaleString('en-US')} voxels of its box` : ''}, all OpenVDB ${O.library.join('.')}'s`);
      }
    } finally { src.close(); }
  }
});
