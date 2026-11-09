/* A real game asset (glTF binary) to world files: docs/colororgeneralfields.md
   §3, with an asset in place of the sketch's stand-ins. Not the engine.

     node experiments/mesh-vdag.mjs <asset.glb> [--D=8,10,12] [--mode=conservative|centres] [--out=dir] [--name=…]

   Writes <out>/<name>-d<D>.vdag for each D (one world each, shape only) and
   <out>/<name>-d<D>-front.png, -side.png: the voxels seen along −z and −x,
   each coloured from the asset's base-colour texture by the nearest triangle,
   which is what a baked word would hold. <out> defaults to the asset's folder
   (the folder above it if the .glb sits in one called source/).

   Why the files carry no colour: a world file's colour is a name resolved by
   colours.js (vdag-core.js's header), and baked words aren't in the format
   yet (binaryoutput §6; colororgeneralfields §4 and §7). The previews show
   what the bake gives, so the format question can be decided against a real
   asset.

   What a real asset brought that the stand-ins didn't (the first one tried:
   21,333 triangles from Blender's glTF exporter):
     1. Vertices split at UV seams. Welded by exact position first, or every
        seam is a boundary edge and the whole body is "open".
     2. Holes. The body had 25 small boundary loops (the largest 2% of its
        height) and 16 non-manifold edges, so the sketch's rule (a boundary
        edge makes a component surface only) made it a hollow shell. Here a
        component is capped instead: the edges whose signed uses don't cancel
        are its boundary as a chain, each connected group of them gets a cone
        from its centroid, and body + caps is then a cycle, whose crossing
        count is path independent, so the winding number is exact again. A cap
        decides what's inside but is never drawn as surface (M.cap in
        mesh-core.mjs). This is the flat patch a modeller would put over the
        hole; the generalized winding number would fill it more smoothly.
     3. Decals: small flat pieces (zero volume) laid on the body. A component
        is solid only if, capped, its volume is at least 1% of its own box's
        and its caps are under 5% of its area; anything else is surface only.
   The asset's up is +y and its front +z, as glTF and Blender export them.

   The pieces (the reader, the analysis, the bake, the previews) live in
   mesh-asset.mjs, shared with label-mesh.mjs. */
import fs from 'node:fs';
import path from 'node:path';
import { createCounts, prune } from '../dag-core.js';
import { writeVdag, readVdag } from '../vdag-core.js';
import { voxelize, denseOracle } from './mesh-core.mjs';
import { readGlb, analyse, place, sampler, cutouts, baker, preview, VIEWS } from './mesh-asset.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const a = args.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const file = args.find(a => !a.startsWith('--'));
if (!file){ console.error('usage: node experiments/mesh-vdag.mjs <asset.glb> [--D=8,10,12] [--mode=conservative|centres] [--out=dir]'); process.exit(1); }
const DEPTHS = opt('D', '8,10,12').split(',').map(Number), MODE = opt('mode', 'conservative');
const dir = path.dirname(path.resolve(file)), OUT = path.resolve(opt('out', path.basename(dir) === 'source' ? path.dirname(dir) : dir));
// A generator's hash or UUID for a file name (Tripo's) says nothing: the
// asset's folder names it instead. --name= overrides both.
const BASE = path.basename(file).replace(/\.glb$/i, ''), HASHY = /^[0-9a-f-]{16,}$/i.test(BASE);
const NAME = opt('name', HASHY ? path.basename(OUT) : BASE);
const SLUG = NAME.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const fmt = (x, d = 0) => x.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const say = s => console.log(s);

/* ---- run ------------------------------------------------------------------------------------ */
const t0 = performance.now(), G = readGlb(file), A = analyse(G);
say(`# ${NAME}\n`);
say(`${fmt(A.nt)} triangles (${G.meshes} meshes, ${G.instances} placed), ${fmt(A.nv)} vertices after welding, ${fmt(A.comps.length)} components${G.generator ? ` (${G.generator})` : ''}${G.CO ? ', vertex colours' : ''}.`);
say(`${G.materials.length} materials, ${G.materials.filter(m => m.image).length} textured (${[...new Set(G.materials.filter(m => m.image).map(m => `${m.image.w}²`))].join(', ')}), ${G.materials.filter(m => m.mask).length} alpha cutouts${G.materials.some(m => m.mask) ? ` (${G.materials.filter(m => m.mask).map(m => m.name).join(', ')})` : ''}.\n`);
say('| component | triangles | open edges | non-manifold | boundary loops | caps | cap area / area | volume / box | kind |');
say('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
// The largest dozen, then the rest in a line: a level has thousands.
A.comps.slice(0, 12).forEach((c, i) => {
  const box = c.hi.reduce((p, h, k) => p * Math.max(h - c.lo[k], 1e-12), 1);
  say(`| ${i + 1} | ${fmt(c.tris.length)} | ${c.open} | ${c.nonManifold} | ${c.loops} | ${c.caps.length} | ${fmt(100 * c.capArea / c.area, 2)}% | ${fmt(Math.abs(c.vol) / box, 3)} | ${c.solid ? (c.sign < 0 ? 'solid (inside out)' : 'solid') : 'surface'} |`);
});
if (A.comps.length > 12){
  const rest = A.comps.slice(12), solid = rest.filter(c => c.solid);
  say(`| ${fmt(rest.length)} more | ${fmt(rest.reduce((a, c) => a + c.tris.length, 0))} | ${fmt(rest.reduce((a, c) => a + c.open, 0))} | ${fmt(rest.reduce((a, c) => a + c.nonManifold, 0))} | | | | | ${fmt(solid.length)} solid, ${fmt(rest.length - solid.length)} surface |`);
}
say(`\nIn all: ${fmt(A.comps.filter(c => c.solid).length)} solid components (${fmt(A.comps.filter(c => c.solid).reduce((a, c) => a + c.tris.length, 0))} triangles), ${fmt(A.comps.filter(c => !c.solid).length)} surface only.`);
say(`\nMode: ${MODE}. Out: ${OUT}\n`);
say('| D | side | build s | nodes (pruned) | solid voxels | file | written s | read back | previews s |');
say('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const D of DEPTHS){
  const M = place(G, A, D), sample = sampler(G, M);
  M.keep = cutouts(G, M, sample);
  const b = voxelize(M, D, MODE);
  if (D === 8){
    const want = denseOracle(M, 8, MODE), got = b.store.expand(b.root, 8);
    let diff = 0; for (let i = 0; i < want.length; i++) if (want[i] !== got[i]) diff++;
    if (diff) throw new Error(`D = 8: ${diff} voxels differ from the dense oracle`);
  }
  const { keys, map } = prune(b.store.snapshot().keys, [b.root]), root = map[b.root];
  // In front of the asset (+z), looking back along −z at the middle of its
  // box, far enough to see all of it: level with a tall asset, from above
  // (0.45 rad) a flat one such as a level.
  const side = M.side, e = M.hi.map((v, a) => v - M.lo[a]), c = M.lo.map((v, a) => v + e[a] / 2);
  // (A level at the tall asset's distance was a speck on screen, all coarse lods.)
  const tall = e[1] >= 0.5 * Math.max(e[0], e[2]), elev = tall ? 0.05 : 0.5, dist = tall ? 1.55 * Math.max(e[0], e[1]) + e[2] / 2 : 0.8 * Math.max(e[0], e[2]);
  const view = { eye: [c[0], c[1] + dist * Math.sin(elev), c[2] + dist * Math.cos(elev)], yaw: Math.PI, pitch: -elev };
  const t1 = performance.now();
  const bytes = await writeVdag([{ keys, root, D, name: `${NAME} (D = ${D})`, colour: null, view, source: null }]);
  const out = path.join(OUT, `${SLUG}-d${D}.vdag`);
  fs.writeFileSync(out, bytes);
  // Read back and written again: the writer's bytes depend only on the world,
  // so the same bytes mean the file holds this world, node for node.
  const t2 = performance.now(), { worlds: [back] } = await readVdag(bytes);
  const again = await writeVdag([{ keys: back.keys, root: back.root, D, name: back.name, colour: null, view: back.view, source: null }]);
  const voxels = createCounts(b.store).of(b.root), same = back.voxels === voxels && Buffer.compare(Buffer.from(again), Buffer.from(bytes)) === 0;
  const bake = baker(G, M, sample), store = b.store;
  for (const v of Object.keys(VIEWS)) fs.writeFileSync(path.join(OUT, `${SLUG}-d${D}-${v}.png`), preview(store, b.root, D, bake, v));
  const t3 = performance.now();
  say(`| ${D} | ${side} | ${fmt(b.ms / 1000, 1)} | ${fmt(keys.length / 9)} | ${fmt(voxels)} | ${fmt(bytes.length / 1024, 0)} KB | ${fmt((t2 - t1) / 1000, 1)} | ${same ? 'same' : '**differs**'} | ${fmt((t3 - t2) / 1000, 1)} |`);
}
if (DEPTHS.includes(8)) say(`\nD = 8 equals the dense oracle voxel for voxel (${MODE}).`);
say(`\n${fmt((performance.now() - t0) / 1000, 0)} s in all.`);
