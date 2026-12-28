// End-to-end local protocol check using the actual game's client, not a mocked room.
// No external endpoint, credentials, camera, model API or billable service.
import { AuthoritativeRoomClient, type AuthRoomSnapshot, type AuthCombatEvent } from '../src/authoritativeClient.ts';
import { FighterStyleId, MoveType } from '../src/types.ts';
import assert from 'node:assert/strict';

const portProbe = Bun.serve({hostname:'127.0.0.1',port:0,fetch:()=>new Response('')});
const port = portProbe.port;
portProbe.stop(true);
const base = `http://127.0.0.1:${port}`;
const server = Bun.spawn([process.execPath, 'server.ts'], {
  env: {...process.env, PORT:String(port), NODE_ENV:'production'},
  stdout:'inherit', stderr:'inherit',
});
const clients: AuthoritativeRoomClient[] = [];
const observedEvents: AuthCombatEvent[] = [];
const eventsByClient=new Map<AuthoritativeRoomClient,AuthCombatEvent[]>();
const sleep = (ms:number) => Bun.sleep(ms);
async function waitUntil<T>(get:()=>T|false|null|undefined, label:string, timeout=8000):Promise<T> {
  const deadline=performance.now()+timeout;
  while(performance.now()<deadline) {
    const item=get(); if(item) return item;
    await sleep(35);
  }
  throw Error('Timed out: '+label);
}
function makeClient() {
  const history:AuthCombatEvent[]=[];
  const c=new AuthoritativeRoomClient(()=>{},events=>{observedEvents.push(...events);history.push(...events);},base);
  eventsByClient.set(c,history);clients.push(c); return c;
}
function input(c:AuthoritativeRoomClient, action=MoveType.NONE, moveZ=0, blocking=false) {
  c.sendInput({moveX:0,moveZ,action,pressed:action!==MoveType.NONE,blocking,strongGuard:false});
}
function fighter(s:AuthRoomSnapshot,id:string) {return s.fighters.find(f=>f.id===id)!;}
const opts={mode:'1v1' as const,gamePack:'hand_combat' as const,styleId:FighterStyleId.BOXING};
try {
  let healthy=false;
  for(let i=0;i<100;i++) {
    try {const r=await fetch(base+'/api/health');if(r.ok){healthy=true;break;}} catch {}
    await sleep(50);
  }
  assert(healthy,'Production server must start');
  const host=makeClient(),guest=makeClient(),spectator=makeClient();
  host.connectAndJoin({...opts,action:'create',name:'Local Red'});
  const lobby=await waitUntil(()=>{const s=host.getSnapshot();return s.connected&&s.fighters.length===1?s:false},'host query handshake');
  assert.equal(lobby.phase,'lobby');assert(lobby.roomCode);
  host.startRoomMatch();
  await waitUntil(()=>host.getSnapshot().error.includes('At least two'),'single player start refusal');
  guest.connectAndJoin({...opts,action:'join',roomCode:lobby.roomCode,name:'Local Blue'});
  await waitUntil(()=>guest.getSnapshot().connected&&host.getSnapshot().fighters.length===2,'second real client joins');
  const red=host.getSnapshot().selfId,blue=guest.getSnapshot().selfId;
  assert.notEqual(red,blue);
  assert.equal(host.getSnapshot().selfTeam,'red');assert.equal(guest.getSnapshot().selfTeam,'blue');
  guest.startRoomMatch();await sleep(250);assert.equal(host.getSnapshot().phase,'lobby');
  spectator.connectAndJoin({...opts,action:'join',roomCode:lobby.roomCode,name:'Local spectator',spectate:true});
  await waitUntil(()=>spectator.getSnapshot().selfTeam==='spectator'&&host.getSnapshot().spectatorCount===1,'spectator joins');
  host.startRoomMatch();
  const first=await waitUntil(()=>{const s=host.getSnapshot();return s.phase==='fighting'&&s.roundCountdown>0?s:false},'authoritative countdown starts');
  assert(first.roundCountdown>=2.7);
  const frozenTimer=first.roundTimer, start=performance.now();
  while(performance.now()-start<850){
    input(host,MoveType.HEAVY_STRIKE,1);input(guest,MoveType.HEAVY_STRIKE,1);input(spectator,MoveType.HEAVY_STRIKE,1);
    await sleep(100);
  }
  const held=host.getSnapshot();
  assert(held.roundCountdown>0);
  assert.equal(held.roundTimer,frozenTimer);
  for(const id of [red,blue]){
    assert.equal(fighter(held,id).hp,100);
    assert.equal(fighter(held,id).move,MoveType.NONE);
    assert.equal(fighter(held,id).x,fighter(first,id).x);
    assert.equal(fighter(held,id).z,fighter(first,id).z);
  }
  await waitUntil(()=>host.getSnapshot().roundCountdown===0&&guest.getSnapshot().roundCountdown===0,'countdown completes');
  assert(performance.now()-start>=2600,'Countdown must last about three seconds');
  // No buffered attack or movement from the ready period.
  await sleep(200);
  assert.equal(fighter(host.getSnapshot(),blue).hp,100);
  assert.equal(fighter(host.getSnapshot(),red).z,fighter(first,red).z);
  console.log('PASS: room creation/join, host-only start, spectator, three-second frozen countdown');

  let sawRound2=false, sawRound2Countdown=false;
  const endDeadline=performance.now()+42000;
  while(performance.now()<endDeadline) {
    const s=host.getSnapshot();
    if(s.phase==='ended') break;
    if(s.roundNumber===2) {
      sawRound2=true;
      if(s.roundCountdown>0) {
        sawRound2Countdown=true;
        assert.equal(s.roundTimer,99);
        assert.equal(fighter(s,blue).hp,100);
      }
    }
    // Regular normalized virtual game inputs; authoritative server computes hits.
    input(host,MoveType.HEAVY_STRIKE,1);
    await sleep(100);
  }
  const final=await waitUntil(()=>{const s=host.getSnapshot();return s.phase==='ended'?s:false},'host receives terminal match state',3000);
  await waitUntil(()=>guest.getSnapshot().phase==='ended'&&spectator.getSnapshot().phase==='ended','both other clients receive terminal state');
  assert(sawRound2&&sawRound2Countdown);
  assert.equal(final.redScore,2);assert.equal(final.blueScore,0);
  assert(final.winnerText.includes('RED'));
  assert(observedEvents.some(e=>e.kind==='hit'));assert(observedEvents.some(e=>e.kind==='ko'));
  assert.equal(guest.getSnapshot().winnerText,final.winnerText);
  console.log('PASS: virtual combat, KO, round-two countdown/reset, best-of-three win and final sync on all three clients');
  clients.forEach(c=>c.disconnect());
  // Exercise alternate packs and room modes against the same entry point.
  for (const [gamePack,mode] of [['sword_duel','1v1'],['wrestling_brawl','4v4'],['sorcery_clash','royale']] as const) {
    const a=makeClient(),b=makeClient();
    a.connectAndJoin({...opts,gamePack,mode,action:'create',name:'Pack A'});
    const opened=await waitUntil(()=>a.getSnapshot().connected&&a.getSnapshot().fighters.length===1?a.getSnapshot():false,'pack room creation');
    b.connectAndJoin({...opts,gamePack,mode,action:'join',roomCode:opened.roomCode,name:'Pack B'});
    await waitUntil(()=>b.getSnapshot().connected&&a.getSnapshot().fighters.length===2,'pack room join');
    assert.equal(a.getSnapshot().gamePack,gamePack);
    assert.equal(b.getSnapshot().mode,mode);
    a.startRoomMatch();
    await waitUntil(()=>a.getSnapshot().roundCountdown>0,'pack countdown');
    await waitUntil(()=>a.getSnapshot().roundCountdown===0,'pack active');
    const until=performance.now()+7000;
    const opponentId=b.getSnapshot().selfId;
    if(gamePack==='sorcery_clash'){
      // Start within the existing Rune Shatter cast range, before any HP loss.
      input(a,MoveType.NONE,1);
      await waitUntil(()=>{const snap=a.getSnapshot(),me=fighter(snap,snap.selfId),rival=fighter(snap,opponentId);return Math.hypot(me.x-rival.x,me.z-rival.z)<2.8;},'move into spell cast range');
      input(a,MoveType.HEAVY_STRIKE,0);
      let spellId:number|undefined;
      await waitUntil(()=>{
        const snap=a.getSnapshot();
        const spell=snap.spells.find(s=>s.ownerId===snap.selfId&&s.targetId===opponentId&&s.move===MoveType.HEAVY_STRIKE);
        if(!spell)return false;
        assert.equal(fighter(snap,opponentId).hp,100);
        spellId=spell.id;return true;
      },'visible authoritative spell before damage');
      await waitUntil(()=>b.getSnapshot().spells.some(x=>x.id===spellId),'remote client receives same spell');
      await waitUntil(()=>fighter(a.getSnapshot(),opponentId).hp<100,'authoritative spell impact');
      const sameImpact=(client:AuthoritativeRoomClient)=>eventsByClient.get(client)?.find(e=>e.targetId===opponentId&&e.kind==='hit'&&e.spell===MoveType.HEAVY_STRIKE);
      const event=await waitUntil(()=>sameImpact(a),'caster receives spell identity');
      const remoteEvent=await waitUntil(()=>sameImpact(b),'opponent receives spell identity');
      assert.equal(event.id,remoteEvent.id);assert.equal(event.spell,remoteEvent.spell);
      console.log('PASS: both actual clients receive synchronized flight and confirmed Rune Shatter impact identity');
    }
    while(performance.now()<until&&fighter(a.getSnapshot(),opponentId).hp===100) {
      input(a,MoveType.HEAVY_STRIKE,1);
      await sleep(110);
    }
    assert(fighter(a.getSnapshot(),opponentId).hp<100,`No hit in ${gamePack}/${mode}`);
    await waitUntil(()=>fighter(b.getSnapshot(),opponentId)?.hp<100,'pack synchronized damage');
    console.log(`PASS: ${gamePack} in ${mode} room, countdown and synchronized damage`);
    a.disconnect();b.disconnect();
  }
  let clean=false;
  for(let i=0;i<80;i++) {
    const r=await fetch(base+'/api/health');
    if((await r.json() as {rooms:number}).rooms===0){clean=true;break;}
    await sleep(50);
  }
  assert(clean,'Empty room should be removed');
  console.log('PASS: disconnected room cleanup');
} finally {
  clients.forEach(c=>c.dispose());
  server.kill();
  await server.exited;
}
