import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { AnimatedPoseCache } from '../src/game/animatedPoseCache.ts';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMHumanoidLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { BUNDLED_VRM_MODELS } from '../src/vrmLibrary.ts';
import { retargetAnimationClipToVrm, VrmSkeletalRetargeter } from '../src/vrmRetargeter.ts';

test('held animation poses survive procedural writes and temporary overlays', () => {
  const root = new THREE.Group();
  const bone = new THREE.Bone();
  bone.name = 'leftLowerArm';
  root.add(bone);
  const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1);
  const clip = new THREE.AnimationClip('held', 1, [
    new THREE.QuaternionKeyframeTrack('leftLowerArm.quaternion', [0, 1],
      [...rotation.toArray(), ...rotation.toArray()]),
  ]);
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip).play();
  action.paused = true;
  const cache = new AnimatedPoseCache(root);
  for (let frame = 0; frame < 5; frame++) {
    bone.quaternion.identity(); // Procedural pose written before the mixer.
    cache.restore();
    mixer.update(1 / 60);
    cache.capture([action]);
    assert.ok(bone.quaternion.clone().normalize().angleTo(rotation) < 1e-6);
    bone.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5); // Gesture overlay.
  }
  action.stop();
  cache.clear();
  mixer.uncacheRoot(root);
});

test('stopped actions do not retain procedural control of their bones', () => {
  const root = new THREE.Group();
  const bone = new THREE.Bone();
  bone.name = 'hips';
  root.add(bone);
  const clip = new THREE.AnimationClip('rest', 1, [
    new THREE.QuaternionKeyframeTrack('hips.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
  ]);
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip).play();
  const cache = new AnimatedPoseCache(root);
  mixer.update(0.1);
  cache.capture([action]);
  action.stop();
  cache.capture([action]);
  const procedural = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7);
  bone.quaternion.copy(procedural);
  cache.restore();
  assert.ok(bone.quaternion.angleTo(procedural) < 1e-6);
  mixer.uncacheRoot(root);
});

test('held unarmed poses survive procedural updates on the bundled VRM skeletons', async () => {
  const bytes = readFileSync(new URL('../public/animations/combat-extras.glb', import.meta.url));
  const source = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '',
  );
  const punch = source.animations.find(clip => clip.name === 'fist_fight_a')!;
  for (const model of BUNDLED_VRM_MODELS) {
    const data = readFileSync(new URL('../public' + model.url, import.meta.url));
    const json = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)));
    for (const node of json.nodes) { delete node.mesh; delete node.skin; }
    const loader = new GLTFLoader().register(parser => new VRMHumanoidLoaderPlugin(parser));
    const gltf = await loader.parseAsync(JSON.stringify({
      asset: json.asset, scene: json.scene, scenes: json.scenes, nodes: json.nodes,
      extensions: json.extensions, extensionsUsed: ['VRM'],
    }), '');
    const humanoid = gltf.userData.vrmHumanoid;
    const vrm = { scene: gltf.scene, humanoid, meta: { metaVersion: '0' } } as any;
    VRMUtils.rotateVRM0(vrm);
    const procedural = new VrmSkeletalRetargeter(vrm);
    const clip = retargetAnimationClipToVrm(punch, vrm, { sourceRig: source.scene });
    const mixer = new THREE.AnimationMixer(gltf.scene);
    const action = mixer.clipAction(clip).play();
    action.paused = true;
    action.time = clip.duration * 0.4;
    const cache = new AnimatedPoseCache(gltf.scene);
    const elbow = humanoid.getNormalizedBoneNode('leftLowerArm') as THREE.Object3D;
    const track = clip.tracks.find(track => track.name === elbow.name + '.quaternion');
    assert.ok(track, model.name);
    const sampled = new THREE.Quaternion().fromArray(track.createInterpolant().evaluate(action.time)).normalize();
    let expected: THREE.Quaternion | undefined;
    for (let frame = 0; frame < 8; frame++) {
      procedural.update(1 / 60, 'left_punch', 0.4, 0);
      cache.restore();
      mixer.update(1 / 60);
      cache.capture([action]);
      expected ??= elbow.quaternion.clone().normalize();
      assert.ok(expected.angleTo(sampled) < 1e-5, model.name + ' must use the sampled clip');
      assert.ok(elbow.quaternion.clone().normalize().angleTo(expected) < 1e-5, model.name);
      humanoid.update();
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(gltf.scene);
    cache.clear();
    procedural.dispose();
  }
});
