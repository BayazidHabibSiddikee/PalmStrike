import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatAI } from '../src/combatAI.ts';
import { AIState, MoveType } from '../src/types.ts';

test('a counter to an observed miss waits for a reaction and retains a telegraph', () => {
  const ai = new CombatAI();
  ai.reset(1);
  ai.setSeed(1);
  ai.recordPlayerMove(MoveType.LEFT_PUNCH);
  ai.recordPlayerWhiff();
  const early = ai.update(0.1, 2, 1, false, false, 1, 1, 0.5, 0.2, 1);
  assert.notEqual(early.state, AIState.TELEGRAPH);
  assert.equal(early.executeAttack, undefined);
  const counter = ai.update(0.15, 2, 1, false, false, 1, 1, 0.75, 0.35, 1);
  assert.equal(counter.state, AIState.TELEGRAPH);
  assert.equal(counter.triggerTelegraphAudio, true);
  assert.equal(counter.executeAttack, undefined);
});

test('new actions and hitstun cancel an old miss observation', () => {
  for (const cancel of ['new action', 'hitstun']) {
    const ai = new CombatAI();
    ai.reset(1);
    ai.setSeed(1);
    ai.recordPlayerWhiff();
    if (cancel === 'new action') ai.recordPlayerMove(MoveType.RIGHT_PUNCH);
    else ai.forceHitstun(0.5);
    const decision = ai.update(0.25, 2, 1, false, false, 1, 1, 0.75, 0.35, 1);
    assert.notEqual(decision.state, AIState.TELEGRAPH);
  }
});

test('a short strike can finish before the opponent reacts to its visible miss', () => {
  const ai = new CombatAI();
  ai.reset(1);
  ai.setSeed(1);
  ai.recordPlayerMove(MoveType.LEFT_PUNCH);
  ai.recordPlayerWhiff();
  const early = ai.update(0.1, 2, 1, false, false, 1, 1, 0.8, 0.25, 1);
  assert.notEqual(early.state, AIState.TELEGRAPH);
  const afterRecovery = ai.update(0.18, 2, 1, false, false, 1, 1, 0, 0, 1);
  assert.equal(afterRecovery.state, AIState.TELEGRAPH);
  assert.equal(afterRecovery.triggerTelegraphAudio, true);
  assert.equal(afterRecovery.executeAttack, undefined);
});

test('an old miss expires without triggering a delayed counter', () => {
  const ai = new CombatAI();
  ai.reset(1);
  ai.setSeed(1);
  ai.recordPlayerWhiff();
  const decision = ai.update(0.5, 2, 1, false, false, 1, 1, 0, 0, 1);
  assert.notEqual(decision.state, AIState.TELEGRAPH);
});

test('selected skill changes early-stage counter frequency without granting instant reactions', () => {
  function counters(skill: number) {
    let count = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const ai = new CombatAI();
      ai.reset(1);
      ai.setSeed(Math.imul(seed, 1777777));
      ai.recordPlayerWhiff();
      const early = ai.update(0.1, 2, 1, false, false, 1, 1, 0.5, 0.2, skill);
      assert.notEqual(early.state, AIState.TELEGRAPH);
      const late = ai.update(0.18, 2, 1, false, false, 1, 1, 0.8, 0.38, skill);
      if (late.state === AIState.TELEGRAPH) count++;
    }
    return count;
  }
  assert.ok(counters(3) > counters(0));
});
