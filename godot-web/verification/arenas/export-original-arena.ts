import * as THREE from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {buildArenaEnvironment} from './arenas.ts';
import {createProceduralTextures} from './textures.ts';
import {FIGHT_ARENAS, ARENAS} from './constants.ts';
function seeded(seed:number){return()=>{seed=Math.imul(1664525,seed)+1013904223|0;return (seed>>>0)/4294967296}}
const normalCache=new Map<string,THREE.Texture>();
const canvasCache=new Map<string,THREE.Texture>();
function canvasTexture(tex:THREE.Texture){
 if(!(tex as THREE.DataTexture).isDataTexture)return tex;
 if(canvasCache.has(tex.uuid))return canvasCache.get(tex.uuid)!;
 const img=tex.image as any,canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
 const ctx=canvas.getContext('2d')!;
 if(img.data.length!==img.width*img.height*4)throw Error('Unsupported data texture format');
 ctx.putImageData(new ImageData(new Uint8ClampedArray(img.data),img.width,img.height),0,0);
 const t=new THREE.CanvasTexture(canvas);
 t.colorSpace=tex.colorSpace;t.wrapS=tex.wrapS;t.wrapT=tex.wrapT;t.repeat.copy(tex.repeat);t.offset.copy(tex.offset);t.rotation=tex.rotation;t.flipY=tex.flipY;t.magFilter=tex.magFilter;t.minFilter=tex.minFilter;
 canvasCache.set(tex.uuid,t);return t;
}
function bumpToNormal(tex:THREE.Texture,scale:number):THREE.Texture|null{
 const key=tex.uuid+':'+scale;if(normalCache.has(key))return normalCache.get(key)!;
 const image=tex.image as any;if(!image?.width||!image?.height)return null;
 const w=image.width,h=image.height,canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d')!;let pixels:Uint8ClampedArray;
 if(image.data){pixels=new Uint8ClampedArray(image.data)}else{ctx.drawImage(image,0,0);pixels=ctx.getImageData(0,0,w,h).data}
 if(pixels.length!==w*h*4)return null;
 const data=ctx.createImageData(w,h),at=(x:number,y:number)=>pixels[(((y+h)%h)*w+(x+w)%w)*4]/255;
 const strength=Math.min(8,Math.max(0.5,scale*80));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const dx=(at(x+1,y)-at(x-1,y))*strength,dy=(at(x,y+1)-at(x,y-1))*strength,l=Math.hypot(dx,dy,1),i=(y*w+x)*4;
  data.data[i]=Math.round(127.5*(1-dx/l));data.data[i+1]=Math.round(127.5*(1-dy/l));data.data[i+2]=Math.round(127.5*(1+1/l));data.data[i+3]=255;
 }
 ctx.putImageData(data,0,0);
 const n=new THREE.CanvasTexture(canvas);n.colorSpace=THREE.NoColorSpace;n.wrapS=tex.wrapS;n.wrapT=tex.wrapT;n.repeat.copy(tex.repeat);n.offset.copy(tex.offset);n.rotation=tex.rotation;n.flipY=tex.flipY;
 normalCache.set(key,n);return n;
}
async function cook(id:any){
 const cfg=ARENAS[id], errors:string[]=[];let pending=false;
 THREE.DefaultLoadingManager.onStart=()=>{pending=true};THREE.DefaultLoadingManager.onLoad=()=>{pending=false};
 THREE.DefaultLoadingManager.onError=(url)=>errors.push(url);
 const saved=Math.random;Math.random=seeded(531+FIGHT_ARENAS.indexOf(id));
 const textures=createProceduralTextures(1);const built=buildArenaEnvironment(id,textures,[]);
 Math.random=saved;
 const until=performance.now()+20000;
 while(pending&&performance.now()<until)await new Promise(r=>setTimeout(r,100));
 await new Promise(r=>setTimeout(r,150));
 if(pending||errors.length)throw Error('Original assets incomplete: '+errors.join(','));
 built.update(1,0.016);
 built.skyMesh.visible=false;
 if(built.ambientDrifter)built.ambientDrifter.visible=false;
 built.portals.forEach(p=>{if(p.ringMesh.parent)p.ringMesh.parent.visible=false});
 built.group.updateMatrixWorld(true);
 const root=new THREE.Group();root.name='PalmStrike_'+id;
 let sourceBatches=0,instances=0,triangles=0,normalConversions=0;
 const mats=new Map<string,THREE.Material>();
 function material(m:THREE.Material,vertexColors:boolean){
  const key=m.uuid+':'+vertexColors;if(mats.has(key))return mats.get(key)!;
  const clone=m.clone() as THREE.MeshStandardMaterial;
  if(clone.isMeshStandardMaterial&&clone.bumpMap&&!clone.normalMap){
   const normal=bumpToNormal(clone.bumpMap,clone.bumpScale);
   if(normal){clone.normalMap=normal;clone.normalScale.set(.65,.65);normalConversions++}
  }
  if(clone.isMeshStandardMaterial)clone.bumpMap=null;
  for(const field of ['map','normalMap','roughnessMap','metalnessMap','emissiveMap','aoMap','alphaMap'] as const){
   if(clone[field])clone[field]=canvasTexture(clone[field]!);
  }
  if(vertexColors)clone.vertexColors=true;
  mats.set(key,clone);return clone;
 }
 built.group.traverseVisible(obj=>{
  const m=obj as THREE.Mesh;
  if(!m.isMesh||!m.geometry||!m.material)return;
  if((m.material as THREE.ShaderMaterial).isShaderMaterial)return;
  sourceBatches++;
  const n=(m as THREE.InstancedMesh).isInstancedMesh?(m as THREE.InstancedMesh).count:1;
  triangles+=(m.geometry.index?m.geometry.index.count:m.geometry.attributes.position.count)*n/3;
  const im=m as THREE.InstancedMesh;
  if(im.isInstancedMesh){
   if(n===0)return;
   const pieces:THREE.BufferGeometry[]=[]; const matrix=new THREE.Matrix4(),world=new THREE.Matrix4(),tint=new THREE.Color();
   const colors=Boolean(im.instanceColor||im.geometry.getAttribute('color'));
   for(let i=0;i<n;i++){
    im.getMatrixAt(i,matrix);world.multiplyMatrices(im.matrixWorld,matrix);
    const g=im.geometry.clone().applyMatrix4(world);
    if(colors){
     if(im.instanceColor)im.getColorAt(i,tint);else tint.setRGB(1,1,1);
     const old=g.getAttribute('color'),values=new Float32Array(g.attributes.position.count*3);
     for(let j=0;j<g.attributes.position.count;j++){values[j*3]=(old?old.getX(j):1)*tint.r;values[j*3+1]=(old?old.getY(j):1)*tint.g;values[j*3+2]=(old?old.getZ(j):1)*tint.b}
     g.setAttribute('color',new THREE.BufferAttribute(values,3));
    }
    pieces.push(g);
   }
   const merged=mergeGeometries(pieces,false);
   if(!merged)throw Error('Merge failed '+m.name);
   const dest=new THREE.Mesh(merged,material(m.material as THREE.Material,colors));dest.name=m.name||'Original instanced batch';root.add(dest);
   pieces.forEach(g=>g.dispose());instances+=n;
  }else{
   const g=m.geometry.clone().applyMatrix4(m.matrixWorld);
   const mat=Array.isArray(m.material)?m.material.map(x=>material(x,!!g.attributes.color)):material(m.material,!!g.attributes.color);
   const dest=new THREE.Mesh(g,mat);dest.name=m.name||'Original arena mesh';root.add(dest);
  }
 });
 const exporter=new GLTFExporter();
 const result=await exporter.parseAsync(root,{binary:true,onlyVisible:true,maxTextureSize:512}) as ArrayBuffer;
 const blob=new Blob([result],{type:'model/gltf-binary'});
 const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=id+'.glb';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 const report={id,name:cfg.name,radius:cfg.ringRadius,skyTop:cfg.skyTop,skyHorizon:cfg.skyHorizon,fogColor:cfg.fogColor,keyColor:cfg.keyColor,keyIntensity:cfg.keyIntensity,sourceBatches,mergedBatches:root.children.length,instances,triangles,normalConversions,bytes:result.byteLength,errors};
 root.traverse(o=>{if((o as THREE.Mesh).isMesh)(o as THREE.Mesh).geometry.dispose()});mats.forEach(m=>m.dispose());
 built.dispose();textures.dispose();normalCache.forEach(t=>t.dispose());normalCache.clear();canvasCache.forEach(t=>t.dispose());canvasCache.clear();
 return report;
}
(window as any).cookArena=cook;
(window as any).arenaIds=FIGHT_ARENAS;
