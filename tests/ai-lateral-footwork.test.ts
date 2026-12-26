import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CombatAI } from '../src/combatAI.ts';
import { AIState } from '../src/types.ts';

test('approach footwork eases in and out and alternates deterministically', () => {
  const run = () => {
    const ai = new CombatAI();
    ai.reset(2);
    ai.setSeed(17);
    const start = ai.update(0.66, 4, 1, false, false);
    assert.equal(start.state, AIState.APPROACH);
    assert.equal(start.desiredStrafe, 0);
    const middle = ai.update(0.27, 4, 1, false, false);
    assert.ok(Math.abs(middle.desiredStrafe) > 0.3 && Math.abs(middle.desiredStrafe) <= 0.32);
    ai.update(0.29, 4, 1, false, false);
    const next = ai.update(0.27, 4, 1, false, false);
    assert.ok(middle.desiredStrafe * next.desiredStrafe < 0);
    return [middle.desiredStrafe, next.desiredStrafe];
  };
  assert.deepEqual(run(), run());
});

test('training, committed actions and hitstun never add lateral movement', () => {
  const ai = new CombatAI();
  ai.reset(3);
  ai.setSeed(1);
  for (let i = 0; i < 120; i++) assert.equal(ai.update(1 / 60, 4, 1, false, true).desiredStrafe, 0);
  for (let i = 0; i < 600; i++) {
    const decision = ai.update(1 / 60, 2, 1, false, false);
    if (![AIState.APPROACH, AIState.RETREAT, AIState.OBSERVE].includes(decision.state)) {
      assert.equal(decision.desiredStrafe, 0);
    }
  }
  assert.equal(ai.holdHitstun(0.02, 0.3).desiredStrafe, 0);
});
