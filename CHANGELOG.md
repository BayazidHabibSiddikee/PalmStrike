# Changelog

## Unreleased
- Added distinct printable codes for Chevalier and Soulsucker sword markers.
- Added marker identity and planar angle decoding, pose smoothing and short tracking-loss hold.
- Added local Sword Duel auto-selection after a stable high-confidence marker reading.
- Added synthetic tests for marker identity, angle and tracking behavior.
- Added multi-marker frame detection while retaining the single-marker API.
- Added detector configuration and scan timing/pixel metrics.
- Added live marker identity, confidence and angle visualization in the webcam preview.
- Added an opt-in local marker scan microbenchmark.
- Corrected multi-marker detector metrics to report cumulative pixel scans, elapsed time and result count for the complete frame pass.
- Added configurable marker-loss grace with a 220 ms default and regression coverage for retained weapon identity and stale-state expiry.
- Evaluated browser markerless detection options. Recorded why generic COCO models cannot identify swords and the dataset, licensing and device validation required before custom model integration.
- Audited camera processing, server authority, socket limits, dependencies and GitHub controls. Recorded the unprotected `main` branch and rate-limit/action-pinning work as release hardening tasks.
- Pinned quality-workflow actions to verified commit SHAs and enabled weekly Dependabot checks for GitHub Actions.
- Added a seven-day Dependabot version-update cooldown while preserving immediate security update eligibility. Ran Semgrep's focused security rules across source and deployment files.
- Corrected asymmetric marker-code projection to use measured ellipse axes under vertical foreshortening. Added synthetic perspective, lighting-gradient, partial-ring-occlusion and blur regressions.
- Added anatomical-side hysteresis while marker-to-hand distance is ambiguous, allowing a clear marker transfer only after the opposite grip is measurably closer.
- Changed local authoritative room-code generation to Node's cryptographic random integer API, matching the Cloudflare Worker.
- Replaced fixed marker identity confidence with a ring/code contrast heuristic and smoothed marker angle along the shortest circular path.
- Expanded the CPU marker benchmark to report one-coded-marker and dual-coded-marker scan latency.
- Expanded new printable sword identity codes to five asymmetric positions while retaining legacy three-mark decoding; damaged low-confidence codes remain unassigned.
- Camera track loss now stops stale hand polling and surfaces the existing recovery state.
- Camera permission, device absence and unsupported constraints now map to shared tested user-facing states.
- Added a local contract test for Cloudflare Worker health and voice configuration fields.
