import { readArcadeCompletion, readCheckpoint } from './game/campaign.ts';
import {
  ARENA_ORDER,
  ARENAS,
  DEFAULT_FIGHTER_PROFILE,
  DIFFICULTY_ORDER,
  MAX_STAT_POINTS,
  STAT_POINT_BUDGET,
  STYLE_ORDER,
  STYLES,
} from './constants.ts';
import {
  ArenaId,
  CustomAbilityArchetype,
  CustomAbilityDef,
  DifficultyId,
  FighterProfile,
  FighterStyleId,
  GestureCalibration,
  MoveType,
  SaveData,
} from './types.ts';

const STORAGE_KEY = 'palmstrike_save_v1';
const PREVIOUS_SAVE_KEY = 'palmstrike_save_previous_v1';

export const DEFAULT_CALIBRATION: GestureCalibration = {
  punchVelocityThreshold: 0.56,
  depthThrustThreshold: 0.42,
  fistCurlThreshold: 1.07,
  palmOpenThreshold: 1.13,
};

export function clampCalibration(
  raw?: Partial<GestureCalibration>,
): GestureCalibration {
  const num = (v: unknown, min: number, max: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.min(max, Math.max(min, v))
      : fallback;
  return {
    punchVelocityThreshold: num(
      raw?.punchVelocityThreshold,
      0.25,
      1.1,
      DEFAULT_CALIBRATION.punchVelocityThreshold,
    ),
    depthThrustThreshold: num(
      raw?.depthThrustThreshold,
      0.18,
      0.9,
      DEFAULT_CALIBRATION.depthThrustThreshold,
    ),
    fistCurlThreshold: num(
      raw?.fistCurlThreshold,
      0.85,
      1.35,
      DEFAULT_CALIBRATION.fistCurlThreshold,
    ),
    palmOpenThreshold: num(
      raw?.palmOpenThreshold,
      1.0,
      1.32,
      DEFAULT_CALIBRATION.palmOpenThreshold,
    ),
  };
}

export function clampFighterProfile(
  raw?: Partial<FighterProfile>,
): FighterProfile {
  const cleanColor = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.max(0, Math.min(0xffffff, Math.floor(v)))
      : fallback;
  const cleanStat = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.max(0, Math.min(MAX_STAT_POINTS, Math.round(v)))
      : fallback;

  const stats = {
    power: cleanStat(raw?.stats?.power, DEFAULT_FIGHTER_PROFILE.stats.power),
    speed: cleanStat(raw?.stats?.speed, DEFAULT_FIGHTER_PROFILE.stats.speed),
    guard: cleanStat(raw?.stats?.guard, DEFAULT_FIGHTER_PROFILE.stats.guard),
    chi: cleanStat(raw?.stats?.chi, DEFAULT_FIGHTER_PROFILE.stats.chi),
  };
  let total = stats.power + stats.speed + stats.guard + stats.chi;
  const keys: Array<keyof typeof stats> = ['chi', 'guard', 'speed', 'power'];
  while (total > STAT_POINT_BUDGET) {
    let reduced = false;
    for (const k of keys) {
      if (stats[k] > 0 && total > STAT_POINT_BUDGET) {
        stats[k]--;
        total--;
        reduced = true;
      }
    }
    if (!reduced) break;
  }

  const name =
    typeof raw?.name === 'string' && raw.name.trim()
      ? raw.name.trim().slice(0, 18)
      : DEFAULT_FIGHTER_PROFILE.name;

  return {
    name,
    giColor: cleanColor(raw?.giColor, DEFAULT_FIGHTER_PROFILE.giColor),
    wrapColor: cleanColor(raw?.wrapColor, DEFAULT_FIGHTER_PROFILE.wrapColor),
    stats,
  };
}

const VALID_ABILITY_MOVES = new Set<MoveType>([
  MoveType.LEFT_PUNCH,
  MoveType.RIGHT_PUNCH,
  MoveType.HEAVY_STRIKE,
  MoveType.DODGE_LEFT,
  MoveType.DODGE_RIGHT,
  MoveType.BLOCK,
  MoveType.STRONG_GUARD,
]);

const VALID_ABILITY_ARCHETYPES = new Set<CustomAbilityArchetype>([
  'meteor_slam',
  'arcane_volley',
  'chi_vampire',
  'armor_shatter',
]);

export function getDefaultCustomAbilities(): CustomAbilityDef[] {
  return [
    {
      id: 'dragon_fang',
      name: 'Dragon Fang',
      sequence: [MoveType.LEFT_PUNCH, MoveType.RIGHT_PUNCH, MoveType.HEAVY_STRIKE],
      archetype: 'meteor_slam',
      colorHex: 0xff6e4a,
      enabled: true,
    },
    {
      id: 'aegis_drain',
      name: 'Aegis Drain',
      sequence: [MoveType.BLOCK, MoveType.LEFT_PUNCH, MoveType.RIGHT_PUNCH],
      archetype: 'chi_vampire',
      colorHex: 0x38d9a9,
      enabled: true,
    },
  ];
}

export function sanitizeCustomAbilities(raw?: unknown): CustomAbilityDef[] {
  if (!Array.isArray(raw)) return getDefaultCustomAbilities();
  const out: CustomAbilityDef[] = [];
  for (let i = 0; i < raw.length && out.length < 4; i++) {
    const item = raw[i] as Partial<CustomAbilityDef> | null | undefined;
    if (!item || typeof item !== 'object') continue;
    const seq = Array.isArray(item.sequence)
      ? item.sequence.filter((m): m is MoveType => VALID_ABILITY_MOVES.has(m as MoveType)).slice(0, 4)
      : [];
    if (seq.length < 2) continue;
    const archetype = VALID_ABILITY_ARCHETYPES.has(item.archetype as CustomAbilityArchetype)
      ? (item.archetype as CustomAbilityArchetype)
      : 'meteor_slam';
    const name =
      typeof item.name === 'string' && item.name.trim()
        ? item.name.trim().slice(0, 22)
        : `Custom Tech ${out.length + 1}`;
    const id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim().slice(0, 28)
        : `ability_${i + 1}`;
    const colorHex =
      typeof item.colorHex === 'number' && Number.isFinite(item.colorHex)
        ? Math.max(0, Math.min(0xffffff, Math.floor(item.colorHex)))
        : 0xf7dc9b;
    out.push({
      id,
      name,
      sequence: seq,
      archetype,
      colorHex,
      enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
    });
  }
  return out.length > 0 ? out : getDefaultCustomAbilities();
}

export function getDefaultSave(): SaveData {
  return {
    wins: 0,
    totalHits: 0,
    bestCombo: 0,
    highScore: 0,
    unlockedArenas: [ArenaId.TRAINING_VILLAGE],
    unlockedStyles: [FighterStyleId.BOXING, FighterStyleId.KARATE],
    selectedStyle: FighterStyleId.BOXING,
    selectedArena: ArenaId.TRAINING_VILLAGE,
    sensitivity: 1.0,
    calibration: { ...DEFAULT_CALIBRATION },
    difficulty: 'normal',
    muted: false,
    sfxVolume: 0.85,
    ambianceVolume: 0.45,
    fighterProfile: {
      name: DEFAULT_FIGHTER_PROFILE.name,
      giColor: DEFAULT_FIGHTER_PROFILE.giColor,
      wrapColor: DEFAULT_FIGHTER_PROFILE.wrapColor,
      stats: { ...DEFAULT_FIGHTER_PROFILE.stats },
    },
    dailyTrial: {
      lastCompletedDate: '',
      streak: 0,
      clears: 0,
      bestTimeLeft: 0,
    },
    arcadeClears: 0,
    arcadeRun: null,
    lastArcade: null,
    winStreak: 0,
    bestStreak: 0,
    customAbilities: getDefaultCustomAbilities(),
  };
}

function parseStoredSave(raw: string): SaveData {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
      (typeof (parsed as Partial<SaveData>).wins !== 'number' &&
       typeof (parsed as Partial<SaveData>).highScore !== 'number')) {
    throw new Error('Invalid stored save.');
  }
  return normalizeSave(parsed as Partial<SaveData>);
}

export function loadSave(): SaveData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultSave();
    try { return parseStoredSave(raw); } catch {
      const previous = window.localStorage.getItem(PREVIOUS_SAVE_KEY);
      return previous ? parseStoredSave(previous) : getDefaultSave();
    }
  } catch {
    return getDefaultSave();
  }
}

/** Normalize legacy saves and imported backups through the same migration path. */
function normalizeSave(parsed: Partial<SaveData>): SaveData {
    const defaults = getDefaultSave();
    const merged: SaveData = {
      wins: typeof parsed.wins === 'number' ? Math.max(0, parsed.wins) : defaults.wins,
      totalHits:
        typeof parsed.totalHits === 'number'
          ? Math.max(0, parsed.totalHits)
          : defaults.totalHits,
      bestCombo:
        typeof parsed.bestCombo === 'number'
          ? Math.max(0, parsed.bestCombo)
          : defaults.bestCombo,
      highScore:
        typeof parsed.highScore === 'number'
          ? Math.max(0, parsed.highScore)
          : defaults.highScore,
      unlockedArenas: Array.isArray(parsed.unlockedArenas)
        ? parsed.unlockedArenas.filter((a) => ARENA_ORDER.includes(a))
        : defaults.unlockedArenas,
      unlockedStyles: Array.isArray(parsed.unlockedStyles)
        ? parsed.unlockedStyles.filter((s) => STYLE_ORDER.includes(s))
        : defaults.unlockedStyles,
      selectedStyle:
        parsed.selectedStyle && STYLE_ORDER.includes(parsed.selectedStyle)
          ? parsed.selectedStyle
          : defaults.selectedStyle,
      selectedArena:
        parsed.selectedArena && ARENA_ORDER.includes(parsed.selectedArena)
          ? parsed.selectedArena
          : defaults.selectedArena,
      sensitivity:
        typeof parsed.sensitivity === 'number'
          ? Math.min(2.0, Math.max(0.5, parsed.sensitivity))
          : defaults.sensitivity,
      calibration: clampCalibration(parsed.calibration),
      difficulty:
        parsed.difficulty && DIFFICULTY_ORDER.includes(parsed.difficulty as DifficultyId)
          ? (parsed.difficulty as DifficultyId)
          : defaults.difficulty,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : defaults.muted,
      sfxVolume:
        typeof parsed.sfxVolume === 'number' && Number.isFinite(parsed.sfxVolume)
          ? Math.min(1, Math.max(0, parsed.sfxVolume))
          : defaults.sfxVolume,
      ambianceVolume:
        typeof parsed.ambianceVolume === 'number' && Number.isFinite(parsed.ambianceVolume)
          ? Math.min(1, Math.max(0, parsed.ambianceVolume))
          : defaults.ambianceVolume,
      fighterProfile: clampFighterProfile(parsed.fighterProfile),
      dailyTrial: {
        lastCompletedDate:
          typeof parsed.dailyTrial?.lastCompletedDate === 'string'
            ? parsed.dailyTrial.lastCompletedDate
            : defaults.dailyTrial.lastCompletedDate,
        streak:
          typeof parsed.dailyTrial?.streak === 'number'
            ? Math.max(0, parsed.dailyTrial.streak)
            : defaults.dailyTrial.streak,
        clears:
          typeof parsed.dailyTrial?.clears === 'number'
            ? Math.max(0, parsed.dailyTrial.clears)
            : defaults.dailyTrial.clears,
        bestTimeLeft:
          typeof parsed.dailyTrial?.bestTimeLeft === 'number'
            ? Math.max(0, parsed.dailyTrial.bestTimeLeft)
            : defaults.dailyTrial.bestTimeLeft,
      },
      arcadeRun: readCheckpoint(parsed.arcadeRun),
      lastArcade: readArcadeCompletion(parsed.lastArcade),
      arcadeClears:
        typeof parsed.arcadeClears === 'number'
          ? Math.max(0, parsed.arcadeClears)
          : defaults.arcadeClears,
      winStreak:
        typeof parsed.winStreak === 'number'
          ? Math.max(0, parsed.winStreak)
          : defaults.winStreak,
      bestStreak:
        typeof parsed.bestStreak === 'number'
          ? Math.max(0, parsed.bestStreak)
          : defaults.bestStreak,
      customAbilities: sanitizeCustomAbilities(parsed.customAbilities),
    };
    if (!merged.unlockedArenas.includes(ArenaId.TRAINING_VILLAGE)) {
      merged.unlockedArenas.push(ArenaId.TRAINING_VILLAGE);
    }
    if (!merged.unlockedStyles.includes(FighterStyleId.BOXING)) {
      merged.unlockedStyles.push(FighterStyleId.BOXING);
    }
    return merged;
}

export function exportSaveBackup(save: SaveData): string {
  return JSON.stringify({ format: 'palmstrike-save', version: 1, save }, null, 2);
}

/** Reject unrelated or malformed files before applying the normal save migration. */
export function parseSaveBackup(raw: string): SaveData {
  if (raw.length > 1_000_000) throw new Error('Backup is too large.');
  let envelope: { format?: unknown; version?: unknown; save?: unknown };
  try { envelope = JSON.parse(raw); } catch { throw new Error('Backup is not valid JSON.'); }
  if (!envelope || envelope.format !== 'palmstrike-save' || envelope.version !== 1 ||
      !envelope.save || typeof envelope.save !== 'object' || Array.isArray(envelope.save)) {
    throw new Error('This is not a supported PalmStrike backup.');
  }
  const save = envelope.save as Partial<SaveData>;
  if (typeof save.wins !== 'number' || !Number.isSafeInteger(Math.round(save.wins)) || save.wins < 0 ||
      typeof save.highScore !== 'number' || !Number.isSafeInteger(Math.round(save.highScore)) || save.highScore < 0) {
    throw new Error('Backup progress is invalid.');
  }
  return normalizeSave(save);
}

let pendingSave: string | null = null;
const saveHealthListeners = new Set<(failed: boolean) => void>();

export function subscribeSaveHealth(listener: (failed: boolean) => void): () => void {
  saveHealthListeners.add(listener);
  listener(pendingSave !== null);
  return () => { saveHealthListeners.delete(listener); };
}

function writeSave(serialized: string, queueOnFailure = true): boolean {
  const wasFailed = pendingSave !== null;
  try {
    let previous: string | null = null;
    try { previous = window.localStorage.getItem(STORAGE_KEY); } catch { /* Reading may be unavailable. */ }
    // Keep the last valid version when space permits. Backup failure must not
    // prevent the current save from being stored.
    if (previous && previous !== serialized) {
      try {
        parseStoredSave(previous);
        window.localStorage.setItem(PREVIOUS_SAVE_KEY, previous);
      } catch { /* The old save or backup storage may be unavailable. */ }
    }
    window.localStorage.setItem(STORAGE_KEY, serialized);
    pendingSave = null;
    if (wasFailed) for (const listener of saveHealthListeners) listener(false);
    return true;
  } catch {
    if (!queueOnFailure) return false;
    pendingSave = serialized;
    if (!wasFailed) for (const listener of saveHealthListeners) listener(true);
    return false;
  }
}

export function persistSave(save: SaveData): boolean {
  return writeSave(JSON.stringify(save));
}

/** A failed restore must never become a pending write that replaces current progress. */
export function restoreSave(save: SaveData): boolean {
  return writeSave(JSON.stringify(save), false);
}

/** Retry the most recent failed write, including changes made since the first failure. */
export function retryPendingSave(): boolean {
  return pendingSave === null || writeSave(pendingSave);
}

export function applyUnlocks(save: SaveData): string[] {
  const newlyUnlocked: string[] = [];
  for (const id of ARENA_ORDER) {
    const cfg = ARENAS[id];
    if (save.wins >= cfg.unlockWins && !save.unlockedArenas.includes(id)) {
      save.unlockedArenas.push(id);
      newlyUnlocked.push(`Arena: ${cfg.name}`);
    }
  }
  for (const id of STYLE_ORDER) {
    const cfg = STYLES[id];
    if (save.wins >= cfg.unlockWins && !save.unlockedStyles.includes(id)) {
      save.unlockedStyles.push(id);
      newlyUnlocked.push(`Style: ${cfg.name}`);
    }
  }
  return newlyUnlocked;
}
