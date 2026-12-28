# Camera fight rendering budget

The camera-first game needs current hand readings, not more background wall
and shadow work when a device is already struggling. This source branch
starts from the verified online worker-tracking branch. The independent
LAN edition and online backup are unchanged.

## Profile behavior

- **Smooth:** during active camera combat/training/round transitions,
  draw at at most 0.60 DPR (from the existing Smooth cap of 0.85), disable
  the real-time shadow-map pass, retain the existing fighter contact
  shadows, and replace opaque arena PBR materials with cached Lambert
  copies retaining authored base color, textures and emissive colors.
  This does not change fighters' meshes/materials or remove scenery.
- **Auto:** use the same budget only after four consecutive 50 ms-or-worse
  frames during an active camera fight. It stays stable until the fight
  or camera/profile state changes. Normal-speed devices retain their
  normal Auto/Blood-WASM resolution behavior.
- **Cinematic:** opt out completely, restore exact original scenery
  material objects (including normal/roughness maps and weather shaders),
  shadow configuration, lighting and selected drawing-buffer ratio.
  The Cinematic framebuffer finish is preserved. Camera render pacing
  is also disabled in Cinematic.

The mode disables decorative point lights while preserving visible emissive
surfaces, reduces ambient instanced drifter counts to 35%, and updates
ambient fire/particles at up to 15 Hz. Fighter controls, health, network
clock, spell effects and contact geometry are not altered. No changes
are applied to spectator/replay/XR views or camera-free practice.

At a DPR >= 0.85, reducing the camera render ratio from 0.85 to 0.60
reduces the nominal framebuffer pixel count by **50.2%**. The real
shadow-map pass is also eliminated while the budget is active. These are
workload reductions, not measured device FPS improvements.

Late GLB/texture callbacks temporarily restore authored material ownership,
apply their normal updates, and reapply the current budget. Replacements
are owned by the arena, restored before disposal, and never dispose shared
authored maps. Camera clearance still includes opaque Lambert meshes;
no collision/sightline geometry is removed or simplified.

## Verification

The actual five procedural map builders had these opaque PBR material
slots replaced in the test, while geometry and original material identities
were preserved on mode exit. Late authored asset/material refresh was
also covered.

| Map | PBR slots | Ambient instances before → during camera budget |
|---|---:|---:|
| Mountain Dojo | 37 | 70 → 25 |
| Sky Shrine | 35 | 75 → 27 |
| Dark Arena | 34 | 80 → 28 |
| Amber Aqueduct | 37 | 48 → 17 |
| Frostbell Monastery | 40 | 84 → 30 |

The prior worker-only strict browser test timed out in active training
because readings exceeded 400 ms. With the first implementation of this
budget, actual Chromium with SwiftShader and a native synthetic camera
accepted a real detected hand in the live Training Village HUD while
rendering. One observed worker reply was 377 ms old. The preflight
freshness threshold was not changed. Camera shutdown terminated the
worker and native video track. This test uses a static photo, not a real
person, and synthetic software rendering is not a phone FPS benchmark.

Use `PALMSTRIKE_ACTIVE_TRACKING=1` with
`scripts/check-webcam-browser.cjs`, optional `PALMSTRIKE_ACTIVE_ARENA`
and `PALMSTRIKE_CHECK_BUDGET=1` to verify camera-mode drawing-buffer
ratio and real settings restoration. Device FPS, thermal behavior,
real motion recognition and two-phone play still require actual devices.

The final Mountain Dojo Chromium landscape test also passed. It confirmed
actual 0.60 camera-mode drawing-buffer ratio, a fresh hand accepted by
the live training HUD while the scene rendered, and then restored 0.85
on pause and 1.00 on changing to Cinematic through the actual settings
control at emulated DPR 1. The worker and video track closed on camera
disable and the title scene resumed rendering. One worker reply exceeded
400 ms and was rejected before a subsequent fresh reading reached the
HUD; the test does not claim sustained high-FPS motion tracking.
