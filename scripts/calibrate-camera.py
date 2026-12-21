#!/usr/bin/env python3
"""Calibrate locally from checkerboard photos; never captures or uploads images."""
import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

try:
    import cv2 as cv
    import numpy as np
except ImportError:
    print('Install OpenCV and NumPy in a Python environment to use this optional tool.', file=sys.stderr)
    sys.exit(2)


def solve_calibration(object_points, image_points, image_size):
    """Return workbench-compatible intrinsics and measured fit error in pixels."""
    rms, matrix, distortion, rotations, translations = cv.calibrateCamera(
        object_points, image_points, image_size, None, None)
    dist = distortion.ravel()
    if len(dist) < 5 or not np.isfinite(matrix).all() or not np.isfinite(dist[:5]).all() or not math.isfinite(rms):
        raise ValueError('Calibration produced non-finite parameters.')
    view_errors = []
    for obj, observed, rotation, translation in zip(object_points, image_points, rotations, translations):
        projected, _ = cv.projectPoints(obj, rotation, translation, matrix, distortion)
        delta = observed.reshape(-1, 2) - projected.reshape(-1, 2)
        view_errors.append(float(np.sqrt(np.mean(np.sum(delta * delta, axis=1)))))
    return {'width': image_size[0], 'height': image_size[1],
            'fx': float(matrix[0, 0]), 'fy': float(matrix[1, 1]),
            'cx': float(matrix[0, 2]), 'cy': float(matrix[1, 2]),
            'k1': float(dist[0]), 'k2': float(dist[1]), 'p1': float(dist[2]),
            'p2': float(dist[3]), 'k3': float(dist[4]),
            'rmsPixels': float(rms), 'perViewRmsPixels': view_errors, 'views': len(view_errors)}


def calibrate(paths, cols, rows, square_mm, max_rms):
    if not 3 <= cols <= 50 or not 3 <= rows <= 50 or not math.isfinite(square_mm) or square_mm <= 0 or not math.isfinite(max_rms) or max_rms <= 0:
        raise ValueError('Checkerboard dimensions must be 3–50; square size and RMS threshold must be positive.')
    if len(paths) < 8 or len(paths) > 200:
        raise ValueError('Provide between 8 and 200 checkerboard images.')
    grid = np.zeros((rows * cols, 3), np.float32)
    grid[:, :2] = np.mgrid[0:cols, 0:rows].T.reshape(-1, 2) * (square_mm / 1000)
    objects, observations, seen = [], [], set()
    size = None
    rejected = 0
    for path in paths:
        raw = Path(path).read_bytes()
        digest = hashlib.sha256(raw).digest()
        if digest in seen:
            raise ValueError('Duplicate image bytes detected; use distinct views.')
        seen.add(digest)
        image = cv.imdecode(np.frombuffer(raw, np.uint8), cv.IMREAD_GRAYSCALE)
        if image is None:
            raise ValueError(f'Cannot decode image: {path}')
        current = (int(image.shape[1]), int(image.shape[0]))
        if size is None:
            size = current
        if current != size:
            raise ValueError('All images must have the same resolution.')
        found, corners = cv.findChessboardCorners(image, (cols, rows))
        if not found:
            rejected += 1
            continue
        refined = cv.cornerSubPix(image, corners, (11, 11), (-1, -1),
                                  (cv.TERM_CRITERIA_EPS | cv.TERM_CRITERIA_MAX_ITER, 30, 0.001))
        current_points = refined.reshape(-1, 2)
        for previous in observations:
            previous_points = previous.reshape(-1, 2)
            # Symmetric checkerboards can be returned in reversed order.
            distances = [np.sqrt(np.mean(np.sum((current_points - candidate) ** 2, axis=1)))
                         for candidate in (previous_points, previous_points[::-1])]
            if min(distances) < 1.0:
                raise ValueError('Near-duplicate checkerboard views detected; capture distinct positions and angles.')
        objects.append(grid.copy())
        observations.append(refined)
    if len(observations) < 8:
        raise ValueError(f'Only {len(observations)} usable views; at least 8 are required.')
    result = solve_calibration(objects, observations, size)
    result['rejectedViews'] = rejected
    bounds = [cv.boundingRect(points) for points in observations]
    centers_x = [(x + w / 2) / size[0] for x, y, w, h in bounds]
    centers_y = [(y + h / 2) / size[1] for x, y, w, h in bounds]
    sizes = [w * h / (size[0] * size[1]) for x, y, w, h in bounds]
    result['coverage'] = {'centerSpanX': float(max(centers_x) - min(centers_x)),
                          'centerSpanY': float(max(centers_y) - min(centers_y)),
                          'minBoardAreaFraction': float(min(sizes)),
                          'maxBoardAreaFraction': float(max(sizes))}
    result['warnings'] = []
    if max(result['coverage']['centerSpanX'], result['coverage']['centerSpanY']) < 0.1:
        result['warnings'].append('Board centers cover a narrow image region; capture more positions.')
    if max(sizes) < min(sizes) * 1.2:
        result['warnings'].append('Board sizes vary little; capture views at different distances.')
    if result['fx'] <= 0 or result['fy'] <= 0 or result['rmsPixels'] > max_rms:
        raise ValueError(f"Calibration rejected: RMS {result['rmsPixels']:.3f} px exceeds limit or focal lengths are invalid.")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cols', type=int, required=True, help='Number of internal checkerboard corners per row')
    parser.add_argument('--rows', type=int, required=True, help='Number of internal checkerboard corners per column')
    parser.add_argument('--square-mm', type=float, required=True, help='Measured checkerboard square width in millimetres')
    parser.add_argument('--max-rms', type=float, default=1.5, help='Maximum fitted RMS reprojection error in pixels')
    parser.add_argument('--output', type=Path, required=True, help='New output JSON path; existing files are not overwritten')
    parser.add_argument('images', nargs='+', type=Path, help='Local checkerboard photographs at one camera resolution')
    args = parser.parse_args()
    try:
        result = calibrate(args.images, args.cols, args.rows, args.square_mm, args.max_rms)
        with args.output.open('x', encoding='utf-8') as file:
            json.dump(result, file, indent=2, allow_nan=False)
            file.write('\n')
        print(json.dumps({'output': str(args.output), 'views': result['views'], 'rmsPixels': result['rmsPixels'], 'warnings': result['warnings']}))
    except (OSError, ValueError, cv.error) as error:
        print(f'Calibration failed: {error}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
