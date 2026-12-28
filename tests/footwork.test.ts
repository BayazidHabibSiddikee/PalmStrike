import { expect,test } from 'bun:test';
import * as THREE from 'three';
import { measureFootwork,FootworkTracker } from '../src/game/footwork.ts';
import { LicensedLegMotion } from '../src/game/locomotion.ts';
import { DIRECTIONAL_DATA } from '../src/game/directionalData.ts';
import { replayFootworkAt,sampleReplayAt,type SavedReplay } from '../src/replay.ts';
import { FighterRig } from '../src/fighterRig.ts';
import type { FighterPalette } from '../src/types.ts';
import type { ProceduralTextureSet } from '../src/textures.ts';

test('observed motion resolves local forward, back, sidestep and diagonals at different yaws',()=>{
  const near=(x:number,y:number)=>expect(x).toBeCloseTo(y,6);
  near(measureFootwork(0,.06,0,.02).forward,1);
  near(measureFootwork(0,-.06,0,.02).forward,-1);
  near(measureFootwork(.06,0,0,.02).lateral,1);
  near(measureFootwork(-.06,0,0,.02).lateral,-1);
  near(measureFootwork(.06,0,Math.PI/2,.02).forward,1);
  near(measureFootwork(0,-.06,Math.PI/2,.02).lateral,1);
  const diag=measureFootwork(.03,.03,0,.02);
  near(diag.forward,Math.SQRT1_2);near(diag.lateral,Math.SQRT1_2);
  expect(diag.strength).toBeGreaterThan(0);
});
test('no gait for stationary, jitter, teleport, invalid frame or reset',()=>{
  const t=new FootworkTracker();
  expect(t.observe(0,0,0,.02).strength).toBe(0);
  expect(t.observe(0,.06,0,.02).forward).toBe(1);
  expect(t.observe(0,.06,0,.02).strength).toBe(0);
  expect(t.observe(0,3,0,.02).strength).toBe(0);
  expect(t.observe(0,3.0001,0,.02).strength).toBe(0);
  t.reset();expect(t.observe(4,4,0,.02).strength).toBe(0);
  expect(measureFootwork(1,0,0,1).strength).toBe(0);
  expect(measureFootwork(NaN,0,0,.02).strength).toBe(0);
});
test('real Mesh2Motion clips loop, differ by direction and clamp knee extension',()=>{
  const sampler=new LicensedLegMotion(),a=new THREE.Quaternion(),b=new THREE.Quaternion(),e=new THREE.Euler();
  for(const clip of Object.values(DIRECTIONAL_DATA)){
    expect(clip.frames).toBe(29);
    expect(clip.quaternions.length).toBe(29*24);
    for(let i=0;i<clip.quaternions.length;i+=4)
      expect(Math.hypot(...clip.quaternions.slice(i,i+4))).toBeCloseTo(1,4);
  }
  for(const [forward,lateral] of [[1,0],[-1,0],[0,1],[0,-1],[Math.SQRT1_2,Math.SQRT1_2]]){
    const direction={forward,lateral,strength:1};
    for(let bone=0;bone<6;bone++){
      sampler.sample(bone,1.1-.00001,1,a,direction);
      sampler.sample(bone,1.1+.00001,1,b,direction);
      expect(a.angleTo(b)).toBeLessThan(.01);
      for(let t=0;t<1.1;t+=.025){
        expect(sampler.sample(bone,t,1,a,direction)).toBe(true);
        expect(a.length()).toBeCloseTo(1,5);
        if(bone%3===1)expect(e.setFromQuaternion(a,'YXZ').x).toBeGreaterThanOrEqual(.024);
      }
    }
  }
  sampler.sample(0,.33,1,a,{forward:1,lateral:0,strength:1});
  sampler.sample(0,.33,1,b,{forward:0,lateral:1,strength:1});
  expect(a.angleTo(b)).toBeGreaterThan(.1);
  sampler.sample(0,.33,1,b,{forward:0,lateral:-1,strength:1});
  expect(a.angleTo(b)).toBeGreaterThan(.1);
  expect(sampler.sample(0,.33,1,b,{forward:NaN,lateral:0,strength:1})).toBe(false);
});
test('replay uses recorded segment, ignores round resets and gives repeatable direction after seeks',()=>{
  const fighter=(x:number,z:number,yaw=0)=>({x,z,yaw,anim:'walk',animP:0,hp:100,maxHp:100,chi:0,guard:0,rounds:0,speed:1});
  const f=(t:number,round:number,x:number,z:number)=>({t,round,p1:fighter(x,z),p2:fighter(-x,-z),banner:'',roundTimer:99,combo:0,enemyCombo:0,camZoom:0,shake:0});
  const replay={keyframes:[f(0,1,0,0),f(.1,1,0,.3),f(.2,1,.3,.3),f(.3,2,4,4),f(.4,2,4,3.7)]} as SavedReplay;
  const dir=(t:number)=>{const {frame,index}=sampleReplayAt(replay,t);return replayFootworkAt(replay,index,t,'p1',frame.p1.yaw);};
  expect(dir(.05).forward).toBe(1);
  expect(dir(.15).lateral).toBe(1);
  expect(dir(.25).strength).toBe(0);
  expect(dir(.35).forward).toBeCloseTo(-1);
  const old=dir(.15);dir(.35);expect(dir(.15)).toEqual(old);
  expect(dir(.4).strength).toBe(0);
});
test('procedural opponents get actual lateral leg motion without moving the game hand origin',()=>{
  const palette={gi:0,trim:0,skin:0,belt:0,gloves:0,boots:0,hair:0,eyeGlow:0,accent:0} as FighterPalette;
  const texture=new THREE.Texture();
  const textures={fabricBump:texture,contactShadow:texture} as unknown as ProceduralTextureSet;
  const old=new FighterRig(palette,textures,{proceduralMotionBeta:false});
  const next=new FighterRig(palette,textures,{proceduralMotionBeta:true});
  (old as any).time=(next as any).time=0;
  let maxSide=0;
  const a=new THREE.Vector3(),b=new THREE.Vector3();
  for(let i=0;i<100;i++){
    // An authoritative remote fighter receives idle anim state but changes root position.
    for(const r of [old,next]){
      r.root.position.x=i*.04;
      r.setMoveState('idle',0,0);
      r.update(.02);
      r.root.updateMatrixWorld(true);
    }
    expect(old.getGloveWorldPosition('right',a).distanceTo(next.getGloveWorldPosition('right',b))).toBeLessThan(1e-6);
    maxSide=Math.max(maxSide,Math.abs((next as any).leftHip.rotation.z),Math.abs((next as any).rightHip.rotation.z));
  }
  expect(maxSide).toBeGreaterThan(.07);
  for(let i=0;i<70;i++){next.setMoveState('idle',0,0);next.update(.02);}
  expect(Math.abs((next as any).leftHip.rotation.z)).toBeLessThan(.001);
  old.dispose();next.dispose();texture.dispose();
});
