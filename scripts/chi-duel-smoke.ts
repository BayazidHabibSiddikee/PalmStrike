// End-to-end anonymous room, real WebSocket clients, legitimate parries charge
// the meter; strong guards cannot silently absorb charged magic. Local only.
import { AuthoritativeRoomClient } from '../src/authoritativeClient.ts';
import { FighterStyleId, MoveType } from '../src/types.ts';
import assert from 'node:assert/strict';
const probe=Bun.serve({hostname:'127.0.0.1',port:0,fetch:()=>new Response('')});
const port=probe.port;probe.stop(true);
const base='http://127.0.0.1:'+port;
const server=Bun.spawn([process.execPath,'server.ts'],{env:{...process.env,PORT:String(port),NODE_ENV:'production',PALMSTRIKE_ANONYMOUS_BETA:'1'},stdout:'inherit',stderr:'inherit'});
const a=new AuthoritativeRoomClient(()=>{},undefined,base),b=new AuthoritativeRoomClient(()=>{},undefined,base);
const self=(p:AuthoritativeRoomClient)=>p.getSnapshot().fighters.find(f=>f.id===p.getSnapshot().selfId)!;
const input=(p:AuthoritativeRoomClient,action=MoveType.NONE,guard=false,strong=false)=>p.sendInput({moveX:0,moveZ:0,action,pressed:action!==MoveType.NONE,blocking:guard,strongGuard:strong});
async function until(fn:()=>boolean,label:string,ms=8000){const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await Bun.sleep(20);}throw Error(label+': '+JSON.stringify({a:self(a),b:self(b)}));}
try{
 await until(()=>server.exitCode===null,'server process');
 let healthy=false;for(let i=0;i<100;i++){try{healthy=(await fetch(base+'/api/health')).ok;if(healthy)break;}catch{}await Bun.sleep(50);}assert(healthy);
 const opts={mode:'1v1' as const,gamePack:'hand_combat' as const,styleId:FighterStyleId.BOXING,name:'Local fixture'};
 a.connectAndJoin({...opts,action:'random'});await until(()=>a.getSnapshot().fighters.length===1,'queued');
 b.connectAndJoin({...opts,action:'random'});await until(()=>a.getSnapshot().phase==='fighting'&&b.getSnapshot().phase==='fighting'&&a.getSnapshot().roundCountdown===0&&b.getSnapshot().roundCountdown===0,'random pair and countdown');
 for(let i=0;i<4;i++){
   input(a);await Bun.sleep(80);
   const prior=self(a).chi;
   input(a,MoveType.NONE,true);input(b,MoveType.LEFT_PUNCH);
   await until(()=>self(a).chi>prior,'parry charges Chi');
   assert.equal(self(a).hp,100);
   await until(()=>self(b).move===MoveType.NONE&&!self(b).hitstun,'opponent recovers');
 }
 assert.equal(self(a).chi,100);assert.equal(self(b).hp,100);
 input(a);await Bun.sleep(60);input(b,MoveType.NONE,true,true);input(a,MoveType.SPECIAL);
 await until(()=>self(a).chi===50&&self(a).chiReserve===true,'first reserve accepted');
 await until(()=>self(b).hp===70,'strong guard broken by 30 HP cast');
 await until(()=>self(a).move===MoveType.NONE,'caster recovers');
 input(b,MoveType.NONE,true,true);input(a,MoveType.SPECIAL);
 await until(()=>self(a).chi===0&&!self(a).chiReserve,'second reserve accepted');
 await until(()=>self(b).hp===55,'strong guard broken by 15 HP cast');
 await until(()=>self(a).move===MoveType.NONE,'caster recovers again');
 input(a,MoveType.SPECIAL);await Bun.sleep(600);
 assert.equal(self(b).hp,55);assert.equal(self(a).chi,0);
 console.log('PASS: real anonymous WebSocket match, four parries → 100 Chi, strong guard 100→70→55 HP, 100→50→0 Chi, no third cast.');
}finally{a.disconnect();b.disconnect();server.kill();await server.exited;}
