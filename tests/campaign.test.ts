import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA_ORDER } from '../src/constants.ts';
import { advanceArcade, arcadeLoadout, readCheckpoint, type ArcadeCheckpoint } from '../src/game/campaign.ts';
import { chooseStageWeapon, WEAPON_ORDER } from '../src/platform/weaponRegistry.ts';
import { ReplayRecorder, sampleReplayAt } from '../src/replay.ts';
import { applyUnlocks, getDefaultSave, loadSave, persistSave } from '../src/storage.ts';

const run: ArcadeCheckpoint = { seed: 123, stage: 2, score: 1700, difficulty: 'master', playerWeapon: WEAPON_ORDER[1] };

test('legacy saves keep progression even with a malformed checkpoint', () => {
  let stored = JSON.stringify({ wins: 7, arcadeClears: 2, unlockedArenas: ARENA_ORDER });
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
    getItem: () => stored, setItem: (_: string, json: string) => { stored = json; },
  } } });
  try {
    const save = loadSave();
    assert.equal(save.arcadeRun, null);
    assert.equal(save.wins, 7);
    persistSave({ ...save, arcadeRun: run });
    assert.deepEqual(loadSave().arcadeRun, run);
    for (const invalid of [{ stage: 0 }, { stage: 5 }, { seed: -1 }, { score: -1 }, { difficulty: 'broken' }]) {
      stored = JSON.stringify({ ...save, arcadeRun: { ...run, ...invalid } });
      assert.equal(loadSave().arcadeRun, null);
      assert.equal(loadSave().arcadeClears, 2);
      assert.deepEqual(loadSave().unlockedArenas, ARENA_ORDER);
    }
    assert.equal(readCheckpoint({ ...run, playerWeapon: 'unknown' })?.playerWeapon, undefined);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('each victory unlocks the next arena only once', () => {
  const save = getDefaultSave();
  for (save.wins = 0; save.wins <= 4; save.wins++) {
    applyUnlocks(save);
    assert.deepEqual(save.unlockedArenas, ARENA_ORDER.slice(0, save.wins + 1));
    assert.deepEqual(applyUnlocks(save), []);
  }
});

test('retry reproduces the stage, score and weapon while victory advances to a new style', () => {
  const swords = new Set();
  for (let seed = 0; seed < 128; seed++) {
    let checkpoint: ArcadeCheckpoint | null = { ...run, stage: 1, score: 0, seed };
    let previous = '';
    for (const [i, arena] of ARENA_ORDER.entries()) {
      assert.ok(checkpoint);
      const retry = readCheckpoint(JSON.parse(JSON.stringify(checkpoint)))!;
      assert.deepEqual(retry, checkpoint);
      assert.equal(retry.score, i * 400);
      const loadout = arcadeLoadout(retry);
      assert.deepEqual(loadout, arcadeLoadout(checkpoint));
      assert.equal(loadout.arena, arena);
      assert.notEqual(loadout.pack, previous);
      previous = loadout.pack;
      if (i === 1) {
        assert.equal(loadout.pack, 'sword_duel');
        swords.add(chooseStageWeapon(arena, seed, 0));
        assert.notEqual(chooseStageWeapon(arena, seed, 0), chooseStageWeapon(arena, seed, 1));
      }
      checkpoint = advanceArcade(retry, retry.score + 400);
      assert.equal(checkpoint?.playerWeapon, undefined);
    }
    assert.equal(checkpoint, null);
  }
  assert.equal(swords.size, WEAPON_ORDER.length);
});

test('replay seeks preserve sword swaps and support old recordings', () => {
  const recorder = new ReplayRecorder();
  recorder.start({ arenaId: ARENA_ORDER[1], mode: 'arcade', difficulty: 'normal',
    styleId: getDefaultSave().selectedStyle, gamePack: 'sword_duel', playerName: 'A',
    playerGi: 0, playerWrap: 0, opponentName: 'B' });
  const fighter = { x: 0, z: 0, yaw: 0, hp: 100, maxHp: 100, chi: 0, guard: 0,
    anim: 'idle' as const, animP: 0, speed: 0, rounds: 0 };
  for (let i = 0; i < 12; i++) {
    recorder.recordStep(0.1, { round: 1, roundTimer: 60, banner: '', combo: 0, enemyCombo: 0,
      camZoom: 0, shake: 0, p1: { ...fighter, weaponId: WEAPON_ORDER[Number(i >= 5)] },
      p2: { ...fighter, weaponId: WEAPON_ORDER[1] } });
  }
  const replay = recorder.finalize({ victory: true, playerRounds: 2, enemyRounds: 0, score: 100,
    hitsLanded: 1, hitsBlocked: 0, finalP1HpPct: 1 })!;
  assert.equal(sampleReplayAt(replay, 0.6).frame.p1.weaponId, WEAPON_ORDER[1]);
  assert.equal(sampleReplayAt(replay, 0.59).frame.p1.weaponId, WEAPON_ORDER[0]);
  assert.equal(sampleReplayAt(replay, 0.59).frame.p2.weaponId, WEAPON_ORDER[1]);
  for (const frame of replay.keyframes) delete frame.p1.weaponId;
  assert.equal(sampleReplayAt(replay, 0.59).frame.p1.weaponId, undefined);
});
