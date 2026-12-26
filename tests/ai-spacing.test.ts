import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CombatAI } from '../src/combatAI.ts';
import { AIState, MoveType } from '../src/types.ts';

test('an opponent creates space when the fighters crowd each other', () => {
  const ai = new CombatAI();
  ai.reset(2);
  ai.setSeed(1);
  const retreat = ai.update(0.66, 1.2, 1, false, false);
  assert.equal(retreat.state, AIState.RETREAT);
  assert.equal(retreat.move, MoveType.NONE);
  assert.ok(retreat.desiredAdvance < 0);
  assert.equal(retreat.triggerTelegraphAudio, false);
  const spaced = ai.update(0.02, 1.95, 1, false, false);
  assert.notEqual(spaced.state, AIState.RETREAT);
});

test('a dodge does not counterattack a target that has moved out of range', () => {
  const ai = new CombatAI();
  ai.reset(3);
  ai.setSeed(1);
  const dodge = ai.update(0.19, 2, 1, false, false, 1, 1, 0.25, 0.19, 3);
  assert.equal(dodge.state, AIState.DODGE);
  const spaced = ai.update(0.35, 3.2, 1, false, false, 1, 1, 0.7, 0.54, 3);
  assert.equal(spaced.state, AIState.APPROACH);
  assert.equal(spaced.move, MoveType.NONE);
  assert.equal(spaced.executeAttack, undefined);
  assert.equal(spaced.triggerTelegraphAudio, false);
  assert.ok(spaced.desiredAdvance > 0);
});

test('a nearby dodge follow-up retains its telegraph', () => {
  const ai = new CombatAI();
  ai.reset(3);
  ai.setSeed(1);
  assert.equal(ai.update(0.19, 2, 1, false, false, 1, 1, 0.25, 0.19, 3).state, AIState.DODGE);
  const follow = ai.update(0.35, 2, 1, false, false, 1, 1, 0.7, 0.54, 3);
  assert.equal(follow.state, AIState.TELEGRAPH);
  assert.equal(follow.triggerTelegraphAudio, true);
  assert.equal(follow.executeAttack, undefined);
});
