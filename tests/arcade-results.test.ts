import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARENA_ORDER } from '../src/constants.ts';
import { completeArcadeStage, readArcadeCompletion, readCheckpoint, type ArcadeCheckpoint } from '../src/game/campaign.ts';
import { arcadeRoute } from '../src/game/arcadeRoute.ts';
import { getDefaultSave, loadSave, persistSave } from '../src/storage.ts';

test('a complete arcade run records each bout and the final result', () => {
  let run: ArcadeCheckpoint | null = { seed: 42, stage: 1, score: 0, difficulty: 'master' };
  let completed = null;
  for (let stage = 1; stage <= ARENA_ORDER.length; stage++) {
    assert.ok(run);
    const outcome = completeArcadeStage(run, stage * 500, 2, stage % 2);
    run = outcome.next;
    completed = outcome.completed;
    if (run) {
      assert.deepEqual(readCheckpoint(JSON.parse(JSON.stringify(run))), run);
      const route = arcadeRoute(run.stage, run.results);
      assert.equal(route[stage - 1].result?.points, 500);
      assert.equal(route[stage].result, undefined);
    }
  }
  assert.equal(run, null);
  assert.ok(completed);
  assert.equal(completed.score, 2000);
  assert.deepEqual(completed.results.map(result => result.points), [500, 500, 500, 500]);
  assert.deepEqual(readArcadeCompletion(completed), completed);
});

test('legacy checkpoints retain only recorded results and reject malformed entries', () => {
  const run = readCheckpoint({ seed: 1, stage: 3, score: 700, difficulty: 'normal', results: [
    { stage: 2, points: 300, playerRounds: 2, opponentRounds: 1 },
    { stage: 2, points: 99, playerRounds: 2, opponentRounds: 0 },
    { stage: 3, points: 100, playerRounds: 2, opponentRounds: 0 },
    { stage: 1, points: -1, playerRounds: 2, opponentRounds: 0 },
  ] });
  assert.deepEqual(run?.results, [{ stage: 2, points: 300, playerRounds: 2, opponentRounds: 1 }]);
  assert.equal(readArcadeCompletion({ seed: -1, difficulty: 'normal', score: 1 }), null);
  const final = completeArcadeStage({ seed: 1, stage: 4, score: 900, difficulty: 'normal' }, 1200, 2, 0);
  assert.deepEqual(final.completed?.results.map(result => result.stage), [4]);
});

test('completed arcade results survive save reload without changing legacy progression', () => {
  let stored = JSON.stringify({ wins: 7, arcadeClears: 2 });
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
    getItem: () => stored, setItem: (_: string, json: string) => { stored = json; },
  } } });
  try {
    const save = loadSave();
    assert.equal(save.lastArcade, null);
    const completed = completeArcadeStage({ seed: 3, stage: 4, score: 500, difficulty: 'easy' }, 800, 2, 1).completed;
    persistSave({ ...getDefaultSave(), ...save, lastArcade: completed });
    assert.deepEqual(loadSave().lastArcade, completed);
    assert.equal(loadSave().wins, 7);
    assert.equal(loadSave().arcadeClears, 2);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
