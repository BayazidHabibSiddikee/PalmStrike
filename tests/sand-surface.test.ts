import test from 'node:test';
import assert from 'node:assert/strict';
import { createSandSurface } from '../src/game/sandSurface.ts';

test('sand maps are deterministic, opaque and contain varied shallow relief', () => {
  const a = createSandSurface(128);
  const b = createSandSurface(128);
  assert.deepEqual(a.color, b.color);
  assert.deepEqual(a.height, b.height);
  assert.equal(a.color.length, 128 * 128 * 4);
  let min = 255, max = 0, difference = 0;
  for (let i = 0; i < a.color.length; i += 4) {
    assert.equal(a.color[i + 3], 255);
    assert.equal(a.height[i + 3], 255);
    assert.equal(a.height[i], a.height[i + 1]);
    min = Math.min(min, a.height[i]);
    max = Math.max(max, a.height[i]);
    if (i >= 4) difference += Math.abs(a.color[i] - a.color[i - 4]);
  }
  assert.ok(max - min > 20 && max - min < 100);
  assert.ok(difference / (128 * 128) > 1);
});

test('sand texture rejects unreasonable sizes', () => {
  for (const size of [0, 15, 1025, 1.5, NaN]) {
    assert.throws(() => createSandSurface(size), RangeError);
  }
});
