import {test,expect} from 'bun:test';
import * as THREE from 'three';
import {readFileSync} from 'node:fs';
import { BROADCAST_FIGHT_VIEWPOINTS } from '../src/game/fightViewpoint.ts';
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
    for(const view of BROADCAST_FIGHT_VIEWPOINTS)for(const aspect of [9/20,16/9])for(let i=0;i<24;i++)for(const offset of [.5,Math.PI]){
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

import {ArenaCameraClearance} from '../src/game/cameraClearance.ts';

test('finite BVH queries honor geometry, instances, transforms, hidden props and async rebuild ownership',()=>{
 const root=new THREE.Group();
 const mat=new THREE.MeshStandardMaterial(),geo=new THREE.BoxGeometry(.8,3,.4);
 const inst=new THREE.InstancedMesh(geo,mat,2),transform=new THREE.Matrix4();
 inst.setMatrixAt(0,transform.makeTranslation(0,1.5,3));
 inst.setMatrixAt(1,transform.makeTranslation(50,1.5,3));
 root.add(inst);
 const hidden=new THREE.Mesh(geo,mat);hidden.position.set(2,1.5,3);hidden.visible=false;root.add(hidden);
 const excluded=new THREE.Group();const gate=new THREE.Mesh(geo,mat);gate.position.set(4,1.5,3);excluded.add(gate);root.add(excluded);
 const collider=new ArenaCameraClearance(root,new Set([excluded]));
 const targets=[{x:0,z:0}];
 expect(collider.blocked(new THREE.Vector3(0,1.6,6),targets)).toBe(true);
 expect(collider.blocked(new THREE.Vector3(0,1.6,2),targets)).toBe(false);
 expect(collider.blocked(new THREE.Vector3(2,1.5,6),[{x:2,z:0}])).toBe(false);
 expect(collider.blocked(new THREE.Vector3(4,1.5,6),[{x:4,z:0}])).toBe(false);
 expect(collider.stats.instances).toBe(2);
 expect(collider.stats.uniqueTriangles).toBe(12);
 const normalIndex=Array.from(geo.index!.array);
 root.remove(inst);
 collider.invalidate();
 expect(collider.blocked(new THREE.Vector3(0,1.6,6),targets)).toBe(false);
 const late=new THREE.Mesh(geo,mat);late.position.set(0,1.5,3);root.add(late);
 collider.invalidate();
 expect(collider.blocked(new THREE.Vector3(0,1.6,6),targets)).toBe(true);
 expect(Array.from(geo.index!.array)).toEqual(normalIndex);
 collider.dispose();collider.dispose();
 expect(collider.blocked(new THREE.Vector3(0,1.6,6),targets)).toBe(false);
 expect(collider.stats.instances).toBe(0);
 inst.dispose();geo.dispose();mat.dispose();
});

test('live recovery clears real sampled sightlines while fighters move, views cycle and viewport rotates',()=>{
 const tex=new THREE.Texture(),textures=new Proxy({} as ProceduralTextureSet,{get:()=>tex});
 const courtyard=courtyardGeometry(),ray=new THREE.Raycaster(),target=new THREE.Vector3(),dir=new THREE.Vector3();
 const effects={zoom:5,shake:.45,smooth:false,reduced:false};
 let blockedBefore=0,guardedChecks=0,maxQueries=0;
 try{
  for(const id of FIGHT_ARENAS){
    const oldRandom=Math.random;let seed=42;let a:ReturnType<typeof buildArenaEnvironment>;
    try{Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
      a=buildArenaEnvironment(id,textures,FIGHT_ARENAS);
    }finally{Math.random=oldRandom;}
    try{
      for(const p of a.portals)p.ringMesh.parent!.visible=false;
      if(id===ArenaId.DARK_ARENA){a.group.add(courtyard.group);a.cameraClearance.invalidate();}
      a.group.updateMatrixWorld(true);
      const meshes:THREE.Object3D[]=[];
      a.group.traverseVisible(o=>{if(o instanceof THREE.Mesh&&o!==a.skyMesh&&o!==a.ambientDrifter&&o.material instanceof THREE.MeshStandardMaterial&&!o.material.transparent)meshes.push(o)});
      const radius=ARENAS[id].ringRadius-.55;
      for(const aspect of [9/20,16/9]){
        const before=new THREE.PerspectiveCamera(90,aspect,.1,100),after=before.clone();
        const oldRig=new FightCamera(),rig=new FightCamera();
        for(let i=0;i<180;i++){
          const angle=i*Math.PI/90,offset=i<120?.5:Math.PI;
          const count=i<60?8:2;
          const points=Array.from({length:count},(_,k)=>({
            x:radius*Math.sin(angle+k*(count===8?Math.PI/4:offset)),
            z:radius*Math.cos(angle+k*(count===8?Math.PI/4:offset))
          }));
          const view=BROADCAST_FIGHT_VIEWPOINTS[Math.floor(i/30)%4].id;
          if(i===90){before.aspect=after.aspect=aspect===16/9?9/20:16/9;before.updateProjectionMatrix();after.updateProjectionMatrix();}
          oldRig.frame(before,points,1/60,90,effects,'combat',view);
          const q=a.cameraClearance.stats.queries;
          rig.frame(after,points,1/60,90,effects,'combat',view,a.cameraClearance);
          maxQueries=Math.max(maxQueries,a.cameraClearance.stats.queries-q);
          for(const p of points)for(const y of [.4,1.25,1.7]){
            const projected=new THREE.Vector3(p.x,y,p.z).project(after);
            expect(Math.abs(projected.x)).toBeLessThan(.96);expect(Math.abs(projected.y)).toBeLessThan(.96);
            if(i%3!==0)continue;
            target.set(p.x,y,p.z);
            const isBlocked=(camera:THREE.PerspectiveCamera)=>{
              dir.subVectors(target,camera.position);ray.set(camera.position,dir.clone().normalize());ray.near=.0;ray.far=dir.length()-.04;
              return ray.intersectObjects(meshes,false).length>0;
            };
            if(isBlocked(before))blockedBefore++;
            if(isBlocked(after))throw new Error(`Blocked after recovery: ${id} ${aspect} ${i} ${view} ${y}`);
            guardedChecks++;
          }
        }
      }
      expect(a.cameraClearance.stats.limited).toBe(false);
      expect(a.cameraClearance.stats.instances).toBeGreaterThan(0);
      expect(a.cameraClearance.stats.instances).toBeLessThanOrEqual(4096);
      expect(a.cameraClearance.stats.uniqueTriangles).toBeLessThanOrEqual(160000);
    }finally{courtyard.group.removeFromParent();a.dispose();}
  }
 }finally{courtyard.dispose();tex.dispose();}
 console.log({blockedBefore,guardedChecks,maxQueries});
 // The live trace must exercise a real failure in the unguarded camera.
 expect(blockedBefore).toBeGreaterThan(0);
 expect(guardedChecks).toBe(7200);
 expect(maxQueries).toBeLessThanOrEqual(9);
}, 30000);

test('a newly loaded opaque prop that really blocks a wide camera triggers finite recovery, then releases smoothly',()=>{
 const root=new THREE.Group(),geo=new THREE.BoxGeometry(1.8,4.0,1.8),mat=new THREE.MeshStandardMaterial();
 const effects={zoom:0,shake:0,smooth:false,reduced:false};
 const points=[{x:2.7,z:2.9},{x:3.3,z:2.5}];
 const baseline=new THREE.PerspectiveCamera(90,16/9,.1,100),camera=baseline.clone();
 const oldRig=new FightCamera(),rig=new FightCamera();
 const field=new ArenaCameraClearance(root);
 try{
   oldRig.frame(baseline,points,1/60,90,effects,'combat','wide');
   rig.frame(camera,points,1/60,90,effects,'combat','wide',field);
   const original=camera.position.clone();
   expect(original.distanceTo(baseline.position)).toBeLessThan(.001);
   // Simulate a late asset at the exterior between the original lens and ring.
   const prop=new THREE.Mesh(geo,mat);
   prop.position.set(points[0].x*.4+original.x*.6,2,points[0].z*.4+original.z*.6);
   root.add(prop);root.updateMatrixWorld(true);field.invalidate();
   expect(field.blocked(original,points)).toBe(true);
   rig.frame(camera,points,1/60,90,effects,'combat','wide',field);
   expect(field.blocked(camera.position,points)).toBe(false);
   const pitch=(p:THREE.Vector3)=>Math.atan2(p.y-1.2,Math.hypot(p.x-3,p.z-2.7));
   expect(pitch(camera.position)).toBeGreaterThan(pitch(original)+.1);
   for(const p of points){
     const point=new THREE.Vector3(p.x,1.25,p.z).project(camera);
     expect(Math.abs(point.x)).toBeLessThan(.96);expect(Math.abs(point.y)).toBeLessThan(.96);
   }
   for(let i=0;i<30;i++){
     rig.frame(camera,points,1/60,90,{...effects,shake:.45},'combat','wide',field);
     expect(field.blocked(camera.position,points)).toBe(false);
   }
   root.remove(prop);field.invalidate();
   const raised=camera.position.clone();
   rig.frame(camera,points,1/60,90,effects,'combat','wide',field);
   expect(camera.position.distanceTo(raised)).toBeLessThan(.5);
   for(let i=0;i<360;i++)rig.frame(camera,points,1/60,90,effects,'combat','wide',field);
   expect(camera.position.distanceTo(original)).toBeLessThan(.03);
 }finally{field.dispose();geo.dispose();mat.dispose();}
});
