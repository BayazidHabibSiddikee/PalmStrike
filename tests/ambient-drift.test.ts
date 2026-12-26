import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ambientDriftOffset } from '../src/game/ambientDrift.ts';

test('ambient breeze stays consistent across render and simulation step sizes', () => {
  for (const falling of [false, true]) {
    for (const phase of [0, 1.7, 5.2]) {
      const time = 21;
      const whole = ambientDriftOffset(time, 0.15, phase, falling);
      const steps = [0.1, 0.05, 0].reduce((sum, offset) =>
        sum + ambientDriftOffset(time - offset, 0.05, phase, falling), 0);
      assert.ok(Math.abs(whole - steps) < 1e-12);
      assert.equal(ambientDriftOffset(time, 0, phase, falling), 0);
    }
  }
});
