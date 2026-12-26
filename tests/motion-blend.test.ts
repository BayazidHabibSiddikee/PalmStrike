import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MotionBlend } from '../src/game/motionBlend.ts';
import { VrmAvatarController } from '../src/vrmAvatar.ts';

test('interrupted transitions preserve the current pose and release obsolete actions', () => {
  const root = new THREE.Group();
  const mixer = new THREE.AnimationMixer(root);
  const make = (name: string, value: number) => mixer.clipAction(new THREE.AnimationClip(name, 1, [
    new THREE.NumberKeyframeTrack('.position[x]', [0, 1], [value, value]),
  ]));
  const idle = make('idle', 0);
  const step = make('step', 1);
  const turn = make('turn', 2);
  const blend = new MotionBlend();
  const tick = (dt: number) => { blend.update(dt); mixer.update(dt); };
  const select = (action: THREE.AnimationAction, duration: number) => { action.play(); blend.setTarget(action, duration); };
  select(idle, 0.1); tick(0.1);
  select(step, 0.2); tick(0.08);
  assert.ok(Math.abs(root.position.x - 0.4) < 0.001);
  select(turn, 0.2); tick(0);
  assert.ok(Math.abs(root.position.x - 0.4) < 0.001);
  tick(0.1);
  const before = root.position.x;
  select(step, 0.1); tick(0);
  assert.ok(Math.abs(root.position.x - before) < 0.001);
  tick(0.1);
  assert.ok(Math.abs(root.position.x - 1) < 0.001);
  assert.equal(idle.isScheduled(), false);
  assert.equal(turn.isScheduled(), false);
  blend.setTarget(null, 0.12); tick(0.12);
  assert.equal(step.isScheduled(), false);
});

test('returning to a still-blending idle loop preserves its phase', () => {
  const root = new THREE.Group();
  const mixer = new THREE.AnimationMixer(root);
  const make = (name: string) => mixer.clipAction(new THREE.AnimationClip(name, 2, [
    new THREE.NumberKeyframeTrack('.position[x]', [0, 2], [0, 1]),
  ]));
  const idle = make('idle');
  const walk = make('walk');
  const avatar = Object.assign(Object.create(VrmAvatarController.prototype), {
    motionMixer: mixer, motionActions: new Map([['brawl:unarmed_idle', idle], ['brawl:unarmed_walk_forward', walk]]),
    loadedPackMotions: new Set(['sorcery_clash']), activeMotion: '',
  });
  avatar.updateIncludedMotion(0.3, 'idle', 0, 0, 'sorcery_clash', 0, 0);
  avatar.updateIncludedMotion(0.04, 'walk', 0, 0.5, 'sorcery_clash', 0, 1);
  const phase = idle.time;
  avatar.updateIncludedMotion(0, 'idle', 0, 0, 'sorcery_clash', 0, 0);
  assert.ok(phase > 0.3);
  assert.equal(idle.time, phase);
});
