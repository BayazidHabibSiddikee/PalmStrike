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
  results?: ArcadeStageResult[];
}

export interface ArcadeStageResult {
  stage: number;
  points: number;
  playerRounds: number;
  opponentRounds: number;
}

export interface ArcadeCompletion {
  seed: number;
  difficulty: DifficultyId;
  score: number;
  results: ArcadeStageResult[];
}

function readResults(value: unknown, beforeStage: number): ArcadeStageResult[] {
  if (!Array.isArray(value)) return [];
  const results: ArcadeStageResult[] = [];
  for (const entry of value) {
    if (!entry || !Number.isInteger(entry.stage) || entry.stage < 1 || entry.stage >= beforeStage ||
        !Number.isSafeInteger(entry.points) || entry.points < 0 ||
        entry.playerRounds !== 2 || !Number.isInteger(entry.opponentRounds) || entry.opponentRounds < 0 || entry.opponentRounds > 1 ||
        results.some(result => result.stage === entry.stage)) continue;
    const { stage, points, playerRounds, opponentRounds } = entry;
    results.push({ stage, points, playerRounds, opponentRounds });
  }
  return results.sort((a, b) => a.stage - b.stage);
}

export function readArcadeCompletion(value: unknown): ArcadeCompletion | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as ArcadeCompletion;
  if (!Number.isInteger(record.seed) || record.seed < 0 || record.seed > 0xffffffff ||
      !DIFFICULTY_ORDER.includes(record.difficulty) || !Number.isSafeInteger(record.score) || record.score < 0) return null;
  return { seed: record.seed, difficulty: record.difficulty, score: record.score,
    results: readResults(record.results, ARENA_ORDER.length + 1) };
}

export function readCheckpoint(value: unknown): ArcadeCheckpoint | null {
  if (!value || typeof value !== 'object') return null;
  const run = value as ArcadeCheckpoint;
  if (!Number.isInteger(run.seed) || run.seed < 0 || run.seed > 0xffffffff ||
      !Number.isInteger(run.stage) || run.stage < 1 || run.stage > ARENA_ORDER.length ||
      !Number.isFinite(run.score) || run.score < 0 || !Number.isSafeInteger(Math.round(run.score)) ||
      !DIFFICULTY_ORDER.includes(run.difficulty)) return null;
  // Older or externally edited saves can contain fractional scores. Normalize
  // them before resuming so the next stage can record an integer result.
  const { seed, stage, difficulty } = run;
  const score = Math.round(run.score);
  const checkpoint: ArcadeCheckpoint = { seed, stage, score, difficulty };
  if (run.playerWeapon && WEAPON_ORDER.includes(run.playerWeapon)) checkpoint.playerWeapon = run.playerWeapon;
  const results = readResults(run.results, stage);
  if (results.length) checkpoint.results = results;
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
  return { seed: run.seed, stage: run.stage + 1, score, difficulty: run.difficulty,
    ...(run.results?.length ? { results: run.results } : {}) };
}

/** Record a won bout once, including the final bout when no checkpoint remains. */
export function completeArcadeStage(run: ArcadeCheckpoint, score: number, playerRounds: number, opponentRounds: number) {
  if (!Number.isSafeInteger(score) || score < run.score || playerRounds !== 2 ||
      !Number.isInteger(opponentRounds) || opponentRounds < 0 || opponentRounds > 1) {
    throw new Error('Invalid best-of-three Arcade victory result.');
  }
  const result = { stage: run.stage, points: Math.max(0, Math.round(score - run.score)), playerRounds, opponentRounds };
  const results = [...(run.results ?? []).filter(entry => entry.stage < run.stage), result];
  const next = advanceArcade({ ...run, results }, score);
  const completed: ArcadeCompletion | null = next ? null : {
    seed: run.seed, difficulty: run.difficulty, score, results,
  };
  return { next, completed };
}
