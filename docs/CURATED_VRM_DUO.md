# Curated PalmStrike duel avatars

## Default pairing
- P1: Dress Style (40,095 triangles; original file 22,661,320 bytes).
- P2: Space Suit (39,724 triangles; original file 20,625,940 bytes).
- Total: 79,819 triangles / 43,287,260 source bytes (about 41.3 MiB), not installed size or GPU memory.
- Long Hair and Retro 26 remain available in Character Studio but are no longer automatically selected by arena. Their original assets have not been altered or removed. The featured duo has about 31.5% fewer triangles than the other pair (116,499).
- The earlier four provenance holds described the pre-confirmation state. As of 2026-12-29 only the two preferred originals are documented for the static beta; Long Hair and Retro 26 still block the full release. See [preferred cast evidence](PREFERRED_VRM_CAMERA_BETA.md).

## Runtime behavior
- Check existing saved selections first; both default toggles independently support lightweight procedural fallback. Initial loads run serially after startup and preserve a responsive app, rather than blocking the menu on large downloads.
- Automatic/saved loads that finish during a fight wait for the next safe match boundary rather than changing a replay's recorded cast during combat. Per-slot generation checks discard superseded async loads; arena changes reuse an already-loaded rival instead of downloading another model.
- The normal 1v1 server view privately transfers the already-loaded rival avatar to the single opponent's local rendering rig. No remote user files or avatar data are uploaded and no third detailed model is decoded for that duel. The avatar returns to its owner rig before remote cleanup, replacement or replay. Other participants in larger rooms and spectators continue with lightweight remote rigs. Choice is local cosmetic presentation, not proof of a remote player's identity.
- Prime the real idle guard before first showing a loaded rig. The same retargeter subsequently drives all animations; no damage/scoring/timer/network protocol changes.

## Checks and limits
- Validate all four actual embedded humanoid TRS/mappings in all 21 authored combat states; check finite raw and normalized bone transforms and stable limb lengths.
- Test default duo guard priming, stale slot selection, staged match-boundary assignment, and exact avatar transfers/restoration through real FighterRig objects.
- This does not prove actual skinned mesh deformation, GPU frame rate, lighting quality or real physical camera tracking on phones. The four binaries remain unchanged.
