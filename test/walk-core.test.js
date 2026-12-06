/* The walker (walk-core.js) held to what it promises, by checks of its own:

   - **The world as it's asked.** withHoles and openWorld against a dense
     grid and a brute force over every voxel of random boxes.
   - **Never inside.** On random worlds (a floor, blocks, pillars, steps, a
     ceiling), random wishes, jumps and frame times: after every frame the
     box holds no solid voxel, by a dense test with its own box arithmetic.
   - **Scenes by hand.** A fall lands flush on the floor at an integer and
     stands; a wall stops the box flush and a diagonal slides along it; a
     stair of one voxel a step is walked up and down without leaving the
     ground; a step of two isn't, but a jump takes it; a jump is as high as
     it says and only from the ground; a ceiling stops a jump flush; a box
     buried by an edit comes up; outside the world is air beside and above
     and solid below.
   - **Climbing by hand.** With climb held, a wall pushed into is climbed at
     `climb` voxels a second (shift's multiple too), the walker goes over
     the lip and lands more than a voxel onto the top; a climb that stops
     pushing hangs, on either side, and strafes along the wall; let go, it
     falls; a hang never starts by itself (a jump beside a wall, a run along
     one off a ledge); a wall a hair away (not flush) holds nothing; on open
     ground, standing by a wall, or running up a stair, climb held changes
     nothing; an overhang stops the climb flush under it.
   - **The dungeon on foot.** The real D = 8 dungeon (dungeon-core, its DAG
     through actor-core's dagWorld): the walker, steered by waypoints, climbs
     every straight and spiral stair from its lower floor's mouth to its
     upper floor's and back down, and up again at a run (which climbs walls), crosses a bridge without falling, falls
     down a pit to the room below, and goes through a secret door with the
     holes and not without them.

   Then **mutants of walk-core.js's text** (the dungeon-core way): one
   string replaced in a numbered copy, imported, run through the suite,
   which must fail. A mutant's text must occur exactly once. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as REAL from '../walk-core.js';
import * as DG from '../dungeon-core.js';
import * as CT from '../city-core.js';
import { dagWorld } from '../actor-core.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const rng = seed => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/* A dense world S³, x fastest; outside is solid (dagWorld's rule), and
   `hit` asks it voxel by voxel. */
function denseWorld(S, fill){
  const g = new Uint8Array(S * S * S);
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) g[x + S * (y + S * z)] = fill(x, y, z) ? 1 : 0;
  const at = (x, y, z) => x < 0 || y < 0 || z < 0 || x >= S || y >= S || z >= S ? 1 : g[x + S * (y + S * z)];
  const solid = (lo, hi) => {
    for (let z = lo[2]; z < hi[2]; z++) for (let y = lo[1]; y < hi[1]; y++) for (let x = lo[0]; x < hi[0]; x++) if (at(x, y, z)) return true;
    return false;
  };
  return { S, g, at, solid };
}
// The walker's box against the dense grid, by this file's arithmetic: every voxel whose open cube meets the box's.
function overlaps(W, o, p){
  const lo = [p[0] - o.half, p[1], p[2] - o.half], hi = [p[0] + o.half, p[1] + o.height, p[2] + o.half];
  for (let z = Math.floor(lo[2]); z < hi[2]; z++) for (let y = Math.floor(lo[1]); y < hi[1]; y++) for (let x = Math.floor(lo[0]); x < hi[0]; x++){
    if (x + 1 <= lo[0] + 1e-9 || y + 1 <= lo[1] + 1e-9 || z + 1 <= lo[2] + 1e-9) continue;
    if (x >= hi[0] - 1e-9 || y >= hi[1] - 1e-9 || z >= hi[2] - 1e-9) continue;
    if (W(x, y, z)) return [x, y, z];
  }
  return null;
}
const frames = (M, w, world, n, input, dt = 1 / 60, each) => { for (let i = 0; i < n; i++){ M.stepWalk(w, world, typeof input === 'function' ? input(i) : input, dt); each?.(i); } };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

/* Steer to (x, z) along the ground: the wish is the way there, until within r. */
function steer(M, w, world, x, z, { r = 0.25, max = 900, check, run = false } = {}){
  for (let i = 0; i < max; i++){
    const dx = x - w.p[0], dz = z - w.p[2], l = Math.hypot(dx, dz);
    if (l < r) return true;
    const k = Math.min(1, l / 1.5);   // slow down at the end, so a waypoint isn't overrun
    M.stepWalk(w, world, { move: [dx / l * k, dz / l * k], sprint: run, climb: run }, 1 / 60);
    check?.(w);
  }
  return false;
}

async function suite(M, { quick = false } = {}){
  const o = M.WALK, r = rng(7);
  // withHoles and openWorld against a brute force.
  { const W = denseWorld(16, () => r() < 0.35), holes = [];
    for (let i = 0; i < 6; i++){ const a = [0, 1, 2].map(() => Math.floor(r() * 14)), b = a.map(v => v + 1 + Math.floor(r() * 5)); holes.push([...a, ...b]); }
    const inHole = (x, y, z) => holes.some(h => x >= h[0] && x < h[3] && y >= h[1] && y < h[4] && z >= h[2] && z < h[5]);
    const holed = M.withHoles(W.solid, holes), open = M.openWorld(holed, 16);
    for (let i = 0; i < 3000; i++){
      const lo = [0, 1, 2].map(() => Math.floor(r() * 22) - 3), hi = lo.map(v => v + 1 + Math.floor(r() * 7));
      let want = false, wantOpen = lo[1] < 0;
      for (let z = lo[2]; z < hi[2]; z++) for (let y = lo[1]; y < hi[1]; y++) for (let x = lo[0]; x < hi[0]; x++){
        const out = x < 0 || y < 0 || z < 0 || x >= 16 || y >= 16 || z >= 16;
        if ((out || W.at(x, y, z)) && (out || !inHole(x, y, z))) want = true;
        if (!out && W.at(x, y, z) && !inHole(x, y, z)) wantOpen = true;
      }
      if (holed(lo, hi) !== want) throw new Error(`withHoles disagrees on [${lo}]–[${hi}]`);
      if (open(lo, hi) !== wantOpen) throw new Error(`openWorld disagrees on [${lo}]–[${hi}]`);
    } }
  // A fall: lands on the floor (solid y < 4) flush at an integer, stands, and stops.
  const room = denseWorld(32, (x, y, z) => y < 4 || x === 0 || z === 0 || x === 31 || z === 31);
  { const w = M.createWalker([10.3, 20, 10.6]);
    frames(M, w, room.solid, 120, {});
    if (w.p[1] !== 4 || !w.ground || w.v[1] !== 0) throw new Error(`a fall ended at y ${w.p[1]}, ground ${w.ground}`);
    // A wall: walking −x stops flush at x = 1 + half, exactly.
    frames(M, w, room.solid, 120, { move: [-1, 0] });
    if (w.p[0] !== 1 + o.half) throw new Error(`a wall stopped the walker at x ${w.p[0]}, not ${1 + o.half}`);
    // A diagonal into it slides along it.
    const z0 = w.p[2];
    frames(M, w, room.solid, 30, { move: [-Math.SQRT1_2, Math.SQRT1_2] });
    if (!(w.p[2] > z0 + 2) || w.p[0] !== 1 + o.half) throw new Error('a diagonal into the wall didn\'t slide along it');
    // A jump: as high as it says (within a substep's arithmetic), and only from the ground.
    let top = 0;
    frames(M, w, room.solid, 90, { jump: true }, 1 / 60, () => { top = Math.max(top, w.p[1]); });
    if (!(top > 4 + o.jump - 0.15 && top < 4 + o.jump + 0.05)) throw new Error(`a held jump rose to ${top - 4}, not ${o.jump}`);
    // Held, it jumps again only on landing: never higher, however long it's held.
    let top2 = 0;
    frames(M, w, room.solid, 300, { jump: true }, 1 / 60, () => { top2 = Math.max(top2, w.p[1]); });
    if (top2 > top + 0.05) throw new Error(`jumping in the air: rose to ${top2 - 4}`);
    // Buried (an edit's block): it comes up to the first place it fits.
    const buried = denseWorld(32, (x, y, z) => y < 4 || (y < 7 && x >= 8 && x < 13 && z >= 8 && z < 13));
    const b = M.createWalker([10.5, 4 + o.eye, 10.5]);
    M.stepWalk(b, buried.solid, {}, 1 / 60);
    if (b.p[1] < 7 || overlaps(buried.at, o, b.p)) throw new Error(`a buried walker is at y ${b.p[1]}`);
  }
  // drop: where a fall with no wish stops, the walker flush and standing, in about
  // log2(height) questions. Random worlds through openWorld (pillars, ledges, holes
  // through the floor), the walker anywhere over them, outside the world's sides
  // too (it lands on the plain at y = 0), at integer and fractional heights.
  { let n = 0, out = 0, plain = 0;
    for (let k = 0; k < (quick ? 3 : 12); k++){
      const S = 32, W = denseWorld(S, () => false), cols = [];
      for (let i = 0; i < 40; i++) cols.push([Math.floor(r() * S), Math.floor(r() * S), Math.floor(r() * S), 1 + Math.floor(r() * 5), Math.floor(r() * 6)]);
      for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++){
        const hole = (x >> 3) + (z >> 3) * 4 === k % 16;
        if ((y < 3 && !hole) || cols.some(([cx, top, cz, wd, h]) => x >= cx && x < cx + wd && z >= cz && z < cz + wd && y < top && y >= top - h)) W.g[x + S * (y + S * z)] = 1;
      }
      const world = M.openWorld(W.solid, S);
      for (let i = 0; i < 60; i++){
        const eye = [r() * (S + 16) - 8, 2 + r() * 60, r() * (S + 16) - 8];
        if (i % 3 === 0) eye[1] = Math.floor(eye[1]);
        const a = M.createWalker(eye), b = M.createWalker(eye);
        let asks = 0;
        const counted = (lo, hi) => { asks++; return world(lo, hi); };
        if (M.inside(world, o, a.p)){
          if (M.drop(a, counted) !== false || a.p.some((v, j) => v !== b.p[j])) throw new Error(`drop moved a walker inside something at ${b.p}`);
          continue;
        }
        if (M.drop(a, counted) !== true) throw new Error(`drop refused a free walker at ${b.p}`);
        for (let f = 0; f < 600 && !b.ground; f++) M.stepWalk(b, world, {}, 1 / 60);
        if (!b.ground || a.p.some((v, j) => v !== b.p[j]) || !a.ground || a.v.some(v => v !== 0))
          throw new Error(`drop from ${eye.map(v => v.toFixed(2))}: at ${a.p}, a fall at ${b.p}`);
        const hit = overlaps((x, y, z) => y < 0 || (x >= 0 && z >= 0 && x < S && z < S && y < S && W.at(x, y, z)), o, a.p);
        if (hit) throw new Error(`drop left the walker in ${hit}`);
        if (asks > Math.ceil(Math.log2(eye[1] + 2)) + 2) throw new Error(`drop from ${eye[1].toFixed(2)} asked ${asks} times`);
        n++; if (eye[0] < 0 || eye[2] < 0 || eye[0] > S || eye[2] > S) out++; if (a.p[1] === 0) plain++;
      }
    }
    if (n < (quick ? 60 : 300) || !out || !plain) throw new Error(`drop: only ${n} drops, ${out} outside, ${plain} to the plain`); }
  // Steps: a stair of one voxel a step up +x, then a step of two.
  { const stairs = denseWorld(48, (x, y, z) => y < 4 || (x >= 10 && x < 20 && y < 4 + (x - 9)) || (x >= 20 && x < 30 && y < 14) || (x >= 30 && y < 16) || x === 47);
    const w = M.createWalker([5.5, 4 + o.eye, 8.5]);
    frames(M, w, stairs.solid, 10, {});
    let left = 0;
    frames(M, w, stairs.solid, 240, { move: [1, 0] }, 1 / 60, () => { if (!w.ground) left++; if (overlaps(stairs.at, o, w.p)) throw new Error(`inside the stair at ${w.p}`); });
    if (w.p[1] !== 14) throw new Error(`walked up the stair to y ${w.p[1]}, not 14`);
    if (left > 2) throw new Error(`left the ground ${left} frames walking up a stair`);
    if (!(w.p[0] < 30 - o.half + 1e-9 && w.p[0] > 29)) throw new Error(`a step of two didn't stop the walker (x ${w.p[0]})`);
    // A jump takes the step of two.
    frames(M, w, stairs.solid, 60, i => ({ move: [1, 0], jump: i < 3 }));
    if (w.p[1] !== 16) throw new Error(`a jump didn't take the step of two (y ${w.p[1]})`);
    // And back down: on the ground every frame (snapped, not hopping).
    left = 0;
    frames(M, w, stairs.solid, 20, { move: [-1, 0] });
    frames(M, w, stairs.solid, 240, { move: [-1, 0] }, 1 / 60, () => { if (!w.ground && w.p[1] < 13.5) left++; });
    if (w.p[1] !== 4 || left > 2) throw new Error(`walked down to y ${w.p[1]}, off the ground ${left} frames`);
  }
  // A ceiling stops a jump flush.
  { const low = denseWorld(24, (x, y, z) => y < 4 || y >= 10);
    const w = M.createWalker([8.5, 4 + o.eye, 8.5]);
    let top = 0;
    frames(M, w, low.solid, 60, i => ({ jump: i === 5 }), 1 / 60, () => { top = Math.max(top, w.p[1] + o.height); if (overlaps(low.at, o, w.p)) throw new Error('inside the ceiling'); });
    if (top !== 10) throw new Error(`a jump under a ceiling at 10 put the head at ${top}`); }
  // Outside the world: air beside and above, solid below.
  { const tiny = denseWorld(16, (x, y, z) => y < 2), open = M.openWorld(tiny.solid, 16);
    const w = M.createWalker([8.5, 2 + o.eye, 8.5]);
    frames(M, w, open, 240, { move: [1, 0] });
    if (!(w.p[0] > 18) || w.p[1] !== 0) throw new Error(`off the world's edge: at ${w.p}, not on the plain at its foot`); }
  // Climbing: a tower x in [20, 30), y < 24, on a floor y < 4, with an overhang off its −x face (y in [16, 18), x from 14) for z ≥ 24.
  { const tw = denseWorld(48, (x, y, z) => y < 4 || (x >= 20 && x < 30 && y < 24) || (z >= 24 && x >= 14 && x < 30 && y >= 16 && y < 18));
    const never = wk => { const hit = overlaps(tw.at, o, wk.p); if (hit) throw new Error(`climbing: the walker at ${wk.p} holds voxel ${hit}`); };
    const stand = (x, z) => { const wk = M.createWalker([x, 4 + o.eye, z]); frames(M, wk, tw.solid, 10, {}); if (wk.p[1] !== 4 || !wk.ground) throw new Error('climbing: not standing to start'); return wk; };
    // Without the wall: climb held on open ground walks on the ground.
    { const wk = stand(5.5, 10.5);
      frames(M, wk, tw.solid, 40, { move: [0, 1], climb: true }, 1 / 60, () => { if (wk.p[1] !== 4 || !wk.ground || wk.climbing) throw new Error(`climbing with no wall: at y ${wk.p[1]}, ground ${wk.ground}`); }); }
    // Up the −x face, at climb's speed, over the lip, more than a voxel onto the top.
    { const wk = stand(15.5, 10.5);
      let n = 0, rate = null, onTop = null;
      const ys = [];
      frames(M, wk, tw.solid, 400, { move: [1, 0], climb: true }, 1 / 60, () => { never(wk); if (!onTop) ys.push(wk.p[1]); if (wk.ground && wk.p[1] === 24 && !onTop) onTop = wk.p.slice(); });
      for (let i = 1; i < ys.length; i++) if (ys[i - 1] > 6 && ys[i] < 20){ n++; const r = (ys[i] - ys[i - 1]) * 60; if (rate === null) rate = r; else if (!near(r, rate, 1e-6)) throw new Error(`climbing at ${r} then ${rate} voxels a second`); }
      if (!n || !near(rate, o.climb, 1e-6)) throw new Error(`climbed at ${rate} voxels a second, not ${o.climb}`);
      if (!onTop || !(onTop[0] >= 20 + 1)) throw new Error(`over the lip: first stood on top at ${onTop}, not a voxel past the face`); }
    // Shift: climb × sprint.
    { const wk = stand(15.5, 10.5);
      frames(M, wk, tw.solid, 60, { move: [1, 0], climb: true });
      const y0 = wk.p[1]; frames(M, wk, tw.solid, 6, { move: [1, 0], climb: true, sprint: true });
      const rate = (wk.p[1] - y0) * 10;
      if (!near(rate, o.climb * o.sprint, 1e-6)) throw new Error(`a run climbed at ${rate} voxels a second`); }
    // Hangs on the +x face (a wall on its −x side), still while held; let go, it falls to the floor.
    { const wk = stand(35.5, 10.5);
      frames(M, wk, tw.solid, 90, { move: [-1, 0], climb: true }, 1 / 60, () => never(wk));
      if (!(wk.p[1] > 12 && wk.p[1] < 20) || wk.p[0] !== 30 + o.half) throw new Error(`climbing the +x face: at ${wk.p}`);
      frames(M, wk, tw.solid, 30, { climb: true });
      const y = wk.p[1];
      frames(M, wk, tw.solid, 60, { climb: true }, 1 / 60, () => { if (wk.p[1] !== y || !wk.climbing) throw new Error(`hanging: slid from ${y} to ${wk.p[1]}`); });
      // Strafing along the wall while it hangs: across, at the same height, still on it.
      const z0 = wk.p[2];
      frames(M, wk, tw.solid, 30, { move: [0, 1], climb: true }, 1 / 60, () => { if (wk.p[1] !== y || wk.p[0] !== 30 + o.half) throw new Error(`strafing on the wall: at ${wk.p}`); });
      if (!(wk.p[2] > z0 + 2)) throw new Error(`strafing on the wall went ${wk.p[2] - z0}`);
      frames(M, wk, tw.solid, 90, {});
      if (wk.p[1] !== 4 || !wk.ground) throw new Error(`let go: at y ${wk.p[1]}, not on the floor`); }
    // A jump beside the wall with climb held rises its full height and comes back down: no hang without a climb.
    { const wk = stand(19.25, 10.5);
      let top = 0;
      frames(M, wk, tw.solid, 60, i => ({ jump: i === 0, climb: true }), 1 / 60, () => { top = Math.max(top, wk.p[1]); });
      if (!(top > 4 + o.jump - 0.15)) throw new Error(`a jump by the wall with climb held rose ${top - 4}`);
      if (wk.p[1] !== 4 || !wk.ground) throw new Error(`a jump by the wall with climb held hung at ${wk.p[1]}`); }
    // A run along the tower's −z face (z = 0 is the world's edge, solid) off its +x end: a fall, not a hang.
    { const wk = M.createWalker([22.5, 24 + o.eye, 0.75]);
      frames(M, wk, tw.solid, 10, {});
      // Until it's off the end (x 30.75), then falling with climb still held (the far edge, x = 48, is a wall too).
      frames(M, wk, tw.solid, 120, i => wk.p[0] < 31 ? { move: [1, 0], climb: true, sprint: true } : { climb: true, sprint: true });
      if (wk.p[1] !== 4 || !(wk.p[0] > 30.75 && wk.p[0] < 40)) throw new Error(`a run along a wall off a ledge: at ${wk.p}, hung`); }
    // A run up a stair of one voxel a step: on the ground all the way, the steps never climbed.
    { const st = denseWorld(48, (x, y, z) => y < 4 || (x >= 10 && x < 20 && y < 4 + (x - 9)) || (x >= 20 && y < 14));
      const wk = M.createWalker([5.5, 4 + o.eye, 8.5]);
      frames(M, wk, st.solid, 10, {});
      let off = 0;
      frames(M, wk, st.solid, 120, { move: [1, 0], climb: true, sprint: true }, 1 / 60, () => { if (!wk.ground) off++; if (overlaps(st.at, o, wk.p)) throw new Error('inside the stair'); });
      if (wk.p[1] !== 14 || off > 2) throw new Error(`a run up a stair: at y ${wk.p[1]}, off the ground ${off} frames`); }
    // Standing by the wall with climb held and no push: on the ground, not climbing.
    { const wk = stand(19.25, 10.5);
      frames(M, wk, tw.solid, 30, { climb: true }, 1 / 60, () => { if (wk.p[1] !== 4 || !wk.ground || wk.climbing) throw new Error('standing by the wall with climb held left the ground'); }); }
    // A wall 0.4 away holds nothing: a fall beside it with climb held reaches the floor.
    { const wk = M.createWalker([19.25 - 0.4, 14 + o.eye, 10.5]);
      frames(M, wk, tw.solid, 90, { climb: true });
      if (wk.p[1] !== 4) throw new Error(`a wall 0.4 away held the walker at y ${wk.p[1]}`); }
    // The overhang: the climb stops flush under it, the head at 16.
    { const wk = stand(16.5, 28.5);
      frames(M, wk, tw.solid, 200, { move: [1, 0], climb: true }, 1 / 60, () => never(wk));
      if (wk.p[1] + o.height !== 16) throw new Error(`under the overhang: the head at ${wk.p[1] + o.height}, not 16`); }
  }
  // Random worlds: never inside, whatever is asked.
  for (let t = 0; t < (quick ? 3 : 12); t++){
    const R = rng(100 + t), W = denseWorld(40, (x, y, z) => y < 3 || x === 0 || z === 0 || x === 39 || z === 39 || y === 39 ||
      (y < 3 + ((x * 7 + z * 13) % 5 === 0 ? 1 : 0)) || (((x >> 2) * 31 + (z >> 2) * 17 + t) % 11 === 0 && y < 3 + ((x + z + t) % 6)) || (y === 14 && (x * z + t) % 9 === 0));
    const w = M.createWalker([20.5, 3 + o.eye, 20.5]);
    for (let i = 0; i < (quick ? 600 : 2000); i++){
      if (i % 40 === 0) w.wish = [R() * 2 - 1, R() * 2 - 1];
      if (i % 70 === 0) w.climb = R() < 0.4;
      M.stepWalk(w, W.solid, { move: w.wish, jump: R() < 0.05, sprint: R() < 0.3, climb: w.climb }, [1 / 60, 1 / 30, 1 / 144, 0.2][Math.floor(R() * 4)]);
      const hit = overlaps(W.at, o, w.p);
      if (hit) throw new Error(`random world ${t}, frame ${i}: the walker at ${w.p} holds voxel ${hit}`);
      if (!w.p.every(Number.isFinite)) throw new Error('the walker left the numbers');
    }
  }
  // The dungeon on foot: every stair in two worlds (8, 4, 11 has three spirals), and in the first a bridge, a pit, a secret door.
  let climbed = 0, spirals = 0;
  for (const seed of quick ? [1] : [1, 11]){
  const desc = DG.dungeonDesc({ D: 8, floors: 4, seed }), plan = DG.dungeonPlan(desc), b = DG.buildDungeon(desc, { plan });
  const dag = dagWorld(b.store, b.root, 8).solid, holes = DG.secretDoors(plan);
  const world = M.openWorld(M.withHoles(dag, holes), 256), shut = M.openWorld(dag, 256);
  const { N, codes } = plan, kindAt = c => DG.TILES[codes[c] >> DG.CODE_SHIFT];
  const never = wk => { if (M.inside(world, o, wk.p)) throw new Error(`inside the dungeon at ${wk.p}`); };
  const put = (x, y, z) => { const wk = M.createWalker([x, y + o.eye, z]); frames(M, wk, world, 30, {}); return wk; };
  const route = (wk, pts, what, run = false) => { for (const [x, z] of pts) if (!steer(M, wk, world, x, z, { check: never, run })) throw new Error(`${what}: stuck at ${wk.p.map(v => v.toFixed(2))} on the way to ${x}, ${z}`); };
  for (const s of plan.seeds.stairs){
    const e = [DG.DX[s.d], DG.DZ[s.d]], c0 = [s.x * 16 + 8, s.z * 16 + 8], y0 = 16 * s.f + 2;
    // From 3 into the lower mouth's cell, to 3 into the upper mouth's, and back.
    const lowMouth = [c0[0] + e[0] * 11, c0[1] + e[1] * 11];
    const pts = [];
    if (!s.spiral){
      pts.push([c0[0] + e[0] * 6, c0[1] + e[1] * 6], [c0[0] - e[0] * 6, c0[1] - e[1] * 6], [c0[0] - e[0] * 11, c0[1] - e[1] * 11]);
    } else {
      // Round the shaft at radius 5, a full turn the way the angle climbs (from e toward its left, f).
      const f = [-e[1], e[0]];
      pts.push([c0[0] + e[0] * 6, c0[1] + e[1] * 6]);
      for (let k = 0; k <= 32; k++){ const t = 2 * Math.PI * k / 32; pts.push([c0[0] + 5 * (Math.cos(t) * e[0] + Math.sin(t) * f[0]), c0[1] + 5 * (Math.cos(t) * e[1] + Math.sin(t) * f[1])]); }
      pts.push([c0[0] + e[0] * 6, c0[1] + e[1] * 6], lowMouth);
      spirals++;
    }
    // On a floor, or a voxel down in a channel's water (a corridor with water at the mouth).
    const onFloor = (y, g) => y === g || y === g - 1;
    const wk = put(lowMouth[0], y0, lowMouth[1]);
    if (!onFloor(wk.p[1], y0)) throw new Error(`stair at ${s.x}, ${s.z}: the lower mouth isn't at y ${y0} (${wk.p[1]})`);
    route(wk, pts, `${s.spiral ? 'spiral' : 'stair'} at ${s.x}, ${s.z} floor ${s.f}, up`);
    frames(M, wk, world, 30, {});
    if (!onFloor(wk.p[1], y0 + 16)) throw new Error(`${s.spiral ? 'spiral' : 'stair'} at ${s.x}, ${s.z}: climbed to y ${wk.p[1]}, not ${y0 + 16}`);
    route(wk, pts.slice(0, -1).reverse().concat([s.spiral ? lowMouth : lowMouth]), `${s.spiral ? 'spiral' : 'stair'} at ${s.x}, ${s.z}, down`);
    frames(M, wk, world, 30, {});
    if (!onFloor(wk.p[1], y0)) throw new Error(`${s.spiral ? 'spiral' : 'stair'} at ${s.x}, ${s.z}: came down to y ${wk.p[1]}, not ${y0}`);
    // And up again at a run, which climbs (the page's shift): the stair's walls rubbed on the way never climbed.
    route(wk, pts, `${s.spiral ? 'spiral' : 'stair'} at ${s.x}, ${s.z}, up at a run`, true);
    frames(M, wk, world, 30, {});
    if (!onFloor(wk.p[1], y0 + 16)) throw new Error(`${s.spiral ? 'spiral' : 'stair'} at ${s.x}, ${s.z}: ran up to y ${wk.p[1]}, not ${y0 + 16}`);
    climbed++;
  }
  if (seed !== 1) continue;
  // A bridge: along its row from one end's gallery to the other's, never below the gallery.
  { const C = codes.length;
    const c = [...codes.keys()].find(i => kindAt(i).kind === DG.ROOM && kindAt(i).down && (codes[i] & 3) && kindAt(i).s[(codes[i] & 3) === DG.V_BRIDGE_X ? 0 : 2] !== 2);
    if (c === undefined || C < 1) throw new Error('no bridge to cross');
    const alongX = (codes[c] & 3) === DG.V_BRIDGE_X, f = c / (N * N) | 0, cx = (c % N) * 16, cz = ((c / N | 0) % N) * 16, y = 16 * f + 2;
    let n = 0; for (let i = c; kindAt(i).kind === DG.ROOM && (codes[i] & 3); i += alongX ? 1 : N) n++;
    const start = alongX ? [cx + 3.5, cz + 8] : [cx + 8, cz + 3.5], end = alongX ? [cx + 16 * n - 3.5, cz + 8] : [cx + 8, cz + 16 * n - 3.5];
    const wk = put(start[0], y, start[1]);
    route(wk, [end], 'the bridge');
    if (!steer(M, wk, world, end[0], end[1], { check: k => { if (k.p[1] < y - 1e-9) throw new Error(`fell off the bridge at ${k.p}`); } })) throw new Error('the bridge');
  }
  // A pit: from the side of its cell to the middle, and down to the room below.
  { const c = [...codes.keys()].find(i => kindAt(i).kind === DG.ROOM && !kindAt(i).down && (codes[i] & DG.V_PIT));
    if (c === undefined) throw new Error('no pit to fall down');
    const f = c / (N * N) | 0, cx = (c % N) * 16, cz = ((c / N | 0) % N) * 16;
    const wk = put(cx + 8, 16 * f + 2, cz + 1.5);
    steer(M, wk, world, cx + 8, cz + 8, { check: never });
    frames(M, wk, world, 90, {});
    if (!(wk.p[1] < 16 * f && wk.p[1] >= 16 * (f - 1) + 2 && wk.ground)) throw new Error(`the pit at cell ${c}: the walker is at y ${wk.p[1]}`); }
  // A secret door: through it with the holes, flush against it without.
  { let c = -1, d = -1;
    for (let i = 0; i < codes.length && c < 0; i++){ const v = codes[i] & 255; if (kindAt(i).kind === DG.ROOM && !kindAt(i).down && v >> 4) { c = i; d = [0, 1, 2, 3].find(k => v >> 4 & 1 << k); } }
    if (c < 0) throw new Error('no secret door');
    const f = c / (N * N) | 0, cx = (c % N) * 16 + 8, cz = ((c / N | 0) % N) * 16 + 8, far = [cx + 16 * DG.DX[d], cz + 16 * DG.DZ[d]];
    const wk = put(cx - 2 * DG.DX[d], 16 * f + 2, cz - 2 * DG.DZ[d]);
    route(wk, [far], 'the secret door');
    const ws = M.createWalker([cx - 2 * DG.DX[d], 16 * f + 2 + o.eye, cz - 2 * DG.DZ[d]]);
    frames(M, ws, shut, 30, {});
    if (steer(M, ws, shut, far[0], far[1], { max: 240 })) throw new Error('a secret door let a walker through with no holes');
    const a = d < 2 ? 0 : 2, face = d & 1 ? (a ? cz : cx) + 6 : (a ? cz : cx) - 6;
    if (!near(ws.p[a], face + (d & 1 ? -o.half : o.half))) throw new Error(`the shut secret door stopped the walker at ${ws.p[a]}, not flush at ${face}`); }
  }
  if (!climbed || !spirals) throw new Error('no stairs and spirals climbed');
  /* The city on foot (docs/city-log.md): from the corridor outside the tallest tower's
     core, in at its door, up its switchback (one lane a storey: −x climbing +z on even
     storeys, +x climbing −z on odd ones, landings at both ends), out at the landing's
     door onto that storey's corridor, and back down; never inside. city-core's own test
     walks every building with a stand-in walker; this is the real one on the real DAG. */
  let storeys = 0;
  { const desc = CT.cityDesc({ D: 9, seed: 1 }), plan = CT.cityPlan(desc), b = CT.buildCity(desc, { plan });
    const world = M.openWorld(dagWorld(b.store, b.root, 9).solid, 512);
    const never = wk => { if (M.inside(world, o, wk.p)) throw new Error(`inside the city at ${wk.p}`); };
    const T = plan.buildings.reduce((a, c) => c.F > a.F ? c : a), X = 8 * T.cx, Z = 8 * T.cz, n = quick ? 2 : 4;
    const A = X + 3.5, Bl = X + 11.5, lo = Z + 2, hi = Z + 13, door = [X + 3.5, Z + 3.5], out = [X - 4, Z + 3.5];
    const pts = [door, [A, lo]];
    for (let s = 0; s < n; s++) pts.push(...(s % 2 === 0 ? [[A, hi], [Bl, hi]] : [[Bl, lo], [A, lo]]));
    pts.push(door, out);
    const wk = M.createWalker([out[0], 9 + o.eye, out[1]]);
    frames(M, wk, world, 30, {});
    if (wk.p[1] !== 9) throw new Error(`the tower's corridor isn't at y 9 (${wk.p[1]})`);
    for (const [x, z] of pts.slice(1)) if (!steer(M, wk, world, x, z, { check: never })) throw new Error(`the tower's stair: stuck at ${wk.p.map(v => v.toFixed(2))} on the way to ${x}, ${z}`);
    frames(M, wk, world, 30, {});
    if (wk.p[1] !== 9 + 8 * n) throw new Error(`climbed the tower's stair to y ${wk.p[1]}, not ${9 + 8 * n}`);
    if (CT.kindOfCode(CT.codeAt(plan, T.cx - 1, 1 + n, T.cz)) !== CT.K_ROOM) throw new Error('out of the core onto something not a storey');
    for (const [x, z] of [...pts.slice(0, -1).reverse(), out]) if (!steer(M, wk, world, x, z, { check: never })) throw new Error(`the tower's stair down: stuck at ${wk.p.map(v => v.toFixed(2))} on the way to ${x}, ${z}`);
    frames(M, wk, world, 30, {});
    if (wk.p[1] !== 9) throw new Error(`came down the tower's stair to y ${wk.p[1]}, not 9`);
    storeys = n; }
  /* The city's second round on foot (docs/city-log.md §10), D = 10 seed 1, the real walker on the
     real DAG, never inside: in at the station's front door, up the grand stair to the concourse,
     between the buffers onto the track, out through the end wall and along the viaduct over the
     river; into the stadium by a tunnel, across the pitch and up the stands to the walkway at the
     top; in at the cathedral's portal and up the nave's middle aisle to the apse; down a river's
     steps to the water and back; from a pier aboard a ship. Each thing's places are worked out
     here from its frame (X from its front, Z across) and its front side. */
  const second = [];
  if (!quick){
    const desc = CT.cityDesc({ D: 10, seed: 1 }), plan = CT.cityPlan(desc), b = CT.buildCity(desc, { plan });
    const world = M.openWorld(dagWorld(b.store, b.root, 10).solid, 1024);
    const never = wk => { if (M.inside(world, o, wk.p)) throw new Error(`inside the city at ${wk.p}`); };
    // A thing's frame to the world: (X, Z) in it → world (x, z), at a voxel's middle.
    const toWorld = (T, d, flip, X, Z) => {
      const [na, nc] = CT.MARK_SIZE[T.mk], Zf = flip ? 8 * nc - 1 - Z : Z;
      const [wx, wz] = d === 0 ? [X, Zf] : d === 1 ? [8 * na - 1 - X, Zf] : d === 2 ? [Zf, X] : [Zf, 8 * na - 1 - X];
      return [8 * T.x0 + wx + 0.5, 8 * T.z0 + wz + 0.5];
    };
    const go = (wk, T, d, flip, route, what, y) => {
      for (const [X, Z] of route){
        const [x, z] = toWorld(T, d, flip, X, Z);
        if (!steer(M, wk, world, x, z, { check: never, max: 6000, run: false })) throw new Error(`${what}: stuck at ${wk.p.map(v => v.toFixed(2))} on the way to (${X}, ${Z})`);
      }
      frames(M, wk, world, 30, {});
      if (y !== undefined && wk.p[1] !== y) throw new Error(`${what}: at y ${wk.p[1]}, not ${y}`);
    };
    const start = (T, d, flip, X, Z) => { const [x, z] = toWorld(T, d, flip, X, Z), wk = M.createWalker([x, 9 + o.eye, z]); frames(M, wk, world, 30, {}); return wk; };
    const mark = mk => plan.buildings.find(B => B.mk === mk);
    { const S = mark(CT.STATION), wk = start(S, S.front, 0, -4, 40);
      go(wk, S, S.front, 0, [[8, 40], [52, 40]], 'up the station\'s stair', 26);
      go(wk, S, S.front, 0, [[56, 40], [70, 40], [204, 40], [240, 40]], 'onto the track and out to the viaduct', 25);
      // Along the viaduct, over the river, to the world's edge.
      const along = plan.features.railway.axis, ex = along === 0 ? 24 : wk.p[0], ez = along === 0 ? wk.p[2] : 24;
      if (!steer(M, wk, world, ex, ez, { check: never, max: 9000 })) throw new Error(`along the viaduct: stuck at ${wk.p.map(v => v.toFixed(2))}`);
      frames(M, wk, world, 30, {});
      if (wk.p[1] !== 25) throw new Error(`along the viaduct at y ${wk.p[1]}, not 25`);
      second.push('the station and the viaduct'); }
    { const S = mark(CT.STADIUM), wk = start(S, S.front, 0, 3, 104);
      go(wk, S, S.front, 0, [[80, 104]], 'through the tunnel onto the pitch', 9);
      go(wk, S, S.front, 0, [[80, 33]], 'up the stands', 29);
      second.push('the stadium'); }
    { const S = mark(CT.CATHEDRAL), wk = start(S, S.front, 0, 4, 103);
      go(wk, S, S.front, 0, [[30, 103], [170, 103]], 'up the nave', 9);
      second.push('the cathedral'); }
    { // A river's steps: the bank's tile beside a flight, through its railing's opening, to the water and back.
      const NT = plan.NT, c = plan.g0.findIndex(v => CT.kindOfCode(v) === CT.K_GROUND && CT.groundType(v) === CT.G_STAIR);
      const tx = c % NT, tz = c / NT | 0, side = plan.g0[c] >> 3 & 7, bx = 8 * (tx + CT.DX[side]) + 4, bz = 8 * (tz + CT.DZ[side]) + 4;
      const wx = 8 * (tx - CT.DX[side]) + 4, wz = 8 * (tz - CT.DZ[side]) + 4, wk = M.createWalker([bx, 9 + o.eye, bz]);
      frames(M, wk, world, 30, {});
      if (!steer(M, wk, world, wx, wz, { check: never })) throw new Error(`down the river's steps: stuck at ${wk.p.map(v => v.toFixed(2))}`);
      frames(M, wk, world, 30, {});
      if (wk.p[1] !== 4) throw new Error(`down the river's steps to y ${wk.p[1]}, not 4`);
      if (!steer(M, wk, world, bx, bz, { check: never })) throw new Error(`up the river's steps: stuck at ${wk.p.map(v => v.toFixed(2))}`);
      frames(M, wk, world, 30, {});
      if (wk.p[1] !== 9) throw new Error(`up the river's steps to y ${wk.p[1]}, not 9`);
      second.push('a river\'s steps'); }
    { // Aboard: from the pier (Z < 0 in the ship's frame) through the gangway (X 24…56) to the deck's middle.
      const O = plan.objects.find(T => T.mk === CT.SHIP), wk = start(O, O.d, O.v & 8, 40, -4);
      go(wk, O, O.d, O.v & 8, [[40, 12]], 'aboard the ship', 9);
      second.push('a ship'); }
  }
  return { climbed, spirals, storeys, second };
}

test('the walker keeps its promises (the world, never inside, steps, jumps, the dungeon on foot)', async t => {
  const r = await suite(REAL);
  t.diagnostic(`stairs climbed up and down: ${r.climbed}, ${r.spirals} of them spirals; a city tower's ${r.storeys} storeys; the second round: ${r.second.join(', ')}`);
  assert.equal(r.second.length, 5);
});

test('the wish and the look follow the page\'s camera', () => {
  // The page's fwd() and its right, cross(fwd, up), written out here.
  for (const yaw of [0, 0.7, -2.1, 3]){
    const f = [Math.sin(yaw), Math.cos(yaw)], rt = [-Math.cos(yaw), Math.sin(yaw)];
    const w = REAL.wishOf(yaw, 1, 0), s = REAL.wishOf(yaw, 0, 1), d = REAL.wishOf(yaw, 1, 1);
    assert.ok(near(w[0], f[0]) && near(w[1], f[1]) && near(s[0], rt[0]) && near(s[1], rt[1]));
    assert.ok(near(Math.hypot(...d), 1), 'a diagonal is no faster');
  }
  // Right turns right (the forward goes toward the right), up looks up, pitch is held short of straight up.
  const c = { yaw: 0.5, pitch: 0 }, r = REAL.lookBy(c, 10, 0, 1000), u = REAL.lookBy(c, 0, -10, 1000);
  const f0 = [Math.sin(c.yaw), Math.cos(c.yaw)], f1 = [Math.sin(r.yaw), Math.cos(r.yaw)], right = [-Math.cos(c.yaw), Math.sin(c.yaw)];
  assert.ok((f1[0] - f0[0]) * right[0] + (f1[1] - f0[1]) * right[1] > 0);
  assert.ok(u.pitch > 0 && REAL.lookBy(c, 0, -1e6, 1000).pitch === 1.55);
});

/* Each mutant: [name, the text, what replaces it]. */
const MUTANTS = [
  ['no step up', 'if ((wasGround || w.ground) && stepUp(', 'if (false && stepUp('],
  ['steps of two', 'moveAxis(w, world, 1, w.o.step);', 'moveAxis(w, world, 1, 2 * w.o.step);'],
  ['no snap down', 'if (wasGround && !w.ground && v[1] <= 0){', 'if (false){'],
  ['loose clamp', 'if (world(lo, hi)){ p[a] = L - ext[1]; return true; }', 'if (world(lo, hi)){ p[a] = L - ext[1] + 0.01; return true; }'],
  ['short test', 'for (let L = Math.floor(edge + EPS) - 1; L + 1 > to + EPS; L--){', 'for (let L = Math.floor(edge + EPS) - 1; L + 1 > to + 1; L--){'],
  ['air jump', 'if (input.jump && w.ground){', 'if (input.jump){'],
  ['never settles', 'if (inside(world, o, p)) settle(w, world);', ''],
  ['holes ignored', 'if (!holes || !holes.length) return solid;', 'return solid;'],
  ['hole cut short', 'if (H[a] > h[a + 3]){', 'if (H[a] > h[a + 3] + 1){'],
  ['no floor outside', 'if (lo[1] < 0) return true;', ''],
  ['outside solid', 'if (L[0] >= H[0] || L[1] >= H[1] || L[2] >= H[2]) return false;', 'if (L[0] >= H[0] || L[1] >= H[1] || L[2] >= H[2]) return true;'],
  ['no climbing', 'const climb = input.climb ? climbOf(w, world, mv, w.climbing) : null;', 'const climb = null;'],
  ['climb without a wall', "if (Math.abs(m) > PUSH && besideWall(w, world, a, Math.sign(m))) return 'up';", "if (Math.abs(m) > PUSH) return 'up';"],
  ['climb the far wall', "if (Math.abs(m) > PUSH && besideWall(w, world, a, Math.sign(m))) return 'up';", "if (Math.abs(m) > PUSH && besideWall(w, world, a, -Math.sign(m))) return 'up';"],
  ['no hang', "else if (climb === 'hang'){ v1 = 0; dy = 0; }", ''],
  ['hangs without a climb', '  if (!holding) return null;\n', '\n'],
  ['hangs one side', 'for (const a of [0, 2]) for (const s of [-1, 1]) if', 'for (const a of [0, 2]) for (const s of [1]) if'],
  ['a wall a hair away', 'if (Math.abs(edge - L) > EPS) return false;', ''],
  ['climbs at walking speed', "v1 = o.climb * (input.sprint ? o.sprint : 1);", "v1 = o.speed * (input.sprint ? o.sprint : 1);"],
  ['no climbing run', "v1 = o.climb * (input.sprint ? o.sprint : 1);", "v1 = o.climb;"],
  ['soft on the wall', 'w.ground || w.climbing ? o.accel : o.airAccel', 'w.ground ? o.accel : o.airAccel'],
  ['drop lands a layer high', 'p[1] = a + 1;\n  w.v[0]', 'p[1] = a + 2;\n  w.v[0]'],
  ['drop: no rock under the world', 'let a = -1, b = Math.floor(p[1] + EPS) - 1;', 'let a = 0, b = Math.floor(p[1] + EPS) - 1;'],
  ['drop: the halving off by one', 'if (world(lo, hi)) a = m; else b = m - 1;', 'if (world(lo, hi)) a = m; else b = Math.max(a, m - 2);'],
  ['strafe backwards','let x = forward * s - strafe * c, z = forward * c + strafe * s;', 'let x = forward * s + strafe * c, z = forward * c - strafe * s;'],
];
test('every mutant of the walker is caught', async t => {
  const src = readFileSync(join(HERE, '..', 'walk-core.js'), 'utf8');
  const dir = mkdtempSync(join(tmpdir(), 'walk-mutants-'));
  try {
    for (const [k, [name, from, to]] of MUTANTS.entries()){
      assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in walk-core.js`);
      const file = join(dir, `walk-mutant-${k}.mjs`);
      writeFileSync(file, src.replace(from, to));
      const M = await import(pathToFileURL(file).href);
      let caught = null;
      try {
        await suite(M, { quick: true });
        // The wish's own promise, for the mutant that only turns it.
        const s = M.wishOf(0.7, 0, 1);
        if (!(near(s[0], -Math.cos(0.7)) && near(s[1], Math.sin(0.7)))) throw new Error('strafe isn\'t the page\'s right');
      } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${caught.message.split('\n')[0]}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
