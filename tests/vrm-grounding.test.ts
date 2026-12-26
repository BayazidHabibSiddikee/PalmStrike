import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { VrmGrounding } from '../src/game/vrmGrounding.ts';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMHumanoidLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { BUNDLED_VRM_MODELS } from '../src/vrmLibrary.ts';
import { VrmSkeletalRetargeter } from '../src/vrmRetargeter.ts';

test('grounding corrects the lowest foot without accumulating scene offsets', () => {
  const space = new THREE.Group(), scene = new THREE.Group();
  const left = new THREE.Group(), right = new THREE.Group();
  space.position.set(4, 2, -3);
  space.rotation.y = 0.7;
  space.add(scene);
  scene.position.y = 0.2;
  scene.add(left, right);
  left.position.y = 0.08;
  right.position.y = 0.1;
  const grounding = new VrmGrounding(scene, space, [left, right]);
  left.position.y += 0.06;
  right.position.y += 0.1;
  for (let frame = 0; frame < 60; frame++) {
    grounding.resetScene();
    grounding.apply(1 / 60, true);
  }
  assert.ok(Math.abs(scene.position.y - 0.14) < 1e-6);
  for (let frame = 0; frame < 60; frame++) {
    grounding.resetScene();
    grounding.apply(1 / 60, false);
  }
  assert.ok(Math.abs(scene.position.y - 0.2) < 1e-6);
});

test('grounding bounds corrections and tolerates missing feet', () => {
  const space = new THREE.Group(), scene = new THREE.Group(), foot = new THREE.Group();
  space.add(scene);
  scene.add(foot);
  const grounding = new VrmGrounding(scene, space, [null, foot]);
  foot.position.y = -2;
  grounding.resetScene();
  grounding.apply(1, true);
  assert.ok(scene.position.y > 0 && scene.position.y <= 0.12);
  grounding.resetScene();
  grounding.apply(NaN, true);
  assert.ok(Number.isFinite(scene.position.y));
});

test('grounding reduces foot-height error on bundled VRM rigs during a grounded pose', async () => {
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
    const space = new THREE.Group();
    space.add(gltf.scene);
    const rig = new VrmSkeletalRetargeter(vrm);
    const feet = [rig.getBoneNode('leftFoot'), rig.getBoneNode('rightFoot')];
    assert.ok(feet.every(Boolean), model.name);
    const height = (foot: THREE.Object3D) => space.worldToLocal(foot.getWorldPosition(new THREE.Vector3())).y;
    const rest = feet.map(foot => height(foot!));
    const grounding = new VrmGrounding(gltf.scene, space, feet);
    for (let frame = 0; frame < 50; frame++) {
      grounding.resetScene();
      rig.update(1 / 60, 'walk', 0, 0.8, 0, 1);
      grounding.apply(1 / 60, true);
    }
    const correction = gltf.scene.position.y;
    assert.ok(Number.isFinite(correction) && Math.abs(correction) <= 0.12, model.name);
    const actual = Math.min(...feet.map((foot, i) => height(foot!) - rest[i]));
    const uncorrected = actual - correction;
    assert.ok(Math.abs(actual) <= Math.abs(uncorrected) + 0.01, model.name);
    rig.dispose();
  }
});
