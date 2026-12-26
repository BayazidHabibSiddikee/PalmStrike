import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMHumanoidLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { BUNDLED_VRM_MODELS } from '../src/vrmLibrary.ts';
import { VrmSkeletalRetargeter } from '../src/vrmRetargeter.ts';
import type { TrackedHandData } from '../src/types.ts';

async function loadSkeleton(modelUrl: string): Promise<VRM> {
  const data = readFileSync(new URL('../public' + modelUrl, import.meta.url));
  const json = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)));
  for (const node of json.nodes) { delete node.mesh; delete node.skin; }
  const gltf = await new GLTFLoader().register(parser => new VRMHumanoidLoaderPlugin(parser))
    .parseAsync(JSON.stringify({
      asset: json.asset, scene: json.scene, scenes: json.scenes, nodes: json.nodes,
      extensions: json.extensions, extensionsUsed: ['VRM'],
    }), '');
  const vrm = { scene: gltf.scene, humanoid: gltf.userData.vrmHumanoid,
    meta: { metaVersion: '0' } } as VRM;
  VRMUtils.rotateVRM0(vrm);
  return vrm;
}

test('bundled VRM camera control stays anatomical through tracking and loss', async () => {
  const hand: TrackedHandData = {
    position: { x: 0.2, y: 0.22, z: 0.3 }, velocity: { x: 0, y: 0, z: 0 },
    pose: 'palm', power: 0, confidence: 1, valid: true,
  };
  for (const model of BUNDLED_VRM_MODELS) {
    const tracked = new VrmSkeletalRetargeter(await loadSkeleton(model.url));
    const reference = new VrmSkeletalRetargeter(await loadSkeleton(model.url));
    // Keep the independent procedural breathing phases identical.
    (tracked as unknown as { time: number }).time = 0;
    (reference as unknown as { time: number }).time = 0;
    const wrist = (rig: VrmSkeletalRetargeter, side: 'left' | 'right') =>
      rig.getBoneNode(side === 'left' ? 'leftHand' : 'rightHand')!.getWorldPosition(new THREE.Vector3());
    const distance = (side: 'left' | 'right') => wrist(tracked, side).distanceTo(wrist(reference, side));
    const tick = (left: TrackedHandData | null, right: TrackedHandData | null) => {
      tracked.update(1 / 60, 'idle', 0, 0);
      tracked.applyTrackedHands(1 / 60, 'idle', 0, 0, { left, right });
      reference.update(1 / 60, 'idle', 0, 0);
    };
    try {
      for (let i = 0; i < 90; i++) tick(hand, null);
      assert.ok(distance('left') > 0.06, model.name + ' left response: ' + distance('left'));
      assert.ok(distance('right') < 0.005, model.name + ' right independence: ' + distance('right'));
      for (let i = 0; i < 90; i++) tick(null, hand);
      assert.ok(distance('right') > 0.06, model.name + ' right response: ' + distance('right'));
      assert.ok(distance('left') < 0.015, model.name + ' left recovery: ' + distance('left'));
      for (let i = 0; i < 90; i++) tick(null, null);
      assert.ok(distance('right') < 0.015, model.name + ' right recovery: ' + distance('right'));
    } finally {
      tracked.dispose();
      reference.dispose();
    }
  }
});
