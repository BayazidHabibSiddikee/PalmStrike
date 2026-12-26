import importlib.util
import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import cv2 as cv
import numpy as np

spec = importlib.util.spec_from_file_location('palm_camera_calibration', Path(__file__).resolve().parents[1] / 'scripts' / 'calibrate-camera.py')
calibration = importlib.util.module_from_spec(spec)
spec.loader.exec_module(calibration)
validation_spec = importlib.util.spec_from_file_location('palm_camera_validation', Path(__file__).resolve().parents[1] / 'scripts' / 'validate-camera-calibration.py')
validation = importlib.util.module_from_spec(validation_spec)
validation_spec.loader.exec_module(validation)


class CalibrationTests(unittest.TestCase):
    def test_held_out_profile_and_report_view_limits_match_browser_contract(self):
        with tempfile.TemporaryDirectory() as directory:
            profile = Path(directory) / 'intrinsics.json'
            valid = {'width': 640, 'height': 480, 'fx': 620, 'fy': 615, 'cx': 320, 'cy': 240,
                     'k1': -0.12, 'k2': 0.025, 'p1': 0.001, 'p2': -0.001, 'k3': 0}
            profile.write_text(json.dumps(valid))
            resolution, _matrix, _distortion, _hashes = validation.load_calibration(profile)
            self.assertEqual(resolution, (640, 480))
            for field, value in (('width', 640.5), ('height', True), ('fx', True)):
                invalid = {**valid, field: value}
                profile.write_text(json.dumps(invalid))
                with self.subTest(field=field), self.assertRaisesRegex(ValueError, 'finite numbers|integer pixel dimensions'):
                    validation.load_calibration(profile)
            profile.write_text(json.dumps(valid))
            with self.assertRaisesRegex(ValueError, 'at most 200'):
                validation.evaluate([Path('unused')] * 201, profile, 9, 6, 25, 1.5, 3)

    def test_fit_gate_checks_worst_source_view_independently_of_pooled_fit(self):
        result = {'fx': 620, 'fy': 615, 'rmsPixels': 0.7, 'perViewRmsPixels': [0.1] * 10 + [2.2]}
        calibration.validate_fit_thresholds(result, 1.5, 3.0)
        with self.assertRaisesRegex(ValueError, 'worst-view RMS 2.200 px exceeds 2.000 px'):
            calibration.validate_fit_thresholds(result, 1.5, 2.0)
        with self.assertRaisesRegex(ValueError, 'pooled RMS'):
            calibration.validate_fit_thresholds({**result, 'rmsPixels': 1.6}, 1.5, 3.0)

    def test_held_out_gate_rejects_single_bad_view_even_when_pooled_error_passes(self):
        summary = validation.summarize_errors([0.1] * 10 + [2.2], 1.5, 2.0)
        self.assertLess(summary['rmsPixels'], summary['thresholdPixels'])
        self.assertGreater(summary['maxRmsPixels'], summary['maxViewThresholdPixels'])
        self.assertFalse(summary['passed'])
        clean = validation.summarize_errors([0.1, 0.2, 0.3], 1.5, 2.0)
        self.assertTrue(clean['passed'])

    def test_offline_quality_report_requires_both_position_axes(self):
        horizontal_only = calibration.calibration_coverage_warnings({
            'centerSpanX': 0.4, 'centerSpanY': 0.02,
            'minBoardAreaFraction': 0.1, 'maxBoardAreaFraction': 0.2,
        })
        self.assertEqual(len(horizontal_only), 1)
        self.assertIn('vertical', horizontal_only[0])
        vertical_only = calibration.calibration_coverage_warnings({
            'centerSpanX': 0.03, 'centerSpanY': 0.35,
            'minBoardAreaFraction': 0.1, 'maxBoardAreaFraction': 0.2,
        })
        self.assertEqual(len(vertical_only), 1)
        self.assertIn('horizontal', vertical_only[0])
        two_axis = calibration.calibration_coverage_warnings({
            'centerSpanX': 0.2, 'centerSpanY': 0.2,
            'minBoardAreaFraction': 0.1, 'maxBoardAreaFraction': 0.2,
        })
        self.assertEqual(two_axis, [])

    def test_held_out_views_are_evaluated_without_refitting_intrinsics(self):
        camera = np.array([[620., 0., 320.], [0., 615., 240.], [0., 0., 1.]])
        distortion = np.array([-0.12, 0.025, 0.001, -0.001, 0.0])
        board = np.full((7 * 80, 10 * 80), 255, np.uint8)
        for y in range(7):
            for x in range(10):
                if (x + y) % 2 == 0:
                    board[y*80:(y+1)*80, x*80:(x+1)*80] = 0
        outer = np.array([[0, 0, 0], [0.25, 0, 0], [0.25, 0.175, 0], [0, 0.175, 0]], np.float32)
        source = np.array([[0, 0], [799, 0], [799, 559], [0, 559]], np.float32)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            intrinsic_path = root / 'intrinsics.json'
            training_source = root / 'training-source.png'
            self.assertTrue(cv.imwrite(str(training_source), np.full((480, 640), 128, np.uint8)))
            intrinsic_path.write_text(json.dumps({'width': 640, 'height': 480, 'fx': 620, 'fy': 615,
                'cx': 320, 'cy': 240, 'k1': -0.12, 'k2': 0.025, 'p1': 0.001, 'p2': -0.001, 'k3': 0,
                'sourceImageSha256': [hashlib.sha256(training_source.read_bytes()).hexdigest()]}))
            paths = []
            for i in range(5):
                rotation = np.array([0.08 + i * 0.07, -0.25 + i * 0.08, -0.1 + i * 0.03])
                translation = np.array([-0.1 + i * 0.025, -0.07 + i * 0.02, 0.72 + i * 0.04])
                target, _ = cv.projectPoints(outer, rotation, translation, camera, distortion)
                transform = cv.getPerspectiveTransform(source, target.reshape(4, 2).astype(np.float32))
                path = root / f'heldout-{i}.png'
                self.assertTrue(cv.imwrite(str(path), cv.warpPerspective(board, transform, (640, 480), borderValue=255)))
                paths.append(path)
            result = validation.evaluate(paths, intrinsic_path, 9, 6, 25, 1.5, 3)
            self.assertTrue(result['passed'], result)
            self.assertLess(result['rmsPixels'], 0.7)
            self.assertEqual(result['views'], 5)
            self.assertIn('not refit', result['method'])
            self.assertEqual(result['sourceOverlapCheck'], 'verified')
            with self.assertRaisesRegex(ValueError, 'overlaps a calibration source'):
                validation.evaluate([training_source], intrinsic_path, 9, 6, 25, 1.5, 3)
            legacy = json.loads(intrinsic_path.read_text())
            del legacy['sourceImageSha256']
            legacy_path = root / 'legacy-intrinsics.json'
            legacy_path.write_text(json.dumps(legacy))
            legacy_result = validation.evaluate(paths, legacy_path, 9, 6, 25, 1.5, 3)
            self.assertEqual(legacy_result['sourceOverlapCheck'], 'unavailable for legacy calibration profile')
            report = root / 'held-out-report.json'
            args = [sys.executable, str(Path(__file__).resolve().parents[1] / 'scripts' / 'validate-camera-calibration.py'),
                    '--calibration', str(intrinsic_path), '--cols', '9', '--rows', '6', '--square-mm', '25',
                    '--output', str(report), *map(str, paths)]
            checked = subprocess.run(args, capture_output=True, text=True, timeout=30)
            self.assertEqual(checked.returncode, 0, checked.stderr)
            self.assertTrue(json.loads(report.read_text())['passed'])
            self.assertNotEqual(subprocess.run(args, capture_output=True, text=True, timeout=30).returncode, 0)
            wrong = json.loads(intrinsic_path.read_text())
            wrong['fx'] *= 1.5
            wrong_path = root / 'wrong.json'
            wrong_path.write_text(json.dumps(wrong))
            bad_result = validation.evaluate(paths, wrong_path, 9, 6, 25, 0.2, 3)
            self.assertFalse(bad_result['passed'])
            wrong_resolution = json.loads(intrinsic_path.read_text())
            wrong_resolution['width'] = 1280
            wrong_resolution_path = root / 'wrong-resolution.json'
            wrong_resolution_path.write_text(json.dumps(wrong_resolution))
            with self.assertRaisesRegex(ValueError, 'does not match'):
                validation.evaluate(paths, wrong_resolution_path, 9, 6, 25, 1.5, 3)

    def test_checkerboard_images_calibrate_end_to_end(self):
        camera = np.array([[620., 0., 320.], [0., 615., 240.], [0., 0., 1.]])
        board = np.full((7 * 80, 10 * 80), 255, np.uint8)
        for y in range(7):
            for x in range(10):
                if (x + y) % 2 == 0:
                    board[y*80:(y+1)*80, x*80:(x+1)*80] = 0
        outer = np.array([[0, 0, 0], [0.25, 0, 0], [0.25, 0.175, 0], [0, 0.175, 0]], np.float32)
        source = np.array([[0, 0], [799, 0], [799, 559], [0, 559]], np.float32)
        with tempfile.TemporaryDirectory() as directory:
            paths = []
            for i in range(12):
                rotation = np.array([0.1+(i%4)*0.09, -0.28+(i%5)*0.11, -0.12+(i%3)*0.08])
                translation = np.array([-0.12+(i%3)*0.05, -0.08+(i%4)*0.035, 0.65+(i%4)*0.09])
                target, _ = cv.projectPoints(outer, rotation, translation, camera, None)
                transform = cv.getPerspectiveTransform(source, target.reshape(4, 2).astype(np.float32))
                image = cv.warpPerspective(board, transform, (640, 480), borderValue=255)
                path = Path(directory) / f'{i}.png'
                self.assertTrue(cv.imwrite(str(path), image))
                paths.append(path)
            result = calibration.calibrate(paths, 9, 6, 25, 1.5)
            self.assertGreaterEqual(result['views'], 8)
            self.assertLess(result['rmsPixels'], 1.5)
            self.assertLess(abs(result['fx'] - 620), 80)
            self.assertEqual(len(result['perViewQuality']), result['views'])
            self.assertEqual(len(result['sourceImageSha256']), result['views'])
            self.assertEqual(result['maxViewRmsThresholdPixels'], 3.0)
            self.assertTrue(all(len(digest) == 64 for digest in result['sourceImageSha256']))
            self.assertTrue(all({'laplacianVariance', 'meanLuminance', 'clippedFraction'} <= view.keys() for view in result['perViewQuality']))
            self.assertGreater(result['maximumTiltDegrees'], 10)
            self.assertGreater(result['tiltSpanDegrees'], 8)
            duplicate = Path(directory) / 'reencoded.png'
            self.assertTrue(cv.imwrite(str(duplicate), cv.imread(str(paths[0])), [cv.IMWRITE_PNG_COMPRESSION, 9]))
            self.assertNotEqual(paths[0].read_bytes(), duplicate.read_bytes())
            with self.assertRaisesRegex(ValueError, 'Near-duplicate checkerboard'):
                calibration.calibrate([paths[0], duplicate, *paths[1:7]], 9, 6, 25, 1.5)
            with self.assertRaisesRegex(ValueError, 'Calibration rejected'):
                calibration.calibrate(paths, 9, 6, 25, 0.000001)
            output = Path(directory) / 'calibration.json'
            args = [sys.executable, str(Path(__file__).resolve().parents[1] / 'scripts' / 'calibrate-camera.py'),
                    '--cols', '9', '--rows', '6', '--square-mm', '25', '--max-view-rms', '3.0', '--output', str(output), *map(str, paths)]
            first = subprocess.run(args, capture_output=True, text=True, timeout=30)
            self.assertEqual(first.returncode, 0, first.stderr)
            content = output.read_text()
            self.assertEqual(json.loads(content)['width'], 640)
            second = subprocess.run(args, capture_output=True, text=True, timeout=30)
            self.assertNotEqual(second.returncode, 0)
            self.assertEqual(output.read_text(), content)
            strict_output = Path(directory) / 'too-strict-calibration.json'
            strict_args = [*args[:args.index('--max-view-rms')], '--max-view-rms', '0.000001', '--output', str(strict_output), *map(str, paths)]
            strict = subprocess.run(strict_args, capture_output=True, text=True, timeout=30)
            self.assertEqual(strict.returncode, 1, strict.stderr)
            self.assertIn('worst-view RMS', strict.stderr)
            self.assertFalse(strict_output.exists(), 'a rejected fit must not write a calibration profile')

    def test_synthetic_projected_points_recover_intrinsics(self):
        points = np.zeros((54, 3), np.float32)
        points[:, :2] = np.mgrid[0:9, 0:6].T.reshape(-1, 2) * 0.025
        camera = np.array([[620., 0., 320.], [0., 615., 240.], [0., 0., 1.]])
        distortion = np.array([-0.12, 0.025, 0.001, -0.001, 0.0])
        objects, images = [], []
        for i in range(12):
            rotation = np.array([0.1 + (i % 4) * 0.09, -0.28 + (i % 5) * 0.11, -0.12 + (i % 3) * 0.08])
            translation = np.array([-0.12 + (i % 3) * 0.05, -0.08 + (i % 4) * 0.035, 0.65 + (i % 4) * 0.09])
            projected, _ = cv.projectPoints(points, rotation, translation, camera, distortion)
            objects.append(points.copy())
            images.append(projected.astype(np.float32))
        result = calibration.solve_calibration(objects, images, (640, 480))
        self.assertLess(abs(result['fx'] - 620), 1.0)
        self.assertLess(abs(result['fy'] - 615), 1.0)
        self.assertLess(result['rmsPixels'], 0.01)
        self.assertEqual(result['views'], 12)

    def test_live_checkerboard_pose_agrees_with_independent_opencv_pnp(self):
        camera = np.array([[620., 0., 320.], [0., 615., 240.], [0., 0., 1.]])
        distortion = np.array([-0.12, 0.025, 0.001, -0.001, 0.0])
        objects = np.zeros((54, 3), np.float32)
        objects[:, :2] = np.mgrid[0:9, 0:6].T.reshape(-1, 2) * 0.025
        calibration_json = {'width': 640, 'height': 480, 'fx': 620, 'fy': 615, 'cx': 320, 'cy': 240,
                            'k1': -0.12, 'k2': 0.025, 'p1': 0.001, 'p2': -0.001, 'k3': 0.0}
        views, references = [], []
        for index in range(9):
            rotation = np.array([0.04 + index * 0.035, -0.31 + (index % 5) * 0.075,
                                 -0.08 + (index % 3) * 0.055], dtype=np.float64)
            translation = np.array([-0.13 + (index % 3) * 0.055,
                                    -0.08 + (index % 4) * 0.04,
                                    0.66 + (index % 5) * 0.045], dtype=np.float64)
            projected, _ = cv.projectPoints(objects, rotation, translation, camera, distortion)
            image_points = projected.reshape(-1, 2)
            solved, reference_rotation, reference_translation = cv.solvePnP(
                objects, image_points.astype(np.float32), camera, distortion, flags=cv.SOLVEPNP_ITERATIVE)
            self.assertTrue(solved)
            reference_matrix, _ = cv.Rodrigues(reference_rotation)
            views.append([{'u': corner_index % 9, 'v': corner_index // 9,
                           'x': float(point[0]), 'y': float(point[1])}
                          for corner_index, point in enumerate(image_points)])
            references.append({'translation': reference_translation.reshape(3), 'rotation': reference_matrix})
        node_source = r"""
import { estimateCheckerboardPose } from './src/input/checkerboardPose.ts';
let input=''; for await (const chunk of process.stdin) input += chunk;
const data=JSON.parse(input);
const results=data.views.map(corners=>estimateCheckerboardPose(data.calibration,corners,9,6,25,640,480,640,480));
process.stdout.write(JSON.stringify(results));
"""
        root = Path(__file__).resolve().parents[1]
        checked = subprocess.run(['node', '--import', 'tsx', '--input-type=module', '-e', node_source],
                                 input=json.dumps({'calibration': calibration_json, 'views': views}),
                                 capture_output=True, text=True, cwd=root, timeout=30)
        self.assertEqual(checked.returncode, 0, checked.stderr)
        results = json.loads(checked.stdout)
        self.assertEqual(len(results), 9)
        live_tilts, reference_tilts = [], []
        for live_result, reference in zip(results, references):
            self.assertIsNotNone(live_result)
            live = live_result['pose']
            self.assertLess(np.linalg.norm(np.array(live['translation']) - reference['translation']), 0.002)
            live_rotation = np.column_stack(live['rotationColumns'])
            relative = live_rotation @ reference['rotation'].T
            angle = np.arccos(np.clip((np.trace(relative) - 1) / 2, -1, 1))
            self.assertLess(np.degrees(angle), 0.5)
            self.assertLess(live['reprojectionErrorPx'], 0.05)
            live_tilts.append(live_result['tiltDegrees'])
            reference_tilts.append(np.degrees(np.arccos(np.clip(abs(reference['rotation'][2, 2]), 0, 1))))
        self.assertLess(abs((max(live_tilts) - min(live_tilts)) -
                            (max(reference_tilts) - min(reference_tilts))), 0.5)

    def test_duplicate_and_mixed_resolution_images_are_rejected(self):
        with self.assertRaisesRegex(ValueError, 'dimensions'):
            calibration.calibrate([], 100000, 6, 25, 1.5)
        with tempfile.TemporaryDirectory() as directory:
            first = Path(directory) / 'first.png'
            second = Path(directory) / 'second.png'
            cv.imwrite(str(first), np.full((80, 100), 255, np.uint8))
            cv.imwrite(str(second), np.full((81, 100), 255, np.uint8))
            with self.assertRaisesRegex(ValueError, 'Duplicate image'):
                calibration.calibrate([first] * 8, 9, 6, 25, 1.5)
            with self.assertRaisesRegex(ValueError, 'same resolution'):
                calibration.calibrate([first, second] + [first] * 6, 9, 6, 25, 1.5)


if __name__ == '__main__':
    unittest.main()
