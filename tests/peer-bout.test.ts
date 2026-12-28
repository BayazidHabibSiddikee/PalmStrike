import { test, expect } from 'bun:test';
import { PeerBout } from '../src/game/peerBout.ts';
import { MultiplayerManager, type NetMessage } from '../src/multiplayer.ts';
import { ArenaId, FighterStyleId, MoveType } from '../src/types.ts';

const ID='1234567890abcdef1234567890abcdef', NEXT='aaaa567890abcdef1234567890abcdef';
function prepare() {
  const host=new PeerBout(),guest=new PeerBout();
  const msg=host.beginHost('guest',ArenaId.DARK_ARENA,'sorcery_clash',ID);
  expect(guest.acceptOffer('host',msg)).toBe(true);
  return {host,guest,msg};
}
test('peer readiness is explicit and only the invited active peer can start countdown',()=>{
  const {host,guest,msg}=prepare();
  expect(host.setHostClock(1,'countdown',3)).toBeNull();
  expect(host.canFight).toBe(false);expect(guest.canFight).toBe(false);
  expect(guest.pendingGuestReady).toBe(true);
  expect(guest.acceptOffer('host',msg)).toBe(false);
  const ready=guest.guestReady()!;
  expect(host.acceptReady('queued',ready)).toBe(false);
  expect(host.acceptReady('guest',{...ready,boutId:NEXT})).toBe(false);
  expect(host.acceptReady('guest',ready)).toBe(true);
  expect(host.acceptReady('guest',ready)).toBe(false);
  expect(guest.guestReady()).toBeNull();
  const first=host.setHostClock(1,'countdown',3)!;
  expect(guest.acceptClock('host',first)).toBe(true);
  expect(guest.countdown).toBe(3);
  expect(guest.stamp()).toBeNull();expect(host.stamp()).toBeNull();
});
test('guest does not release inputs until host says fight; previous clock and rounds fail closed',()=>{
  const {host,guest}=prepare();
  host.acceptReady('guest',guest.guestReady()!);
  const count=host.setHostClock(1,'countdown',3)!;
  const almost=host.setHostClock(1,'countdown',.1)!;
  const go=host.setHostClock(1,'fighting',0)!;
  expect(guest.acceptClock('host',count)).toBe(true);
  expect(guest.acceptClock('host',almost)).toBe(true);
  expect(guest.canFight).toBe(false);
  expect(guest.acceptClock('queued',go)).toBe(false);
  expect(guest.acceptClock('host',go)).toBe(true);
  expect(guest.acceptClock('host',almost)).toBe(false);
  expect(guest.stamp()).toEqual({boutId:ID,roundNumber:1});
  expect(host.acceptAction('guest',{boutId:ID,roundNumber:1,sequence:1})).toBe(true);
  expect(host.acceptAction('guest',{boutId:ID,roundNumber:1,sequence:1})).toBe(false);
  const end=host.setHostClock(1,'round_end')!;
  expect(guest.acceptClock('host',end)).toBe(true);
  expect(guest.canFight).toBe(false);
  const next=host.setHostClock(2,'countdown',3)!;
  expect(guest.acceptClock('host',next)).toBe(true);
  expect(host.acceptAction('guest',{boutId:ID,roundNumber:1,sequence:2})).toBe(false);
  const go2=host.setHostClock(2,'fighting')!;
  expect(guest.acceptClock('host',go2)).toBe(true);
  expect(host.acceptAction('guest',{boutId:ID,roundNumber:1,sequence:3})).toBe(false);
  expect(host.acceptAction('guest',{boutId:ID,roundNumber:2,sequence:4})).toBe(true);
});
test('paused and terminal host state gate guest; rematch uses new identity',()=>{
  const {host,guest}=prepare();host.acceptReady('guest',guest.guestReady()!);
  const go=host.setHostClock(1,'fighting')!;
  guest.acceptClock('host',go);
  guest.acceptClock('host',host.setHostClock(1,'paused')!);
  expect(guest.canFight).toBe(false);
  guest.acceptClock('host',host.setHostClock(1,'fighting')!);
  expect(guest.canFight).toBe(true);
  const final=host.setHostClock(1,'ended')!;
  expect(guest.acceptClock('host',final)).toBe(true);
  expect(guest.acceptClock('host',go)).toBe(false);
  expect(host.setHostClock(1,'fighting')).toBeNull();
  const offer=host.beginHost('guest',ArenaId.SKY_SHRINE,'hand_combat',NEXT);
  expect(guest.acceptOffer('host',offer)).toBe(true);
  expect(host.acceptReady('guest',{type:'bout_ready',boutId:ID})).toBe(false);
  expect(guest.acceptClock('host',final)).toBe(false);
  guest.clear();host.clear();expect(guest.canFight).toBe(false);
});
test('reject malformed host clock and actions, including forged future round',()=>{
  const {host,guest}=prepare();host.acceptReady('guest',guest.guestReady()!);
  const clock=host.setHostClock(1,'countdown',3)!;
  for(const bad of [{...clock,countdown:NaN},{...clock,countdown:8},{...clock,roundNumber:8},
      {...clock,roundPhase:'fighting' as const,countdown:2},{...clock,syncSequence:-1}]) {
    expect(guest.acceptClock('host',bad)).toBe(false);
  }
  expect(guest.acceptClock('host',clock)).toBe(true);
  expect(host.acceptAction('guest',{boutId:ID,roundNumber:1,sequence:2})).toBe(false);
});
type FakeChannel = {readyState:'open';onmessage?: (event:{data:string})=>void;send:(data:string)=>void;close:()=>void};
test('real MultiplayerManager routing on in-memory ordered channels excludes queued players and stale packets',()=>{
  const hostReceived:NetMessage[]=[],guestReceived:NetMessage[]=[],queuedReceived:NetMessage[]=[];
  const host=new MultiplayerManager((m,id)=>{
    hostReceived.push(m);
    if(m.type==='bout_ready')host.bout.acceptReady(id!,m);
  },()=>{});
  const guest=new MultiplayerManager((m,id)=>{
    guestReceived.push(m);
    if(m.type==='bout_prepare')guest.bout.acceptOffer(id!,m);
    if(m.type==='state_sync')guest.bout.acceptClock(id!,m);
  },()=>{});
  const queued=new MultiplayerManager(m=>queuedReceived.push(m),()=>{});
  host.role='host';guest.role=queued.role='guest';
  host.status=guest.status=queued.status='connected';
  const links:Record<string,FakeChannel>={};
  function pair(left:MultiplayerManager,leftKey:string,right:MultiplayerManager,rightKey:string) {
    const a:FakeChannel={readyState:'open',close(){},send(data){b.onmessage?.({data});}};
    const b:FakeChannel={readyState:'open',close(){},send(data){a.onmessage?.({data});}};
    const link=(id:string,dc:FakeChannel)=>({id,dc,pc:{},name:id,styleId:FighterStyleId.BOXING,wins:0,rttMs:0,ready:false,mode:'token'});
    for(const [manager,id,dc] of [[left,leftKey,a],[right,rightKey,b]] as const) {
      const internals=manager as any,l=link(id,dc);
      internals.peers.set(id,l);internals.bindChannelEvents(l,dc);
    }
    links[leftKey]=a;links[rightKey+leftKey]=b;
  }
  pair(host,'guest',guest,'host');pair(host,'queued',queued,'host');
  (host as any).guestOrder=['guest','queued'];
  const offer=host.bout.beginHost('guest',ArenaId.DARK_ARENA,'hand_combat',ID);
  host.send(offer,'guest');
  expect(guestReceived.map(m=>m.type)).toEqual(['bout_prepare']);
  expect(queuedReceived).toHaveLength(0);
  // A queued client may submit malformed/forged raw traffic, never a ready state.
  links.queued.onmessage!({data:JSON.stringify({type:'bout_ready',boutId:ID})});
  expect(hostReceived).toHaveLength(0);
  const ready=guest.bout.guestReady()!;
  guest.send(ready,'host');
  expect(host.bout.ready).toBe(true);
  const payload={type:'state_sync' as const,p1Hp:100,p2Hp:100,p1Chi:25,p2Chi:25,p1Guard:0,p2Guard:0,
    p1Rounds:0,p2Rounds:0,roundTimer:99,p1Pos:[0,0,1] as [number,number,number],p2Pos:[0,0,-1] as [number,number,number],
    p1Combo:0,p2Combo:0,p1Finisher:false,p2Finisher:false,banner:''};
  const first=host.bout.setHostClock(1,'countdown',3)!;
  host.send({...payload,...first},'guest');
  guest.sendAction(MoveType.HEAVY_STRIKE,{x:0,y:0,z:1},0,true);
  expect(hostReceived.map(m=>m.type)).toEqual(['bout_ready']);
  const go=host.bout.setHostClock(1,'fighting')!;
  host.send({...payload,...go},'guest');
  guest.sendAction(MoveType.LEFT_PUNCH,{x:0,y:0,z:1},0,true);
  expect(hostReceived.map(m=>m.type)).toEqual(['bout_ready','combat_action']);
  host.sendAction(MoveType.RIGHT_PUNCH,{x:0,y:0,z:-1},0,true);
  expect(guestReceived.some(m=>m.type==='combat_action')).toBe(true);
  expect(queuedReceived).toHaveLength(0);
  // Raw stale, queued, invalid pose and legacy start cannot reach the game.
  const before=hostReceived.length;
  for(const [channel,data] of [
    [links.queued,{type:'combat_action',boutId:ID,roundNumber:1,sequence:9,action:'left_punch',pressed:true,position:[0,0,0],rotation:0}],
    [links.guest,{type:'combat_action',boutId:NEXT,roundNumber:1,sequence:8,action:'left_punch',pressed:true,position:[0,0,0],rotation:0}],
    [links.guest,{type:'pose',boutId:ID,roundNumber:1,position:[0,0,Infinity],rotation:0}],
    [links.queued,{type:'start_match'}],
  ] as const) channel.onmessage!({data:JSON.stringify(data)});
  expect(hostReceived).toHaveLength(before);
  host.bout.setHostClock(1,'round_end');
  guest.sendAction(MoveType.LEFT_PUNCH,{x:0,y:0,z:1},0,true);
  expect(hostReceived).toHaveLength(before);
});
