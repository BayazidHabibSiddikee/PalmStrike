import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ArenaId } from '../src/types.ts';
import { createArenaRandom } from '../src/arenas.ts';

test('procedural arena random sequences replay identically and vary by stage', () => {
  const sequence = (id: ArenaId) => Array.from({ length: 16 }, createArenaRandom(id));
  const villageA = createArenaRandom(ArenaId.TRAINING_VILLAGE);
  const villageB = createArenaRandom(ArenaId.TRAINING_VILLAGE);
  const mountain = createArenaRandom(ArenaId.MOUNTAIN_DOJO);
  const a = Array.from({ length: 16 }, () => villageA());
  const b = Array.from({ length: 16 }, () => villageB());
  const c = Array.from({ length: 16 }, () => mountain());
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.ok(a.every(value => value >= 0 && value < 1));
});
