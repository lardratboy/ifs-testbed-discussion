// pad-core: the gamepad mapping, with fake pads (no browser has to own one).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stick, readPad, pickPad, PAD, BUTTON } from '../pad-core.js';

const buttons = (on = {}) => Array.from({ length: 17 }, (_, i) => ({ pressed: (on[i] ?? 0) > 0.5, value: on[i] ?? 0 }));
const pad = (axes = [0, 0, 0, 0], on = {}, mapping = 'standard') => ({ axes, buttons: buttons(on), mapping, connected: true });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} vs ${b}`);

test('stick: radial dead zone, then a square response', () => {
  assert.deepEqual(stick(0.1, 0.1), [0, 0]);                   // |v| = 0.141 < 0.15
  assert.deepEqual(stick(NaN, 0), [0, 0]);
  const [x] = stick(1, 0); near(x, 1);
  const half = PAD.DEAD + (1 - PAD.DEAD) / 2, [h] = stick(half, 0); near(h, 0.25);
  // A diagonal keeps its direction (a per-axis zone would snap 0.2, 0.12 to an axis).
  const [dx, dy] = stick(0.2, 0.12); assert.ok(dx > 0 && dy > 0); near(dy / dx, 0.6);
  // Past the rim (a square gate's corner reads √2) it saturates.
  near(Math.hypot(...stick(1, 1)), 1);
});

test('readPad: sticks, triggers, y axes flipped', () => {
  const r = readPad(pad([1, -1, -1, 1], { [BUTTON.RT]: 1, [BUTTON.LT]: 0.03 }));
  near(r.move[0], 1 / Math.SQRT2); near(r.move[1], 1 / Math.SQRT2);  // pushed away = forward
  near(r.move[2], 1);                                                // LT below its dead zone
  near(r.look[0], -1 / Math.SQRT2); near(r.look[1], -1 / Math.SQRT2); // left and down
  assert.ok(r.active);
  const rest = readPad(pad([0.05, -0.08, 0.02, 0]));
  assert.deepEqual([...rest.move, ...rest.look], [0, 0, 0, 0, 0]); assert.ok(!rest.active);
});

test('readPad: presses are edges, boost is held', () => {
  const a = readPad(pad(undefined, { [BUTTON.RB]: 1, [BUTTON.A]: 1 }));
  assert.deepEqual([...a.pressed].sort(), ['A', 'RB']); assert.ok(a.boost);
  const b = readPad(pad(undefined, { [BUTTON.RB]: 1, [BUTTON.A]: 1 }), a.held);
  assert.equal(b.pressed.size, 0); assert.ok(b.boost);               // still held: no second press
  const c = readPad(pad(undefined, { [BUTTON.Y]: 1 }), b.held);
  assert.deepEqual([...c.pressed], ['Y']); assert.ok(!c.boost);
  assert.ok(readPad(pad(undefined, { [BUTTON.L3]: 1 })).boost);
});

test('readPad: a pad with missing axes or buttons reads as rest', () => {
  const r = readPad({ axes: [0.9], buttons: [], mapping: '' });
  near(r.move[0], ((0.9 - PAD.DEAD) / (1 - PAD.DEAD)) ** 2); assert.deepEqual(r.look, [0, 0]); assert.equal(r.move[2], 0);
  assert.deepEqual(readPad({}).move, [0, 0, 0]);
});

test('pickPad: first connected, standard mapping first', () => {
  const odd = pad(undefined, {}, ''), std = pad(), gone = { ...pad(), connected: false };
  assert.equal(pickPad([null, gone, odd, std]), std);
  assert.equal(pickPad([null, odd]), odd);
  assert.equal(pickPad([null, gone]), null);
  assert.equal(pickPad(undefined), null);
});
