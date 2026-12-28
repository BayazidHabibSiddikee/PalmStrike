// Export exact live Three.js geometry, texture alpha and transforms at a
// representative point of the crimson finisher. Blender approximates the
// runtime's additive rendering; standalone review, not gameplay footage.
import * as THREE from 'three';
import {CinematicImpactPool} from '../../src/game/cinematicImpact.ts';

const pool=new CinematicImpactPool();
const camera=new THREE.Vector3(5.8,2.8,4.8);
pool.spawn('finisher',new THREE.Vector3(0,1.2,0),'sorcery_clash',true);
pool.update(.12,camera);
const matrices=new THREE.Matrix4(),color=new THREE.Color();
const data={
  camera:camera.toArray(),
  planes:pool.group.children.filter(o=>(o as THREE.Mesh).isMesh&&o.visible&&!(o as THREE.InstancedMesh).isInstancedMesh).map(o=>{
    const mesh=o as THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>;
    mesh.updateMatrix();const img=mesh.material.map!.image;
    return {matrix:mesh.matrix.toArray(),color:mesh.material.color.toArray(),opacity:mesh.material.opacity,
      mist:mesh.material.blending===THREE.NormalBlending,
      width:img.width,height:img.height,alpha:Array.from((img.data as Uint8Array).filter((_,i)=>i%4===3))};
  }),
  sparks:Array.from({length:pool.streaks.count},(_,i)=>{
    pool.streaks.getMatrixAt(i,matrices);pool.streaks.getColorAt(i,color);
    return {matrix:matrices.toArray(),color:color.toArray()};
  }),
  droplets:Array.from({length:pool.droplets.count},(_,i)=>{
    pool.droplets.getMatrixAt(i,matrices);pool.droplets.getColorAt(i,color);return {matrix:matrices.toArray(),color:color.toArray()};
  }),
  dropletGeometry:{positions:Array.from(pool.droplets.geometry.getAttribute('position').array),
    indices:pool.droplets.geometry.index ? Array.from(pool.droplets.geometry.index.array):null},
  sparkGeometry:{positions:Array.from(pool.streaks.geometry.getAttribute('position').array),
    indices:pool.streaks.geometry.index ? Array.from(pool.streaks.geometry.index.array):null},
  light:{position:pool.light.position.toArray(),color:pool.light.color.toArray(),intensity:pool.light.intensity},
};
console.log(JSON.stringify(data));
pool.dispose();
