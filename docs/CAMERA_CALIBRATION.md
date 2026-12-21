# Offline camera calibration

The workbench accepts intrinsics measured for the exact camera and resolution. The optional local tool estimates them from checkerboard photographs. It never opens the camera or uploads images. You need Python, NumPy and OpenCV in a separate environment; the game and its browser build do not require them. CI exercises Python 3.12 with `numpy==2.2.6` and `opencv-python-headless==4.12.0.88`.

1. Print a flat checkerboard and measure one square in millimetres. Count **internal corners**, not squares: for a 10-by-7 square board, use `--cols 9 --rows 6`.
2. With explicit permission from anyone visible, open the workbench, start the camera, and expand **Guided checkerboard capture**. Enter the internal corner counts and measured square width, then follow all nine prompts. Confirm each board is fully visible and appears sharp before saving; each click downloads one unmirrored, full-resolution PNG locally. Each run has its own filename prefix, so the generated shell command selects only that run. The assistant does not detect corners, check sharpness, or verify that you moved the board. Review every downloaded frame for blur, clipping, glare and actual pose diversity. Keep photographs local.
3. In an environment with OpenCV and NumPy installed, run:

   ```sh
   python3 scripts/calibrate-camera.py --cols 9 --rows 6 --square-mm 25 --output camera-calibration.json palmstrike-checkerboard-SESSION-*.png
   ```

   Replace `25` and `SESSION` with the values from the completed workbench wizard. The command accepts 8–200 images, rejects exact duplicate files, detected checkerboards whose corresponding corners differ by less than 1 pixel RMS, and mixed resolutions, and requires at least eight usable boards. This heuristic does not guarantee sufficient view diversity. It defaults to a maximum 1.5 pixel fit RMS, configurable with `--max-rms`. It refuses to overwrite an existing output file.
4. Review `rmsPixels`, `perViewRmsPixels`, `perViewQuality`, `perViewTiltDegrees`, `tiltSpanDegrees`, `coverage` and `warnings` in the JSON. The fitter detects and subpixel-refines corners, then estimates each board tilt from its solved pose. Sharpness, clipping and view-diversity warnings are heuristics. A low fit error alone does not prove accurate intrinsics; inspect individual views and validate on independently held-out images.
5. Evaluate the saved intrinsics against separate held-out photos. The validator solves each board's pose independently with the supplied intrinsics and reports reprojection errors; it does not adjust or refit those intrinsics:

   ```sh
   python3 scripts/validate-camera-calibration.py --calibration camera-calibration.json --cols 9 --rows 6 --square-mm 25 --max-rms 1.5 --output held-out-report.json /path/to/held-out/*.jpg
   ```

   Use at least three held-out views, preferably with different positions, distances and tilts from the calibration set. A passing threshold only describes these detected views and this checkerboard; it is not a camera accuracy certificate. A nonzero exit means the pooled held-out RMS exceeds the configured threshold or the input could not be evaluated.
6. Open `/camera-workbench.html`, start the same camera at the same resolution, import the JSON and save it for that camera if desired. The workbench can project experimental marker axes over video. Check their alignment across independently recorded positions and rotations. Browser device IDs can change when permissions or site data change.

For implementation details see the [OpenCV camera calibration tutorial](https://github.com/opencv/opencv/blob/5.x/doc/py_tutorials/py_calib3d/py_calibration/py_calibration.markdown). `tests/camera-calibration-offline.py` generates synthetic checkerboard views and projected points; it does not validate real hardware or prove readiness for gameplay. The guided capture flow is browser-tested with a synthetic stream only; real-camera capture and calibration still need user hardware validation.
