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
- Camera track loss now stops stale hand polling and surfaces the existing recovery state.
- Camera permission, device absence and unsupported constraints now map to shared tested user-facing states.
- Added a local contract test for Cloudflare Worker health and voice configuration fields.
