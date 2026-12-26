# Annotated replay tracking benchmark

Use the offline evaluator or the camera workbench's **Annotated replay benchmark** panel to compare detector output with a locally annotated replay. Both read only the supplied JSON; the workbench can export the resulting aggregate report. Neither opens a camera for this operation, uploads data, or trains a model.

```sh
npm run benchmark:tracking -- camera-tracking-fixture.json --match-radius 0.08
```

Coordinates are normalized to the unmirrored frame (`0` to `1`). Expected target IDs must remain stable across the replay. `sourceFrameIndex` is the monotonically increasing frame number from the recorded/replayed source; gaps report source frames absent from the annotations. This is not proof that a camera sensor dropped those frames. Detection `trackId` values are the IDs emitted by the tracker. Processing latency is optional and should come from the same measured processing boundary for every frame.

```json
{
  "version": 1,
  "frames": [
    {
      "timestampMs": 0,
      "sourceFrameIndex": 100,
      "expected": [{ "id": "left-marker", "x": 0.31, "y": 0.54 }],
      "detections": [{ "trackId": 7, "x": 0.32, "y": 0.54, "confidence": 0.91 }],
      "processingMs": 4.8
    }
  ]
}
```

The evaluator reports visible-target matches, misses, false positives, precision/recall, track-ID changes after geometric assignment, reciprocal two-target swap events, reacquisitions, missing annotated source-frame indices and the number of separate index-gap discontinuities, median/p95 processing time, and median callback rate. IDs are matched by maximum-cardinality assignment within the configured normalized distance before identity continuity is scored. Empty precision/recall denominators are `null`. Source-index gaps describe only indices absent from the fixture; they do not establish camera sensor frame loss. Fixtures are bounded to 30,000 frames and eight expected targets/detections per frame; the CLI caps input files at 64 MiB.

Metrics are only as valid as the annotations, coordinate convention, and timing boundary. Markers that overlap within the match radius can still make identity evaluation ambiguous. Use reviewed annotations and preserve source-frame indices when building physical-camera replay sets. Synthetic tests verify evaluator behavior; no physical-camera accuracy or performance result is implied.
