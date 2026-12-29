import * as THREE from 'three';
import { MoveType } from '../types.ts';

export type SpellMove = MoveType.LEFT_PUNCH | MoveType.RIGHT_PUNCH | MoveType.HEAVY_STRIKE | MoveType.SPECIAL;
export const SPELL_MOVES:readonly SpellMove[]=[MoveType.LEFT_PUNCH,MoveType.RIGHT_PUNCH,MoveType.HEAVY_STRIKE,MoveType.SPECIAL];
export function isSpellMove(m:unknown):m is SpellMove{return SPELL_MOVES.includes(m as SpellMove);}
/** Full-Chi is magic in every game pack; other attacks are spells only in sorcery. */
export function usesSpellProjectile(move:unknown, projectileMode:boolean):move is SpellMove {
  return move===MoveType.SPECIAL || (projectileMode && isSpellMove(move));
}
export interface SpellAppearance {
  name:string; color:number; darkColor:number; secondary:number; darkSecondary:number;
  core:readonly [number,number,number]; ring:readonly [number,number,number];
  glyphSize:number; glowSize:number; spin:number;
}
export const SPELL_APPEARANCE:Record<SpellMove,SpellAppearance>={
  [MoveType.LEFT_PUNCH]:{name:'Ember Bolt',color:0xff7132,darkColor:0xe52b41,secondary:0xffdc85,darkSecondary:0xff8c68,
    core:[.86,.86,1.35],ring:[1,1,.9],glyphSize:.48,glowSize:.78,spin:10},
  [MoveType.RIGHT_PUNCH]:{name:'Arcane Lance',color:0x63ccff,darkColor:0xed406b,secondary:0xcb9dff,darkSecondary:0xffc2b8,
    core:[.52,.52,3.7],ring:[.67,.67,1],glyphSize:.46,glowSize:.92,spin:16},
  [MoveType.HEAVY_STRIKE]:{name:'Rune Shatter',color:0x9c6dff,darkColor:0xa50c2c,secondary:0xead4ff,darkSecondary:0xff5e64,
    core:[1.28,1.05,1.15],ring:[1.65,1.65,1],glyphSize:.95,glowSize:1.05,spin:6},
  [MoveType.SPECIAL]:{name:'Astral Nova',color:0xffd16d,darkColor:0xff3754,secondary:0xfff2cf,darkSecondary:0xffd09d,
    core:[1.36,1.36,1.36],ring:[1.65,1.65,1],glyphSize:1.18,glowSize:1.4,spin:8},
};
export function spellColor(move:SpellMove,dark:boolean):number{
  return dark?SPELL_APPEARANCE[move].darkColor:SPELL_APPEARANCE[move].color;
}
/** Original analytic sigil maps, all four have different geometry and gaps. */
export function spellGlyphPixels(move:SpellMove,size=96):Uint8Array{
  if(!Number.isInteger(size)||size<32||size>256)throw new RangeError('Invalid spell map size');
  const out=new Uint8Array(size*size*4),gauss=(x:number,w:number)=>Math.exp(-x*x/(w*w));
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/size*2-1,v=(y+.5)/size*2-1,r=Math.hypot(u,v),a=Math.atan2(v,u);
    let alpha=0;
    if(move===MoveType.LEFT_PUNCH){
      const tongues=.55+.45*Math.cos(a*5+5*r)**2;
      alpha=.95*gauss(r-.57-.06*Math.sin(a*5),.036)*tongues+
        .72*gauss(r-.33,.05)*Math.pow(Math.max(0,Math.cos(a*6)),3);
    }else if(move===MoveType.RIGHT_PUNCH){
      const diamond=Math.abs(u)+Math.abs(v);
      alpha=.85*gauss(diamond-.68,.035)+.78*gauss(Math.abs(u),.035)*gauss(v,.7)+
        .44*gauss(r-.77,.027)*Math.pow(Math.max(0,Math.cos(a*4)),5);
    }else if(move===MoveType.HEAVY_STRIKE){
      const square=Math.max(Math.abs(u),Math.abs(v));
      alpha=.9*gauss(square-.59,.029)*(.25+.75*Math.cos(a*4+.6)**2)+
        .8*gauss(Math.abs(u)+Math.abs(v)-.6,.034)+.54*gauss(r-.79,.023)*Math.pow(Math.max(0,Math.cos(a*8)),3);
    }else{
      const spokes=Math.pow(Math.max(0,Math.cos(a*8)),14);
      alpha=.85*gauss(r-.68,.027)+.58*gauss(r-.47,.022)+.78*spokes*gauss(r,.59);
    }
    const edge=Math.max(0,Math.min(1,(1-r)*10));
    const i=(y*size+x)*4;out[i]=out[i+1]=out[i+2]=255;out[i+3]=Math.round(Math.min(1,alpha*edge)*255);
  }
  return out;
}

export function spellGlyphTexture(move:SpellMove):THREE.DataTexture{
  const t=new THREE.DataTexture(spellGlyphPixels(move),96,96);
  t.colorSpace=THREE.NoColorSpace;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;
  t.generateMipmaps=true;t.needsUpdate=true;return t;
}

export interface ServerSpellView {id:number;move:SpellMove;ownerId:string;targetId:string;x:number;z:number}
export const MAX_SERVER_SPELLS=24;
/** Older deployed servers omit the list. Reject excessive/malformed entries. */
export function parseServerSpells(value:unknown):ServerSpellView[]{
  if(!Array.isArray(value))return [];
  const seen=new Set<number>(),result:ServerSpellView[]=[];
  for(const v of value.slice(0,MAX_SERVER_SPELLS)){
    if(!v||!Number.isSafeInteger(v.id)||v.id<1||seen.has(v.id)||!isSpellMove(v.move)||
      typeof v.ownerId!=='string'||typeof v.targetId!=='string'||v.ownerId.length>80||v.targetId.length>80||
      !Number.isFinite(v.x)||!Number.isFinite(v.z)||Math.hypot(v.x,v.z)>5.65)continue;
    seen.add(v.id);result.push({id:v.id,move:v.move,ownerId:v.ownerId,targetId:v.targetId,x:v.x,z:v.z});
  }
  return result;
}

export interface ReplaySpellFrame {
  id:number;move:SpellMove;owner:'p1'|'p2';x:number;y:number;z:number;age:number;color:number;dark:boolean;scale:number;
}
export function parseReplaySpells(value:unknown):ReplaySpellFrame[]{
  if(!Array.isArray(value))return [];
  const seen=new Set<number>(),out:ReplaySpellFrame[]=[];
  for(const s of value.slice(0,10)){
    if(!s||!Number.isSafeInteger(s.id)||s.id<1||seen.has(s.id)||!isSpellMove(s.move)||
      (s.owner!=='p1'&&s.owner!=='p2')||![s.x,s.y,s.z,s.age,s.scale].every(Number.isFinite)||
      Math.abs(s.x)>20||Math.abs(s.z)>20||s.y< -2||s.y>6||s.age<0||s.age>1.35||
      s.scale<.1||s.scale>3||!Number.isInteger(s.color)||s.color<0||s.color>0xffffff)continue;
    seen.add(s.id);out.push({id:s.id,move:s.move,owner:s.owner,x:s.x,y:s.y,z:s.z,age:s.age,color:s.color,dark:s.dark===true,scale:s.scale});
  }
  return out;
}
export function interpolateReplaySpells(a:unknown,b:unknown,t:number,sameRound:boolean):ReplaySpellFrame[]|undefined{
  const left=parseReplaySpells(a),right=parseReplaySpells(b);
  if(!left.length&&!right.length)return undefined;
  if(!sameRound)return (t<.5?left:right);
  const result:ReplaySpellFrame[]=[];
  for(const s of left){
    const next=right.find(n=>n.id===s.id&&n.move===s.move&&n.owner===s.owner);
    if(next)result.push({...s,x:s.x+(next.x-s.x)*t,y:s.y+(next.y-s.y)*t,z:s.z+(next.z-s.z)*t,age:s.age+(next.age-s.age)*t});
    else if(t<.5)result.push(s);
  }
  if(t>=.5)for(const s of right)if(!left.some(l=>l.id===s.id))result.push(s);
  return result.slice(0,10);
}
