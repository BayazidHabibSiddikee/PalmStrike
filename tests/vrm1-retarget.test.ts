import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMHumanoidLoaderPlugin, type VRM } from '@pixiv/three-vrm';
import { hasCompleteLimbTracks, retargetAnimationClipToVrm, VrmSkeletalRetargeter } from '../src/vrmRetargeter.ts';

// A minimal, generated VRM 1.0 humanoid. No third-party model is embedded.
async function createVrm1Skeleton(): Promise<VRM> {
  const bones: Array<[string, string | null, [number, number, number]]> = [
    ['hips', null, [0, 0.95, 0]],
    ['spine', 'hips', [0, 0.16, 0]],
    ['chest', 'spine', [0, 0.18, 0]],
    ['neck', 'chest', [0, 0.14, 0]],
    ['head', 'neck', [0, 0.12, 0]],
  ];
  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? 1 : -1;
    bones.push(
      [side + 'UpperArm', 'chest', [sign * 0.19, 0.08, 0]],
      [side + 'LowerArm', side + 'UpperArm', [sign * 0.27, 0, 0]],
      [side + 'Hand', side + 'LowerArm', [sign * 0.23, 0, 0]],
      [side + 'UpperLeg', 'hips', [sign * 0.09, -0.04, 0]],
      [side + 'LowerLeg', side + 'UpperLeg', [0, -0.42, 0]],
      [side + 'Foot', side + 'LowerLeg', [0, -0.41, 0.04]],
    );
  }
  const nodes = bones.map(([name, , translation]) => ({
    name, translation,
    children: bones.flatMap(([, parent], child) => parent === name ? [child] : []),
  }));
  const humanBones = Object.fromEntries(bones.map(([name], node) => [name, { node }]));
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes,
    extensionsUsed: ['VRMC_vrm'],
    extensions: { VRMC_vrm: { specVersion: '1.0', humanoid: { humanBones } } },
  };
  const gltf = await new GLTFLoader().register(parser => new VRMHumanoidLoaderPlugin(parser))
    .parseAsync(JSON.stringify(json), '');
  return { scene: gltf.scene, humanoid: gltf.userData.vrmHumanoid, meta: { metaVersion: '1' } } as VRM;
}

test('VRM 1.0 normalized humanoid accepts bundled locomotion and procedural fallback', async () => {
  const vrm = await createVrm1Skeleton();
  const rig = new VrmSkeletalRetargeter(vrm);
  assert.equal(rig.getStats().mappedRequired, rig.getStats().totalRequired);
  const bytes = readFileSync(new URL('../public/animations/capoeira-pack.glb', import.meta.url));
  const source = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '',
  );
  const gait = source.animations.find(clip => clip.name.toLowerCase() === 'ginga_forward');
  assert.ok(gait);
  const clip = retargetAnimationClipToVrm(gait, vrm, { sourceRig: source.scene });
  assert.equal(hasCompleteLimbTracks(clip, vrm), true);
  const missingArm = clip.clone();
  missingArm.tracks = missingArm.tracks.filter(track => !track.name.endsWith('leftLowerArm.quaternion'));
  assert.equal(hasCompleteLimbTracks(missingArm, vrm), false);
  const invalidLeg = clip.clone();
  const legTrack = invalidLeg.tracks.find(track => track.name.endsWith('rightUpperLeg.quaternion'))!;
  legTrack.values[0] = NaN;
  assert.equal(hasCompleteLimbTracks(invalidLeg, vrm), false);
  for (const bone of ['leftUpperArm', 'rightUpperArm', 'leftUpperLeg', 'rightUpperLeg'] as const) {
    const node = rig.getBoneNode(bone);
    assert.ok(node, bone);
    assert.ok(clip.tracks.some(track => track.name === node.name + '.quaternion'), bone);
  }
  const mixer = new THREE.AnimationMixer(vrm.scene);
  const action = mixer.clipAction(clip).play();
  const leg = rig.getBoneNode('leftUpperLeg')!;
  const first = new THREE.Quaternion();
  const later = new THREE.Quaternion();
  mixer.update(0.01);
  first.copy(leg.quaternion);
  mixer.update(0.28);
  later.copy(leg.quaternion);
  assert.ok(first.angleTo(later) > 0.01, 'the left leg must move during the gait');
  action.stop();
  mixer.uncacheRoot(vrm.scene);
  rig.update(1 / 60, 'walk', 0, 0.8, 0, 1);
  vrm.humanoid.update();
  vrm.scene.traverse(node => {
    assert.ok(node.quaternion.toArray().every(Number.isFinite), node.name);
  });
  rig.dispose();
});

test('boss cinematic fallback has distinct salute and defeat poses', async () => {
  const vrm = await createVrm1Skeleton();
  const rig = new VrmSkeletalRetargeter(vrm);
  const pose = (state: 'victory' | 'ko', progress: number, boss: boolean) =>
    (rig as any).evaluatePose(state, progress, 1, boss);
  const salute = pose('victory', 0, true);
  assert.notDeepEqual(salute.leftTarget, pose('victory', 0, false).leftTarget);
  assert.ok(salute.leftTarget[0] < 0.1 && salute.rightTarget[0] > -0.1);
  const fall = pose('ko', 0.3, true);
  assert.notDeepEqual(fall.hipsRot, pose('ko', 0.3, false).hipsRot);
  assert.notDeepEqual(fall.leftTarget, pose('ko', 0.3, false).leftTarget);
  for (let i = 0; i < 60; i++) rig.update(1 / 60, 'victory', 0, 0, 0, 0, true);
  vrm.humanoid.update();
  vrm.scene.traverse(node => assert.ok(node.quaternion.toArray().every(Number.isFinite), node.name));
  rig.dispose();
});
