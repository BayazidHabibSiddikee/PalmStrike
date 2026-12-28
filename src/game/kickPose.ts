import type { GamePackId } from '../platform/gamePack.ts';
import { MoveType } from '../types.ts';

/** Visual-only variant of the existing in-game heavy move, never a new hit rule. */
export function usesKickPresentation(pack: GamePackId, move: MoveType): boolean {
  return pack === 'hand_combat' && move === MoveType.HEAVY_STRIKE;
}

function rise(value: number, from: number, to: number): number {
  const x = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return x * x * (3 - 2 * x);
}

/** Stylized virtual-character pose weights; anticipation, accent, recovery. */
export function sampleKickPose(progress: number) {
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  return {
    lift: rise(p, 0.05, 0.36) * (1 - rise(p, 0.58, 0.96)),
    accent: rise(p, 0.34, 0.45) * (1 - rise(p, 0.55, 0.76)),
  };
}
