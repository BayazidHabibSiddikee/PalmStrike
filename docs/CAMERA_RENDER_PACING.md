# Separate camera lag from scene rendering lag

A slow hand-landmarker result can occur even when scene rendering is cheap. The preceding tracker-priority beta treated both conditions as severe render pressure, spacing draws by 220–400ms. This could make a still-running fight look frozen.

The new pacer uses two independent levels:
- Slow tracker only: a bounded 50ms gap after the preceding completed draw, with at most 100ms before drawing even when inference is pending.
- Actual costly draw: 120–220ms after the preceding completed draw, latched briefly after a costly submission when the tracker is not simultaneously overloaded. An event-loop gap following a cheap draw does not by itself imply expensive graphics.
- Shared overload: keep the earlier 220–400ms camera-priority gap if tracking pressure is at least 350ms and the main loop is stalled or draw submission itself is costly. This preserves the conservative behavior where CPU/GPU resources are truly contended.
- Normal tracking and explicit Cinematic retain the normal draw path.

Deadlines are anchored to completed draws. Repeated pending-worker callbacks cannot postpone them forever. The measured submission duration, gap and submitted draws/sec are available beside local camera timing in the existing settings/preview; these are not GPU presentation FPS, and nothing is uploaded.

The controller changes only rendering cadence. The same graphics budget, pinned Ao models, hand classification/identity, 400ms freshness cutoff, 3-frame recovery and neutral no-hand simulation remain intact.

Controlled synthetic 10s scheduling comparison (same pending camera schedule and equal render cost):
- Cheap 6ms submissions: 41 old draws versus 94 new draws; maximum completion gap 240ms versus 112ms.
- Costly 110ms submissions: 21 versus 42 draws; maximum gap 495ms versus 255ms.

These numbers validate policy behavior, not physical-device FPS or accuracy. A real-device observation remains necessary.


## Real model controlled check and correction

In the same isolated Chromium scene with both optimized source Ao fighters, identical graphics budget and the exact pinned MediaPipe worker, the first shorter-gap experiment increased detector latency on an explicitly software-rendered machine. Over two trials the old policy produced 17 real results with 3 accepted within 400ms; the unqualified shorter-gap policy produced 8 real results, none accepted. The raw detector reported two hands for every result. This shows a resource contention problem rather than a failure to detect the fixture. The first candidate branch was saved for comparison, **not deployed**.

The shared-overload guard is a direct response to that measurement. The shorter-gap policy remains available in moderate pressure with healthy main-loop timing; do not use the aggressive schedule under simultaneous severe camera and render pressure. No freshness thresholds, scene assets, hand pose classification or rounds were changed.

A second controlled run reversed the trial order and tested the shared-overload guard. In the first compared windows, hybrid produced 31 draws / 9 detections / 4 timely results over 11.1s; old produced 10 draws / 9 detections / 5 timely results over 10s. Mean result age was 920ms versus 1006ms, respectively. Both repeat windows produced zero completed detections as the cloud browser became heavily stalled. These short, variable software-browser trials show the hybrid avoids the earlier dramatic regression and can improve draw cadence, but do not establish a reliable improvement in camera freshness on real hardware. The latest user-facing diagnostics report submitted draws/s alongside detector timing so the remaining device-specific issue is measurable.
