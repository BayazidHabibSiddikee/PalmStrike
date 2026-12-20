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
- Added `bun run benchmark:marker`; on this environment the 320×240 synthetic single-ring scan measured 0.608 ms median and 1.164 ms p95 over 50 warmed runs. This does not measure camera capture or multi-marker end-to-end latency.
- A subsequent run after detector configuration changes measured 1.685 ms median and 7.670 ms p95. This latest sample supersedes the earlier figures; both are host-sensitive synthetic CPU microbenchmarks only.
- Audited model assets and `gestureEngine.ts`: only the Apache-2.0 MediaPipe Hand Landmarker is bundled, with GPU then CPU fallback and two-hand input. No weapon detection model or labelled weapon dataset exists. Architecture and blocker docs now state that markerless detection needs an independently evaluated model and dataset.
- Camera video-track termination now stops tracking, clears stale hand/marker state and reports `Camera Disconnected` through the existing app recovery callback. Lint and all 74 automated tests pass.
- Centralized camera startup error mapping, including `SecurityError` and `OverconstrainedError`; focused camera and webcam tests pass 11/11. One parallel full-suite run timed out in two multiplayer tests; the isolated multiplayer suite then passed 8/8, consistent with load-sensitive timing.
- Trivy 0.77.0 filesystem vulnerability scan completed against `bun.lock`: 0 findings. This checks known vulnerabilities in the locked dependency versions at scan time, not application security or future disclosures.
- Read-only `node scripts/check-deployed-worker.mjs` found the deployed Worker is outdated (voice health fields missing). Recorded as a release blocker; no deployment was attempted.
- Added a local deployed-Worker health contract test; `node --import tsx --test tests/worker-room.test.ts` passes 5/5. This validates source, not the stale live deployment.
- Full repository audit and production readiness are not complete. See `TASKS.md` and `KNOWN_ISSUES.md`.
- Corrected multi-marker frame metrics so they include every candidate pass and the final empty pass. The focused marker suite passes 6/6; the full suite passes 79/79, lint, production build, bundle budget, Worker syntax, motion-library validation and Trivy vulnerability scan all pass.
- Extended marker tracking loss grace from 120 ms to a configurable 220 ms default. Added a regression test confirming anatomical side and weapon identity survive brief occlusion, then expire without a stale attachment. Physical camera validation remains open.
- Reviewed browser object-detection candidates and documented platform, class coverage, published model size/latency and licensing constraints in `docs/MARKERLESS_MODEL_EVALUATION.md`. The generic MediaPipe COCO model has no sword class; model integration is correctly gated on a rights-cleared dataset and held-out device evaluation.
- Audited security and privacy surfaces. Webcam frames stay local, server combat remains authoritative, voice calls use connection tokens, and both room servers bound message size/rate. Trivy found zero HIGH/CRITICAL lockfile CVEs. Gitleaks' two redacted hits were verified as a save key namespace and public AdSense ID. GitHub reports `main` unprotected, no rulesets, and Actions allowed by repository policy; documented those release blockers without changing external settings.
- Pinned quality-workflow actions to verified full commit SHAs and added weekly GitHub Actions Dependabot updates. Workflow YAML parsing and SHA-to-release-tag checks were run after this edit.
- Completed Semgrep `p/security-audit` over 55 source/configuration files with no findings. Reviewed general auto-rule warnings and recorded third-party AdSense/fonts privacy review as open work. Added seven-day Dependabot update cooldown without delaying security updates.
- Synthetic marker robustness tests now cover elliptical foreshortening, moderate luminance gradients, mild blur and small ring occlusion. The new foreshortening test failed before the decoder used the measured minor axis and passes after the fix; the focused marker suite passes 10/10.
- After the foreshortening fix, `bun run lint`, the full suite (84/84), production build, bundle budget, Cloudflare Worker syntax, motion-library check, and Chromium production smoke test all passed. The build still emits the existing large-chunk advisory while meeting the configured bundle budget.
- Added marker-side hysteresis for near-equal hand distances and passed a regression that keeps the established side through wrist crossing, then transfers after clear separation. GestureEngine now supplies both anatomical grips to both marker trackers for ambiguity decisions.
