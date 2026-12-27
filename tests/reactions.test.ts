import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CombatAI } from '../src/combatAI.ts';
import { DIFFICULTIES } from '../src/constants.ts';
import { AIState, MoveType } from '../src/types.ts';

function opponent(seed: number) {
  const ai = new CombatAI();
  ai.reset(3);
  ai.setSeed(seed);
  return ai;
}

for (const config of Object.values(DIFFICULTIES)) {
  test(config.label + ' rolls once per visible windup across frame rates', () => {
    function simulate(fps: number) {
      const dodges: number[] = [];
      for (let i = 1; i <= 64; i++) {
        const ai = opponent(i * 17777);
        for (let frame = 1; frame <= fps * 0.45; frame++) {
          const elapsed = frame / fps;
          const progress = elapsed / 0.65;
          const decision = ai.update(1 / fps, 2, 1, false, false, config.aiSpeedMult,
            config.aiAggression, progress, elapsed);
          if (decision.triggerDodge) {
            assert.ok(elapsed >= 0.09 && progress < 0.36);
            dodges.push(i);
          }
        }
      }
      return dodges;
    }
    const baseline = simulate(30);
    assert.ok(baseline.length > 0 && baseline.length < 64);
    assert.deepEqual(simulate(144), baseline);
  });
}

test('predictable swings enable one timed parry, canceled by hitstun or expiry', () => {
  for (const alternating of [true, false]) {
    for (const interruption of ['none', 'hit', 'expired']) {
      const ai = opponent(1);
      for (let i = 0; i < 4; i++) {
        ai.recordPlayerMove(alternating && i % 2 ? MoveType.LEFT_PUNCH : MoveType.RIGHT_PUNCH);
      }
      assert.equal(ai.consumeParry(), false);
      assert.equal(ai.update(0.13, 2, 1, false, false, 1, 1, 0.30, 0.13).state, AIState.DEFEND);
      if (interruption === 'hit') ai.forceHitstun(0.3);
      if (interruption === 'expired') ai.update(0.12, 2, 1, false, false);
      assert.equal(ai.consumeParry(), interruption === 'none');
      assert.equal(ai.consumeParry(), false);
    }
  }
});

test('no reactive dodge out of reach, during recovery, training or after contact', () => {
  for (const scenario of ['far', 'recover', 'training', 'late']) {
    const ai = opponent(1);
    if (scenario === 'recover') ai.forceHitstun(0.5);
    const decision = ai.update(0.12, scenario === 'far' ? 4 : 2, 1, false,
      scenario === 'training', 1, 1, scenario === 'late' ? 0.36 : 0.3);
    assert.equal(decision.triggerDodge, undefined);
  }
});
