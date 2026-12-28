import {test,expect} from 'bun:test';
import * as THREE from 'three';
import {ARENAS,ARENA_ORDER,BONUS_ARENAS,FIGHT_ARENAS,SELECTABLE_ARENAS} from '../src/constants.ts';
import {getDefaultSave,loadSave} from '../src/storage.ts';
import {buildArenaEnvironment} from '../src/arenas.ts';
import type {ProceduralTextureSet} from '../src/textures.ts';

test('all five combat arenas migrate into old saves without changing the arcade route',()=>{
  const save=getDefaultSave();
  expect(ARENA_ORDER.length).toBe(4);
  expect(new Set(SELECTABLE_ARENAS).size).toBe(6);
  for(const id of FIGHT_ARENAS)expect(save.unlockedArenas).toContain(id);
  const old=Object.getOwnPropertyDescriptor(globalThis,'window');
  try {
    Object.defineProperty(globalThis,'window',{configurable:true,value:{localStorage:{
      getItem:()=>JSON.stringify({...save,unlockedArenas:[ARENA_ORDER[0]],wins:2,selectedArena:BONUS_ARENAS[1]})
    }}});
    const restored=loadSave();
    expect(restored.selectedArena).toBe(BONUS_ARENAS[1]);
    expect(restored.wins).toBe(2);
    for(const id of FIGHT_ARENAS)expect(restored.unlockedArenas).toContain(id);
  } finally {
    if(old)Object.defineProperty(globalThis,'window',old);
    else Reflect.deleteProperty(globalThis,'window');
  }
});

for(const id of BONUS_ARENAS)test(id+' builds, updates and releases all instance buffers once',async()=>{
  const texture=new THREE.Texture();
  const textures=new Proxy({} as ProceduralTextureSet,{get:()=>texture});
  const arena=buildArenaEnvironment(id,textures,SELECTABLE_ARENAS);
  const landmark=arena.group.getObjectByName(ARENAS[id].name)!;
  expect(landmark.children.length).toBeGreaterThan(3);
  expect(landmark.children.length).toBeLessThanOrEqual(8);
  expect(arena.portals.length).toBe(5);
  for(const p of arena.portals)for(const q of arena.portals)if(p!==q)
    expect(p.position.distanceTo(q.position)).toBeGreaterThan(3);
  const released:number[]=[];
  landmark.children.forEach((mesh,i)=>{
    released.push(0);
    (mesh as THREE.InstancedMesh).addEventListener('dispose',()=>released[i]++);
  });
  arena.update(1,.016);arena.update(2,.033);
  arena.dispose();arena.dispose();
  await Promise.resolve();
  expect(released.every(n=>n===1)).toBe(true);
  texture.dispose();
});

import {ArenaFinish,hasArenaFinish,shutterScale,ARENA_FINISH_PROFILES,MAX_FINISH_PIXELS} from '../src/game/arenaFinish.ts';
import {ArenaId} from '../src/types.ts';

test('cinematic shutter excludes idle hands, cuts, stalls and non-finite values',()=>{
  for(const speed of [0,.08,6,Infinity,NaN])expect(shutterScale(1/60,speed)).toBe(0);
  expect(shutterScale(.5,1)).toBe(0);
  for(const fps of [30,60,90,120]) {
    const scale=shutterScale(1/fps,2);
    expect(scale).toBeGreaterThan(0);
    expect(scale*2).toBeLessThanOrEqual(.014);
  }
});

test('all five stone arenas support profile switches, cuts and safe teardown',()=>{
  expect(SELECTABLE_ARENAS.filter(hasArenaFinish)).toEqual(FIGHT_ARENAS);
  expect(FIGHT_ARENAS.length).toBe(5);expect(hasArenaFinish(ArenaId.TRAINING_VILLAGE)).toBe(false);
  expect(new Set(FIGHT_ARENAS.map(id=>JSON.stringify(ARENA_FINISH_PROFILES[id]))).size).toBe(5);
  for(const id of SELECTABLE_ARENAS.filter(hasArenaFinish)){
    const group=new THREE.Group(),fx=new ArenaFinish(id,group);
    const camera=new THREE.PerspectiveCamera(55,1,.1,40);
    let x=0;
    const rig={root:{visible:true},getGloveWorldPosition:(_:string,out:THREE.Vector3)=>out.set(x,0,-2)};
    const render=(profile:string,xr=false)=>fx.update(1,1/60,profile as any,camera,rig as any,undefined,true,xr);
    const pass=group.children[0] as THREE.Mesh<THREE.PlaneGeometry,THREE.ShaderMaterial>;
    render('auto');expect(pass.visible).toBe(false);
    render('cinematic');expect(pass.visible).toBe(true);
    x+=.05;render('cinematic');expect(pass.material.uniforms.psHands.value[0].z).toBeGreaterThan(0);
    camera.position.set(.6,.15,.5);camera.lookAt(0,0,-2);camera.fov=65;camera.updateProjectionMatrix();
    render('cinematic');expect(pass.material.uniforms.psHands.value[0].z).toBe(0);
    expect(pass.material.uniforms.psHands.value[0].w).toBe(0);
    x+=.05;render('cinematic');expect(Math.abs(pass.material.uniforms.psHands.value[0].z)).toBeGreaterThan(0);
    fx.reset();x+=.04;render('cinematic');expect(pass.material.uniforms.psHands.value[0].z).toBe(0);
    render('cinematic',true);expect(pass.visible).toBe(false);
    render('smooth');expect(pass.visible).toBe(false);
    fx.update(1,.016,'cinematic',camera,rig as any,undefined,true,false,MAX_FINISH_PIXELS+1);expect(pass.visible).toBe(false);
    fx.dispose();fx.dispose();expect(group.children).toHaveLength(0);
  }
});
