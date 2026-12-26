import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildArenaEnvironment } from '../src/arenas.ts';
import type { ProceduralTextureSet } from '../src/textures.ts';
import { ArenaId } from '../src/types.ts';

test('shrine has a supported terrace and cloud banks below the platform', () => {
  const texture = new THREE.Texture();
  const textures = new Proxy({}, { get: () => texture }) as ProceduralTextureSet;
  let textureDisposals = 0;
  texture.addEventListener('dispose', () => textureDisposals++);
  const arena = buildArenaEnvironment(ArenaId.SKY_SHRINE, textures, []);
  const terrace = arena.group.getObjectByName('ShrineTerrace') as THREE.Mesh;
  const clouds = arena.group.getObjectByName('ShrineCloudBanks') as THREE.InstancedMesh;
  assert.ok(terrace?.isMesh);
  assert.ok(clouds?.isInstancedMesh);
  assert.equal(clouds.count, 96);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  for (let i = 0; i < clouds.count; i++) {
    clouds.getMatrixAt(i, matrix);
    position.setFromMatrixPosition(matrix);
    assert.ok(position.y < -1);
  }
  let geometryDisposals = 0;
  terrace.geometry.addEventListener('dispose', () => geometryDisposals++);
  arena.dispose();
  arena.dispose();
  assert.equal(geometryDisposals, 1);
  assert.equal(textureDisposals, 0);
  texture.dispose();
});
