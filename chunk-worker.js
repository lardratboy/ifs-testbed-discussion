/* Module worker: expands chunks off the main thread (docs/stream-plan.md,
   decision 9). block-showroom's src/core/worker.js, with the job swapped
   from build(i, j) to expand(chunk, lod).

   It holds one world at a time: a DAG snapshot (keys, counts, poses)
   that stream-pool.js posts once per world, tagged with the streamer's
   revision. A job for any other revision is refused, which can only
   happen if a message is lost, because the pool posts the world before
   any job of its revision and a worker's messages arrive in order. The
   records go back as a transferable buffer: 4 bytes a record, nothing
   else crosses. */
import { createJobRunner } from './stream-core.js';

let runner = null, revision = -1;
self.onmessage = ({ data }) => {
  if (data.type === 'world'){
    runner = createJobRunner(data.snap);
    revision = data.revision;
    return;
  }
  try {
    if (data.type !== 'expand') throw new Error('unknown job type ' + data.type);
    if (!runner || data.revision !== revision) throw new Error(`no world for revision ${data.revision} (have ${revision})`);
    const result = runner(data);
    self.postMessage({ jobId: data.jobId, result }, [result.records.buffer]);
  } catch (error){
    self.postMessage({ jobId: data.jobId, error: String(error.message || error) });
  }
};
self.postMessage({ ready: true });
