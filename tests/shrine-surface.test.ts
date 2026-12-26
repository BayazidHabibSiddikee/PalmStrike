import test from 'node:test';
import assert from 'node:assert/strict';
import { createShrineSurface } from '../src/game/shrineSurface.ts';

test('shrine maps are deterministic and opaque', () => {
  const a = createShrineSurface(128);
  const b = createShrineSurface(128);
  assert.deepEqual(a.color, b.color);
  assert.deepEqual(a.height, b.height);
  assert.equal(a.color.length, 128 * 128 * 4);
  for (let i = 3; i < a.color.length; i += 4) {
    assert.equal(a.color[i], 255);
    assert.equal(a.height[i], 255);
  }
});

test('jade inlay is distinct from pale stone', () => {
  const { color } = createShrineSurface(512);
  const sample = (x: number, y: number) => Array.from(color.slice((y * 512 + x) * 4, (y * 512 + x) * 4 + 3));
  const stone = sample(256, 256);
  const jade = sample(474, 256);
  assert.ok(stone[0] > jade[0] + 70);
  assert.ok(jade[1] > jade[0] + 35);
});

test('shrine texture rejects unreasonable sizes', () => {
  for (const size of [0, 31, 1025, NaN, 32.5]) {
    assert.throws(() => createShrineSurface(size), RangeError);
  }
});
