import { expect, test } from 'bun:test';
import { ARENAS, FIGHT_ARENAS } from '../src/constants.ts';
import { ArenaId } from '../src/types.ts';
const worker=await Bun.file(new URL('../cloudflare/worker.js',import.meta.url)).text();
const W=new Function(worker.slice(worker.indexOf('const CODE_CHARS'),worker.indexOf('export class RoomHub'))+
 ';return {makeRoom,roomArenaFromCode,roomRingRadius,clampToRing,serializeRoom,restoreRoom,broadcastRoom,returnRoomToLobby};')();
const server=await Bun.file(new URL('../server.ts',import.meta.url)).text();
const S=new Function(new Bun.Transpiler({loader:'ts'}).transformSync(server.slice(server.indexOf('interface PackTuning'),server.indexOf('async function main(')))+
 ';return {roomArenaFromCode,roomRingRadius,clampToRing};')();

test('random server room codes cover all five combat maps with identical Node and Worker assignments',()=>{
 const observed=new Set();
 for(let i=0;i<1000;i++){
   const code=i.toString(36).toUpperCase().padStart(6,'A');
   const arena=W.roomArenaFromCode(code);
   observed.add(arena);
   expect(arena).toBe(S.roomArenaFromCode(code));
   expect(FIGHT_ARENAS).toContain(arena);
 }
 expect([...observed].sort()).toEqual([...FIGHT_ARENAS].sort());
 expect(observed.has(ArenaId.TRAINING_VILLAGE)).toBe(false);
});

test('each assigned arena retains safe authored ring bounds in both simulations',()=>{
 for(const arenaId of FIGHT_ARENAS){
   const room={code:'ABC123',arenaId};
   for(const impl of [W,S]){
     const radius=impl.roomRingRadius(room);
     expect(radius).toBeCloseTo(ARENAS[arenaId].ringRadius-.55);
     const fighter={x:12,z:-7};impl.clampToRing(fighter,radius);
     expect(Math.hypot(fighter.x,fighter.z)).toBeCloseTo(radius);
   }
 }
});

test('Worker room snapshots, rematch lobby and persisted recovery retain one authoritative map',()=>{
 const room=W.makeRoom('A2B3C4','1v1','hand_combat','p1');
 const arena=room.arenaId;
 const messages:any[]=[];
 const connection=(id:string)=>({id,spectator:false,ws:{readyState:1,send:(data:string)=>messages.push(JSON.parse(data))}});
 room.clients.set('p1',connection('p1'));room.clients.set('p2',connection('p2'));
 W.broadcastRoom(room);
 expect(messages).toHaveLength(2);
 expect(messages.every(msg=>msg.arenaId===arena)).toBe(true);
 const saved=W.serializeRoom(room);
 expect(W.restoreRoom(saved).arenaId).toBe(arena);
 delete saved.arenaId;
 expect(W.restoreRoom(saved).arenaId).toBe(arena);
 saved.arenaId='training_village';
 expect(W.restoreRoom(saved).arenaId).toBe(arena);
 room.phase='ended';W.returnRoomToLobby(room,'Rematch');
 expect(room.arenaId).toBe(arena);
});
