import * as THREE from 'three';
import { ArenaId } from '../types.ts';
import {FIGHT_ARENAS} from '../constants.ts';
import type { GraphicsProfile } from './graphicsProfile.ts';
import type { FighterRig } from '../fighterRig.ts';

export const MAX_FINISH_PIXELS=4_000_000;
export interface ArenaFinishProfile{air:number;tint:readonly [number,number,number];water:number;wetness:number;erosion:number;density:number;waveSpeed:number}
export const ARENA_FINISH_PROFILES:Partial<Record<ArenaId,ArenaFinishProfile>>={
  [ArenaId.DARK_ARENA]:{air:0xa05749,tint:[1.12,.95,.93],water:0x482b29,wetness:.76,erosion:.27,density:.025,waveSpeed:.72},
  [ArenaId.AMBER_AQUEDUCT]:{air:0xf2cf9e,tint:[1.09,1.015,.89],water:0x4e7978,wetness:1,erosion:.25,density:.026,waveSpeed:1},
  [ArenaId.FROSTBELL_MONASTERY]:{air:0xbedcff,tint:[.91,1.01,1.11],water:0x617f94,wetness:.62,erosion:.19,density:.032,waveSpeed:.43},
  [ArenaId.MOUNTAIN_DOJO]:{air:0xe0adb8,tint:[1.07,.97,1.035],water:0x626977,wetness:.58,erosion:.23,density:.021,waveSpeed:.83},
  [ArenaId.SKY_SHRINE]:{air:0xc2e4e8,tint:[.95,1.045,1.055],water:0x538c92,wetness:.69,erosion:.17,density:.018,waveSpeed:1.18},
};
export function hasArenaFinish(id:ArenaId){return FIGHT_ARENAS.includes(id);}
export function canUseFinishFramebuffer(pixels:number){return Number.isFinite(pixels)&&pixels>0&&pixels<=MAX_FINISH_PIXELS;}

export function shutterScale(dt:number, speed:number) {
  // Normalized screen coordinates. Reject jumps, cuts, stalled frames and idle tremor.
  if (!Number.isFinite(dt+speed) || dt<=0 || dt>.12 || speed<.14 || speed>5) return 0;
  return Math.min(.012,dt*.55,.014/speed);
}

const surface = `
varying vec3 psWorld;
uniform vec3 psAir, psTint, psWater;
uniform float psTime, psGround, psDetail, psWetness, psGrade, psErosionStrength, psDensity, psWaveSpeed;
float psHash(vec2 p) {
  vec3 v=fract(p.xyx*vec3(.1031,.11369,.13787));
  v+=dot(v,v.yzx+19.19);
  return fract((v.x+v.y)*v.z);
}
float psNoise(vec2 p) {
  vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(psHash(i),psHash(i+vec2(1,0)),f.x),
             mix(psHash(i+vec2(0,1)),psHash(i+vec2(1)),f.x),f.y);
}
`;
const weather = `
vec2 psUV=psWorld.xz+psWorld.y*vec2(.67,-.83);
float psErosion=0., psPool=0.;
if(psDetail>.5){
  float broad=psNoise(psUV*.58);
  float ridge=1.-abs(2.*psNoise(psUV*4.1+broad)-1.);
  float grit=psNoise(psUV*24.);
  float channel=1.-abs(2.*psNoise(psUV*1.7+vec2(broad*.8,-broad*.6))-1.);
  psErosion=smoothstep(.46,.87,.40*ridge+.25*grit+.19*channel+.16*broad);
  diffuseColor.rgb*=1.-psErosionStrength*psErosion;
  if(psGround>.5){
    float radius=length(psWorld.xz);
    psPool=smoothstep(.37,.64,broad+.13*ridge)*smoothstep(6.4,7.6,radius)
      *(1.-smoothstep(11.,15.,radius))*psWetness;
    diffuseColor.rgb=mix(diffuseColor.rgb,psWater,psPool*.74);
  }
}
`;
const ripples = `
if(psPool>.001){
  vec2 slope=vec2(.0);
  slope+=vec2(.078,.032)*cos(dot(psUV,vec2(5.1,2.1))-psTime*psWaveSpeed*1.45);
  slope+=vec2(-.023,.056)*cos(dot(psUV,vec2(-3.4,8.3))+psTime*psWaveSpeed*1.9);
  slope+=vec2(.015,.021)*cos(dot(psUV,vec2(14.,19.))+psTime*psWaveSpeed*2.5);
  normal=normalize(normal+mat3(viewMatrix)*vec3(slope.x,0.,slope.y)*psPool);
}
`;
const atmosphere = `
// Directional single-scattering approximation, attenuated in the foreground.
vec3 psRay=psWorld-cameraPosition;
float psD=length(psRay);
float psCos=dot(psRay/max(psD,.001),normalize(vec3(7.,13.,8.)));
float psPhase=.74*(1.+psCos*psCos)+.26*.64/pow(max(.16,1.36-1.2*psCos),1.5);
float psHaze=(1.-exp(-max(0.,psD-7.)*psDensity))*exp(-max(.0,psWorld.y)*.045);
outgoingLight=mix(outgoingLight,psAir*psPhase,psHaze*.58);
float psLuma=dot(outgoingLight,vec3(.2126,.7152,.0722));
outgoingLight=mix(outgoingLight,mix(vec3(psLuma),outgoingLight,.96)*psTint,psGrade);
`;

const postFragment = `
uniform sampler2D psFrame;
uniform vec4 psHands[4];
uniform vec3 psTone;
uniform float psAspect, psEnabled;
varying vec2 psScreen;
void main(){
  if(psEnabled<.5)discard;
  vec2 uv=psScreen;
  vec2 motion=vec2(0.);
  for(int i=0;i<4;i++){
    vec4 hand=psHands[i];
    vec2 d=(uv-hand.xy)*vec2(psAspect,1.);
    vec2 v=hand.zw*(1.-smoothstep(.022,.085,length(d)));
    if(dot(v,v)>dot(motion,motion)) motion=v;
  }
  vec4 pixel=texture2D(psFrame,uv);
  vec3 col=pixel.rgb;
  if(dot(motion,motion)>1e-7){
    col=.4*col+.24*texture2D(psFrame,uv-motion*.25).rgb
        +.18*texture2D(psFrame,uv-motion*.5).rgb
        +.12*texture2D(psFrame,uv-motion*.75).rgb
        +.06*texture2D(psFrame,uv-motion).rgb;
  }
  // Framebuffer already contains display-referred color. Protect blacks and highlights.
  vec3 mids=4.*col*(1.-col);
  col+=mids*((psTone-1.)*.22+.055*(col-.5));
  gl_FragColor=vec4(clamp(col,0.,1.),pixel.a);
}`;

export class ArenaFinish {
  private readonly uniforms;
  private readonly seen=new WeakSet<THREE.MeshStandardMaterial>();
  private readonly hands=Array.from({length:4},()=>new THREE.Vector4(-1,-1,0,0));
  private readonly point=new THREE.Vector3();
  private readonly priorWorld=Array.from({length:4},()=>new THREE.Vector3());
  private readonly world=new THREE.Vector3();
  private readonly projectedPrevious=new THREE.Vector3();
  private readonly size=new THREE.Vector2();
  private readonly pass:THREE.Mesh<THREE.PlaneGeometry,THREE.ShaderMaterial>;
  private frame:THREE.FramebufferTexture|null=null;
  private previous=false;
  private lastRival?:FighterRig;
  private reduced=typeof matchMedia==='function'?matchMedia('(prefers-reduced-motion: reduce)'):null;
  private disposed=false;

  constructor(id:ArenaId,group:THREE.Group){
    const profile=ARENA_FINISH_PROFILES[id];
    if(!profile)throw new Error('Arena has no cinematic finish profile.');
    const tint=new THREE.Vector3(...profile.tint);
    this.uniforms={
      psAir:{value:new THREE.Color(profile.air)},psTint:{value:tint},psWater:{value:new THREE.Color(profile.water)},
      psWetness:{value:profile.wetness},psErosionStrength:{value:profile.erosion},psDensity:{value:profile.density},
      psWaveSpeed:{value:profile.waveSpeed},psDetail:{value:1},psTime:{value:0},psGrade:{value:1}
    };
    const mat=new THREE.ShaderMaterial({
      uniforms:{psFrame:{value:null},psHands:{value:this.hands},psTone:{value:tint},psAspect:{value:1},psEnabled:{value:1}},
      vertexShader:'varying vec2 psScreen; void main(){psScreen=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:postFragment,transparent:true,blending:THREE.NoBlending,
      depthTest:false,depthWrite:false,toneMapped:false
    });
    this.pass=new THREE.Mesh(new THREE.PlaneGeometry(2,2),mat);
    this.pass.name='Arena cinematic grade and shutter';
    this.pass.frustumCulled=false;this.pass.visible=false;this.pass.renderOrder=100000;
    this.pass.onBeforeRender=(renderer)=>{
      renderer.getDrawingBufferSize(this.size);
      const w=this.size.x,h=this.size.y;
      if(!canUseFinishFramebuffer(w*h)){mat.uniforms.psEnabled.value=0;this.releaseFrame();this.reset();return;}
      mat.uniforms.psEnabled.value=1;
      if(!this.frame||this.frame.image.width!==w||this.frame.image.height!==h){
        this.releaseFrame();
        this.frame=new THREE.FramebufferTexture(w,h);
        this.frame.minFilter=this.frame.magFilter=THREE.LinearFilter;
        mat.uniforms.psFrame.value=this.frame;
        mat.uniforms.psAspect.value=w/Math.max(1,h);
      }
      renderer.copyFramebufferToTexture(this.frame);
    };
    group.add(this.pass);
  }

  bind(root:THREE.Object3D,ground?:THREE.Object3D){
    root.traverse(obj=>{
      const mesh=obj as THREE.Mesh;
      if(!mesh.isMesh)return;
      for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
        if(!(mat instanceof THREE.MeshStandardMaterial)||this.seen.has(mat))continue;
        this.seen.add(mat);
        const isGround=obj===ground;
        mat.customProgramCacheKey=()=> 'strike-weather-v2-'+Number(isGround);
        mat.onBeforeCompile=shader=>{
          Object.assign(shader.uniforms,this.uniforms,{psGround:{value:Number(isGround)}});
          shader.vertexShader='varying vec3 psWorld;\n'+shader.vertexShader.replace('#include <project_vertex>',`
            #include <project_vertex>
            vec4 psLocal=vec4(transformed,1.);
            #ifdef USE_INSTANCING
              psLocal=instanceMatrix*psLocal;
            #endif
            psWorld=(modelMatrix*psLocal).xyz;
          `);
          shader.fragmentShader=surface+shader.fragmentShader
            .replace('#include <color_fragment>','#include <color_fragment>\n'+weather)
            .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
              roughnessFactor=mix(clamp(roughnessFactor+.13*psErosion,.12,1.),.21,psPool);`)
            .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+ripples)
            .replace('#include <opaque_fragment>',atmosphere+'\n#include <opaque_fragment>');
        };
        mat.needsUpdate=true;
      }
    });
  }

  reset(){this.previous=false;this.lastRival=undefined;}
  update(time:number,dt:number,profile:GraphicsProfile,camera:THREE.Camera,
      player:FighterRig,rival:FighterRig|undefined,active:boolean,xr:boolean,framePixels=1_000_000){
    const reduced=this.reduced?.matches||xr;
    const cinematic=profile==='cinematic'&&!reduced&&active&&canUseFinishFramebuffer(framePixels);
    this.uniforms.psTime.value=reduced?0:time;
    this.uniforms.psDetail.value=profile==='smooth'||xr?0:1;
    this.uniforms.psGrade.value=cinematic?0:1;
    this.pass.visible=cinematic;
    if(!cinematic){this.reset();this.releaseFrame();return;}
    camera.updateMatrixWorld();
    for(let i=0;i<4;i++){
      const rig=i<2?player:rival,hand=this.hands[i];
      if(!rig?.root.visible){hand.set(-1,-1,0,0);continue;}
      rig.getGloveWorldPosition(i%2?'right':'left',this.world);
      this.point.copy(this.world).project(camera);
      const x=.5+.5*this.point.x,y=.5+.5*this.point.y;
      if(!(this.point.z>=-1&&this.point.z<=1&&x>=0&&x<=1&&y>=0&&y<=1)){
        hand.set(-1,-1,0,0);continue;
      }
      // Project both world samples through the current camera: camera pan,
      // dolly, orientation and shake alone must not create a glove trail.
      this.projectedPrevious.copy(this.priorWorld[i]).project(camera);
      const dx=x-(.5+.5*this.projectedPrevious.x),dy=y-(.5+.5*this.projectedPrevious.y);
      const k=this.previous&&hand.x>=0&&(i<2||this.lastRival===rival)&&dt>0&&
        Number.isFinite(dx+dy)&&this.projectedPrevious.z>=-1&&this.projectedPrevious.z<=1?
        shutterScale(dt,Math.hypot(dx,dy)/dt)/dt:0;
      hand.set(x,y,k?dx*k:0,k?dy*k:0);
      this.priorWorld[i].copy(this.world);
    }
    this.lastRival=rival;this.previous=true;
  }
  private releaseFrame(){
    this.frame?.dispose();this.frame=null;
    this.pass.material.uniforms.psFrame.value=null;
  }
  dispose(){
    if(this.disposed)return;
    this.disposed=true;this.reset();this.releaseFrame();
    this.pass.removeFromParent();this.pass.geometry.dispose();this.pass.material.dispose();
  }
}
