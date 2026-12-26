import assert from 'node:assert/strict';
import test from 'node:test';
import { FINAL_KO_SECONDS, roundTransitionPose } from '../src/game/roundOutcome.ts';

test('a final knockout progresses to a held down pose without getting up', () => {
  assert.deepEqual(roundTransitionPose(FINAL_KO_SECONDS, true), { state: 'ko', progress: 0 });
  assert.deepEqual(roundTransitionPose(FINAL_KO_SECONDS / 2, true), { state: 'ko', progress: 0.5 });
  assert.deepEqual(roundTransitionPose(-0.1, true), { state: 'ko', progress: 1 });
});

test('ordinary rounds still recover before the next round', () => {
  assert.equal(roundTransitionPose(1.5, false).state, 'ko');
  assert.equal(roundTransitionPose(0.5, false).state, 'get_up');
  assert.equal(roundTransitionPose(0, false).progress, 1);
});

test('time decisions leave both fighters standing in final and ordinary rounds', () => {
  for (const final of [false, true]) {
    for (const remaining of [1.2, 0.5, 0]) {
      assert.deepEqual(roundTransitionPose(remaining, final, true), { state: 'idle', progress: 0 });
    }
  }
});
