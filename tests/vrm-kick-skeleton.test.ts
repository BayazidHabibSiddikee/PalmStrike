import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { VRM, VRMHumanoid, VRMUtils, type VRMHumanBones, type VRMMeta } from '@pixiv/three-vrm';
import { BUNDLED_VRM_MODELS } from '../src/vrmLibrary.ts';
import { VrmSkeletalRetargeter } from '../src/vrmRetargeter.ts';
import { PackVfxEngine } from '../src/packVfx.ts';
import { CombatParticles } from '../src/particles.ts';

// Build the exact hierarchy/TRS and humanoid bone mapping in the shipped GLB.
// No image decoding, skin weights, GPU, or actual camera are simulated here.
function loadBoneHierarchy(file: string): VRM {
  const b=readFileSync(new URL('../public/vrm/'+file,import.meta.url));
  const j=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)).toString());
  const nodes:THREE.Object3D[]=j.nodes.map((n:any)=>{
    const o=new THREE.Object3D();o.name=n.name??'';
    if(n.matrix)new THREE.Matrix4().fromArray(n.matrix).decompose(o.position,o.quaternion,o.scale);
    else {
      if(n.translation)o.position.fromArray(n.translation);
      if(n.rotation)o.quaternion.fromArray(n.rotation);
      if(n.scale)o.scale.fromArray(n.scale);
    }
    return o;
  });
  j.nodes.forEach((n:any,i:number)=>{for(const k of n.children??[])nodes[i].add(nodes[k])});
  const scene=new THREE.Group();
  for(const i of j.scenes[j.scene??0].nodes)scene.add(nodes[i]);
  scene.updateMatrixWorld(true);
  const map:Record<string,{node:THREE.Object3D}>={};
  for(const entry of j.extensions.VRM.humanoid.humanBones)map[entry.bone]={node:nodes[entry.node]};
  const humanoid=new VRMHumanoid(map as VRMHumanBones);
  scene.add(humanoid.normalizedHumanBonesRoot);
  const vrm=new VRM({scene,humanoid,meta:{metaVersion:'0',title:file} as VRMMeta});
  VRMUtils.rotateVRM0(vrm);
  return vrm;
}
for(const model of BUNDLED_VRM_MODELS){
 test(model.name+' real embedded skeleton can play and recover the virtual kick pose',()=>{
  const vrm=loadBoneHierarchy(model.fileName);
  const retargeter=new VrmSkeletalRetargeter(vrm);
  expect(retargeter.getStats().mappedRequired).toBe(retargeter.getStats().totalRequired);
  const thigh=retargeter.getBoneNode('rightUpperLeg')!;
  const knee=retargeter.getBoneNode('rightLowerLeg')!;
  for(let n=0;n<60;n++)retargeter.update(1/60,'idle',0,0);
  const rest=thigh.quaternion.clone(),kneeRest=knee.quaternion.clone();
  const foot=vrm.humanoid.getRawBoneNode('rightFoot')!,hips=vrm.humanoid.getRawBoneNode('hips')!;
  const forward=()=>{vrm.scene.updateMatrixWorld(true);return foot.getWorldPosition(new THREE.Vector3()).z-hips.getWorldPosition(new THREE.Vector3()).z;};
  const idleForward=forward();
  let maximum=0,kneeMaximum=0,maxForward=idleForward;
  for(let frame=0;frame<=48;frame++){
   retargeter.update(1/60,'heavy_kick',frame/48,0);
   expect(thigh.quaternion.toArray().every(Number.isFinite)).toBe(true);
   expect(knee.quaternion.toArray().every(Number.isFinite)).toBe(true);
   maximum=Math.max(maximum,rest.angleTo(thigh.quaternion));
   kneeMaximum=Math.max(kneeMaximum,kneeRest.angleTo(knee.quaternion));
   maxForward=Math.max(maxForward,forward());
  }
  expect(maximum).toBeGreaterThan(.6);
  expect(kneeMaximum).toBeGreaterThan(.3);
  expect(maxForward-idleForward).toBeGreaterThan(.25);
  for(let n=0;n<60;n++)retargeter.update(1/60,'idle',0,0);
  expect(rest.angleTo(thigh.quaternion)).toBeLessThan(.03);
  expect(kneeRest.angleTo(knee.quaternion)).toBeLessThan(.03);
 });
}

for (const model of BUNDLED_VRM_MODELS) {
  test(model.name+' licensed leg motion preserves upper pose and spell attachment position',()=>{
    const a=loadBoneHierarchy(model.fileName), b=loadBoneHierarchy(model.fileName);
    const old=new VrmSkeletalRetargeter(a,false), next=new VrmSkeletalRetargeter(b,true);
    // Identical authored baseline time for the A/B. Auto-blink is not involved.
    (old as any).time=(next as any).time=0;
    const names=['hips','spine','chest','head','leftUpperArm','leftLowerArm','leftHand',
      'rightUpperArm','rightLowerArm','rightHand'] as const;
    const newLeg=next.getBoneNode('leftUpperLeg')!, oldLeg=old.getBoneNode('leftUpperLeg')!;
    let motionDifference=0;
    const posA=new THREE.Vector3(),posB=new THREE.Vector3();
    const knee=next.getBoneNode('leftLowerLeg')!;
    const legLength=knee.position.length();
    for(let i=0;i<120;i++){
      old.update(1/60,'walk',0,.85);next.update(1/60,'walk',0,.85);
      a.scene.updateMatrixWorld(true);b.scene.updateMatrixWorld(true);
      for(const name of names){
        const n1=old.getBoneNode(name),n2=next.getBoneNode(name);
        if (!n1 || !n2) continue;
        expect(n1.getWorldPosition(posA).distanceTo(n2.getWorldPosition(posB))).toBeLessThan(1e-6);
        expect(n1.quaternion.angleTo(n2.quaternion)).toBeLessThan(1e-6);
      }
      motionDifference=Math.max(motionDifference,newLeg.quaternion.angleTo(oldLeg.quaternion));
      expect(knee.getWorldPosition(posA).distanceTo(newLeg.getWorldPosition(posB))).toBeCloseTo(legLength,5);
      expect(knee.quaternion.toArray().every(Number.isFinite)).toBe(true);
    }
    expect(motionDifference).toBeGreaterThan(.2);
    // The local virtual sorcery projectile uses the animated hand position.
    // Exercise the real projectile engine against identical fixed target poses.
    const cast = (r:VrmSkeletalRetargeter, far:boolean)=>{
      const fx=new PackVfxEngine(),particles=new CombatParticles();
      const origin=r.getBoneNode('rightHand')!.getWorldPosition(new THREE.Vector3());
      const frames:number[]=[];
      let frame=0, fixtureHp=100;
      for(const [idx,speed] of [9.2,11.2,13.4].entries()){
        fx.launchProjectile({owner:'p1',origin:origin.clone().add(new THREE.Vector3((idx-1)*.28,idx*.12,0)),
          speed,colorHex:0xc084fc,onImpact:()=>{frames.push(frame);fixtureHp-=10;}});
      }
      const p1=new THREE.Vector3(),p2=new THREE.Vector3(origin.x,0,origin.z+(far?60:3));
      for(frame=0;frame<140;frame++)fx.update(.01,p1,p2,particles);
      fx.dispose();particles.dispose();
      return {frames,fixtureHp};
    };
    const baseline=cast(old,false), beta=cast(next,false);
    expect(beta).toEqual(baseline);
    expect(beta.frames).toHaveLength(3);
    expect(beta.fixtureHp).toBe(70);
    expect(cast(old,true)).toEqual({frames:[],fixtureHp:100});
    expect(cast(next,true)).toEqual({frames:[],fixtureHp:100});

    // Replay seek should place the licensed walking legs at exactly the same
    // pose regardless of render time and intervening poses.
    next.update(1/60,'walk',0,.6,3.25);
    const sought=newLeg.quaternion.clone();
    next.update(1/60,'walk',0,.6,7.5);
    next.update(1/60,'walk',0,.6,3.25);
    expect(newLeg.quaternion.angleTo(sought)).toBeLessThan(1e-6);
    // Exit the walk immediately, then smoothly recover existing kick/guard poses.
    for(let i=0;i<90;i++){
      old.update(1/60,'heavy_kick',.5,1);
      next.update(1/60,'heavy_kick',.5,1);
    }
    expect(newLeg.quaternion.angleTo(oldLeg.quaternion)).toBeLessThan(.01);
  });
}

for(const model of BUNDLED_VRM_MODELS) {
  test(model.name+' uses directional leg motion for retreat, sidestep, diagonal and stationary replay',()=>{
    const a=loadBoneHierarchy(model.fileName), b=loadBoneHierarchy(model.fileName);
    const old=new VrmSkeletalRetargeter(a,false), next=new VrmSkeletalRetargeter(b,true);
    (old as any).time=(next as any).time=0;
    const f=next.getBoneNode('leftUpperLeg')!,knee=next.getBoneNode('leftLowerLeg')!;
    const original=old.getBoneNode('rightHand')!,updated=next.getBoneNode('rightHand')!;
    const va=new THREE.Vector3(),vb=new THREE.Vector3();
    const dir=(forward:number,lateral:number,strength=1)=>({forward,lateral,strength});
    const rotations:THREE.Quaternion[]=[];
    for(const direction of [dir(1,0),dir(-1,0),dir(0,1),dir(0,-1),dir(Math.SQRT1_2,Math.SQRT1_2)]){
      old.update(1/60,'idle',0,0,.42);
      next.update(1/60,'idle',0,0,.42,direction);
      expect(original.getWorldPosition(va).distanceTo(updated.getWorldPosition(vb))).toBeLessThan(1e-6);
      expect(knee.quaternion.toArray().every(Number.isFinite)).toBe(true);
      rotations.push(f.quaternion.clone());
    }
    for(let i=1;i<4;i++)expect(rotations[i].angleTo(rotations[0])).toBeGreaterThan(.06);
    const stopped=dir(0,0,0);
    next.update(1/60,'walk',0,1,.42,stopped);
    const still=f.quaternion.clone();
    next.update(1/60,'walk',0,1,5,dir(0,1));
    next.update(1/60,'walk',0,1,1.9,stopped);
    expect(f.quaternion.angleTo(still)).toBeLessThan(1e-6);
    next.update(1/60,'idle',0,0,.42,dir(0,1));
    expect(f.quaternion.angleTo(rotations[2])).toBeLessThan(1e-6);
    // Guard ignores motion even if a correction or knockback supplies displacement.
    for(let i=0;i<90;i++){
      old.update(1/60,'block',1,0);
      next.update(1/60,'block',1,0,undefined,dir(0,-1));
    }
    expect(f.quaternion.angleTo(old.getBoneNode('leftUpperLeg')!.quaternion)).toBeLessThan(.015);
  });
}

for(const model of BUNDLED_VRM_MODELS){
  test(model.name+' raw and normalized humanoid bones remain finite and limb lengths stable across all combat states',()=>{
    const vrm=loadBoneHierarchy(model.fileName), r=new VrmSkeletalRetargeter(vrm);
    const limbs=[
      ['leftUpperArm','leftLowerArm'],['leftLowerArm','leftHand'],['rightUpperArm','rightLowerArm'],['rightLowerArm','rightHand'],
      ['leftUpperLeg','leftLowerLeg'],['leftLowerLeg','leftFoot'],['rightUpperLeg','rightLowerLeg'],['rightLowerLeg','rightFoot']
    ] as const;
    const vecA=new THREE.Vector3(),vecB=new THREE.Vector3();
    const length=(a:string,b:string)=>r.getBoneNode(a as any)!.getWorldPosition(vecA).distanceTo(r.getBoneNode(b as any)!.getWorldPosition(vecB));
    const rest=limbs.map(([a,b])=>length(a,b));
    expect(rest.every(n=>Number.isFinite(n)&&n>.025)).toBe(true);
    const states=['idle','walk','left_punch','right_punch','heavy_strike','heavy_kick','finisher','finisher_tempest','finisher_solar','finisher_seismic','block','strong_guard','parry','dodge_left','dodge_right','special','telegraph','hit','guard_break','ko','victory'] as const;
    for(const state of states){
      for(let i=0;i<24;i++){
        r.update(1/60,state,i/23,state==='walk'?1:0);
        vrm.scene.updateMatrixWorld(true);
        for(let k=0;k<limbs.length;k++){
          expect(length(...limbs[k])).toBeCloseTo(rest[k],4);
          for(const name of limbs[k]){
            const normalized=r.getBoneNode(name)!;
            const raw=vrm.humanoid.getRawBoneNode(name)!;
            expect(normalized.quaternion.toArray().every(Number.isFinite)).toBe(true);
            expect(raw.matrixWorld.elements.every(Number.isFinite)).toBe(true);
          }
        }
      }
    }
    r.dispose();
  });
}

for(const model of BUNDLED_VRM_MODELS.filter(m=>m.id==='dress-style'||m.id==='space-suit')){
  test(model.name+' primes the actual guard before first attachment instead of showing rest T-pose',()=>{
    const vrm=loadBoneHierarchy(model.fileName), r=new VrmSkeletalRetargeter(vrm);
    const left=r.getBoneNode('leftUpperArm')!,right=r.getBoneNode('rightUpperArm')!;
    const beforeL=left.quaternion.clone(),beforeR=right.quaternion.clone();
    r.primeIdlePose();
    expect(left.quaternion.angleTo(beforeL)).toBeGreaterThan(.3);
    expect(right.quaternion.angleTo(beforeR)).toBeGreaterThan(.3);
    const hand=r.getBoneNode('rightHand')!;
    const p=hand.getWorldPosition(new THREE.Vector3());
    for(let i=0;i<30;i++)r.update(1/60,'right_punch',i/29,0);
    expect(hand.getWorldPosition(new THREE.Vector3()).distanceTo(p)).toBeGreaterThan(.005);
    r.dispose();
  });
}

for(const model of BUNDLED_VRM_MODELS.filter(m=>m.id==='dress-style'||m.id==='space-suit')){
  test(model.name+' uses VRM0 local rest axes for forward guard and curls fingers toward palm',()=>{
    const vrm=loadBoneHierarchy(model.fileName),r=new VrmSkeletalRetargeter(vrm,false);
    const hip=r.getBoneNode('hips')!;
    const world=(name:any)=>vrm.humanoid.getNormalizedBoneNode(name)!.getWorldPosition(new THREE.Vector3());
    for(let i=0;i<90;i++)r.update(1/60,'idle',0,0,1);
    for(const side of ['left','right'] as const){
      const hand=r.getBoneNode(side+'Hand' as any)!;
      const delta=world(side+'Hand').sub(hip.getWorldPosition(new THREE.Vector3()));
      // Both restored rigs face +Z after VRM0 rotation. Guard wrists must
      // remain in front of the torso and not fold behind the elbows.
      expect(delta.z).toBeGreaterThan(.15);
      expect(delta.y).toBeGreaterThan(.2);
      const prox=hand.worldToLocal(world(side+'MiddleProximal'));
      const mid=hand.worldToLocal(world(side+'MiddleIntermediate'));
      const distal=hand.worldToLocal(world(side+'MiddleDistal'));
      expect(mid.y).toBeLessThan(prox.y-.005);
      expect(distal.y).toBeLessThan(prox.y-.01);
    }
    r.dispose();
  });
}

for(const model of BUNDLED_VRM_MODELS.filter(m=>m.fileName==='dress-style.vrm'||m.fileName==='space-suit.vrm')){
  test(model.name+' skips the redundant full traversal, preserving exact posed joints against former path',()=>{
    const vrm=loadBoneHierarchy(model.fileName), legacyVrm=loadBoneHierarchy(model.fileName);
    const retargeter=new VrmSkeletalRetargeter(vrm), legacy=new VrmSkeletalRetargeter(legacyVrm);
    (retargeter as any).time=(legacy as any).time=0;
    const solve=(legacy as any).solveArmIK.bind(legacy);
    (legacy as any).solveArmIK=(side:string,...args:any[])=>{
      // Recreate the old pre-IK whole-scene traversal at the same point.
      if(side==='left')legacyVrm.scene.updateMatrixWorld(true);
      return solve(side,...args);
    };
    const full=vrm.scene.updateMatrixWorld.bind(vrm.scene);
    let forced=0;
    vrm.scene.updateMatrixWorld=(f?:boolean)=>{if(f)forced++;return full(f);};
    const joints=['hips','leftHand','rightHand','rightLowerLeg','rightFoot','leftUpperArm','rightUpperArm','leftLowerArm','rightLowerArm','head'] as const;
    const p=new THREE.Vector3(),q=new THREE.Vector3();
    for(const pose of ['idle','left_punch','right_punch','heavy_kick','block'] as const){
      for(let i=0;i<30;i++){
        // A/B uses identical translated and rotated parent transforms.
        vrm.scene.position.set(.2*i/30,0,.1); legacyVrm.scene.position.copy(vrm.scene.position);
        retargeter.update(1/30,pose,i/30,0);legacy.update(1/30,pose,i/30,0);
        for(const bone of joints){
          const next=retargeter.getBoneNode(bone)!,old=legacy.getBoneNode(bone)!;
          expect(next.getWorldPosition(p).distanceTo(old.getWorldPosition(q)),pose+' '+i+' '+bone).toBeLessThan(1e-6);
          expect(next.quaternion.angleTo(old.quaternion)).toBeLessThan(1e-6);
          // Raw skinned skeleton receives the same retargeted transforms.
          const raw=vrm.humanoid.getRawBoneNode(bone)!,rawOld=legacyVrm.humanoid.getRawBoneNode(bone)!;
          expect(raw.getWorldPosition(p).distanceTo(rawOld.getWorldPosition(q))).toBeLessThan(1e-6);
        }
      }
    }
    expect(forced).toBe(0);
  });
}
