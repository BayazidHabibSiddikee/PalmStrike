import {test,expect} from 'bun:test';
import * as THREE from 'three';
import {readFileSync} from 'node:fs';
import { FIGHT_VIEWPOINTS } from '../src/game/fightViewpoint.ts';
import {FightCamera} from '../src/game/fightCamera.ts';
import {buildArenaEnvironment} from '../src/arenas.ts';
import {ARENAS,FIGHT_ARENAS} from '../src/constants.ts';
import {ArenaId} from '../src/types.ts';
import type {ProceduralTextureSet} from '../src/textures.ts';

// Load actual authored exterior positions and indices without browser texture
// decoding. The asset suite separately checks the baked identity transforms.
function courtyardGeometry(){
  const raw=readFileSync(new URL('../public/models/obsidian-courtyard.glb',import.meta.url));
  const length=raw.readUInt32LE(12),json=JSON.parse(raw.subarray(20,20+length).toString()),bin=raw.subarray(28+length);
  const group=new THREE.Group(),material=new THREE.MeshStandardMaterial({side:THREE.DoubleSide});
  for(const mesh of json.meshes)for(const primitive of mesh.primitives){
    const a=json.accessors[primitive.attributes.POSITION],v=json.bufferViews[a.bufferView];
    const positions=new Float32Array(a.count*3),start=(v.byteOffset??0)+(a.byteOffset??0);
    for(let i=0;i<a.count;i++)for(let j=0;j<3;j++)positions[i*3+j]=bin.readFloatLE(start+i*(v.byteStride??12)+j*4);
    const b=json.accessors[primitive.indices],w=json.bufferViews[b.bufferView],offset=(w.byteOffset??0)+(b.byteOffset??0);
    const indices=new Uint32Array(b.count);
    for(let j=0;j<b.count;j++)indices[j]=b.componentType===5125?bin.readUInt32LE(offset+j*4):b.componentType===5123?bin.readUInt16LE(offset+j*2):bin.readUInt8(offset+j);
    const g=new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(positions,3)).setIndex(new THREE.BufferAttribute(indices,1));
    group.add(new THREE.Mesh(g,material));
  }
  group.updateMatrixWorld(true);
  return {group,dispose:()=>{group.traverse(m=>{if(m instanceof THREE.Mesh)m.geometry.dispose();});material.dispose();}};
}

test('five actual map builders and authored courtyard have clear sampled fighter sightlines',()=>{
 const tex=new THREE.Texture(),textures=new Proxy({} as ProceduralTextureSet,{get:()=>tex});
 const courtyard=courtyardGeometry(),ray=new THREE.Raycaster(),target=new THREE.Vector3(),dir=new THREE.Vector3();
 const effects={zoom:0,shake:0,smooth:false,reduced:false};
 let checks=0;
 try{
  for(const id of FIGHT_ARENAS){
   // Stable fallback monolith placement for reproducibility.
   const random=Math.random;let seed=42;let a:ReturnType<typeof buildArenaEnvironment>;
   try{Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
     a=buildArenaEnvironment(id,textures,FIGHT_ARENAS);
   }finally{Math.random=random;}
   try{
    for(const p of a.portals)p.ringMesh.parent!.visible=false;
    a.group.updateMatrixWorld(true);
    const meshes:THREE.Object3D[]=[];
    a.group.traverseVisible(o=>{if(o instanceof THREE.Mesh&&o!==a.skyMesh&&o!==a.ambientDrifter&&o.material instanceof THREE.MeshStandardMaterial&&!o.material.transparent)meshes.push(o)});
    if(id===ArenaId.DARK_ARENA)meshes.push(...courtyard.group.children);
    const radius=ARENAS[id].ringRadius-.55;
    for(const view of FIGHT_VIEWPOINTS)for(const aspect of [9/20,16/9])for(let i=0;i<24;i++)for(const offset of [.5,Math.PI]){
     const t=i*Math.PI/12,points=[{x:radius*Math.sin(t),z:radius*Math.cos(t)},{x:radius*Math.sin(t+offset),z:radius*Math.cos(t+offset)}];
     const camera=new THREE.PerspectiveCamera(90,aspect,.1,100),rig=new FightCamera();
     rig.frame(camera,points,1/60,90,effects,'combat',view.id);
     for(const p of points)for(const y of [.4,1.25,1.7]){
      target.set(p.x,y,p.z);dir.subVectors(target,camera.position);
      ray.set(camera.position,dir.clone().normalize());ray.near=.05;ray.far=dir.length()-.05;
      const hits=ray.intersectObjects(meshes,false);
      if(hits.length)throw new Error(`Obstructed ${id} ${view.id} at aspect ${aspect}, angle ${i}, offset ${offset}, height ${y}: ${hits[0].object.name}`);
      checks++;
     }
    }
   }finally{a.dispose();}
  }
 }finally{courtyard.dispose();tex.dispose();}
 expect(checks).toBe(11520);
}, 30000);
