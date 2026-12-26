import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { placeFootContact } from '../src/game/footContact.ts';

function makePatch() {
  return new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
}

test('contact follows the sole direction while remaining flat on the floor', () => {
  const patch = makePatch();
  placeFootContact(patch, new THREE.Vector3(1, 0.1, 2), new THREE.Vector3(1.2, 0, 2));
  assert.ok(Math.abs(patch.position.x - 1.09) < 1e-9);
  assert.equal(patch.position.y, 0.017);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(patch.quaternion);
  assert.ok(normal.distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-9);
  const longAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(patch.quaternion);
  assert.ok(Math.abs(longAxis.x) > 0.999);
  assert.equal(patch.material.opacity, 0.68);
});

test('contact fades with ankle height and handles a degenerate toe direction', () => {
  const patch = makePatch();
  const ankle = new THREE.Vector3(0, 0.2, 0);
  placeFootContact(patch, ankle, ankle);
  assert.ok(Math.abs(patch.material.opacity - 0.34) < 1e-9);
  assert.ok(Number.isFinite(patch.rotation.y));
  ankle.y = 0.4;
  placeFootContact(patch, ankle, ankle);
  assert.equal(patch.material.opacity, 0);
});
