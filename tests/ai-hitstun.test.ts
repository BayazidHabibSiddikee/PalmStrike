import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatAI } from '../src/combatAI.ts';
import { AIState, MoveType } from '../src/types.ts';

test('visible hitstun cancels a pending attack and never executes during recovery', () => {
  const ai = new CombatAI();
  ai.reset(3, false, 'pressure');
  ai.setSeed(1);
  let telegraphed = false;
  for (let frame = 0; frame < 300; frame++) {
    const decision = ai.update(1 / 60, 2, 1, false, false);
    if (decision.state === AIState.TELEGRAPH) { telegraphed = true; break; }
  }
  assert.ok(telegraphed);
  for (let frame = 0; frame < 60; frame++) {
    const decision = ai.holdHitstun(1 / 60, (60 - frame) / 60);
    assert.equal(decision.state, AIState.RECOVER);
    assert.equal(decision.move, MoveType.NONE);
    assert.equal(decision.desiredAdvance, 0);
    assert.equal(decision.executeAttack, undefined);
    assert.equal(decision.triggerDodge, undefined);
  }
  let newTelegraph = false;
  let attack = false;
  for (let frame = 0; frame < 300; frame++) {
    const decision = ai.update(1 / 60, 2, 1, false, false);
    if (decision.state === AIState.TELEGRAPH || decision.state === AIState.SPECIAL) newTelegraph = true;
    if (decision.executeAttack) {
      assert.ok(newTelegraph, 'a new attack needs a new telegraph');
      attack = true;
      break;
    }
  }
  assert.ok(attack);
});

test('a renewed hit extends recovery without releasing an attack', () => {
  const ai = new CombatAI();
  ai.reset(2);
  ai.forceHitstun(0.5);
  for (let frame = 0; frame < 20; frame++) ai.holdHitstun(0.01, 0.3 - frame * 0.01);
  ai.forceHitstun(0.6);
  for (let frame = 0; frame < 50; frame++) {
    const decision = ai.holdHitstun(0.01, 0.6 - frame * 0.01);
    assert.equal(decision.state, AIState.RECOVER);
    assert.equal(decision.executeAttack, undefined);
  }
});
