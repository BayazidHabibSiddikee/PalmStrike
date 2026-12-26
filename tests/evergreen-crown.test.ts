import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEvergreenCrown } from '../src/game/evergreenCrown.ts';

test('instanced evergreen crowns have finite shaded branch geometry within the expected bounds', () => {
  const crown = createEvergreenCrown();
  const positions = crown.getAttribute('position');
  const normals = crown.getAttribute('normal');
  const colors = crown.getAttribute('color');
  assert.equal(positions.count, normals.count);
  assert.equal(positions.count, colors.count);
  assert.equal(positions.count, 9 * 11 * 3);
  for (const attribute of [positions, normals, colors]) {
    for (const value of attribute.array) assert.ok(Number.isFinite(value));
  }
  assert.ok(crown.boundingSphere && crown.boundingSphere.radius < 2);
  assert.deepEqual(positions.array, createEvergreenCrown().getAttribute('position').array);
  crown.dispose();
});
