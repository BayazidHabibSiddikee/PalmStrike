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

test('actual local attack queue keeps a valid cast through hitstun, fires once, and expires safely',async()=>{
 const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
 const body=source.slice(source.indexOf('  private queuePlayerAttack('),source.indexOf('  private spendEnemyChi('));
 const js=new Bun.Transpiler({loader:'ts'}).transformSync('class LocalChiQueue {\n'+body+'\n}');
 const {GamePhase}=await import('../src/types.ts');let now=1000;
 const LocalChiQueue=new Function('GamePhase','MoveType','canCastChi','performance',js+';return LocalChiQueue')(GamePhase,MoveType,canCastChi,{now:()=>now});
 const game:any=new LocalChiQueue();const fired:MoveType[]=[];const callouts:string[]=[];
 Object.assign(game,{phase:GamePhase.PLAYING,mode:'solo',bossCutsceneTimer:0,localRoundCountdown:0,playerChi:100,playerChiReserve:false,
  playerMove:MoveType.LEFT_PUNCH,playerHitstunTimer:.3,pendingChiUntil:0,triggerCallout:(x:string)=>callouts.push(x),
  executePlayerMove:(move:MoveType)=>{fired.push(move);const cast=spendChi(game.playerChi,game.playerChiReserve)!;game.playerChi=cast.chi;game.playerChiReserve=cast.reserve;game.playerMove=move;}});
 game.queuePlayerAttack(MoveType.SPECIAL);expect(game.pendingChiUntil).toBe(2000);expect(game.playerChi).toBe(100);
 now=1300;game.queuePlayerAttack(MoveType.SPECIAL);expect(game.pendingChiUntil).toBe(2000);game.tryQueuedChi(now);expect(fired).toEqual([]);
 game.playerMove=MoveType.NONE;game.playerHitstunTimer=0;now=1500;game.tryQueuedChi(now);game.tryQueuedChi(now);
 expect(fired).toEqual([MoveType.SPECIAL]);expect(game.playerChi).toBe(50);
 now=1600;game.queuePlayerAttack(MoveType.SPECIAL);expect(game.pendingChiUntil).toBe(2600);game.playerMove=MoveType.NONE;
 now=2700;game.tryQueuedChi(now);expect(fired).toHaveLength(1);expect(game.playerChi).toBe(50);expect(callouts.at(-1)).toContain('RETRY');
});
