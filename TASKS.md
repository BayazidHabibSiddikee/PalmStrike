# Engineering tasks

Latest verified milestones: calibrated square-marker poses drive local Sword Duel hands; duplicate square IDs have independent persistent tracks, and the workbench exposes local calibration error reports and target tracking event counters. See `PROGRESS.md`. Physical-camera validation remains open.

Latest combat milestone: shared local/server stamina rules, bounded punch/heavy/kick capsules, keyboard kick input, and stamina HUD are implemented. A deliberate hand gesture now commands the existing kick action; physical webcam validation remains open.

Webcam kick command update: a deliberate normalized two-finger-low → fast upward fist gesture now emits the existing KICK action. This is a hand command, not leg tracking. Synthetic detector and GestureEngine coverage pass; physical-camera validation is still open.

## In progress
- [x] Add authoritative stamina costs, held-guard drain, release at exhaustion, recovery, backward-compatible persisted Worker state, and HUD feedback.
- [x] Replace oversized melee center-distance checks with front-facing capsule checks in local combat, Node rooms, and Cloudflare rooms; add kick move, animation mapping and keyboard V input.
- [ ] Validate hand-command kick reliability with consented physical-camera sequences; retain clear separation from punches and defensive gestures. Physical leg tracking is out of scope.
- [ ] Validate kick gesture on a real webcam across camera angle, distance, handedness/mirror settings, and tracking interruptions. Current results are synthetic only.
- [ ] Add real-device gameplay validation for melee contact alignment, kick pose quality, and stamina feedback.
- [x] Run full regression suite, TypeScript lint, production build, bundle check, Worker syntax check, and diff whitespace validation for the combat and webcam kick gesture milestone (434 tests passed).
- [x] Reconcile remote arena-admission PR #1 with the development branch: verified the Worker and tests already contain its implementation, merged its branch ancestry, and retained the existing staging-specific documentation. PR #2's standalone pose lab is superseded by the integrated camera workbench and remains excluded.
- [x] Add a no-storage physical-camera benchmark for cadence, detector-only and detector-plus-tracker latency, per-weapon detections and track identity changes, with bounded CLI options and summary tests. Current live measurements do not include a target and do not establish recognition accuracy.
- [x] Fix the production camera-settings Chromium smoke to wait for navigation commit and the restored settings control instead of the full load event; local Chromium now passes this previously flaky reload path.
- [x] Locate and verify the reported calibration commits `83c4c45` and `a6e6e49`. GitHub API lookup confirmed both exact commits; fetching them showed the chain `83c4c45` → `a6e6e49`, and both are ancestors of the pushed `feature/palmstrike-combat` branch.
- [x] Add a local-only human review page for validated weapon dataset annotations, with normalized box overlays, split filtering and safe no-overwrite output. Automated tests cover generated content, validation failures and path containment; real labeled data is still unavailable.
- [x] Bound shared motion loading and request cancellation on timeout.
- [x] Retry failed VRM motion packs with bounded backoff while preserving already loaded actions.
- [x] Align independent foot contact shadows with the foot direction for procedural and VRM rigs.
- [x] Enter gameplay only after successful hand inference, recover GPU inference failures with CPU, and release stalled camera sessions with a retry message.
- [x] Show the saved Arcade stage, difficulty, score, and expandable route with opponent and completion details. Preview the next arena on victory.
- [x] Filter anatomical hand positions and velocities independently, bound reacquisition steps, and suppress ambiguous handedness samples. Verify both punch sides with synthetic landmarks.
- [x] Recover interrupted online fighters within 15 seconds using private rotating session tokens, clear held inputs, and expire abandoned sessions on both servers.
- [x] Preserve active room membership on invalid join requests and verify eight-player host transfer and synchronized movement through the production server.
- [x] Verify the production 4v4 lobby through a real Chromium pointer click after authoritative readiness; confirm balanced teams and replicated movement across all eight players, and run the smoke in CI.
- [x] Compare health percentages at local round timeouts and replay tied rounds without awarding a win.
- [x] Add direction-aware procedural gait with smoothed transitions and alternating foot lift for fallback and VRM rigs.
- [x] Connect selected difficulty to tactical decisions and add delayed, interruptible counters to observed misses with regression tests.
- [x] Improve village sand relief, add instanced ground cover and tree contact shading, and review the rendered scene in Chromium.
- [x] Add camera selection and local preference in Settings, refresh available devices, and verify live switching with synthetic Chromium capture.
- [x] Preserve the pending play action when changing cameras during a permission prompt; verify late stale-stream release and a subsequent active-camera switch in production Chromium.
- [x] Bound VRM downloads and validate binary containers before parsing, report storage failures, and verify real-model selection and restoration in Chromium.
- [x] Order voice cleanup and replacement joins, retain the original room identity for leave requests, and explain microphone failures.
- [x] Add a local-only microphone input meter with explicit start/stop, selected-device support, a 15-second limit, and cleanup when settings close or the page is hidden; add unit and production Chromium coverage and include the smoke in CI.
- [x] Release canceled or abandoned camera requests and isolate stale tracker startups from replacement streams; verify delayed grants in Chromium and stream ownership in unit tests.
- [x] Add an offline browser-backed PNG/JPEG/WebP dataset decode gate with compressed/decoded size bounds and heuristic dHash duplicate candidates; CI verifies decode failure and re-encoded cross-split detection without a runtime decoder dependency.
- [x] Validate imported and persisted camera profiles with a 7×7 distortion-inversion round-trip grid and broad focal/principal-point sanity bounds; reject unusable legacy profiles without claiming physical accuracy.
- [x] Surface held-out source-frame overlap verification in the workbench report viewer and retain an explicit unverified state for legacy profiles.
- [x] Record SHA-256 hashes of accepted calibration source images and reject reused source frames in held-out evaluation; keep paths and image data out of calibration metadata and label legacy profiles as unverifiable for overlap.
- [x] Make the offline OpenCV calibration report warn independently on insufficient horizontal and vertical board-center coverage; add regressions for both one-axis-only cases.
- [x] Require guided calibration views to cover both horizontal and vertical position, not a one-axis sweep; regression-test metric and uncalibrated image-space assessments.
- [x] Add distinct printed codes for both registered sword markers.
- [x] Decode marker identity and in-plane orientation in the camera detector.
- [x] Expose bounded square-marker thresholds in the camera workbench for contrast, component/marker size, border votes, payload errors/margin and pose-landmark count; reset tracks on apply, export active settings, preserve defaults and verify strict rejection/default restore in Chromium. When result count is constrained, rank lower payload error before apparent size.
- [x] Add synthetic rotation and identity regression tests.
- [x] Feed stable high-confidence marker identity into local sword selection with a stability window.
- [x] Integrate calibrated 72 mm square marker identity and metric pose into local Sword Duel using matching saved camera intrinsics, smoothed translation/quaternion and a legacy ring fallback. Physical accuracy, planar ambiguity and target-device validation remain open.
- [x] Add a multi-marker detection API while preserving the legacy single-marker method.
- [x] Expose configurable contrast, size, ring-match, code-confidence and result-count thresholds plus scan timing metrics.
- [x] Show decoded marker identity, confidence and angle in the webcam debug preview.
- [x] Add a repeatable CPU microbenchmark for one- and two-marker coded scans; physical camera latency remains open below.
- [x] Reuse the multi-marker masking buffer and test that repeated scans leave input frames unchanged.
- [ ] Profile allocation, end-to-end camera latency and sustained FPS on representative devices; CPU scan timings alone do not establish gameplay performance.
- [x] Stop polling and surface recovery status when an active camera video track ends.
- [x] Centralize camera permission, missing-device and constraint error mapping and test browser names.
- [x] Track up to two marker detections independently on anatomical hands and show both in the debug preview.
- [ ] Validate multi-marker identity continuity through hand crossings and real-camera occlusions. Synthetic coverage checks fast same-ID crossing, detector reorder, one-frame occlusion/reacquisition, and in-gate fast movement preserving its track; an unobserved camera gap expires stale IDs without inventing a target-loss event. Physical crossing and camera validation remain open.
- [x] Assign both marker detections jointly to anatomical grips, prefer recent high-confidence weapon identities, and reject an initially ambiguous single marker.
- [ ] Benchmark latency and validate print distance, lighting, blur and partial occlusion.
- [x] Audit available model and dataset files. Only the licensed hand-landmarker model is bundled; no weapon detector or labelled weapon dataset exists in the repository.
- [x] Evaluate current markerless model options against licences, size, browser support, class labels and published latency. No generic model can recognize swords; do not integrate without a rights-cleared dataset and target-device measurements. See `docs/MARKERLESS_MODEL_EVALUATION.md`.
- [x] Add a model-agnostic browser inference boundary and an opt-in MediaPipe Tasks Vision adapter with lazy load, same-origin asset checks, normalized class/box conversion, serialized bounded inference, GPU-to-CPU initialization fallback, timeout/disposal handling and printed-marker fallback. Outputs remain candidates and do not affect equipment; no model is bundled or adapter enabled without a rights-cleared dataset and held-out device evaluation.
- [ ] Collect and label a rights-cleared sword dataset, train a browser-compatible custom detector and validate it on held-out webcam recordings before integration.
- [x] Add an offline held-out detector evaluator with test-split-only enforcement, complete image coverage, per-class precision/recall/AP50, false positives per image, identity-confusion counts and optional inference latency. Synthetic fixtures only; no model or real dataset has been evaluated.
- [x] Add a local dataset manifest validation gate for split leakage, paths, annotations, file signatures, documented rights attestations, and exact duplicate bytes within and across splits.
- [x] Document first-party provenance for the PalmStrike legacy ring marker SVG and clear its release review from repository source evidence.
- [ ] Independently review permissions, image decoding, annotation quality and perceptual duplicates; build training, held-out evaluation and device benchmark infrastructure once suitable data and a model exist.
- [x] Audit source privacy, server authority, socket limits, dependencies, workflow permissions and GitHub repository controls. Findings are in `docs/SECURITY_AUDIT.md`.
- [ ] Configure GitHub branch protection and restrict allowed Actions (external repository settings).
- [x] Pin quality workflow actions to immutable commit SHAs and enable weekly GitHub Actions Dependabot updates.
- [x] Implement edge admission limits for room creation and connections, including bounded isolate fallback and local tests.
- [ ] Configure and validate both Cloudflare rate-limit bindings in staging, including shared NAT and reconnect storms; the isolate fallback is not a global limit.
- [x] Connect calibrated square marker correspondences and the existing planar solver to the local Sword Duel weapon-hand pipeline; apply camera-to-world and fighter-local transforms, stable relative hand translation and per-wrist orientation.
- [ ] Improve planar pose ambiguity handling and validate calibrated weapon control against physical camera recordings; keep combat hit validation and multiplayer equipment server-authoritative.
- [x] Reject crossed or nearly degenerate marker perimeters and use eight internal code-cell landmarks in addition to four outer corners. Deterministic leave-one/leave-two consensus rejects one or two corrupted inner landmarks and recovers 11/12 or 10/12 points; more outliers and planar ambiguity remain open.
- [x] Add a local camera workbench with explicit recording, video replay, marker overlay and basic detector metrics export.
- [x] Add local replay seeking, play/pause, frame stepping and adjustable playback speed; process each paused seek once so detector overlays and metrics update without a continuous paused render loop. CI also exercises slider release outside the control, pointer cancellation and keyboard seeking in Chromium.
- [x] Add optional hand skeletons to the workbench using the bundled hand model and anatomical side mapping.
- [x] Show bounded local per-marker raw and filtered position/orientation, heuristic detector-confidence plots, reprojection RMS, and raw-to-filter residual graphs; include pose samples in explicit JSON export.
- [x] Add bounded detection-latency and workbench processed/display/video-callback FPS histories with separate stage labels and explicit JSON export.
- [x] Export cumulative square-target loss, reacquisition and decoded-identity-change events with synthetic transition regressions; label them separately from camera sensor loss.
- [x] Add repeatable annotated-fixture metrics for reciprocal two-target ID swaps and source-index gap discontinuities; these fixture gaps do not prove sensor frame loss.
- [ ] Validate capture continuity and identity swaps on physical camera recordings.
- [x] Add a bounded annotated-replay evaluator for target matches, misses, false positives, track-ID switches, reacquisition, source-frame gaps and latency distributions; expose it in the camera workbench and CLI with local JSON export. Physical-camera fixture collection and results remain open; frame-index gaps are not sensor-loss claims. See `docs/TRACKING_BENCHMARK.md`.
- [x] Separate active processed-frame rate, workbench display callbacks, observed video callbacks and video callback gaps; pause timing when the diagnostic freezes or playback ends.
- [ ] Measure true capture loss, display-present/game FPS, identity switches and end-to-end latency on representative devices. Settings now reports WebGL renderer submission rate only; hardware validation remains open.
- [x] Add a production-build gameplay RAF benchmark with warm-up, median/p95, a wall-clock deadline and explicit partial-sample reporting. Headless SwiftShader is diagnostic only; representative-device measurement remains open.
- [x] Add an initial planar pose estimate from explicit calibrated correspondences with reprojection rejection and synthetic tilted-plane coverage.
- [x] Add bounded deterministic outlier consensus for six to twelve supplied correspondences, with inlier counts and synthetic rejection tests.
- [x] Add experimental 72 mm square marker artwork and workbench-only automatic corner/identity detection feeding the planar solver.
- [x] Detect two separated square marker identities and expose independently filtered workbench poses.
- [x] Support persistent track IDs and independent pose filters for multiple copies of one square weapon ID; expose track IDs, identity changes, held poses and per-track axes in the workbench. Synthetic crossings and short occlusions are covered; physical validation remains below.
- [x] Reject out-of-order multi-marker tracker updates and discard malformed/non-convex observations without poisoning established tracks; count rejected observations and add regression coverage.
- [ ] Validate square-marker identity continuity through physical hand crossings, lighting changes and occlusions.
- [x] Replace diagonal-sensitive corner extrema with a reduced convex hull and test diagonal rotations and one synthetic perspective pose.
- [x] Add quaternion pose smoothing, bounded speed-adaptive response, short-loss translation/orientation prediction and marked hold/expiry to workbench and local weapon-hand control; preserve shortest-arc reacquisition.
- [x] Reject short-interval calibrated pose translation outliers and near-180° rotation flips while preserving bounded prediction/hold and normal reacquisition.
- [x] Validate planar correspondence consensus again at the pose-filter boundary; reject malformed counts and estimates below the solver's 80% inlier floor before they can update a tracked weapon hand.
- [x] Project experimental pose axes onto the workbench preview using calibrated, distortion-aware projection for both distinct square markers.
- [x] Add an oblique, metric 3D camera-space pose preview with marker planes and quaternion-oriented local axes; verify its geometry and rendered X/Y/Z axes with unit and Chromium smoke tests.
- [x] Connect filtered calibrated pose to local VRM weapon-hand rendering with bounded per-hand translation, orientation alignment and loss grace. Physical recordings and pose ambiguity validation remain open.
- [x] Improve planar pose numerical conditioning with scaled, column-pivoted Householder QR and synthetic scale/rank-deficiency regressions.
- [ ] Resolve planar pose ambiguity and validate correspondence accuracy with physical cameras. The experimental 12-point marker estimator improves correspondence redundancy but remains planar pose estimation and is not production-validated 6DoF tracking.
- [x] Provide a workbench diagnostic for imported intrinsics and manually selected square corners on a frozen video frame, with metric pose and reprojection error.
- [x] Persist imported calibration locally for the active camera ID and exact resolution, with reset and source-change isolation.
- [x] Add an offline checkerboard calibration command producing workbench-compatible intrinsics, fit diagnostics and a no-overwrite output.
- [x] Reject near-identical detected checkerboard views even when their image bytes differ.
- [x] Provide explicit local full-resolution checkerboard frame capture in the workbench for the offline calibrator.
- [x] Add a no-refit held-out checkerboard calibration evaluator with per-view and aggregate reprojection reporting.
- [x] Require both pooled and worst-single-view held-out reprojection RMS thresholds; surface both thresholds in the report viewer and test that one bad frame cannot hide inside a passing pooled average.
- [x] Apply independent pooled and worst-view reprojection RMS limits to the intrinsic fit itself so one poor source frame cannot be hidden in the aggregate; report the configured ceiling in calibration JSON.
- [x] Exercise the source-view threshold through the real calibration CLI and assert rejected fits leave no output file.
- [x] Visualize local fit/held-out JSON reports in the camera workbench with aggregate and per-view reprojection errors, fit warnings and held-out threshold result.
- [x] Add offline per-board sharpness, brightness/clipping, image coverage and solved tilt-diversity diagnostics.
- [x] Bound held-out reports to the workbench's 200-view import limit and reject boolean or fractional calibration JSON numeric fields before OpenCV evaluation.
- [x] Validate that imported calibration report summaries and held-out pass/fail status agree with the individual view errors and thresholds; preserve compatible reports that omit the optional maximum-view threshold.
- [x] Implement a guided in-browser checkerboard capture sequence with board settings, local frames and offline-fit command.
- [x] Add objective frame sharpness, brightness/clipping diagnostics and near-duplicate capture rejection with an explicit manual override.
- [x] Evaluate live and captured-frame sharpness, luminance, clipping and fingerprints inside the detected checkerboard hull so background detail cannot mask a poor board image; retain full-frame diagnostics outside the guided capture.
- [x] Detect and overlay live checkerboard corners in a lazy-loaded local WASM worker; expose corner stability, coverage and a perspective scale-change proxy; offer stable, quality-gated automatic frame capture with manual fallback. The detector returns subpixel coordinates. Its perspective proxy is not a pose estimate, and offline OpenCV still performs the calibrated fit.
- [x] Validate the detected checkerboard lattice before capture: reject duplicate/missing coordinates, extremely inconsistent spacing and folded/nonlinear row-column geometry; use the gate for automatic capture and manual quality review while preserving explicit override. Synthetic projective and folded-grid tests pass; physical-camera behavior remains to validate.
- [x] Base guided checkerboard coverage gates on the detected quadrilateral hull instead of its axis-aligned bounds, and report actionable wait reasons for undersized, low-quality or repeated views. Regression-test a rotated diamond board; physical camera behavior remains to validate.
- [x] Surface the detector-native median and minimum corner scores in live calibration quality diagnostics without applying an unvalidated model-specific cutoff; add scored and unscored grid regressions.
- [x] When matching intrinsics are loaded, sample a spread 3×3 grid of detected checkerboard corners and report metric translation, estimated tilt and reprojection error in the workbench and benchmark export. This is conditional on existing intrinsics and inherits the experimental planar solver's ambiguity limitations.
- [x] Cross-check live nine-point checkerboard pose and tilt spread against independent OpenCV PnP across nine identical distorted synthetic views, comparing translation, orientation and reprojection error.
- [x] Track live checkerboard views using solved metric translation and full rotation-matrix differences when matching intrinsics are available; gate automatic capture on a valid pose and assess final position, distance and tilt spread. Retain image-space fallback for first-time calibration without intrinsics.
- [x] Manage saved calibration profiles per camera: list valid stored resolutions, load a selected profile, and delete a selected profile while retaining exact-resolution pose gating.
- [x] Compare live calibrated checkerboard pose and tilt diversity against independently fitted OpenCV poses across nine identical distorted synthetic views; translation, orientation, reprojection and tilt-span tolerances pass. This is algorithm cross-validation, not camera validation.
- [x] Run the guided checkerboard detector and local frame capture against a selected video replay, including a deterministic Chromium checkerboard-video fixture. Replay exercises capture and quality gates without claiming physical-camera accuracy.
- [ ] Validate all calibration stages and live-versus-OpenCV pose diversity using physical-camera recordings.
- [ ] Validate calibration and held-out intrinsics with physical-camera recordings.
- [ ] Capture and label a target-present physical marker sequence across distance, tilt, lighting, blur and partial occlusion. User consent is confirmed, but the latest sampled frame still contained no target; wait for the marker to be repositioned into the camera field before measuring detection or pose.
- [x] Remove the unused AdSense client request until ad slots and a consent policy exist; self-host the used OFL fonts and assert no Google Fonts/AdSense requests in the browser smoke. See `docs/THIRD_PARTY_NOTICES.md`.
- [ ] Complete multi-device, production privacy, load and platform validation against deployed services.
- [ ] Deploy current Worker source and rerun `node scripts/check-deployed-worker.mjs` (current deployed endpoint lacks voice health fields).
- [x] Add a local Worker health-route contract test for voice configuration fields.
- [x] Scan the Bun lockfile for known dependency vulnerabilities.

- [x] Tune approach, wind-up steps and planting against stationary and moving simulated opponents.
- [ ] Verify rendered contact with VRM and procedural rigs. Reconcile local stamina and gesture commits before release.

- [x] Add optional local landscapes and align hand combat strike caps across browser, Node and Worker.
- [x] Provide a single Workers Free package with reviewed static assets and SQLite rooms.
- [ ] Verify the deployed HTTPS URL with two devices and monitor daily usage.

- [x] Preserve full duel facing angles and cover player damage in the staged browser smoke test.

- [x] Anonymous guest duel discovery and in-fight preset chat on Cloudflare.
- [ ] Consent-only one-way reveal for anonymous and custom duels at USD 0.60 per viewer. Keep disabled pending provider eligibility, age checks, revocable consent, checkout verification and refund handling.

- [x] Add opt-in opponent-only video for two fighters on Cloudflare and automated two-browser coverage.
- [ ] Evaluate two physical devices under network loss. Standalone USD 0.60 is below the Paddle USD minimum. Do not enable payments.

- [x] Clarify control guide and provide unranked hard bot after 15 seconds without a second anonymous fighter.

- [x] Add anonymous opening countdown and label Riven as AI.

- [x] Make anonymous 1v1 the primary action and pair concurrent searches server-side.

## December 28 gameplay and rendering polish
- [x] Smooth local and authoritative footwork with time-based analytic acceleration and turning; retain separate knockback and collision.
- [x] Give Riven longer decision intervals and attack recovery windows; slightly reduce local AI prediction and combo frequency.
- [x] Add deterministic metallic flake, crack and roughness maps, warmer sand, detailed canyon rocks, ripple shimmer, and scalable lit dust.
- [x] Add confirmed palm steering with hysteresis, outward palm dodge, cross-guard confirmation, and immediate camera-loss release.
- [ ] Verify these visual changes on a WebGL-capable browser, measure sustained hardware FPS, and validate webcam gestures and two-device matches physically.

- [x] Expire stale authoritative movement/guard input after 500 ms and neutralize online input while settings are open or the page is hidden.
- [x] Provide an opt-in, three-minute local device diagnostic report covering update cadence, WebGL submissions, hand detection, input actions, and authoritative duel outcomes.
- [ ] Collect reports from two physical devices in the same anonymous duel; validate gestures, hand loss/recovery, spacing, sustained FPS and counterattack opportunities. Browser timing is not display-present FPS.
- [x] Improve held-two-finger kick robustness, add duel fighter labels, and add consented voice-only relay for 1v1 where SFU secrets are unavailable.
- [ ] Validate actual webcam kicks, both devices' identity labels, and bidirectional media on physical devices; measure Free-plan load before wider rollout.
- [x] Simplify the Strike entry screen and anonymous search UI without removing advanced local and room modes.
- [ ] Validate first-screen layout on physical phones and measure onboarding drop-off; verify camera/keyboard permission flow and matchmaking after the simplified landing change.

- [x] Reduce the first screen to a single prominent Find opponent button and compact secondary links; show a central 3–2–1 start countdown for local fights and authoritative 1v1.
- [ ] Verify the updated first screen and countdown in CI and on two physical devices, then deploy the verified commit.
