import { ARENA_ORDER, ARENAS } from '../constants.ts';
import type { ArcadeStageResult } from './campaign.ts';

/** Progress is scoped to the current run. A missing checkpoint starts at stage one. */
export function arcadeRoute(stage = 1, results: readonly ArcadeStageResult[] = []) {
  const current = Number.isInteger(stage) && stage >= 1 && stage <= ARENA_ORDER.length ? stage : 1;
  return ARENA_ORDER.map((id, index) => ({
    id,
    number: index + 1,
    arena: ARENAS[id].name,
    opponent: ARENAS[id].opponentName,
    title: ARENAS[id].opponentTitle,
    result: results.find(result => result.stage === index + 1),
    status: index + 1 < current ? 'complete' as const : index + 1 === current ? 'current' as const : 'upcoming' as const,
  }));
}
