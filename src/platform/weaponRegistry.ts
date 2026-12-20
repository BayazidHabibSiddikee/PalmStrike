export type WeaponId = 'chevalier_sword' | 'soulsucker_sword';
export type ArenaEquipmentId = 'training_village' | 'mountain_dojo' | 'sky_shrine' | 'dark_arena';
export const WEAPON_ORDER: readonly WeaponId[] = ['chevalier_sword', 'soulsucker_sword'];

export interface WeaponDefinition {
  id: WeaponId;
  displayName: string;
  modelPath: string;
  category: 'sword';
  animationSet: 'sword_shield';
  /** Grip position and Euler rotation, tuned for a right-handed VRM wrist. */
  gripPosition: readonly [number, number, number];
  gripRotation: readonly [number, number, number];
  /** Source-space center of the handle and rotation to point the tip along +Y. */
  modelGrip: readonly [number, number, number];
  modelPitch: number;
  modelScale: number;
  damageMultiplier: number;
  reachMultiplier: number;
  attackSpeedMultiplier: number;
  specialAttack: string;
  sourceCredit: string;
}

export type WeaponCombatStat = 'damageMultiplier' | 'reachMultiplier' | 'attackSpeedMultiplier';

export const WEAPONS: Record<WeaponId, WeaponDefinition> = {
  chevalier_sword: {
    id: 'chevalier_sword',
    displayName: 'Chevalier Sword',
    modelPath: '/weapons/chevalier-sword.glb',
    category: 'sword',
    animationSet: 'sword_shield',
    gripPosition: [0, -0.38, 0.06],
    gripRotation: [Math.PI * 0.42, 0, 0],
    modelGrip: [0.0065, 0.029, -0.73],
    modelPitch: -Math.PI / 2,
    modelScale: 0.46,
    damageMultiplier: 1.12,
    reachMultiplier: 1.28,
    attackSpeedMultiplier: 0.96,
    specialAttack: 'Tempest Cut',
    sourceCredit: 'Chevalier Sword by rubenve, CC BY 4.0',
  },
  soulsucker_sword: {
    id: 'soulsucker_sword',
    displayName: 'Soulsucker Sword',
    modelPath: '/weapons/soulsucker-sword.glb',
    category: 'sword',
    animationSet: 'sword_shield',
    gripPosition: [0, -0.38, 0.06],
    gripRotation: [Math.PI * 0.42, 0, 0],
    modelGrip: [-0.025, 2.45, 0.024],
    modelPitch: Math.PI,
    modelScale: 0.41,
    damageMultiplier: 1.2,
    reachMultiplier: 1.35,
    attackSpeedMultiplier: 0.9,
    specialAttack: 'Tempest Cut',
    sourceCredit: 'Soulsucker – Weaponcraft by tuomaspaul, CC BY 4.0',
  },
};

/** Relative to the existing Sword Duel pack tuning, so its established balance remains intact. */
export function weaponStatAdjustment(weaponId: WeaponId, stat: WeaponCombatStat): number {
  const baseline = WEAPONS.chevalier_sword[stat];
  return WEAPONS[weaponId][stat] / baseline;
}

/** Stable per-stage equipment choice: same run seed and stage always reproduce it. */
export function chooseStageWeapon(
  stage: ArenaEquipmentId,
  runSeed: number,
  fighterSlot: number,
): WeaponId {
  let hash = (runSeed ^ 0x9e3779b1) >>> 0;
  for (let i = 0; i < stage.length; i++) {
    hash = Math.imul(hash ^ stage.charCodeAt(i), 0x45d9f3b) >>> 0;
    hash ^= hash >>> 16;
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  const choices = WEAPON_ORDER;
  // Assign a stable stage-specific starting point, then alternate between the
  // available looks for the opposing fighter so both sides stay distinct.
  const stageChoice = (hash >>> 0) % choices.length;
  return choices[(stageChoice + Math.abs(fighterSlot)) % choices.length] ?? 'chevalier_sword';
}

export function nextWeaponId(current: WeaponId): WeaponId {
  const index = WEAPON_ORDER.indexOf(current);
  return WEAPON_ORDER[(index + 1 + WEAPON_ORDER.length) % WEAPON_ORDER.length] ?? WEAPON_ORDER[0]!;
}

export function stableRunSeed(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 0x01000193) >>> 0;
  return hash >>> 0;
}
