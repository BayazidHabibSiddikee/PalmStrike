// Export exact runtime instance meshes, UVs, materials and maps for CPU art review.
import * as THREE from 'three';
import {buildArenaLandscape,type LandscapeKind} from '../../src/game/arenaLandscape.ts';
const kind:LandscapeKind=process.argv[2]==='shrine'?'shrine':'mountain';
const art=buildArenaLandscape(kind,5);
const geo=(g:THREE.BufferGeometry)=>({position:Array.from(g.attributes.position.array),normal:Array.from(g.attributes.normal.array),
  uv:g.attributes.uv?Array.from(g.attributes.uv.array):[],color:g.attributes.color?Array.from(g.attributes.color.array):[],
  index:g.index?Array.from(g.index.array):null});
const material=(m:THREE.MeshStandardMaterial)=>({name:m.name,color:m.color.toArray(),emissive:m.emissive.toArray(),emissiveIntensity:m.emissiveIntensity,
  roughness:m.roughness,metalness:m.metalness,vertexColors:m.vertexColors,
  map:art.textures.indexOf(m.map as THREE.DataTexture),normal:art.textures.indexOf(m.normalMap as THREE.DataTexture),
  rough:art.textures.indexOf(m.roughnessMap as THREE.DataTexture),normalScale:m.normalScale.x});
const mm=new THREE.Matrix4(),c=new THREE.Color();
console.log(JSON.stringify({kind,ringRadius:5,textures:art.textures.map(t=>({width:t.image.width,height:t.image.height,
  data:Buffer.from(t.image.data).toString('base64'),srgb:t.colorSpace===THREE.SRGBColorSpace,repeat:t.repeat.toArray()})),
  floor:material(art.floor),batches:art.meshes.map(m=>({name:m.name,g:geo(m.geometry),m:material(m.material as THREE.MeshStandardMaterial),
    instances:Array.from({length:m.count},(_,i)=>{m.getMatrixAt(i,mm);m.getColorAt(i,c);return {matrix:mm.toArray(),color:c.toArray()};})}))}));
art.dispose();
