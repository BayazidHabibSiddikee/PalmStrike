// Actual authoritative protocol with independent clients, no external service.
import { AuthoritativeRoomClient } from '../src/authoritativeClient.ts';
import { FighterStyleId, MoveType } from '../src/types.ts';
import { FIGHT_ARENAS } from '../src/constants.ts';
import assert from 'node:assert/strict';
const probe=Bun.serve({hostname:'127.0.0.1',port:0,fetch:()=>new Response('')});
const port=probe.port;probe.stop(true);
const base='http://127.0.0.1:'+port;
const server=Bun.spawn([process.execPath,'server.ts'],{env:{...process.env,PORT:String(port),NODE_ENV:'production'},stdout:'inherit',stderr:'inherit'});
const clients:AuthoritativeRoomClient[]=[];
function player(){const p=new AuthoritativeRoomClient(()=>{},undefined,base);clients.push(p);return p;}
const opts={mode:'1v1' as const,gamePack:'hand_combat' as const,styleId:FighterStyleId.BOXING,name:'Never share this name'};
async function until(fn:()=>boolean,label:string,ms=8000){const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await Bun.sleep(30);}throw Error(label);}
try{
  let healthy=false;for(let i=0;i<100;i++){try{healthy=(await fetch(base+'/api/health')).ok;if(healthy)break;}catch{}await Bun.sleep(50);}assert(healthy,'server starts');
  const a=player(),b=player(),c=player(),d=player(),intruder=player();
  a.connectAndJoin({...opts,action:'random'});
  await until(()=>a.getSnapshot().fighters.length===1,'first stranger waits');
  const code=a.getSnapshot().roomCode;
  assert.equal(a.getSnapshot().phase,'lobby');
  const listing=await (await fetch(base+'/api/rooms')).json();
  assert(!listing.rooms.some((r:any)=>r.code===code));
  intruder.connectAndJoin({...opts,action:'join',roomCode:code});
  await until(()=>intruder.getSnapshot().status==='error','private room code cannot be joined');
  a.startRoomMatch();
  await Bun.sleep(100);assert.equal(a.getSnapshot().phase,'lobby');
  b.connectAndJoin({...opts,action:'random'});
  await until(()=>a.getSnapshot().phase==='fighting'&&b.getSnapshot().phase==='fighting','auto countdown');
  assert(a.getSnapshot().roundCountdown>0);
  assert.equal(a.getSnapshot().roomCode,b.getSnapshot().roomCode);
  assert.equal(a.getSnapshot().arenaId,b.getSnapshot().arenaId);
  assert(FIGHT_ARENAS.includes(a.getSnapshot().arenaId!));
  assert.equal(a.getSnapshot().fighters.length,2);
  assert(a.getSnapshot().fighters.every(f=>f.name==='Anonymous Fighter'));
  assert.equal(a.getSnapshot().voiceLifecycleVersion,0);
  c.connectAndJoin({...opts,action:'random'});
  await until(()=>c.getSnapshot().fighters.length===1,'third stranger waits separately');
  assert.notEqual(c.getSnapshot().roomCode,code);
  c.disconnect();
  d.connectAndJoin({...opts,action:'random'});
  await until(()=>d.getSnapshot().fighters.length===1,'cancelled search cannot start abandoned match');
  assert.equal(d.getSnapshot().phase,'lobby');
  await until(()=>a.getSnapshot().roundCountdown===0&&b.getSnapshot().roundCountdown===0,'three-second countdown');
  const hit=(p:AuthoritativeRoomClient)=>p.sendInput({moveX:0,moveZ:0,action:MoveType.HEAVY_STRIKE,pressed:true,blocking:false,strongGuard:false});
  hit(a);await until(()=>a.getSnapshot().fighters.find(f=>f.id===b.getSnapshot().selfId)!.hp<100,'player A hits actual opponent');
  const hpA=a.getSnapshot().fighters.find(f=>f.id===a.getSnapshot().selfId)!.hp;
  // Re-establish reach after knockback with normalized movement only.
  for(let i=0;i<12;i++){b.sendInput({moveX:0,moveZ:1,action:MoveType.NONE,pressed:false,blocking:false,strongGuard:false});await Bun.sleep(60);}
  hit(b);await until(()=>b.getSnapshot().fighters.find(f=>f.id===a.getSnapshot().selfId)!.hp<hpA,'player B hits actual opponent');
  b.disconnect();await until(()=>a.getSnapshot().phase==='lobby','opponent disconnect cancels fight');
  assert.equal(a.getSnapshot().fighters.length,1);
  console.log('PASS: anonymous queue, private room, two isolated pairs, shared arena, countdown, bilateral combat, cancellation');
}finally{clients.forEach(c=>c.disconnect());server.kill();await server.exited;}
