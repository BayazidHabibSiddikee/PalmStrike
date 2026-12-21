# Known issues and blockers

- Marker code decoding now has synthetic tests for scale, ellipse foreshortening, moderate lighting gradients, mild blur and a small ring occlusion. It still lacks physical-camera validation for perspective, motion blur, lighting extremes and hand occlusion.
- Synthetic full-circle orientation coverage does not establish robust identity or orientation under arbitrary physical perspective and occlusion.
- The detector reports an approximate planar angle, not camera-calibrated 6DoF object pose.
- Camera projection and distortion inversion primitives are used by the isolated pose estimator, but are not connected to capture, calibration collection or rendering.
- A manual workbench diagnostic supplies four square corners to the planar pose estimator. A bounded outlier-consensus path exists for six to twelve correspondences, but four-point input has no outlier redundancy. Automatic correspondences, ambiguity resolution and real-camera validation remain open; the estimator is not connected to gameplay rendering.
- Camera calibration must currently be obtained externally. Persistence requires the browser to expose a stable camera device ID and local storage; saved intrinsics are not automatically applied to replayed video.
- The camera workbench displays marker detection, optional hand skeletons, processing and callback metrics and a manual pose estimate with reprojection error; it does not yet show automatic 6DoF pose, actual capture drops or identity switches. Video callback gaps do not measure sensor drops, and display callback rate is for the workbench rather than the game. Its tracking-loss counter counts transitions from any marker visible to none. Physical-camera validation remains open.
- Arena admission uses per-isolate counters unless both Cloudflare rate-limit bindings are configured. Shared NAT fairness and deployed quotas require staging validation.
- Marker confidence is a heuristic based on synthetic ring/code contrast. It is not calibrated against a real-camera dataset and should not be interpreted as probability.
- Multiple separated markers are supported through `MarkerDetector.detectAll` and per-hand tracking. Tracking identity continuity across longer occlusions remains conservative and needs real-camera validation.
- Joint marker-to-hand association uses distance and recent decoded identity as heuristics. Physical crossings, false marker IDs and transfers need real-camera validation; this is not a persistent visual object tracker.
- Markerless weapon recognition is not implemented. The bundled MediaPipe model detects hands, not swords.
- No labelled sword image dataset or weapon inference model is present in the repository, so markerless accuracy and licence suitability cannot yet be established.
- A local Trivy scan of `bun.lock` found 0 known dependency vulnerabilities on 2026-12-21; this result ages as advisories change and does not replace application security testing.
- The read-only deployed Worker health check fails because the live endpoint lacks the voice health fields expected by `scripts/check-deployed-worker.mjs`. The current source has those fields; deployment has not been authorized or attempted.
- Auto-selection is local Sword Duel only. Network equipment remains server-authoritative.
- The broad production-readiness audit, sustained FPS measurements, dependency/security review and multi-device validation remain open in `TASKS.md`.
