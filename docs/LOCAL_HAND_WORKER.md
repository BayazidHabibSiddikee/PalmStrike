# Local hand-inference worker

The existing MediaPipe hand landmarker is run in a dedicated module Web
Worker when Worker, OffscreenCanvas and createImageBitmap are supported.
Only an explicit camera enable initializes it. The verified local module
WASM and model are served at the same versioned paths as before. The
worker is a separate, budget-checked output chunk; it is not loaded on
title startup. No server or paid inference is used.

The camera stays owned by the main page. The main page transfers at most
one bitmap to the worker at a time, with no backlog; it retains the
capture timestamp and accepts only the matching reply from that camera
session. A high-resolution source is scaled down to at most 640 pixels
on its long edge, keeping the frame aspect ratio. The worker returns
only hand landmarks and handedness; raw frames never leave the device.
It closes each bitmap even on failure. The main page runs the existing
pose, gesture, smoothing, guard and readiness logic, unchanged in its
thresholds. Lighting-diagnostic pixel readback runs only during explicit calibration. Results older than 400 ms remain unusable for gameplay.

The browser can terminate the worker on disable, disconnect or page
lifecycle cancellation. An unfinished bitmap is closed when it arrives;
a late worker result cannot restart the camera. Initialization, capture
and inference are bounded (180 s / 5 s / 8 s recovery timeouts, respectively;
these are **not** input freshness thresholds). Worker unsupported/error
paths recover using the prior generation-guarded main-thread detector.
The software-renderer CPU-first choice and GPU/CPU fallback remain.

To avoid compounding a severe render stall, the camera worker can request
short 220 ms gaps between scene submissions when measured frame times
are already at least 100 ms. A pending camera frame may extend the gap by at most 180 ms. This mode is limited to active camera
combat/training/exploration and recovers after 1.5 seconds of normal
frame timing. It does not alter simulation, network clocks or camera
freshness thresholds. Normal render timing, spectators, replays and XR
are unaffected. The preflight render pause remains separate.

## Tests

Run the standard visual-quality suite for worker ownership, one-frame
backpressure, rejecting old responses, timeouts, late capture disposal,
resolution bounds and render pacing. The production browser smoke in
[LOCAL_WEBCAM_AI.md](LOCAL_WEBCAM_AI.md) additionally requires the actual
worker and module WASM. Set PALMSTRIKE_ACTIVE_TRACKING=1 to exercise local
gesture training while rendering, with the same authorized test photo
and native synthetic media stream. This is not dynamic human-gesture,
physical GPU, temperature, battery or phone FPS validation.

### Observed results and remaining blocker

Chromium 158 with SwiftShader verified module-worker initialization,
local module-loader/WASM/model HTTP 200, three fresh detections in
approximately 1.2–1.9 seconds after the test image appeared, loss of
readiness when the image was removed, and worker/camera shutdown. No
external model request was made. The active-training stress run reached
the actual arena and received a positive worker result during live scene
draws; one such result arrived at 1309.7 ms after capture and was
correctly rejected (0 hands in the HUD). The strict active test timed
out. Do not treat software-rendered active tracking as passing. The
final source also limits lighting readback to calibration; this is
unit-tested but its real-device impact is not measured. Physical-device
gesture and frame-time validation remains required.
