# Known issues and blockers

- Marker code decoding has synthetic camera tests but lacks physical-camera validation for scale, perspective, lighting, blur and partial occlusion.
- The detector reports an approximate planar angle, not camera-calibrated 6DoF object pose.
- Multiple simultaneous markers are not supported.
- Markerless weapon recognition is not implemented. The bundled MediaPipe model detects hands, not swords.
- No labelled sword image dataset or weapon inference model is present in the repository, so markerless accuracy and licence suitability cannot yet be established.
- A local Trivy scan of `bun.lock` found 0 known dependency vulnerabilities on 2026-12-21; this result ages as advisories change and does not replace application security testing.
- Auto-selection is local Sword Duel only. Network equipment remains server-authoritative.
- The broad production-readiness audit, sustained FPS measurements, dependency/security review and multi-device validation remain open in `TASKS.md`.
