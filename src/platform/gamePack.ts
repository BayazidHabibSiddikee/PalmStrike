import { MoveType } from '../types.ts';

export type GamePackId = 'hand_combat' | 'sword_duel' | 'wrestling_brawl' | 'sorcery_clash';

export interface GamePackDef {
  id: GamePackId;
  name: string;
  badge: string;
  tagline: string;
  weaponLabel: string;
  signatureMechanic: string;
  projectileMode: boolean;
  slamShockwave: boolean;
  slashArc: boolean;
  damageMult: number;
  rangeMult: number;
  speedMult: number;
  chiGainMult: number;
  accentHex: number;
  specialName: string;
  moveLabels: Partial<Record<MoveType, string>>;
}

export const GAME_PACK_ORDER: GamePackId[] = [
  'hand_combat',
  'sword_duel',
  'wrestling_brawl',
  'sorcery_clash',
];

export const GAME_PACKS: Record<GamePackId, GamePackDef> = {
  hand_combat: {
    id: 'hand_combat',
    name: 'Hand Combat',
    badge: 'MARTIAL',
    tagline: 'Precision martial arts with jab-cross finishers, guard-break kicks, and parries.',
    weaponLabel: 'Chi-Charged Fingertips',
    signatureMechanic: 'Crisp close-range chain finishers & parry windows',
    projectileMode: false,
    slamShockwave: false,
    slashArc: false,
    damageMult: 1.0,
    rangeMult: 1.0,
    speedMult: 1.0,
    chiGainMult: 1.0,
    accentHex: 0xf7dc9b,
    specialName: 'Palmstorm',
    moveLabels: {
      [MoveType.LEFT_PUNCH]: 'Left Jab',
      [MoveType.RIGHT_PUNCH]: 'Right Cross',
      [MoveType.HEAVY_STRIKE]: 'Guard Break Kick',
      [MoveType.SPECIAL]: 'Palmstorm',
    },
  },
  sword_duel: {
    id: 'sword_duel',
    name: 'Sword Duel',
    badge: 'BLADE',
    tagline: 'Extended blade reach, sweeping crescent slashes, and steel deflections.',
    weaponLabel: 'Dual Katana & Wakizashi',
    signatureMechanic: 'Wide 3D crescent slash arcs + 28% longer blade reach',
    projectileMode: false,
    slamShockwave: false,
    slashArc: true,
    damageMult: 1.12,
    rangeMult: 1.28,
    speedMult: 0.96,
    chiGainMult: 1.05,
    accentHex: 0x80d8ff,
    specialName: 'Tempest Cut',
    moveLabels: {
      [MoveType.LEFT_PUNCH]: 'Left Slash',
      [MoveType.RIGHT_PUNCH]: 'Right Cut',
      [MoveType.HEAVY_STRIKE]: 'Armor Cleave',
      [MoveType.SPECIAL]: 'Tempest Cut',
    },
  },
  wrestling_brawl: {
    id: 'wrestling_brawl',
    name: 'Pro Wrestling',
    badge: 'BRAWL',
    tagline: 'Heavy-hitting gauntlets, lariats, and ground-shaking shockwave slams.',
    weaponLabel: 'Titan Championship Gauntlets',
    signatureMechanic: 'Ground-plane shockwave slams + 22% heavy brawler damage',
    projectileMode: false,
    slamShockwave: true,
    slashArc: false,
    damageMult: 1.22,
    rangeMult: 0.95,
    speedMult: 0.92,
    chiGainMult: 1.15,
    accentHex: 0xff6e4a,
    specialName: 'Titan Slam',
    moveLabels: {
      [MoveType.LEFT_PUNCH]: 'Forearm Club',
      [MoveType.RIGHT_PUNCH]: 'Lariat Strike',
      [MoveType.HEAVY_STRIKE]: 'Power Bomb',
      [MoveType.SPECIAL]: 'Titan Slam',
    },
  },
  sorcery_clash: {
    id: 'sorcery_clash',
    name: 'Arcane Sorcery',
    badge: 'MAGIC',
    tagline: 'Four gesture-cast spells: Ember Bolt, Arcane Lance, Rune Shatter, Astral Nova.',
    weaponLabel: 'Orbiting Runic Focus Orbs',
    signatureMechanic: 'Homing spells, guard-breaking runes & Chi-powered Nova (+35% Chi gain)',
    projectileMode: true,
    slamShockwave: false,
    slashArc: false,
    damageMult: 0.96,
    rangeMult: 1.45,
    speedMult: 1.08,
    chiGainMult: 1.35,
    accentHex: 0xc084fc,
    specialName: 'Astral Nova',
    moveLabels: {
      [MoveType.LEFT_PUNCH]: 'Ember Bolt',
      [MoveType.RIGHT_PUNCH]: 'Arcane Lance',
      [MoveType.HEAVY_STRIKE]: 'Rune Shatter',
      [MoveType.SPECIAL]: 'Astral Nova',
    },
  },
};
