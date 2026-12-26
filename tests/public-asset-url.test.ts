import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicAssetUrl } from '../src/game/publicAssetUrl.ts';

test('public assets resolve under root and nested deployment paths', () => {
  assert.equal(publicAssetUrl('/vrm/long-hair.vrm', '/'), '/vrm/long-hair.vrm');
  assert.equal(publicAssetUrl('/vrm/long-hair.vrm', '/PalmStrike/'), '/PalmStrike/vrm/long-hair.vrm');
  assert.equal(publicAssetUrl('mediapipe/wasm', '/games/palmstrike'), '/games/palmstrike/mediapipe/wasm');
});
