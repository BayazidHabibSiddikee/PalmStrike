import {expect,test} from 'bun:test';
import * as THREE from 'three';
import {ArenaCameraBudget,CameraFightBudget} from '../src/game/arenaCameraBudget.ts';
import {ArenaCameraClearance} from '../src/game/cameraClearance.ts';
import {buildArenaEnvironment} from '../src/arenas.ts';
import {FIGHT_ARENAS} from '../src/constants.ts';
import type {ProceduralTextureSet} from '../src/textures.ts';

test('Smooth preserves selected pixel ratio and reduces shadow work; Cinematic restores exact original budget',()=>{
 let ratio=.85;
 const renderer={getPixelRatio:()=>ratio,setPixelRatio:(v:number)=>ratio=v,shadowMap:{enabled:true,needsUpdate:false}};
 const budget=new CameraFightBudget();
 expect(budget.update(renderer,'smooth',true,16)).toBe(true);
 expect(ratio).toBe(.85);expect(renderer.shadowMap.enabled).toBe(false);
 expect(budget.update(renderer,'cinematic',true,200)).toBe(false);
 expect(ratio).toBe(.85);expect(renderer.shadowMap.enabled).toBe(true);expect(renderer.shadowMap.needsUpdate).toBe(true);
 for(let i=0;i<3;i++)expect(budget.update(renderer,'auto',true,70)).toBe(false);
 expect(budget.update(renderer,'auto',true,70)).toBe(true);
 expect(budget.update(renderer,'auto',true,16)).toBe(true); // no thrashing mid-fight
 expect(budget.update(renderer,'auto',false,16)).toBe(false);
 expect(ratio).toBe(.85);
});
test('late authored assets and texture changes preserve originals; camera occluders survive Lambert conversion',()=>{
 const root=new THREE.Group(),geo=new THREE.BoxGeometry(2,3,1);
 const mat=new THREE.MeshStandardMaterial({color:0x876543,map:new THREE.Texture(),normalMap:new THREE.Texture()});
 const mesh=new THREE.Mesh(geo,mat);mesh.position.set(0,1.5,3);root.add(mesh);
 const light=new THREE.PointLight();root.add(light);
 const budget=new ArenaCameraBudget(root);
 const collider=new ArenaCameraClearance(root);
 const from=new THREE.Vector3(0,1.6,6),targets=[{x:0,z:0}];
 expect(collider.blocked(from,targets)).toBe(true);
 budget.setActive(true);
 expect(mesh.material).toBeInstanceOf(THREE.MeshLambertMaterial);
 expect(mesh.geometry).toBe(geo);expect(light.visible).toBe(false);
 collider.invalidate();expect(collider.blocked(from,targets)).toBe(true);
 const late=new THREE.Mesh(geo,mat);late.position.x=2;
 const newMap=new THREE.Texture();
 budget.authoredUpdate(()=>{
  expect(mesh.material).toBe(mat);mat.map=newMap;root.add(late);
 });
 expect((mesh.material as unknown as THREE.MeshLambertMaterial).map).toBe(newMap);
 expect(late.material).toBe(mesh.material);
 budget.setActive(false);expect(mesh.material).toBe(mat);expect(late.material).toBe(mat);expect(light.visible).toBe(true);
 budget.setActive(true);budget.dispose();expect(mesh.material).toBe(mat);
 collider.dispose();geo.dispose();mat.dispose();newMap.dispose();
});
test('all five combat maps retain authored meshes and restore all original materials',()=>{
 const tex=new THREE.Texture(),textures=new Proxy({} as ProceduralTextureSet,{get:()=>tex});
 for(const id of FIGHT_ARENAS){
  const arena=buildArenaEnvironment(id,textures,FIGHT_ARENAS);
  const meshRecords:Array<{mesh:THREE.Mesh;material:THREE.Material|THREE.Material[];geo:THREE.BufferGeometry}>=[];
  arena.group.traverse(obj=>{if(obj instanceof THREE.Mesh)meshRecords.push({mesh:obj,material:obj.material,geo:obj.geometry});});
  const pbrSlots=meshRecords.flatMap(r=>Array.isArray(r.material)?r.material:[r.material]).filter(m=>m instanceof THREE.MeshStandardMaterial&&!m.transparent).length;
  const fullCount=arena.ambientDrifter?.count??0;
  expect(pbrSlots).toBeGreaterThan(0);
  arena.setCameraBudget(true);
  const lowSlots=meshRecords.flatMap(r=>Array.isArray(r.mesh.material)?r.mesh.material:[r.mesh.material]).filter(m=>m instanceof THREE.MeshLambertMaterial).length;
  expect(lowSlots).toBe(pbrSlots);
  for(const r of meshRecords)expect(r.mesh.geometry).toBe(r.geo);
  if(fullCount)expect(arena.ambientDrifter!.count).toBe(Math.ceil(fullCount*.35));
  const visible=(obj:THREE.Object3D)=>{for(let node:THREE.Object3D|null=obj;node;node=node.parent)if(!node.visible)return false;return true;};
  const visibleBefore=meshRecords.filter(r=>visible(r.mesh));
  const permanent=visibleBefore.filter(({mesh})=>mesh!==arena.ambientDrifter&&mesh.parent?.name!=='Obsidian procedural scree'&& !['Flame glow','Warm pools on stone','Rising sparks'].includes(mesh.name));
  // The four structural base meshes alone are not a map. Every map must
  // keep its real landmark architecture and natural horizon under pressure.
  expect(permanent.length).toBeGreaterThan(12);
  arena.setCameraBudget(true,true);
  for(const {mesh} of permanent)expect(visible(mesh)).toBeTrue();
  expect(meshRecords.filter(r=>visible(r.mesh)).length).toBeGreaterThan(12);
  for(const {mesh} of visibleBefore.filter(r=>!permanent.includes(r)))expect(visible(mesh)).toBeFalse();
  arena.update(1,.016);arena.setCameraBudget(false);
  for(const r of meshRecords)expect(r.mesh.material).toBe(r.material);
  for(const {mesh} of visibleBefore)expect(visible(mesh)).toBeTrue();
  expect(arena.ambientDrifter?.count??0).toBe(fullCount);
  console.log(id,'scenery PBR slots simplified:',lowSlots,'ambient:',fullCount,'→',Math.ceil(fullCount*.35));
  arena.dispose();
 }
 tex.dispose();
});

test('camera latency alone activates emergency graphics on Auto even at stable render cadence',()=>{
 let ratio=1.25;
 const renderer={getPixelRatio:()=>ratio,setPixelRatio:(v:number)=>ratio=v,shadowMap:{enabled:true,needsUpdate:false}};
 const budget=new CameraFightBudget();
 expect(budget.update(renderer,'auto',true,16,420)).toBe(true);
 expect(budget.emergency).toBe(true);expect(ratio).toBe(1.25);expect(renderer.shadowMap.enabled).toBe(false);
 // No oscillating graphics with intermittent fast detections.
 expect(budget.update(renderer,'auto',true,16,20)).toBe(true);expect(ratio).toBe(1.25);
 expect(budget.update(renderer,'cinematic',true,16,700)).toBe(false);
 expect(budget.emergency).toBe(false);expect(ratio).toBe(1.25);expect(renderer.shadowMap.enabled).toBe(true);
});

test('emergency camera quality preserves raster resolution and only hides tagged extra outlines',async()=>{
 const {VrmOutlineBudget}=await import('../src/game/vrmOutlineBudget.ts');
 const root=new THREE.Group(), g=new THREE.BoxGeometry(1,1,1);
 const base=new THREE.MeshStandardMaterial(),outline=new THREE.MeshStandardMaterial(),hidden=new THREE.MeshStandardMaterial();
 Object.assign(outline,{isMToonMaterial:true,isOutline:true});Object.assign(hidden,{isMToonMaterial:true,isOutline:true,visible:false});
 root.add(new THREE.Mesh(g,[base,outline]),new THREE.Mesh(g,[base,outline,hidden]));
 const b=new VrmOutlineBudget(root);b.setActive(true);
 expect(base.visible).toBeTrue();expect(outline.visible).toBeFalse();expect(hidden.visible).toBeFalse();
 b.setActive(false);expect(base.visible).toBeTrue();expect(outline.visible).toBeTrue();expect(hidden.visible).toBeFalse();
 g.dispose();base.dispose();outline.dispose();hidden.dispose();
});

test('emergency scenery omits only tagged effects, retains untagged late architecture and restores visibility',()=>{
 const root=new THREE.Group(),core=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial()),decor=core.clone(),hidden=core.clone(),effect=core.clone();
 const scree=new THREE.Group();scree.add(effect);hidden.visible=false;root.add(core,decor,hidden,scree);
 const budget=new ArenaCameraBudget(root);budget.omitInEmergency(scree,hidden);budget.setActive(true);budget.setEmergency(true);
 expect(core.visible).toBeTrue();expect(decor.visible).toBeTrue();expect(hidden.visible).toBeFalse();expect(scree.visible).toBeFalse();
 const late=new THREE.Group(),lateWall=core.clone();late.add(lateWall);budget.authoredUpdate(()=>root.add(late));expect(late.visible).toBeTrue();expect(lateWall.visible).toBeTrue();expect(lateWall.material).toBeInstanceOf(THREE.MeshLambertMaterial);
 const lateEffect=core.clone();root.add(lateEffect);budget.omitInEmergency(lateEffect);expect(lateEffect.visible).toBeFalse();
 budget.setEmergency(false);expect(decor.visible).toBeTrue();expect(hidden.visible).toBeFalse();expect(scree.visible).toBeTrue();expect(lateEffect.visible).toBeTrue();
 budget.dispose();core.geometry.dispose();(core.material as THREE.Material).dispose();
});
test('emergency avatar shading preserves skeleton geometry and texture and restores exact material',async()=>{
 const {VrmEmergencyBudget}=await import('../src/game/vrmEmergencyBudget.ts');
 const root=new THREE.Group(),geometry=new THREE.BoxGeometry(),texture=new THREE.Texture(),source=new THREE.MeshStandardMaterial({map:texture,color:0xffcccc});
 const mesh=new THREE.SkinnedMesh(geometry,source);root.add(mesh);
 const budget=new VrmEmergencyBudget(root);
 budget.setActive(true);expect(mesh.geometry).toBe(geometry);expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
 expect((mesh.material as unknown as THREE.MeshBasicMaterial).map).toBe(texture);
 budget.setActive(false);expect(mesh.material).toBe(source);budget.dispose();geometry.dispose();texture.dispose();source.dispose();
});

test('temporary emergency scenery recovers only after sustained healthy tracking',()=>{
 const renderer={getPixelRatio:()=>1,setPixelRatio:()=>{},shadowMap:{enabled:true,needsUpdate:false}};
 const budget=new CameraFightBudget();budget.update(renderer,'smooth',true,16,450);
 for(let i=0;i<300;i++)budget.update(renderer,'smooth',true,16,100);
 expect(budget.emergency).toBeTrue();
 for(let i=0;i<75;i++)budget.update(renderer,'smooth',true,16,100);
 expect(budget.emergency).toBeFalse();
 budget.update(renderer,'smooth',true,16,450);expect(budget.emergency).toBeTrue();
});

test('persistent critical tracking pressure lowers only emergency raster ratio and restores it on exit',()=>{
 let ratio=.85;const renderer={getPixelRatio:()=>ratio,setPixelRatio:(n:number)=>ratio=n,shadowMap:{enabled:true,needsUpdate:false}};
 const b=new CameraFightBudget();for(let i=0;i<30;i++)b.update(renderer,'smooth',true,50,420);
 expect(ratio).toBeCloseTo(.85*.65);b.update(renderer,'cinematic',true,50,420);expect(ratio).toBe(.85);
});
