# Testing

Install locked dependencies with `bun install --frozen-lockfile`.

- `bun run lint` type-checks browser and server TypeScript.
- `bun run test` runs Node tests for combat, input, assets, campaign and multiplayer.
- `bun run build` creates production browser assets.
- `bun run check:bundle` enforces entry and engine bundle budgets.
- `node --check cloudflare/worker.js` checks Worker syntax.
- `node scripts/pack-motions.mjs --check` verifies generated animation packs.
- `bun run benchmark:marker` measures 50 warmed coded-marker scans at 320×240 for both one marker and two markers. It reports median and p95 and remains a local CPU microbenchmark, not an end-to-end camera benchmark.
- CI runs a Chromium Sword Duel startup and marker artwork smoke test.
- `node --import tsx --test tests/arena-admission.test.ts tests/camera-calibration.test.ts` checks admission with mocked bindings and synthetic calibrated ray projection; neither substitutes for staging or physical-camera validation.
- `node --import tsx --test tests/planar-pose.test.ts` checks a synthetic distorted tilted plane, a corrupted correspondence and a degenerate point layout. It does not validate real-camera pose accuracy.
- The planar solver's deterministic consensus accepts six to twelve unique correspondences, requires at least 80% and five inliers, and reports inlier and total counts. The manual workbench currently supplies only four corners and therefore cannot reject an individual incorrect click through consensus. The solver is not yet validated for real camera noise or planar ambiguity.
- Open `/camera-workbench.html` on the local production server to inspect markers, export aggregate JSON metrics, or explicitly record and replay a video. Video stays local. Rates exclude frozen and stopped time; processed FPS, workbench display callback FPS and observed video callback FPS measure distinct stages. Missed video callbacks are gaps in browser-reported presented-frame numbers, not confirmed camera sensor drops; unsupported browsers report null. `NODE_PATH=<playwright-directory> node scripts/check-camera-workbench.cjs` checks synthetic capture, recording, frozen metrics and replay against a running server (use `PALMSTRIKE_TEST_URL` to override the default).
- Enable the optional hand skeleton overlay in the workbench to load the bundled MediaPipe model. The browser smoke test runs inference on a synthetic blank stream; it does not validate hand detection or handedness on real people.
- For the experimental pose diagnostic, import a JSON object with numeric `width`, `height`, `fx`, `fy`, `cx`, `cy`, `k1`, `k2`, `p1`, `p2` and `k3` for the exact source resolution. Enter the square's measured width in millimetres, freeze the frame and select its four corners in marker order. Translation is in metres in camera coordinates (+X right, +Y down, +Z forward); rotation columns and RMS error are exported with metrics. Four manually selected points and low reprojection error do not resolve planar ambiguity or validate calibration. The browser smoke uses synthetic points and intrinsics only.
- The workbench can save imported calibration to browser local storage for the current camera ID and resolution and remove it with Reset. Camera IDs may change when browser permissions or site data change; replay files require a fresh explicit import. `tests/calibration-store.test.ts` covers isolation, reset, corrupt data and unavailable storage.

Marker unit fixtures are in `tests/marker.test.ts`. They cover five-position asymmetric codes for two identities, four planar angles, legacy three-mark codes, damaged-code rejection, synthetic ellipse foreshortening, scale variation, moderate luminance gradients, small ring occlusion, mild blur, unmarked-ring rejection, confidence thresholds, circular angle smoothing, swing rearming, ambiguous hands and brief loss. Confidence is heuristic and these synthetic fixtures do not establish camera accuracy under real perspective, motion blur, hand occlusion or varied lighting. Use physical-camera recordings and report measured latency before making those claims.
The full-circle synthetic identity check exercises 24 rotations per marker using angular error that distinguishes a 180-degree mistake. Multi-marker tests also check that input pixels remain unchanged across repeated scans.
Marker and webcam tests cover joint assignment, a greedy-assignment failure case, ambiguous single markers, synthetic wrist crossings, reordered detections and clear transfers. They do not prove identity stability for real webcam recordings.
