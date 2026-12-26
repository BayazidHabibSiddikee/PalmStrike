import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trainingGuide } from '../src/game/trainingGuide.ts';

const empty = { leftPunch: false, rightPunch: false, block: false, strongGuard: false, special: false };

test('training guide follows unfinished drills and explains special charge', () => {
  assert.deepEqual(trainingGuide(empty, 65, 100), {
    completed: 0, total: 5, next: 'leftPunch', instruction: 'Move your left fist forward to jab.',
  });
  const partial = { ...empty, leftPunch: true, rightPunch: true, block: true, strongGuard: true };
  assert.match(trainingGuide(partial, 99, 100).instruction, /charge your special/);
  assert.match(trainingGuide(partial, 100, 100).instruction, /Raise both fists/);
  const complete = trainingGuide({ ...partial, special: true }, 0, 100);
  assert.equal(complete.completed, 5);
  assert.equal(complete.next, null);
  assert.match(complete.instruction, /All drills complete/);
});

test('keyboard training explains the active controls', () => {
  assert.equal(trainingGuide(empty, 0, 100, true).instruction, 'Press J to jab.');
  assert.equal(trainingGuide({ ...empty, leftPunch: true }, 0, 100, true).instruction, 'Press K to cross.');
});
