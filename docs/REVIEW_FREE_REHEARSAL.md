# Local release rehearsal without the four VRM holds

The private visual build retains Dress Style, Space Suit, Long Hair and Retro
26, including their original files, default choices and replay identities.
The embedded license fields and creator listings are encouraging. The creator's [Dress Style](https://hub.vroid.com/en/characters/1245908975744054638/models/4502686513672574798), [Space Suit](https://hub.vroid.com/en/characters/1245908975744054638/models/6772996051660461137) and [Long Hair](https://hub.vroid.com/en/characters/1245908975744054638/models/8534999798317965556) pages were rechecked on Dec 29, 2026; all allow fighting-game use, commercial use, changes and redistribution. Retro 26 is still not located. An
exact original-source match remains open; no hold is cleared here. See the
[official VRoid license guidance](https://vroid.pixiv.help/hc/en-us/articles/360016417013-About-VRoid-Hub-s-conditions-of-use-and-VRM-license).

To test the gameplay independently of those assets:

```sh
PALMSTRIKE_HAND_AI_OFFLINE=1 VITE_ARENA_URL=same-origin bun run build:rehearsal
NODE_ENV=production PALMSTRIKE_REHEARSAL=1 PORT=4173 bun server.ts
```

This separate local-only output is `dist-rehearsal/`, not `dist/`. It uses two generated project-original armored VRM 1.0 fighters, Ronin Zero and Arcane Shade (with the lightweight procedural fighters as fallback), all five arenas and Training Village, local
MediaPipe, the same match server and all normal gameplay. Custom authorized
VRMs can still be loaded locally by the player. The bundled model catalog,
automatic defaults and bundled replay lookup omit the four held assets and use only the exact generated original models.
A recorded replay requiring an unavailable model cannot claim exact identity.

Vite disables its normal public directory copy and emits only documented,
hash-checked public assets plus freshly generated credits. The output
checker rejects held file digests even if renamed, VRM files outside the two pinned original paths, unknown public
paths, missing/changed original assets and stale credits. The hand-tracker
inventory and bundle limits are still verified. The local server returns
404 for /vrm in rehearsal mode.

The regular `build` is still the private visual preview; `build:release`
remains strictly blocked on the four provenance reviews. Do not deploy this
rehearsal as the final game or replace the approved high-detail visual
edition. No public distribution or paid services are involved.

To clear a specific held model, obtain the actual source download directly
from the creator under the required commercial, combat, and redistribution
permissions, confirm matching SHA-256, record the exact source and licensing
evidence, then update its manifest review status. The current files remain
unchanged and private in the meantime.

## Original champion alternative (Dec 29)

The existing visual models are preserved privately; source research reconfirmed the three creator pages but Retro 26 and exact original file matches are still unverified. The separate rehearsal now builds two original layered armor fighters from src/vrmPresets.ts, with 14,476 and 15,396 triangles, a single skinned primitive each, and no external textures. The locked Three.js exporter deterministically generates 2.70 and 2.87 MB VRM files. The catalog pins exact SHA-256; build-time checks reject changed bytes rather than silently replacing replay identities. No generated binaries are committed. The original armor is a stylized alternative, not a claim of equivalent detail to the existing anime rigs.

When an independently obtained creator file is available, run node scripts/compare-vrm-source.mjs dress-style.vrm /path/to/independent-download.vrm (use the matching held filename for the other characters). It reports exact byte identity and embedded permissions without changing release status. The repository file itself is rejected as input; a matching copy still requires a credible source record.

## Preferred static beta update (2026-12-29)

The user confirmed the supplied VRM download origin, and the separate static camera beta now selects only the documented Dress Style and Space Suit source bytes. The local LAN rehearsal described above is unchanged and still uses the original armored duo. The general release gate remains on hold for Long Hair and Retro 26. See [preferred cast evidence](PREFERRED_VRM_CAMERA_BETA.md).
