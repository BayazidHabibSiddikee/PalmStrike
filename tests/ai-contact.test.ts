import assert from 'node:assert/strict';
import test from 'node:test';
import { CombatAI, handReach } from '../src/combatAI.ts';
import { MoveType } from '../src/types.ts';

test('opponent steps into hand reach against an idle player across starting gaps', () => {
  for (const fps of [30, 60, 90]) {
    for (let seed = 1; seed <= 32; seed++) {
      const ai = new CombatAI();
      ai.reset(seed % 4);
      ai.setSeed(seed * 7919);
      let gap = 2.1 + (seed % 9) * 0.35;
      let hits = 0;
      for (let i = 0; i < fps * 15; i++) {
        const action = ai.update(1 / fps, gap, 1, false, false);
        if (action.executeAttack && gap <= handReach(action.executeAttack)) {
          hits++;
          gap += 0.45;
        }
        gap = Math.max(1.15, Math.hypot(gap - action.desiredAdvance * 2.15 / fps,
          action.desiredStrafe * 2.15 / fps));
      }
      assert.ok(hits > 0, 'seed ' + seed + ' at ' + fps + ' fps');
    }
  }
});

test('ordinary punches and heavies cannot reach a two-unit gap', () => {
  for (const move of [MoveType.LEFT_PUNCH, MoveType.RIGHT_PUNCH, MoveType.HEAVY_STRIKE]) {
    assert.ok(handReach(move) < 2 && handReach(move) > 1.15);
  }
});
