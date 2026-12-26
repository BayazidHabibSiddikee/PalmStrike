import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CombatAI } from '../src/combatAI.ts';
import { AIState, MoveType } from '../src/types.ts';

test('a learned side bias guides a delayed dodge toward the open side', () => {
  for (const [attack, expected] of [
    [MoveType.LEFT_PUNCH, MoveType.DODGE_LEFT],
    [MoveType.RIGHT_PUNCH, MoveType.DODGE_RIGHT],
  ] as const) {
    const ai = new CombatAI();
    ai.reset(3);
    ai.setSeed(1);
    ai.recordPlayerMove(attack);
    ai.recordPlayerMove(attack);
    const early = ai.update(0.05, 2, 1, false, false, 1, 1, 0.12, 0.05, 3);
    assert.notEqual(early.state, AIState.DODGE);
    const reaction = ai.update(0.14, 2, 1, false, false, 1, 1, 0.25, 0.19, 3);
    assert.equal(reaction.state, AIState.DODGE);
    assert.equal(reaction.triggerDodge, expected);
    assert.equal(reaction.executeAttack, undefined);
  }
});
