import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STRIKE_CONTACT_PHASE, strikePoseAmount } from '../src/game/strikeTiming.ts';
import { VrmSkeletalRetargeter } from '../src/vrmRetargeter.ts';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMHumanoidLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { BUNDLED_VRM_MODELS } from '../src/vrmLibrary.ts';

test('unarmed fallback anticipates, reaches contact on time and recovers smoothly', () => {
  assert.equal(strikePoseAmount(0), 0);
  assert.ok(strikePoseAmount(0.06) < 0);
  assert.equal(strikePoseAmount(STRIKE_CONTACT_PHASE), 1);
  assert.equal(strikePoseAmount(0.42), 1);
  assert.ok(strikePoseAmount(0.7) > 0 && strikePoseAmount(0.7) < 1);
  assert.equal(strikePoseAmount(1), 0);
  for (const boundary of [0.12, STRIKE_CONTACT_PHASE, 0.42]) {
    assert.ok(Math.abs(strikePoseAmount(boundary - 1e-5) - strikePoseAmount(boundary + 1e-5)) < 1e-5);
  }
  assert.equal(strikePoseAmount(NaN), 0);
});

test('each procedural punch extends the corresponding hand at contact', () => {
  const rig = Object.create(VrmSkeletalRetargeter.prototype);
  const pose = (side: 'left' | 'right', p: number) =>
    Reflect.get(rig, 'evaluatePose').call(rig, side + '_punch', p, 0);
  for (const side of ['left', 'right'] as const) {
    const active = side === 'left' ? 'leftTarget' : 'rightTarget';
    const other = side === 'left' ? 'rightTarget' : 'leftTarget';
    const start = pose(side, 0), contact = pose(side, STRIKE_CONTACT_PHASE), end = pose(side, 1);
    assert.ok(contact[active][2] > start[active][2] + 0.4);
    assert.ok(contact[other][2] < contact[active][2] - 0.4);
    assert.deepEqual(end[active], start[active]);
  }
});

test('bundled VRM rigs animate each unarmed hand without motion assets', async () => {
  for (const model of BUNDLED_VRM_MODELS) {
    const data = readFileSync(new URL('../public' + model.url, import.meta.url));
    const json = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)));
    for (const node of json.nodes) { delete node.mesh; delete node.skin; }
    const loader = new GLTFLoader().register(parser => new VRMHumanoidLoaderPlugin(parser));
    const gltf = await loader.parseAsync(JSON.stringify({ asset: json.asset, scene: json.scene,
      scenes: json.scenes, nodes: json.nodes, extensions: json.extensions, extensionsUsed: ['VRM'] }), '');
    const vrm = { scene: gltf.scene, humanoid: gltf.userData.vrmHumanoid, meta: { metaVersion: '0' } } as any;
    VRMUtils.rotateVRM0(vrm);
    const rig = new VrmSkeletalRetargeter(vrm);
    const left = rig.getBoneNode('leftHand')!, right = rig.getBoneNode('rightHand')!;
    const position = (node: THREE.Object3D) => node.getWorldPosition(new THREE.Vector3());
    const settle = (state: 'idle' | 'left_punch' | 'right_punch', p: number) => {
      for (let frame = 0; frame < 45; frame++) rig.update(1 / 60, state, p, 0);
    };
    for (const side of ['left', 'right'] as const) {
      settle('idle', 0);
      const before = [position(left), position(right)];
      settle(side === 'left' ? 'left_punch' : 'right_punch', STRIKE_CONTACT_PHASE);
      const movement = [position(left).distanceTo(before[0]!), position(right).distanceTo(before[1]!)];
      const active = side === 'left' ? 0 : 1;
      assert.ok(movement[active]! > 0.12, `${model.name} ${side} must extend`);
      assert.ok(movement[active]! > movement[1 - active]! + 0.04, `${model.name} must preserve hand identity`);
    }
    rig.dispose();
  }
});
