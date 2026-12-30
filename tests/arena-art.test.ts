import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { attachDecorativeAsset, disposeDecorativeAsset, installObsidianFloor, OBSIDIAN_FLOOR_MAPS } from '../src/game/arenaArt.ts';

test('authored packaged GLB contains textured PBR geometry, outside the fight and portals', () => {
  const bytes=readFileSync(new URL('../public/models/obsidian-courtyard.glb',import.meta.url));
  expect(bytes.subarray(0,4).toString()).toBe('glTF');
  expect(bytes.readUInt32LE(4)).toBe(2);
  expect(bytes.readUInt32LE(8)).toBe(bytes.length);
  const len=bytes.readUInt32LE(12);
  const j=JSON.parse(bytes.subarray(20,20+len).toString());
  const bin=bytes.subarray(28+len);
  let tris=0, minRadius=Infinity, maxHeight=-Infinity;
  expect(j.meshes.length).toBeLessThanOrEqual(30);
  expect(j.materials.length).toBeLessThanOrEqual(8);
  expect(j.images.length).toBeGreaterThanOrEqual(5);
  // Blender baked nodes to world-space, so the actual vertices validate the
  // exterior clearance. No arbitrary node transforms can evade this test.
  for(const node of j.nodes) {
    expect(node.matrix).toBeUndefined();
    expect(node.translation ?? [0,0,0]).toEqual([0,0,0]);
    expect(node.rotation ?? [0,0,0,1]).toEqual([0,0,0,1]);
    expect(node.scale ?? [1,1,1]).toEqual([1,1,1]);
  }
  for(const mesh of j.meshes) for(const p of mesh.primitives){
    expect(p.mode??4).toBe(4);
    tris+=j.accessors[p.indices].count/3;
    const a=j.accessors[p.attributes.POSITION],v=j.bufferViews[a.bufferView];
    expect(a.componentType).toBe(5126);expect(a.type).toBe('VEC3');
    const offset=(v.byteOffset??0)+(a.byteOffset??0),stride=v.byteStride??12;
    for(let i=0;i<a.count;i++){
      const o=offset+i*stride,x=bin.readFloatLE(o),y=bin.readFloatLE(o+4),z=bin.readFloatLE(o+8);
      if(!Number.isFinite(x+y+z))throw Error('Non-finite geometry');
      minRadius=Math.min(minRadius,Math.hypot(x,z));maxHeight=Math.max(maxHeight,y);
    }
  }
  expect(tris).toBeGreaterThanOrEqual(20_000);expect(tris).toBeLessThanOrEqual(35_000);
  expect(minRadius).toBeGreaterThan(9.5);
  expect(maxHeight).toBeGreaterThan(5);
  expect(bytes.length).toBeLessThan(4*1024*1024);
  const textured=j.materials.filter((m:any)=>m.pbrMetallicRoughness?.baseColorTexture && m.normalTexture);
  expect(textured.length).toBeGreaterThanOrEqual(2);
  expect(j.materials.some((m:any)=>m.pbrMetallicRoughness?.metallicRoughnessTexture)).toBe(true);
  console.log('Courtyard asset:',tris,'triangles; minimum radius',minRadius.toFixed(2),'height',maxHeight.toFixed(2),'bytes',bytes.length);
});
test('local floor assets are present and bounded',()=>{
 for(const path of OBSIDIAN_FLOOR_MAPS){
  const bytes=readFileSync(new URL('../public'+path,import.meta.url));
  expect(bytes[0]).toBe(255);expect(bytes[1]).toBe(216);
  expect(bytes.length).toBeLessThan(400*1024);
 }
});
test('scene replacement is atomic; error retains fallback',async()=>{
 const parent=new THREE.Group(),fallback=new THREE.Group();parent.add(fallback);
 const assets:THREE.Object3D[]=[];
 expect(await attachDecorativeAsset(async()=>{throw Error('unavailable')},parent,fallback,()=>false,a=>assets.push(a))).toBe(false);
 expect(parent.children).toEqual([fallback]);expect(assets).toEqual([]);
 const model=new THREE.Group();const mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());model.add(mesh);
 expect(await attachDecorativeAsset(async()=>model,parent,fallback,()=>false,a=>{
   expect(parent.children).toEqual([model]); // budget sees attached geometry
   assets.push(a);
 })).toBe(true);
 expect(parent.children).toEqual([model]);expect(assets).toEqual([model]);expect(mesh.castShadow&&mesh.receiveShadow&&mesh.frustumCulled).toBe(true);
});
test('late model is disposed exactly once after arena exit',async()=>{
 const root=new THREE.Group(),fallback=new THREE.Group();root.add(fallback);
 const tex=new THREE.Texture();const mat=new THREE.MeshStandardMaterial({map:tex});
 const geo=new THREE.BoxGeometry(),asset=new THREE.Group();
 asset.add(new THREE.Mesh(geo,mat),new THREE.Mesh(geo,mat));
 let dGeo=0,dMat=0,dTex=0;
 geo.addEventListener('dispose',()=>dGeo++);mat.addEventListener('dispose',()=>dMat++);tex.addEventListener('dispose',()=>dTex++);
 let disposed=false,resolve!:(m:THREE.Group)=>void;
 const p=attachDecorativeAsset(()=>new Promise(r=>resolve=r),root,fallback,()=>disposed,()=>{throw Error('stale attach')});
 disposed=true;resolve(asset);
 expect(await p).toBe(false);expect(root.children).toEqual([fallback]);
 expect([dGeo,dMat,dTex]).toEqual([1,1,1]);
});
test('floor success binds three maps together and keeps authored sampling bounded',async()=>{
 const map=new THREE.Texture(),normal=new THREE.Texture(),rough=new THREE.Texture();
 const old=new THREE.Texture(),mat=new THREE.MeshStandardMaterial({map:old,bumpMap:old});
 const maps=[map,normal,rough];let owned:THREE.Texture[]=[];
 const ok=await installObsidianFloor(async url=>maps[OBSIDIAN_FLOOR_MAPS.indexOf(url as any)],mat,()=>false,a=>{owned=a},16);
 expect(ok).toBe(true);expect(mat.map).toBe(map);expect(mat.normalMap).toBe(normal);expect(mat.roughnessMap).toBe(rough);
 expect(mat.bumpMap).toBeNull();expect(owned).toEqual(maps);
 expect(map.colorSpace).toBe(THREE.SRGBColorSpace);expect(normal.colorSpace).toBe(THREE.NoColorSpace);
 expect(rough.anisotropy).toBe(8);expect(rough.repeat.toArray()).toEqual([5,5]);
});
test('floor partial failure or disposal retains previous material, releases acquired maps',async()=>{
 for(const stale of [false,true]){
  const previous=new THREE.Texture(),mat=new THREE.MeshStandardMaterial({map:previous});
  const released:number[]=[];
  const ok=await installObsidianFloor(async url=>{
    const i=OBSIDIAN_FLOOR_MAPS.indexOf(url as any);
    if(i===2&&!stale)throw Error('missing roughness');
    const tex=new THREE.Texture();tex.addEventListener('dispose',()=>released.push(i));return tex;
  },mat,()=>stale,()=>{throw Error('must not own partial or stale maps')});
  expect(ok).toBe(false);expect(mat.map).toBe(previous);
  expect(released.sort()).toEqual(stale?[0,1,2]:[0,1]);
 }
});

import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { ArenaSkyLifecycle, OBSIDIAN_SKY } from '../src/game/arenaArt.ts';
test('real local HDR panorama decodes as a bounded equirectangular image',()=>{
 const raw=readFileSync(new URL('../public'+OBSIDIAN_SKY,import.meta.url));
 const data=new HDRLoader().parse(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
 expect(data.width).toBe(1024);expect(data.height).toBe(512);
 expect(raw.length).toBeLessThan(1.5*1024*1024);
});
test('sky install swaps actual scene background/reflections and restores after exit',async()=>{
 const scene=new THREE.Scene(),sky=new THREE.Object3D();
 const fallback=new THREE.Color('red'),studio=new THREE.Texture();
 scene.background=fallback;scene.environment=studio;
 const texture=new THREE.Texture(),rt=new THREE.WebGLRenderTarget(16,16);
 let t=0,r=0;texture.addEventListener('dispose',()=>t++);rt.addEventListener('dispose',()=>r++);
 const life=new ArenaSkyLifecycle(scene);
 expect(await life.install(async()=>texture,()=>rt,sky)).toBe(true);
 expect(scene.background).toBe(texture);expect(scene.environment).toBe(rt.texture);expect(sky.visible).toBe(false);
 life.clear();expect(scene.background).toBe(fallback);expect(scene.environment).toBe(studio);
 expect(sky.visible).toBe(true);expect([t,r]).toEqual([1,1]);
});
test('failed and late panorama results never replace the current arena',async()=>{
 const scene=new THREE.Scene(),sky=new THREE.Object3D(),fallback=new THREE.Color('red');
 scene.background=fallback;const life=new ArenaSkyLifecycle(scene);
 let resolve!:(t:THREE.Texture)=>void;
 const late=new THREE.Texture();let disposed=0;late.addEventListener('dispose',()=>disposed++);
 const pending=life.install(()=>new Promise(r=>resolve=r),()=>{throw Error('must not create late reflection')},sky);
 life.clear();resolve(late);
 expect(await pending).toBe(false);expect(scene.background).toBe(fallback);expect(disposed).toBe(1);
 const t=new THREE.Texture();t.addEventListener('dispose',()=>disposed++);
 expect(await life.install(async()=>t,()=>{throw Error('GPU unsupported')},sky)).toBe(false);
 expect(scene.background).toBe(fallback);expect(sky.visible).toBe(true);expect(disposed).toBe(2);
});
