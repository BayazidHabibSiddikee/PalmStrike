# Engineering tasks

## In progress
- [x] Add distinct printed codes for both registered sword markers.
- [x] Decode marker identity and in-plane orientation in the camera detector.
- [x] Add synthetic rotation and identity regression tests.
- [x] Feed stable high-confidence marker identity into local sword selection with a stability window.
- [ ] Add calibrated camera intrinsics and full 6DoF marker pose; current ellipse-axis code projection is tested synthetically only.
- [x] Add a multi-marker detection API while preserving the legacy single-marker method.
- [x] Expose configurable contrast, size, ring-match, code-confidence and result-count thresholds plus scan timing metrics.
- [x] Show decoded marker identity, confidence and angle in the webcam debug preview.
- [x] Add a repeatable CPU microbenchmark for one- and two-marker coded scans; physical camera latency remains open below.
- [x] Stop polling and surface recovery status when an active camera video track ends.
- [x] Centralize camera permission, missing-device and constraint error mapping and test browser names.
- [x] Track up to two marker detections independently on anatomical hands and show both in the debug preview.
- [ ] Validate multi-marker identity continuity through hand crossings and real-camera occlusions. A configurable 220 ms loss grace and established-side hysteresis now retain brief hand identity; physical crossing and camera validation remain open.
- [ ] Benchmark latency and validate print distance, lighting, blur and partial occlusion.
- [x] Audit available model and dataset files. Only the licensed hand-landmarker model is bundled; no weapon detector or labelled weapon dataset exists in the repository.
- [x] Evaluate current markerless model options against licences, size, browser support, class labels and published latency. No generic model can recognize swords; do not integrate without a rights-cleared dataset and target-device measurements. See `docs/MARKERLESS_MODEL_EVALUATION.md`.
- [ ] Collect and label a rights-cleared sword dataset, train a browser-compatible custom detector and validate it on held-out webcam recordings before integration.
- [x] Audit source privacy, server authority, socket limits, dependencies, workflow permissions and GitHub repository controls. Findings are in `docs/SECURITY_AUDIT.md`.
- [ ] Configure GitHub branch protection and restrict allowed Actions (external repository settings).
- [x] Pin quality workflow actions to immutable commit SHAs and enable weekly GitHub Actions Dependabot updates.
- [ ] Add edge rate limiting for room and connection creation.
- [ ] Review third-party AdSense and Google Fonts loading against the product privacy and consent policy.
- [ ] Complete multi-device, production privacy, load and platform validation against deployed services.
- [ ] Deploy current Worker source and rerun `node scripts/check-deployed-worker.mjs` (current deployed endpoint lacks voice health fields).
- [x] Add a local Worker health-route contract test for voice configuration fields.
- [x] Scan the Bun lockfile for known dependency vulnerabilities.
