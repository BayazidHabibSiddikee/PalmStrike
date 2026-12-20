import { FighterStyleId, MoveType, type HandPose } from '../types.ts';
import type { AnatomicalHandSide } from './handMapping.ts';

export const STYLE_GUIDES: Record<FighterStyleId, string> = {
  boxing: 'Left jab · right cross · sweep a fist inward for a hook',
  karate: 'Chop downward with one open hand · hold it still to block',
  iron_mantis: 'Extend index and middle fingers together and thrust to strike',
  aegis_guard: 'Raise one open palm quickly for a reinforced guard',
  tempest_crane: 'Sweep an open palm outward to evade on that side',
  crimson_dragon: 'Drive a raised fist down for a crushing strike',
};

export type StrikePath = 'hook' | 'uppercut' | 'chop' | 'hammer' | 'fang';
export interface HandIntent {
  path?: StrikePath;
  action: MoveType;
  technique: string;
  strike: boolean;
}
const idle = (): HandIntent => ({ action: MoveType.NONE, technique: 'Ready', strike: false });
export function readHandIntent(side: AnatomicalHandSide, style: FighterStyleId, pose: HandPose,
  confidence: number, power: number, vx: number, vy: number, thrust: number): HandIntent {
  if (confidence < 0.55) return idle();
  const left = side === 'left';
  const hand = left ? 'Left ' : 'Right ';
  const action = left ? MoveType.LEFT_PUNCH : MoveType.RIGHT_PUNCH;
  const inward = left ? vx : -vx;
  if (pose === 'palm') {
    if (style === FighterStyleId.KARATE && vy > 0.85 && vy > Math.abs(vx) * 1.35)
      return { action, path: 'chop', technique: hand + 'chop', strike: true };
    if (style === FighterStyleId.TEMPEST_CRANE && inward < -0.9 && -inward > Math.abs(vy) * 1.3)
      return { action: left ? MoveType.DODGE_LEFT : MoveType.DODGE_RIGHT, technique: hand + 'slip', strike: true };
    if (style === FighterStyleId.AEGIS_GUARD && vy < -0.65)
      return { action: MoveType.STRONG_GUARD, technique: hand + 'shield', strike: false };
    return { action: MoveType.BLOCK, technique: hand + 'guard', strike: false };
  }
  if (pose === 'two_fingers' && style === FighterStyleId.IRON_MANTIS && thrust >= 1.1)
    return { action, path: 'fang', technique: hand + 'fang', strike: true };
  if (pose !== 'fist' || power < 1) return idle();
  if (style === FighterStyleId.CRIMSON_DRAGON && vy > 1.1 && vy > Math.abs(vx) * 1.4)
    return { action, path: 'hammer', technique: hand + 'hammer', strike: true };
  const technique = vy < -0.8 && -vy > Math.abs(vx) * 1.25 ? 'uppercut'
    : inward > 0.72 && inward > Math.abs(vy) * 1.3 ? 'hook'
    : style === FighterStyleId.KARATE ? 'tsuki' : left ? 'jab' : 'cross';
  return { action, technique: hand + technique, strike: true,
    path: technique === 'uppercut' || technique === 'hook' ? technique : undefined };
}

// Each style has its own heavy and chi technique. The server still receives
// the standard move ID and owns its range, cooldown, contact and damage.
export const STYLE_MOTIONS: Record<FighterStyleId, readonly [string, string]> = {
  boxing: ['punch', 'extra:fist_fight_a'],
  karate: ['capoeira:bencao', 'capoeira:martelo_2'],
  iron_mantis: ['capoeira:rasteira_1', 'capoeira:chapa_2'],
  aegis_guard: ['capoeira:pontera', 'capoeira:chapa_giratoria'],
  tempest_crane: ['capoeira:martelo_2', 'capoeira:armada'],
  crimson_dragon: ['capoeira:martelo_3', 'capoeira:meia_lua_de_compasso'],
};
