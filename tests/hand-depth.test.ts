import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HandDepth } from '../src/input/handDepth.ts';

function palm(scale: number, aspect = 1) {
  const points = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  points[0] = { x: 0.5, y: 0.5 + 0.04 * scale * aspect, z: 0 };
  points[9] = { x: 0.5, y: 0.5 - 0.04 * scale * aspect, z: 0 };
  points[5] = { x: 0.5 + 0.035 * scale, y: 0.5, z: 0 };
  points[17] = { x: 0.5 - 0.035 * scale, y: 0.5, z: 0 };
  return points;
}

test('relative palm depth follows scale independently for each hand', () => {
  const depth = new HandDepth();
  assert.equal(depth.sample('left', palm(1, 16 / 9), 16 / 9), 0);
  assert.equal(depth.sample('right', palm(0.7), 1), 0);
  assert.ok(depth.sample('left', palm(1.5, 16 / 9), 16 / 9) > 0.1);
  assert.ok(depth.sample('left', palm(0.7, 16 / 9), 16 / 9) < 0);
  assert.equal(depth.sample('right', palm(0.7), 1), 0);
  assert.equal(depth.sample('left', palm(100), 1), 0.25);
  depth.reset();
  assert.equal(depth.sample('left', palm(1.5), 1), 0);
});

test('invalid and inferred observations cannot establish a depth reference', () => {
  const depth = new HandDepth();
  assert.equal(depth.sample('left', [], 1), 0);
  assert.equal(depth.sample('left', palm(1), NaN), 0);
  assert.equal(depth.sample('left', palm(1), 1, false), 0);
  assert.equal(depth.sample('left', palm(2), 1), 0);
  assert.ok(depth.sample('left', palm(1), 1) < 0);
});

test('palm rotation into landmark depth preserves estimated size', () => {
  const depth = new HandDepth();
  const flat = palm(1);
  depth.sample('left', flat, 1);
  const rotated = flat.map(p => ({ ...p }));
  for (const p of rotated) {
    const x = p.x - 0.5;
    p.x = 0.5 + x * Math.cos(0.8);
    p.z = x * Math.sin(0.8);
  }
  assert.ok(Math.abs(depth.sample('left', rotated, 1)) < 1e-10);
});
