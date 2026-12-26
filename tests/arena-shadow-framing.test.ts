import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { ArenaShadowFraming } from '../src/game/arenaShadowFraming.ts';
import { configureOptimizedShadowLight } from '../src/game/renderer.ts';

test('shadow coverage follows dispersed fighters and preserves the sun direction', () => {
  const framing = new ArenaShadowFraming();
  const light = new THREE.DirectionalLight();
  configureOptimizedShadowLight(light);
  const offset = new THREE.Vector3(-9, 10, 7);
  const fighters = [
    new THREE.Vector3(-10, 0, -5), new THREE.Vector3(10, 0, 5),
    new THREE.Vector3(4, 0, -8), new THREE.Vector3(-3, 0, 8),
  ];
  framing.update(light, offset, fighters);
  assert.ok(light.position.clone().sub(light.target.position).distanceTo(offset) < 1e-8);
  assert.ok(light.shadow.camera.right > 7);
  light.updateMatrixWorld(true);
  light.target.updateMatrixWorld(true);
  light.shadow.updateMatrices(light);
  for (const fighter of fighters) {
    for (const y of [0, 2.3]) {
      const projected = fighter.clone().setY(y).project(light.shadow.camera);
      assert.ok(Math.abs(projected.x) < 0.9 && Math.abs(projected.y) < 0.9 && Math.abs(projected.z) < 1,
        JSON.stringify(projected));
    }
  }
  framing.update(light, offset, [new THREE.Vector3(2, 0, 1)]);
  assert.equal(light.shadow.camera.right, 7);
  framing.update(light, offset, [{ x: NaN, z: 1 }]);
  assert.ok(light.position.toArray().every(Number.isFinite));
});

test('sub-texel movement leaves the shadow image plane stable', () => {
  const framing = new ArenaShadowFraming();
  const light = new THREE.DirectionalLight();
  configureOptimizedShadowLight(light, 1024);
  const offset = new THREE.Vector3(7, 13, 8);
  framing.update(light, offset, [new THREE.Vector3()]);
  const initial = light.target.position.clone();
  framing.update(light, offset, [new THREE.Vector3(0.0001, 0, 0)]);
  assert.ok(initial.distanceTo(light.target.position) < 1e-9);
});
