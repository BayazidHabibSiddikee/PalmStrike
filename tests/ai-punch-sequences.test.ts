import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PunchSequenceRead } from '../src/game/punchSequenceRead.ts';
import { CombatAI } from '../src/combatAI.ts';
import { AIState, MoveType } from '../src/types.ts';

const L = MoveType.LEFT_PUNCH, R = MoveType.RIGHT_PUNCH;
const repeated = [L, L, R, L, L, R, L, L, R];

test('short repeated combinations require multiple correct observations', () => {
  const read = new PunchSequenceRead();
  for (const move of repeated.slice(0, 6)) read.record(move);
  assert.equal(read.isPredictable(), false);
  read.record(L);
  assert.equal(read.isPredictable(), false);
  read.record(L);
  assert.equal(read.isPredictable(), true);
  read.record(L);
  assert.equal(read.isPredictable(), false, 'an unexpected side clears the prediction');
});

test('idle time and other actions clear stale sequence reads', () => {
  const read = new PunchSequenceRead();
  for (const move of repeated) read.record(move);
  assert.equal(read.isPredictable(), true);
  read.advance(2.6);
  assert.equal(read.isPredictable(), false);
  for (const move of repeated) read.record(move);
  read.record(MoveType.BLOCK);
  assert.equal(read.isPredictable(), false);
});

test('four-punch patterns can be learned without treating a single repetition as proof', () => {
  const read = new PunchSequenceRead();
  for (const move of [L, L, R, R, L, L, R, R]) read.record(move);
  assert.equal(read.isPredictable(), false);
  read.record(L);
  assert.equal(read.isPredictable(), false);
  read.record(L);
  assert.equal(read.isPredictable(), true);
  read.advance(1);
  read.record(R);
  assert.equal(read.isPredictable(), true);
});

test('a learned combination permits a delayed reaction to the observed attack', () => {
  const ai = new CombatAI();
  ai.reset(3);
  ai.setSeed(1);
  for (const move of repeated) ai.recordPlayerMove(move);
  const early = ai.update(0.08, 2, 1, false, false, 1, 1, 0.1, 0.08, 3);
  assert.notEqual(early.state, AIState.DEFEND);
  assert.notEqual(early.state, AIState.DODGE);
  const observed = ai.update(0.04, 2, 1, false, false, 1, 1, 0.26, 0.12, 3);
  assert.ok(observed.state === AIState.DEFEND || observed.state === AIState.DODGE);
  assert.equal(observed.executeAttack, undefined);
});
