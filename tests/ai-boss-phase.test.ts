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

test('phase-two bosses use distinct, telegraphed personality tactics', () => {
  for (const personality of ['measured', 'counter', 'pressure', 'adaptive'] as const) {
    const ai = new CombatAI();
    ai.reset(3, false, personality, true);
    ai.setSeed(1234);
    const phase = ai.update(0.01, 2, 0.49, false, false);
    assert.equal(phase.bossPhase2Triggered, true);
    const tactic = ai.update(0.75, 2, 0.49, false, false);
    assert.equal(tactic.executeAttack, undefined);
    if (personality === 'measured') {
      assert.equal(tactic.state, AIState.RETREAT);
      assert.ok(tactic.desiredAdvance < 0);
    } else if (personality === 'counter') {
      assert.equal(tactic.state, AIState.DEFEND);
      assert.equal(ai.consumeParry(), false);
    } else {
      assert.equal(tactic.state, AIState.TELEGRAPH);
      assert.equal(tactic.triggerTelegraphAudio, true);
      assert.ok(tactic.stateDuration >= 0.46);
    }
  }
});

test('adaptive phase responds to sustained observed guard with a telegraphed heavy', () => {
  const ai = new CombatAI();
  ai.reset(3, false, 'adaptive', true);
  ai.update(0.01, 2, 0.49, true, false);
  const tactic = ai.update(0.75, 2, 0.49, true, false);
  assert.equal(tactic.state, AIState.TELEGRAPH);
  assert.equal(tactic.move, MoveType.HEAVY_STRIKE);
  assert.equal(tactic.executeAttack, undefined);
});

test('phase-two tactics retain visible lead-in across frame-by-frame simulations', () => {
  for (const personality of ['measured', 'counter', 'pressure', 'adaptive'] as const) {
    for (const seed of [1, 17, 983]) {
      const ai = new CombatAI();
      ai.reset(3, false, personality, true);
      ai.setSeed(seed);
      let announced = false;
      let attacks = 0;
      for (let frame = 0; frame < 1800; frame++) {
        if (frame % 100 === 0) ai.recordPlayerMove(frame % 200 ? MoveType.RIGHT_PUNCH : MoveType.LEFT_PUNCH);
        const decision = ai.update(1 / 60, 2, 0.45, frame % 240 < 70, false);
        if (decision.state === AIState.TELEGRAPH || decision.state === AIState.SPECIAL) announced = true;
        if (decision.executeAttack) {
          assert.ok(announced, personality + ' must announce every attack');
          announced = false;
          attacks++;
        }
      }
      assert.ok(attacks > 0, personality + ' must continue participating');
    }
  }
});
