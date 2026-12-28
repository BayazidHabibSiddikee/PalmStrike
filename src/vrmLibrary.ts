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
  accent: string;
}

/** Real VRM 0.x files whose embedded VRoid Hub metadata permits redistribution. */
export const BUNDLED_VRM_MODELS: BundledVrmModel[] = [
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
    accent: '#70d9ca',
  },
];
