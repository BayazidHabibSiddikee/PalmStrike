// Convert the verified CC0 Mesh2Motion human GLBs into six normalized leg
// tracks. This uses the installed Three.js decoder on data, not repo code.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
const source = process.argv[2];
if(!source)throw new Error('Usage: node scripts/bake-directional-motion.mjs /path/to/directional');
const sources = {
  back: ['walk-backwards.glb','8bda5df89c58b1cd7d8b1b25e577db53f71f6f2ae1b49049a097f9b515caf985'],
  left: ['strafe-left.glb','e71951fcfe62e967f1e514df1f33b9b5691c92868aa3857667fbccd8d83f9148'],
  right: ['strafe-right.glb','a08aeaf5f88916b7c668a68e114ac3065ebd36098af4c0dc40cd12073d573713'],
};
const bones=['thigh_l','calf_l','foot_l','thigh_r','calf_r','foot_r'];
await MeshoptDecoder.ready;
function load(name,sha){
  const buf=readFileSync(join(source,name));
  if(createHash('sha256').update(buf).digest('hex')!==sha)throw new Error(name+' hash mismatch');
  if(buf.subarray(0,4).toString()!=='glTF'||buf.readUInt32LE(4)!==2||buf.readUInt32LE(8)!==buf.length)throw Error('bad GLB');
  const n=buf.readUInt32LE(12),j=JSON.parse(buf.subarray(20,20+n).toString());
  const bin=buf.subarray(28+n);
  const views=j.bufferViews.map(v=>{
    const e=v.extensions?.EXT_meshopt_compression;
    if(e){
      if(e.buffer!==0||e.count*e.byteStride!==v.byteLength)throw Error('meshopt buffer mismatch');
      const result=new Uint8Array(v.byteLength);
      MeshoptDecoder.decodeGltfBuffer(result,e.count,e.byteStride,bin.subarray(e.byteOffset,e.byteOffset+e.byteLength),e.mode,e.filter??'NONE');
      return result;
    }
    if(v.buffer!==0)throw Error('missing buffer');
    return bin.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);
  });
  function accessor(i,width){
    const a=j.accessors[i],v=j.bufferViews[a.bufferView],b=views[a.bufferView];
    if(a.sparse)throw Error('sparse data not supported');
    const size=a.componentType===5126?4:a.componentType===5122&&a.normalized?2:0;
    if(!size)throw Error('unsupported component');
    const stride=v.byteStride??width*size, d=new DataView(b.buffer,b.byteOffset,b.byteLength);
    return Array.from({length:a.count},(_,k)=>Array.from({length:width},(_,p)=>{
      const ofs=(a.byteOffset??0)+k*stride+p*size;
      return size===4?d.getFloat32(ofs,true):Math.max(-1,d.getInt16(ofs,true)/32767);
    }));
  }
  return {j,accessor};
}
function bindRotationMap(g){
  const skin=g.j.skins[0],maps=new Map();
  for(const [i,values] of g.accessor(skin.inverseBindMatrices,16).entries()){
    const mat=new THREE.Matrix4().fromArray(values).invert();
    if(Math.abs(mat.determinant()-1)>.01)throw Error('non-rigid bind transform');
    const q=new THREE.Quaternion().setFromRotationMatrix(mat).normalize();
    maps.set(g.j.nodes[skin.joints[i]].name,q);
  }
  return maps;
}
const skeleton=load('skeleton.glb','1784d9aa20e24dee3233d97a8ac2f2e0d72cc74f0692b44fcded87d2d3e33f9c');
const rest=bindRotationMap(skeleton);
function bake(name,sha){
  const g=load(name,sha),{j,accessor}=g;
  const bind=bindRotationMap(g),parents=new Map();
  j.nodes.forEach((n,i)=>n.children?.forEach(c=>parents.set(c,i)));
  const anim=j.animations[0];
  const duration=Math.max(...anim.samplers.map(s=>j.accessors[s.input].max?.[0]??0));
  if(duration<=0||duration>3)throw Error('unexpected duration');
  const count=Math.round(duration*30);
  const tracks=bones.map(bone=>{
    const channel=anim.channels.find(c=>c.target.path==='rotation'&&j.nodes[c.target.node].name===bone);
    if(!channel)throw Error('missing '+bone);
    const samp=anim.samplers[channel.sampler];
    if(samp.interpolation!=='LINEAR')throw Error('nonlinear track');
    const parentName=j.nodes[parents.get(channel.target.node)].name;
    const parent=bind.get(parentName),child=bind.get(bone);
    if(!parent||!child||!rest.has(parentName)||!rest.has(bone))throw Error('missing bind');
    // Independently check shipped animation skin basis against the creator's
    // skeleton before trusting its local delta axes.
    if(parent.angleTo(rest.get(parentName))>.025||child.angleTo(rest.get(bone))>.025)throw Error('bind mismatch '+bone);
    const restLocal=parent.clone().invert().multiply(child);
    const times=accessor(samp.input,1).flat();
    const values=accessor(samp.output,4).map(v=>new THREE.Quaternion().fromArray(v).normalize());
    if(times.length!==values.length||times.some((t,i)=>i>0&&t<=times[i-1]))throw Error('bad rotation track');
    const canonical=values.map(q=>parent.clone().multiply(q).multiply(restLocal.clone().invert()).multiply(parent.clone().invert()).normalize());
    function sample(t){
      let hi=times.findIndex(x=>x>=t);
      if(hi<0)return canonical.at(-1).clone();
      if(hi===0)return canonical[0].clone();
      const lo=hi-1;
      return canonical[lo].clone().slerp(canonical[hi],(t-times[lo])/(times[hi]-times[lo]));
    }
    console.log(name,bone,'seam',sample(0).angleTo(sample(duration)).toFixed(3));
    return sample;
  });
  const out=[],previous=[];
  for(let f=0;f<count;f++)for(let i=0;i<bones.length;i++){
    const q=tracks[i](f*duration/count);
    if(previous[i]&&previous[i].dot(q)<0)q.set(-q.x,-q.y,-q.z,-q.w);
    previous[i]=q;
    out.push(...q.toArray().map(x=>Math.round(x*1e5)/1e5));
  }
  return {duration:Number(duration.toFixed(6)),frames:count,quaternions:out,sourceSha:sha};
}
const data=Object.fromEntries(Object.entries(sources).map(([k,[name,sha]])=>[k,bake(name,sha)]));
writeFileSync(new URL('../src/game/directionalData.ts',import.meta.url),'// Baked from verified Mesh2Motion CC0 human clips; see scripts/bake-directional-motion.mjs.\nexport const DIRECTIONAL_DATA = '+JSON.stringify(data)+';\n');
