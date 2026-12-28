import * as THREE from 'three';
import type {GamePackId} from '../platform/gamePack.ts';
import {isSpellMove, SPELL_MOVES, SPELL_APPEARANCE, spellGlyphTexture, type SpellMove} from './spellArt.ts';
import {MoveType} from '../types.ts';

export type ImpactEvent = 'hit'|'enemy'|'crit'|'break'|'block'|'parry'|'finisher'|'ko'|'boss_surge'|'special'|'slip'|'gong';
type ImpactStyle = 'strike'|'heavy'|'ward'|'parry'|'crimson'|'arcane'|'nova';
export interface ImpactProfile {
  style:ImpactStyle; color:number; duration:number; radius:number;
  sparks:number; floor:boolean; illumination:number; spell?:SpellMove;
}
export const MAX_IMPACT_SLOTS=6;
export const MAX_SPARKS_PER_IMPACT=16;
export const MAX_CRIMSON_DROPLETS_PER_IMPACT=10;
const TAU=Math.PI*2, SIZE=128;
const UP=new THREE.Vector3(0,1,0);
const HOT=new THREE.Color(0xfff2d7);

/** Classify confirmed game events. No damage, collision, timing or scoring. */
export function impactProfile(event:ImpactEvent,pack:GamePackId,dark:boolean,color?:number,spell?:unknown):ImpactProfile|null {
  if(event==='slip'||event==='gong'||event==='special')return null;
  if(event==='block')return {style:'ward',color:0x67bfff,duration:.25,radius:.48,sparks:5,floor:false,illumination:0};
  if(event==='parry')return {style:'parry',color:0xffdf9d,duration:.36,radius:.68,sparks:10,floor:false,illumination:3};
  // Only an identified, confirmed sorcery hit can use spell art. Defenses
  // keep their blue/gold readability; a miss never generates an impact.
  if(pack==='sorcery_clash'&&isSpellMove(spell)&&event!=='boss_surge'){
    const shape=SPELL_IMPACT[spell],appearance=SPELL_APPEARANCE[spell];
    return {style:dark&&event!=='break'?'crimson':'arcane',spell,
      color:event==='break'?0xff963e:dark?appearance.darkColor:appearance.color,
      duration:shape.duration,radius:shape.radius,sparks:shape.sparks,
      floor:shape.floor,illumination:shape.light};
  }
  if(event==='boss_surge')return {style:'crimson',color:0xff3150,duration:.85,radius:1.85,sparks:16,floor:true,illumination:10};
  if(event==='ko'||event==='finisher')return {
    style:dark?'crimson':'nova',
    color:dark?0xff3150:color??0xffb460,
    duration:.62,radius:1.45,sparks:16,floor:true,illumination:8};
  if(event==='break'||event==='crit')return {
    style:dark&&event==='crit'?'crimson':pack==='sorcery_clash'?'arcane':'heavy',
    color:event==='break'?0xff963e:dark?0xff3150:color??0xffbe55,
    duration:.44,radius:.88,sparks:12,floor:true,illumination:5};
  return {style:dark?'crimson':pack==='sorcery_clash'?'arcane':'strike',
    color:dark?(pack==='sorcery_clash'?0xff3150:0xb92743):color??0xffbe55,
    duration:.28,radius:.46,sparks:7,floor:false,illumination:1.8};
}

// Fixed art-only profiles. No hit detection or scoring is performed here.
export const SPELL_IMPACT:Record<SpellMove,{duration:number;radius:number;sparks:number;floor:boolean;light:number;stretch:number;spin:number;shardLength:number}>={
  [MoveType.LEFT_PUNCH]:{duration:.38,radius:.68,sparks:10,floor:false,light:3,stretch:1,spin:1.2,shardLength:1},
  [MoveType.RIGHT_PUNCH]:{duration:.32,radius:.78,sparks:9,floor:false,light:3.5,stretch:1.7,spin:.2,shardLength:1.85},
  [MoveType.HEAVY_STRIKE]:{duration:.49,radius:1.05,sparks:14,floor:true,light:5,stretch:1,spin:-1.7,shardLength:1.15},
  [MoveType.SPECIAL]:{duration:.66,radius:1.48,sparks:16,floor:true,light:8,stretch:1,spin:2.2,shardLength:1.25},
};

export type SpriteType='flare'|'wave'|'ground'|'crimsonFlare'|'crimsonWave'|'crimsonMist';
/** Original antialiased signed-distance-style alpha textures, generated once.
 * Render in world space with depth testing; they're not a fullscreen flash.
 * Flare: tapered spokes and soft hot core. Wave: broken pressure front.
 * Ground: wide expanding low-opacity eddies. No external textures. */
export function impactSpritePixels(type:SpriteType,size=SIZE):Uint8Array {
  if(!Number.isInteger(size)||size<16||size>256)throw new RangeError('Invalid impact sprite size');
  const pixels=new Uint8Array(size*size*4);
  const gaussian=(x:number,sigma:number)=>Math.exp(-x*x/(sigma*sigma));
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/size*2-1,v=(y+.5)/size*2-1;
    const r=Math.hypot(u,v), a=Math.atan2(v,u);
    const edge=Math.max(0,Math.min(1,(1-r)*8));
    let alpha=0;
    if(type==='flare'){
      const ray=Math.pow(Math.max(0,Math.cos(a*7+.35*Math.sin(a*3))),22);
      alpha=.76*gaussian(r,.17)+.27*gaussian(r,.38)+.56*ray*gaussian(r,.57);
    }else if(type==='wave'){
      const radius=.68+.027*Math.sin(a*9)+.016*Math.cos(a*17);
      const fragments=.25+.75*Math.pow(Math.max(0,Math.sin(a*11+.4*Math.cos(a*5))),.7);
      alpha=(.82*gaussian(r-radius,.031)+.2*gaussian(r-radius,.095))*fragments;
    }else if(type==='crimsonFlare'){
      const thorn=Math.pow(Math.max(0,Math.cos(a*5+1.35*r+.5*Math.sin(a*3))),14);
      alpha=.86*gaussian(r,.13)+.3*gaussian(r,.29)+.72*thorn*gaussian(r,.65);
    }else if(type==='crimsonWave'){
      // Broken, angular pressure curls, not a uniform neon circle.
      const radius=.61+.065*Math.sin(a*3+.5)+.035*Math.cos(a*8);
      const ribs=.18+.82*Math.pow(Math.max(0,Math.sin(a*5+.7*Math.cos(a*3))),.6);
      const curl=.35+.65*Math.pow(Math.max(0,Math.cos(a*4+9*r)),5);
      alpha=(.95*gaussian(r-radius,.027)+.34*gaussian(r-(radius-.09),.045)*curl)*ribs;
      alpha+=.19*gaussian(r-(radius+.11),.035)*Math.pow(Math.max(0,Math.cos(a*7+2)),8);
    }else if(type==='crimsonMist'){
      const clouds=.56+.44*Math.sin(a*6+11*r+Math.cos(a*4))**2;
      alpha=(.55*gaussian(r-.42,.26)+.15*gaussian(r,.52))*clouds;
    }else{
      const distortion=.035*Math.sin(a*8)+.025*Math.cos(a*15);
      alpha=(.58*gaussian(r-(.63+distortion),.07)+.22*gaussian(r-.79,.046))*
        (.5+.5*Math.sin(a*7+2*Math.sin(a*3))**2);
    }
    const i=(y*size+x)*4;
    pixels[i]=pixels[i+1]=pixels[i+2]=255;
    pixels[i+3]=Math.round(Math.min(1,Math.max(0,alpha*edge))*255);
  }
  return pixels;
}
function texture(type:SpriteType):THREE.DataTexture{
  const t=new THREE.DataTexture(impactSpritePixels(type),SIZE,SIZE);
  t.colorSpace=THREE.NoColorSpace;t.magFilter=THREE.LinearFilter;
  t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true;
  return t;
}
interface Spark { direction:THREE.Vector3; speed:number; length:number; width:number; tint:number }
interface Slot {
  active:boolean; age:number; profile:ImpactProfile;
  origin:THREE.Vector3; angle:number;
  flare:THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>;
  wave:THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>;
  ground:THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>;
  mist:THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>;
  sparks:Spark[];
  drops:Spark[];
}

export class CinematicImpactPool {
  readonly group=new THREE.Group();
  readonly light=new THREE.PointLight(0xff7733,0,3.4,2);
  private readonly sprites=[texture('flare'),texture('wave'),texture('ground'),texture('crimsonFlare'),texture('crimsonWave'),texture('crimsonMist')];
  private readonly spellMaps=new Map(SPELL_MOVES.map(move=>[move,spellGlyphTexture(move)]));
  private readonly plane=new THREE.PlaneGeometry(2,2);
  private readonly sparkGeo=new THREE.OctahedronGeometry(1,0);
  private readonly sparkMaterial=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,
    blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false,opacity:.85});
  readonly streaks=new THREE.InstancedMesh(this.sparkGeo,this.sparkMaterial,MAX_IMPACT_SLOTS*MAX_SPARKS_PER_IMPACT);
  private readonly dropGeo=new THREE.IcosahedronGeometry(1,1);
  private readonly dropMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.37,metalness:.08,emissive:0x4d0613,emissiveIntensity:.45});
  readonly droplets=new THREE.InstancedMesh(this.dropGeo,this.dropMaterial,MAX_IMPACT_SLOTS*MAX_CRIMSON_DROPLETS_PER_IMPACT);
  private readonly slots:Slot[]=[];
  private readonly dummy=new THREE.Object3D();
  private readonly camera=new THREE.Vector3(0,2,6);
  private readonly velocity=new THREE.Vector3();
  private readonly tint=new THREE.Color();
  private readonly dropHighlight=new THREE.Color(0xe12c45);
  private seq=0;
  private disposed=false;
  constructor(){
    this.group.name='Cinematic impact effects';
    this.streaks.count=0;this.streaks.frustumCulled=false;
    this.streaks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.streaks.name='Impact luminous streaks';
    this.droplets.name='Crimson magic droplets';this.droplets.count=0;this.droplets.visible=false;this.droplets.frustumCulled=false;
    this.droplets.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.streaks,this.droplets,this.light);
    for(let i=0;i<MAX_IMPACT_SLOTS;i++){
      const make=(map:THREE.Texture,mist=false)=>{
        const mat=new THREE.MeshBasicMaterial({map,color:0xffffff,transparent:true,
          blending:mist?THREE.NormalBlending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false,side:THREE.DoubleSide});
        const mesh=new THREE.Mesh(this.plane,mat);mesh.visible=false;
        this.group.add(mesh);return mesh;
      };
      const mist=make(this.sprites[5],true);mist.name='Crimson haze';
      this.slots.push({active:false,age:0,profile:impactProfile('hit','hand_combat',false)!,
        origin:new THREE.Vector3(),angle:0,flare:make(this.sprites[0]),wave:make(this.sprites[1]),
        ground:make(this.sprites[2]),mist,sparks:Array.from({length:MAX_SPARKS_PER_IMPACT},
          ()=>({direction:new THREE.Vector3(),speed:0,length:0,width:0,tint:0})),
        drops:Array.from({length:MAX_CRIMSON_DROPLETS_PER_IMPACT},
          ()=>({direction:new THREE.Vector3(),speed:0,length:0,width:0,tint:0}))});
    }
  }
  spawn(event:ImpactEvent,origin:THREE.Vector3,pack:GamePackId,dark:boolean,color?:number,spell?:unknown):boolean{
    if(this.disposed||![origin.x,origin.y,origin.z].every(Number.isFinite))return false;
    const profile=impactProfile(event,pack,dark,color,spell);
    if(!profile)return false;
    // Prefer an unused slot; otherwise replace the most nearly expired.
    let slot=this.slots.find(s=>!s.active);
    if(!slot)slot=this.slots.reduce((a,b)=>a.age/a.profile.duration>b.age/b.profile.duration?a:b);
    slot.active=true;slot.age=0;slot.profile=profile;slot.origin.copy(origin);
    let state=(Math.imul(++this.seq,2654435761))>>>0;
    const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
    slot.angle=random()*TAU;
    for(let i=0;i<profile.sparks;i++){
      const s=slot.sparks[i],a=random()*TAU;
      const y=-.18+random()*.98;
      const h=Math.sqrt(1-y*y);
      s.direction.set(Math.cos(a)*h,y,Math.sin(a)*h);
      s.speed=1.5+random()*4.8;
      s.length=(.06+random()*.18)*(profile.spell?SPELL_IMPACT[profile.spell].shardLength:1);
      s.width=.009+random()*.014;s.tint=.3+random()*.62;
    }
    if(profile.style==='crimson'){
      for(const d of slot.drops){
        const angle=random()*TAU,y=.05+random()*.76,h=Math.sqrt(1-y*y);
        d.direction.set(Math.cos(angle)*h,y,Math.sin(angle)*h);
        d.speed=1.2+random()*2.9;d.width=.017+random()*.026;d.length=d.width*(1.3+random()*2.3);d.tint=random();
      }
    }
    // Present the first frame even when the game enters a hit-stop immediately.
    this.render();
    return true;
  }
  update(dt:number,cameraPos?:THREE.Vector3):void{
    if(this.disposed||!Number.isFinite(dt)||dt<0)return;
    if(cameraPos&&[cameraPos.x,cameraPos.y,cameraPos.z].every(Number.isFinite))this.camera.copy(cameraPos);
    if(!this.slots.some(s=>s.active))return;
    for(const s of this.slots)if(s.active){
      s.age+=dt;if(s.age>=s.profile.duration)s.active=false;
    }
    this.render();
  }
  private render():void{
    let count=0,dropCount=0,brightness=0,lit:Slot|undefined;
    for(const s of this.slots){
      const p=s.profile;
      s.flare.visible=s.wave.visible=s.active;
      s.ground.visible=s.active&&p.floor;
      const crimson=p.style==='crimson';
      s.mist.visible=s.active&&crimson;
      if(!s.active)continue;
      const t=Math.min(1,s.age/p.duration),fade=1-t,ease=1-fade*fade*fade;
      const intensity=p.illumination*fade*fade;
      if(intensity>brightness){brightness=intensity;lit=s;}
      s.flare.material.map=this.sprites[crimson?3:0];
      const spell=p.spell?SPELL_IMPACT[p.spell]:undefined;
      const glyph=p.spell?this.spellMaps.get(p.spell):undefined;
      s.wave.material.map=glyph??this.sprites[crimson?4:1];
      s.ground.material.map=glyph??this.sprites[2];
      s.flare.position.copy(s.origin);s.flare.lookAt(this.camera);s.flare.rotateZ(s.angle);
      s.flare.scale.setScalar(p.radius*(.35+.33*ease));
      s.flare.material.color.setHex(p.spell?(crimson?SPELL_APPEARANCE[p.spell].darkSecondary:SPELL_APPEARANCE[p.spell].secondary):p.color).lerp(HOT,crimson ? .30 : .54);
      s.flare.material.opacity=.68*fade*fade;
      s.wave.position.copy(s.origin);s.wave.lookAt(this.camera);s.wave.rotateZ(s.angle+(spell?.spin??.7)*t);
      s.wave.scale.setScalar(p.radius*(.34+.91*ease));
      if(spell)s.wave.scale.y*=spell.stretch;
      s.wave.material.color.setHex(p.color);s.wave.material.opacity=(crimson ? .92 : .82)*fade;
      if(crimson){
        s.mist.position.copy(s.origin);s.mist.lookAt(this.camera);s.mist.rotateZ(s.angle-.45*t);
        s.mist.scale.setScalar(p.radius*(.45+1.02*ease));
        s.mist.material.color.setHex(0xa71230);s.mist.material.opacity=.46*fade*fade;
        const countForSlot=Math.min(MAX_CRIMSON_DROPLETS_PER_IMPACT,Math.ceil(p.sparks*.62));
        for(let i=0;i<countForSlot;i++){
          const d=s.drops[i];
          const travel=d.speed*(1-Math.exp(-1.8*s.age))/1.8;
          this.dummy.position.copy(s.origin).addScaledVector(d.direction,.04+travel);
          this.dummy.position.y-=2.1*s.age*s.age;
          // Fleeting magical particles vanish at the floor, not persistent stains.
          if(this.dummy.position.y<.045)continue;
          this.velocity.copy(d.direction).multiplyScalar(d.speed*Math.exp(-1.8*s.age));
          this.velocity.y-=4.2*s.age;
          if(this.velocity.lengthSq()<1e-8)this.velocity.copy(UP);
          this.dummy.quaternion.setFromUnitVectors(UP,this.velocity.normalize());
          this.dummy.scale.set(d.width*fade,d.length*fade,d.width*fade);this.dummy.updateMatrix();
          this.droplets.setMatrixAt(dropCount,this.dummy.matrix);
          this.tint.setHex(0x5f0719).lerp(this.dropHighlight,d.tint).multiplyScalar(.8+.2*fade);
          this.droplets.setColorAt(dropCount++,this.tint);
        }
      }
      s.ground.position.set(s.origin.x,.034,s.origin.z);
      s.ground.rotation.set(-Math.PI/2,0,s.angle-.5*t);
      s.ground.scale.setScalar(p.radius*(.50+1.1*ease));
      s.ground.material.color.setHex(p.color);s.ground.material.opacity=.31*fade;
      for(let i=0;i<p.sparks;i++){
        const spark=s.sparks[i];
        // Analytic trajectories are independent of frame partition.
        const travel=spark.speed*(1-Math.exp(-2.4*s.age))/2.4;
        this.dummy.position.copy(s.origin).addScaledVector(spark.direction,.025+travel);
        this.dummy.position.y-=1.1*s.age*s.age;
        this.velocity.copy(spark.direction).multiplyScalar(spark.speed*Math.exp(-2.4*s.age));
        this.velocity.y-=2.2*s.age;
        if(this.velocity.lengthSq()<1e-8)this.velocity.copy(UP);
        this.dummy.quaternion.setFromUnitVectors(UP,this.velocity.normalize());
        this.dummy.scale.set(spark.width*fade,spark.length*(.4+.6*fade),spark.width*fade);
        this.dummy.updateMatrix();
        this.streaks.setMatrixAt(count,this.dummy.matrix);
        this.tint.setHex(p.color).lerp(HOT,crimson?spark.tint*.48:spark.tint).multiplyScalar(fade);
        this.streaks.setColorAt(count,this.tint);
        count++;
      }
    }
    this.streaks.count=count;
    this.droplets.count=dropCount;this.droplets.visible=dropCount>0;this.droplets.instanceMatrix.needsUpdate=true;
    if(this.droplets.instanceColor)this.droplets.instanceColor.needsUpdate=true;
    this.streaks.instanceMatrix.needsUpdate=true;
    if(this.streaks.instanceColor)this.streaks.instanceColor.needsUpdate=true;
    // One short, bounded, non-shadow-casting light shared by all impacts.
    this.light.intensity=brightness;
    if(lit){this.light.position.copy(lit.origin);this.light.color.setHex(lit.profile.color);}
  }
  clear():void{
    for(const s of this.slots){
      s.active=false;s.flare.visible=s.wave.visible=s.ground.visible=s.mist.visible=false;
    }
    this.streaks.count=0;this.droplets.count=0;this.droplets.visible=false;this.light.intensity=0;
  }
  dispose():void{
    if(this.disposed)return;
    this.disposed=true;this.clear();this.group.removeFromParent();
    this.streaks.dispose();this.sparkGeo.dispose();this.sparkMaterial.dispose();
    this.droplets.dispose();this.dropGeo.dispose();this.dropMaterial.dispose();
    for(const s of this.slots){s.flare.material.dispose();s.wave.material.dispose();s.ground.material.dispose();s.mist.material.dispose();}
    this.plane.dispose();for(const t of this.sprites)t.dispose();for(const t of this.spellMaps.values())t.dispose();
    this.light.dispose();
  }
}

/** A tapered, vertex-alpha energy crescent, not the previous opaque tube.
 * Local XY space matches the original presentation transform. */
export function makeCrescentGeometry(segments=40):THREE.BufferGeometry{
  const vertices:number[]=[],colors:number[]=[],indices:number[]=[];
  for(let i=0;i<=segments;i++){
    const t=i/segments,a=t*Math.PI*.91;
    const taper=Math.pow(Math.sin(Math.PI*t),.72);
    const width=.19*taper;
    const r=.86;
    for(const [radius,alpha,brightness] of [[r-width,0,.72],[r-width*.4,.85,1],[r+width*.46,.48,.95],[r+width,0,.68]]){
      vertices.push(Math.cos(a)*radius,Math.sin(a)*radius,0);
      colors.push(brightness,brightness,brightness,alpha*taper);
    }
    if(i<segments)for(let j=0;j<3;j++){
      const k=i*4+j;indices.push(k,k+4,k+1,k+1,k+4,k+5);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,4));
  g.setIndex(indices);g.computeBoundingSphere();
  return g;
}

export function createArcaneGlowTexture():THREE.DataTexture {
  return texture('flare');
}
