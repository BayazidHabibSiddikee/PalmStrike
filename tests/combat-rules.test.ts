import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MoveType } from '../src/types.ts';
import { advanceStamina, spendMoveStamina, strikeCapsuleHitsTarget, strikeSegment } from '../src/combatRules.ts';

test('move costs reject attacks that exceed current stamina and exhaust at zero', () => {
  assert.deepEqual(spendMoveStamina({ value: 8, exhausted: false }, MoveType.LEFT_PUNCH), { value: 0, exhausted: true });
  assert.equal(spendMoveStamina({ value: 7.99, exhausted: false }, MoveType.LEFT_PUNCH), null);
  assert.equal(spendMoveStamina({ value: 100, exhausted: true }, MoveType.LEFT_PUNCH), null);
});

test('blocking drains stamina, automatically releases at zero, then recovers after release', () => {
  const light = advanceStamina({ value: 10, exhausted: false }, 0.25, 'block', false);
  assert.equal(light.state.value, 5.5);
  assert.equal(light.guard, 'block');
  const strong = advanceStamina({ value: 5, exhausted: false }, 0.25, 'strong', false);
  assert.equal(strong.state.value, 0);
  assert.equal(strong.guard, 'none');
  assert.equal(strong.state.exhausted, true);
  const recovering = advanceStamina(strong.state, 0.25, 'none', false);
  assert.equal(recovering.state.value, 5.5);
  assert.equal(recovering.state.exhausted, true);
  let recovered = recovering.state;
  for (let i = 0; i < 3; i++) recovered = advanceStamina(recovered, 0.25, 'none', false).state;
  assert.equal(recovered.value, 22);
  assert.equal(recovered.exhausted, false);
});

test('stamina does not regenerate during an attack and invalid time cannot change it', () => {
  const state = { value: 40, exhausted: false };
  assert.deepEqual(advanceStamina(state, 0.2, 'none', true).state, state);
  assert.deepEqual(advanceStamina(state, Number.NaN, 'none', false).state, state);
});

test('swept strike capsule hits a nearby hurtbox and rejects long gaps, side misses and targets behind', () => {
  const [start, end] = strikeSegment({ x: 0, z: 0 }, 0, 1.1, 0.2);
  assert.equal(strikeCapsuleHitsTarget(start, end, { x: 0, z: 1.25 }, 0.18, 0.28), true);
  assert.equal(strikeCapsuleHitsTarget(start, end, { x: 0, z: 1.9 }, 0.18, 0.28), false);
  assert.equal(strikeCapsuleHitsTarget(start, end, { x: 0.9, z: 0.8 }, 0.18, 0.28), false);
  assert.equal(strikeCapsuleHitsTarget(start, end, { x: 0, z: -0.7 }, 0.18, 0.28), false);
});

import { duelYaw, meleeStrikeHitsTarget } from '../src/combatRules.ts';

test('both duel slots connect at close range across the full ring and miss across a gap', () => {
  const start = { x: 0, z: 0 };
  for (const angle of [Math.PI, 0, 2.7, -2.7, Math.PI / 2, -Math.PI / 2]) {
    const at = (r: number) => ({ x: r * Math.sin(angle), z: r * Math.cos(angle) });
    const yaw = duelYaw(start, at(1.3));
    for (const offset of [-0.22, 0.22]) {
      assert.equal(meleeStrikeHitsTarget(start, yaw, at(1.3), 1.35, offset), true);
      assert.equal(meleeStrikeHitsTarget(start, yaw, at(-1.3), 1.35, offset), false);
      assert.equal(meleeStrikeHitsTarget(start, yaw, at(2.4), 1.35, offset), false);
    }
  }
});
