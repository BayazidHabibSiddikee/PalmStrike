import test from 'node:test';
import assert from 'node:assert/strict';
import { AdaptiveResolution } from '../src/game/adaptiveResolution.ts';

test('resolution decreases under sustained load and recovers gradually', () => {
  const quality = new AdaptiveResolution();
  const window = (ms: number, visible = true) => {
    let result: number | null = null;
    for (let i = 0; i < Math.ceil(3000 / ms); i++) result = quality.update(ms, visible) ?? result;
    return result;
  };
  assert.equal(window(40), 0.85);
  assert.equal(window(40), 0.7);
  assert.equal(window(40), 0.65);
  assert.equal(window(40), null);
  assert.equal(window(16), null);
  assert.equal(window(16), null);
  assert.equal(window(16, false), null);
  for (let i = 0; i < 3; i++) assert.equal(window(16), null);
  assert.ok(Math.abs(window(16)! - 0.75) < 0.001);
});

test('hidden tabs and invalid intervals do not lower quality', () => {
  const quality = new AdaptiveResolution();
  for (let i = 0; i < 100; i++) {
    assert.equal(quality.update(500, false), null);
    assert.equal(quality.update(NaN, true), null);
  }
});

test('sustained sub-one-FPS rendering lowers resolution but isolated stalls do not', () => {
  const quality = new AdaptiveResolution();
  assert.equal(quality.update(5000, true), null);
  assert.equal(quality.update(16, true), null);
  assert.equal(quality.update(1400, true), null);
  assert.equal(quality.update(1400, true), null);
  assert.equal(quality.update(1400, true), 0.85);
  assert.equal(quality.update(1400, false), null);
  assert.equal(quality.update(1400, true), null);
  assert.equal(quality.update(1400, true), null);
  assert.equal(quality.update(1400, true), 0.7);
});
