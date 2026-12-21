# PalmStrike camera pose lab

This independent experiment uses one square colour target. It does not select weapons, change network equipment or feed combat. Keep old markers working when integrating the solver.

## Live or file playback

1. Run `python3 -m http.server 8000 --bind 127.0.0.1 --directory public` from the repository root. Open http://127.0.0.1:8000/pose-lab/index.html in a browser with video frame callbacks.
2. Print the linked SVG in colour at 100%. Measure the centre spacing in both directions. If unequal, correct the print scaling. Mount flat. Use neutral surroundings and avoid other saturated objects.
3. Enter measured spacing in mm and calibrated fx, fy, cx, cy in pixels for the exact unmirrored video resolution, crop and lens. Only radial k1 and k2 are supported. Use zero for already rectified footage. The defaults are for previews only. A change in focal length or marker size changes recovered distance.
4. Start the camera or select a local clip. Export the JSON before starting another run. Stop releases the camera. Live footage is not saved. Treat exported motion traces as private.
5. Compare red X, green Y and blue Z axes against the printed square. Move left/right, near/far and tilt independently. Cover one dot, uncover it and check recovery. Compare recovered depth against measured distances and record median and worst error. Repeat across lighting conditions, blur, distances and devices.

Browser playback samples presented frames, caps runs at 18,000 samples and can skip frames. Use the CLI for repeatable fixed-rate comparisons.

## Offline replay

Run `node --import tsx --test tests/pose-replay.test.ts` after installing project dependencies. The following example assumes a 640 × 480 clip, 30 fps, an 80 mm target and illustrative intrinsics. Replace these with measured values. Verify the decoded dimensions and rotation first.

```sh
set -o pipefail
ffmpeg -v error -i local.webm -vf fps=30 -pix_fmt rgba -f rawvideo - |
  node scripts/replay-pose.mjs 640 480 30 80 610 608 320 240 0 0 > /tmp/poses.ndjson
```

The CLI reads headerless RGBA, timestamps by frame index and emits one JSON line per sample. Summary counts go to stderr. Rate conversion may duplicate or drop frames. Use identical input bytes and settings for regression comparisons. A hit means the geometry passed the filters. It does not establish accuracy.

## Solver contract and limits

Call estimate(points, camera, sideMm) with four pixel coordinate pairs ordered red, green, blue, magenta, clockwise around a square. The origin is the centre. The t vector is in mm, camera right/down/forward. R stores three rotation columns. To transform camera coordinates to Three.js camera space, multiply both translation and each rotation column by diag(1,-1,-1) and convert mm to scene units. Account separately for the model grip transform.

The solver decomposes a normalized homography and rejects mirrored, tiny or inconsistent quadrilaterals and raw reprojection RMS above 4 px. Tracker smooths axes and translation and resets on loss. Reprojection error measures image fit only. Near-frontal ambiguity, colour clutter, partial coverage and lens errors can produce plausible wrong poses. One centroid per colour cannot separate multiple targets. Do not derive four corners from a single ring angle. Integration requires measured correspondences, independent per-hand histories and real-device validation.
