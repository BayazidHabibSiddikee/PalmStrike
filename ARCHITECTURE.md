# Architecture overview

PalmStrike is a browser TypeScript game built with Three.js and VRM avatars. `src/index.ts` coordinates game state, HUD, input, combat and stages. `src/fighterRig.ts` and `src/vrmAvatar.ts` render fighters and weapons. `src/input/inputHub.ts` routes normalized webcam, keyboard, XR and hardware input. `src/gestureEngine.ts` runs MediaPipe hand landmarks and gesture classification. `src/input/weaponMarker.ts` detects the printable ring/code marker and tracks its association with an anatomical hand.

The camera is processed locally in the browser. The hand landmarker is bundled under `public/mediapipe`. The printed marker is a deterministic geometric detector, not a learned weapon detector. Weapon IDs map through `src/platform/weaponRegistry.ts`. In multiplayer, the server validates equipment and combat results. Client-side marker selection is limited to local Sword Duel.

Node/Express production serving is in `server.ts`. Cloudflare multiplayer logic lives in `cloudflare/worker.js`. Static browser assets and optimized animations live in `public`.

Current marker pose is 2D center, approximate radius and in-plane angle. It does not estimate full 6DoF pose, camera intrinsics or physical sword pose. See `TASKS.md`.
