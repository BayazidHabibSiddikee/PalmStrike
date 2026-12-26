import test from 'node:test';
import assert from 'node:assert/strict';
import { graphicsProfile, readGraphicsQuality, saveGraphicsQuality } from '../src/game/graphicsQuality.ts';
import { AdaptiveResolution } from '../src/game/adaptiveResolution.ts';

test('graphics presets bound resolution and shadow cost on both device classes', () => {
  assert.deepEqual(graphicsProfile('low', 2, false, 1), { pixelRatio: 0.75, shadowSize: 512 });
  assert.deepEqual(graphicsProfile('high', 2, true, 0.65), { pixelRatio: 1.5, shadowSize: 1024 });
  assert.deepEqual(graphicsProfile('auto', 2, true, 0.65), { pixelRatio: 0.65, shadowSize: 512 });
  assert.deepEqual(graphicsProfile('auto', 2, false, 1), { pixelRatio: 1.5, shadowSize: 1024 });
  assert.deepEqual(graphicsProfile('auto', NaN, false, NaN), { pixelRatio: 1, shadowSize: 1024 });
});

test('quality preference handles unavailable storage and auto reset clears history', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  assert.equal(readGraphicsQuality(), 'auto');
  assert.doesNotThrow(() => saveGraphicsQuality('low'));
  const adaptive = new AdaptiveResolution();
  for (let i = 0; i < 75; i++) adaptive.update(40, true);
  adaptive.reset();
  for (let i = 0; i < 74; i++) assert.equal(adaptive.update(40, true), null);
  assert.equal(adaptive.update(40, true), 0.85);
});
