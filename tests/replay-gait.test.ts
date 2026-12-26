import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayRecorder, sampleReplayAt } from '../src/replay.ts';
import { ArenaId, FighterStyleId } from '../src/types.ts';

function recording() {
  const recorder = new ReplayRecorder();
  recorder.start({ arenaId: ArenaId.TRAINING_VILLAGE, mode: 'arcade', difficulty: 'normal',
    styleId: FighterStyleId.BOXING, gamePack: 'hand_combat', playerName: 'A',
    playerGi: 0, playerWrap: 0, opponentName: 'B' });
  const fighter = { x: 0, z: 0, yaw: Math.PI / 2, hp: 100, maxHp: 100, chi: 0, guard: 0,
    anim: 'walk' as const, animP: 0, speed: 0.8, rounds: 0 };
  for (let i = 0; i < 12; i++) {
    recorder.recordStep(0.1, { round: 1, roundTimer: 60, banner: '', combo: 0, enemyCombo: 0,
      camZoom: 0, shake: 0,
      p1: { ...fighter, x: i * 0.2, moveX: 0, moveZ: i === 0 ? -0.8 : 0.8 },
      p2: { ...fighter, yaw: 0, x: i * 0.2, moveX: -0.8, moveZ: 0 } });
  }
  return recorder.finalize({ victory: true, playerRounds: 2, enemyRounds: 0, score: 100,
    hitsLanded: 0, hitsBlocked: 0, finalP1HpPct: 1 })!;
}

test('replays preserve and interpolate each fighter movement direction', () => {
  const replay = recording();
  const [a, b] = replay.keyframes;
  const middle = sampleReplayAt(replay, (a.t + b.t) / 2).frame;
  assert.ok(Math.abs(middle.p1.moveZ!) < 1e-6);
  assert.equal(middle.p2.moveX, -0.8);
  assert.equal(sampleReplayAt(replay, a.t).frame.p1.moveZ, -0.8);
  assert.equal(sampleReplayAt(replay, b.t).frame.p1.moveZ, 0.8);
});

test('older recordings recover forward and lateral gait from positions and yaw', () => {
  const replay = recording();
  for (const frame of replay.keyframes) {
    delete frame.p1.moveX; delete frame.p1.moveZ;
    delete frame.p2.moveX; delete frame.p2.moveZ;
  }
  for (const t of [replay.keyframes[0].t, 0.15, replay.keyframes.at(-1)!.t]) {
    const frame = sampleReplayAt(replay, t).frame;
    assert.ok(Math.abs(frame.p1.moveZ! - 0.8) < 1e-6);
    assert.ok(Math.abs(frame.p2.moveX! + 0.8) < 1e-6);
  }
});

test('legacy replay does not infer a gait across a round reset', () => {
  const replay = recording();
  for (const frame of replay.keyframes) { delete frame.p1.moveX; delete frame.p1.moveZ; }
  replay.keyframes[1].round = replay.keyframes[2].round = 2;
  replay.keyframes[1].p1.x = 8;
  replay.keyframes[2].p1.x = 8;
  assert.equal(sampleReplayAt(replay, 0).frame.p1.moveZ, 0);
});
