// Review fixture generated from the actual runtime geometry, pixel maps,
// instance transforms and lights. It is not an alternative game renderer.
import * as THREE from 'three';
import { ArenaFirelight } from '../../src/game/arenaFirelight.ts';

const fire=new ArenaFirelight(5.2);
fire.setOuterLoaded(true);fire.update(.73);
const matrix=new THREE.Matrix4();
const batches=fire.group.children.filter((x):x is THREE.InstancedMesh=>!!(x as THREE.InstancedMesh).isInstancedMesh).map(m=>{
  const geo=m.geometry,mat=m.material as THREE.MeshStandardMaterial|THREE.MeshBasicMaterial;
  const standard=mat instanceof THREE.MeshStandardMaterial;
  const image=mat.map?.image;
  return {name:m.name,
    positions:Array.from(geo.getAttribute('position').array),
    uv:geo.hasAttribute('uv')?Array.from(geo.getAttribute('uv').array):null,
    indices:geo.index?Array.from(geo.index.array):null,
    instances:Array.from({length:m.count},(_,i)=>{m.getMatrixAt(i,matrix);return matrix.toArray();}),
    material:{color:mat.color.toArray(),opacity:mat.opacity,
      roughness:standard?mat.roughness:1,metalness:standard?mat.metalness:0,
      emissive:standard?mat.emissive.toArray():[0,0,0],emissiveIntensity:standard?mat.emissiveIntensity:0,
      basic:!standard,texture:image?{width:image.width,height:image.height,rgba:Array.from(image.data as Uint8Array)}:null},
  };
});
console.log(JSON.stringify({batches,lights:fire.lights.map(l=>({position:l.position.toArray(),color:l.color.toArray(),intensity:l.intensity}))}));
fire.dispose();
