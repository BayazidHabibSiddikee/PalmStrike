# Known issues and blockers

- Marker code decoding has synthetic camera tests but lacks physical-camera validation for scale, perspective, lighting, blur and partial occlusion.
- The detector reports an approximate planar angle, not camera-calibrated 6DoF object pose.
- Multiple simultaneous markers are not supported.
- Markerless weapon recognition is not implemented. The bundled MediaPipe model detects hands, not swords.
- Auto-selection is local Sword Duel only. Network equipment remains server-authoritative.
- The broad production-readiness audit, sustained FPS measurements, dependency/security review and multi-device validation remain open in `TASKS.md`.
