# Browser and device-readiness pass

The full combined five-map build was run with locally installed,
version-pinned Chromium 158 and Playwright Core 1.66.1 (SwiftShader CPU
WebGL 2), on a loopback production server. No hosted GPU or billable
deployment was used. This is browser-emulated testing, not physical phone FPS.

## Reproduced and repaired startup defects

- **Empty page without external network:** XRBlocks tried to automatically
  initialize a desktop VR simulator and download an unrelated living-room
  model from jsDelivr. The request failed and prevented normal startup.
  The game now disables the simulator/autostart path. Its own Three scene and
  native webcam permission workflow remain independent; the real XR control
  remains eligible on browsers exposing WebXR. A visible startup panel and
  retry message replace a blank screen if initialization fails.
- **Intermittently unclickable arena picker:** HUD polls replaced all arena
  buttons on each render, detaching the target between pointer events. The
  six keyed DOM buttons are retained and their selected/locked states
  updated in place. The menu now accurately describes the five combat maps.
- **Short landscape practice:** controls previously covered the center of
  the fighting floor. They now sit in left/right clusters and a low central
  view/exit control, leaving more of the fighters visible.

## Local browser verification

The browser script supports a configured local executable/module, viewport,
profile, touch emulation, a fast map sweep and optional device rotation.
It blocks third-party requests during automation, so tests do not contact
advertisers or external services. The production game retains its existing
ads and font configuration. Webcam AI still uses its previous model/CDN
configuration when the user enables it; a real hand-camera test is a
separate remaining task.

Example with Playwright and its installed Chromium:

```sh
VITE_ARENA_URL=same-origin bun run build
NODE_ENV=production PORT=4173 bun server.ts &
# With Playwright installed separately (NODE_PATH points at its node_modules):
node scripts/check-heritage-browser.cjs
# Fast 390x740 touch-layout smoke; rotate to landscape before exiting:
PALMSTRIKE_TEST_MAP=mountain_dojo PALMSTRIKE_FAST_SWEEP=1 \
 PALMSTRIKE_TEST_PROFILE=smooth PALMSTRIKE_VIEWPORT=390x740 \
 PALMSTRIKE_TOUCH=1 PALMSTRIKE_ROTATE=1 PALMSTRIKE_SAMPLE_FRAMES=6 \
 node scripts/check-heritage-browser.cjs
```

For a portable Chromium use `PALMSTRIKE_PLAYWRIGHT_MODULE` and
`PALMSTRIKE_CHROMIUM_PATH`; if necessary provide the browser's launch-argument
array as JSON in `PALMSTRIKE_CHROMIUM_ARGS`. Keep third-party browser tools and
captures outside the repository using `PALMSTRIKE_CAPTURE_DIR`. On isolated
command environments, launch the local server and browser in the same shell.

The functional desktop run entered Mountain Dojo, cycled all four viewpoints,
used the keyboard shortcut, executed the real PBR and cinematic shaders and
registered damage (115 → 106 HP). No camera-free practice action was scored or
sent to multiplayer. Repository tests cover the actual bootstrap and keyed
arena-button lifecycle (178 passed). Bundle budget passed. No public release,
third-party asset clearance or real-device camera validation is implied.

### Observed browser results

- Actual 640×400 Cinematic sweep: Mountain Dojo, Sky Shrine, Amber Aqueduct,
  Frostbell Monastery and Dark Arena each selected, started practice,
  switched views and rendered a frame. All five showed active material
  shader execution and new framebuffer copies; no WebGL/page errors.
- Actual desktop functional run: all four viewpoints and a keyboard
  shortcut, local jab reduced opponent HP from 115 to 106.
- Actual 390×740 touch emulation, Smooth: tapped arena/practice/view
  controls; surface shader ran, no cinematic copies. Rotated to 740×390;
  every practice button's center remained reachable. Visual captures
  confirmed both bundled default fighters visible and clearer center.
- Six sample frame intervals on software SwiftShader in portrait measured
  median 833.3 ms and p95 1066.7 ms at 331×629 drawing buffer. This is a
  slow software renderer, **not** a phone performance benchmark.
- Third-party HTTP resources deliberately blocked (2, ads and fonts);
  no simulator room download after the fix.
