// Exact preferred original VRoid pair. The user confirmed creator-page
// download origin; see docs/PREFERRED_VRM_CAMERA_BETA.md for evidence.
// Explicit public cast: no other entries or provenance bypass.
export const PREFERRED_FIGHTERS = [
  {
    id: 'dress-style',
    name: 'Dress Style',
    creator: '白い白米',
    fileName: 'dress-style.vrm',
    bytes: 22661320,
    triangles: 40095,
    meshDefinitions: 3,
    primitives: 28,
    url: '/preferred-fighters/dress-style.vrm',
    sourceUrl: 'https://hub.vroid.com/en/characters/1245908975744054638/models/4502686513672574798',
    accent: '#ec8a9b',
    sha256: '11c6fa7dcd8d5b1d7a83e863ee5fb3b24336e1498f721ec37ac899162744212a',
  },
  {
    id: 'space-suit',
    name: 'Space Suit',
    creator: 'siroihakumai',
    fileName: 'space-suit.vrm',
    bytes: 20625940,
    triangles: 39724,
    meshDefinitions: 3,
    primitives: 24,
    url: '/preferred-fighters/space-suit.vrm',
    sourceUrl: 'https://hub.vroid.com/en/characters/1245908975744054638/models/6772996051660461137',
    accent: '#70d9ca',
    sha256: '9589c956013410361264d961e973243c903a82fff281cbb3879cf00dfa048c65',
  },
] as const;
