// Capture the installed Three.js WebGLProgram's actual expanded GLSL for the
// new arena material and screen shaders. This fake GL only collects sources;
// scripts/check-arena-shaders.py compiles/links them on software Mesa.
import * as THREE from 'three';
import {WebGLProgram} from '../node_modules/three/src/renderers/webgl/WebGLProgram.js';
import {ArenaFinish} from '../src/game/arenaFinish.ts';
import {FIGHT_ARENAS} from '../src/constants.ts';
const captured:Record<string,{vertex:string;fragment:string}>={};
function expand(name:string,vertex:string,fragment:string,p:Record<string,unknown>){
  const shaders:Record<number,string>={};
  const gl={VERTEX_SHADER:35633,FRAGMENT_SHADER:35632,createProgram:()=>({}),createShader:(type:number)=>type,
    shaderSource:(shader:number,source:string)=>{shaders[shader]=source;},compileShader:()=>{},attachShader:()=>{},bindAttribLocation:()=>{},linkProgram:()=>{}};
  const renderer={getContext:()=>gl,debug:{checkShaderErrors:false}};
  const parameters={defines:{},shaderType:'MeshStandardMaterial',shaderName:name,precision:'highp',outputColorSpace:THREE.SRGBColorSpace,
    toneMapping:THREE.ACESFilmicToneMapping,
    numSunLights:0,numDirLights:1,numSpotLights:0,numSpotLightMaps:0,numSpotLightShadowsWithMaps:0,
    numRectAreaLights:0,numPointLights:2,numHemiLights:1,numSunLightShadows:0,numDirLightShadows:1,
    numSpotLightShadows:0,numPointLightShadows:0,numClippingPlanes:0,numClipIntersection:0,
    numLightProbes:0,numLightProbeGrids:0,shadowMapEnabled:true,shadowMapType:THREE.PCFShadowMap,
    useFog:true,fog:true,fogExp2:true,opaque:true,hasPositionAttribute:true,
    vertexShader:vertex,fragmentShader:fragment,...p};
  new (WebGLProgram as any)(renderer,name,parameters,{releaseStatesOfProgram:()=>{}});
  captured[name]={vertex:shaders[35633],fragment:shaders[35632]};
}
for(const id of FIGHT_ARENAS){
  const group=new THREE.Group(),finish=new ArenaFinish(id,group);
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(),new THREE.MeshStandardMaterial());
  const instanced=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial(),1);
  group.add(ground,instanced);finish.bind(group,ground);
  for(const [label,mesh] of [['ground',ground],['instanced',instanced]] as const){
    const shader={uniforms:THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),vertexShader:THREE.ShaderLib.standard.vertexShader,
      fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    (mesh.material as THREE.MeshStandardMaterial).onBeforeCompile(shader as any,{} as any);
    expand(id+'_'+label,shader.vertexShader,shader.fragmentShader,{
      map:true,mapUv:'uv',normalMap:true,normalMapTangentSpace:true,normalMapUv:'uv',roughnessMap:true,roughnessMapUv:'uv',
      instancing:label==='instanced',instancingColor:label==='instanced',vertexColors:label==='instanced',
    });
  }
  const screen=group.getObjectByName('Arena cinematic grade and shutter') as THREE.Mesh<THREE.PlaneGeometry,THREE.ShaderMaterial>;
  expand(id+'_screen',screen.material.vertexShader,screen.material.fragmentShader,{shaderType:'ShaderMaterial',toneMapping:THREE.NoToneMapping,
    shadowMapEnabled:false,useFog:false,fog:false,opaque:false,numDirLights:0,numPointLights:0,numHemiLights:0,numDirLightShadows:0});
  finish.dispose();ground.geometry.dispose();ground.material.dispose();instanced.geometry.dispose();instanced.material.dispose();instanced.dispose();
}
console.log(JSON.stringify(captured));
