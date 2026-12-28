# Local webcam AI build and browser verification

PalmStrike previously loaded the MediaPipe runtime from jsDelivr and its
hand model from Google Cloud Storage at the instant a player enabled the
camera. A flaky CDN could leave the game unable to start its principal
camera-controlled mode.

The game now loads only the same-origin, versioned static directory
`/hand-ai/0.10.35/`. There is no external inference service, runtime model
CDN or paid GPU. The player device executes MediaPipe, with the existing
GPU delegate followed by CPU fallback when GPU initialization fails.
No webcam permissions are requested and no model/WASM bytes are downloaded
until the explicit camera action.

## Exact assets and release provenance

- Google MediaPipe Hand Landmarker Full FP16, official version-1 Google
  download, 7,819,105 bytes, SHA-256
  `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`.
  The downloaded bytes match the [LiteRT model card](https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full)
  and its stated Apache-2.0 license. The [Google task docs](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker)
  describe the on-device 21-landmark model.
- The locked `@mediapipe/tasks-vision@0.10.35` runtime declares Apache-2.0.
  All three WASM/loader alternatives (SIMD, module and non-SIMD) have
  explicit SHA-256 pins in `scripts/hand-ai-manifest.json`. The production
  artifact checker verifies bytes and inventory including license/notice.
- Build adds nine separately served files (41,585,569 bytes total). The
  largest is 11,153,641 bytes, below Cloudflare's
  [25 MiB individual static asset limit](https://developers.cloudflare.com/pages/platform/limits/).
  Only the chosen WASM/loader and model are needed for a player's camera,
  rather than all three WASM alternatives. Serve these static assets from
  the same Pages/static-origin site as the app, not an inference Worker.
  This does not claim that a specific Cloudflare account has been deployed.
- The generated bundle is not committed to Git. The initial build downloads
  the pinned model into ignored `.hand-ai-cache/`; future builds verify
  cache contents and use them offline. A corrupt cache fails closed. The
  package's six local runtime files are verified before emit. Source
  credits link the emitted Apache license and notice. The existing VRM
  release holds remain unchanged.

## Build and verification

```sh
bun install --frozen-lockfile
bun run prepare:hand-ai
PALMSTRIKE_HAND_AI_OFFLINE=1 bun run build
bun run check:hand-ai
bun run check:hand-ai-dist
bun run check:bundle
```

A fresh build needs permission/network to the one public Google model
URL. After verifying the cache, an offline build requires no download.
Node's dev server and production server expose the same versioned files;
the production server caches immutable bytes and returns 404 (not SPA HTML)
for a missing hand-tracker file. Bump the versioned URL and hash manifest
together if changing the model or runtime later.

## Real-browser camera-path test

`scripts/check-webcam-browser.cjs` runs genuine MediaPipe WASM detection,
but uses a canvas-backed native MediaStream rather than a person's webcam.
The fixture is Google's public
[thumb_up.jpg](https://storage.googleapis.com/mediapipe-assets/thumb_up.jpg)
test photo. It is not a deployable game asset. Download separately and set
`PALMSTRIKE_HAND_FIXTURE` to its absolute path (the script verifies the
photo hash). Follow the portable Playwright/Chromium configuration in
[BROWSER_DEVICE_READINESS.md](BROWSER_DEVICE_READINESS.md).

Initial actual Chromium/SwiftShader results (before the preflight responsiveness change):
- No camera requests or hand model downloads on title before Enable Camera.
- Local WASM loader JS, WASM binary and pinned task all returned HTTP 200;
  the real detector initialized with external requests blocked.
- Blank canvas: no hand and no ready-fight state. Displaying the official
  photo through native MediaStream produced a detected hand, confirmed by
  the game's real readiness message (no mocked inference).
- Turning the camera off stopped the native video track, cleared readiness,
  and no video or landmarks left the page.
- Headless software rendering was too slow to confirm three consecutive
  fresh hand frames; competitive entry was correctly still gated. This is
  not a physical camera, phone FPS or gesture-recognition benchmark.

The follow-up [camera preflight responsiveness](CAMERA_PREFLIGHT_RESPONSIVENESS.md) stage achieved three fresh observations in the same browser. The browser script now requires readiness and verifies the render pause/resume as well.
