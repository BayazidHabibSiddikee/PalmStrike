# Free asset candidate review — 2026-12-28

The user wants realistic, detailed fighters and smoother animation without
buying asset packs. Free to download is not the same as free to redistribute.
The following source files were examined on disk, but **none was added to
the shipped game or run as executable third-party code**.

## Polygonal Mind: 100Avatars

Source: [creator repository at ff07c2ad0017819c4e5366656ee1e5bcc4029bd4](https://github.com/PolygonalMind/100Avatars/tree/ff07c2ad0017819c4e5366656ee1e5bcc4029bd4).
The repository's CCLicense.md is CC BY 4.0; its README also asks that models
not be resold unchanged. The three actual VRM files examined each embed CC0,
everyone/avatar use, commercial use and violent-expression permission.
The author also describes CC0 in the repository's release material. Because
the repository-level terms and file metadata differ, retain credit and the
exact source and resolve the discrepancy before redistribution; do not call
the whole repository unrestricted CC0.

| Source sample | Bytes | Triangles | Mapped humanoid bones | SHA-256 |
|---|---:|---:|---:|---|
| 100Avatars_015/100Avatars_015_Nightmare.vrm | 1,645,548 | 3,092 | 52 | 4a03be6e76814eeeaf8e901d91ad03d6415297701c2b209ec8747e2a9d10ba52 |
| 100Avatars_019/100Avatars_019_Wizzir.vrm | 1,700,172 | 4,333 | 52 | 30da69949258cae5885cfe7f739cd4a5903a874ae7d615996c13489ce19c298e |
| 100Avatars_051/100Avatars_051_Polybot.vrm | 997,048 | 2,130 | 31 | e255bace0d7de8b5fc90756efc83e167080e6db97692f23623fec5f1c67c423d |

These are suitable *candidates* for a lightweight visual tier but are not
an upgrade over current 39,724–60,400-triangle anime models. The rig counts
are metadata counts, not proof of correct deformation in PalmStrike.
Keep current high-detail art. Do not pad meshes simply to hit a triangle
target.

## KinemIQ / Quaternius: real animation data

Source [KinemIQ free-game-animations v1.0](https://github.com/Kinemiq/free-game-animations/releases/tag/v1.0),
repository revision 647fcdbad15e19de4b05c384896deeae81061f83.
The author states the underlying motions originated in Quaternius's
[Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html),
whose creator identifies its license as CC0. KinemIQ's release archive was
downloaded from the above release, verified against GitHub's published
asset digest and inspected as data, without executing source code.

- `KinemIQ_Free_Animations_CC0_GLB.zip`: 2,224,141 bytes,
  SHA-256 `64ca5ab4a92c9da079c5e88ca509391b0a58a24ccf2a1307b16e2f0fc6b23ffc`.
- 35 actual animation GLBs plus one mannequin, README; each clip has
  67 animation channels. Durations from the accessor input maxima:
  jab 0.800 s, cross 0.933 s, hook 0.433 s, chest reaction 0.333 s,
  head reaction 0.433 s, backward fall 2.367 s, relaxed idle 2.500 s,
  forward walk 1.300 s, jog 0.867 s.
- Good next step: use shared-skeleton idle, locomotion and hit reactions in a
  **presentation-only** retargeting test first. Verify bone mapping, resting
  transforms, foot contact and compatibility with webcam-driven arms and
  the two fighter rigs. Do not change scoring or networking based on clip
  timing. Test on an actual renderer before making animation the default.
  No integrated or visually validated animation is claimed.

## Higher-detail alternative

[ffunch/vrm-avatar-maker](https://github.com/ffunch/vrm-avatar-maker) describes
a realistic avatar creator based on MakeHuman CC0 assets and MIT code.
Potentially a better source for original high-detail character designs
instead of copying a franchise character. Its asset-by-asset author list,
embedded VRM conditions, and actual generated body/rig must be independently
verified before adding a model; no binaries or code from this repo were
imported in this pass.
