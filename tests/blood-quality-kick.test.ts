import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { RenderQualityGovernor, type RenderQualityEngine } from '../src/game/renderQualityGovernor.ts';
import { sampleKickPose, usesKickPresentation } from '../src/game/kickPose.ts';
import { MoveType } from '../src/types.ts';

const bytes=readFileSync(new URL('../src/game/render-quality.wasm',import.meta.url));
const mod = new WebAssembly.Module(bytes);
const instance=new WebAssembly.Instance(mod,{});
const e=instance.exports as unknown as RenderQualityEngine & { __wasm_call_ctors?:()=>void };
e.__wasm_call_ctors?.();

test('actual compiled Blood has no imports and hysteresis',()=>{
 expect(WebAssembly.Module.imports(mod)).toEqual([]);
 let s=e.quality_step(0,28000,41000);
 expect(e.quality_tier(s)).toBe(0);
 s=e.quality_step(s,28000,41000);expect(e.quality_tier(s)).toBe(1);
 for(let i=0;i<3;i++)s=e.quality_step(s,16000,19000);
 expect(e.quality_tier(s)).toBe(1);
 s=e.quality_step(s,16000,19000);expect(e.quality_tier(s)).toBe(0);
});
test('game renderer governor changes only sustained pixel ratio; no background/XR window',()=>{
 let ratio=1.5;const writes:number[]=[];
 const g=new RenderQualityGovernor({getPixelRatio:()=>ratio,setPixelRatio:v=>{ratio=v;writes.push(v)}},e);
 const n=(count:number,ms:number,active=true)=>{for(let i=0;i<count;i++)g.sample(ms,active)};
 n(60,30);expect(writes).toEqual([]);
 n(60,30,false);n(60,30);expect(writes).toEqual([]);
 n(60,30);expect(ratio).toBeCloseTo(1.275);expect(writes).toHaveLength(1);
 n(120,30);expect(ratio).toBeCloseTo(1.05);expect(writes).toHaveLength(2);
 n(600,30);expect(writes).toHaveLength(2);
 n(180,16);expect(writes).toHaveLength(2);
 n(60,16);expect(ratio).toBeCloseTo(1.275);
 n(240,16);expect(ratio).toBeCloseTo(1.5);
 // An explicit renderer change becomes the new ceiling.
 ratio=1.0;n(120,30);expect(ratio).toBeCloseTo(.85);
});
test('failed optional engine cannot disrupt renderer',()=>{
 let ratio=1;let writes=0;
 const g=new RenderQualityGovernor({getPixelRatio:()=>ratio,setPixelRatio:v=>{ratio=v;writes++}},
 {quality_step(){throw new Error('unavailable')},quality_tier(){return 0}});
 for(let i=0;i<180;i++)g.sample(30,true);
 expect(writes).toBe(0);expect(ratio).toBe(1);
});
test('kick is presentation only and restricted to the hand-combat heavy slot',()=>{
 expect(usesKickPresentation('hand_combat',MoveType.HEAVY_STRIKE)).toBe(true);
 for(const pack of ['sword_duel','wrestling_brawl','sorcery_clash'] as const)
  expect(usesKickPresentation(pack,MoveType.HEAVY_STRIKE)).toBe(false);
 expect(usesKickPresentation('hand_combat',MoveType.LEFT_PUNCH)).toBe(false);
 expect(sampleKickPose(0)).toEqual({lift:0,accent:0});
 expect(sampleKickPose(1)).toEqual({lift:0,accent:0});
 expect(sampleKickPose(.5)).toEqual({lift:1,accent:1});
 expect(sampleKickPose(NaN)).toEqual({lift:0,accent:0});
 for(let p=0;p<=1;p+=.01){
   const s=sampleKickPose(p);expect(s.lift).toBeGreaterThanOrEqual(0);expect(s.lift).toBeLessThanOrEqual(1);
   expect(s.accent).toBeGreaterThanOrEqual(0);expect(s.accent).toBeLessThanOrEqual(1);
 }
});

test('optional governor tolerates an unavailable renderer resize',()=>{
 let writes=0;
 const g=new RenderQualityGovernor({getPixelRatio:()=>1.5,setPixelRatio(){writes++;throw Error('context lost')}},e);
 for(let i=0;i<120;i++)g.sample(30,true);
 expect(writes).toBe(1);
});
