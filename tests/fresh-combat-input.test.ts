import {test,expect} from 'bun:test';
import {AuthoritativeRoomClient} from '../src/authoritativeClient.ts';
import {MoveType} from '../src/types.ts';

const worker=await Bun.file(new URL('../cloudflare/worker.js',import.meta.url)).text();
const W=new Function(worker.slice(worker.indexOf('const CODE_CHARS'),worker.indexOf('export class RoomHub'))+
 ';return {makeRoom,makeFighter,stepRoom,expireHeldInput,clearHeldInput,serializeRoom,restoreRoom,INPUT_LEASE_MS};')();
const server=await Bun.file(new URL('../server.ts',import.meta.url)).text();
const S=new Function(new Bun.Transpiler({loader:'ts'}).transformSync(server.slice(server.indexOf('interface PackTuning'),server.indexOf('async function main(')))+
 ';return {stepRoom,expireHeldInput,clearHeldInput,INPUT_LEASE_MS};')();

function setup(){
 const room=W.makeRoom('LEASE1','1v1','hand_combat','a');
 const a=W.makeFighter({id:'a',name:'A',styleId:'boxing'},'red');
 const b=W.makeFighter({id:'b',name:'B',styleId:'boxing'},'blue');
 a.z=-2;b.z=2;room.fighters.set(a.id,a);room.fighters.set(b.id,b);
 room.phase='fighting';room.roundCountdown=0;
 return {room,a,b};
}
test('both authoritative simulations expire stale held input at the same receipt-time boundary',()=>{
 for(const impl of [W,S]){
   expect(impl.INPUT_LEASE_MS).toBe(500);
   const {room,a,b}=setup();
   Object.assign(a,{lastInputAt:1000,inputX:1,inputZ:.5,blocking:true,strongGuard:true,parryTimer:.24});
   impl.stepRoom(room,.05,1499);
   expect(a.blocking).toBe(true);expect(a.strongGuard).toBe(true);expect(a.inputX).toBe(1);
   const x=a.x,z=a.z,clock=room.roundTimer;
   impl.stepRoom(room,.05,1500);
   expect([a.inputX,a.inputZ,a.blocking,a.strongGuard,a.parryTimer,a.lastInputAt]).toEqual([0,0,false,false,0,0]);
   expect([a.x,a.z]).toEqual([x,z]);expect(room.roundTimer).toBeLessThan(clock);
   expect(b.hp).toBe(100);
   // Genuine new held updates can resume immediately; no new attack implied.
   Object.assign(a,{lastInputAt:1525,inputX:-1,blocking:true});
   impl.stepRoom(room,.05,1550);expect(a.blocking).toBe(true);expect(a.x).not.toBe(x);
 }
});
test('expiry is fail-closed on missing input, KO, and backwards server clock',()=>{
 for(const impl of [W,S]){
  for(const data of [{lastInputAt:undefined},{lastInputAt:2000},{lastInputAt:1000,ko:true}]){
   const {a}=setup();Object.assign(a,{inputX:1,inputZ:1,blocking:true,strongGuard:true,parryTimer:.24,...data});
   impl.expireHeldInput(a,1100);
   expect([a.inputX,a.inputZ,a.blocking,a.strongGuard,a.parryTimer]).toEqual([0,0,false,false,0]);
  }
 }
});
test('expire defender before ANY hit resolution, regardless of fighter order',()=>{
 for(const impl of [W,S]){
  const {room,a,b}=setup();
  a.z=-.65;b.z=.65;
  Object.assign(a,{move:'heavy_strike',moveTimer:.2,moveDur:.62,hitDone:false});
  Object.assign(b,{lastInputAt:1000,blocking:true,strongGuard:true,parryTimer:.24});
  impl.stepRoom(room,.05,1500);
  expect(b.hp).toBe(80); // stale guard cannot block an accepted strike
  expect(a.move).toBe('heavy_strike'); // accepted move completes normally
 }
});
test('Worker storage and legacy restores never resurrect transient held input or parry',()=>{
 const {room,a}=setup();
 Object.assign(a,{lastInputAt:5000,inputX:1,inputZ:1,blocking:true,strongGuard:true,parryTimer:.24,move:'heavy_strike',moveTimer:.2,vx:.7,vz:-.2});
 const saved=W.serializeRoom(room);
 expect(a.blocking).toBe(true); // no live mutation from persistence
 expect(saved.fighters[0]).toMatchObject({inputX:0,inputZ:0,blocking:false,strongGuard:false,parryTimer:0,lastInputAt:0,move:'heavy_strike',vx:.7,vz:-.2});
 Object.assign(saved.fighters[0],{inputX:1,inputZ:1,blocking:true,strongGuard:true,parryTimer:.24,lastInputAt:5000});
 const recovered=W.restoreRoom(saved).fighters.get('a');
 expect(recovered).toMatchObject({inputX:0,inputZ:0,blocking:false,strongGuard:false,parryTimer:0,lastInputAt:0,move:'heavy_strike',vx:.7,vz:-.2});
});
test('client does not accumulate a backlog of old camera packets',()=>{
 const client=new AuthoritativeRoomClient(()=>{},undefined,'https://example.invalid');
 const sent:any[]=[],socket={readyState:WebSocket.OPEN,bufferedAmount:8192,send:(p:string)=>sent.push(JSON.parse(p))};
 (client as any).ws=socket;(client as any).state.connected=true;
 const input={moveX:1,moveZ:0,action:MoveType.HEAVY_STRIKE,pressed:true,blocking:true,strongGuard:false};
 client.sendInput(input);
 expect(sent).toHaveLength(0);
 socket.bufferedAmount=0;
 client.sendInput({...input,moveX:0,action:MoveType.NONE,pressed:false,blocking:false});
 expect(sent).toHaveLength(1);expect(sent[0]).toMatchObject({moveX:0,action:'none',blocking:false,pressed:false});
});
