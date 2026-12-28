import { expect, test } from 'bun:test';
import { LocalPracticeInput, practiceActive, practiceKey } from '../src/input/localPractice.ts';
import { GamePhase, MoveType } from '../src/types.ts';

test('practice movement accepts keyboard/touch ownership, normalizes diagonals, and cancels opposite directions',()=>{
  const p=new LocalPracticeInput();
  p.press('key:KeyW',practiceKey('KeyW')!);
  p.press('pointer:1','forward');
  p.press('key:KeyD','right');
  let r=p.poll(1,true);
  expect(r.moveX).toBeCloseTo(Math.SQRT1_2);expect(r.moveZ).toBeCloseTo(Math.SQRT1_2);
  p.release('key:KeyW');expect(p.poll(2,true).moveZ).toBeCloseTo(Math.SQRT1_2);
  p.release('pointer:1');expect(p.poll(3,true).moveZ).toBe(0);
  p.press('pointer:2','left');expect(p.poll(4,true).moveX).toBe(0);
  p.clear();expect(p.poll(5,true).moveX).toBe(0);
});

test('practice attacks are bounded edges, not repeat fire; hold guard and cancellation are independent',()=>{
  const p=new LocalPracticeInput();
  p.press('key:KeyJ','jab');p.press('key:KeyJ','jab');
  p.press('pointer:1','block');p.press('pointer:2','guard');
  let r=p.poll(10,true);
  expect(r.actions.map(a=>a.action)).toEqual([MoveType.LEFT_PUNCH]);
  expect(r.actions[0].sourceId).toBe('local-practice');
  expect(r.guardHeld).toBe(true);expect(r.strongGuardHeld).toBe(true);
  expect(p.poll(11,true).actions).toEqual([]);
  p.release('pointer:1');expect(p.poll(12,true).guardHeld).toBe(false);
  p.release('key:KeyJ');p.press('key:KeyJ','jab');
  expect(p.poll(13,false).actions).toEqual([]);
  expect(p.poll(14,true).strongGuardHeld).toBe(false);
  for(let i=0;i<100;i++){p.press('p'+i,'heavy');p.release('p'+i);}
  expect(p.poll(15,true).actions).toHaveLength(8);
  expect(practiceKey('KeyH')).toBeUndefined();
  expect(practiceKey('toString')).toBeUndefined();
});

test('controls never activate in online, arcade, daily, replay, pause, or normal gesture training',()=>{
  for(const mode of ['solo','arcade','versus','online','daily','server_arena'] as const)
    for(const phase of Object.values(GamePhase))
      expect(practiceActive(true,phase,mode,false)).toBe(mode==='solo' && phase===GamePhase.TRAINING);
  expect(practiceActive(false,GamePhase.TRAINING,'solo',false)).toBe(false);
  expect(practiceActive(true,GamePhase.TRAINING,'solo',true)).toBe(false);
});

test('actual match entry and resume allow only manual solo training without a camera',async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const start=source.slice(source.indexOf('  private startMatch('),source.indexOf('  private announceRoundFight('))
    .replace('private startMatch(targetPhase: GamePhase, manual = false): void','function startMatch(targetPhase, manual = false)');
  const resume=source.slice(source.indexOf('  private resumeManualPractice('),source.indexOf('  private handleKeyDown('))
    .replace('private resumeManualPractice(): boolean','function resumeManualPractice()');
  const methods=new Function('GamePhase','MAX_CHI','ROUND_COUNTDOWN_SECONDS',start+resume+'return {startMatch,resumeManualPractice};')(GamePhase,100,3);
  let requested=0, resets=0, stopped=0;
  const state:any={mode:'solo',phase:GamePhase.TITLE,cameraStatus:'off',practiceInput:new LocalPracticeInput(),
    applyStagedVrms:()=>{},cameraUsable:()=>false,practiceRoomBusy:()=>false,requestCameraThen:()=>requested++,clearRemoteRigs:()=>{},resetRoundState:()=>resets++,
    playerRig:{root:{}},enemyRig:{root:{}},sound:{setAmbianceIntensity:()=>{}},
    replayRecorder:{stop:()=>stopped++},triggerCallout:()=>{},pushHud:()=>{},...methods};
  state.startMatch(GamePhase.TRAINING,true);
  expect(state.phase).toBe(GamePhase.TRAINING);expect(state.manualPractice).toBe(true);
  expect(state.playerChi).toBe(100);expect(requested).toBe(0);expect(stopped).toBe(1);expect(resets).toBe(1);
  state.practiceInput.press('p','guard');state.phase=GamePhase.PAUSED;
  expect(state.resumeManualPractice()).toBe(true);expect(state.phase).toBe(GamePhase.TRAINING);
  expect(state.practiceInput.poll(1,true).strongGuardHeld).toBe(false);
  state.startMatch(GamePhase.PLAYING);
  expect(requested).toBe(1);expect(state.manualPractice).toBe(false);
  state.mode='online';state.startMatch(GamePhase.TRAINING,true);
  expect(requested).toBe(2);expect(state.manualPractice).toBe(false);
  state.mode='solo';state.practiceRoomBusy=()=>true;state.startMatch(GamePhase.TRAINING,true);
  expect(resets).toBe(1);
});
