import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARENA_ORDER, ARENAS } from '../src/constants.ts';
import { arcadeRoute, completedArcadeRoute } from '../src/game/arcadeRoute.ts';

test('arcade route identifies cleared, current and upcoming stages in arena order', () => {
  const route = arcadeRoute(3);
  assert.deepEqual(route.map(stage => stage.id), ARENA_ORDER);
  assert.deepEqual(route.map(stage => stage.status), ['complete', 'complete', 'current', 'upcoming']);
  for (const stage of route) {
    assert.equal(stage.arena, ARENAS[stage.id].name);
    assert.equal(stage.opponent, ARENAS[stage.id].opponentName);
  }
});

test('a new or invalid route begins at the first stage', () => {
  for (const stage of [undefined, 0, -1, 5, 1.5, NaN]) {
    assert.deepEqual(arcadeRoute(stage).map(entry => entry.status), ['current', 'upcoming', 'upcoming', 'upcoming']);
  }
  assert.deepEqual(arcadeRoute(4).map(entry => entry.status), ['complete', 'complete', 'complete', 'current']);
});

test('route previews reflect the same bounded tactical levels used by opponents', () => {
  assert.deepEqual(arcadeRoute(1, [], 'normal').map(stage => stage.tacticalLevel), [1, 2, 2.5, 3]);
  assert.deepEqual(arcadeRoute(1, [], 'easy').map(stage => stage.tacticalLevel), [0, 1, 1.5, 2]);
  assert.deepEqual(arcadeRoute(1, [], 'legend').map(stage => stage.tacticalLevel), [3, 3, 3, 3]);
});

test('completed runs retain every stage and distinguish missing historical results', () => {
  const route = completedArcadeRoute({ seed: 7, difficulty: 'master', score: 900,
    results: [{ stage: 1, points: 400, playerRounds: 2, opponentRounds: 1 }] });
  assert.deepEqual(route.map(stage => stage.status), ARENA_ORDER.map(() => 'complete'));
  assert.deepEqual(route[0].result, { stage: 1, points: 400, playerRounds: 2, opponentRounds: 1 });
  assert.equal(route[1].result, undefined);
  assert.deepEqual(route.map(stage => stage.tacticalLevel), arcadeRoute(1, [], 'master').map(stage => stage.tacticalLevel));
});
