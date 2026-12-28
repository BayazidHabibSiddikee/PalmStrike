// Export the exact runtime instance matrices and unique mesh geometry to a
// small review fixture; this is not a second implementation of the placement.
import * as THREE from 'three';
import {buildCourtyardDetail} from '../../src/game/arenaDetail.ts';
const detail=buildCourtyardDetail(5.2);
const geometries=[...new Set(detail.meshes.map(m=>m.geometry))];
const matrix=new THREE.Matrix4(),color=new THREE.Color();
const result={
  geometries:geometries.map(g=>({
    position:Array.from(g.getAttribute('position').array),
    uv:Array.from(g.getAttribute('uv').array),
    index:g.index?Array.from(g.index.array):null,
  })),
  instances:detail.meshes.flatMap(m=>Array.from({length:m.count},(_,i)=>{
    m.getMatrixAt(i,matrix);m.getColorAt(i,color);
    return {geometry:geometries.indexOf(m.geometry),matrix:matrix.toArray(),color:color.toArray()};
  })),
};
console.log(JSON.stringify(result));
detail.dispose();
