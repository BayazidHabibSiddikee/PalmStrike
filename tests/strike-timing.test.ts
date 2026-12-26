import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STRIKE_CONTACT_PHASE, strikePoseAmount } from '../src/game/strikeTiming.ts';
import { VrmSkeletalRetargeter } from '../src/vrmRetargeter.ts';

test('unarmed fallback anticipates, reaches contact on time and recovers smoothly', () => {
  assert.equal(strikePoseAmount(0), 0);
  assert.ok(strikePoseAmount(0.06) < 0);
  assert.equal(strikePoseAmount(STRIKE_CONTACT_PHASE), 1);
  assert.equal(strikePoseAmount(0.42), 1);
  assert.ok(strikePoseAmount(0.7) > 0 && strikePoseAmount(0.7) < 1);
  assert.equal(strikePoseAmount(1), 0);
  for (const boundary of [0.12, STRIKE_CONTACT_PHASE, 0.42]) {
    assert.ok(Math.abs(strikePoseAmount(boundary - 1e-5) - strikePoseAmount(boundary + 1e-5)) < 1e-5);
  }
  assert.equal(strikePoseAmount(NaN), 0);
});

test('each procedural punch extends the corresponding hand at contact', () => {
  const rig = Object.create(VrmSkeletalRetargeter.prototype);
  const pose = (side: 'left' | 'right', p: number) =>
    Reflect.get(rig, 'evaluatePose').call(rig, side + '_punch', p, 0);
  for (const side of ['left', 'right'] as const) {
    const active = side === 'left' ? 'leftTarget' : 'rightTarget';
    const other = side === 'left' ? 'rightTarget' : 'leftTarget';
    const start = pose(side, 0), contact = pose(side, STRIKE_CONTACT_PHASE), end = pose(side, 1);
    assert.ok(contact[active][2] > start[active][2] + 0.4);
    assert.ok(contact[other][2] < contact[active][2] - 0.4);
    assert.deepEqual(end[active], start[active]);
  }
});
