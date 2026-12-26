# Architecture overview

PalmStrike is a browser TypeScript game built with Three.js and VRM avatars. `src/index.ts` coordinates game state, HUD, input, combat and stages. `src/fighterRig.ts` and `src/vrmAvatar.ts` render fighters and weapons. `src/input/inputHub.ts` routes normalized webcam, keyboard, XR and hardware input. `src/gestureEngine.ts` runs MediaPipe hand landmarks and gesture classification. `src/input/weaponMarker.ts` detects the printable ring/code marker and tracks its association with an anatomical hand.

The camera is processed locally in the browser. The hand landmarker is bundled under `public/mediapipe`. The printed marker is a deterministic geometric detector, not a learned weapon detector. Weapon IDs map through `src/platform/weaponRegistry.ts`. In multiplayer, the server validates equipment and combat results. Client-side marker selection is limited to local Sword Duel.

Node/Express production serving is in `server.ts`. Cloudflare multiplayer logic lives in `cloudflare/worker.js`. Static browser assets and optimized animations live in `public`.

Current marker pose is 2D center, approximate radius and in-plane angle. New print artwork uses five asymmetric code positions to distinguish the registered swords and resolve orientation; legacy three-mark codes remain supported. The asymmetric code projection uses the measured ellipse axes to tolerate vertical foreshortening. Confidence combines ring-band matches and code contrast, with a configurable minimum code confidence. It is a heuristic, not a calibrated probability. Angle filtering takes the shortest circular path. These behaviors are tested on synthetic images, not calibrated physical-camera perspective. The detector does not estimate full 6DoF pose, camera intrinsics or physical sword pose. See `TASKS.md`.

Separately, the workbench and local Sword Duel can use the experimental square fiducial path (`src/input/squareMarker.ts`, `src/input/calibratedWeaponMarker.ts`). It identifies two 72 mm sword codes and returns ordered image corners. With calibration saved for the active camera ID and exact source resolution, corners feed the planar pose estimator and independent pose filters. The camera-coordinate pose is converted by `FighterRig` into the fighter root frame. `VrmSkeletalRetargeter` maps each marker relative to that hand's settled MediaPipe guard target and applies a separately aligned wrist orientation. Pose smoothing adapts within a bounded time-constant range; brief loss predicts translation and orientation for at most 80 ms, then holds until the 260/300 ms tracking expiry. Reacquisition keeps shortest-arc quaternion blending. The legacy ring detector remains available when square codes are absent or uncalibrated. This controls local visual weapon-hand positioning only: combat hit validation and network equipment authority remain unchanged. Four-corner planar pose does not resolve all pose ambiguity, and synthetic tests are not physical-camera validation.
The workbench retains the raw pose and separately exposes the filtered/predicted pose and camera (+X right, +Y down, +Z forward) to Three.js camera-coordinate conversion (+X right, +Y up, -Z forward). These are experimental diagnostics, not authoritative fighter movement.
The workbench projects filtered marker-local axes through the imported camera intrinsics and distortion model onto its unmirrored preview. These overlays depend on the same experimental pose and calibration; they do not independently verify either.
An optional offline OpenCV command estimates camera intrinsics from local checkerboard photos and exports workbench-compatible JSON. It is not bundled in the browser and does not perform camera capture. See `docs/CAMERA_CALIBRATION.md`.

## Vision model boundary

`scripts/validate-weapon-dataset.mjs` checks local annotation manifests, split isolation and rights attestations without uploading images. Its contract and limits are in `docs/WEAPON_DATASET.md`; it does not implement inference or prove licensing.

The bundled `hand_landmarker.task` is the MediaPipe Hand Landmarker asset (Apache-2.0, recorded in `public/mediapipe/NOTICE.md`). `src/gestureEngine.ts` requests VIDEO mode, two hands, first with the GPU delegate and then CPU fallback. It yields hand landmarks and handedness. It has no sword classes, object boxes or weapon pose outputs. Repository inventory found no ONNX, TFLite, task, PyTorch weights or labelled weapon training set beyond that hand model. Sword recognition therefore currently comes only from the explicit printable marker code.

The browser can run an object detector only after choosing a model and a compatible runtime/delegate, supplying class labels and obtaining representative labelled training and validation images. There is no repository evidence to select or validate a markerless sword model today. Keep markerless detection as a research task until model size, licences, browser GPU/CPU latency, camera diversity and held-out accuracy are measured. Do not infer an object detector from hand landmarks.

The model options review is recorded in `docs/MARKERLESS_MODEL_EVALUATION.md`. The existing MediaPipe Web runtime is a plausible host for a custom EfficientDet-Lite0 model, but the generic COCO model has no sword class. The review therefore recommends against shipping it as a weapon recognizer. Dataset creation, custom model training, licence review and device measurements remain required.

The current camera transform mirrors preview coordinates and reports 2D image pose. Full world alignment needs calibrated intrinsics and a defined physical marker plane and dimensions. Until that is added, `tiltRadians` is only an ellipse foreshortening estimate and cannot provide metric depth or full 3D orientation.

## Match reconnection

During a fight, an unexpectedly closed fighter socket reserves its authoritative
fighter for 15 seconds. The server clears held inputs and suppresses pending
hits without resetting the current move recovery. A private session token is sent only in the join acknowledgement and
presented on reconnection through the WebSocket subprotocol header. A successful
resume rotates the token and preserves the fighter ID and match state. A valid
token can also replace a half-open socket. Clean departures still resolve
immediately. Expired reservations follow the normal departure rules.

The browser retries for up to 12 seconds and cancels retries when leaving.
Voice sessions are released on interruption and can be rejoined after recovery.
The Worker persists reservations and uses a Durable Object alarm for expiry.
