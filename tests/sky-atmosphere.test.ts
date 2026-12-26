import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { cloudNoise, createCloudTexture } from '../src/game/skyAtmosphere.ts';

test('cloud noise is deterministic and continuous across repeating boundaries', () => {
  for (const [u, v] of [[0.12, 0.78], [0, 0.43], [-0.23, 1.17]]) {
    const value = cloudNoise(u!, v!);
    assert.ok(value >= 0 && value <= 1);
    assert.ok(Math.abs(value - cloudNoise(u! + 1, v! - 1)) < 1e-10);
    assert.ok(Math.abs(cloudNoise(1 - 1e-6, v!) - cloudNoise(1e-6, v!)) < 1e-4);
  }
});

test('cloud texture uses a bounded, filtered repeating buffer', () => {
  const texture = createCloudTexture();
  assert.equal(texture.image.width, 128);
  assert.equal(texture.image.data.length, 128 * 128 * 4);
  assert.equal(texture.wrapS, THREE.RepeatWrapping);
  assert.equal(texture.wrapT, THREE.RepeatWrapping);
  assert.equal(texture.minFilter, THREE.LinearFilter);
  texture.dispose();
});
