import { FIGHT_ARENAS } from '../constants.ts';
import type { ArenaId } from '../types.ts';

/** Pick one of the five playable maps, avoiding immediate repeats.
 * Training and competitive entry share the same five maps; keep the map for rematches. */
export function chooseRandomFightArena(previous: ArenaId, random = Math.random): ArenaId {
  const pool = FIGHT_ARENAS.filter(id => id !== previous);
  const draw = random();
  const index = Number.isFinite(draw) ? Math.max(0, Math.min(pool.length - 1, Math.floor(draw * pool.length))) : 0;
  return pool[index];
}
