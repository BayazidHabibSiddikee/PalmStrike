import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { configureOptimizedShadowLight, setAdaptiveShadowScale } from '../src/game/renderer.ts';

test('shadow quality changes release old targets only on tier transitions', () => {
  const light = new THREE.DirectionalLight();
  configureOptimizedShadowLight(light, 1024);
  const target = new THREE.WebGLRenderTarget(1024, 1024);
  let disposed = 0;
  target.addEventListener('dispose', () => disposed++);
  light.shadow.map = target;
  assert.equal(setAdaptiveShadowScale(light, 1024, 0.85), false);
  assert.equal(setAdaptiveShadowScale(light, 1024, 0.7), true);
  assert.equal(disposed, 1);
  assert.equal(light.shadow.map, null);
  assert.equal(light.shadow.mapSize.x, 512);
  assert.equal(setAdaptiveShadowScale(light, 1024, 0.65), false);
  assert.equal(setAdaptiveShadowScale(light, 1024, 0.8), true);
  assert.equal(light.shadow.mapSize.x, 1024);
  configureOptimizedShadowLight(light, 512);
  assert.equal(setAdaptiveShadowScale(light, 512, 0.65), false);
});
