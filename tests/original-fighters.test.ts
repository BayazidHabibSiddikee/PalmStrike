import {test,expect,beforeAll} from 'bun:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, type VRM } from '@pixiv/three-vrm';
import { VrmSkeletalRetargeter } from '../src/vrmRetargeter.ts';
import { assertBundledAvatarDigest, resolveReplayAvatar, avatarDigest } from '../src/game/replayCast.ts';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {ORIGINAL_FIGHTERS} from '../src/originalFighterCatalog.ts';
const REQUIRED_VRM_BONES=['hips','spine','head','leftUpperLeg','leftLowerLeg','leftFoot','rightUpperLeg','rightLowerLeg','rightFoot','leftUpperArm','leftLowerArm','leftHand','rightUpperArm','rightLowerArm','rightHand'];
const root=fileURLToPath(new URL('..',import.meta.url));
beforeAll(()=>{
  const run=Bun.spawnSync(['node','scripts/generate-original-fighters.mjs'],{cwd:root});
  expect(run.exitCode).toBe(0);
});
test('original champion generation is reproducible and each real VRM has a complete, compact humanoid rig',()=>{
  for(const m of ORIGINAL_FIGHTERS){
    const bytes=readFileSync(root+'/.original-fighters-cache/'+m.fileName);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(m.sha256);
    expect(bytes.length).toBe(m.bytes);
    const n=bytes.readUInt32LE(12), json=JSON.parse(bytes.subarray(20,20+n).toString());
    const vrm=json.extensions.VRMC_vrm;
    expect(vrm.specVersion).toBe('1.0');
    expect(vrm.meta.authors).toEqual(['PalmStrike Studio']);
    expect(vrm.meta.allowExcessivelyViolentUsage).toBe(true);
    expect(vrm.meta.commercialUsage).toBe('corporation');
    expect(vrm.meta.allowRedistribution).toBe(true);
    for(const bone of REQUIRED_VRM_BONES)expect(vrm.humanoid.humanBones[bone]).toBeDefined();
    expect(json.meshes).toHaveLength(1);
    expect(json.meshes[0].primitives).toHaveLength(1);
    const primitive=json.meshes[0].primitives[0];
    expect(json.accessors[primitive.indices].count/3).toBe(m.triangles);
    expect(m.triangles).toBeGreaterThan(10000);
    expect(m.triangles).toBeLessThan(20000);
    expect(json.skins).toHaveLength(1);
    expect(json.skins[0].joints.length).toBe(19);
    expect(json.accessors[primitive.attributes.JOINTS_0].count).toBe(json.accessors[primitive.attributes.WEIGHTS_0].count);
    expect(json.images??[]).toHaveLength(0);
    expect(json.buffers.every((b:any)=>!b.uri)).toBe(true);
  }
});

for(const fighter of ORIGINAL_FIGHTERS){
  test(fighter.name+' actual skinned mesh remains finite through all combat animation states',async()=>{
    const bytes=readFileSync(root+'/.original-fighters-cache/'+fighter.fileName);
    const loader=new GLTFLoader();loader.register(parser=>new VRMLoaderPlugin(parser));
    const gltf=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
    const vrm=gltf.userData.vrm as VRM;
    expect(vrm).toBeDefined();
    const meshes:THREE.SkinnedMesh[]=[];
    vrm.scene.traverse(obj=>{if((obj as THREE.SkinnedMesh).isSkinnedMesh)meshes.push(obj as THREE.SkinnedMesh);});
    expect(meshes).toHaveLength(1);
    const mesh=meshes[0], r=new VrmSkeletalRetargeter(vrm), limbs=[
      ['leftUpperArm','leftLowerArm'],['leftLowerArm','leftHand'],
      ['rightUpperArm','rightLowerArm'],['rightLowerArm','rightHand'],
      ['leftUpperLeg','leftLowerLeg'],['leftLowerLeg','leftFoot'],
      ['rightUpperLeg','rightLowerLeg'],['rightLowerLeg','rightFoot'],
    ] as const;
    expect(r.getStats().mappedRequired).toEqual(r.getStats().totalRequired);
    const va=new THREE.Vector3(), vb=new THREE.Vector3();
    r.primeIdlePose();
    vrm.scene.updateMatrixWorld(true);mesh.skeleton.update();
    const length=(a:typeof limbs[number][0],b:typeof limbs[number][1])=>r.getBoneNode(a)!.getWorldPosition(va).distanceTo(r.getBoneNode(b)!.getWorldPosition(vb));
    const rest=limbs.map(([a,b])=>length(a,b));
    const sampleIndices=Array.from({length:100},(_,i)=>Math.floor(i*mesh.geometry.attributes.position.count/100));
    const starting=sampleIndices.map(i=>mesh.getVertexPosition(i,new THREE.Vector3()));
    let maxMotion=0;
    const states=['idle','walk','left_punch','right_punch','heavy_strike','heavy_kick','finisher','finisher_tempest','finisher_solar','finisher_seismic','block','strong_guard','parry','dodge_left','dodge_right','special','telegraph','hit','guard_break','ko','victory'] as const;
    for(const state of states)for(let frame=0;frame<24;frame++){
      r.update(1/60,state,frame/23,state==='walk'?1:0);
      vrm.scene.updateMatrixWorld(true);mesh.skeleton.update();
      for(let k=0;k<limbs.length;k++)expect(length(...limbs[k])).toBeCloseTo(rest[k],4);
      for(let k=0;k<sampleIndices.length;k++){
        const v=mesh.getVertexPosition(sampleIndices[k],va);
        expect(v.toArray().every(Number.isFinite)).toBe(true);
        maxMotion=Math.max(maxMotion,v.distanceTo(starting[k]));
      }
    }
    expect(maxMotion).toBeGreaterThan(.1);
    r.dispose();
    mesh.geometry.dispose();
    for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material])m.dispose();
  });
}
test('original replay identity rejects another genuine fighter even when returned for the correct URL',async()=>{
  const [a,b]=ORIGINAL_FIGHTERS;
  const digest=async(f:typeof ORIGINAL_FIGHTERS[number])=>{
    const bytes=readFileSync(root+'/.original-fighters-cache/'+f.fileName);
    return avatarDigest(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  };
  const actualA=await digest(a),actualB=await digest(b);
  expect(actualA).toBe(a.sha256);expect(actualB).toBe(b.sha256);
  let disposed=0;
  const wrong={info:{digest:actualB},dispose:()=>disposed++};
  expect(await resolveReplayAvatar(a.sha256,null,async()=>wrong,()=>true)).toEqual({avatar:null,exact:false});
  expect(disposed).toBe(1);
  const correct={info:{digest:actualA},dispose:()=>disposed++};
  expect(await resolveReplayAvatar(a.sha256,null,async()=>correct,()=>true)).toEqual({avatar:correct,exact:true});
  expect(disposed).toBe(1);
});

test('a pinned catalog download checks exact bytes before the VRM parser, while custom imports stay independent',async()=>{
  const [a,b]=ORIGINAL_FIGHTERS;
  const good=readFileSync(root+'/.original-fighters-cache/'+a.fileName), wrong=readFileSync(root+'/.original-fighters-cache/'+b.fileName);
  const asBuffer=(bytes:Buffer)=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
  await expect(assertBundledAvatarDigest(asBuffer(good),a.sha256)).resolves.toBeUndefined();
  await expect(assertBundledAvatarDigest(asBuffer(wrong),a.sha256)).rejects.toThrow('identity could not be verified');
  await expect(assertBundledAvatarDigest(asBuffer(wrong))).resolves.toBeUndefined();
  await expect(assertBundledAvatarDigest(asBuffer(good),'invalid')).rejects.toThrow();
});
