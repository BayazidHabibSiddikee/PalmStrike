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
- Open `/camera-workbench.html` on the local production server to inspect markers, export aggregate JSON metrics, or explicitly record and replay a video. Video stays local; processed FPS is not rendering FPS or capture FPS. `NODE_PATH=<playwright-directory> node scripts/check-camera-workbench.cjs` checks synthetic capture, recording and replay against a running server (use `PALMSTRIKE_TEST_URL` to override the default).
- Enable the optional hand skeleton overlay in the workbench to load the bundled MediaPipe model. The browser smoke test runs inference on a synthetic blank stream; it does not validate hand detection or handedness on real people.

Marker unit fixtures are in `tests/marker.test.ts`. They cover five-position asymmetric codes for two identities, four planar angles, legacy three-mark codes, damaged-code rejection, synthetic ellipse foreshortening, scale variation, moderate luminance gradients, small ring occlusion, mild blur, unmarked-ring rejection, confidence thresholds, circular angle smoothing, swing rearming, ambiguous hands and brief loss. Confidence is heuristic and these synthetic fixtures do not establish camera accuracy under real perspective, motion blur, hand occlusion or varied lighting. Use physical-camera recordings and report measured latency before making those claims.
