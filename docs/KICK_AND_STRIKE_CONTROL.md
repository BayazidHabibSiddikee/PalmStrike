# Kick input and responsive strike presentation

The hand-only MediaPipe model does not detect feet. In Hand Combat, the existing
heavy action is the guard-break kick. Previously it required both closed fists
to meet a speed threshold in the same detector sample; it was also replaced by
a generic seismic finisher after a combo. A natural two-hand reposition could
trigger that action unintentionally.

- Hold both closed fists horizontally apart in the lower camera view for
  roughly 280ms of consecutive observations; release before repeating.
  Leave the feet still. The existing heavy action is reused in other packs.
  Deliberate individual jabs retain priority over guard; paired repositioning
  is not a heavy action. Missing, stale or ambiguous readings cannot create
  velocity or complete the hold. Existing freshness and camera privacy remain.
- Hand Combat uses the kick animation even for a heavy combo finisher.
  Strike pose targets are already authored curves: avoid double target and
  joint filtering, with faster bounded interpolation for strikes only.
- The tutorial has a sixth step for the kick and the training hint teaches its
  gesture. The action buffer is bounded to 400ms during recovery.
- Settings includes a rolling last-fight count of fresh hand results,
  detections, median age and submitted draws/s, frozen before calibration.
  Local counts only; no images/landmarks or telemetry upload.

Tests exercise the real GestureEngine, WebcamHandProvider and InputHub with
synthetic landmark sequences and the original VRM bone hierarchies. These
are not physical-camera accuracy or FPS measurements. Physical device
verification remains required.
