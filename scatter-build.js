/* SCATTER BUILD: a scatter or lattice world built across module workers
   (docs/scatter-plan.md, decision 8; docs/lattice3d-plan.md). The page's
   side of buildScatter and buildLattice: the same two passes and the
   same merge (scatter-core's moreUntil, pickUnique, assignCells,
   mergePart; lattice-core's nextRange, pickCells, mergePart), with the
   work spread over scatter-worker.js threads:
     - for the scatter world, one worker builds the ground while the
       others run pass A over contiguous ranges of recipes;
     - pass B sends each recipe back to the worker that built it, which
       still holds its occupancy;
     - the main thread imports each worker's store (ground first, so ids
       stay children-first), grafts, and that's the world.
   The lattice world has no ground, and with axes 'traits' no pass A
   either (its cells don't need to be unique): pass B builds and places
   each cell, the cells dealt round the workers.

   The workers are short-lived: they're terminated once the world is
   built. The chunk pool's workers keep expanding the old world
   meanwhile, which the page keeps drawing.

   A build can be CANCELLED: `signal` (an AbortSignal) rejects the build
   with an AbortError and terminates its workers, wherever they are. The
   page does that when a newer world is asked for while one is building
   (dragging the lattice's R or size), so builds never queue up behind
   each other.

   Progress: onPhase(text, fraction), fraction in [0, 1] or null.

   Without workers (or if one fails) it falls back to buildScatter or
   buildLattice on the main thread, which is the same world, much slower.
   A cancelled build never falls back. */
import { createStore, EMPTY } from './dag-core.js';
import { scatterLayout, pickUnique, moreUntil, assignCells, mergePart, buildScatter, TABLE_WORDS } from './scatter-core.js';
import * as lattice from './lattice-core.js';

const abortError = () => new DOMException('the build was superseded', 'AbortError');
export const isAbort = e => e && e.name === 'AbortError';
export const PLACE_SLICE = 32768;

function spawn(){
  const w = new Worker(new URL('./scatter-worker.js', import.meta.url), { type: 'module' });
  let next = 0;
  const waiting = new Map();
  const ready = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('scatter worker startup timed out')), 10000);
    w.onmessage = ({ data }) => {
      if (data.ready){ clearTimeout(t); resolve(); return; }
      const p = waiting.get(data.id);
      waiting.delete(data.id);
      if (p) data.error ? p.reject(new Error(data.error)) : p.resolve(data);
    };
    w.onerror = e => { e.preventDefault(); clearTimeout(t); reject(new Error(e.message || 'scatter worker error')); for (const p of waiting.values()) p.reject(new Error('scatter worker error')); };
  });
  const ask = msg => new Promise((resolve, reject) => { const id = next++; waiting.set(id, { resolve, reject }); w.postMessage({ ...msg, id }); });
  return { ready, ask, close: () => w.terminate() };
}

export async function buildScatterInWorkers(desc, { workers = 4, onPhase = () => {}, signal = null } = {}){
  const isLattice = desc.kind === 'lattice';
  const fallback = () => isLattice ? lattice.buildLattice(desc, { onPhase }) : buildScatter(desc, { onPhase });
  if (signal?.aborted) throw abortError();
  if (!workers) return { ...fallback(), threads: 0 };
  const t0 = performance.now(), pool = Array.from({ length: workers + (isLattice ? 0 : 1) }, spawn);
  // Every wait races the signal, so a cancel doesn't wait for a worker.
  const cancelled = new Promise((_, reject) => signal?.addEventListener('abort', () => reject(abortError()), { once: true }));
  cancelled.catch(() => {});
  const wait = p => Promise.race([p, cancelled]);
  try {
    await wait(Promise.all(pool.map(p => p.ready)));
    return isLattice ? await latticeInWorkers(desc, pool, { t0, wait, onPhase })
                     : await scatterInWorkers(desc, pool, { t0, wait, onPhase });
  } catch (e){
    if (isAbort(e) || signal?.aborted) throw abortError();
    console.warn(`${desc.kind || 'scatter'}: workers failed, building on the main thread`, e);
    return { ...fallback(), threads: 0, fellBack: String(e.message || e) };
  } finally {
    for (const p of pool) p.close();
  }
}

async function scatterInWorkers(desc, pool, { t0, wait, onPhase }){
  const layout = scatterLayout(desc), N = layout.cells.length, [groundW, ...builders] = pool;
  onPhase(`ground and ${N} specimens on ${builders.length} threads`, 0);
  const groundP = groundW.ask({ type: 'ground', desc });
  // Pass A: contiguous ranges, one per builder; who built what, for pass B.
  const prints = [], owner = [];
  let picked = [];
  while (picked.length < N){
    const n0 = prints.length, n1 = moreUntil(n0, N, picked.length), per = Math.ceil((n1 - n0) / builders.length);
    const got = await wait(Promise.all(builders.map((b, k) => {
      const a = n0 + k * per, z = Math.min(n1, a + per);
      for (let n = a; n < z; n++) owner[n] = k;
      return a < z ? b.ask({ type: 'prints', desc, n0: a, n1: z }) : { prints: [] };
    })));
    for (const g of got) prints.push(...g.prints);
    picked = pickUnique(prints, N);
    onPhase(`fingerprinted ${prints.length} recipes, ${picked.length} of ${N} unique`, 0.7 * picked.length / N);
  }
  const tA = performance.now();
  // Pass B, each recipe on its builder; the ground's keys come in first.
  const jobs = assignCells(layout, picked);
  onPhase('placing', 0.7);
  const parts = builders.map((b, k) => b.ask({ type: 'place', desc, jobs: jobs.filter(j => owner[j.n] === k) }));
  const store = createStore(), ground = await wait(groundP), groundRoot = store.importKeys(ground.keys)[ground.root];
  const blocks = [], table = new Int32Array(TABLE_WORDS * N);
  for (const part of await wait(Promise.all(parts))) mergePart(store, layout, prints, table, blocks, part);
  const tB = performance.now();
  onPhase('grafting', 0.95);
  const root = store.graft(groundRoot, desc.D, Math.log2(desc.R), blocks);
  return { store, root, D: desc.D, table, layout, prints, picked, blocks: blocks.length, skipped: picked[N - 1] + 1 - N,
           nodes: store.size, threads: pool.length - 1, ms: { passA: tA - t0, passB: tB - tA, total: performance.now() - t0 } };
}

/* The lattice: pass A as the scatter's (random axes only), then pass B on
   whichever worker holds each recipe; trait cells are dealt round. Parts
   report as they land, so the progress moves during pass B too. */
async function latticeInWorkers(desc, pool, { t0, wait, onPhase }){
  const layout = lattice.latticeLayout(desc), N = layout.cells.length, label = `${N.toLocaleString()} specimens on ${pool.length} threads`;
  const owner = [], traits = desc.axes === 'traits', share = traits ? 0 : 0.6;
  let picked = [];
  onPhase(label, 0);
  if (traits){
    picked = lattice.traitPicks(N);
    for (let n = 0; n < N; n++) owner[n] = n % pool.length;
  } else {
    const prints = [];
    while (picked.length < N){
      const n0 = prints.length, n1 = lattice.nextRange(n0, N, picked.length), per = Math.ceil((n1 - n0) / pool.length);
      const got = await wait(Promise.all(pool.map((b, k) => {
        const a = n0 + k * per, z = Math.min(n1, a + per);
        for (let n = a; n < z; n++) owner[n] = k;
        return a < z ? b.ask({ type: 'prints', desc, n0: a, n1: z }) : { prints: [] };
      })));
      for (const g of got) for (const p of g.prints) prints.push(p);
      picked = lattice.pickCells(prints, N);
      onPhase(`${label}: fingerprinted ${prints.length.toLocaleString()} recipes, ${new Set(picked).size.toLocaleString()} of ${N.toLocaleString()} unique`,
              share * Math.min(1, picked.length / N));
    }
  }
  /* Pass B in slices of at most PLACE_SLICE cells, each worker's one after
     another, so the toast moves during a 128³ build rather than sitting
     at "placing", and each slice's job objects are made only when it's
     sent. Slices are merged as they land, in a fixed order (round r of
     every worker, then round r + 1), so the blocks reach graft() in the
     same order every time; with one slice a worker that is the order one
     message per worker gave. (The pruned world doesn't depend on the
     order, but the store graft() leaves behind does.) Merging as they
     land keeps the page's heap down: at 128³, holding every slice until
     the end, the heap reached 3 GB (docs/lattice3d-log.md §5). */
  const tA = performance.now(), mine = pool.map(() => []);
  for (let c = 0; c < N; c++) mine[owner[picked[c]]].push(c);
  const slices = mine.map(cs => Math.max(1, Math.ceil(cs.length / PLACE_SLICE))), total = slices.reduce((a, b) => a + b, 0);
  const order = [];
  for (let r = 0; r < Math.max(...slices); r++) for (let k = 0; k < pool.length; k++) if (r < slices[k]) order.push(k * 65536 + r);
  const store = createStore(), blocks = [], table = new Int32Array(TABLE_WORDS * N), landed = new Map();
  let done = 0, next = 0;
  onPhase(`${label}: placing`, share);
  const parts = pool.map(async (b, k) => {
    for (let s = 0; s < slices[k]; s++){
      const jobs = lattice.cellJobs(layout, picked, mine[k].slice(s * PLACE_SLICE, (s + 1) * PLACE_SLICE));
      landed.set(k * 65536 + s, await b.ask({ type: 'place', desc, jobs, last: s === slices[k] - 1 }));
      for (; next < order.length && landed.has(order[next]); next++){
        lattice.mergePart(store, layout, table, blocks, landed.get(order[next]));
        landed.delete(order[next]);
      }
      done++;
      onPhase(`${label}: placed ${Math.min(N, done * PLACE_SLICE).toLocaleString()} of ${N.toLocaleString()}`, share + (0.95 - share) * done / total);
    }
  });
  await wait(Promise.all(parts));
  if (next !== order.length) throw new Error(`lattice: ${order.length - next} parts not merged`);
  const tB = performance.now();
  onPhase(`${label}: grafting and pruning`, 0.95);
  const tC = performance.now(), world = lattice.pruneWorld(store, store.graft(EMPTY, desc.D, Math.log2(desc.B), blocks));
  return { store: world.store, root: world.root, D: desc.D, table, layout, picked, ...lattice.pickStats(picked), blocks: blocks.length, dropped: world.dropped,
           nodes: world.store.size, threads: pool.length, ms: { passA: tA - t0, passB: tB - tA, graft: performance.now() - tC, total: performance.now() - t0 } };
}
