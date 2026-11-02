/* Module worker: builds part of a scatter world (docs/scatter-plan.md,
   decision 8; scatter-build.js drives it). Three messages, each answered
   once:
     ground  { desc }          the ground, top-down (fromField), as a
                               store's keys and its root;
     prints  { desc, n0, n1 }  recipes [n0, n1) built and fingerprinted
                               (pass A). The occupancies stay here for
                               pass B, which the driver sends back to the
                               worker that built each recipe;
     place   { desc, jobs }    those recipes placed in their cells
                               (pass B), in a store of this worker's own:
                               its keys, the blocks and the placements.
   Keys go back as transferable buffers. Everything this does is
   scatter-core.js's, which Node tests; this file only moves messages. */
import { createStore } from './dag-core.js';
import { groundOf, fingerprintRange, placeRange } from './scatter-core.js';

const occs = new Map();
self.onmessage = ({ data }) => {
  try {
    const { desc } = data;
    if (data.type === 'ground'){
      const store = createStore(), { root } = store.fromField(desc.D, groundOf(desc).field), { keys } = store.snapshot();
      self.postMessage({ id: data.id, keys, root }, [keys.buffer]);
    } else if (data.type === 'prints'){
      self.postMessage({ id: data.id, prints: fingerprintRange(desc, data.n0, data.n1, occs) });
    } else if (data.type === 'place'){
      const store = createStore(), { blocks, placed } = placeRange(desc, data.jobs, store, occs), { keys } = store.snapshot();
      occs.clear();
      self.postMessage({ id: data.id, keys, blocks, placed }, [keys.buffer]);
    } else throw new Error('unknown message ' + data.type);
  } catch (error){
    self.postMessage({ id: data.id, error: String(error.message || error) });
  }
};
self.postMessage({ ready: true });
