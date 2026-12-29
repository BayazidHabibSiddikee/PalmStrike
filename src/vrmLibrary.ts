import { PREFERRED_FIGHTERS } from './preferredFighterCatalog.ts';
import { ORIGINAL_FIGHTERS } from './originalFighterCatalog.ts';
import { ASSET_REHEARSAL, STATIC_BETA } from './game/releaseProfile.ts';
export { ASSET_REHEARSAL };

export interface BundledVrmModel {
  id: string;
  name: string;
  creator: string;
  fileName: string;
  size: string;
  triangles: number;
  meshDefinitions: number;
  primitives: number;
  url: string;
  sha256: string;
  accent: string;
}

/** Real VRM 0.x files whose embedded VRoid Hub metadata permits redistribution. */
export const BUNDLED_VRM_MODELS: BundledVrmModel[] = ASSET_REHEARSAL ? (STATIC_BETA ? PREFERRED_FIGHTERS : ORIGINAL_FIGHTERS).map(m=>({...m,size:(m.bytes/1e6).toFixed(1)+' MB'})) : [
  {
    id: 'dress-style',
    name: 'Dress Style',
    creator: '白い白米',
    fileName: 'dress-style.vrm',
    triangles: 40_095,
    meshDefinitions: 3,
    primitives: 28,
    size: '21 MB',
    url: '/vrm/dress-style.vrm',
    sha256: '11c6fa7dcd8d5b1d7a83e863ee5fb3b24336e1498f721ec37ac899162744212a',
    accent: '#ec8a9b',
  },
  {
    id: 'long-hair',
    name: 'Long Hair',
    creator: 'siroihakumai',
    fileName: 'long-hair.vrm',
    triangles: 56_099,
    meshDefinitions: 3,
    primitives: 29,
    size: '23 MB',
    url: '/vrm/long-hair.vrm',
    sha256: '592e2946d8edb244fcc81529b0858025f712bdca21d28178136b9bf2ef0b8d24',
    accent: '#8cb7f3',
  },
  {
    id: 'retro-26',
    name: 'Retro 26',
    creator: 'siroihakumai',
    fileName: 'retro-26.vrm',
    triangles: 60_400,
    meshDefinitions: 3,
    primitives: 28,
    size: '22 MB',
    url: '/vrm/retro-26.vrm',
    sha256: '84afcc2af4238570cd11bc3d1dbc26bf3c3e478aa48718d9e6bc2ad3d73d5897',
    accent: '#d9a25f',
  },
  {
    id: 'space-suit',
    name: 'Space Suit',
    creator: 'siroihakumai',
    fileName: 'space-suit.vrm',
    triangles: 39_724,
    meshDefinitions: 3,
    primitives: 24,
    size: '19 MB',
    url: '/vrm/space-suit.vrm',
    sha256: '9589c956013410361264d961e973243c903a82fff281cbb3879cf00dfa048c65',
    accent: '#70d9ca',
  },
];

/** Stable, lighter pair for the main duel experience. Both retain their exact
 * original mesh, textures and license metadata. The other models stay opt-in. */
export const DEFAULT_DUEL_VRM = {
  p1: BUNDLED_VRM_MODELS.find(m => m.id === (ASSET_REHEARSAL&&!STATIC_BETA?'ronin_zero':'dress-style')),
  p2: BUNDLED_VRM_MODELS.find(m => m.id === (ASSET_REHEARSAL&&!STATIC_BETA?'arcane_shade':'space-suit')),
} as const;

export const FEATURED_VRM_MODELS = [
  ...[DEFAULT_DUEL_VRM.p1, DEFAULT_DUEL_VRM.p2].filter((m): m is BundledVrmModel => m !== undefined),
  ...BUNDLED_VRM_MODELS.filter(m => m !== DEFAULT_DUEL_VRM.p1 && m !== DEFAULT_DUEL_VRM.p2),
];
