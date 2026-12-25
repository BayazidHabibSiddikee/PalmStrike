import test from 'node:test';
import assert from 'node:assert/strict';
import { localFrameSteps } from '../src/game/localFrameSteps.ts';

test('local play accounts for short slow frames with bounded substeps', () => {
  assert.deepEqual(localFrameSteps(1 / 60, true), { count: 1, dt: 1 / 60 });
  const slow = localFrameSteps(0.12, true);
  assert.equal(slow.count, 3);
  assert.ok(Math.abs(slow.count * slow.dt - 0.12) < 1e-9);
  assert.ok(slow.dt <= 0.05);
  assert.equal(localFrameSteps(0.24, true).count, 3);
});

test('suspended tabs and network play do not replay a backlog', () => {
  assert.deepEqual(localFrameSteps(20, true), { count: 1, dt: 0.05 });
  assert.deepEqual(localFrameSteps(0.12, false), { count: 1, dt: 0.05 });
  assert.ok(Number.isFinite(localFrameSteps(NaN, true).dt));
});
