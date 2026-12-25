import test from 'node:test';
import assert from 'node:assert/strict';
import { roundTimeoutOutcome } from '../src/game/roundOutcome.ts';

test('time limits compare health percentages across different maximum health', () => {
  assert.equal(roundTimeoutOutcome(75, 100, 90, 150), 'p1');
  assert.equal(roundTimeoutOutcome(50, 100, 90, 150), 'p2');
  assert.equal(roundTimeoutOutcome(60, 100, 90, 150), 'draw');
});

test('equal health draws and out-of-range health is bounded', () => {
  assert.equal(roundTimeoutOutcome(100, 100, 100, 100), 'draw');
  assert.equal(roundTimeoutOutcome(0, 100, 0, 150), 'draw');
  assert.equal(roundTimeoutOutcome(120, 100, 150, 150), 'draw');
  assert.equal(roundTimeoutOutcome(-10, 100, 20, 100), 'p2');
});
