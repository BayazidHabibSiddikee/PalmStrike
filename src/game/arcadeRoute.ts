import { ARENA_ORDER, ARENAS, DIFFICULTY_ORDER } from '../constants.ts';
import type { DifficultyId } from '../types.ts';
import type { ArcadeCompletion, ArcadeStageResult } from './campaign.ts';
import { tacticalLevelFor } from './tacticalLevel.ts';

/** Progress is scoped to the current run. A missing checkpoint starts at stage one. */
export function arcadeRoute(stage = 1, results: readonly ArcadeStageResult[] = [], difficulty: DifficultyId = 'normal') {
  const current = Number.isInteger(stage) && stage >= 1 && stage <= ARENA_ORDER.length ? stage : 1;
  return ARENA_ORDER.map((id, index) => ({
    id,
    number: index + 1,
    arena: ARENAS[id].name,
    opponent: ARENAS[id].opponentName,
    title: ARENAS[id].opponentTitle,
    tacticalLevel: tacticalLevelFor(ARENAS[id].difficulty, DIFFICULTY_ORDER.indexOf(difficulty)),
    result: results.find(result => result.stage === index + 1),
    status: index + 1 < current ? 'complete' as const : index + 1 === current ? 'current' as const : 'upcoming' as const,
  }));
}

/** A completed run remains viewable after its active checkpoint is removed. */
export function completedArcadeRoute(completion: ArcadeCompletion) {
  return arcadeRoute(1, completion.results, completion.difficulty)
    .map(stage => ({ ...stage, status: 'complete' as const }));
}
