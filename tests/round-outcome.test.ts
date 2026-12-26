import test from 'node:test';
import assert from 'node:assert/strict';
import { nextLocalRoundNumber, resolveLocalRound, roundTimeoutOutcome, type RoundOutcome } from '../src/game/roundOutcome.ts';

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

test('best of three resolves only on a second win, with draws replaying the round', () => {
  let score = { p1: 0, p2: 0 };
  let round = 1;
  const play = (outcome: RoundOutcome) => {
    const previous = { ...score };
    const result = resolveLocalRound(score, outcome, 2);
    assert.deepEqual(score, previous, 'resolution must not mutate the previous score');
    score = result.score;
    if (!result.matchWinner) round = nextLocalRoundNumber(round, outcome);
    return result.matchWinner;
  };
  assert.equal(play('draw'), null);
  assert.equal(round, 1);
  assert.deepEqual(score, { p1: 0, p2: 0 });
  assert.equal(play('p1'), null);
  assert.equal(round, 2);
  assert.equal(play('p2'), null);
  assert.equal(round, 3);
  assert.equal(play('draw'), null);
  assert.equal(round, 3);
  assert.equal(play('p2'), 'p2');
  assert.deepEqual(score, { p1: 1, p2: 2 });
});

test('a sweep ends after two decisive rounds for either fighter', () => {
  for (const winner of ['p1', 'p2'] as const) {
    const first = resolveLocalRound({ p1: 0, p2: 0 }, winner, 2);
    assert.equal(first.matchWinner, null);
    const second = resolveLocalRound(first.score, winner, 2);
    assert.equal(second.matchWinner, winner);
    assert.equal(nextLocalRoundNumber(1, winner), 2);
  }
});
