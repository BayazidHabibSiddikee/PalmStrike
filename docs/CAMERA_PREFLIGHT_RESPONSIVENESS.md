# Camera preflight responsiveness

Anonymous camera combat remains the primary mode. On the title screen while
the player explicitly starts or uses camera tracking, the background arena
no longer consumes 3D draw calls or drives rig, particle, and camera
animation. A static dark gradient leaves the title UI and local skeleton
preview available. This is intentionally limited to the title: combat,
replay, arena exploration, the animated tutorial, character studio and
WebXR retain their normal render paths. Cancelling the camera or entering
a match restores rendering automatically. The orientation gate and all
match clocks are unchanged.

The detector defaults to GPU-first on normal/unknown graphics hardware, but
selects CPU-first if the existing WebGL renderer explicitly reports a
software renderer (e.g. SwiftShader or llvmpipe). Both orders retain a
generation-checked fallback. The renderer string stays local and is not
stored or transmitted. No cloud inference is involved.

A synchronous inference result that exceeds the existing 400 ms age
budget is now discarded before it can emit a gesture or a readiness
observation. Its video timestamp is retained to avoid processing that same
frame twice. Three distinct fresh observations are still required; the
threshold was not relaxed.

## Actual browser verification

With Chromium 158 / SwiftShader at 740×390 emulated touch landscape, the
GPU-first trial timed out detecting the hand within 90 seconds. With
CPU-first and the title render pause, the actual MediaPipe XNNPACK CPU
delegate detected the official static test photo supplied through a
native canvas-backed video stream. Three fresh detections reached ready
in 1127 ms from displaying the photo. This was one run, not a phone FPS
measurement. The smoke test instrumented the scene WebGL draw calls:
none were made during ready acquisition; rendering resumed after camera
shutdown. Removing the hand revoked readiness; stopping closed the native
track. No model CDN request was made.

Run `scripts/check-webcam-browser.cjs` with the fixture and portable browser
setup in [LOCAL_WEBCAM_AI.md](LOCAL_WEBCAM_AI.md). This test does not use a
person's camera or validate dynamic punches, motion blur, real phone
thermal limits, or actual gesture-driven multiplayer.
