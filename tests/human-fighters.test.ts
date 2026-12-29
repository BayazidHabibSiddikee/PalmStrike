import {expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {VRMLoaderPlugin,type VRM} from '@pixiv/three-vrm';
import {HUMAN_FIGHTERS} from '../src/humanFighterCatalog.ts';
import {VrmSkeletalRetargeter} from '../src/vrmRetargeter.ts';
import {GamePhase} from '../src/types.ts';
import {loadPublicHumanCast} from '../src/game/publicHumanEntry.ts';
const root=new URL('../assets/human-fighters/',import.meta.url);
const required=['hips','spine','head','leftUpperLeg','leftLowerLeg','leftFoot','rightUpperLeg','rightLowerLeg','rightFoot','leftUpperArm','leftLowerArm','leftHand','rightUpperArm','rightLowerArm','rightHand'];
function modelBytes(m:typeof HUMAN_FIGHTERS[number]){return readFileSync(new URL(m.fileName,root));}
function jsonChunk(bytes:Buffer){return JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());}
// Node has no browser image decoder; preserve actual skin, geometry and bind
// matrices but remove only texture graph for mesh-animation checks. Full bytes
// are independently pin-checked here and browser-tested with actual textures.
function geometryOnly(bytes:Buffer){
 const j=jsonChunk(bytes),bin=bytes.subarray(20+bytes.readUInt32LE(12));
 delete j.images;delete j.textures;delete j.samplers;
 for(const m of j.materials){delete m.normalTexture;delete m.pbrMetallicRoughness.baseColorTexture;}
 const raw=Buffer.from(JSON.stringify(j)), padded=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,0x20)]), header=Buffer.alloc(20);
 header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(header.length+padded.length+bin.length,8);header.writeUInt32LE(padded.length,12);header.writeUInt32LE(0x4e4f534a,16);
 const out=Buffer.concat([header,padded,bin]);return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
}

test('two distinct adult human fighters have pinned bytes, embedded textures and complete MIT notice',()=>{
 const license=readFileSync(new URL('MICROSOFT-ROCKETBOX-LICENSE.txt',root),'utf8');
 expect(license).toContain('Copyright (c) 2020 Microsoft');
 expect(createHash('sha256').update(license).digest('hex')).toBe('17474e386e0b9e1a700cc3d06b2b0882a2c376d9c6b49c7f8274409b8f8d2352');
 expect(HUMAN_FIGHTERS.reduce((s,m)=>s+m.bytes,0)).toBeLessThan(2*1024*1024);
 for(const m of HUMAN_FIGHTERS){
  const b=modelBytes(m),j=jsonChunk(b),v=j.extensions.VRMC_vrm;
  expect(createHash('sha256').update(b).digest('hex')).toBe(m.sha256);
  expect(b.length).toBe(m.bytes);expect(v.specVersion).toBe('1.0');
  expect(v.meta.authors[0]).toBe('Microsoft Rocketbox');expect(v.meta.name).toBe(m.name);
  expect(v.meta.allowRedistribution).toBe(true);expect(v.meta.allowExcessivelyViolentUsage).toBe(true);
  expect(v.meta.commercialUsage).toBe('corporation');expect(v.meta.otherLicenseUrl).toContain('Microsoft-Rocketbox/blob/0943055db6ec570bcef9f2c8b41c9e5467c808f9/LICENSE.md');
  expect(j.images.length).toBeGreaterThanOrEqual(4);expect(j.images.every((i:any)=>Number.isInteger(i.bufferView)&&!i.uri)).toBe(true);
  expect(j.buffers.every((x:any)=>!x.uri)).toBe(true);expect(j.animations??[]).toEqual([]);
  expect(j.meshes.flatMap((x:any)=>x.primitives).reduce((sum:number,p:any)=>sum+j.accessors[p.indices].count/3,0)).toBe(m.triangles);
  for(const bone of required)expect(v.humanoid.humanBones[bone]).toBeDefined();
 }
});
for(const m of HUMAN_FIGHTERS){
 test(m.name+' humanoid skin and bind positions remain stable through all existing combat poses',async()=>{
  const b=modelBytes(m),loader=new GLTFLoader();loader.register(parser=>new VRMLoaderPlugin(parser));
  const gltf=await loader.parseAsync(geometryOnly(b),'');const vrm=gltf.userData.vrm as VRM;expect(vrm).toBeDefined();
  vrm.scene.updateMatrixWorld(true); const r=new VrmSkeletalRetargeter(vrm);
  expect(r.getStats().mappedRequired).toBe(r.getStats().totalRequired);expect(r.getStats().hasFingers).toBe(true);
  const va=new THREE.Vector3(),vb=new THREE.Vector3();
  const loc=(name:any)=>r.getBoneNode(name)!.getWorldPosition(new THREE.Vector3());
  expect(loc('leftHand').x).toBeGreaterThan(loc('leftUpperArm').x+.35);
  expect(loc('rightHand').x).toBeLessThan(loc('rightUpperArm').x-.35);
  expect(Math.abs(loc('leftHand').y-loc('leftUpperArm').y)).toBeLessThan(.05);
  expect(Math.abs(loc('rightHand').y-loc('rightUpperArm').y)).toBeLessThan(.05);
  expect(loc('head').y).toBeGreaterThan(loc('hips').y+.4);
  const pairs=[['leftUpperArm','leftLowerArm'],['leftLowerArm','leftHand'],['rightUpperArm','rightLowerArm'],['rightLowerArm','rightHand'],['leftUpperLeg','leftLowerLeg'],['leftLowerLeg','leftFoot'],['rightUpperLeg','rightLowerLeg'],['rightLowerLeg','rightFoot']];
  const meshes:THREE.SkinnedMesh[]=[];vrm.scene.traverse(o=>{if((o as THREE.SkinnedMesh).isSkinnedMesh)meshes.push(o as THREE.SkinnedMesh);});
  expect(meshes.length).toBe(m.primitives);
  r.primeIdlePose(); const distance=(a:string,b:string)=>loc(a).distanceTo(loc(b));const rest=pairs.map(([a,b])=>distance(a,b));
  const samples=meshes.map(mesh=>Array.from({length:30},(_,i)=>Math.floor(i*mesh.geometry.attributes.position.count/30)));
  const starting=meshes.map((mesh,i)=>samples[i].map(v=>mesh.getVertexPosition(v,new THREE.Vector3())));let movement=0;
  for(const state of ['idle','walk','left_punch','right_punch','heavy_strike','heavy_kick','finisher','finisher_tempest','finisher_solar','finisher_seismic','block','strong_guard','parry','dodge_left','dodge_right','special','telegraph','hit','guard_break','ko','victory'] as const){
   for(let frame=0;frame<18;frame++){
    r.update(1/60,state,frame/17,state==='walk'?1:0);vrm.scene.updateMatrixWorld(true);
    for(let i=0;i<pairs.length;i++)expect(distance(...pairs[i] as [string,string])).toBeCloseTo(rest[i],3);
    for(let i=0;i<meshes.length;i++){const mesh=meshes[i];mesh.skeleton.update();for(let j=0;j<samples[i].length;j++){
     const v=mesh.getVertexPosition(samples[i][j],va);expect(v.toArray().every(Number.isFinite)).toBe(true);movement=Math.max(movement,v.distanceTo(starting[i][j]));
    }}
   }
  }
  expect(movement).toBeGreaterThan(.1);r.dispose();
 });
}

test('public match waits for both exact humans, and cancellation/failure never starts a match',async()=>{
 const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
 const camera=source.slice(source.indexOf('  private runCameraReadyAction()'),source.indexOf('  private requestCameraThen('));
 const gate=source.slice(source.indexOf('  private publicFightersReady()'),source.indexOf('  private async syncDefaultVrm('));
 const js=new Bun.Transpiler({loader:'ts'}).transformSync('class TestGame {\n'+camera+gate+'\n}');
 const Game=new Function('STATIC_BETA','GamePhase','DEFAULT_DUEL_VRM','document','loadPublicHumanCast',js+';return TestGame')(true,GamePhase,{p1:{sha256:'a'},p2:{sha256:'b'}},{hidden:false},loadPublicHumanCast);
 for(const caseName of ['success','cancel','fail']){
  let started=0, cancel=0, release:()=>void=()=>{}, a:string|undefined,b:string|undefined;
  const game:any=new Game();
  Object.assign(game,{phase:GamePhase.TITLE,cameraStatus:'active',cameraUsable:()=>true,pendingCameraAction:()=>started++,playerRig:{getVrmInfo:()=>({digest:a})},enemyRig:{getVrmInfo:()=>({digest:b})},pushHud:()=>{},syncDefaultVrm:async(slot:string)=>{if(slot==='p1'){await new Promise<void>(resolve=>release=resolve);a='a';} else if(caseName!=='fail')b='b';},cancelCamera:()=>{cancel++;game.pendingCameraAction=null;}});
  game.runCameraReadyAction();expect(started).toBe(0);expect(game.publicFighterStatus).toBe('loading');
  const pending=game.publicFighterLoad;if(caseName==='cancel')game.pendingCameraAction=null;
  release();await pending;await Promise.resolve();await Promise.resolve();
  expect(started).toBe(caseName==='success'?1:0);expect(cancel).toBe(caseName==='fail'?1:0);
  expect(game.publicFighterStatus).toBe(caseName==='fail'?'failed':undefined);
 }
});


test('public initial title defers terrain; camera-ready entry builds the random combat arena',async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  expect(source).toContain('this.loadArena(this.arenaId, false, STATIC_BETA)');
  expect(source).toMatch(/if \(!titleOnly\) \{\s*this\.arena = buildArenaEnvironment/);
  expect(source).toMatch(/this\.requestCameraThen\(\(\) => \{\s*this\.loadArena\(chooseRandomFightArena\(this\.arenaId\)\)/);
});
