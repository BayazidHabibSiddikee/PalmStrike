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
