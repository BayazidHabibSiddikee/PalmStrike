import {
  ArenaConfig,
  ArenaId,
  DifficultyId,
  FighterProfile,
  FighterStyleId,
  MoveType,
  StyleConfig,
} from './types.ts';

export const ROUND_DURATION_SECONDS = 99;
export const PLAYER_MAX_HP = 100;
export const MAX_CHI = 100;
export const ROUNDS_TO_WIN = 2;
export const PARRY_WINDOW_SEC = 0.28;
export const DODGE_DURATION_SEC = 0.34;
export const FINISHER_DAMAGE_MULT = 1.55;
export const MAX_GUARD = 100;
export const RING_FIGHT_DISTANCE_MIN = 1.15;
export const RING_FIGHT_DISTANCE_MAX = 3.8;
export const COMBO_WINDOW_SEC = 1.85;

export interface DifficultyConfig {
  id: DifficultyId;
  label: string;
  aiSpeedMult: number;
  aiDamageMult: number;
  aiAggression: number;
  enemyHpMult: number;
}

export const DIFFICULTY_ORDER: DifficultyId[] = ['easy', 'normal', 'master', 'legend'];

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  easy: {
    id: 'easy',
    label: 'Easy',
    aiSpeedMult: 0.78,
    aiDamageMult: 0.72,
    aiAggression: 0.75,
    enemyHpMult: 0.88,
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    aiSpeedMult: 1.12,
    aiDamageMult: 1.06,
    aiAggression: 1.18,
    enemyHpMult: 1.0,
  },
  master: {
    id: 'master',
    label: 'Master',
    aiSpeedMult: 1.3,
    aiDamageMult: 1.25,
    aiAggression: 1.38,
    enemyHpMult: 1.18,
  },
  legend: {
    id: 'legend',
    label: 'Legend',
    aiSpeedMult: 1.44,
    aiDamageMult: 1.42,
    aiAggression: 1.58,
    enemyHpMult: 1.32,
  },
};

export interface MoveFrameData {
  windup: number;
  active: number;
  recover: number;
  damage: number;
  chiGain: number;
  hitstop: number;
  shake: number;
  range: number;
  guardBreak?: boolean;
}

export const MOVE_DATA: Record<MoveType, MoveFrameData> = {
  [MoveType.NONE]: {
    windup: 0,
    active: 0,
    recover: 0,
    damage: 0,
    chiGain: 0,
    hitstop: 0,
    shake: 0,
    range: 0,
  },
  [MoveType.LEFT_PUNCH]: {
    windup: 0.08,
    active: 0.12,
    recover: 0.16,
    damage: 8,
    chiGain: 12,
    hitstop: 0.032,
    shake: 0.08,
    range: 2.35,
  },
  [MoveType.RIGHT_PUNCH]: {
    windup: 0.1,
    active: 0.13,
    recover: 0.18,
    damage: 10,
    chiGain: 14,
    hitstop: 0.042,
    shake: 0.11,
    range: 2.4,
  },
  [MoveType.HEAVY_STRIKE]: {
    windup: 0.34,
    active: 0.16,
    recover: 0.34,
    damage: 17,
    chiGain: 18,
    hitstop: 0.068,
    shake: 0.18,
    range: 2.55,
    guardBreak: true,
  },
  [MoveType.BLOCK]: {
    windup: 0.04,
    active: 0.35,
    recover: 0.08,
    damage: 0,
    chiGain: 6,
    hitstop: 0,
    shake: 0.04,
    range: 0,
  },
  [MoveType.STRONG_GUARD]: {
    windup: 0.06,
    active: 0.45,
    recover: 0.12,
    damage: 0,
    chiGain: 10,
    hitstop: 0,
    shake: 0.05,
    range: 0,
  },
  [MoveType.DODGE_LEFT]: {
    windup: 0.02,
    active: 0.24,
    recover: 0.08,
    damage: 0,
    chiGain: 0,
    hitstop: 0,
    shake: 0,
    range: 0,
  },
  [MoveType.DODGE_RIGHT]: {
    windup: 0.02,
    active: 0.24,
    recover: 0.08,
    damage: 0,
    chiGain: 0,
    hitstop: 0,
    shake: 0,
    range: 0,
  },
  [MoveType.SPECIAL]: {
    windup: 0.24,
    active: 0.24,
    recover: 0.28,
    damage: 26,
    chiGain: 0,
    hitstop: 0.08,
    shake: 0.28,
    range: 3.1,
    guardBreak: true,
  },
};

export const ARENA_ORDER: ArenaId[] = [
  ArenaId.TRAINING_VILLAGE,
  ArenaId.MOUNTAIN_DOJO,
  ArenaId.SKY_SHRINE,
  ArenaId.DARK_ARENA,
];

// Bonus locations are selectable immediately without changing arcade or seeded daily routes.
export const BONUS_ARENAS = [ArenaId.AMBER_AQUEDUCT, ArenaId.FROSTBELL_MONASTERY];
export const SELECTABLE_ARENAS = [...ARENA_ORDER, ...BONUS_ARENAS];
/** Five combat arenas plus the separate Training Village. */
export const FIGHT_ARENAS: ArenaId[] = SELECTABLE_ARENAS.filter(id=>id!==ArenaId.TRAINING_VILLAGE);
export const PORTAL_ANGLES = [-.78, -.5, -.22, .18, .82].map(n => n * Math.PI);

export const ARENAS: Record<ArenaId, ArenaConfig> = {
  [ArenaId.TRAINING_VILLAGE]: {
    id: ArenaId.TRAINING_VILLAGE,
    name: 'Training Village',
    subtitle: 'Sunlit Courtyard',
    opponentName: 'Ren',
    opponentTitle: 'Village Apprentice',
    difficulty: 1,
    unlockWins: 0,
    skyTop: 0x3b78a8,
    skyHorizon: 0xf4cfa0,
    fogColor: 0xe6c89d,
    fogDensity: 0.017,
    keyColor: 0xffdfab,
    keyIntensity: 2.6,
    hemiSky: 0x8ec5ea,
    hemiGround: 0x7b5d3a,
    hemiIntensity: 1.05,
    accentColor: 0xe8a838,
    ringRadius: 4.8,
    opponentPalette: {
      skin: 0xdba983,
      gi: 0x3c5b48,
      trim: 0xd4b276,
      belt: 0x6b4528,
      gloves: 0x9c4d33,
      boots: 0x3d2a1c,
      hair: 0x241914,
      eyeGlow: 0xffe29c,
      accent: 0xe8b04b,
    },
    taunts: [
      'Again! Keep your guard sharp.',
      'Good pace—now throw the finisher!',
      'Breathe and read the shoulder drop.',
    ],
  },
  [ArenaId.MOUNTAIN_DOJO]: {
    id: ArenaId.MOUNTAIN_DOJO,
    name: 'Mountain Dojo',
    subtitle: 'Sakura Ridge',
    opponentName: 'Kuro',
    opponentTitle: 'Iron Monk',
    difficulty: 2,
    unlockWins: 1,
    skyTop: 0x2a3b68,
    skyHorizon: 0xd99b9c,
    fogColor: 0xb98d96,
    fogDensity: 0.018,
    keyColor: 0xffd0c2,
    keyIntensity: 2.5,
    hemiSky: 0x8ba2d9,
    hemiGround: 0x4c4252,
    hemiIntensity: 1.0,
    accentColor: 0xd94848,
    ringRadius: 5.0,
    opponentPalette: {
      skin: 0xcfa07e,
      gi: 0x273247,
      trim: 0xd95143,
      belt: 0x181c24,
      gloves: 0x8c2323,
      boots: 0x1a1c22,
      hair: 0x17181c,
      eyeGlow: 0x70d0ff,
      accent: 0xd94848,
    },
    taunts: [
      'Iron bends neither to haste nor fear.',
      'Come again when your parry rings true.',
      'The ridge rewards patience, challenger.',
    ],
  },
  [ArenaId.SKY_SHRINE]: {
    id: ArenaId.SKY_SHRINE,
    name: 'Sky Shrine',
    subtitle: 'Jade Cloud Terrace',
    opponentName: 'Sora',
    opponentTitle: 'Tempest Monk',
    difficulty: 2.5,
    unlockWins: 2,
    skyTop: 0x1e5c82,
    skyHorizon: 0xbde6f0,
    fogColor: 0xa2d2dc,
    fogDensity: 0.013,
    keyColor: 0xfff5dc,
    keyIntensity: 2.75,
    hemiSky: 0xb8f0ff,
    hemiGround: 0x526b75,
    hemiIntensity: 1.15,
    accentColor: 0x38d9a9,
    ringRadius: 5.0,
    opponentPalette: {
      skin: 0xdcb494,
      gi: 0x1f5f68,
      trim: 0xe6f2ee,
      belt: 0xd9b664,
      gloves: 0x38c29a,
      boots: 0x1d343d,
      hair: 0xdce8ee,
      eyeGlow: 0x7cf5ff,
      accent: 0x38d9a9,
    },
    taunts: [
      'Strike the wind and it strikes back.',
      'Slip sideways before my palm lands.',
      'Faster—my clouds will not wait!',
    ],
  },
  [ArenaId.DARK_ARENA]: {
    id: ArenaId.DARK_ARENA,
    name: 'Dark Arena',
    subtitle: 'Obsidian Caldera',
    opponentName: 'Vaelor',
    opponentTitle: 'Obsidian Shogun',
    difficulty: 3,
    unlockWins: 3,
    skyTop: 0x120d1a,
    skyHorizon: 0x5c2620,
    fogColor: 0x3b1a19,
    fogDensity: 0.022,
    keyColor: 0xff9259,
    keyIntensity: 2.9,
    hemiSky: 0x62508f,
    hemiGround: 0x4a1d13,
    hemiIntensity: 0.9,
    accentColor: 0xff6229,
    ringRadius: 5.2,
    opponentPalette: {
      skin: 0x8f7a72,
      gi: 0x1c1821,
      trim: 0xd9a13b,
      belt: 0x8f1d1d,
      gloves: 0xff5a26,
      boots: 0x151218,
      hair: 0x100e14,
      eyeGlow: 0xff5c29,
      accent: 0xff7b29,
    },
    taunts: [
      'Kneel before obsidian steel!',
      'Return when your spirit stops trembling.',
      'You survived the ember—now face the flame!',
    ],
  },
  [ArenaId.AMBER_AQUEDUCT]: {
    id: ArenaId.AMBER_AQUEDUCT, name: 'Amber Aqueduct', subtitle: 'The Last Span',
    opponentName: 'Idris', opponentTitle: 'Keeper of the Span', difficulty: 2, unlockWins: 0,
    skyTop: 0x638499, skyHorizon: 0xffcd8b, fogColor: 0xd5ab80, fogDensity: .027,
    keyColor: 0xffda9b, keyIntensity: 3.2, hemiSky: 0xc7dcff, hemiGround: 0xb8794d,
    hemiIntensity: 1.1, accentColor: 0xe2a947, ringRadius: 5.2,
    opponentPalette: {
      skin: 0xcfa07e,
      gi: 0x273247,
      trim: 0xd89946,
      belt: 0x181c24,
      gloves: 0x8c2323,
      boots: 0x1a1c22,
      hair: 0x17181c,
      eyeGlow: 0x70d0ff,
      accent: 0xe2a947,
    },
    taunts: ['Watch the gaps.', 'You read the opening.', 'Meet me under the arches.'],
  },
  [ArenaId.FROSTBELL_MONASTERY]: {
    id: ArenaId.FROSTBELL_MONASTERY, name: 'Frostbell Monastery', subtitle: 'Blue Hour',
    opponentName: 'Mei', opponentTitle: 'Bell Warden', difficulty: 2.5, unlockWins: 0,
    skyTop: 0x142e52, skyHorizon: 0x9ab7cf, fogColor: 0x819bb2, fogDensity: .032,
    keyColor: 0xb3d6ff, keyIntensity: 2.4, hemiSky: 0xa3cdf4, hemiGround: 0x45536c,
    hemiIntensity: 1.16, accentColor: 0x89c8f5, ringRadius: 5.2,
    opponentPalette: {
      skin: 0xdcb494,
      gi: 0x294c75,
      trim: 0xe6f2ee,
      belt: 0xd9b664,
      gloves: 0x38c29a,
      boots: 0x1d343d,
      hair: 0xdce8ee,
      eyeGlow: 0x7cf5ff,
      accent: 0x89c8f5,
    },
    taunts: ['Keep your footing.', 'A quick recovery.', 'Listen for the bell.'],
  },
};

export const STYLE_ORDER: FighterStyleId[] = [
  FighterStyleId.BOXING,
  FighterStyleId.KARATE,
  FighterStyleId.IRON_MANTIS,
  FighterStyleId.AEGIS_GUARD,
  FighterStyleId.TEMPEST_CRANE,
  FighterStyleId.CRIMSON_DRAGON,
];

export const STYLES: Record<FighterStyleId, StyleConfig> = {
  [FighterStyleId.BOXING]: {
    id: FighterStyleId.BOXING,
    name: 'Boxing',
    unlockWins: 0,
    damageMult: 1.0,
    speedMult: 1.08,
    guardReduction: 0.72,
    chiGainMult: 1.0,
    gloveColor: 0xc9352b,
    trimColor: 0xf2d184,
    auraColor: 0xff6f4a,
    finisherName: 'DEMPSEY ROLL',
  },
  [FighterStyleId.KARATE]: {
    id: FighterStyleId.KARATE,
    name: 'Karate',
    unlockWins: 0,
    damageMult: 1.12,
    speedMult: 1.0,
    guardReduction: 0.75,
    chiGainMult: 1.08,
    gloveColor: 0xefe8d8,
    trimColor: 0xd94136,
    auraColor: 0x58c4ff,
    finisherName: 'IRON TSUKI',
  },
  [FighterStyleId.IRON_MANTIS]: {
    id: FighterStyleId.IRON_MANTIS,
    name: 'Iron Mantis',
    unlockWins: 1,
    damageMult: 1.18,
    speedMult: 1.12,
    guardReduction: 0.68,
    chiGainMult: 1.18,
    gloveColor: 0x2d8a6d,
    trimColor: 0xe8c272,
    auraColor: 0x38d9a9,
    finisherName: 'MANTIS FANG',
  },
  [FighterStyleId.AEGIS_GUARD]: {
    id: FighterStyleId.AEGIS_GUARD,
    name: 'Aegis Guard',
    unlockWins: 2,
    damageMult: 1.05,
    speedMult: 0.98,
    guardReduction: 0.88,
    chiGainMult: 1.25,
    gloveColor: 0x2f5da8,
    trimColor: 0xf7dc9b,
    auraColor: 0xffd166,
    finisherName: 'AEGIS SHATTER',
  },
  [FighterStyleId.TEMPEST_CRANE]: {
    id: FighterStyleId.TEMPEST_CRANE,
    name: 'Tempest Crane',
    unlockWins: 2,
    damageMult: 1.1,
    speedMult: 1.2,
    guardReduction: 0.72,
    chiGainMult: 1.32,
    gloveColor: 0x4bc8e8,
    trimColor: 0xffffff,
    auraColor: 0x70f0ff,
    finisherName: 'CYCLONE PALM',
  },
  [FighterStyleId.CRIMSON_DRAGON]: {
    id: FighterStyleId.CRIMSON_DRAGON,
    name: 'Crimson Dragon',
    unlockWins: 3,
    damageMult: 1.28,
    speedMult: 1.08,
    guardReduction: 0.76,
    chiGainMult: 1.22,
    gloveColor: 0x1e161a,
    trimColor: 0xff5a26,
    auraColor: 0xff512f,
    finisherName: 'DRAGON BREAKER',
  },
};

export const PLAYER_BASE_PALETTE = {
  skin: 0xe0b28b,
  gi: 0xeee6d4,
  trim: 0xc9352b,
  belt: 0x1c1c20,
  gloves: 0xc9352b,
  boots: 0x26211e,
  hair: 0x1e1816,
  eyeGlow: 0xf7dc9b,
  accent: 0xe8c272,
};

export const STAT_POINT_BUDGET = 10;
export const MAX_STAT_POINTS = 5;

export const GI_COLOR_PRESETS: Array<{ name: string; hex: number }> = [
  { name: 'Dojo Ivory', hex: 0xeee6d4 },
  { name: 'Obsidian', hex: 0x211f26 },
  { name: 'Vermilion', hex: 0x8f2622 },
  { name: 'Cobalt', hex: 0x244675 },
  { name: 'Jade Monk', hex: 0x225a4c },
  { name: 'Imperial Gold', hex: 0x8f6b28 },
  { name: 'Storm Slate', hex: 0x454e59 },
  { name: 'Sakura Silk', hex: 0x8a425b },
];

export const WRAP_COLOR_PRESETS: Array<{ name: string; hex: number }> = [
  { name: 'Crimson', hex: 0xc9352b },
  { name: 'Sun Gold', hex: 0xe8c272 },
  { name: 'Sky Azure', hex: 0x4ba3e3 },
  { name: 'Jade Teal', hex: 0x38c29a },
  { name: 'Chalk White', hex: 0xf2ead8 },
  { name: 'Shadow Ink', hex: 0x222229 },
  { name: 'Solar Ember', hex: 0xff6f3c },
  { name: 'Amethyst', hex: 0x9b6ef3 },
];

export const DEFAULT_FIGHTER_PROFILE: FighterProfile = {
  name: 'Challenger',
  giColor: PLAYER_BASE_PALETTE.gi,
  wrapColor: PLAYER_BASE_PALETTE.trim,
  stats: {
    power: 3,
    speed: 3,
    guard: 2,
    chi: 2,
  },
};
