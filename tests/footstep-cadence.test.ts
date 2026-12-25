import test from 'node:test';
import assert from 'node:assert/strict';
import { FootstepCadence } from '../src/game/footstepCadence.ts';

test('walking cadence is frame-rate independent and stops outside locomotion', () => {
  const count = (fps: number) => {
    const cadence = new FootstepCadence();
    let steps = 0;
    for (let i = 0; i < fps * 10; i++) steps += Number(cadence.update(1 / fps, 0.5, true));
    return steps;
  };
  assert.ok(Math.abs(count(30) - count(60)) <= 1);
  const cadence = new FootstepCadence();
  cadence.update(0.1, 1, true);
  assert.equal(cadence.update(0.1, 1, false), false);
  assert.equal(cadence.update(0.1, 1, true), false);
  assert.equal(cadence.update(NaN, 1, true), false);
  assert.equal(cadence.update(10, 1, true), false);
});
