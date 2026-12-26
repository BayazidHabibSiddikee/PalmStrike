import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createTerrainDetail } from '../src/game/terrainDetail.ts';

test('terrain detail is deterministic, filtered and tiled', () => {
  const a = createTerrainDetail(), b = createTerrainDetail();
  assert.deepEqual(a.image.data, b.image.data);
  assert.equal(a.wrapS, THREE.RepeatWrapping);
  assert.equal(a.wrapT, THREE.RepeatWrapping);
  assert.deepEqual(a.repeat.toArray(), [18, 18]);
  assert.equal(a.generateMipmaps, true);
  const values = a.image.data as Uint8Array;
  assert.ok(new Set(values.filter((_, index) => index % 4 === 0)).size > 20);
  a.dispose();
  b.dispose();
});
