# Architecture overview

PalmStrike is a browser TypeScript game built with Three.js and VRM avatars. `src/index.ts` coordinates game state, HUD, input, combat and stages. `src/fighterRig.ts` and `src/vrmAvatar.ts` render fighters and weapons. `src/input/inputHub.ts` routes normalized webcam, keyboard, XR and hardware input. `src/gestureEngine.ts` runs MediaPipe hand landmarks and gesture classification. `src/input/weaponMarker.ts` detects the printable ring/code marker and tracks its association with an anatomical hand.

The camera is processed locally in the browser. The hand landmarker is bundled under `public/mediapipe`. The printed marker is a deterministic geometric detector, not a learned weapon detector. Weapon IDs map through `src/platform/weaponRegistry.ts`. In multiplayer, the server validates equipment and combat results. Client-side marker selection is limited to local Sword Duel.

Node/Express production serving is in `server.ts`. Cloudflare multiplayer logic lives in `cloudflare/worker.js`. Static browser assets and optimized animations live in `public`.

Current marker pose is 2D center, approximate radius and in-plane angle. New print artwork uses five asymmetric code positions to distinguish the registered swords and resolve orientation; legacy three-mark codes remain supported. The asymmetric code projection uses the measured ellipse axes to tolerate vertical foreshortening. Confidence combines ring-band matches and code contrast, with a configurable minimum code confidence. It is a heuristic, not a calibrated probability. Angle filtering takes the shortest circular path. These behaviors are tested on synthetic images, not calibrated physical-camera perspective. The detector does not estimate full 6DoF pose, camera intrinsics or physical sword pose. See `TASKS.md`.

Separately, the workbench has an opt-in experimental square fiducial detector (`src/input/squareMarker.ts`). It identifies up to two printed 72 mm codes and returns four ordered image corners per marker. When matching external calibration is available, those corners feed independent pose filters. Duplicate visible IDs are not treated as separately identifiable tracks. This path is not connected to gameplay and its four-point estimate does not resolve planar ambiguity. Synthetic and rasterized-artwork tests are not physical-camera validation.
The workbench retains the raw pose and separately exposes a quaternion-smoothed pose with a 300 ms marked hold and a conversion from camera (+X right, +Y down, +Z forward) to Three.js camera coordinates (+X right, +Y up, -Z forward). These are experimental diagnostics, not authoritative fighter movement.
The workbench projects filtered marker-local axes through the imported camera intrinsics and distortion model onto its unmirrored preview. These overlays depend on the same experimental pose and calibration; they do not independently verify either.
An optional offline OpenCV command estimates camera intrinsics from local checkerboard photos and exports workbench-compatible JSON. It is not bundled in the browser and does not perform camera capture. See `docs/CAMERA_CALIBRATION.md`.

## Vision model boundary

`scripts/validate-weapon-dataset.mjs` checks local annotation manifests, split isolation and rights attestations without uploading images. Its contract and limits are in `docs/WEAPON_DATASET.md`; it does not implement inference or prove licensing.

The bundled `hand_landmarker.task` is the MediaPipe Hand Landmarker asset (Apache-2.0, recorded in `public/mediapipe/NOTICE.md`). `src/gestureEngine.ts` requests VIDEO mode, two hands, first with the GPU delegate and then CPU fallback. It yields hand landmarks and handedness. It has no sword classes, object boxes or weapon pose outputs. Repository inventory found no ONNX, TFLite, task, PyTorch weights or labelled weapon training set beyond that hand model. Sword recognition therefore currently comes only from the explicit printable marker code.

The browser can run an object detector only after choosing a model and a compatible runtime/delegate, supplying class labels and obtaining representative labelled training and validation images. There is no repository evidence to select or validate a markerless sword model today. Keep markerless detection as a research task until model size, licences, browser GPU/CPU latency, camera diversity and held-out accuracy are measured. Do not infer an object detector from hand landmarks.

The model options review is recorded in `docs/MARKERLESS_MODEL_EVALUATION.md`. The existing MediaPipe Web runtime is a plausible host for a custom EfficientDet-Lite0 model, but the generic COCO model has no sword class. The review therefore recommends against shipping it as a weapon recognizer. Dataset creation, custom model training, licence review and device measurements remain required.

The current camera transform mirrors preview coordinates and reports 2D image pose. Full world alignment needs calibrated intrinsics and a defined physical marker plane and dimensions. Until that is added, `tiltRadians` is only an ellipse foreshortening estimate and cannot provide metric depth or full 3D orientation.
