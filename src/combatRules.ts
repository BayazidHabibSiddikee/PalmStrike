import { MoveType } from './types.ts';

export const MAX_STAMINA = 100;
export const STAMINA_RECOVERY_PER_SECOND = 22;
export const BLOCK_DRAIN_PER_SECOND = 18;
export const STRONG_GUARD_DRAIN_PER_SECOND = 30;
export const EXHAUSTION_CLEAR_STAMINA = 20;

export const MOVE_STAMINA_COST: Partial<Record<MoveType, number>> = {
  [MoveType.LEFT_PUNCH]: 8,
  [MoveType.RIGHT_PUNCH]: 9,
  [MoveType.HEAVY_STRIKE]: 20,
  [MoveType.KICK]: 16,
  [MoveType.SPECIAL]: 24,
  [MoveType.DODGE_LEFT]: 10,
  [MoveType.DODGE_RIGHT]: 10,
};

export type GuardMode = 'none' | 'block' | 'strong';

export interface StaminaState {
  value: number;
  exhausted: boolean;
}

export function spendMoveStamina(state: StaminaState, move: MoveType): StaminaState | null {
  const cost = MOVE_STAMINA_COST[move] ?? 0;
  const value = Number.isFinite(state.value) ? Math.max(0, Math.min(MAX_STAMINA, state.value)) : 0;
  if (state.exhausted || value + 1e-6 < cost) return null;
  const next = Math.max(0, value - cost);
  return { value: next, exhausted: next <= 0 };
}

export function advanceStamina(
  state: StaminaState,
  elapsedSeconds: number,
  guard: GuardMode,
  attacking: boolean,
): { state: StaminaState; guard: GuardMode } {
  const dt = Number.isFinite(elapsedSeconds) ? Math.max(0, Math.min(elapsedSeconds, 0.25)) : 0;
  const value = Number.isFinite(state.value) ? Math.max(0, Math.min(MAX_STAMINA, state.value)) : 0;
  const drain = guard === 'strong' ? STRONG_GUARD_DRAIN_PER_SECOND : BLOCK_DRAIN_PER_SECOND;
  let next = value;
  let nextGuard = guard;
  if (guard !== 'none') {
    next = Math.max(0, value - drain * dt);
    if (next <= 0) nextGuard = 'none';
  } else if (!attacking) {
    next = Math.min(MAX_STAMINA, value + STAMINA_RECOVERY_PER_SECOND * dt);
  }
  const exhausted = next <= 0 ? guard !== 'none' || state.exhausted
    : state.exhausted && next < EXHAUSTION_CLEAR_STAMINA;
  return { state: { value: next, exhausted }, guard: nextGuard };
}

export interface Point2 { x: number; z: number }

export function strikeSegment(origin: Point2, yaw: number, reach: number, sideOffset = 0): [Point2, Point2] {
  const forwardX = Math.sin(yaw);
  const forwardZ = Math.cos(yaw);
  const rightX = -forwardZ;
  const rightZ = forwardX;
  const start = { x: origin.x + rightX * sideOffset, z: origin.z + rightZ * sideOffset };
  return [start, { x: start.x + forwardX * reach, z: start.z + forwardZ * reach }];
}

export function meleeStrikeHitsTarget(
  origin: Point2,
  yaw: number,
  target: Point2,
  reach: number,
  sideOffset = 0,
  strikeRadius = 0.18,
  hurtboxRadius = 0.28,
): boolean {
  // The segment represents the arm/leg extension; combined radii add a small hurtbox
  // allowance while still keeping effective center distance bounded and testable.
  const [start, end] = strikeSegment(origin, yaw, reach, sideOffset);
  return strikeCapsuleHitsTarget(start, end, target, strikeRadius, hurtboxRadius);
}

export function strikeCapsuleHitsTarget(
  start: Point2,
  end: Point2,
  target: Point2,
  strikeRadius: number,
  hurtboxRadius: number,
): boolean {
  if (![start.x, start.z, end.x, end.z, target.x, target.z, strikeRadius, hurtboxRadius].every(Number.isFinite) ||
      strikeRadius < 0 || hurtboxRadius < 0) return false;
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq > 1e-10
    ? Math.max(0, Math.min(1, ((target.x - start.x) * dx + (target.z - start.z) * dz) / lengthSq))
    : 0;
  const closestX = start.x + dx * t;
  const closestZ = start.z + dz * t;
  const radius = strikeRadius + hurtboxRadius;
  return (target.x - closestX) ** 2 + (target.z - closestZ) ** 2 <= radius * radius;
}

// Keep the full heading. XYZ Euler decomposition of lookAt can fold a half-turn into X and Z.
export function duelYaw(from: Point2, to: Point2): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}
