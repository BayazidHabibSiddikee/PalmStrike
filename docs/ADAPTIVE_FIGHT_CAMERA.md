# Adaptive fight camera

Based on the combined five-arena finish (including heritage PR #4).
No map, avatar, combat simulation, input, webcam permission, server protocol,
or cloud-service change.

- The fight camera follows the rendered fighter bounds with separate damped
  center, dolly, elevation and slight same-side yaw. It never switches sides
  when fighters trade positions or swap identities.
- The perspective fit uses padded standing silhouettes and the actual viewport
  aspect. It pulls back quickly if necessary, then eases closer. Wide portrait
  fights and camera-facing ring edges lift the lens to avoid foreground roofs
  and braziers. In 4v4 and spectator modes this includes all surviving fighters.
- Replays retain the director's special shots; broadcast uses adaptive framing.
  New rounds, map changes and replay seeks reset camera history. Title and
  victory poses are framed in portrait; system reduced-motion preference
  suppresses camera punch/shake and automated replay orbits. Smooth graphics
  reduces impact shake independently.
- Shake is time-coherent and bounded, added outside the base pose. It no longer
  feeds random position offsets back into the tracking filter.
- Cinematic glove shutter now samples both previous and current world positions
  with the **current** camera. A pan, dolly, resize or shake alone does not
  produce a fake glove blur. The finish is evaluated after the rig and camera
  update rather than from the preceding frame.
- No cloud GPU, additional asset, paid API, or new renderer is required.

## Verification
`bun run test:visual-quality` includes real Three.js projection tests across
six aspect ratios and all five arena radii; crossing, rotation, 4v4, KO,
reduced motion, frame-rate variation, map reset, multiplayer integration and
camera-only shutter regression. The additional clearance test casts 2,880
sampled rays from camera positions to fighter feet/torso/head using the actual
five procedural game arena builders (including a seeded fallback) and the
packaged courtyard GLB mesh positions/indices. These are sampled static
sightlines, not a general collision solver: arbitrary positions, animated
scenery, custom VRM silhouettes, HUD occlusions, live device performance and
real webcam gameplay still require browser/device verification.

Run `bun run lint`, `bun run test:visual-quality`, `bun run build`,
`bun run check:bundle`, and `bun run test:local-match`. No deployment or
asset-provenance clearance is implied by these checks.
