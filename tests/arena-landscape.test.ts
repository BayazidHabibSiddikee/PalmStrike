import {test,expect} from 'bun:test';
import * as THREE from 'three';
import {createHash} from 'node:crypto';
import {buildArenaLandscape,landscapePbrPixels,LANDSCAPE_MAX_BATCHES,LANDSCAPE_MAX_TRIANGLES,LANDSCAPE_TEXTURE_SIZE,landscapeRidge} from '../src/game/arenaLandscape.ts';

test('two original terrain palettes have finite normalized PBR maps and deterministic tiled stone',()=>{
  const a=landscapePbrPixels('mountain'),b=landscapePbrPixels('shrine');
  const hash=(x:Uint8Array)=>createHash('sha256').update(x).digest('hex');
  expect(Object.values(a).map(hash)).toEqual(Object.values(landscapePbrPixels('mountain')).map(hash));
  expect(hash(a.color)).not.toBe(hash(b.color));expect(hash(a.normal)).not.toBe(hash(b.normal));expect(hash(a.rough)).not.toBe(hash(b.rough));
  const rock=landscapePbrPixels('mountain',LANDSCAPE_TEXTURE_SIZE,'rock');expect(hash(rock.color)).not.toBe(hash(a.color));
  for(const maps of [a,b,rock]){
    for(const t of Object.values(maps))expect(t.length).toBe(LANDSCAPE_TEXTURE_SIZE**2*4);
    for(let i=0;i<maps.normal.length;i+=4){
      const n=new THREE.Vector3(maps.normal[i]/127.5-1,maps.normal[i+1]/127.5-1,maps.normal[i+2]/127.5-1);
      expect(n.length()).toBeGreaterThan(.98);expect(n.length()).toBeLessThan(1.02);
      expect(n.z).toBeGreaterThan(0);
    }
  }
  expect(()=>landscapePbrPixels('mountain',1024)).toThrow();
});

test('both actual scenery batches are deterministic, bounded and leave the fighting floor clear',()=>{
  for(const kind of ['mountain','shrine'] as const){
    const a=buildArenaLandscape(kind,5),b=buildArenaLandscape(kind,5);
    expect(a.meshes.length).toBeLessThanOrEqual(LANDSCAPE_MAX_BATCHES);expect(a.meshes.length).toBeGreaterThan(8);
    expect(a.meshes.map(m=>[m.name,m.count,Array.from(m.instanceMatrix.array)])).toEqual(b.meshes.map(m=>[m.name,m.count,Array.from(m.instanceMatrix.array)]));
    const matrix=new THREE.Matrix4(),point=new THREE.Vector3();
    let triangles=0;
    for(const mesh of a.meshes){
      expect(mesh.isInstancedMesh&&mesh.frustumCulled).toBe(true);expect(mesh.boundingSphere).not.toBeNull();
      expect(Array.from(mesh.geometry.attributes.normal.array).every(Number.isFinite)).toBe(true);
      const pos=mesh.geometry.attributes.position;
      triangles+=mesh.count*(mesh.geometry.index?.count??pos.count)/3;
      for(let i=0;i<mesh.count;i++){
        mesh.getMatrixAt(i,matrix);
        for(let j=0;j<pos.count;j++){
          point.fromBufferAttribute(pos,j).applyMatrix4(matrix);
          expect(Number.isFinite(point.x+point.y+point.z)).toBe(true);
          expect(Math.hypot(point.x,point.z)).toBeGreaterThan(5.01);
          if(point.y>.06)for(const angle of PORTAL_ANGLES)expect(Math.hypot(point.x-Math.cos(angle)*7.6,point.z-Math.sin(angle)*7.6)).toBeGreaterThan(1.1);
          expect(mesh.boundingSphere!.containsPoint(point)).toBe(true);
        }
      }
    }
    expect(triangles).toBeLessThanOrEqual(LANDSCAPE_MAX_TRIANGLES);
    expect(a.floor.map).toBe(a.textures[0]);expect(a.floor.normalMap).toBe(a.textures[1]);expect(a.floor.roughnessMap).toBe(a.textures[2]);
    expect(a.textures[0].colorSpace).toBe(THREE.SRGBColorSpace);expect(a.textures[1].colorSpace).toBe(THREE.NoColorSpace);
    expect(a.meshes.filter(m=>m.castShadow).length).toBeLessThan(a.meshes.length);
    let released=0;for(const t of a.textures)t.addEventListener('dispose',()=>released++);
    a.dispose();a.dispose();expect(released).toBe(6);b.dispose();
  }
});
test('ridge forms have irregular levels and stable triangle counts',()=>{
  const forms=[0,1,2].map(landscapeRidge);
  expect(new Set(forms.map(g=>JSON.stringify(Array.from(g.attributes.position.array)))).size).toBe(3);
  for(const g of forms){expect(g.attributes.position.count).toBe(97);expect(g.index!.count).toBe(528);g.dispose();}
});

import {buildArenaEnvironment} from '../src/arenas.ts';
import type {ProceduralTextureSet} from '../src/textures.ts';
import {ArenaId} from '../src/types.ts';
import {PORTAL_ANGLES} from '../src/constants.ts';
test('the actual game arena builder uses the new floor and keeps portal ownership and disposal intact',()=>{
  const t=new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1);
  const textures={outerTerrainMap:t,outerTerrainBump:t,villageFloorMap:t,villageFloorBump:t,dojoFloorMap:t,
    dojoFloorBump:t,darkFloorMap:t,darkFloorBump:t,woodMap:t,woodBump:t} as unknown as ProceduralTextureSet;
  let sharedDisposed=0;t.addEventListener('dispose',()=>sharedDisposed++);
  for(const id of [ArenaId.MOUNTAIN_DOJO,ArenaId.SKY_SHRINE]){
    const a=buildArenaEnvironment(id,textures,Object.values(ArenaId));
    const kind=id===ArenaId.MOUNTAIN_DOJO?'Sakura Ridge art':'Jade Cloud Terrace art';
    const landscape=a.group.getObjectByName(kind)!;expect(landscape).toBeTruthy();
    const floor=a.group.children.find(o=>(o as THREE.Mesh).geometry?.type==='CircleGeometry'&&(o as THREE.Mesh).material instanceof THREE.MeshStandardMaterial&&
      ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).name.includes('pav')) as THREE.Mesh<THREE.CircleGeometry,THREE.MeshStandardMaterial>;
    expect(floor).toBeTruthy();expect(floor.material.normalMap).toBeTruthy();
    expect(a.portals.length).toBe(5);for(const p of a.portals)expect(p.position.length()).toBeCloseTo(7.6);
    a.update(1,1/60);
    let disposed=0;const meshes=landscape.children as THREE.InstancedMesh[];
    for(const m of meshes)m.addEventListener('dispose',()=>disposed++);
    a.dispose();a.dispose();expect(disposed).toBe(meshes.length);expect(sharedDisposed).toBe(0);
  }
  t.dispose();
});
