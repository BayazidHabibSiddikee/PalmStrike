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
    result = {'width': image_size[0], 'height': image_size[1],
            'fx': float(matrix[0, 0]), 'fy': float(matrix[1, 1]),
            'cx': float(matrix[0, 2]), 'cy': float(matrix[1, 2]),
            'k1': float(dist[0]), 'k2': float(dist[1]), 'p1': float(dist[2]),
            'p2': float(dist[3]), 'k3': float(dist[4]),
            'rmsPixels': float(rms), 'perViewRmsPixels': view_errors, 'views': len(view_errors)}
    tilts = []
    for obj in object_points:
        found, rotation, _translation = cv.solvePnP(obj, image_points[len(tilts)], matrix, distortion, flags=cv.SOLVEPNP_ITERATIVE)
        if not found:
            raise ValueError('Could not estimate checkerboard orientation after calibration.')
        rotation_matrix, _ = cv.Rodrigues(rotation)
        normal = rotation_matrix[:, 2]
        tilts.append(float(math.degrees(math.acos(float(np.clip(abs(normal[2]), 0, 1))))))
    result['perViewTiltDegrees'] = tilts
    result['tiltSpanDegrees'] = float(max(tilts) - min(tilts))
    result['maximumTiltDegrees'] = float(max(tilts))
    return result


def calibration_coverage_warnings(coverage):
    """Require checkerboard observations to span both image position axes."""
    warnings = []
    if coverage['centerSpanX'] < 0.1:
        warnings.append('Board centers cover a narrow horizontal image region; capture more left/right positions.')
    if coverage['centerSpanY'] < 0.1:
        warnings.append('Board centers cover a narrow vertical image region; capture more top/bottom positions.')
    if coverage['maxBoardAreaFraction'] < coverage['minBoardAreaFraction'] * 1.2:
        warnings.append('Board sizes vary little; capture views at different distances.')
    return warnings


def validate_fit_thresholds(result, max_rms, max_view_rms):
    if result['fx'] <= 0 or result['fy'] <= 0 or result['rmsPixels'] > max_rms:
        raise ValueError(f"Calibration rejected: pooled RMS {result['rmsPixels']:.3f} px exceeds limit or focal lengths are invalid.")
    worst_view = max(result['perViewRmsPixels'])
    if worst_view > max_view_rms:
        raise ValueError(f'Calibration rejected: worst-view RMS {worst_view:.3f} px exceeds {max_view_rms:.3f} px limit.')


def calibrate(paths, cols, rows, square_mm, max_rms, max_view_rms=3.0):
    if (not 3 <= cols <= 50 or not 3 <= rows <= 50 or not math.isfinite(square_mm) or square_mm <= 0 or
            not math.isfinite(max_rms) or max_rms <= 0 or not math.isfinite(max_view_rms) or max_view_rms <= 0):
        raise ValueError('Checkerboard dimensions must be 3–50; square size and RMS thresholds must be positive.')
    if len(paths) < 8 or len(paths) > 200:
        raise ValueError('Provide between 8 and 200 checkerboard images.')
    grid = np.zeros((rows * cols, 3), np.float32)
    grid[:, :2] = np.mgrid[0:cols, 0:rows].T.reshape(-1, 2) * (square_mm / 1000)
    objects, observations, quality, seen, source_hashes = [], [], [], set(), []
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
        source_hashes.append(digest.hex())
        polygon = cv.convexHull(np.round(current_points).astype(np.int32))
        mask = np.zeros(image.shape, np.uint8)
        cv.fillConvexPoly(mask, polygon, 255)
        laplacian = cv.Laplacian(image, cv.CV_64F, ksize=3)
        _mean, deviation = cv.meanStdDev(laplacian, mask=mask)
        board_mean = float(cv.mean(image, mask=mask)[0])
        board_pixels = max(1, cv.countNonZero(mask))
        clipped = cv.countNonZero(cv.bitwise_or(cv.inRange(image, 0, 4), cv.inRange(image, 251, 255)) & mask)
        quality.append({'laplacianVariance': float(deviation[0, 0] ** 2),
                        'meanLuminance': board_mean, 'clippedFraction': float(clipped / board_pixels)})
    if len(observations) < 8:
        raise ValueError(f'Only {len(observations)} usable views; at least 8 are required.')
    result = solve_calibration(objects, observations, size)
    # Store hashes only; source paths and camera images remain local and are not
    # copied into the portable calibration profile.
    result['sourceImageSha256'] = source_hashes
    result['rejectedViews'] = rejected
    result['perViewQuality'] = quality
    bounds = [cv.boundingRect(points) for points in observations]
    centers_x = [(x + w / 2) / size[0] for x, y, w, h in bounds]
    centers_y = [(y + h / 2) / size[1] for x, y, w, h in bounds]
    sizes = [w * h / (size[0] * size[1]) for x, y, w, h in bounds]
    result['coverage'] = {'centerSpanX': float(max(centers_x) - min(centers_x)),
                          'centerSpanY': float(max(centers_y) - min(centers_y)),
                          'minBoardAreaFraction': float(min(sizes)),
                          'maxBoardAreaFraction': float(max(sizes))}
    result['warnings'] = []
    result['warnings'].extend(calibration_coverage_warnings(result['coverage']))
    if result['maximumTiltDegrees'] < 10:
        result['warnings'].append('Detected boards show little perspective tilt; tilt the board in both directions.')
    if result['tiltSpanDegrees'] < 8:
        result['warnings'].append('Board tilt varies little across views; include both front-facing and angled views.')
    if min(item['laplacianVariance'] for item in quality) < 18:
        result['warnings'].append('At least one detected board has low Laplacian sharpness; inspect for blur or missed focus.')
    if max(item['clippedFraction'] for item in quality) > 0.8:
        result['warnings'].append('At least one board region has extensive near-black/white clipping; inspect exposure and glare.')
    result['maxViewRmsThresholdPixels'] = max_view_rms
    validate_fit_thresholds(result, max_rms, max_view_rms)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cols', type=int, required=True, help='Number of internal checkerboard corners per row')
    parser.add_argument('--rows', type=int, required=True, help='Number of internal checkerboard corners per column')
    parser.add_argument('--square-mm', type=float, required=True, help='Measured checkerboard square width in millimetres')
    parser.add_argument('--max-rms', type=float, default=1.5, help='Maximum fitted RMS reprojection error in pixels')
    parser.add_argument('--max-view-rms', type=float, default=3.0, help='Maximum fitted RMS for any individual calibration image')
    parser.add_argument('--output', type=Path, required=True, help='New output JSON path; existing files are not overwritten')
    parser.add_argument('images', nargs='+', type=Path, help='Local checkerboard photographs at one camera resolution')
    args = parser.parse_args()
    try:
        result = calibrate(args.images, args.cols, args.rows, args.square_mm, args.max_rms, args.max_view_rms)
        with args.output.open('x', encoding='utf-8') as file:
            json.dump(result, file, indent=2, allow_nan=False)
            file.write('\n')
        print(json.dumps({'output': str(args.output), 'views': result['views'], 'rmsPixels': result['rmsPixels'],
                          'maxViewRmsPixels': max(result['perViewRmsPixels']), 'maxViewRmsThresholdPixels': args.max_view_rms,
                          'warnings': result['warnings']}))
    except (OSError, ValueError, cv.error) as error:
        print(f'Calibration failed: {error}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
