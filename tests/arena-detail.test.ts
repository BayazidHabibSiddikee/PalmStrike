import {test,expect} from 'bun:test';
import * as THREE from 'three';
import {buildCourtyardDetail,courtyardRubble,installCourtyardSurfaces,RUBBLE_COUNT,RUBBLE_SECTORS,RUBBLE_VARIANTS} from '../src/game/arenaDetail.ts';
import {configureArenaShadowFrustum,configureOptimizedShadowLight} from '../src/game/renderer.ts';

test('stable rubble placement is bounded, varied and keeps slab, portals and braziers clear',()=>{
  const p=courtyardRubble(5.2);
  expect(p).toEqual(courtyardRubble(5.2));expect(p).not.toEqual(courtyardRubble(5.2,42));
  expect(p.length).toBe(RUBBLE_COUNT);
  expect(new Set(p.map(e=>e.variant)).size).toBe(RUBBLE_VARIANTS);
  expect(new Set(p.map(e=>e.sector)).size).toBe(RUBBLE_SECTORS);
  for(const e of p){
    const radius=Math.hypot(e.x,e.z),width=Math.hypot(e.width,e.depth);
    expect(radius-width).toBeGreaterThanOrEqual(6.23);expect(radius+width).toBeLessThanOrEqual(10.4);
    for(const a of [-.78*Math.PI,-.5*Math.PI,-.22*Math.PI]){
      expect(Math.hypot(e.x-Math.cos(a)*7.8,e.z-Math.sin(a)*7.8)).toBeGreaterThanOrEqual(1.55+width-1e-8);
    }
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3;
      expect(Math.hypot(e.x-Math.cos(a)*6.1,e.z-Math.sin(a)*6.1)).toBeGreaterThanOrEqual(.8+width-1e-8);
    }
  }
});

test('Three.js instanced batches share three geometries and a material, with bounded shadow casters',()=>{
  const d=buildCourtyardDetail(5.2);
  expect(d.meshes.length).toBeLessThanOrEqual(12);
  expect(new Set(d.meshes.map(m=>m.geometry)).size).toBe(3);
  expect(d.meshes.reduce((sum,m)=>sum+m.count,0)).toBe(RUBBLE_COUNT);
  let triangles=0;
  const matrix=new THREE.Matrix4(),v=new THREE.Vector3();
  for(const m of d.meshes){
    expect(m.isInstancedMesh&&m.castShadow&&m.receiveShadow&&m.frustumCulled).toBe(true);
    expect(m.material).toBe(d.material);expect(m.boundingSphere).not.toBeNull();
    triangles+=m.count*(m.geometry.index?.count ?? m.geometry.attributes.position.count)/3;
    const positions=m.geometry.getAttribute('position');
    for(let i=0;i<m.count;i++){
      m.getMatrixAt(i,matrix);
      for(let j=0;j<positions.count;j++){
        v.fromBufferAttribute(positions,j).applyMatrix4(matrix);
        expect(Number.isFinite(v.x+v.y+v.z)).toBe(true);
        expect(Math.hypot(v.x,v.z)).toBeGreaterThan(6.21);
        expect(Math.hypot(v.x,v.z)).toBeLessThan(10.42);
        expect(v.y).toBeGreaterThanOrEqual(-.09);
        expect(v.y).toBeLessThan(.6);
        expect(m.boundingSphere!.containsPoint(v)).toBe(true);
      }
    }
  }
  expect(triangles).toBeLessThanOrEqual(12000);
  d.dispose();
});

function material(name:string){
  return new THREE.MeshStandardMaterial({name,map:new THREE.Texture(),normalMap:new THREE.Texture(),
    roughnessMap:new THREE.Texture(),roughness:.94,metalness:0});
}
test('loaded original PBR textures are shared, UVs tiled and ownership preserved',()=>{
  const rock=material('Fractured natural rock | Poly Haven Dark Rock'),stone=material('Weathered fortress stone | Poly Haven Rock Wall 09');
  const asset=new THREE.Group();asset.add(new THREE.Mesh(new THREE.BoxGeometry(),rock),new THREE.Mesh(new THREE.BoxGeometry(),stone));
  const old=new THREE.Texture();
  const d=buildCourtyardDetail(5.2,old,old);
  expect(d.material.map).toBe(old);
  expect(d.useCourtyardMaterial(new THREE.Group())).toBe(false);
  expect(d.useCourtyardMaterial(asset)).toBe(true);
  expect(d.material.map).toBe(rock.map);expect(d.material.normalMap).toBe(rock.normalMap);
  const outer=new THREE.Mesh(new THREE.CircleGeometry(68,48),new THREE.MeshStandardMaterial({map:old,bumpMap:old}));
  const rim=new THREE.Mesh(new THREE.CylinderGeometry(5.6,6.1,.22,8),new THREE.MeshStandardMaterial());
  const outerUV=outer.geometry.getAttribute('uv'); const oldX=outerUV.getX(0);
  expect(installCourtyardSurfaces(new THREE.Group(),outer,rim)).toBe(false);
  expect(outerUV.getX(0)).toBe(oldX);expect(outer.material.map).toBe(old);
  expect(installCourtyardSurfaces(asset,outer,rim)).toBe(true);
  expect(outerUV.getX(0)).toBe(oldX*48);
  expect(outer.material.map).toBe(rock.map);expect(outer.material.normalMap).toBe(rock.normalMap);
  expect(rim.material.map).toBe(stone.map);expect(rim.material.roughnessMap).toBe(stone.roughnessMap);
  expect(installCourtyardSurfaces(asset,outer,rim)).toBe(false);expect(outerUV.getX(0)).toBe(oldX*48);
  let releases=0,mats=0,geometries=0,instances=0;
  for(const t of [old,rock.map!,rock.normalMap!,stone.map!,stone.roughnessMap!])t.addEventListener('dispose',()=>releases++);
  d.material.addEventListener('dispose',()=>mats++);
  for(const g of new Set(d.meshes.map(m=>m.geometry)))g.addEventListener('dispose',()=>geometries++);
  for(const m of d.meshes)m.addEventListener('dispose',()=>instances++);
  d.dispose();d.dispose();
  expect([releases,mats,geometries,instances]).toEqual([0,1,3,d.meshes.length]);
  expect(d.useCourtyardMaterial(asset)).toBe(false);
});

test('shadow projection covers the whole courtyard near perimeter and resets on arena changes',()=>{
  const light=new THREE.DirectionalLight();light.position.set(7,13,8);
  const scene=new THREE.Scene();scene.add(light,light.target);scene.updateMatrixWorld(true);
  for(const size of [1024,2048]){
    configureOptimizedShadowLight(light,size);
    configureArenaShadowFrustum(light,true);light.shadow.updateMatrices(light);
    expect(light.shadow.mapSize.toArray()).toEqual([size,size]);
    expect(light.shadow.camera.far).toBe(45);expect(light.shadow.radius).toBe(2);
    for(let i=0;i<128;i++)for(const y of [-.1,0,1.5,3]){
      const angle=i*Math.PI/64;
      const v=new THREE.Vector3(Math.cos(angle)*10.4,y,Math.sin(angle)*10.4).project(light.shadow.camera);
      expect(Math.max(Math.abs(v.x),Math.abs(v.y),Math.abs(v.z))).toBeLessThan(.98);
    }
    configureArenaShadowFrustum(light,false);light.shadow.updateMatrices(light);
    expect(light.shadow.camera.left).toBe(-10);expect(light.shadow.camera.far).toBe(35);expect(light.shadow.radius).toBe(1.5);
  }
});
