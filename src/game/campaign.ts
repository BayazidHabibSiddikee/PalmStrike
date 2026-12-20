import { ARENA_ORDER, DIFFICULTY_ORDER } from '../constants.ts';
import { ArenaId, type DifficultyId } from '../types.ts';
import type { GamePackId } from '../platform/gamePack.ts';
import { stableRunSeed, WEAPON_ORDER, type WeaponId } from '../platform/weaponRegistry.ts';

export interface ArcadeCheckpoint {
  seed: number;
  stage: number;
  score: number;
  difficulty: DifficultyId;
  playerWeapon?: WeaponId;
}

export function readCheckpoint(value: unknown): ArcadeCheckpoint | null {
  if (!value || typeof value !== 'object') return null;
  const run = value as ArcadeCheckpoint;
  if (!Number.isInteger(run.seed) || run.seed < 0 || run.seed > 0xffffffff ||
      !Number.isInteger(run.stage) || run.stage < 1 || run.stage > ARENA_ORDER.length ||
      !Number.isFinite(run.score) || run.score < 0 || !DIFFICULTY_ORDER.includes(run.difficulty)) return null;
  const { seed, stage, score, difficulty } = run;
  const checkpoint: ArcadeCheckpoint = { seed, stage, score, difficulty };
  if (run.playerWeapon && WEAPON_ORDER.includes(run.playerWeapon)) checkpoint.playerWeapon = run.playerWeapon;
  return checkpoint;
}

// Start unarmed, introduce swordplay at the dojo and rotate the boss style
// without repeating the preceding stage.
const stagePacks: Record<ArenaId, GamePackId[]> = {
  [ArenaId.TRAINING_VILLAGE]: ['hand_combat', 'wrestling_brawl'],
  [ArenaId.MOUNTAIN_DOJO]: ['sword_duel'],
  [ArenaId.SKY_SHRINE]: ['sorcery_clash', 'hand_combat'],
  [ArenaId.DARK_ARENA]: ['sword_duel', 'wrestling_brawl'],
};

export function arcadeLoadout(run: ArcadeCheckpoint) {
  const arena = ARENA_ORDER[run.stage - 1];
  const pool = stagePacks[arena];
  const pack = pool[stableRunSeed(run.seed + ':' + arena) % pool.length];
  return { arena, pack };
}

export function advanceArcade(run: ArcadeCheckpoint, score: number): ArcadeCheckpoint | null {
  if (run.stage === ARENA_ORDER.length) return null;
  return { seed: run.seed, stage: run.stage + 1, score, difficulty: run.difficulty };
}
