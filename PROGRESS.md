# Verified progress

## 2026-12-21
- Added asymmetric weapon code marks to `public/weapon-marker.svg`.
- Detector decodes the two registered sword IDs and estimates in-plane angle.
- `node --import tsx --test tests/marker.test.ts` passed 4 tests, including both identities at 0, 45, 90 and 180 degrees.
- Temporal smoothing keeps raw motion for strike detection; focused marker tests still pass, including brief loss and recovery.
- `bun run lint`, `bun run test`, `bun run build`, `bun run check:bundle`, `node --check cloudflare/worker.js` and `node scripts/pack-motions.mjs --check` passed after the marker changes. The full test runner passed (72 tests).
- Added repository guidance and architecture/testing/release notes in `AGENTS.md`, `ARCHITECTURE.md`, `TESTING.md`, `CHANGELOG.md` and `KNOWN_ISSUES.md`.
- Added `MarkerDetector.detectAll` and verified two separated marker identities in one synthetic frame (5/5 focused marker tests pass).
- Added configurable detector thresholds and per-scan pixel/time metrics. Typecheck and 6/6 focused marker tests pass.
- Webcam preview now shows marker ID, confidence, angle and an orientation arrow. Full suite passed 74 tests; lint, build and bundle budget passed.
- Full repository audit and production readiness are not complete. See `TASKS.md` and `KNOWN_ISSUES.md`.
