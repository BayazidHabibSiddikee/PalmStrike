#!/usr/bin/env python3
"""Evaluate an existing camera calibration against independent checkerboard views."""
import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import cv2 as cv
import numpy as np


def load_calibration(path):
    data = json.loads(Path(path).read_text(encoding='utf-8'))
    required = ('width', 'height', 'fx', 'fy', 'cx', 'cy', 'k1', 'k2', 'p1', 'p2', 'k3')
    if not isinstance(data, dict) or any(key not in data for key in required):
        raise ValueError('Calibration JSON is missing required intrinsic fields.')
    values = [data[key] for key in required]
    if any(isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) for value in values):
        raise ValueError('Calibration fields must be finite numbers.')
    if not float(data['width']).is_integer() or not float(data['height']).is_integer():
        raise ValueError('Calibration resolution must use integer pixel dimensions.')
    width, height = int(data['width']), int(data['height'])
    if width <= 0 or height <= 0 or data['fx'] <= 0 or data['fy'] <= 0:
        raise ValueError('Calibration resolution and focal lengths must be positive.')
    matrix = np.array([[data['fx'], 0, data['cx']], [0, data['fy'], data['cy']], [0, 0, 1]], dtype=np.float64)
    distortion = np.array([data['k1'], data['k2'], data['p1'], data['p2'], data['k3']], dtype=np.float64)
    source_hashes = data.get('sourceImageSha256')
    if source_hashes is not None and (not isinstance(source_hashes, list) or any(
            not isinstance(value, str) or len(value) != 64 or any(char not in '0123456789abcdef' for char in value)
            for value in source_hashes)):
        raise ValueError('Calibration source-image hashes are malformed.')
    return (width, height), matrix, distortion, set(source_hashes or [])


def summarize_errors(errors, max_rms, max_view_rms):
    if not errors or any(not math.isfinite(error) or error < 0 for error in errors):
        raise ValueError('Held-out reprojection errors must be finite and non-negative.')
    if not math.isfinite(max_rms) or max_rms <= 0 or not math.isfinite(max_view_rms) or max_view_rms <= 0:
        raise ValueError('Pooled and per-view RMS thresholds must be positive.')
    pooled = float(np.sqrt(np.mean(np.square(errors))))
    maximum = float(max(errors))
    return {'medianRmsPixels': float(np.median(errors)), 'p95RmsPixels': float(np.percentile(errors, 95)),
            'maxRmsPixels': maximum, 'rmsPixels': pooled, 'thresholdPixels': max_rms,
            'maxViewThresholdPixels': max_view_rms, 'passed': pooled <= max_rms and maximum <= max_view_rms}


def evaluate(paths, calibration_path, cols, rows, square_mm, max_rms, min_views, max_view_rms=3.0):
    if not 3 <= cols <= 50 or not 3 <= rows <= 50 or not math.isfinite(square_mm) or square_mm <= 0:
        raise ValueError('Checkerboard dimensions must be 3–50 and square size must be positive.')
    if not math.isfinite(max_rms) or max_rms <= 0 or not math.isfinite(max_view_rms) or max_view_rms <= 0 or not 3 <= min_views <= 200:
        raise ValueError('RMS thresholds must be positive and minimum views must be 3–200.')
    if len(paths) > 200:
        raise ValueError('Provide at most 200 held-out checkerboard images.')
    resolution, matrix, distortion, source_hashes = load_calibration(calibration_path)
    grid = np.zeros((rows * cols, 3), np.float32)
    grid[:, :2] = np.mgrid[0:cols, 0:rows].T.reshape(-1, 2) * (square_mm / 1000)
    views, errors, rejected = [], [], []
    for path in paths:
        raw = Path(path).read_bytes()
        if hashlib.sha256(raw).hexdigest() in source_hashes:
            raise ValueError(f'Held-out image overlaps a calibration source view: {path}')
        image = cv.imdecode(np.frombuffer(raw, np.uint8), cv.IMREAD_GRAYSCALE)
        if image is None:
            raise ValueError(f'Cannot decode image: {path}')
        if (image.shape[1], image.shape[0]) != resolution:
            raise ValueError(f'Image resolution does not match calibration: {path}')
        found, corners = cv.findChessboardCorners(image, (cols, rows))
        if not found:
            rejected.append({'image': str(path), 'reason': 'checkerboard-not-found'})
            continue
        corners = cv.cornerSubPix(image, corners, (11, 11), (-1, -1),
                                  (cv.TERM_CRITERIA_EPS | cv.TERM_CRITERIA_MAX_ITER, 30, 0.001))
        success, rotation, translation = cv.solvePnP(grid, corners, matrix, distortion, flags=cv.SOLVEPNP_ITERATIVE)
        if not success:
            rejected.append({'image': str(path), 'reason': 'pose-solve-failed'})
            continue
        projected, _ = cv.projectPoints(grid, rotation, translation, matrix, distortion)
        delta = corners.reshape(-1, 2) - projected.reshape(-1, 2)
        rms = float(np.sqrt(np.mean(np.sum(delta * delta, axis=1))))
        if not math.isfinite(rms):
            rejected.append({'image': str(path), 'reason': 'non-finite-error'})
            continue
        views.append({'image': str(path), 'rmsPixels': rms})
        errors.append(rms)
    if len(views) < min_views:
        raise ValueError(f'Only {len(views)} usable held-out views; at least {min_views} are required.')
    summary = summarize_errors(errors, max_rms, max_view_rms)
    result = {'width': resolution[0], 'height': resolution[1], 'views': len(views),
              'rejectedViews': rejected, 'perViewRmsPixels': errors,
              **summary,
              'method': 'independent checkerboard pose solve and reprojection; intrinsics were not refit',
              'sourceOverlapCheck': 'verified' if source_hashes else 'unavailable for legacy calibration profile'}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--calibration', type=Path, required=True, help='Existing workbench-compatible intrinsic JSON')
    parser.add_argument('--cols', type=int, required=True)
    parser.add_argument('--rows', type=int, required=True)
    parser.add_argument('--square-mm', type=float, required=True)
    parser.add_argument('--max-rms', type=float, default=1.5)
    parser.add_argument('--max-view-rms', type=float, default=3.0, help='Maximum permitted RMS for any single held-out view')
    parser.add_argument('--min-views', type=int, default=3)
    parser.add_argument('--output', type=Path, help='Optional new JSON report path; existing files are not overwritten')
    parser.add_argument('images', nargs='+', type=Path, help='Independent local held-out checkerboard photos')
    args = parser.parse_args()
    try:
        result = evaluate(args.images, args.calibration, args.cols, args.rows, args.square_mm, args.max_rms, args.min_views, args.max_view_rms)
        if args.output:
            with args.output.open('x', encoding='utf-8') as file:
                json.dump(result, file, indent=2, allow_nan=False)
                file.write('\n')
        print(json.dumps(result, allow_nan=False))
        return 0 if result['passed'] else 1
    except (OSError, ValueError, json.JSONDecodeError, cv.error) as error:
        print(f'Calibration validation failed: {error}', file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
