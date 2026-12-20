import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { swordAtGrip } from '../src/fighterRig.ts';
import { WEAPONS } from '../src/platform/weaponRegistry.ts';

for (const definition of Object.values(WEAPONS)) {
  test(definition.displayName + ' handle sits at both wrist origins with blade pointing forward', async () => {
    const file = readFileSync(new URL('../public' + definition.modelPath, import.meta.url));
    const length = file.readUInt32LE(12);
    const json = JSON.parse(file.toString('utf8', 20, 20 + length));
    // Preserve mesh data and transforms while skipping browser image decoding.
    delete json.images;
    delete json.materials;
    delete json.textures;
    for (const mesh of json.meshes) for (const primitive of mesh.primitives) delete primitive.material;
    const header = Buffer.from(file.subarray(0, 20));
    const data = Buffer.from(JSON.stringify(json));
    const padding = Buffer.alloc((4 - data.length % 4) % 4, 32);
    const geometry = Buffer.concat([header, data, padding, file.subarray(20 + length)]);
    geometry.writeUInt32LE(geometry.length, 8);
    geometry.writeUInt32LE(data.length + padding.length, 12);
    const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(geometry).buffer, '');
    for (const side of ['left', 'right'] as const) {
      const model = swordAtGrip(gltf.scene, definition, side);
      const bounds = new THREE.Box3();
      model.updateMatrixWorld(true);
      let handlePoints = 0;
      model.traverseVisible(mesh => {
        if (!(mesh instanceof THREE.Mesh)) return;
        assert.ok(mesh.castShadow && !mesh.name.startsWith('vfx_circle'));
        const positions = mesh.geometry.getAttribute('position');
        const point = new THREE.Vector3();
        for (let i = 0; i < positions.count; i++) {
          point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
          bounds.expandByPoint(point);
          if (point.length() < 0.055) handlePoints++;
        }
      });
      assert.ok(handlePoints > 4, 'wrist intersects hilt');
      assert.ok(bounds.min.y < -0.06 && bounds.min.y > -0.19, 'pommel below hand');
      assert.ok(bounds.max.y > 0.6 && bounds.max.y < 1.1, 'usable blade length');
    }
  });
}
