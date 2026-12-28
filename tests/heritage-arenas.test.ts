import {test,expect} from 'bun:test';
import * as THREE from 'three';
import {ARENAS,ARENA_ORDER,BONUS_ARENAS,SELECTABLE_ARENAS} from '../src/constants.ts';
import {getDefaultSave,loadSave} from '../src/storage.ts';
import {buildArenaEnvironment} from '../src/arenas.ts';
import type {ProceduralTextureSet} from '../src/textures.ts';

test('bonus arenas migrate into old saves without changing the arcade route',()=>{
  const save=getDefaultSave();
  expect(ARENA_ORDER.length).toBe(4);
  expect(new Set(SELECTABLE_ARENAS).size).toBe(6);
  for(const id of BONUS_ARENAS)expect(save.unlockedArenas).toContain(id);
  const old=Object.getOwnPropertyDescriptor(globalThis,'window');
  try {
    Object.defineProperty(globalThis,'window',{configurable:true,value:{localStorage:{
      getItem:()=>JSON.stringify({...save,unlockedArenas:[ARENA_ORDER[0]],wins:2,selectedArena:BONUS_ARENAS[1]})
    }}});
    const restored=loadSave();
    expect(restored.selectedArena).toBe(BONUS_ARENAS[1]);
    expect(restored.wins).toBe(2);
    for(const id of BONUS_ARENAS)expect(restored.unlockedArenas).toContain(id);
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
