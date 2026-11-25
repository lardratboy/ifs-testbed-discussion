"""The reader's fixtures, written by the real OpenVDB, and what that library
reads back from each of them: the oracle vdb/test/vdb-core.test.js holds our
reader to. It runs inside Blender, the one copy of OpenVDB on this machine
(Blender 4.0's pyopenvdb is OpenVDB 10.0, file format 224):

  /Applications/Blender.app/Contents/MacOS/Blender -b --python vdb/test/make-fixtures.py

It writes into vdb/test/fixtures/:

  pyvdb-grids.vdb     grids made by pyopenvdb: a level-set sphere at full
                      precision and the same sphere saved as half; a fog
                      volume with constant regions (tiles), a Cd colour grid
                      beside it, a double, an int32, a bool and a half vec3d
                      grid, one with a different voxel size, one turned by an
                      affine map, one with a root-level tile and leaves on
                      both sides of a root boundary. OpenVDB's own default
                      compression: Blosc (LZ4, byte shuffle) + active mask.
  blender-smoke-zip.vdb, -blosc.vdb, -none.vdb
                      one frame of a tiny Blender smoke and fire sim (a
                      fluid domain of 20, 20 and 8 voxels), cached as
                      OpenVDB with zlib at 32 bits, Blosc at 16 (half) and
                      no compression at 16 (no active-mask
                      compression either, so every internal node's 32,768
                      or 4,096 tile values are written): what Blender itself writes, with
                      the colour as three float grids (color_r, _g, _b).

and beside each a <file>.dump.json.gz: per grid its type, class, half flag,
background, transform (indexToWorld of four points) and every value
pyopenvdb's iterAllValues gives (tiles with their boxes, and every voxel of
every leaf, active or not). The fixtures are small on purpose (the largest
is ~0.7 MB); the sims are deterministic for a given Blender, but nothing
depends on regenerating them byte for byte: the dumps come with them.
"""
import bpy, os, sys, glob, json, gzip, struct, base64, shutil, tempfile
import numpy as np
import pyopenvdb as vdb

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'fixtures')
os.makedirs(OUT, exist_ok=True)


def comps(g):
    return 3 if g.valueTypeName.startswith('vec3') else 1


def dump(path):
    """Everything pyopenvdb reads back from `path`, as JSON."""
    grids, meta = vdb.readAll(path)
    out = {'file': os.path.basename(path), 'library': list(vdb.LIBRARY_VERSION), 'meta': {k: str(v) for k, v in meta.items()}, 'grids': []}
    for g in grids:
        n = comps(g)
        tiles, leaves, quiet = [], {}, 0
        bgv = [float(x) for x in (g.background if n == 3 else [g.background])]
        for it in g.citerAllValues():
            v = it.value
            vals = list(v) if n == 3 else [v]
            vals = [float(x) for x in vals]
            if it.depth < 3:
                # Inactive tiles at the background are every empty slot of every
                # internal node: counted, not listed (the test holds the rest to it).
                if not it.active and vals == bgv:
                    quiet += 1
                    continue
                tiles.append({'depth': it.depth, 'min': list(it.min), 'max': list(it.max), 'active': bool(it.active), 'value': vals})
                continue
            x, y, z = it.min
            o = (x & ~7, y & ~7, z & ~7)
            L = leaves.get(o)
            if L is None:
                L = leaves[o] = {'active': [0] * 512, 'values': [0.0] * (512 * n), 'seen': 0}
            i = ((x & 7) << 6) | ((y & 7) << 3) | (z & 7)
            L['active'][i] = 1 if it.active else 0
            L['values'][n * i:n * i + n] = vals
            L['seen'] += 1
        leafList = []
        # float32 is exact for every grid but a full-precision double or vec3d one.
        wide = g.valueTypeName in ('double', 'vec3d', 'int64') and not g.saveFloatAsHalf
        fmt = 'd' if wide else 'f'
        for o in sorted(leaves):
            L = leaves[o]
            assert L['seen'] == 512, (g.name, o, L['seen'])
            bits = bytearray(64)
            for i, a in enumerate(L['active']):
                if a:
                    bits[i >> 3] |= 1 << (i & 7)
            leafList.append({'origin': list(o), 'active': base64.b64encode(bytes(bits)).decode(),
                             'values': base64.b64encode(struct.pack('<%d%s' % (len(L['values']), fmt), *L['values'])).decode()})
        T = g.transform
        bg = g.background
        out['grids'].append({
            'name': g.name, 'valueType': g.valueTypeName, 'class': str(g.gridClass), 'half': bool(g.saveFloatAsHalf),
            'background': [float(x) for x in (bg if n == 3 else [bg])],
            'activeVoxels': g.activeVoxelCount(), 'leafCount': g.leafCount(),
            'voxelSize': list(T.voxelSize()),
            'indexToWorld': [list(T.indexToWorld(p)) for p in [(0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1)]],
            'meta': {k: (list(v) if isinstance(v, tuple) else v) for k, v in g.metadata.items() if isinstance(v, (int, float, str, bool, tuple))},
            'tiles': tiles, 'quietTiles': quiet, 'valueBytes': 8 if wide else 4, 'leaves': leafList,
        })
    with gzip.open(path + '.dump.json.gz', 'wt') as f:
        json.dump(out, f, separators=(',', ':'))
    print('DUMPED', os.path.basename(path), [(g['name'], g['valueType'], len(g['leaves']), len(g['tiles'])) for g in out['grids']])


def pyvdb_grids():
    rng = np.random.default_rng(7)
    grids = []
    # A level set, at full precision and as half.
    ls = vdb.createLevelSetSphere(radius=6.0, center=(1.0, 2.0, 3.0), voxelSize=0.5, halfWidth=3.0)
    ls.name = 'sphere'
    grids.append(ls)
    lh = ls.deepCopy(); lh.name = 'sphere_half'; lh.saveFloatAsHalf = True
    grids.append(lh)
    # A fog volume: two blobs of noisy density, a solid block of 1.0 that
    # becomes tiles (copyFromArray with a tolerance prunes constant leaves),
    # zero around them; across a root boundary in y (4096) and below zero in x.
    X, Y, Z = 28, 40, 24
    i, j, k = np.meshgrid(np.arange(X), np.arange(Y), np.arange(Z), indexing='ij')
    d = np.zeros((X, Y, Z), np.float32)
    for c, r in [((8, 10, 9), 7.0), ((18, 28, 13), 8.5)]:
        q = np.sqrt((i - c[0]) ** 2 + (j - c[1]) ** 2 + (k - c[2]) ** 2)
        d = np.maximum(d, np.clip(1.0 - q / r, 0, 1) * (0.6 + 0.4 * rng.random((X, Y, Z))))
    d[12:28, 0:16, 8:24] = 1.0   # 16 x 16 x 16: aligned to 8 after the offset below, so leaves prune to tiles
    d = d.astype(np.float32)
    fog = vdb.FloatGrid(); fog.name = 'density'; fog.gridClass = vdb.GridClass.FOG_VOLUME
    fog.copyFromArray(d, ijk=(-20, 4080, -8), tolerance=0.0)
    fog.transform = vdb.createLinearTransform(voxelSize=0.25); fog.transform.translate((1.5, -2.0, 0.75))
    grids.append(fog)
    cd = np.stack([np.clip(i / X, 0, 1), np.clip(j / Y, 0, 1), np.clip(0.2 + 0.6 * rng.random((X, Y, Z)), 0, 1)], -1).astype(np.float32)
    cd[d == 0] = 0
    col = vdb.Vec3SGrid(); col.name = 'Cd'
    col.copyFromArray(cd, ijk=(-20, 4080, -8), tolerance=(0, 0, 0))
    col.transform = fog.transform.deepCopy()
    grids.append(col)
    # A double grid on a coarser voxel (0.5 against 0.25), the same world box.
    t = (np.arange(14)[:, None, None] + np.arange(20)[None, :, None] * 0.5 + np.arange(12)[None, None, :] * 0.25).astype(np.float64)
    tg = vdb.DoubleGrid(); tg.name = 'temperature'
    tg.copyFromArray(t, ijk=(-10, 2040, -4), tolerance=0.0)
    tg.transform = vdb.createLinearTransform(voxelSize=0.5); tg.transform.translate((1.5, -2.0, 0.75))
    grids.append(tg)
    # An int32 grid, a bool grid, a half vec3d grid, with values on and off.
    ig = vdb.Int32Grid(); ig.name = 'ids'
    ig.copyFromArray((np.arange(10 * 9 * 11).reshape(10, 9, 11) % 7 - 3).astype(np.int32), ijk=(3, -5, 7), tolerance=0)
    grids.append(ig)
    bg = vdb.BoolGrid(); bg.name = 'mask'
    bg.copyFromArray((rng.random((17, 9, 13)) < 0.4), ijk=(-4, 0, 2))
    grids.append(bg)
    vg = vdb.Vec3DGrid(); vg.name = 'vel'; vg.saveFloatAsHalf = True
    vg.copyFromArray(rng.normal(size=(9, 12, 10, 3)).astype(np.float64), ijk=(0, 0, 0), tolerance=(0, 0, 0))
    grids.append(vg)
    # A grid turned by an affine map (a rotation about y, a scale, a move).
    a, s = 0.6, 0.3
    M = [[s * np.cos(a), 0, -s * np.sin(a), 0], [0, s, 0, 0], [s * np.sin(a), 0, s * np.cos(a), 0], [2.0, 1.0, -3.0, 1]]
    tw = vdb.createLevelSetSphere(radius=1.5, center=(0, 0, 0), voxelSize=0.3, halfWidth=2.0)
    tw.name = 'turned'
    tw.transform = vdb.createLinearTransform(M)
    grids.append(tw)
    # A root tile (a whole 4096^3 block, active) and a few voxels beside it in another root child.
    rt = vdb.FloatGrid(); rt.name = 'roottile'
    rt.fill(min=(0, 0, 0), max=(4095, 4095, 4095), value=0.5, active=True)
    acc = rt.getAccessor()
    for p, v in [((4100, 3, 5), 1.0), ((4101, 3, 5), 2.0), ((-1, -1, -1), 3.0)]:
        acc.setValueOn(p, v)
    grids.append(rt)
    path = os.path.join(OUT, 'pyvdb-grids.vdb')
    vdb.write(path, grids=grids, metadata={'creator': 'vdb/test/make-fixtures.py', 'note': 'fixtures'})
    dump(path)


def smoke(comp, depth, res, name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_cube_add(size=2, location=(0, 0, 0)); dom = bpy.context.object
    m = dom.modifiers.new('fluid', 'FLUID'); m.fluid_type = 'DOMAIN'
    s = m.domain_settings; s.domain_type = 'GAS'; s.resolution_max = res
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.3, location=(0.1, -0.4, -0.2)); fl = bpy.context.object
    f = fl.modifiers.new('fluid', 'FLUID'); f.fluid_type = 'FLOW'
    fs = f.flow_settings; fs.flow_type = 'BOTH'; fs.flow_behavior = 'INFLOW'; fs.smoke_color = (0.9, 0.3, 0.1)
    tmp = tempfile.mkdtemp()
    s.cache_directory = tmp; s.cache_type = 'MODULAR'; s.cache_data_format = 'OPENVDB'
    s.openvdb_cache_compress_type = comp
    s.openvdb_data_depth = depth
    s.cache_frame_start = 1; s.cache_frame_end = 6
    with bpy.context.temp_override(scene=bpy.context.scene, active_object=dom, object=dom):
        bpy.ops.fluid.bake_data()
    src = sorted(glob.glob(tmp + '/**/*.vdb', recursive=True))[-1]
    path = os.path.join(OUT, name)
    shutil.copyfile(src, path)
    shutil.rmtree(tmp)
    dump(path)


pyvdb_grids()
smoke('ZIP', '32', 20, 'blender-smoke-zip.vdb')
smoke('BLOSC', '16', 20, 'blender-smoke-blosc.vdb')
smoke('NONE', '16', 8, 'blender-smoke-none.vdb')
