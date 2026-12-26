import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMHumanoidLoaderPlugin, type VRM } from '@pixiv/three-vrm';
import { hasCompleteLimbTracks, retargetAnimationClipToVrm, VrmSkeletalRetargeter } from '../src/vrmRetargeter.ts';

// A minimal, generated VRM 1.0 humanoid. No third-party model is embedded.
async function createVrm1Skeleton(optionalBones = true): Promise<VRM> {
  const bones: Array<[string, string | null, [number, number, number]]> = [
    ['hips', null, [0, 0.95, 0]],
    ['spine', 'hips', [0, 0.16, 0]],
    ['chest', 'spine', [0, 0.18, 0]],
    ...(optionalBones ? [['upperChest', 'chest', [0, 0.1, 0]] as [string, string, [number, number, number]]] : []),
    ['neck', optionalBones ? 'upperChest' : 'chest', [0, optionalBones ? 0.04 : 0.14, 0]],
    ['head', 'neck', [0, 0.12, 0]],
  ];
  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? 1 : -1;
    if (optionalBones) bones.push([side + 'Shoulder', 'upperChest', [sign * 0.08, 0.08, 0]]);
    bones.push(
      [side + 'UpperArm', optionalBones ? side + 'Shoulder' : 'chest',
        [sign * (optionalBones ? 0.11 : 0.19), optionalBones ? 0 : 0.08, 0]],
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

test('release-cleared unarmed motions retarget both sides and reach forward at contact', async () => {
  const bytes = readFileSync(new URL('../public/animations/unarmed-cc0.glb', import.meta.url));
  const source = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '',
  );
  assert.deepEqual(source.animations.map(clip => clip.name),
    ['idle', 'walk', 'run', 'left_punch', 'right_punch', 'hit', 'ko', 'get_up', 'right_hook', 'knockback']);
  for (const optionalBones of [true, false]) {
    const vrm = await createVrm1Skeleton(optionalBones);
    for (const raw of source.animations) {
      const clip = retargetAnimationClipToVrm(raw, vrm, { sourceRig: source.scene });
      assert.ok(hasCompleteLimbTracks(clip, vrm), raw.name);
      assert.ok(clip.tracks.every(track => track.name.endsWith('.quaternion')));
      if (raw.name !== 'left_punch' && raw.name !== 'right_punch') continue;
      const side = raw.name === 'left_punch' ? 'left' : 'right';
      const hand = vrm.humanoid.getNormalizedBoneNode(side === 'left' ? 'leftHand' : 'rightHand')!;
      const mixer = new THREE.AnimationMixer(vrm.humanoid.normalizedHumanBonesRoot);
      const action = mixer.clipAction(clip).play();
      action.paused = true;
      action.time = 0;
      mixer.update(0);
      const start = hand.getWorldPosition(new THREE.Vector3());
      action.time = clip.duration * 0.36;
      mixer.update(0);
      const contact = hand.getWorldPosition(new THREE.Vector3());
      assert.ok(contact.z - start.z > 0.2, raw.name + ' extends forward at contact ' + JSON.stringify({ start, contact }));
      action.stop();
      mixer.uncacheRoot(vrm.humanoid.normalizedHumanBonesRoot);
    }
    }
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

test('continuous camera targets move only their anatomical arm and return to guard on loss', async () => {
  const trackedVrm = await createVrm1Skeleton();
  const referenceVrm = await createVrm1Skeleton();
  const tracked = new VrmSkeletalRetargeter(trackedVrm);
  const reference = new VrmSkeletalRetargeter(referenceVrm);
  // Compare the same breathing phase on both otherwise independent rigs.
  (tracked as unknown as { time: number }).time = 0;
  (reference as unknown as { time: number }).time = 0;
  const position = (rig: VrmSkeletalRetargeter, side: 'left' | 'right') =>
    rig.getBoneNode(side === 'left' ? 'leftHand' : 'rightHand')!.getWorldPosition(new THREE.Vector3());
  const hand = {
    position: { x: 0.2, y: 0.22, z: 0.3 },
    velocity: { x: 0, y: 0, z: 0 },
    pose: 'palm' as const, power: 0, confidence: 1, valid: true,
  };
  const tick = (left: typeof hand | null, right: typeof hand | null) => {
    tracked.update(1 / 60, 'idle', 0, 0);
    tracked.applyTrackedHands(1 / 60, 'idle', 0, 0, { left, right });
    reference.update(1 / 60, 'idle', 0, 0);
  };
  try {
    for (let i = 0; i < 90; i++) tick(hand, null);
    assert.ok(position(tracked, 'left').distanceTo(position(reference, 'left')) > 0.08,
      'left camera target should move the left wrist');
    assert.ok(position(tracked, 'right').distanceTo(position(reference, 'right')) < 0.005,
      'left tracking must not move the right wrist: ' + position(tracked, 'right').distanceTo(position(reference, 'right')));
    for (let i = 0; i < 90; i++) tick(null, hand);
    assert.ok(position(tracked, 'right').distanceTo(position(reference, 'right')) > 0.08,
      'right camera target should move the right wrist');
    assert.ok(position(tracked, 'left').distanceTo(position(reference, 'left')) < 0.015,
      'lost left tracking should settle back to guard: ' + position(tracked, 'left').distanceTo(position(reference, 'left')));
    for (let i = 0; i < 90; i++) tick(null, null);
    assert.ok(position(tracked, 'right').distanceTo(position(reference, 'right')) < 0.015,
      'lost right tracking should settle back to guard');
  } finally {
    tracked.dispose();
    reference.dispose();
  }
});
