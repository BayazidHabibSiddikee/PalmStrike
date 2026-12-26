import test from 'node:test';
import assert from 'node:assert/strict';
import { LocomotionCycle } from '../src/game/locomotionCycle.ts';
import { VrmSkeletalRetargeter } from '../src/vrmRetargeter.ts';

type LegPose = {
  leftLegRot: number[];
  rightLegRot: number[];
  leftKneeBend: number;
  rightKneeBend: number;
};

function pose(gait: LocomotionCycle, state: 'idle' | 'walk'): LegPose {
  // evaluatePose only needs the gait for these two states.
  const retargeter = Object.assign(Object.create(VrmSkeletalRetargeter.prototype), { gait });
  return Reflect.get(retargeter, 'evaluatePose').call(retargeter, state, 0, 1);
}

test('idle and walk use the same continuous leg pose at a state transition', () => {
  const gait = new LocomotionCycle(1);
  for (let frame = 0; frame < 25; frame++) gait.update(1 / 60, 0.8, 0.6, -0.8, true);
  assert.deepEqual(pose(gait, 'idle'), pose(gait, 'walk'));
  const before = pose(gait, 'walk');
  gait.update(1 / 60, 0, 0, 0, true);
  const after = pose(gait, 'idle');
  for (const side of ['leftLegRot', 'rightLegRot'] as const) {
    for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(after[side][axis] - before[side][axis]) < 0.18);
  }
  for (let frame = 0; frame < 90; frame++) gait.update(1 / 60, 0, 0, 0, true);
  const rest = pose(gait, 'idle');
  assert.ok(Math.abs(rest.leftLegRot[0] + 0.2) < 0.001);
  assert.ok(Math.abs(rest.rightLegRot[0] - 0.22) < 0.001);
  assert.ok(Math.abs(rest.leftKneeBend - 0.32) < 0.001);
  assert.ok(Math.abs(rest.rightKneeBend - 0.24) < 0.001);
});
