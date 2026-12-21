# PalmStrike roadmap

1. Advanced marker identity/orientation and guided calibration with metric view-diversity checks when matching intrinsics exist.
2. Temporal prop tracking, confidence, occlusion recovery and multi-marker support.
3. Evaluate markerless vision on supported devices using measured size, latency and data availability.
4. Calibrated square-marker pose is wired to local weapon-hand rendering and checkerboard pose diversity; validate both on physical recordings, resolve planar ambiguity and harden recovery.
5. Improve onboarding, camera recovery, accessibility and performance.
6. Complete security, dependency and release audits.

Arena admission limits are implemented; staging bindings, shared-network validation and deployment remain open. Camera calibration includes guided frame capture, checkerboard detection, offline fitting and held-out evaluation. Matching-intrinsics pose and diversity paths are synthetic-validated; physical validation remains open.

An initial planar pose estimate is available for explicit correspondences, with bounded outlier consensus when at least six points are supplied. The four-corner square-marker path is integrated into local Sword Duel rendering; ambiguity handling and real-world validation remain outstanding.
The workbench can import intrinsics and estimate checkerboard and square-marker poses; an optional offline OpenCV tool fits checkerboard intrinsics and evaluates held-out views. Physical validation remains open.
The browser wizard guides nine local checkerboard captures, measures basic image quality, overlays corners, and gates repeats by metric pose when a matching profile exists (image-space heuristics otherwise). The first-time calibration path has no trusted intrinsics, so its view-diversity check is still heuristic until the offline fit.
The workbench can explicitly save unmirrored full-resolution camera frames for offline calibration and automatically capture stable, distinct views when the available profile supports pose checks.
Experimental square poses have quaternion smoothing, an explicitly marked short-loss hold and Three.js camera-coordinate conversion. Local VRM sword-hand translation and orientation consume these poses when calibration matches. Physical validation remains open.
The workbench detects two separated square identities with independent smoothing; duplicate printed IDs require a future persistent tracking scheme.
Calibrated experimental poses can be inspected as projected marker axes in the workbench; validate alignment on physical camera recordings before use in gameplay.
Imported calibration can be saved and reset locally per camera and capture resolution; recorded video requires an explicit calibration import.

A separate local camera workbench supports explicit recording, timeline scrubbing, play/pause, frame stepping, adjustable replay speed, side-by-side raw/filtered poses, confidence, pose residual, per-stage latency and workbench frame-rate graphs. Confirmed sensor-drop and identity-switch metrics, game FPS and physical-camera validation remain open.
The workbench can optionally load the bundled hand model and overlay anatomical hand skeletons; it samples hand inference at most ten times per second.
Marker scans reuse their masking buffer; end-to-end camera and device performance still requires measurement.
The markerless dataset workflow includes a local manifest gate; rights review, actual capture, training and held-out device evaluation remain open.
Marker assignment now considers both anatomical grips together and recent weapon IDs; physical crossing and occlusion tests remain open.
Workbench metrics distinguish processing, display and video callbacks and exclude frozen time; true end-to-end and device performance remain unmeasured.

Evidence and known limits are tracked in `TASKS.md`, `PROGRESS.md`, and `KNOWN_ISSUES.md`.
