# PalmStrike roadmap

1. Advanced marker identity and orientation, then pose calibration.
2. Temporal prop tracking, confidence, occlusion recovery and multi-marker support.
3. Evaluate markerless vision on supported devices using measured size, latency and data availability.
4. Calibrated square-marker pose is wired to local weapon-hand rendering; validate on physical recordings, resolve planar ambiguity and harden recovery.
5. Improve onboarding, camera recovery, accessibility and performance.
6. Complete security, dependency and release audits.

Arena admission limits are implemented; staging bindings, shared-network validation and deployment remain open. Camera calibration math is a foundation only: capture calibration, reliable correspondences, 6DoF solving and local replay remain to be implemented and validated.

An initial planar pose estimate is available for explicit correspondences, with bounded outlier consensus when at least six points are supplied. The four-corner square-marker path is integrated into local Sword Duel rendering; ambiguity handling and real-world validation remain outstanding.
The workbench can import externally measured intrinsics and estimate a pose from manually selected corners or an experimental square marker. Corner extraction now covers diagonal synthetic rotations; robust automatic tracking and a calibration wizard remain open.
An optional offline OpenCV tool estimates intrinsics from local checkerboard photos and rejects near-identical detected views; physical validation and the in-browser collection wizard remain open.
The workbench can explicitly save unmirrored camera frames for offline calibration; automatic capture guidance and calibration remain open.
Experimental square poses have quaternion smoothing, an explicitly marked short-loss hold and Three.js camera-coordinate conversion. Local VRM sword-hand translation and orientation consume these poses when calibration matches. Physical validation remains open.
The workbench detects two separated square identities with independent smoothing; duplicate printed IDs require a future persistent tracking scheme.
Calibrated experimental poses can be inspected as projected marker axes in the workbench; validate alignment on physical camera recordings before use in gameplay.
Imported calibration can be saved and reset locally per camera and capture resolution; recorded video requires an explicit calibration import.

A separate local camera workbench supports explicit video recording and replay with marker detection; calibration and richer tracking diagnostics remain open.
The workbench can optionally load the bundled hand model and overlay anatomical hand skeletons; it samples hand inference at most ten times per second.
Marker scans reuse their masking buffer; end-to-end camera and device performance still requires measurement.
The markerless dataset workflow includes a local manifest gate; rights review, actual capture, training and held-out device evaluation remain open.
Marker assignment now considers both anatomical grips together and recent weapon IDs; physical crossing and occlusion tests remain open.
Workbench metrics distinguish processing, display and video callbacks and exclude frozen time; true end-to-end and device performance remain unmeasured.

Evidence and known limits are tracked in `TASKS.md`, `PROGRESS.md`, and `KNOWN_ISSUES.md`.
