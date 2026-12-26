import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CombatAI } from '../src/combatAI.ts';
import { AIState, MoveType } from '../src/types.ts';

test('a decision boundary cannot react to a newly recorded attack sequence instantly', () => {
  let matureDefenses = 0;
  for (const level of [0, 1, 2, 3]) {
    for (let seed = 1; seed <= 100; seed++) {
      const setup = () => {
        const ai = new CombatAI();
        ai.reset(level);
        ai.setSeed(Math.imul(seed, 1777777));
        for (let i = 0; i < 3; i++) ai.recordPlayerMove(MoveType.LEFT_PUNCH);
        return ai;
      };
      const fresh = setup();
      Reflect.set(fresh, 'stateTimer', 0.64);
      const immediate = fresh.update(0.02, 2, 1, false, false, 1, 1, 0, 0, level);
      assert.notEqual(immediate.state, AIState.DEFEND);

      const observed = setup();
      observed.update(0.3, 2, 1, false, false, 1, 1, 0, 0, level);
      Reflect.set(observed, 'stateTimer', 0.64);
      const later = observed.update(0.02, 2, 1, false, false, 1, 1, 0, 0, level);
      if (later.state === AIState.DEFEND) matureDefenses++;
    }
  }
  assert.ok(matureDefenses > 0, 'observed pressure can still influence later decisions');
});
