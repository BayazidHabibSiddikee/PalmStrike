import { expect, test } from 'bun:test';
import { ROUND_COUNTDOWN_SECONDS, advanceRoundCountdown, countdownLabel } from '../src/game/roundCountdown.ts';

test('3, 2, 1, fight at a full three seconds, independent of regular frame partition', () => {
  for (const hz of [20,30,60,120]) {
    let remaining=ROUND_COUNTDOWN_SECONDS;
    expect(countdownLabel(remaining)).toBe('3');
    for(let i=0;i<hz;i++) remaining=advanceRoundCountdown(remaining,1/hz);
    expect(countdownLabel(remaining)).toBe('2');
    for(let i=0;i<hz;i++) remaining=advanceRoundCountdown(remaining,1/hz);
    expect(countdownLabel(remaining)).toBe('1');
    for(let i=0;i<hz;i++) remaining=advanceRoundCountdown(remaining,1/hz);
    expect(remaining).toBe(0);
    expect(countdownLabel(remaining)).toBe('');
  }
});
test('zero/invalid timestep never advances a paused countdown, and expiry never goes negative',()=>{
  expect(advanceRoundCountdown(3,0)).toBe(3);
  expect(advanceRoundCountdown(3,-1)).toBe(3);
  expect(advanceRoundCountdown(3,NaN)).toBe(3);
  expect(advanceRoundCountdown(0.02,0.05)).toBe(0);
  expect(advanceRoundCountdown(0,0.5)).toBe(0);
  expect(countdownLabel(NaN)).toBe('');
});

test('actual Worker simulation functions freeze state and migrate older persisted rooms', async () => {
  // The pre-DurableObject simulation functions run in a plain JS harness only.
  // This is not a deployed Worker or Durable Object runtime test.
  const source = await Bun.file(new URL('../cloudflare/worker.js', import.meta.url)).text();
  const begin=source.indexOf('const CODE_CHARS');
  const end=source.indexOf('export class RoomHub');
  expect(begin).toBeGreaterThan(0);expect(end).toBeGreaterThan(begin);
  const {makeRoom,makeFighter,assignSpawns,resetFighter,stepRoom,serializeRoom,restoreRoom} =
    new Function(source.slice(begin,end)+'; return {makeRoom,makeFighter,assignSpawns,resetFighter,stepRoom,serializeRoom,restoreRoom};')();
  const room=makeRoom('LOCAL1','1v1','hand_combat','p1');
  room.fighters.set('p1',makeFighter({id:'p1',name:'One',styleId:'boxing'},'red'));
  room.fighters.set('p2',makeFighter({id:'p2',name:'Two',styleId:'boxing'},'blue'));
  assignSpawns(room);room.phase='fighting';room.roundCountdown=3;
  const p1=room.fighters.get('p1');
  p1.inputZ=1;
  const z=p1.z;
  for(let i=0;i<59;i++)stepRoom(room,.05);
  expect(room.roundCountdown).toBeGreaterThan(0);
  expect(room.roundTimer).toBe(99);
  expect(p1.z).toBe(z);
  stepRoom(room,.05);expect(room.roundCountdown).toBe(0);
  expect(room.roundTimer).toBe(99);
  expect(p1.z).toBe(z);
  stepRoom(room,.05);expect(room.roundTimer).toBeLessThan(99);
  p1.inputX=1;p1.inputZ=1;
  resetFighter(p1);expect([p1.inputX,p1.inputZ]).toEqual([0,0]);
  room.roundTransitionTimer=.05;room.redScore=1;
  stepRoom(room,.05);expect(room.roundNumber).toBe(2);
  expect(room.roundCountdown).toBe(3);expect(room.roundTimer).toBe(99);
  const saved=serializeRoom(room);expect(restoreRoom(saved).roundCountdown).toBe(3);
  delete saved.roundCountdown;expect(restoreRoom(saved).roundCountdown).toBe(0);
});

import { GamePhase } from '../src/types.ts';
import { GAME_PACKS } from '../src/platform/gamePack.ts';
import {chiAuraRatio} from '../src/game/chiCycle.ts';
import * as THREE from 'three';
test('actual game snapshot handler clears effects and snaps spawns only at new rounds/matches',async()=>{
  const text=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const start=text.indexOf('  private resetServerRoomPresentation('),end=text.indexOf('  private handleServerEvents(',start);
  const js=new Bun.Transpiler({loader:'ts'}).transformSync('class GameFixture { '+text.slice(start,end)+' }');
  const Fixture=new Function('GamePhase','GAME_PACKS','MAX_CHI','chiAuraRatio','STATIC_BETA',js+'; return GameFixture;')(GamePhase,GAME_PACKS,100,chiAuraRatio,false);
  const rig=()=>({root:{position:new THREE.Vector3(),rotation:{y:0},visible:false},setMoveState:()=>{},setChiAura:()=>{}});
  let clears=0,inputs=0,popups=0,lobbyOpens=0,cameraResets=0;
  const loaded:string[]=[];
  const game=Object.assign(new Fixture(),{
    arenaId:'training_village',loadArena(id:string){loaded.push(id);this.arenaId=id;},
    mode:'server_arena',phase:GamePhase.VICTORY,previousServerMatchId:'first',previousServerRound:2,
    score:999,hitsLanded:8,hitsBlocked:2,playerRounds:2,enemyRounds:0,playerDamageFlash:.8,camZoomBoost:5,
    playerRig:rig(),enemyRig:rig(),playerPos:new THREE.Vector3(4,0,4),enemyPos:new THREE.Vector3(-4,0,-4),
    remoteRigs:new Map([['b',rig()]]),remotePositions:new Map([['b',new THREE.Vector3(-4,0,-4)]]),
    fightCamera:{reset:()=>cameraResets++},
    packVfx:{clearServerSpells:()=>{},beginCastFrame:()=>{},clear:()=>clears++},
    particles:{clear:()=>{}},hud:{clearCombatPopups:()=>popups++,openServerLobby:()=>lobbyOpens++},practiceInput:{clear:()=>{}},
    applyStagedVrms:()=>{},cameraUsable:()=>true,releaseNetworkInput:()=>inputs++,triggerCallout:()=>{},
    clearRemoteRigs:()=>{},resetPositions:()=>{},
    sound:{playGong:()=>{},setAmbianceIntensity:()=>{}},pushHud:()=>{}
  });
  const fighters=[{id:'a',team:'red',x:0,z:1,yaw:Math.PI,hp:100,maxHp:100,chi:30,guard:0,ko:false},
    {id:'b',team:'blue',x:0,z:-1,yaw:0,hp:100,maxHp:100,chi:30,guard:0,ko:false}];
  const fresh={connected:true,phase:'fighting',mode:'1v1',gamePack:'sorcery_clash',arenaId:'frostbell_monastery',matchId:'second',
    roundNumber:1,roundCountdown:3,roundTransitionTimer:0,roundTimer:99,redScore:0,blueScore:0,
    selfId:'a',selfTeam:'red',fighters};
  game.handleServerRoomSnapshot(fresh);
  expect(loaded).toEqual(['frostbell_monastery']);
  expect(game.phase).toBe(GamePhase.PLAYING);expect(game.score).toBe(0);expect(game.playerRounds).toBe(0);
  expect(game.playerDamageFlash).toBe(0);expect(game.playerPos.toArray()).toEqual([0,0,1]);
  expect(game.remotePositions.get('b').toArray()).toEqual([0,0,-1]);expect([clears,inputs,popups,cameraResets]).toEqual([1,1,1,1]);
  game.score=60;game.handleServerRoomSnapshot({...fresh,roundCountdown:1});
  expect([clears,inputs,popups,cameraResets]).toEqual([1,1,1,1]);expect(game.score).toBe(60);
  game.handleServerRoomSnapshot({...fresh,arenaId:'sky_shrine',roundCountdown:1});
  expect(loaded).toEqual(['frostbell_monastery']);
  game.handleServerRoomSnapshot({...fresh,roundNumber:2,redScore:1});
  expect(game.score).toBe(60);expect(game.playerRounds).toBe(1);expect([clears,inputs,popups,cameraResets]).toEqual([2,2,2,2]);
  game.phase=GamePhase.VICTORY;game.cameraUsable=()=>false;
  game.handleServerRoomSnapshot({...fresh,matchId:'third'});
  expect(game.phase).toBe(GamePhase.PAUSED);expect(game.cameraPausePhase).toBe(GamePhase.PLAYING);
  game.phase=GamePhase.DEFEAT;
  game.handleServerRoomSnapshot({...fresh,matchId:'fourth',selfTeam:'spectator',selfId:'s'});
  expect(game.phase).toBe(GamePhase.PLAYING);expect(game.playerRig.root.visible).toBe(false);
  game.handleServerRoomSnapshot({...fresh,phase:'lobby',matchId:'cancelled',notice:'Match cancelled'});
  expect(game.phase).toBe(GamePhase.TITLE);expect(game.mode).toBe('solo');expect(lobbyOpens).toBe(1);
  game.handleServerRoomSnapshot({...fresh,phase:'lobby',matchId:'cancelled'});
  expect(lobbyOpens).toBe(1); // repeated lobby snapshot does not repeatedly open/refresh the UI
  game.handleServerRoomSnapshot({...fresh,matchId:'fifth'});
  expect(game.phase).toBe(GamePhase.PAUSED); // camera gate remains
  expect(loaded).toEqual(['frostbell_monastery']);
  game.handleServerRoomSnapshot({...fresh,connected:false,matchId:'fifth'});
  expect(game.phase).toBe(GamePhase.TITLE);expect(lobbyOpens).toBe(2);
});

import { combatFrameTiming, consumeImpactPause } from '../src/game/combatFrameTiming.ts';
test('visible local countdown remains three seconds at low FPS without simulating giant jumps',()=>{
  for(const hz of [5,10,15,20,30,60]){
    let remaining=3, motion=0;
    for(let frame=0;frame<hz*3;frame++){
      const timing=combatFrameTiming(1/hz,true,true);
      expect(timing.step).toBeLessThanOrEqual(.1);
      remaining=advanceRoundCountdown(remaining,timing.activeClock);
      motion+=timing.step;
      if(frame<hz*3-1)expect(remaining).toBeGreaterThan(0);
    }
    expect(remaining).toBe(0);
    if(hz>=10)expect(motion).toBeCloseTo(3,6);
    else expect(motion).toBeCloseTo(1.5,6);
  }
  expect(combatFrameTiming(20,true,false)).toEqual({step:0,activeClock:0});
  expect(combatFrameTiming(20,true,true)).toEqual({step:.1,activeClock:.25});
  expect(combatFrameTiming(.1,false,true).step).toBe(.05);
  expect(combatFrameTiming(NaN,true,true)).toEqual({step:0,activeClock:0});
});
test('impact freeze consumes actual elapsed time rather than an additional entire frame',()=>{
  expect(consumeImpactPause(.068,.1,.1).remaining).toBe(0);
  expect(consumeImpactPause(.068,.1,.1).step).toBeCloseTo(.032,8);
  expect(consumeImpactPause(.068,.03,.03).step).toBe(0);
  expect(consumeImpactPause(.038,.05,.05).step).toBeCloseTo(.012,8);
  expect(consumeImpactPause(.068,.2,.1).step).toBe(.1);
});

test('local combat attacks follow active elapsed time under camera contention but cannot precede input or leap across a stall',async()=>{
 const {localAttackElapsed}=await import('../src/game/combatFrameTiming.ts');
 expect(localAttackElapsed(1300,1000,.25)).toBe(.25);
 expect(localAttackElapsed(1300,1290,.25)).toBe(.01);
 expect(localAttackElapsed(980,1000,.25)).toBe(0);
 expect(localAttackElapsed(6000,1000,.25)).toBe(.25);
 expect(localAttackElapsed(1300,1000,0)).toBe(0);
});
