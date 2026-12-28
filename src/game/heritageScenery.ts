import { silhouette } from './heritageProfiles.ts';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { heritageLayout, type Form, type Landmark } from './heritageLayout.ts';
import type { ProceduralTextureSet } from '../textures.ts';

// Four joined slopes with a short ridge and lifted corners.
function templeRoof() {
  const vertices:number[]=[], uv:number[]=[], indices:number[]=[];
  for (let face=0;face<4;face++) {
    const start=vertices.length/3;
    for(let j=0;j<=5;j++) for(let i=0;i<=16;i++){
      const t=j/5,u=i/8-1, x=.5-.18*t,z=.5*(1-t);
      const y=-.5+t**1.6+.31*Math.abs(u)**5*(1-t);
      const side=face<2?1:-1;
      vertices.push(side*x*(face%2?1:u),y,side*z*(face%2?-u:1));
      uv.push(i/4,t);
      const n=start+j*17+i;
      if(i && j) indices.push(n-18,n-17,n,n-18,n,n-1);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(indices);g.computeVertexNormals();
  return g;
}

function geometry(form:Form):THREE.BufferGeometry {
  if(form==='roof')return templeRoof();
  if(form==='block')return new RoundedBoxGeometry(1,1,1,1,.032);
  if(form==='beam'||form==='light')return new THREE.BoxGeometry();
  if(form==='bronze')return new THREE.CylinderGeometry(.47,.5,1,10);
  if(form==='shaft')return new THREE.CylinderGeometry(.475,.5,1,16);
  const {vertices,uv,indices}=silhouette(form==='peak');
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** The owning arena tracks all instance buffers and disposes the shared materials once. */
export function buildHeritageScenery(site:Landmark, textures:ProceduralTextureSet,
    geometries:THREE.BufferGeometry[], materials:THREE.Material[]) {
  const group=new THREE.Group();
  group.name=site==='aqueduct'?'Amber Aqueduct':'Frostbell Monastery';
  const amber=site==='aqueduct';
  const stone=new THREE.MeshStandardMaterial({color:amber?0xe9c195:0x9daebe,
    map:textures.outerTerrainMap,bumpMap:textures.outerTerrainBump,bumpScale:.025,roughness:.86});
  const rock=new THREE.MeshStandardMaterial({color:amber?0xb98b65:0x8195af,
    map:textures.outerTerrainMap,bumpMap:textures.outerTerrainBump,bumpScale:.08,roughness:.94});
  const surfaces:Record<Form,THREE.MeshStandardMaterial>={
    block:stone, shaft:stone, peak:rock,
    beam:new THREE.MeshStandardMaterial({color:0x9b4930,map:textures.woodMap,bumpMap:textures.woodBump,bumpScale:.02}),
    bronze:new THREE.MeshStandardMaterial({color:0xb78b4c,metalness:.56,roughness:.44}),
    light:new THREE.MeshStandardMaterial({color:0xffb162,emissive:0xff8834,emissiveIntensity:1.6}),
    roof:new THREE.MeshStandardMaterial({color:0x34485d,roughness:.62,side:THREE.DoubleSide,
      bumpMap:textures.darkFloorBump,bumpScale:.025}),
    pine:new THREE.MeshStandardMaterial({color:amber?0x344536:0x25443e,roughness:1,flatShading:true}),
  };
  materials.push(...new Set(Object.values(surfaces)));
  const parts=heritageLayout(site), dummy=new THREE.Object3D(), color=new THREE.Color();
  for(const form of Object.keys(surfaces) as Form[]){
    const batch=parts.filter(p=>p.form===form);
    if(!batch.length)continue;
    const geo=geometry(form);
    geometries.push(geo);
    const mesh=new THREE.InstancedMesh(geo,surfaces[form],batch.length);
    mesh.name=group.name+' / '+form;
    batch.forEach((p,i)=>{
      dummy.position.set(p.x,p.y,p.z);
      dummy.rotation.set(0,p.yaw,p.roll,'YXZ');
      dummy.scale.set(p.w,p.h,p.d);dummy.updateMatrix();
      mesh.setMatrixAt(i,dummy.matrix);
      mesh.setColorAt(i,color.setScalar(p.tint));
    });
    mesh.castShadow=form!=='peak' && form!=='pine' && form!=='light';
    mesh.receiveShadow=form!=='light';
    mesh.computeBoundingSphere();group.add(mesh);
  }
  // Borrow the existing CC0 material maps. The GLB owns the images; no GPU copies.
  function useStone(asset:THREE.Object3D) {
    asset.traverse(obj=>{
      const mesh=obj as THREE.Mesh;
      if(!mesh.isMesh)return;
      for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material]) {
        if(!(m instanceof THREE.MeshStandardMaterial)||!m.map||!m.normalMap) continue;
        const dest=m.name.includes('Poly Haven Dark Rock')?rock:m.name.includes('Poly Haven Rock Wall 09')?stone:null;
        if(!dest)continue;
        dest.map=m.map;dest.normalMap=m.normalMap;dest.roughnessMap=m.roughnessMap;
        dest.normalScale.set(.7,.7);dest.bumpMap=null;dest.needsUpdate=true;
      }
    });
  }
  return {group,useStone};
}
