import importlib.util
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


class CalibrationTests(unittest.TestCase):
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
            duplicate = Path(directory) / 'reencoded.png'
            self.assertTrue(cv.imwrite(str(duplicate), cv.imread(str(paths[0])), [cv.IMWRITE_PNG_COMPRESSION, 9]))
            self.assertNotEqual(paths[0].read_bytes(), duplicate.read_bytes())
            with self.assertRaisesRegex(ValueError, 'Near-duplicate checkerboard'):
                calibration.calibrate([paths[0], duplicate, *paths[1:7]], 9, 6, 25, 1.5)
            with self.assertRaisesRegex(ValueError, 'Calibration rejected'):
                calibration.calibrate(paths, 9, 6, 25, 0.000001)
            output = Path(directory) / 'calibration.json'
            args = [sys.executable, str(Path(__file__).resolve().parents[1] / 'scripts' / 'calibrate-camera.py'),
                    '--cols', '9', '--rows', '6', '--square-mm', '25', '--output', str(output), *map(str, paths)]
            first = subprocess.run(args, capture_output=True, text=True, timeout=30)
            self.assertEqual(first.returncode, 0, first.stderr)
            content = output.read_text()
            self.assertEqual(json.loads(content)['width'], 640)
            second = subprocess.run(args, capture_output=True, text=True, timeout=30)
            self.assertNotEqual(second.returncode, 0)
            self.assertEqual(output.read_text(), content)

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
