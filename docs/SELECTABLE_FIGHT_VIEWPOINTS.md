# Selectable fight viewpoints

Continues `feature/adaptive-fight-camera`, preserving all five maps and their
graphics profiles. This is a device-local presentation preference; it never
changes webcam consent, combat input, physics, hit registration, multiplayer
state, or a replay's independent shot selection.

| View | Composition |
| --- | --- |
| Auto (default) | Original adaptive three-quarter camera |
| Side | Stable approximately side-on angle, lower near center |
| Wide | Larger distance and wider lens for reading arena scenery |
| High | Elevated tactical overview useful for groups |

During a fight, use **View** in the bottom dock (show the dock if collapsed)
or the dedicated control in camera-free practice. Press **V** to cycle.
Settings → Graphics → Fight viewpoint is available before a match. Older
saves use Auto; the selected viewpoint persists locally. Replay keeps its own
Director, Broadcast, Low, Orbit and Shoulder choices.

Each selected fight mode uses the same silhouette fitting and camera-facing
edge clearance response. Normal switching damps the yaw, elevation, distance
and lens without resetting the combat camera or snapping the fighter positions.
Reduced-motion preference makes an explicitly selected viewpoint change
without an animated transition and still suppresses impact shake. Input
fields do not trigger the shortcut. No backend service or new graphics asset.

## Test coverage

Projection checks cover moving/crossing fighters, viewport changes and smooth
preset changes; settings migration, keyboard shortcuts and local persistence
are exercised against the actual source and state. The real map raycast test
now checks 11,520 sampled sightlines: five maps × four presets × two aspect
ratios × 24 angles × two separations × two fighters × three height samples.
This is sampled static geometry (not exhaustive live occlusion or a camera
collision solver). The existing browser smoke script includes View button
cycling and keyboard control; run with Playwright/Chromium against a local
production server on port 4173. Real device gameplay and FPS require separate
testing.
