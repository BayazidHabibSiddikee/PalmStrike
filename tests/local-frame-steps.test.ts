import test from 'node:test';
import assert from 'node:assert/strict';
import { localFrameSteps, transitionFrameSeconds } from '../src/game/localFrameSteps.ts';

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

test('visible round transitions keep time on slow frames without replaying suspended time', () => {
  assert.equal(transitionFrameSeconds(1 / 60, true), 1 / 60);
  assert.equal(transitionFrameSeconds(0.4, true), 0.4);
  assert.equal(transitionFrameSeconds(1.5, true), 0.5);
  assert.equal(transitionFrameSeconds(20, true), 0.05);
  assert.equal(transitionFrameSeconds(0.5, false), 0);
  assert.equal(transitionFrameSeconds(NaN, true), 0.05);
});
