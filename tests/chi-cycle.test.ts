import {expect,test} from 'bun:test';
import {canCastChi,chargeChi,spendChi,chiAuraRatio} from '../src/game/chiCycle.ts';
import {CombatAI} from '../src/combatAI.ts';
import {MoveType} from '../src/types.ts';
test('full charge earns precisely 30 then 15 and must recharge after second',()=>{
 expect(canCastChi(50,false)).toBeFalse();
 expect(spendChi(65,false)).toBeNull();
 let chi=chargeChi(65,false,35);
 const first=spendChi(chi,false)!;
 expect(first).toEqual({chi:50,reserve:true,damage:30});
 expect(chiAuraRatio(first.chi,first.reserve)).toBe(1);
 expect(chargeChi(first.chi,first.reserve,500)).toBe(50);
 const second=spendChi(first.chi,first.reserve)!;
 expect(second).toEqual({chi:0,reserve:false,damage:15});
 expect(spendChi(second.chi,second.reserve)).toBeNull();
 expect(chiAuraRatio(second.chi,second.reserve)).toBe(0);
 expect(spendChi(chargeChi(second.chi,second.reserve,100),false)?.damage).toBe(30);
});
test('AI opponent cannot cast without charge, and normal difficulty can cast both reserves when ready',()=>{
 const ai=new CombatAI();ai.reset(1);
 let charge=0,reserve=false,casts:number[]=[];
 const step=(ready:boolean)=>{
  const d=ai.update(.1,2,1,false,false,1,1,ready);
  if(d.executeAttack===MoveType.SPECIAL){
   const s=spendChi(charge,reserve);expect(s).not.toBeNull();
   charge=s!.chi;reserve=s!.reserve;casts.push(s!.damage);
  }
 };
 for(let i=0;i<100;i++)step(false);
 expect(casts).toEqual([]);
 charge=100;
 for(let i=0;i<400&&casts.length<2;i++)step(canCastChi(charge,reserve));
 expect(casts).toEqual([30,15]);expect(charge).toBe(0);
 for(let i=0;i<100;i++)step(false);
 expect(casts).toEqual([30,15]);
});
