import { ARENA_ORDER, ARENAS, STYLE_ORDER, STYLES } from './constants.ts';
import { applyUnlocks } from './storage.ts';
import { ArenaId, DailyTrialStep, MoveType, SaveData } from './types.ts';

export interface DailyTrialStage {
  stageIndex: number;
  title: string;
  timeLimit: number;
  steps: DailyTrialStep[];
}

export interface DailyTrialPlan {
  dateKey: string;
  name: string;
  arenaId: ArenaId;
  stages: DailyTrialStage[];
}

const MOVE_META: Record<
  Exclude<MoveType, MoveType.NONE>,
  { label: string; short: string; keyHint: string }
> = {
  [MoveType.LEFT_PUNCH]: { label: 'Left Jab', short: 'JAB', keyHint: 'J' },
  [MoveType.RIGHT_PUNCH]: { label: 'Right Cross', short: 'CROSS', keyHint: 'K' },
  [MoveType.HEAVY_STRIKE]: { label: 'Guard Break', short: 'HEAVY', keyHint: 'H' },
  [MoveType.KICK]: { label: 'Front Kick', short: 'KICK', keyHint: 'V' },
  [MoveType.BLOCK]: { label: 'Palm Block', short: 'BLOCK', keyHint: 'L' },
  [MoveType.STRONG_GUARD]: { label: 'Cross Guard', short: 'GUARD', keyHint: 'G' },
  [MoveType.DODGE_LEFT]: { label: 'Slip Left', short: 'SLIP L', keyHint: 'Q' },
  [MoveType.DODGE_RIGHT]: { label: 'Slip Right', short: 'SLIP R', keyHint: 'E' },
  [MoveType.SPECIAL]: { label: 'Palmstorm', short: 'SPECIAL', keyHint: 'Space' },
};

function toSteps(moves: Array<Exclude<MoveType, MoveType.NONE>>): DailyTrialStep[] {
  return moves.map((move) => ({
    move,
    ...MOVE_META[move],
  }));
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed: number): () => number {
  let s = seed || 1;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getLocalDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return '';
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - 1);
  return getLocalDateKey(dt);
}

const DAILY_TITLES = [
  'Iron Rhythm Gauntlet',
  'Shadow Slip Circuit',
  'Crimson Counter Trial',
  'Tempest Guard Rush',
  'Dragon Breath Sequence',
  'Shogun Precision Drill',
];

const STAGE_1_POOL: Array<{
  title: string;
  moves: Array<Exclude<MoveType, MoveType.NONE>>;
}> = [
  {
    title: 'Parry & Counter',
    moves: [
      MoveType.LEFT_PUNCH,
      MoveType.RIGHT_PUNCH,
      MoveType.BLOCK,
      MoveType.HEAVY_STRIKE,
    ],
  },
  {
    title: 'Slip Opening',
    moves: [
      MoveType.DODGE_LEFT,
      MoveType.LEFT_PUNCH,
      MoveType.RIGHT_PUNCH,
      MoveType.BLOCK,
    ],
  },
  {
    title: 'Guard Crush Warmup',
    moves: [
      MoveType.BLOCK,
      MoveType.LEFT_PUNCH,
      MoveType.DODGE_RIGHT,
      MoveType.HEAVY_STRIKE,
    ],
  },
  {
    title: 'Iron Anchor Drill',
    moves: [
      MoveType.STRONG_GUARD,
      MoveType.RIGHT_PUNCH,
      MoveType.DODGE_LEFT,
      MoveType.LEFT_PUNCH,
    ],
  },
];

const STAGE_2_POOL: Array<{
  title: string;
  moves: Array<Exclude<MoveType, MoveType.NONE>>;
}> = [
  {
    title: 'Double Weave Rush',
    moves: [
      MoveType.BLOCK,
      MoveType.LEFT_PUNCH,
      MoveType.DODGE_RIGHT,
      MoveType.RIGHT_PUNCH,
      MoveType.HEAVY_STRIKE,
    ],
  },
  {
    title: 'Cross Guard Riposte',
    moves: [
      MoveType.DODGE_LEFT,
      MoveType.LEFT_PUNCH,
      MoveType.RIGHT_PUNCH,
      MoveType.STRONG_GUARD,
      MoveType.HEAVY_STRIKE,
    ],
  },
  {
    title: 'Twin Slip Flurry',
    moves: [
      MoveType.LEFT_PUNCH,
      MoveType.BLOCK,
      MoveType.DODGE_LEFT,
      MoveType.DODGE_RIGHT,
      MoveType.RIGHT_PUNCH,
    ],
  },
  {
    title: 'Breaker Flow',
    moves: [
      MoveType.STRONG_GUARD,
      MoveType.DODGE_RIGHT,
      MoveType.LEFT_PUNCH,
      MoveType.RIGHT_PUNCH,
      MoveType.HEAVY_STRIKE,
    ],
  },
];

const STAGE_3_POOL: Array<{
  title: string;
  moves: Array<Exclude<MoveType, MoveType.NONE>>;
}> = [
  {
    title: 'Palmstorm Finale',
    moves: [
      MoveType.LEFT_PUNCH,
      MoveType.RIGHT_PUNCH,
      MoveType.BLOCK,
      MoveType.DODGE_LEFT,
      MoveType.HEAVY_STRIKE,
      MoveType.SPECIAL,
    ],
  },
  {
    title: 'Obsidian Gauntlet',
    moves: [
      MoveType.STRONG_GUARD,
      MoveType.DODGE_RIGHT,
      MoveType.LEFT_PUNCH,
      MoveType.RIGHT_PUNCH,
      MoveType.DODGE_LEFT,
      MoveType.SPECIAL,
    ],
  },
  {
    title: 'Grand Master Chain',
    moves: [
      MoveType.BLOCK,
      MoveType.LEFT_PUNCH,
      MoveType.DODGE_RIGHT,
      MoveType.RIGHT_PUNCH,
      MoveType.HEAVY_STRIKE,
      MoveType.SPECIAL,
    ],
  },
  {
    title: 'Tempest Ascent',
    moves: [
      MoveType.DODGE_LEFT,
      MoveType.RIGHT_PUNCH,
      MoveType.STRONG_GUARD,
      MoveType.LEFT_PUNCH,
      MoveType.HEAVY_STRIKE,
      MoveType.SPECIAL,
    ],
  },
];

export function buildDailyTrialPlan(dateKey = getLocalDateKey()): DailyTrialPlan {
  const rng = createRng(hashString(`palmstrike-daily-${dateKey}`));
  const pick = <T>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];

  const s1 = pick(STAGE_1_POOL);
  const s2 = pick(STAGE_2_POOL);
  const s3 = pick(STAGE_3_POOL);

  const arenaIdx = Math.floor(rng() * ARENA_ORDER.length);
  return {
    dateKey,
    name: pick(DAILY_TITLES),
    arenaId: ARENA_ORDER[arenaIdx] ?? ArenaId.MOUNTAIN_DOJO,
    stages: [
      { stageIndex: 0, title: s1.title, timeLimit: 15, steps: toSteps(s1.moves) },
      { stageIndex: 1, title: s2.title, timeLimit: 18, steps: toSteps(s2.moves) },
      { stageIndex: 2, title: s3.title, timeLimit: 21, steps: toSteps(s3.moves) },
    ],
  };
}

/**
 * Grants daily trial completion credit + 1 bonus locked Style or Arena unlock
 * when clearing today's trial for the first time.
 */
export function grantDailyTrialRewards(
  save: SaveData,
  dateKey: string,
  bestTimeRemaining: number,
): string[] {
  const alreadyToday = save.dailyTrial.lastCompletedDate === dateKey;
  const newlyUnlocked: string[] = [];

  if (!alreadyToday) {
    const yesterday = getPreviousDateKey(dateKey);
    save.dailyTrial.streak =
      save.dailyTrial.lastCompletedDate === yesterday
        ? save.dailyTrial.streak + 1
        : 1;
    save.dailyTrial.lastCompletedDate = dateKey;
    save.dailyTrial.clears += 1;
    save.wins += 1;

    newlyUnlocked.push(...applyUnlocks(save));

    // Extra bonus unlock: immediately unlock the next locked Style or Arena!
    const lockedStyle = STYLE_ORDER.find(
      (id) => !save.unlockedStyles.includes(id),
    );
    if (lockedStyle) {
      save.unlockedStyles.push(lockedStyle);
      newlyUnlocked.push(`Bonus Style: ${STYLES[lockedStyle].name}`);
    } else {
      const lockedArena = ARENA_ORDER.find(
        (id) => !save.unlockedArenas.includes(id),
      );
      if (lockedArena) {
        save.unlockedArenas.push(lockedArena);
        newlyUnlocked.push(`Bonus Arena: ${ARENAS[lockedArena].name}`);
      }
    }
  }

  if (bestTimeRemaining > save.dailyTrial.bestTimeLeft) {
    save.dailyTrial.bestTimeLeft = Number(bestTimeRemaining.toFixed(1));
  }

  return newlyUnlocked;
}
