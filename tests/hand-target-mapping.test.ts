import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignAnatomicalHandSides, trackedHandToVrmTarget } from '../src/input/handMapping.ts';
import type { TrackedHandData } from '../src/types.ts';

function hand(x: number, z: number): TrackedHandData {
  return {
    position: { x, y: 0.5, z }, velocity: { x: 0, y: 0, z: 0 },
    pose: 'fist', power: 1, confidence: 1, valid: true,
  };
}

test('forward hands can cross the midline without changing anatomical identity', () => {
  const left = trackedHandToVrmTarget('left', hand(1, 0.2));
  const right = trackedHandToVrmTarget('right', hand(0, 0.2));
  assert.ok(left.x < 0 && left.x >= -0.13);
  assert.ok(right.x > 0 && right.x <= 0.13);
  assert.deepEqual(assignAnatomicalHandSides(['Left', 'Right'], [1, 0]), ['left', 'right']);
});

test('targets near the torso remain on their anatomical side and all axes are bounded', () => {
  assert.ok(trackedHandToVrmTarget('left', hand(1, -1)).x >= 0.04);
  assert.ok(trackedHandToVrmTarget('right', hand(0, -1)).x <= -0.04);
  for (const side of ['left', 'right'] as const) {
    for (const x of [-10, 10]) {
      const target = trackedHandToVrmTarget(side, hand(x, x));
      assert.ok(target.x >= -0.48 && target.x <= 0.48);
      assert.ok(target.y >= 0.12 && target.y <= 0.84);
      assert.ok(target.z >= 0.18 && target.z <= 0.72);
    }
  }
});

test('mirrored camera frames reverse labels while retaining anatomical identity', () => {
  assert.deepEqual(assignAnatomicalHandSides(['Right', 'Left'], [0.8, 0.2], undefined, true), ['left', 'right']);
  assert.deepEqual(assignAnatomicalHandSides(['Right', 'Right'], [0.8, 0.2], { left: 0.79, right: 0.21 }, true), ['left', 'right']);
  assert.deepEqual(assignAnatomicalHandSides(['Right', 'Right'], [0.5, 0.5], { left: 0.5, right: 0.5 }, true), []);
});
