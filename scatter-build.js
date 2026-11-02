/* SCATTER BUILD: a scatter world built across module workers
   (docs/scatter-plan.md, decision 8). The page's side of buildScatter:
   the same two passes and the same merge (scatter-core's moreUntil,
   pickUnique, assignCells, mergePart), with the work spread over
   scatter-worker.js threads:
     - one worker builds the ground while the others run pass A over
       contiguous ranges of recipes;
     - pass B sends each recipe back to the worker that built it, which
       still holds its occupancy;
     - the main thread imports each worker's store (ground first, so ids
       stay children-first), grafts, and that's the world.
   The workers are short-lived: they're terminated once the world is
   built. The chunk pool's workers sit idle meanwhile (there is no world
   to expand yet), so this doesn't compete with them.

   Without workers (or if one fails) it falls back to buildScatter on the
   main thread, which is the same world, much slower. */
import { createStore } from './dag-core.js';
import { scatterLayout, pickUnique, moreUntil, assignCells, mergePart, buildScatter, TABLE_WORDS } from './scatter-core.js';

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

export async function buildScatterInWorkers(desc, { workers = 4, onPhase = () => {} } = {}){
  const t0 = performance.now(), layout = scatterLayout(desc), N = layout.cells.length;
  if (!workers) return { ...buildScatter(desc, { onPhase }), threads: 0 };
  const pool = Array.from({ length: workers + 1 }, spawn);
  try {
    await Promise.all(pool.map(p => p.ready));
    const [groundW, ...builders] = pool;
    onPhase(`ground and ${N} specimens on ${workers} threads`);
    const groundP = groundW.ask({ type: 'ground', desc });
    // Pass A: contiguous ranges, one per builder; who built what, for pass B.
    const prints = [], owner = [];
    let picked = [];
    while (picked.length < N){
      const n0 = prints.length, n1 = moreUntil(n0, N, picked.length), per = Math.ceil((n1 - n0) / builders.length);
      const got = await Promise.all(builders.map((b, k) => {
        const a = n0 + k * per, z = Math.min(n1, a + per);
        for (let n = a; n < z; n++) owner[n] = k;
        return a < z ? b.ask({ type: 'prints', desc, n0: a, n1: z }) : { prints: [] };
      }));
      for (const g of got) prints.push(...g.prints);
      picked = pickUnique(prints, N);
      onPhase(`fingerprinted ${prints.length} recipes, ${picked.length} of ${N} unique`);
    }
    const tA = performance.now();
    // Pass B, each recipe on its builder; the ground's keys come in first.
    const jobs = assignCells(layout, picked);
    onPhase('placing');
    const parts = builders.map((b, k) => b.ask({ type: 'place', desc, jobs: jobs.filter(j => owner[j.n] === k) }));
    const store = createStore(), ground = await groundP, groundRoot = store.importKeys(ground.keys)[ground.root];
    const blocks = [], table = new Int32Array(TABLE_WORDS * N);
    for (const part of await Promise.all(parts)) mergePart(store, layout, prints, table, blocks, part);
    const tB = performance.now();
    onPhase('grafting');
    const root = store.graft(groundRoot, desc.D, Math.log2(desc.R), blocks);
    return { store, root, D: desc.D, table, layout, prints, picked, blocks: blocks.length, skipped: picked[N - 1] + 1 - N,
             nodes: store.size, threads: workers, ms: { passA: tA - t0, passB: tB - tA, total: performance.now() - t0 } };
  } catch (e){
    console.warn('scatter: workers failed, building on the main thread', e);
    return { ...buildScatter(desc, { onPhase }), threads: 0, fellBack: String(e.message || e) };
  } finally {
    for (const p of pool) p.close();
  }
}
