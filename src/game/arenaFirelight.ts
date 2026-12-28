import * as THREE from 'three';

const TAU = Math.PI * 2;
const SIZE = 128;
export const INNER_FIRE_COUNT = 6;
export const OUTER_FIRE_COUNT = 8;
export const FLAME_PLANES_PER_FIRE = 3;
export const FIRE_EMBERS_PER_FIRE = 5;
export const FIRE_LIGHT_COUNT = 2;

export interface FireAnchor { x:number; y:number; z:number; scale:number; outer:boolean }

/** Match the dark arena ring and exact exported Blender lantern bowls (z = -Blender y). */
export function fireAnchors(ringRadius:number): FireAnchor[] {
  const inner = Array.from({length:INNER_FIRE_COUNT},(_,i)=>{
    const a=TAU*i/INNER_FIRE_COUNT;
    return {x:Math.cos(a)*(ringRadius+.9),y:1.06,z:Math.sin(a)*(ringRadius+.9),scale:1,outer:false};
  });
  const outer: FireAnchor[]=[];
  for(let i=0;i<4;i++){
    const a=TAU*i/4,theta=a-Math.PI/2;
    for(const side of [-1,1]){
      const bx=side*(2.27+.95),by=-1.1;
      outer.push({x:14.8*Math.cos(a)+Math.cos(theta)*bx-Math.sin(theta)*by,
        y:1.52,z:-(14.8*Math.sin(a)+Math.sin(theta)*bx+Math.cos(theta)*by),scale:.82,outer:true});
    }
  }
  return [...inner,...outer];
}

export type FireSprite = 'flame'|'glow'|'pool';
/** Original flame and glow maps, visible on every browser without image requests.
 * RGB is authored in sRGB; alpha is zero on every border. */
export function fireSpritePixels(type:FireSprite,size=SIZE):Uint8Array {
  if(!Number.isInteger(size)||size<32||size>256) throw RangeError('Invalid fire sprite size');
  const out=new Uint8Array(size*size*4);
  const clamp=(v:number)=>Math.min(1,Math.max(0,v));
  const gauss=(x:number,s:number)=>Math.exp(-x*x/(s*s));
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/size*2-1,v=(y+.5)/size;
    let r=255,g=130,b=40,alpha=0;
    if(type==='flame'){
      // UV bottom = fuel, top = taper. Three irregular tongues + a hot core.
      const width=.57*Math.pow(1-v,.62)*(.58+.42*Math.sin(Math.PI*Math.min(1,v/.76)));
      const curl=.12*Math.sin(v*8)+.1*Math.sin(v*17);
      const main=gauss(u-curl,Math.max(.04,width))*Math.pow(Math.sin(Math.PI*v),.48);
      const lobe1=gauss(u+.29-.14*Math.sin(v*11),.19*(1-v)+.05)*gauss(v-.39,.32);
      const lobe2=gauss(u-.23+.18*Math.sin(v*7),.15*(1-v)+.06)*gauss(v-.63,.23);
      const core=gauss(u-curl*.4,.22*(1-v)+.045)*gauss(v-.25,.28);
      const hot=clamp(core*1.2+main*.16);
      r=255;g=75+176*hot;b=12+190*hot;
      alpha=clamp(main*.95+lobe1*.37+lobe2*.33)*clamp(v*18)*clamp((1-v)*12)*clamp((1-Math.abs(u))*10);
    }else{
      const r0=Math.hypot(u,v*2-1);
      const fall=clamp(1-r0);
      alpha=type==='glow'?gauss(r0,.33)*fall*.52:gauss(r0,.63)*fall*.66;
      r=255;g=type==='glow'?111:93;b=type==='glow'?26:15;
    }
    if(x===0||y===0||x===size-1||y===size-1)alpha=0;
    const i=(y*size+x)*4;out[i]=Math.round(r);out[i+1]=Math.round(g);out[i+2]=Math.round(b);out[i+3]=Math.round(clamp(alpha)*255);
  }
  return out;
}
function texture(type:FireSprite):THREE.DataTexture {
  const t=new THREE.DataTexture(fireSpritePixels(type),SIZE,SIZE);
  t.colorSpace=THREE.SRGBColorSpace;t.magFilter=THREE.LinearFilter;
  t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true;return t;
}
function meshMaterial(map:THREE.Texture,opacity:number,additive=true):THREE.MeshBasicMaterial{
  return new THREE.MeshBasicMaterial({map,transparent:true,opacity,depthWrite:false,
    side:THREE.DoubleSide,toneMapped:false,blending:additive?THREE.AdditiveBlending:THREE.NormalBlending});
}
function instances(geo:THREE.BufferGeometry,mat:THREE.Material,count:number,name:string){
  const m=new THREE.InstancedMesh(geo,mat,count);
  m.name=name;m.count=0;m.frustumCulled=false;m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return m;
}

/** Bounded, mesh-based firelight. No new shadow maps or rented GPU. */
export class ArenaFirelight {
  readonly group=new THREE.Group();
  readonly anchors:FireAnchor[];
  readonly lights:THREE.PointLight[]=[];
  readonly flames:THREE.InstancedMesh;
  readonly halos:THREE.InstancedMesh;
  readonly pools:THREE.InstancedMesh;
  readonly embers:THREE.InstancedMesh;
  readonly pedestal:THREE.InstancedMesh;
  readonly bowls:THREE.InstancedMesh;
  readonly coals:THREE.InstancedMesh;
  private readonly plane=new THREE.PlaneGeometry(2,2);
  private readonly emberGeo=new THREE.OctahedronGeometry(1,0);
  private readonly pedestalGeo=new THREE.LatheGeometry([
    new THREE.Vector2(.37,0),new THREE.Vector2(.44,.055),new THREE.Vector2(.43,.115),new THREE.Vector2(.24,.18),
    new THREE.Vector2(.18,.32),new THREE.Vector2(.21,.6),new THREE.Vector2(.31,.67),new THREE.Vector2(.29,.76),
  ],16);
  private readonly bowlGeo=new THREE.LatheGeometry([
    new THREE.Vector2(.17,.72),new THREE.Vector2(.31,.79),new THREE.Vector2(.43,.91),new THREE.Vector2(.48,1.02),
    new THREE.Vector2(.48,1.06),new THREE.Vector2(.40,1.06),new THREE.Vector2(.35,.95),new THREE.Vector2(.15,.87),
  ],20);
  private readonly coalGeo=new THREE.CylinderGeometry(.36,.27,.08,16);
  private readonly textures=[texture('flame'),texture('glow'),texture('pool')];
  private readonly materials:THREE.Material[]=[];
  private readonly dummy=new THREE.Object3D();
  private outer=false;
  private disposed=false;
  constructor(ringRadius:number){
    this.anchors=fireAnchors(ringRadius);
    this.group.name='Obsidian firelight';
    const create=(geo:THREE.BufferGeometry,mat:THREE.Material,n:number,name:string)=>{
      this.materials.push(mat);const m=instances(geo,mat,n,name);this.group.add(m);return m;
    };
    const n=this.anchors.length;
    this.flames=create(this.plane,meshMaterial(this.textures[0],.83),n*FLAME_PLANES_PER_FIRE,'Flame tongues');
    this.halos=create(this.plane,meshMaterial(this.textures[1],.58),n*2,'Flame glow');
    this.pools=create(this.plane,meshMaterial(this.textures[2],.36),n,'Warm pools on stone');
    this.embers=create(this.emberGeo,new THREE.MeshBasicMaterial({color:0xffb65a,toneMapped:false}),n*FIRE_EMBERS_PER_FIRE,'Rising sparks');
    this.pedestal=create(this.pedestalGeo,new THREE.MeshStandardMaterial({color:0x736047,roughness:.42,metalness:.72}),INNER_FIRE_COUNT,'Bronze lamp stems');
    this.bowls=create(this.bowlGeo,new THREE.MeshStandardMaterial({color:0x49352d,roughness:.36,metalness:.68}),INNER_FIRE_COUNT,'Sculpted iron bowls');
    this.coals=create(this.coalGeo,new THREE.MeshStandardMaterial({color:0x9b3416,emissive:0xff4b12,emissiveIntensity:1.25,roughness:.85}),INNER_FIRE_COUNT,'Glowing coals');
    for(const m of [this.pedestal,this.bowls]){m.castShadow=true;m.receiveShadow=true;}
    // Only two non-shadow-casting point lights illuminate opposite ring edges.
    for(const i of [0,3]){
      const a=this.anchors[i],light=new THREE.PointLight(0xff8c3c,0,5.8,2);
      light.position.set(a.x,a.y+.42,a.z);light.castShadow=false;
      this.group.add(light);this.lights.push(light);
    }
    this.writeStatic();
    this.update(0);
  }
  setOuterLoaded(loaded:boolean):void{
    if(this.disposed)return;this.outer=loaded;this.update(0);
  }
  private matrix(m:THREE.InstancedMesh,index:number,x:number,y:number,z:number,rx:number,ry:number,rz:number,sx:number,sy:number,sz:number):void{
    this.dummy.position.set(x,y,z);this.dummy.rotation.set(rx,ry,rz);this.dummy.scale.set(sx,sy,sz);
    this.dummy.updateMatrix();m.setMatrixAt(index,this.dummy.matrix);
  }
  private writeStatic():void{
    for(let i=0;i<INNER_FIRE_COUNT;i++){
      const a=this.anchors[i];
      this.matrix(this.pedestal,i,a.x,0,a.z,0,0,0,1,1,1);
      this.matrix(this.bowls,i,a.x,0,a.z,0,0,0,1,1,1);
      this.matrix(this.coals,i,a.x,.98,a.z,0,0,0,1,1,1);
    }
    for(const m of [this.pedestal,this.bowls,this.coals]){m.count=INNER_FIRE_COUNT;m.instanceMatrix.needsUpdate=true;}
  }
  update(time:number):void{
    if(this.disposed||!Number.isFinite(time))return;
    const n=this.outer?this.anchors.length:INNER_FIRE_COUNT;
    for(let i=0;i<n;i++){
      const a=this.anchors[i],s=a.scale,phase=i*2.399963;
      const flicker=.9+.10*Math.sin(time*9+phase)+.065*Math.sin(time*17.3+phase*2);
      const sway=.08*Math.sin(time*3.1+phase);
      for(let j=0;j<FLAME_PLANES_PER_FIRE;j++){
        const tilt=.05*Math.sin(time*4+j*2+phase);
        this.matrix(this.flames,i*FLAME_PLANES_PER_FIRE+j,a.x+sway*s,a.y+.45*s*flicker,a.z,
          0,j*Math.PI/3+.13*Math.sin(time*2+phase),tilt,.34*s,.49*s*flicker,1);
      }
      for(let j=0;j<2;j++)this.matrix(this.halos,i*2+j,a.x,a.y+.42*s,a.z,0,j*Math.PI/2,0,.64*s,.75*s*flicker,1);
      this.matrix(this.pools,i,a.x,.019,a.z,-Math.PI/2,0,0,1.7*s,1.7*s,1);
      for(let j=0;j<FIRE_EMBERS_PER_FIRE;j++){
        const f=((time*(.55+.08*j)+i*.37+j*.193)%1+1)%1;
        const angle=phase+j*2.4+f*.8;
        const radius=(.05+.22*f)*s;
        const taper=(1-f)*.027*s;
        this.matrix(this.embers,i*FIRE_EMBERS_PER_FIRE+j,a.x+Math.cos(angle)*radius,a.y+.3*s+f*1.45*s,
          a.z+Math.sin(angle)*radius,f*4,phase,j,taper,taper*1.8,taper);
      }
    }
    this.flames.count=n*FLAME_PLANES_PER_FIRE;this.halos.count=n*2;this.pools.count=n;this.embers.count=n*FIRE_EMBERS_PER_FIRE;
    for(const m of [this.flames,this.halos,this.pools,this.embers])m.instanceMatrix.needsUpdate=true;
    for(let i=0;i<this.lights.length;i++){
      this.lights[i].intensity=12+1.9*Math.sin(time*9+i*2.4)+.9*Math.sin(time*17.3+i*4.8);
    }
  }
  dispose():void{
    if(this.disposed)return;this.disposed=true;this.group.removeFromParent();
    for(const m of [this.flames,this.halos,this.pools,this.embers,this.pedestal,this.bowls,this.coals])m.dispose();
    for(const t of this.textures)t.dispose();
    for(const m of this.materials)m.dispose();
    for(const g of [this.plane,this.emberGeo,this.pedestalGeo,this.bowlGeo,this.coalGeo])g.dispose();
    for(const light of this.lights)light.dispose();
    this.group.clear();
  }
}
