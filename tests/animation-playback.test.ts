import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { VrmAvatarController } from '../src/vrmAvatar.ts';
import { VrmSkeletalRetargeter } from '../src/vrmRetargeter.ts';

test('incoming action gains influence, follows combat time and fades back to idle', () => {
  const root = new THREE.Group();
  const mixer = new THREE.AnimationMixer(root);
  const action = (name: string, end: number) => mixer.clipAction(new THREE.AnimationClip(name, 1, [
    new THREE.NumberKeyframeTrack('.position[x]', [0, 1], [0, end]),
  ]));
  const idle = action('idle', 0);
  const punch = action('punch', 1);
  const avatar = Object.assign(Object.create(VrmAvatarController.prototype), {
    motionMixer: mixer, motionActions: new Map([['idle', idle], ['left_punch', punch]]),
    loadedPackMotions: new Set(['hand_combat']), activeMotion: '',
  });
  const step = (state: string, progress: number, dt = 0.08) =>
    avatar.updateIncludedMotion(dt, state, progress, 0, 'hand_combat', 0, 0);
  step('idle', 0, 0.2);
  step('left_punch', 0.4);
  assert.ok(Math.abs(root.position.x - 0.2) < 0.001);
  step('left_punch', 0.8);
  assert.ok(Math.abs(root.position.x - 0.8) < 0.001);
  step('left_punch', 1);
  assert.equal(root.position.x, 1);
  step('idle', 0);
  assert.ok(Math.abs(root.position.x - 0.5) < 0.001);
  step('idle', 0);
  assert.ok(root.position.x < 0.001);
});

test('camera IK moves only the selected arm and releases smoothly after tracking loss', () => {
  const scene = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 1;
  scene.add(hips);
  const bones = new Map([['hips', hips]]);
  for (const side of ['left', 'right']) {
    let parent = hips;
    for (const [name, x, y] of [['UpperArm', 0.16, 0.44], ['LowerArm', 0.27, 0], ['Hand', 0.24, 0]] as const) {
      const joint = new THREE.Group();
      joint.position.set(side === 'left' ? x : -x, y, 0);
      parent.add(joint);
      bones.set(side + name, joint);
      parent = joint;
    }
  }
  const rig = new VrmSkeletalRetargeter({ scene, humanoid: {
    resetNormalizedPose() {}, getNormalizedBoneNode: (name: string) => bones.get(name),
  }} as any);
  const sample = { valid: true, confidence: 1, power: 0, pose: 'fist' as const,
    position: { x: 0.3, y: 0.2, z: 0 }, velocity: { x: 0, y: 0, z: 0 } };
  const step = (tracked: boolean) => {
    for (const joint of bones.values()) joint.quaternion.identity();
    rig.applyTrackedHands(1 / 60, 'idle', 0, 0, tracked ? { left: sample, right: null } : null);
    return bones.get('leftHand')!.getWorldPosition(new THREE.Vector3());
  };
  for (let i = 0; i < 40; i++) step(true);
  const reached = step(true);
  assert.ok(reached.y > 1.6 && reached.z > 0.3);
  assert.ok(bones.get('rightUpperArm')!.quaternion.equals(new THREE.Quaternion()));
  assert.ok(step(false).distanceTo(reached) < 0.25);
  for (let i = 0; i < 40; i++) step(false);
  assert.ok(bones.get('leftUpperArm')!.quaternion.equals(new THREE.Quaternion()));
});

import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { retargetAnimationClipToVrm } from '../src/vrmRetargeter.ts';

async function loadMotion(file: string) {
  const data = readFileSync(new URL('../public/animations/' + file + '.glb', import.meta.url));
  // Omit render meshes in Node while retaining the original skeleton and animation buffers.
  const length = data.readUInt32LE(12);
  const json = JSON.parse(data.toString('utf8', 20, 20 + length));
  for (const node of json.nodes) { delete node.mesh; delete node.skin; }
  data.write(JSON.stringify(json).padEnd(length), 20, length);
  return new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '');
}

test('bundled punch has distinct elbow bindings and mirrors the moving arm', async () => {
  const library = await loadMotion('mixamo-humanoid');
  const source = library.animations.find(clip => clip.name === 'punch')!;
  const vrm = { humanoid: { getNormalizedBoneNode: (name: string) => ({ name }) } } as any;
  for (const mirror of [false, true]) {
    const clip = retargetAnimationClipToVrm(source, vrm, { sourceRig: library.scene, mirror });
    const names = clip.tracks.map(t => t.name);
    assert.equal(new Set(names).size, names.length);
    for (const side of ['left', 'right']) {
      for (const bone of ['UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot']) {
        assert.ok(names.includes(side + bone + '.quaternion'), side + bone);
      }
      const elbow = clip.tracks.find(t => t.name === side + 'LowerArm.quaternion')!;
      const start = new THREE.Quaternion().fromArray(elbow.values);
      let maxAngle = 0;
      for (let i = 0; i < elbow.values.length; i += 4) {
        maxAngle = Math.max(maxAngle, start.angleTo(new THREE.Quaternion().fromArray(elbow.values, i)));
      }
      assert.equal(maxAngle > 1, side === (mirror ? 'left' : 'right'));
    }
  }
});

test('sword pack loads and plays its actual special attack', async () => {
  const library = await loadMotion('sword-shield-pack');
  const root = new THREE.Group();
  const bones = new Map<string, THREE.Group>();
  const avatar = Object.assign(Object.create(VrmAvatarController.prototype), {
    vrm: { humanoid: { getNormalizedBoneNode(name: string) {
      if (!bones.has(name)) {
        const node = new THREE.Group();
        node.name = name;
        root.add(node);
        bones.set(name, node);
      }
      return bones.get(name);
    } } },
    motionMixer: new THREE.AnimationMixer(root), motionActions: new Map(),
    loadedPackMotions: new Set(), activeMotion: '',
  });
  const libraries = VrmAvatarController['motionLibraries'];
  libraries.set('sword', Promise.resolve(library));
  libraries.set('axe', Promise.resolve(await loadMotion('melee-axe-pack')));
  try {
    await avatar.loadPackMotions('sword_duel');
    avatar.updateIncludedMotion(0.2, 'special', 0.4, 0, 'sword_duel', 0, 0);
    assert.equal(avatar.activeMotion, 'sword:sword_and_shield_attack_variant_3');
    assert.ok(bones.get('rightLowerArm')!.quaternion.angleTo(new THREE.Quaternion()) > 0.01);
  } finally {
    libraries.clear();
  }
});
