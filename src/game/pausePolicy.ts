import { GamePhase, type MatchMode } from '../types.ts';

export function pauseReturnPhase(phase: GamePhase): GamePhase {
  return phase === GamePhase.TRAINING || phase === GamePhase.EXPLORE || phase === GamePhase.ROUND_TRANSITION ? phase : GamePhase.PLAYING;
}

export function pauseOnFocusLoss(mode: MatchMode, phase: GamePhase): boolean {
  if (mode === 'online' || mode === 'server_arena') return false;
  return phase === GamePhase.PLAYING || phase === GamePhase.TRAINING || phase === GamePhase.EXPLORE;
}
