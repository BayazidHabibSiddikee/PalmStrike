# MediaPipe attribution

PalmStrike includes the Google MediaPipe Hand Landmarker model and the
`@mediapipe/tasks-vision` WebAssembly runtime, version 0.10.35.

- Model source: https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
- Runtime source: https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.35
- Copyright: Google LLC and the MediaPipe authors
- License: Apache License 2.0 (see `LICENSE-2.0.txt`)

The model file is pinned in `tests/combat-assets.test.ts` by SHA-256. The WASM
files are checked against the installed 0.10.35 package by the same test.
