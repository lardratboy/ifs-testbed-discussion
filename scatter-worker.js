/* Module worker: builds part of a scatter or lattice world
   (docs/scatter-plan.md, decision 8; docs/lattice3d-plan.md;
   scatter-build.js drives it). Three messages, each answered once; a
   lattice descriptor (desc.kind === 'lattice') sends the last two to
   lattice-core.js instead of scatter-core.js:
     ground  { desc }          the ground, top-down (fromField), as a
                               store's keys and its root (scatter only);
     prints  { desc, n0, n1 }  recipes [n0, n1) built and fingerprinted
                               (pass A). The occupancies stay here for
                               pass B, which the driver sends back to the
                               worker that built each recipe;
     place   { desc, jobs }    those recipes placed in their cells
                               (pass B), in a store of this worker's own:
                               its keys, the blocks and the placements.
                               A lattice's comes in slices; the occupancies
                               are dropped after the one marked `last`.
   Keys go back as transferable buffers. Everything this does is
   scatter-core.js's or lattice-core.js's, which Node tests; this file
   only moves messages. */
import { createStore } from './dag-core.js';
import { groundOf, fingerprintRange, placeRange } from './scatter-core.js';
import { printRange, placeRange as placeLattice } from './lattice-core.js';

const occs = new Map();
self.onmessage = ({ data }) => {
  try {
    const { desc } = data, isLattice = desc.kind === 'lattice';
    if (data.type === 'ground'){
      const store = createStore(), { root } = store.fromField(desc.D, groundOf(desc).field), { keys } = store.snapshot();
      self.postMessage({ id: data.id, keys, root }, [keys.buffer]);
    } else if (data.type === 'prints'){
      const prints = isLattice ? printRange(desc, data.n0, data.n1, occs) : fingerprintRange(desc, data.n0, data.n1, occs);
      self.postMessage({ id: data.id, prints });
    } else if (data.type === 'place'){
      const store = createStore(), { blocks, placed } = (isLattice ? placeLattice : placeRange)(desc, data.jobs, store, occs), { keys } = store.snapshot();
      // A lattice's pass B comes in slices; the last one says so.
      if (!isLattice || data.last) occs.clear();
      self.postMessage({ id: data.id, keys, blocks, placed }, [keys.buffer]);
    } else throw new Error('unknown message ' + data.type);
  } catch (error){
    self.postMessage({ id: data.id, error: String(error.message || error) });
  }
};
self.postMessage({ ready: true });
