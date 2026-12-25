import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraEffects } from '../src/game/cameraEffects.ts';

test('reduced motion suppresses decorative shake and zoom', () => {
  assert.deepEqual(cameraEffects(true, 0.3, 8), { shake: 0, zoom: 0, cinematicMotion: false });
  assert.deepEqual(cameraEffects(false, 0.3, 8), { shake: 0.3, zoom: 8, cinematicMotion: true });
  assert.deepEqual(cameraEffects(false, -1, -2), { shake: 0, zoom: 0, cinematicMotion: true });
});
