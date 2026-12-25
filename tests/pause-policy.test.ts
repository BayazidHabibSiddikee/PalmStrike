import test from 'node:test';
import assert from 'node:assert/strict';
import { GamePhase } from '../src/types.ts';
import { pauseOnFocusLoss, pauseReturnPhase } from '../src/game/pausePolicy.ts';

test('pause preserves training and exploration on resume', () => {
  assert.equal(pauseReturnPhase(GamePhase.TRAINING), GamePhase.TRAINING);
  assert.equal(pauseReturnPhase(GamePhase.EXPLORE), GamePhase.EXPLORE);
  assert.equal(pauseReturnPhase(GamePhase.PLAYING), GamePhase.PLAYING);
  assert.equal(pauseReturnPhase(GamePhase.ROUND_TRANSITION), GamePhase.ROUND_TRANSITION);
});

test('focus loss pauses local play while network matches stay live', () => {
  for (const mode of ['solo', 'arcade', 'daily', 'versus'] as const) {
    assert.equal(pauseOnFocusLoss(mode, GamePhase.PLAYING), true);
    assert.equal(pauseOnFocusLoss(mode, GamePhase.TITLE), false);
    assert.equal(pauseOnFocusLoss(mode, GamePhase.ROUND_TRANSITION), false);
  }
  for (const mode of ['online', 'server_arena'] as const) {
    assert.equal(pauseOnFocusLoss(mode, GamePhase.PLAYING), false);
  }
});
