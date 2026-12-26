import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeStaticScene } from '../src/game/mergeStaticScene.ts';

function meshCount(root: THREE.Object3D): number {
  let count = 0;
  root.traverse(object => { if ((object as THREE.Mesh).isMesh) count++; });
  return count;
}

function worldVertices(root: THREE.Object3D): Map<THREE.Material, number[]> {
  root.updateWorldMatrix(true, true);
  const result = new Map<THREE.Material, number[]>();
  const position = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
    const positions = object.geometry.getAttribute('position');
    const normals = object.geometry.getAttribute('normal');
    const vertices = result.get(object.material) ?? [];
    normalMatrix.getNormalMatrix(object.matrixWorld);
    for (let i = 0; i < positions.count; i++) {
      position.fromBufferAttribute(positions, i).applyMatrix4(object.matrixWorld);
      normal.fromBufferAttribute(normals, i).applyNormalMatrix(normalMatrix);
      vertices.push(position.x, position.y, position.z, normal.x, normal.y, normal.z);
    }
    result.set(object.material, vertices);
  });
  return result;
}

test('the shipped static dojo batches by material while retaining world bounds', async () => {
  const file = await readFile(new URL('../public/models/village-dojo.glb', import.meta.url));
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  const { scene } = await new GLTFLoader().parseAsync(bytes, '');
  scene.position.set(2, 1, -3);
  scene.rotation.y = 0.35;
  const before = new THREE.Box3().setFromObject(scene, true);
  const sourceVertices = worldVertices(scene);
  const originalCount = meshCount(scene);
  const batched = mergeStaticScene(scene);
  const after = new THREE.Box3().setFromObject(batched, true);
  assert.ok(originalCount >= 100);
  assert.ok(meshCount(batched) <= 12, 'expected one draw per material');
  assert.ok(before.min.distanceTo(after.min) < 1e-4);
  assert.ok(before.max.distanceTo(after.max) < 1e-4);
  for (const [material, vertices] of worldVertices(batched)) {
    const source = sourceVertices.get(material);
    assert.ok(source);
    assert.equal(vertices.length, source.length);
    for (let i = 0; i < vertices.length; i++) {
      assert.ok(Math.abs(vertices[i] - source[i]) < 1e-4, `vertex component ${i} changed`);
    }
  }
  batched.traverse(object => { if (object instanceof THREE.Mesh) object.geometry.dispose(); });
});

test('unsupported scenes remain untouched and retain their source geometry', () => {
  const root = new THREE.Group();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const a = new THREE.Mesh(geometry, material);
  const b = new THREE.Mesh(geometry, material);
  b.scale.x = -1;
  root.add(a, b);
  let disposed = false;
  geometry.addEventListener('dispose', () => { disposed = true; });
  assert.equal(mergeStaticScene(root), root);
  assert.equal(disposed, false);
  geometry.dispose();
  material.dispose();
});
