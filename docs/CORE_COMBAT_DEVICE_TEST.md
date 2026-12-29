# Core camera-combat regression
The intended hand-combat controls are deliberately distinct:
- closed-fist thrust → left jab/right cross (anatomical hand)
- hold index + middle finger extended, ring + little curled for 150 ms → virtual kick; release before repeating
- land hits to build Chi; at 100% the actual avatar fingertips glow
- hold both closed fists high and still for 300 ms → Palmstorm; consumes the charge and clears fingertip glow immediately.

The old low-fists kick mapping has been removed. Input observations older than 400 ms cannot generate attacks. The VRM0 forward kick and local world-facing hit cone are covered against the real shipped skeletons/Three.js rotation.

## Reproducible tests

```sh
bun test tests/camera-first.test.ts tests/local-strike-check.test.ts tests/vrm-kick-skeleton.test.ts tests/chi-fingertips.test.ts
bun run build:static-beta
# Serve dist-static-beta on localhost; use the same Chromium and Playwright
# configuration as test:simple-camera-entry.
bun run test:core-combat
```

The browser integration uses a fake webcam and deterministic landmark frames, but runs the production gesture engine, provider, input hub, game HP/Chi state, and loaded avatar rig. It verifies damage, charge and cast, not real camera accuracy or performance. If the test computer has software GL only, `PALMSTRIKE_TEST_SKIP_RASTER=1` can isolate that state/animation test from expensive raster draws after entering the real arena. That mode is not FPS or visual verification.

An independent low-load browser detector check used the official MediaPipe fist and victory images plus a thumb-up negative control, each native, reduced to 320×240 preserving aspect, mirrored, and rotated 15°. All 12 variants produced a real hand detection; the four Victory variants produced a single kick action on continuous timed replay. The four fist variants produced one anatomical punch when translated synthetically. These are real detected landmarks but artificially timed/moved, not physical webcam movement. Do not commit the photos or imply live performance.

Physical acceptance is still required on the player's device: in Practice with the target in reach, demonstrate left/right punches reducing HP, V-sign kick reducing HP, Chi charging, all ten fingertip lights at full charge, one special consuming Chi, and a second charge/cast. Note whether raw detection is visible but late; don't call a release ready based on screenshot or a synthetic-only test.

## Chi projectile follow-up
Full-Chi special now launches two larger orbs from the actual hand origins in
ordinary Practice and all game packs. The first arriving orb resolves the
cast's damage; the companion is visual only after that hit. Ordinary punches
and kicks remain unchanged. The charge glow is brighter and remains tied to
the avatar fingertips, not the camera preview.

The room-server source similarly uses one authoritative special projectile per
target in every pack; the online renderer adds a second cosmetic orb without
another damage event. Both server implementations have matching regression
coverage. The static preview does not deploy the room server; online rooms
need a separately verified server rollout.

## Real MediaPipe/graphics contention diagnosis
The simulated landmark regression is necessary but insufficient. Use
`scripts/check-real-camera-contention.cjs` against a served static beta with
`PALMSTRIKE_REAL_FIST_IMAGE` and `PALMSTRIKE_REAL_PAIR_IMAGE` set to authorized
local JPEGs (a raised single fist and a 320×240 two-fist composition). The
script uses a canvas-fed MediaStream with the real production HandLandmarker
worker and actual WebGL rendering, reporting raw/accepted observations,
inference age, gesture results, and scene orb count. No raw user video uploads.
This is a hardware-dependent diagnostic, not a physical camera acceptance
test. Optional `PALMSTRIKE_CAMERA_REPORT` saves the local JSON report.

On severe measured contention, camera-priority rendering removes optional
scenery and simplifies lighting on the actual VRMs, preserving their textures,
geometry and skeletons as well as the map floor, ring, sky, and all gameplay.
Cinematic restores original materials and scenery. A sustained critical overload
can temporarily lower raster resolution; healthy tracking restores the original.
The stale-frame allowance is unchanged, and new attack/spell frames are not skipped.

Reproduction before the emergency reduction (software WebGL, actual CPU
MediaPipe, 320x240 photo-fed stream): 8 of 18 results usable, median result age
518ms, no spell. After raster draws were bypassed for diagnosis, 28 of 30
two-fist observations were usable, median 213ms, and one cast produced both
orbs and reduced HP by 30. This isolated game rendering/CPU contention as a
failure mechanism. Real-render results vary across hardware; comparisons
should use the same map and viewport, and actual player webcam tests remain
mandatory before release.

## Recover the early working fingertip route
The early main-branch tracker (video-input implementation) called
HandLandmarker.detectForVideo on the HTMLVideoElement itself, without an
intermediate ImageBitmap worker transfer. Restore that direct route by default
with the existing local GPU/CPU delegate selection, freshness checks, camera
stream ownership, and worker fallback. An explicit `?tracking=worker` URL is
retained for diagnostic comparison; the real-camera report uses direct by
default. The game still processes no camera imagery remotely.

Always show the raw local tracking fingertips as tiny neutral markers (a
lightweight DOM layer, not the old costly 3D ribbons). Gold charged markers
and avatar magic appear only at full Chi; consuming Chi clears charged
feedback. Camera practice starts at 65 Chi, so actual landed attacks visibly
increase the meter; manual practice still starts full. Closed fists and
V-signs do not steer the fighter away from its target.

A real MediaPipe photo-fed stream in an actually rendered 3D arena, direct
route selected, produced 78 fresh hand observations out of 92, median age
202ms; punches reduced HP and charged Chi from 65 to 100. The two-fist phase
produced 24 fresh observations out of 25, median 233ms, two scene orbs, 30
damage and Chi 0. Subsequent punches recharged Chi to 54. This is a real-model
and real-render test with synthetic photo motion, not a physical webcam test.

A subsequent run recognized punches but initially did not change HP or Chi.
Fresh local gesture edges are now drained through WebcamHandProvider and
InputHub immediately at detector arrival rather than waiting for the next
possibly late render tick. Held/stale controls still expire; online and
server-authoritative input keeps the existing tick path. This does not
award Chi for missed or out-of-range attacks.

The local attack clock now advances by bounded elapsed active time from the
actual gesture start rather than the capped physics movement step. This
prevents a 0.35s punch taking several seconds merely because graphics
updates are sparse, while preserving hitstop, one-hit resolution, and
unchanged online tick semantics. No attack advances before its input event.

## Two-cast Chi and hands-free match entry
A completed charge arms two casts. A clean hit from the first takes exactly
30 HP and leaves one reserved cast (50% Chi). A clean hit from the second
takes exactly 15 HP and leaves 0%. Hits do not refill Chi while the reserved
cast remains; after spending it, ordinary landed attacks recharge the next
cycle. Misses/blocks still consume the cast and normal defenses remain.
The two orbs are one damage event. Both local fighters, including normal AI
opponents, and the authoritative Node/Worker room source follow the same
cycle. Room spells capture damage at launch, not at arrival.

Camera permission, detector initialization, a fresh frame (which may contain
zero hands), and the existing fighter loading/countdown remain required for
public play. Displaying a hand or a gesture is no longer an entry requirement.
Camera-only Practice remains a stationary target; opponents in actual matches
can charge and cast their own Chi.

The static device-test preview updates local gameplay only, not the deployed
multiplayer room server.
