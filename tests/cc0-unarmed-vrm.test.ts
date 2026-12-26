import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMHumanoidLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { BUNDLED_VRM_MODELS } from '../src/vrmLibrary.ts';
import { hasCompleteLimbTracks, retargetAnimationClipToVrm } from '../src/vrmRetargeter.ts';

test('release unarmed motions bind and extend on every bundled VRM 0.x skeleton', async () => {
  const bytes = readFileSync(new URL('../public/animations/unarmed-cc0.glb', import.meta.url));
  const source = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '',
  );
  for (const model of BUNDLED_VRM_MODELS) {
    const data = readFileSync(new URL('../public' + model.url, import.meta.url));
    const json = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)));
    // Only the skeleton and VRM metadata are needed for this check.
    for (const node of json.nodes) { delete node.mesh; delete node.skin; }
    const gltf = await new GLTFLoader().register(parser => new VRMHumanoidLoaderPlugin(parser))
      .parseAsync(JSON.stringify({
        asset: json.asset, scene: json.scene, scenes: json.scenes, nodes: json.nodes,
        extensions: json.extensions, extensionsUsed: ['VRM'],
      }), '');
    const vrm = { scene: gltf.scene, humanoid: gltf.userData.vrmHumanoid,
      meta: { metaVersion: '0' } } as VRM;
    VRMUtils.rotateVRM0(vrm);
    for (const raw of source.animations) {
      const clip = retargetAnimationClipToVrm(raw, vrm, { sourceRig: source.scene });
      assert.ok(hasCompleteLimbTracks(clip, vrm), model.name + ' ' + raw.name);
      if (raw.name !== 'left_punch' && raw.name !== 'right_punch' && raw.name !== 'right_hook') continue;
      const hand = vrm.humanoid.getNormalizedBoneNode(raw.name === 'left_punch' ? 'leftHand' : 'rightHand')!;
      const mixer = new THREE.AnimationMixer(vrm.humanoid.normalizedHumanBonesRoot);
      const action = mixer.clipAction(clip).play();
      action.paused = true;
      action.time = 0;
      mixer.update(0);
      const start = hand.getWorldPosition(new THREE.Vector3());
      action.time = clip.duration * (raw.name === 'right_hook' ? 0.6 : 0.36);
      mixer.update(0);
      const contact = hand.getWorldPosition(new THREE.Vector3());
      assert.ok(contact.z - start.z > 0.15,
        model.name + ' ' + raw.name + ' forward reach ' + (contact.z - start.z));
      action.stop();
      mixer.uncacheRoot(vrm.humanoid.normalizedHumanBonesRoot);
    }
  }
});
