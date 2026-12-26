import { publicAssetUrl } from './game/publicAssetUrl.ts';
export interface BundledVrmModel {
  id: string;
  name: string;
  creator: string;
  fileName: string;
  size: string;
  url: string;
  accent: string;
}

/** Real VRM 0.x files whose embedded VRoid Hub metadata permits redistribution. */
export const BUNDLED_VRM_MODELS: BundledVrmModel[] = [
  {
    id: 'dress-style',
    name: 'Dress Style',
    creator: '白い白米',
    fileName: 'dress-style.vrm',
    size: '10.5 MB',
    url: '/vrm/dress-style.vrm',
    accent: '#ec8a9b',
  },
  {
    id: 'long-hair',
    name: 'Long Hair',
    creator: 'siroihakumai',
    fileName: 'long-hair.vrm',
    size: '11.5 MB',
    url: '/vrm/long-hair.vrm',
    accent: '#8cb7f3',
  },
  {
    id: 'retro-26',
    name: 'Retro 26',
    creator: 'siroihakumai',
    fileName: 'retro-26.vrm',
    size: '11.8 MB',
    url: '/vrm/retro-26.vrm',
    accent: '#d9a25f',
  },
  {
    id: 'space-suit',
    name: 'Space Suit',
    creator: 'siroihakumai',
    fileName: 'space-suit.vrm',
    size: '9.9 MB',
    url: '/vrm/space-suit.vrm',
    accent: '#70d9ca',
  },
];

export function isBundledVrmId(id: unknown): id is string {
  return typeof id === 'string' && BUNDLED_VRM_MODELS.some(model => model.id === id);
}

/** Recognize only the application's own bundled URLs. */
export function bundledVrmIdForUrl(url: string, origin: string): string | undefined {
  try {
    const parsed = new URL(url, origin);
    if (parsed.origin !== origin || parsed.search || parsed.hash) return undefined;
    return BUNDLED_VRM_MODELS.find(model => publicAssetUrl(model.url) === parsed.pathname)?.id;
  } catch {
    return undefined;
  }
}
