"""What OpenVDB 10 (Blender's pyopenvdb) reads from .vdb files too big or too
foreign to commit: OpenVDB's own samples (bunny_cloud.vdb is file format
220, which OpenVDB 14 no longer reads), a Houdini cache. Each volume grid
gives, in <out>/<file>.oracle/:

  <grid>.json         its type, class, voxel and leaf counts, background,
                      active bounding box
  <grid>.on.i32       every active voxel or tile's (x, y, z) min corner and
                      max corner (six int32 each), from iterOnValues
  <grid>.on.f32       its value (float32, one a component)
  <grid>.dense.f32    every voxel of the active bounding box, x major, z
                      minor (copyToArray), when that's at most 2^28 values

vdb/test/samples.test.js holds vdb-core.js to it when VDB_SAMPLES names the
directory of the files and VDB_ORACLES the one of the dumps (bunny_cloud's
is 1 GB, so keep it out of the files' directory). Run in Blender:

  Blender -b --python vdb/test/dump-sample.py -- --out=<oracles> ~/Downloads/bunny_cloud.vdb …
"""
import sys, os, json
import numpy as np
import pyopenvdb as vdb

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
dest = next((a[6:] for a in args if a.startswith('--out=')), None)
files = [a for a in args if not a.startswith('--out=')]
if not dest:
    sys.exit('--out=<dir> names where the dumps go')
for path in files:
    out = os.path.join(dest, os.path.basename(path) + '.oracle')
    os.makedirs(out, exist_ok=True)
    grids, meta = vdb.readAll(path)
    for g in grids:
        if g.valueTypeName not in ('float', 'double', 'vec3s', 'vec3d', 'int32', 'bool'):
            print('SKIP', g.name, g.valueTypeName)
            continue
        n = 3 if g.valueTypeName.startswith('vec3') else 1
        corners, values = [], []
        for it in g.citerOnValues():
            corners.extend(it.min); corners.extend(it.max)
            v = it.value
            values.extend(list(v) if n == 3 else [v])
        np.asarray(corners, np.int32).tofile(os.path.join(out, g.name + '.on.i32'))
        np.asarray(values, np.float32).tofile(os.path.join(out, g.name + '.on.f32'))
        lo, hi = g.evalActiveVoxelBoundingBox()
        dims = [hi[a] - lo[a] + 1 for a in range(3)]
        dense = dims[0] * dims[1] * dims[2] * n <= 2 ** 28
        if dense:
            a = np.zeros(dims + ([3] if n == 3 else []), np.float32)
            g.copyToArray(a, ijk=lo)
            a.tofile(os.path.join(out, g.name + '.dense.f32'))
        bg = g.background
        info = {'name': g.name, 'valueType': g.valueTypeName, 'class': str(g.gridClass), 'activeVoxels': g.activeVoxelCount(),
                'leafCount': g.leafCount(), 'background': list(bg) if n == 3 else [bg], 'lo': list(lo), 'hi': list(hi), 'dense': dense,
                'entries': len(values) // n, 'library': list(vdb.LIBRARY_VERSION)}
        with open(os.path.join(out, g.name + '.json'), 'w') as f:
            json.dump(info, f)
        print('DUMPED', path, g.name, info['entries'], 'entries', 'dense' if dense else '')
