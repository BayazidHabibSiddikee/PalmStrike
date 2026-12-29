import { expect, test } from 'bun:test';
import { FIGHT_ARENAS } from '../src/constants.ts';
import { ArenaId } from '../src/types.ts';
import { chooseRandomFightArena } from '../src/game/randomArena.ts';
test('each of all five authored combat maps is randomly selectable; legacy Training Village never is', () => {
  expect(FIGHT_ARENAS.length).toBe(5);
  expect(FIGHT_ARENAS.map((_, i) => chooseRandomFightArena(ArenaId.TRAINING_VILLAGE, () => (i+.5)/5))).toEqual(FIGHT_ARENAS);
  for (const previous of FIGHT_ARENAS) {
    const actual = Array.from({length:4}, (_, i) => chooseRandomFightArena(previous, () => (i+.5)/4));
    expect(actual).toEqual(FIGHT_ARENAS.filter(a => a !== previous));
  }
});
