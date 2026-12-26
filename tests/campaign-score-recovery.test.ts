import assert from 'node:assert/strict';
import test from 'node:test';
import { completeArcadeStage, readCheckpoint } from '../src/game/campaign.ts';

test('a fractional saved Arcade score resumes and can record the next victory', () => {
  const checkpoint = readCheckpoint({ seed: 42, stage: 2, difficulty: 'normal', score: 1234.6 });
  assert.ok(checkpoint);
  assert.equal(checkpoint.score, 1235);
  const result = completeArcadeStage(checkpoint, 1500, 2, 1);
  assert.equal(result.next?.stage, 3);
  assert.equal(result.next?.results?.at(-1)?.points, 265);
});

test('unsafe saved scores cannot enter the Arcade progression system', () => {
  for (const score of [Infinity, NaN, -1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(readCheckpoint({ seed: 42, stage: 2, difficulty: 'normal', score }), null);
  }
});
