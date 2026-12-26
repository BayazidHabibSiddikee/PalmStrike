import assert from 'node:assert/strict';
import test from 'node:test';
import { KnockoutPresentation } from '../src/game/knockoutPresentation.ts';

test('online knockouts fall independently, hold, and reset on authoritative respawn', () => {
  const clock = new KnockoutPresentation();
  assert.equal(clock.update('a', true, 0.25), 0.25);
  assert.equal(clock.update('b', true, 0.1), 0.1);
  assert.equal(clock.update('a', true, 2), 1);
  assert.equal(clock.update('a', true, NaN), 1);
  assert.equal(clock.isDown('a'), true);
  assert.equal(clock.update('a', false, 0.1), 0);
  assert.equal(clock.isDown('a'), false);
  assert.equal(clock.update('a', true, 0.2), 0.2);
  clock.retain(new Set(['a']), 'self');
  assert.equal(clock.isDown('b'), false);
  clock.clear();
  assert.equal(clock.isDown('a'), false);
});
