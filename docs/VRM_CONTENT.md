# Included VRM fighters

The Character Studio ships four real VRM 0.x files. It downloads each model only when a player selects it, then stores the selected fighter locally in IndexedDB.

| In game | VRoid Hub title | Creator | File |
| --- | --- | --- | --- |
| Dress Style | 【Free model】dress style | 白い白米 | `public/vrm/dress-style.vrm` |
| Long Hair | long hair | siroihakumai | `public/vrm/long-hair.vrm` |
| Retro 26 | 26 | siroihakumai | `public/vrm/retro-26.vrm` |
| Space Suit | space suit | siroihakumai | `public/vrm/space-suit.vrm` |

Each source file embeds a VRoid Hub permission URL with redistribution, modification, commercial use, and violent expression allowed; credit is marked unnecessary. Keep the embedded metadata with the models when distributing the game.

## Release evidence and guard (2026-12-28)

The actual shipped VRM binary metadata was re-read, not inferred from a file
name. All four independently contain the same affirmative VRoid Hub usage
conditions for avatar use, fictional combat, individual and corporate
commercial use, modification and redistribution. They also permit omission
of attribution. PalmStrike still credits their authors. The [VRoid guidance
on embedded license data](https://vroid.pixiv.help/hc/en-us/articles/360016417013-About-VRoid-Hub-s-conditions-of-use-and-VRM-license)
explains these fields, and [commercial use guidance](https://vroid.pixiv.help/hc/en-us/articles/360014192953-About-commercial-use-on-VRoid-Hub)
covers advertising as well as direct revenue.

The original creator's matching title pages for Dress Style, Long Hair and
Space Suit were checked on 2026-12-28 and agree with the embedded permissions.
This is supporting evidence, not proof that the exact local bytes came from
those downloads. Retro 26's matching creator listing has not been located.
Update (2026-12-29): the user confirmed that the supplied original VRM files came from the creator's VRoid Hub pages. Dress Style and Space Suit are now individually documented for the static camera beta (not independently downloaded/digest-matched); Long Hair and Retro 26 remain on review hold. See [preferred pair evidence](PREFERRED_VRM_CAMERA_BETA.md). The legacy favicon of unknown origin was replaced with a conventional ICO
rendered from the existing original inline hand logo (editable SVG retained).

The machine-readable inventory lives in `scripts/asset-manifest.json`.
`bun run check:assets` validates every public asset and the Blood WASM by
SHA-256, checks the actual VRM license fields, rejects unexpected public files,
and verifies the generated credits page. Ordinary development builds run
the integrity check automatically. `bun run check:release-assets` adds a
strict refusal for any remaining provenance-review entry. It currently fails intentionally on Long Hair and Retro 26. It is a mandatory manual gate before a commercial release,
not a claim of legal clearance or an automatic deployment workflow.
Run `node scripts/check-assets.mjs --write-credits` after a reviewed manifest
change; do not refresh hashes just to silence an unexpected alteration.
The game links to the offline credits page from Character Studio.

This check does not cover every dependency license or externally served audio,
fonts, gesture-model/runtime files or user-uploaded avatars, nor determine
platform monetization eligibility. The existing game uses original procedural
sound code; no new music was added. A soundtrack needs a separate rights and
integrity record before packaging it. Real device/gameplay and camera tests
remain separate release requirements.

Use `bun run build:release` for a distributable candidate; it refuses to build
while the two remaining strict asset holds are unresolved. Normal development builds
continue so the game can be improved and tested without claiming commercial
clearance. In the 2026-12-28 check, all 11 public binary assets copied into
`dist` matched their source hashes and the generated credits page matched
byte-for-byte. See [the free asset candidate review](OPEN_ASSET_CANDIDATES.md)
for pinned third-party samples evaluated without bundling them.
