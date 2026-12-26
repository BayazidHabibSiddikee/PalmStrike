import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createUnarmedPunchSegment, hookPlaybackPhase, unarmedFallbackMotion, VrmAvatarController } from '../src/vrmAvatar.ts';
import { VrmSkeletalRetargeter } from '../src/vrmRetargeter.ts';
import { STRIKE_CONTACT_PHASE } from '../src/game/strikeTiming.ts';

test('incoming action gains influence, follows combat time and fades back to idle', () => {
  const root = new THREE.Group();
  const mixer = new THREE.AnimationMixer(root);
  const action = (name: string, end: number) => mixer.clipAction(new THREE.AnimationClip(name, 1, [
    new THREE.NumberKeyframeTrack('.position[x]', [0, 1], [0, end]),
  ]));
  const idle = action('idle', 0);
  const punch = action('punch', 1);
  const avatar = Object.assign(Object.create(VrmAvatarController.prototype), {
    motionMixer: mixer, motionActions: new Map([['brawl:unarmed_idle', idle], ['extra:fist_fight_a', punch]]),
    loadedPackMotions: new Set(['hand_combat']), packRetries: new Map(), activeMotion: '',
  });
  const step = (state: string, progress: number, dt = 0.08) =>
    avatar.updateIncludedMotion(dt, state, progress, 0, 'hand_combat', 0, 0);
  step('idle', 0, 0.2);
  step('special', 0.4);
  assert.ok(Math.abs(root.position.x - 0.2) < 0.001);
  step('special', 0.8);
  assert.ok(Math.abs(root.position.x - 0.8) < 0.001);
  step('special', 1);
  assert.equal(root.position.x, 1);
  step('idle', 0);
  assert.ok(Math.abs(root.position.x - 0.5) < 0.001);
  step('idle', 0);
  assert.ok(root.position.x < 0.001);
});

test('unarmed states select supplied punches and bundled footwork', () => {
  const avatar = Object.assign(Object.create(VrmAvatarController.prototype), { style: 'boxing' });
  for (const pack of ['hand_combat', 'wrestling_brawl', 'sorcery_clash']) {
    assert.equal(avatar.motionForState('left_punch', 0, pack, 0, 0), 'extra:unarmed_left_punch');
    assert.equal(avatar.motionForState('right_punch', 0, pack, 0, 0), 'extra:unarmed_right_punch');
    assert.equal(avatar.motionForState('idle', 0, pack, 0, 0), 'brawl:unarmed_idle');
  }
  assert.equal(avatar.motionForState('walk', 1, 'sorcery_clash', 0, 1), 'brawl:unarmed_run_forward');
});

test('cleared motions play when preferred unarmed assets are absent and yield when available', () => {
  assert.equal(unarmedFallbackMotion('walk', 0.9, 0, 1), 'cc0:run');
  assert.equal(unarmedFallbackMotion('walk', 0.4, 0, 1), 'cc0:walk');
  assert.equal(unarmedFallbackMotion('walk', 0.4, 0, -1), 'cc0:backward');
  assert.equal(unarmedFallbackMotion('walk', 0.4, 0.8, -0.3), '');
  assert.equal(unarmedFallbackMotion('walk', 0.4, 1, 0), '');
  assert.equal(unarmedFallbackMotion('heavy_strike', 0, 0, 0), 'cc0:right_hook');
  assert.equal(unarmedFallbackMotion('guard_break', 0, 0, 0), 'cc0:knockback');
  const root = new THREE.Group();
  const mixer = new THREE.AnimationMixer(root);
  const makeAction = (name: string, value: number) => mixer.clipAction(new THREE.AnimationClip(name, 1, [
    new THREE.NumberKeyframeTrack('.position[x]', [0, 1], [value, value]),
  ]));
  const actions = new Map([['cc0:idle', makeAction('cleared', 1)]]);
  const avatar = Object.assign(Object.create(VrmAvatarController.prototype), {
    motionMixer: mixer, motionActions: actions, loadedPackMotions: new Set(['hand_combat']),
    packRetries: new Map(), activeMotion: '',
  });
  avatar.updateIncludedMotion(0.2, 'idle', 0, 0, 'hand_combat', 0, 0);
  assert.equal(avatar.activeMotion, 'cc0:idle');
  assert.equal(root.position.x, 1);
  actions.set('brawl:unarmed_idle', makeAction('preferred', 2));
  avatar.updateIncludedMotion(0.2, 'idle', 0, 0, 'hand_combat', 0, 0);
  assert.equal(avatar.activeMotion, 'brawl:unarmed_idle');
  assert.equal(root.position.x, 2);
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
});

test('backward gait reverses a separate action and crossfades into forward movement', () => {
  const root = new THREE.Group();
  const mixer = new THREE.AnimationMixer(root);
  const clip = new THREE.AnimationClip('walk', 1, [
    new THREE.NumberKeyframeTrack('.position[x]', [0, 0.5, 1], [0, 1, 0]),
  ]);
  const forward = mixer.clipAction(clip);
  const backward = mixer.clipAction(clip.clone());
  const avatar = Object.assign(Object.create(VrmAvatarController.prototype), {
    motionMixer: mixer, motionActions: new Map([['cc0:walk', forward], ['cc0:backward', backward]]),
    loadedPackMotions: new Set(['hand_combat']), packRetries: new Map(), activeMotion: '',
  });
  avatar.updateIncludedMotion(0.1, 'walk', 0, 0.5, 'hand_combat', 0, -1);
  assert.equal(avatar.activeMotion, 'cc0:backward');
  assert.ok(backward.time < 1 && backward.time > 0.7);
  const time = backward.time;
  avatar.updateIncludedMotion(0.05, 'walk', 0, 0.5, 'hand_combat', 0, -1);
  assert.ok(backward.time < time);
  avatar.updateIncludedMotion(0.08, 'walk', 0, 0.5, 'hand_combat', 0, 1);
  assert.equal(avatar.activeMotion, 'cc0:walk');
  assert.ok(forward.getEffectiveWeight() > 0 && backward.getEffectiveWeight() > 0);
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
});

test('hook peak follows the strike contact clock', () => {
  assert.equal(hookPlaybackPhase(0), 0);
  assert.equal(hookPlaybackPhase(STRIKE_CONTACT_PHASE), 0.6);
  assert.equal(hookPlaybackPhase(1), 1);
  let previous = 0;
  for (let step = 1; step <= 100; step++) {
    const phase = hookPlaybackPhase(step / 100);
    assert.ok(phase > previous);
    previous = phase;
  }
});

test('release-cleared idle retains the fighting guard overlay', () => {
  const weights: number[] = [];
  const avatar = Object.assign(Object.create(VrmAvatarController.prototype), {
    disposed: false, activeMotion: 'cc0:idle',
    motionActions: new Map([['cc0:idle', { isRunning: () => true, getEffectiveWeight: () => 0.7 }]]),
    grounding: { resetScene() {}, apply() {} },
    retargeter: { update() {}, applyTrackedHands() {}, applyIdleGuard: (weight: number) => weights.push(weight) },
    vrm: { update() {} }, updateIncludedMotion() {},
  });
  avatar.update(1 / 60, 'idle', 0, 0, null, 'hand_combat');
  assert.deepEqual(weights, [0.7]);
  for (const motion of ['cc0:walk', 'cc0:run', 'cc0:backward']) {
    avatar.activeMotion = motion;
    avatar.motionActions.set(motion, { isRunning: () => true, getEffectiveWeight: () => 0.8 });
    avatar.update(1 / 60, 'walk', 0, 0.5, null, 'hand_combat');
  }
  assert.deepEqual(weights, [0.7, 0.8, 0.8, 0.8]);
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

test('calibrated square pose moves and rotates only its associated weapon hand',()=>{
  const scene=new THREE.Group(),hips=new THREE.Group();hips.position.y=1;scene.add(hips);
  const bones=new Map([['hips',hips]]);
  for(const side of ['left','right']){
    let parent=hips;
    for(const [name,x,y] of [['UpperArm',0.16,0.44],['LowerArm',0.27,0],['Hand',0.24,0]] as const){
      const joint=new THREE.Group();joint.position.set(side==='left'?x:-x,y,0);parent.add(joint);bones.set(side+name,joint);parent=joint;
    }
  }
  const rig=new VrmSkeletalRetargeter({scene,humanoid:{resetNormalizedPose(){},getNormalizedBoneNode:(name:string)=>bones.get(name)}} as any);
  const markerPose={weaponId:'chevalier_sword' as const,cameraPosition:[0,0,0.36] as [number,number,number],cameraQuaternion:[0,0,0,1] as [number,number,number,number],
    threePosition:[0,0,-0.36] as [number,number,number],threeQuaternion:[1,0,0,0] as [number,number,number,number],held:false,ageMs:0,reprojectionErrorPx:0,
    rigPosition:[0,0,0] as [number,number,number],worldQuaternion:[0,0,0,1] as [number,number,number,number]};
  const hand={valid:true,confidence:1,power:0,pose:'fist' as const,position:{x:0.35,y:0.35,z:0},velocity:{x:0,y:0,z:0},
    marker:{x:0.35,y:0.35,radius:0.1,confidence:0.96,weaponId:'chevalier_sword' as const,side:'left' as const,speed:0,swing:false,pose:markerPose}};
  const tick=()=>{rig.update(1/60,'idle',0,0);rig.applyTrackedHands(1/60,'idle',0,0,{left:hand,right:null});scene.updateMatrixWorld(true);};
  for(let i=0;i<24;i++)tick();
  assert.equal((rig as any).markerHandControls.left.ready,true,'marker baseline should settle before measured movement');
  const leftHand=bones.get('leftHand')!;
  const targetBefore=(rig as any).cameraTargets.left.clone() as THREE.Vector3;
  const positionBefore=leftHand.getWorldPosition(new THREE.Vector3()),rotationBefore=leftHand.getWorldQuaternion(new THREE.Quaternion());
  const targetRotation=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),0.65);
  markerPose.worldQuaternion=[targetRotation.x,targetRotation.y,targetRotation.z,targetRotation.w];
  markerPose.rigPosition=[0.05,0,0];
  for(let i=0;i<14;i++)tick();
  const positionAfter=leftHand.getWorldPosition(new THREE.Vector3()),rotationAfter=leftHand.getWorldQuaternion(new THREE.Quaternion());
  assert.ok((rig as any).cameraTargets.left.distanceTo(targetBefore)>0.025,'metric pose must update the associated fighter-local target');
  assert.ok(positionAfter.distanceTo(positionBefore)>0.025,`metric translation should drive the associated wrist (${positionAfter.distanceTo(positionBefore)})`);
  assert.ok(rotationAfter.angleTo(rotationBefore)>0.18,'marker orientation should rotate the associated wrist');
  markerPose.held=true;markerPose.predictionMs=40;markerPose.ageMs=40;markerPose.rigPosition=[0.075,0,0];
  const beforePredictedLoss=(rig as any).cameraTargets.left.clone() as THREE.Vector3;
  for(let i=0;i<6;i++)tick();
  assert.ok((rig as any).cameraTargets.left.distanceTo(beforePredictedLoss)>0.008,'bounded predicted marker motion should reach the tracked weapon hand during brief loss');
  assert.equal((rig as any).markerHandControls.right.ready,false,'the unmarked hand must not inherit the left pose baseline');
  assert.equal((rig as any).markerWristAligned.right,false,'the opposite wrist must not inherit the left marker rotation');
});

import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { retargetAnimationClipToVrm } from '../src/vrmRetargeter.ts';

async function loadMotion(file: string) {
  const data = readFileSync(new URL('../public/animations/' + file + '.glb', import.meta.url));
  // Omit render meshes in Node while retaining the original skeleton and animation buffers.
  const length = data.readUInt32LE(12);
  const json = JSON.parse(data.toString('utf8', 20, 20 + length));
  if (json.meshes) {
    for (const node of json.nodes) { delete node.mesh; delete node.skin; }
    data.write(JSON.stringify(json).padEnd(length), 20, length);
  }
  return new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '');
}

test('bundled unarmed motion has distinct elbow bindings and mirrored tracks', async () => {
  const library = await loadMotion('combat-extras');
  const source = library.animations.find(clip => clip.name === 'fist_fight_a')!;
  const vrm = { humanoid: { getNormalizedBoneNode: (name: string) => ({ name }) } } as any;
  const original = retargetAnimationClipToVrm(source, vrm, { sourceRig: library.scene });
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
      assert.ok(maxAngle > 0.2);
      if (mirror) {
        const opposite = side === 'left' ? 'right' : 'left';
        const other = original.tracks.find(t => t.name === opposite + 'LowerArm.quaternion')!;
        for (let i = 0; i < elbow.values.length; i += 4) {
          const expected = new THREE.Quaternion().fromArray(other.values, i);
          expected.y *= -1; expected.z *= -1;
          assert.ok(expected.angleTo(new THREE.Quaternion().fromArray(elbow.values, i)) < 0.001);
        }
      }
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
    avatar.updateIncludedMotion(0.2, 'special', 0.4, 0, 'sword_duel', 0, 0, true);
    assert.equal(avatar.activeMotion, 'sword:sword_and_shield_attack_variant_4');
    avatar.updateIncludedMotion(0.2, 'get_up', 0.5, 0, 'sword_duel', 0, 0);
    assert.equal(avatar.activeMotion, 'brawl:crouch_to_standing_idle');
    const rise = avatar.motionActions.get(avatar.activeMotion);
    assert.ok(Math.abs(rise.time / rise.getClip().duration - 0.5) < 0.001);
    avatar.updateIncludedMotion(0.2, 'ko', 0.6, 0, 'sword_duel', 0, 0, true);
    assert.equal(avatar.activeMotion, 'sword:sword_and_shield_death_variant_2');
    avatar.updateIncludedMotion(0.2, 'victory', 0, 0, 'sword_duel', 0, 0, true);
    assert.equal(avatar.activeMotion, 'sword:sword_and_shield_power_up');
    const win = avatar.motionActions.get(avatar.activeMotion);
    const t = win.time;
    avatar.updateIncludedMotion(0.2, 'victory', 0, 0, 'sword_duel', 0, 0, true);
    assert.ok(win.time > t);
    avatar.updateIncludedMotion(4, 'victory', 0, 0, 'sword_duel', 0, 0, true);
    assert.equal(win.time, win.getClip().duration);
    assert.ok(win.enabled && win.paused);
  } finally {
    libraries.clear();
  }
});

test('extras still play when a companion pack fails and disposal stops the mixer', async () => {
  const libraries = VrmAvatarController['motionLibraries'];
  const extras = await loadMotion('combat-extras');
  const root = new THREE.Group();
  const bones = new Map<string, THREE.Group>();
  const mixer = new THREE.AnimationMixer(root);
  let disposals = 0;
  const avatar = Object.assign(Object.create(VrmAvatarController.prototype), {
    vrm: { scene: root, humanoid: { getNormalizedBoneNode: (name: string) => {
      let bone = bones.get(name);
      if (!bone) {
        bone = new THREE.Group();
        bone.name = name;
        root.add(bone);
        bones.set(name, bone);
      }
      return bone;
    } } },
    motionMixer: mixer, motionActions: new Map(), pendingPackMotions: new Map(), packRetries: new Map(),
    loadedPackMotions: new Set(), activeMotion: '', group: new THREE.Group(),
    retargeter: { dispose() { disposals++; } }, flashTargets: [],
  });
  libraries.set('capoeira', Promise.reject(new Error('missing optional pack')));
  libraries.set('extras', Promise.resolve(extras));
  libraries.set('axe', Promise.resolve(await loadMotion('melee-axe-pack')));
  libraries.set('unarmed-cc0', Promise.resolve(await loadMotion('unarmed-cc0')));
  try {
    await avatar.loadPackMotions('hand_combat');
    assert.equal(avatar.loadedPackMotions.has('hand_combat'), false);
    avatar.updateIncludedMotion(0.2, 'special', 0.5, 0, 'hand_combat', 0, 0);
    assert.equal(avatar.activeMotion, 'extra:fist_fight_a');
    const existing = avatar.motionActions.get('extra:fist_fight_a');
    libraries.set('capoeira', Promise.resolve(await loadMotion('capoeira-pack')));
    await avatar.pendingPackMotions.get('hand_combat');
    await avatar.loadPackMotions('hand_combat');
    assert.equal(avatar.loadedPackMotions.has('hand_combat'), true);
    assert.equal(avatar.motionActions.get('extra:fist_fight_a'), existing);
    assert.ok(mixer.stats.actions.inUse > 0);
    avatar.dispose();
    avatar.dispose();
    assert.equal(disposals, 1);
    assert.equal(mixer.stats.actions.inUse, 0);
    assert.equal(mixer.stats.bindings.total, 0);
    assert.equal(avatar.motionActions.size, 0);
  } finally {
    libraries.clear();
  }
});

test('fighter replacement disposes the old VRM once and preserves pinned arena transfers', async () => {
  const { FighterRig } = await import('../src/fighterRig.ts');
  const rig = Object.assign(Object.create(FighterRig.prototype), {
    root: new THREE.Group(), body: new THREE.Group(), head: new THREE.Group(),
    shieldMesh: new THREE.Group(), telegraphHalo: new THREE.Group(), propDefaultParents: [],
  });
  const avatar = () => ({
    group: new THREE.Group(), info: { version: "VRM 1.0" }, getBoneNode: () => null,
    disposals: 0, dispose() { this.disposals++; },
  });
  const first = avatar();
  const second = avatar();
  rig.attachVrm(first);
  rig.attachVrm(first);
  assert.equal(first.disposals, 0);
  rig.attachVrm(second);
  assert.equal(first.disposals, 1);
  assert.equal(first.group.parent, null);
  assert.equal(rig.detachVrm(false), second);
  rig.attachVrm(second);
  assert.equal(second.disposals, 0);
  rig.detachVrm();
  assert.equal(second.disposals, 1);
});

import { VRMHumanoidLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { BUNDLED_VRM_MODELS } from '../src/vrmLibrary.ts';

test('all bundled VRM skeletons transfer unarmed motion and footwork to raw skin joints', async () => {
  const library = await loadMotion('combat-extras');
  const footwork = await loadMotion('melee-axe-pack');
  const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
  const bytes = readFileSync(new URL('../public/animations/melee-kick.fbx', import.meta.url));
  const kick = new FBXLoader().parse(Uint8Array.from(bytes).buffer, '');
  for (const model of BUNDLED_VRM_MODELS) {
    const data = readFileSync(new URL('../public' + model.url, import.meta.url));
    const json = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)));
    // Preserve every joint transform and parent. No GPU or image decoder needed.
    for (const node of json.nodes) { delete node.mesh; delete node.skin; }
    const loader = new GLTFLoader().register(parser => new VRMHumanoidLoaderPlugin(parser));
    const gltf = await loader.parseAsync(JSON.stringify({
      asset: json.asset, scene: json.scene, scenes: json.scenes, nodes: json.nodes,
      extensions: json.extensions, extensionsUsed: ['VRM'],
    }), '');
    const humanoid = gltf.userData.vrmHumanoid;
    const vrm = { scene: gltf.scene, humanoid, meta: { metaVersion: '0' } } as any;
    VRMUtils.rotateVRM0(vrm);
    const rig = new VrmSkeletalRetargeter(vrm);
    assert.equal(rig.getStats().mappedRequired, rig.getStats().totalRequired);
    const hand = { valid: true, confidence: 1, power: 0, pose: 'fist' as const,
      position: { x: 0.4, y: 0.5, z: 0 }, velocity: { x: 0, y: 0, z: 0 } };
    for (let i = 0; i < 50; i++) {
      rig.applyTrackedHands(1 / 60, 'idle', 0, 0, { left: hand, right: hand });
      humanoid.update();
    }
    const hips = humanoid.getRawBoneNode('hips').getWorldPosition(new THREE.Vector3());
    for (const side of ['left', 'right']) {
      const wrist = humanoid.getRawBoneNode(side + 'Hand').getWorldPosition(new THREE.Vector3()).sub(hips);
      assert.ok(wrist.y > 0.4 && wrist.z > 0.15 && (side === 'left' ? wrist.x > 0 : wrist.x < 0),
        model.name + ' ' + side + ' wrist ' + wrist.toArray());
    }
    for (const [name, mirror, joint] of [
      ['fist_fight_a', false, 'rightLowerArm'], ['fist_fight_a', true, 'leftLowerArm'],
      ['kick', false, 'rightUpperLeg'],
      ['unarmed_walk_forward', false, 'leftLowerLeg'], ['unarmed_walk_forward', false, 'rightLowerLeg'],
    ] as const) {
      const sourceLibrary = name === 'unarmed_walk_forward' ? footwork : library;
      const source = name === 'kick' ? kick.animations[0] : sourceLibrary.animations.find(clip => clip.name === name)!;
      const clip = retargetAnimationClipToVrm(source, vrm, { sourceRig: name === 'kick' ? kick : sourceLibrary.scene, mirror });
      assert.ok(clip.tracks.every(track => track.name.endsWith('.quaternion')));
      const mixer = new THREE.AnimationMixer(gltf.scene);
      mixer.clipAction(clip).play();
      const bone = humanoid.getRawBoneNode(joint);
      mixer.update(0);
      humanoid.update();
      const start = bone.quaternion.clone();
      let distance = 0;
      for (let frame = 1; frame <= 20; frame++) {
        mixer.update(clip.duration / 21);
        humanoid.update();
        distance = Math.max(distance, start.angleTo(bone.quaternion));
      }
      assert.ok(distance > 0.15, model.name + ' ' + joint + ' ' + distance);
      mixer.stopAllAction();
      mixer.uncacheRoot(gltf.scene);
    }
    const source = library.animations.find(clip => clip.name === 'fist_fight_a')!;
    const segment = createUnarmedPunchSegment(source);
    for (const side of ['left', 'right'] as const) {
      const clip = retargetAnimationClipToVrm(segment, vrm, { sourceRig: library.scene, mirror: side === 'right' });
      const mixer = new THREE.AnimationMixer(gltf.scene);
      mixer.clipAction(clip).play();
      mixer.update(0);
      humanoid.update();
      const elbow = humanoid.getRawBoneNode(side + 'LowerArm');
      const start = elbow.quaternion.clone();
      let travel = 0;
      for (let frame = 0; frame < 12; frame++) {
        mixer.update(clip.duration / 13);
        humanoid.update();
        travel = Math.max(travel, start.angleTo(elbow.quaternion));
      }
      assert.ok(travel > 0.25, model.name + ' ' + side + ' punch elbow ' + travel);
      mixer.stopAllAction();
      mixer.uncacheRoot(gltf.scene);
    }
    rig.dispose();
  }
});

test('fallback joints preserve anatomy, smooth loss and ground each boot', async () => {
  const { FighterRig } = await import('../src/fighterRig.ts');
  const { PLAYER_BASE_PALETTE } = await import('../src/constants.ts');
  const texture = new THREE.Texture();
  const create = () => new FighterRig(PLAYER_BASE_PALETTE, { fabricBump: texture, contactShadow: texture } as any);
  for (const side of ['left', 'right'] as const) {
    const rig = create();
    const control = create();
    control['time'] = rig['time']; // Match the idle breathing phase.
    const other = side === 'left' ? 'right' : 'left';
    const glove = (r: typeof rig, hand: typeof side) => r.getGloveWorldPosition(hand, new THREE.Vector3());
    const hand = { valid: true, confidence: 1, pose: 'fist' as const, power: 0,
      position: { x: 0.5, y: 0.16, z: 0.2 }, velocity: { x: 0, y: 0, z: 0 } };
    rig.setTrackedHands({ left: null, right: null, [side]: hand });
    for (let i = 0; i < 30; i++) { rig.update(1 / 60); control.update(1 / 60); }
    assert.ok(glove(control, 'left').x > glove(control, 'right').x);
    assert.ok(glove(rig, other).distanceTo(glove(control, other)) < 1e-6);
    const before = glove(rig, side);
    const distance = before.distanceTo(glove(control, side));
    assert.ok(distance > 0.1);
    rig.setTrackedHands(null);
    rig.update(1 / 60);
    assert.ok(before.distanceTo(glove(rig, side)) < distance / 2);
    assert.ok(rig['contacts'][0].position.x > rig['contacts'][1].position.x);
    rig.dispose();
    control.dispose();
  }
  texture.dispose();
});

test('FighterRig converts calibrated marker pose from camera coordinates into its world frame',async()=>{
  const { FighterRig }=await import('../src/fighterRig.ts');
  const { PLAYER_BASE_PALETTE }=await import('../src/constants.ts');
  const texture=new THREE.Texture(),rig=new FighterRig(PLAYER_BASE_PALETTE,{fabricBump:texture,contactShadow:texture} as any);
  const world=new THREE.Group();world.add(rig.root);rig.root.position.set(1.2,0.1,-0.4);rig.root.rotation.y=0.35;
  const camera=new THREE.PerspectiveCamera();camera.position.set(-0.2,1.4,3);camera.rotation.set(-0.08,0.12,0);
  world.updateMatrixWorld(true);camera.updateMatrixWorld(true);
  const markerPose={weaponId:'chevalier_sword' as const,cameraPosition:[0.1,-0.03,0.75] as [number,number,number],cameraQuaternion:[0,0,0,1] as [number,number,number,number],
    threePosition:[0.1,0.03,-0.75] as [number,number,number],threeQuaternion:[1,0,0,0] as [number,number,number,number],held:false,ageMs:0,reprojectionErrorPx:0};
  const hand={valid:true,confidence:1,power:0,pose:'fist' as const,position:{x:0.4,y:0.4,z:0},velocity:{x:0,y:0,z:0},
    marker:{x:0.4,y:0.4,radius:0.1,side:'left' as const,speed:0,swing:false,weaponId:'chevalier_sword' as const,pose:markerPose}};
  const expectedWorld=camera.localToWorld(new THREE.Vector3(...markerPose.threePosition));
  const expectedRig=rig.root.worldToLocal(expectedWorld.clone());
  const cameraWorldQuaternion=camera.getWorldQuaternion(new THREE.Quaternion());
  const expectedOrientation=cameraWorldQuaternion.multiply(new THREE.Quaternion(...markerPose.threeQuaternion));
  rig.setTrackedHands({left:hand,right:null},camera);
  assert.ok(new THREE.Vector3(...markerPose.rigPosition!).distanceTo(expectedRig)<1e-6);
  assert.ok(new THREE.Quaternion(...markerPose.worldQuaternion!).angleTo(expectedOrientation)<1e-6);
  rig.dispose();texture.dispose();
});

test('all compact clips retain the complete core skeleton without gameplay translation', async () => {
  let bytes = 0;
  for (const [name, count] of Object.entries({
    'capoeira-pack': 14, 'melee-axe-pack': 11, 'sword-shield-pack': 19, 'combat-extras': 3,
  })) {
    bytes += readFileSync(new URL('../public/animations/' + name + '.glb', import.meta.url)).length;
    const library = await loadMotion(name);
    assert.equal(library.animations.length, count);
    for (const clip of library.animations) {
      assert.equal(clip.tracks.length, 20);
      assert.ok(clip.duration > 0 && clip.validate(), clip.name);
      assert.ok(clip.tracks.every(track => track.name.endsWith('.quaternion')));
      for (const limb of ['LeftArm', 'RightArm', 'LeftUpLeg', 'RightUpLeg']) {
        assert.ok(clip.tracks.some(track => track.name.endsWith(limb + '.quaternion')), clip.name);
      }
    }
  }
  assert.ok(bytes < 1_400_000);
});

test('each fighting style has a distinct heavy and special pair in the deployed libraries', async () => {
  const { STYLE_MOTIONS } = await import('../src/input/handIntent.ts');
  const available = new Set<string>();
  for (const [prefix, pack] of [['capoeira:', 'capoeira-pack'], ['extra:', 'combat-extras']]) {
    for (const clip of (await loadMotion(pack)).animations) available.add(prefix + clip.name);
  }
  const pairs = Object.values(STYLE_MOTIONS);
  assert.equal(new Set(pairs.map(pair => pair.join('/'))).size, 6);
  for (const name of pairs.flat()) assert.ok(name === 'punch' || available.has(name), name);
});

test('supplied unarmed sequence produces independent mirrored punch actions', async () => {
  const extras = await loadMotion('combat-extras');
  const source = extras.animations.find(clip => clip.name === 'fist_fight_a')!;
  const original = THREE.AnimationUtils.subclip(source, 'original', 33, 58, 30);
  const timed = createUnarmedPunchSegment(source);
  const oldTrack = original.tracks.find(track => track.name.endsWith('LeftForeArm.quaternion'))!;
  const newTrack = timed.tracks.find(track => track.name === oldTrack.name)!;
  const peakIndex = Array.from(oldTrack.times).reduce((best, time, i) =>
    Math.abs(time / original.duration - 0.68) < Math.abs(oldTrack.times[best] / original.duration - 0.68) ? i : best, 0);
  assert.ok(Math.abs(newTrack.times[peakIndex] / timed.duration - STRIKE_CONTACT_PHASE) < 0.04);
  assert.deepEqual(newTrack.values, oldTrack.values);
  const root = new THREE.Group();
  const bones = new Map<string, THREE.Group>();
  const avatar = Object.assign(Object.create(VrmAvatarController.prototype), {
    vrm: { scene: root, humanoid: { getNormalizedBoneNode(name: string) {
      if (!bones.has(name)) {
        const bone = new THREE.Group();
        bone.name = name;
        root.add(bone);
        bones.set(name, bone);
      }
      return bones.get(name);
    } } },
    motionMixer: new THREE.AnimationMixer(root), motionActions: new Map(),
    loadedPackMotions: new Set(), activeMotion: '', style: 'boxing',
  });
  const libraries = VrmAvatarController['motionLibraries'];
  libraries.set('axe', Promise.resolve({ animations: [], scene: root }));
  libraries.set('extras', Promise.resolve(extras));
  try {
    assert.equal(await avatar.loadPackMotions('sorcery_clash'), true);
    const left = avatar.motionActions.get('extra:unarmed_left_punch');
    const right = avatar.motionActions.get('extra:unarmed_right_punch');
    assert.ok(left && right);
    const leftClip = left.getClip() as THREE.AnimationClip;
    const rightClip = right.getClip() as THREE.AnimationClip;
    assert.ok(leftClip.duration > 0.6 && leftClip.duration < 1);
    for (const side of ['left', 'right']) {
      const track = leftClip.tracks.find(t => t.name === side + 'LowerArm.quaternion')!;
      const mirrored = rightClip.tracks.find(t => t.name === (side === 'left' ? 'right' : 'left') + 'LowerArm.quaternion')!;
      assert.ok(track && mirrored);
      for (let i = 0; i < track.values.length; i += 4) {
        const expected = new THREE.Quaternion().fromArray(track.values, i);
        expected.y *= -1;
        expected.z *= -1;
        assert.ok(expected.angleTo(new THREE.Quaternion().fromArray(mirrored.values, i)) < 0.001);
      }
    }
    avatar.updateIncludedMotion(0.08, 'left_punch', 0.5, 0, 'sorcery_clash', 0, 0);
    assert.equal(avatar.activeMotion, 'extra:unarmed_left_punch');
    assert.ok(Math.abs(left.time / leftClip.duration - 0.5) < 0.001);
    avatar.updateIncludedMotion(0.08, 'right_punch', 0.4, 0, 'sorcery_clash', 0, 0);
    assert.equal(avatar.activeMotion, 'extra:unarmed_right_punch');
    assert.ok(Math.abs(right.time / rightClip.duration - 0.4) < 0.001);
  } finally {
    libraries.clear();
  }
});
