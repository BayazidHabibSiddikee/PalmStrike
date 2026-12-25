import test from 'node:test';
import assert from 'node:assert/strict';
import { FixedStepClock } from '../server/fixedStepClock.ts';

test('fixed steps retain fractional time across early and late callbacks', () => {
  const clock = new FixedStepClock(100);
  assert.equal(clock.advance(125), 0);
  assert.equal(clock.advance(161), 1);
  assert.equal(clock.advance(251), 2);
  assert.equal(clock.advance(299), 0);
  assert.equal(clock.advance(300), 1);
});

test('long stalls are bounded and do not leave a catch-up backlog', () => {
  const clock = new FixedStepClock(0);
  assert.equal(clock.advance(1025), 5);
  assert.equal(clock.advance(1049), 0);
  assert.equal(clock.advance(1050), 1);
  assert.equal(clock.advance(NaN), 0);
  assert.equal(clock.advance(900), 0);
  assert.equal(clock.advance(1100), 1);
});
