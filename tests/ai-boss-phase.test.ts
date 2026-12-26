import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CombatAI } from '../src/combatAI.ts';
import { AIState, MoveType } from '../src/types.ts';

test('boss phase interrupts old attacks and gives the player a fresh telegraph', () => {
  const ai = new CombatAI();
  ai.reset(3, false, 'adaptive', true);
  Reflect.set(ai, 'state', AIState.ATTACK);
  Reflect.set(ai, 'stateTimer', 0.2);
  Reflect.set(ai, 'stateDuration', 0.4);
  Reflect.set(ai, 'currentMove', MoveType.HEAVY_STRIKE);
  Reflect.set(ai, 'comboAttacksRemaining', 2);
  const phase = ai.update(1 / 60, 2, 0.49, false, false);
  assert.equal(phase.bossPhase2Triggered, true);
  assert.equal(phase.state, AIState.OBSERVE);
  assert.equal(phase.move, MoveType.NONE);
  assert.equal(phase.executeAttack, undefined);
  assert.equal(ai.consumeParry(), false);
  const pause = ai.update(0.5, 2, 0.49, false, false);
  assert.equal(pause.bossPhase2Triggered, false);
  assert.equal(pause.state, AIState.OBSERVE);
  assert.equal(pause.executeAttack, undefined);
  assert.equal(ai.getPhase(), 2);
});

test('regular high-difficulty and training opponents do not trigger boss phases', () => {
  const regular = new CombatAI();
  regular.reset(3, false, 'pressure');
  assert.equal(regular.update(0.01, 2, 0.2, false, false).bossPhase2Triggered, false);
  assert.equal(regular.getPhase(), 1);
  const training = new CombatAI();
  training.reset(3, false, 'adaptive', true);
  assert.equal(training.update(0.01, 2, 0.2, false, true).bossPhase2Triggered, false);
  assert.equal(training.getPhase(), 1);
  assert.equal(training.update(0.01, 2, 0.2, false, false).bossPhase2Triggered, true);
});
