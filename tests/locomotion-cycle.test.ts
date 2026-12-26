import test from 'node:test';
import assert from 'node:assert/strict';
import { LocomotionCycle } from '../src/game/locomotionCycle.ts';

test('gait distinguishes forward, backward and lateral movement with smooth transitions', () => {
  const gait = new LocomotionCycle();
  for (let i = 0; i < 60; i++) gait.update(1 / 60, 1, 0, 1, true);
  assert.ok(gait.forward > 0.99 && Math.abs(gait.lateral) < 0.01);
  gait.update(1 / 60, 1, 0, -1, true);
  assert.ok(gait.forward > 0, 'direction should not snap');
  for (let i = 0; i < 60; i++) gait.update(1 / 60, 1, 0, -1, true);
  assert.ok(gait.forward < -0.99);
  for (let i = 0; i < 60; i++) gait.update(1 / 60, 1, 1, 0, true);
  assert.ok(gait.lateral > 0.99 && Math.abs(gait.forward) < 0.01);
  for (let i = 0; i < 60; i++) gait.update(1 / 60, 0, 0, 0, false);
  assert.ok(gait.weight < 0.01);
});

test('gait alternates foot lift and remains consistent across frame rates', () => {
  const run = (fps: number) => {
    const gait = new LocomotionCycle();
    let left = false, right = false;
    for (let i = 0; i < fps; i++) {
      gait.update(1 / fps, 1, 0, 1, true);
      left ||= gait.liftLeft > 0.5;
      right ||= gait.liftRight > 0.5;
      assert.ok(gait.liftLeft === 0 || gait.liftRight === 0);
    }
    assert.ok(left && right);
    return gait;
  };
  const a = run(30), b = run(144);
  assert.ok(Math.abs(a.swing - b.swing) < 0.01);
  const safe = new LocomotionCycle();
  safe.update(0.01, NaN, Infinity, NaN, true);
  assert.ok(Number.isFinite(safe.swing) && Number.isFinite(safe.forward));
});

test('stopping retains travel direction while stride and cadence fade', () => {
  const gait = new LocomotionCycle();
  for (let frame = 0; frame < 60; frame++) gait.update(1 / 60, 1, 1, -1, true);
  const { forward, lateral } = gait;
  assert.ok(forward < -0.7 && lateral > 0.7);
  for (let frame = 0; frame < 90; frame++) gait.update(1 / 60, 0, 0, 1, true);
  assert.equal(gait.forward, forward);
  assert.equal(gait.lateral, lateral);
  assert.ok(gait.weight < 0.001);
});
