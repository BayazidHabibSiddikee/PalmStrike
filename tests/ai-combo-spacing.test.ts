import assert from 'node:assert/strict';
import test from 'node:test';
import { CombatAI } from '../src/combatAI.ts';
import { AIState, MoveType } from '../src/types.ts';

function beginCombo(): CombatAI {
  for (let seed = 1; seed <= 100; seed++) {
    const ai = new CombatAI();
    ai.reset(3, false, 'pressure');
    ai.setSeed(seed);
    for (let frame = 0; frame < 240; frame++) {
      const decision = ai.update(1 / 60, 2, 1, false, false);
      if (decision.state === AIState.ATTACK && Reflect.get(ai, 'comboAttacksRemaining') > 0) return ai;
    }
  }
  throw new Error('No seeded combo found');
}

test('combo follow-ups reassess spacing before committing to another strike', () => {
  for (const [distance, expected] of [[3.4, AIState.APPROACH], [1.1, AIState.RETREAT], [2, AIState.TELEGRAPH]] as const) {
    const ai = beginCombo();
    let decision;
    for (let frame = 0; frame < 60; frame++) {
      decision = ai.update(1 / 60, distance, 1, false, false);
      if (decision.state !== AIState.ATTACK) break;
    }
    assert.equal(decision?.state, expected);
    assert.equal(decision?.triggerTelegraphAudio, expected === AIState.TELEGRAPH);
    if (expected !== AIState.TELEGRAPH) assert.equal(decision?.move, MoveType.NONE);
  }
});
