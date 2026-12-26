# Markerless weapon dataset workflow

No weapon image dataset or trained model is supplied. This workflow prepares a local dataset for later review; it does not grant rights or establish model accuracy.

1. Obtain documented permission for capture, training and the intended distribution. Obtain consent from identifiable participants. Store consent and permission records securely outside the repository; do not put personal details in the manifest.
2. Capture varied real examples and negatives with permission. Group related frames by recording session and physical environment. Include lighting, background, hand, distance, blur, occlusion and device variation. Record collection conditions separately from identifying details.
3. Assign whole sessions **and** environments to one of `train`, `validation` or `test` before selecting frames. Keep the test set held out during model and threshold selection. Avoid near-duplicate video frames across splits; automated byte matching cannot detect visually similar frames.
4. Annotate every visible target with a bounding box. Use an empty `objects` array for a verified negative. Classes are `chevalier_sword` and `soulsucker_sword`; only use an identity when the object actually matches that class. Bounding boxes are normalized top-left `x`, `y`, `width`, `height` in [0,1].
5. Save a versioned JSON manifest beside its image files. The following is a format example only; it is not a supplied dataset and a valid manifest must contain all three splits:

```json
{
  "version": "capture-v1",
  "images": [{
    "id": "frame-001", "path": "images/frame-001.jpg", "split": "train",
    "sessionId": "session-01", "environmentId": "location-01",
    "rights": {"license": "documented permission", "evidence": "private-record-01", "consent": true},
    "objects": [{"classId": "chevalier_sword", "x": 0.1, "y": 0.2, "width": 0.3, "height": 0.4}]
  }]
}
```

Run `bun run check:weapon-dataset -- /path/to/manifest.json`. The gate checks required fields, all three splits and at least one annotation per class in each, duplicate IDs, session and environment leakage, exact duplicate bytes within or across splits, local path containment including symlinks, image file signatures, consent attestations and normalized box bounds. It emits counts and errors as JSON and exits nonzero on failure.

For human annotation review, run `bun run review:weapon-dataset -- /path/to/manifest.json` and open the generated `dataset-review.html` beside the manifest. The standalone page draws normalized boxes, shows image/session/environment/split metadata and filters by split. It references existing image files in place, makes no network requests, and refuses to overwrite an existing report. This is a visual aid; it does not score annotation quality or verify rights. Keep the report and dataset local unless their contents are approved for sharing.

With Playwright and Chromium installed, also run `NODE_PATH=<playwright-node-modules> PLAYWRIGHT_BROWSERS_PATH=<browser-cache> bun run check:weapon-dataset:decode -- /path/to/manifest.json`. It sequentially decodes local images in Chromium, checks decoded dimensions, and closes each bitmap before moving on. The page blocks network requests and does not upload frames. CI runs valid PNG, JPEG and WebP fixtures, a truncated PNG, and a JPEG re-encoding of a frame placed in another split.

Decoded images also receive a small grayscale difference hash. Pairs with at most three differing bits are reported as perceptual review candidates; the command exits with status 2 until each candidate is reviewed. Record decisions in the manifest:

```json
"perceptualReviews": [{
  "firstImageId": "frame-001",
  "secondImageId": "frame-214",
  "outcome": "distinct",
  "reviewedBy": "reviewer-id",
  "evidence": "Different physical views; both boards and backgrounds differ."
}]
```

Use `outcome: "duplicate"` for a confirmed duplicate; the gate then fails until the redundant sample is removed. Low-texture images are skipped for this heuristic, and rotation, crop, or substantial perspective changes can evade it. Candidates may be false positives when different images have similar composition. If a perceptual bucket is unusually crowded, the comparison cap is reported and manual review remains required. This is a triage signal, not proof of leakage or a complete perceptual duplicate detector. The gate does not verify annotation quality, determine whether a model can be trained, or independently verify legal permission. Treat rights attestations as requiring human review.

## Held-out model evaluation

After inference has run against **every** image in the held-out `test` split on an approved cloud or target device, export detections as JSON. Keep model weights and camera frames out of the repository unless their distribution is approved. The artifact must identify the exact dataset version and SHA-256 of the model:

```json
{
  "datasetVersion": "capture-v1",
  "modelSha256": "<64 hexadecimal characters>",
  "images": [{
    "imageId": "frame-214",
    "latencyMs": 18.4,
    "detections": [{"classId": "chevalier_sword", "score": 0.93, "x": 0.12, "y": 0.18, "width": 0.51, "height": 0.42}]
  }]
}
```

Run `node scripts/evaluate-weapon-detections.mjs /path/to/manifest.json /path/to/predictions.json`. The command validates the full manifest, rejects predictions for non-test images and requires a result entry for each held-out image. It reports per-class precision, recall, false positives/negatives and 101-point interpolated AP at IoU 0.5, mean AP, false positives per image, identity-confusion counts, and optional median/p95 supplied inference latency. This is an offline evaluator; it does not run or train a detector. Supplied inference time excludes capture, hand tracking, rendering and camera-to-display latency. A passing metric has no built-in release threshold and is not evidence that unseen environments or hardware meet the product target.

Version the manifest and source records immutably under an access-controlled process. Do not commit private images, consent records, model weights or recordings without explicit permission. Run any AI training, fine-tuning and training smoke runs on Kaggle or Google Colab, not on this computer. Record any conversion, label mapping, training code, model and dataset licences, split assignment and evaluation procedure alongside a future model release. Evaluate held-out precision, recall, confusion, false positives, latency, memory and device behavior before enabling any markerless inference. The printed marker fallback remains available.
