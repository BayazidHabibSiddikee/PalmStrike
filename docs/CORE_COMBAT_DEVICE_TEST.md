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
