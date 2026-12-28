import { expect,test } from 'bun:test';
import * as THREE from 'three';
import { LicensedLegMotion, MOTION_LEGS, allowsLegMotion, normalizedMotionPhase } from '../src/game/locomotion.ts';
import { LOCOMOTION_DATA } from '../src/game/locomotionData.ts';

test('actual baked motion contains two finite, normalized six-bone clips',()=>{
  expect(LOCOMOTION_DATA.walk.frames).toBe(39);
  expect(LOCOMOTION_DATA.jog.frames).toBe(26);
  expect(LOCOMOTION_DATA.walk.duration).toBeCloseTo(1.3,5);
  expect(LOCOMOTION_DATA.jog.duration).toBeCloseTo(.866667,5);
  for(const clip of Object.values(LOCOMOTION_DATA)){
    expect(clip.quaternions.length).toBe(clip.frames*24);
    expect(clip.sourceSha).toMatch(/^[a-f0-9]{64}$/);
    for(let i=0;i<clip.quaternions.length;i+=4){
      expect(Math.hypot(...clip.quaternions.slice(i,i+4))).toBeCloseTo(1,4);
    }
  }
});
test('seam and speed changes remain bounded, seek is reproducible',()=>{
  const motion=new LicensedLegMotion(),a=new THREE.Quaternion(),b=new THREE.Quaternion();
  for(let i=0;i<MOTION_LEGS.length;i++){
    for(const speed of [0,.5,1]){
      expect(motion.sample(i,1.1-.00001,speed,a)).toBe(true);
      expect(motion.sample(i,1.1+.00001,speed,b)).toBe(true);
      expect(a.angleTo(b)).toBeLessThan(.01);
      motion.sample(i,8.2,speed,a);
      motion.sample(i,0,speed,b);
      motion.sample(i,8.2,speed,b);
      expect(a.angleTo(b)).toBeLessThan(1e-6);
    }
  }
  expect(normalizedMotionPhase(-.55)).toBeCloseTo(.5);
  expect(motion.sample(-1,0,1,a)).toBe(false);
  expect(motion.sample(0,Infinity,1,a)).toBe(false);
});
test('walk alone can use licensed motion, all fight/guard states stay authored',()=>{
  expect(allowsLegMotion('walk')).toBe(true);
  for(const state of ['idle','heavy_kick','left_punch','right_punch','block','strong_guard','hit','ko','victory','special','telegraph','finisher'] as const){
    expect(allowsLegMotion(state)).toBe(false);
  }
});
