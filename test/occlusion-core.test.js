// occlusion-core: the skip decisions, by hand and in a simulated flight with
// a fake GPU (results land 1–3 frames late, in the order they were asked).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOcclusion, nearEye, nearRadius, OCCLUSION } from '../occlusion-core.js';

// One frame of the page's loop: results first, then every candidate.
function frameOf(occ, cands, answer){
  occ.begin();
  const out = new Map();
  for (const [key, owner] of cands){
    const c = occ.consider(key, owner);
    if (c.query){ occ.query(c.state); answer(c.state, key); }
    out.set(key, c);
  }
  occ.end();
  return out;
}

test('a chunk is drawn until a result says hidden, then skipped, and queried again', () => {
  const occ = createOcclusion({ revisit: 4 }), owner = {}, asked = [];
  let r = frameOf(occ, [['a', owner]], s => asked.push(s));
  assert.ok(r.get('a').draw && r.get('a').query);
  // In flight: drawn, not asked again.
  r = frameOf(occ, [['a', owner]], s => asked.push(s));
  assert.ok(r.get('a').draw && !r.get('a').query);
  assert.equal(asked.length, 1);
  assert.ok(occ.landed(asked.pop(), false));
  r = frameOf(occ, [['a', owner]], s => asked.push(s));
  assert.ok(!r.get('a').draw, 'hidden: skipped');
  assert.ok(r.get('a').query, 'hidden: asked again at once');
  assert.ok(occ.landed(asked.pop(), true));
  r = frameOf(occ, [['a', owner]], s => asked.push(s));
  assert.ok(r.get('a').draw);
  assert.equal(occ.stats.hidden, 0);
});

test('a visible chunk is asked again every `revisit` frames, staggered by arrival', () => {
  const occ = createOcclusion({ revisit: 4 }), owners = Array.from({ length: 8 }, () => ({}));
  const cands = owners.map((o, i) => ['k' + i, o]);
  // Every chunk asked once and found visible.
  frameOf(occ, cands, s => occ.landed(s, true));
  const asks = new Map(cands.map(([k]) => [k, []]));
  for (let f = 0; f < 16; f++){
    const r = frameOf(occ, cands, s => occ.landed(s, true));
    for (const [k, c] of r){ assert.ok(c.draw); if (c.query) asks.get(k).push(f); }
  }
  for (const [k, fs] of asks){
    assert.equal(fs.length, 4, `${k}: ${fs}`);
    for (let i = 1; i < fs.length; i++) assert.equal(fs[i] - fs[i - 1], 4);
  }
  // Staggered: the eight chunks spread over the four phases, two each.
  const phases = [...asks.values()].map(fs => fs[0] % 4).sort();
  assert.deepEqual(phases, [0, 0, 1, 1, 2, 2, 3, 3]);
});

test('a result belongs to its entry and its stay in the list', () => {
  const occ = createOcclusion({ revisit: 1 });
  const e1 = {}, e2 = {};
  let pending = null;
  frameOf(occ, [['a', e1]], s => { pending = s; });
  occ.landed(pending, false);
  assert.ok(!frameOf(occ, [['a', e1]], () => {}).get('a').draw);
  // A new entry for the same key (a job result replaced it): drawn.
  let old = null;
  const r = frameOf(occ, [['a', e2]], s => { old = s; });
  assert.ok(r.get('a').draw && r.get('a').query);
  // A frame out of the list: forgotten, drawn on return.
  frameOf(occ, [['a', e2]], () => {});
  occ.landed(old, false);
  assert.ok(!frameOf(occ, [['a', e2]], () => {}).get('a').draw);
  frameOf(occ, [], () => {});
  assert.equal(occ.size, 0);
  let back = null;
  assert.ok(frameOf(occ, [['a', e2]], s => { back = s; }).get('a').draw);
  // A result for a dropped state is ignored.
  frameOf(occ, [], () => {});
  assert.ok(!occ.landed(back, false));
  assert.equal(occ.stats.stale, 1);
  assert.ok(frameOf(occ, [['a', e2]], () => {}).get('a').draw);
});

test('a page frame without a render forgets every result', () => {
  const occ = createOcclusion({ revisit: 1 }), owner = {};
  const at = (tick, cands) => { occ.begin(tick); const out = cands.map(([k, o]) => occ.consider(k, o)); occ.end(); return out; };
  const [c] = at(0, [['a', owner]]);
  occ.query(c.state); occ.landed(c.state, false);
  assert.ok(!at(1, [['a', owner]])[0].draw, 'hidden, the next frame');
  assert.ok(!at(1, [['a', owner]])[0].draw, 'two renders in one frame (the bench) are no pause');
  assert.ok(!at(2, [['a', owner]])[0].draw);
  assert.ok(at(4, [['a', owner]])[0].draw, 'frame 3 rendered nothing: drawn');
  assert.equal(occ.stats.pauses, 1);
});

test('nearEye: the box within the near rectangle\'s corner distance', () => {
  const r = nearRadius(1, 2, Math.tan(0.45));
  assert.ok(Math.abs(r - Math.sqrt(1 + Math.tan(0.45) ** 2 * 5)) < 1e-12);
  assert.ok(nearEye([-4, -4, -4], 8, r), 'eye inside');
  assert.ok(nearEye([r * 0.99, -4, -4], 8, r), 'just inside the ball');
  assert.ok(!nearEye([r * 1.01, -4, -4], 8, r), 'just outside');
  // The nearest point, not a face: a corner diagonal.
  const c = r / Math.sqrt(3) * 1.01;
  assert.ok(!nearEye([c, c, c], 8, r));
  assert.ok(nearEye([-8 - c * 0.98, -8 - c * 0.98, -8 - c * 0.98], 8, r));
  // Every point of the near rectangle is within the radius.
  const t = Math.tan(0.45), a = 2;
  for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]])
    assert.ok(Math.hypot(1, x * t * a, y * t) <= r + 1e-12);
});

/* A flight. Chunks come and go from the list (culled, cut), get new
   entries (jobs), and are truly visible or hidden in runs. The fake GPU
   answers each query with the truth at the frame it was asked, 1 to 3
   frames later, in the order asked (a GPU finishes queries in order).
   Checked every frame:
     skip    only on a result for this entry, from its current stay, that
             said hidden, and the latest such result;
     fresh   the first frame of a stay or an entry is drawn;
     flight  at most one query in flight per chunk;
     late    a chunk truly visible for 2·LMAX frames running is drawn on
             the last of them (2·LMAX − 1 frames is the bound);
     useful  most of the frames a steady hidden chunk spends in the list,
             it's skipped (the culling does something). */
test('a simulated flight keeps every rule, frame by frame', () => {
  const LMAX = 3, K = 60, FRAMES = 3000;
  for (const revisit of [1, OCCLUSION.REVISIT, 7]){
    let seed = 12345 + revisit;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    const occ = createOcclusion({ revisit });
    const chunks = Array.from({ length: K }, (_, i) => ({ key: 'c' + i, owner: {}, listed: true, visible: rnd() < 0.5, runVisible: 0,
                                                          lastResult: null, stayStart: 0, steadyHidden: 0, steadySkipped: 0 }));
    const fifo = [];
    let violations = [], f = 0;
    const bad = m => { if (violations.length < 10) violations.push(`revisit ${revisit} frame ${f}: ${m}`); };
    for (f = 0; f < FRAMES; f++){
      // The GPU: what's due, in order.
      while (fifo.length && fifo[0].due <= f){
        const q = fifo.shift(), c = chunks[q.i];
        if (occ.landed(q.state, q.truth) && c.owner === q.owner) c.lastResult = q.truth;
      }
      // The world moves on.
      for (const c of chunks){
        if (rnd() < 0.08) c.visible = !c.visible;
        c.runVisible = c.visible ? c.runVisible + 1 : 0;
        if (rnd() < 0.01){ c.owner = {}; c.lastResult = null; c.stayStart = f; }
        const was = c.listed;
        if (rnd() < 0.02) c.listed = !c.listed;
        if (c.listed && !was){ c.lastResult = null; c.stayStart = f; }
      }
      occ.begin();
      for (const [i, c] of chunks.entries()){
        if (!c.listed) continue;
        const r = occ.consider(c.key, c.owner);
        if (!r.draw && c.lastResult !== false) bad(`${c.key} skipped on ${c.lastResult}`);
        if (f === c.stayStart && !r.draw) bad(`${c.key} skipped on its first frame`);
        if (r.query && r.state.pending) bad(`${c.key} asked twice`);
        if (c.runVisible >= 2 * LMAX && !r.draw) bad(`${c.key} visible ${c.runVisible} frames, still skipped`);
        if (r.query){
          occ.query(r.state);
          fifo.push({ i, state: r.state, owner: c.owner, truth: c.visible, due: f + 1 + Math.floor(rnd() * LMAX) });
        }
        if (f - c.stayStart > 4 * LMAX && !c.visible && c.runVisible === 0){
          c.steadyHidden++; if (!r.draw) c.steadySkipped++;
        }
      }
      occ.end();
      // A chunk off the list loses its stay, as the tracker drops it.
      for (const c of chunks) if (!c.listed) c.lastResult = null;
    }
    assert.deepEqual(violations, []);
    const hid = chunks.reduce((a, c) => a + c.steadyHidden, 0), skipped = chunks.reduce((a, c) => a + c.steadySkipped, 0);
    assert.ok(hid > 1000, `revisit ${revisit}: too few hidden frames (${hid})`);
    assert.ok(skipped / hid > 0.3, `revisit ${revisit}: skipped ${skipped} of ${hid} hidden frames`);
  }
});
