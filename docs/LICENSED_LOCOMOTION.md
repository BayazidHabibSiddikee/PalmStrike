# Licensed animation preview — in-place lower body

This is the actual PalmStrike VRM gameplay renderer, not a separate mock game.
The optional beta plays two real CC0 lower-body motion sequences on the four
shipped avatar skeletons. The default game keeps the previous authored pose
until the beta has real browser/GPU and camera testing.

## Source and conversion

- Quaternius, Universal Animation Library; KinemIQ retargeted GLB release,
  [v1.0](https://github.com/Kinemiq/free-game-animations/releases/tag/v1.0).
  The original author and the re-exporter identify the motion as CC0.
  Archive SHA-256: `64ca5ab4a92c9da079c5e88ca509391b0a58a24ccf2a1307b16e2f0fc6b23ffc`.
- Walk_forwards (1.3 seconds, 39 samples) and Run_jog_forwards
  (0.866667 seconds, 26 samples). The data retains only the 6 upper/lower
  leg and foot rotation tracks, with individual source GLB hashes in the
  generated file. No third-party models, textures, binary loader, or code.
- The converter reads the actual mannequin body skin inverse bind matrices,
  not the first animated frame as a false rest pose. It conjugates local
  rotation deltas into the source's +Z forward, +X left normalized axes,
  samples at 30 fps and writes 1,560 quaternion components. Repeated bake
  from the pinned archive matched the generated TypeScript byte-for-byte.
  The 12.8 KB source data is pinned in the asset manifest and credited on
  the game's credits page. No extra network requests or per-frame
  animation mixer/allocations.
- Use `python scripts/bake-locomotion.py /path/to/KinemIQ_Free_Animations_CC0_GLB.zip`
  with NumPy and SciPy, then review source and generated hashes before
  updating the inventory.

## Game integration

`VITE_LICENSED_MOTION_BETA=1 VITE_ARENA_URL=same-origin bun run build`
enables the motion preview; `NODE_ENV=production bun server.ts` serves
it locally. Use an included VRM in Character Studio, enable camera if
desired, and walk in Training Village. Normal `bun run build` leaves
the feature off. Existing release asset holds remain in effect.
The motion is deliberately in place and leg-only. The fighter's root,
hip position, spine, gesture-driven upper-body pose, weapons and virtual
spell origins are unchanged. Existing gameplay state controls when motion
can play; only an explicit walk state uses it. The direction-specific
strafe/backpedal extension is described below. Walking amplitude blends
60–78% licensed motion with the authored combat stance, with up to 45%
jog contribution at high movement strength. The two loops share a
normalized presentation period of 1.1 seconds; movement speed is not
changed. Guard, hit, kick, KO and every other state target their authored
pose immediately using the existing smoothing.
Replay seek samples the new leg pose deterministically from the stored
replay timestamp; it does not accumulate a second animation clock.
Legacy upper body and live gait phase are not promised frame-exact in
replay, since the existing recording does not store full skeletal poses.

## Verification and limitations

The actual four bundled VRM bone hierarchies and normalized skeletons
were constructed from the shipped GLB data. Automated A/B comparisons
over 120 frames of walking check every mapped upper-body pose (including
both virtual glove world positions) within 1e-6, finite leg transforms,
leg segment length, observable motion difference, replay seek
repeatability, and recovery to the existing kick pose. On all four,
the real PackVfx virtual spell engine also produced equal impact callback
frames and three equal fixture HP deductions, and equal no-hit expiry,
when launched from the actual A/B hand positions with fixed target
positions and frame step. This is a CPU regression fixture, not a
complete in-browser battle or a full replay-identity guarantee.

Browser rendering, real webcam tracking, mesh deformation, foot/ground
contact, direction-dependent strafe quality and real device performance
are not yet verified. Do not turn the beta on in a public release until
those pass. Do not claim full-body imported combat animation: only the
walk/jog leg overlay is implemented. Remaining clips are intentionally
not connected to scoring or gesture detection.

## Direction-aware footwork pass

The earlier forward-only limitation is addressed in the same opt-in beta.
Three additional **actual** CC0 motion GLBs were retrieved from the creator's
[Mesh2Motion app repository at 342da14956893dab0d2a4687588c2ce09f423e01](https://github.com/Mesh2Motion/mesh2motion-app/tree/342da14956893dab0d2a4687588c2ce09f423e01/static/assets/human),
whose [asset license](https://github.com/Mesh2Motion/mesh2motion-app/blob/342da14956893dab0d2a4687588c2ce09f423e01/LICENSE-CC0.MD)
explicitly dedicates the models, rigs and animations to CC0. No app code
or source mesh is copied.

| Source | SHA-256 |
|---|---|
| human/skeleton.glb | 1784d9aa20e24dee3233d97a8ac2f2e0d72cc74f0692b44fcded87d2d3e33f9c |
| animations/walk-backwards.glb | 8bda5df89c58b1cd7d8b1b25e577db53f71f6f2ae1b49049a097f9b515caf985 |
| animations/strafe-left.glb | e71951fcfe62e967f1e514df1f33b9b5691c92868aa3857667fbccd8d83f9148 |
| animations/strafe-right.glb | a08aeaf5f88916b7c668a68e114ac3065ebd36098af4c0dc40cd12073d573713 |

All three clips have a duration of 0.958333 s and 29 retained samples of
six leg rotation tracks. The bake uses the installed Three.js meshopt decoder
for the original compressed GLB buffer views; signed normalized quaternion
components are decoded, reconstructed, and converted using each animation's
inverse bind rotations. The provided skeleton independently checks the source
bind rotation basis. The output is a deterministic, hash-pinned TypeScript
data file and credits entry. Reproduce using
`node scripts/bake-directional-motion.mjs /path/to/verified-glb-files`
(the four flattened filenames above). No user runtime downloads are added.

Instead of assuming movement intent, the renderer observes actual current
root displacement at its present orientation. It maps +Z to forward and
+X to the fighter's left, blends diagonals between the two relevant source
poses, and suppresses implausibly fast displacements, frame gaps, small
jitter, and zero displacement. A blocked fighter's legs stay in a combat
stance even if walk input is held. A moving remote or local rival can show
leg-only gait while its prior authored idle/upper-body pose is untouched.
Small reverse knee extension present in a source strafe is clamped.
The procedural rivals use the same clip sampler on their simpler hip/knee
rig; lack of foot joints means their ankle tracks are not applied.
This improves actual movement direction without changing input, positions,
collision, virtual spell origins, network packets, damage or match timing.

Stored replays derive movement direction from the same recorded bracketing
position/yaw segment used for interpolation; round-change and teleport
segments are suppressed. No replay schema migration is needed. CPU tests
on the real four VRM skeletons check distinct directions, repeatable replay
seeks, stationary stance, and unchanged upper-body hand positions. The actual
procedural fighter geometry also passes a lateral stride/stop and glove
origin comparison. These are not in-browser animation-quality or physical
foot-contact tests. Keep the beta opt-in until verified with real GPU and
camera gameplay, and note that full replay motion is not a recording of
every joint.
