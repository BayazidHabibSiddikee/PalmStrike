# Preferred VRoid fighter pair (2026-12-29)

## Visual and source evidence

The user explicitly requested the earlier supplied models rather than the
Rocketbox replacement pair, and confirmed that the supplied originals were
downloaded from the creator's VRoid Hub pages on 2026-12-29. The two selected
models are variants of the same character **Ao**, listed together on
[the original character page](https://hub.vroid.com/en/characters/1245908975744054638).
They are the same female-presenting character in two outfits, not a mixed
cast; no extra roster is introduced. The page lists Ao's brother separately,
which is not selected. The creator does not explicitly state a gender identity
on the inspected listing, so no broader claim is made.

| Exact source | Creator in embedded bytes | Size | Triangles | SHA-256 |
| --- | --- | ---: | ---: | --- |
| [Dress Style](https://hub.vroid.com/en/characters/1245908975744054638/models/4502686513672574798) | 白い白米 | 22,661,320 bytes | 40,095 | `11c6fa7dcd8d5b1d7a83e863ee5fb3b24336e1498f721ec37ac899162744212a` |
| [Space Suit](https://hub.vroid.com/en/characters/1245908975744054638/models/6772996051660461137) | siroihakumai | 20,625,940 bytes | 39,724 | `9589c956013410361264d961e973243c903a82fff281cbb3879cf00dfa048c65` |

Original repository source blobs at commit `747d182` under `assets/vrm/`
match both current `public/vrm/` blobs. Each file embeds the creator/title,
original VRoid Hub HTTPS license/permission URLs, affirmative commercial,
redistribution, modification and violent-expression permissions. The current
creator pages permit in-game use, fictional violence, individual and
corporate commercial use, redistribution and modification. The embedded
thumbnails match the creator's visible model portraits. [Official VRoid
license explanation](https://vroid.pixiv.help/hc/en-us/articles/360016417013-About-VRoid-Hub-s-conditions-of-use-and-VRM-license)
explains how download metadata reflects creator settings.

The provenance decision is based on user-confirmed creator download origin,
pinned source blobs, matching embedded metadata, model portraits and
current official terms. **No independently retrieved creator-download
checksum comparison was obtained.** The raw assets have not been edited
or re-encoded. Source and attribution remain recorded. This evidence
documents only these exact two bytes; it is not a clearance for arbitrary
VRoid variants or other assets. Long Hair and Retro 26 remain on hold and
the general full release check still refuses them.

## Static camera beta

`PREFERRED_FIGHTERS` is the two-file explicit public catalog. The
`static-beta` Vite plugin copies only these exact pinned sources under
`preferred-fighters/`, plus the already documented arena/hand AI assets.
It rejects missing provenance records, metadata changes, SHA changes,
oversized files, unselected VRMs and source-asset duplicates under renamed
paths. The full source asset gate remains separate, and is not relaxed.
The prior MIT Atlas and Nyra source assets remain available for rollback;
the local LAN rehearsal still selects the project-original armored pair.

The title continues to offer Enter, How to play, and Settings; camera
processing is local; both exact fighters must load before the camera-ready
action enters a random combat arena. No roster or mixed-avatar selection,
and no new matchmaking or paid hosting configuration.

```sh
PALMSTRIKE_HAND_AI_OFFLINE=1 bun run build:static-beta
PALMSTRIKE_HAND_AI_OFFLINE=1 VITE_ARENA_URL=same-origin bun run build:rehearsal
bun run check:release-assets # intentionally fails: Long Hair and Retro 26
```

The exact source pair is 79,819 triangles and 43,287,260 bytes combined.
Each file is under Cloudflare's 25 MiB single-asset cap. The pair is much
heavier than the previous human duo, so first-load time, memory and camera
responsiveness on a physical phone remain acceptance gates. Models load
serially after entry and display a loading state rather than being
downloaded on the title; this does not guarantee a specific FPS.
