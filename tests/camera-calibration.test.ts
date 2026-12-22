import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessCalibrationModel, cameraRay, projectCameraPoint, validCalibration } from '../src/input/cameraCalibration.ts';

const calibration = { width: 640, height: 480, fx: 600, fy: 610, cx: 320, cy: 240,
  k1: -0.12, k2: 0.03, p1: 0.001, p2: -0.002, k3: 0 };

test('calibrated projection and distortion inversion round trip camera rays', () => {
  for (const [x, y, z] of [[0, 0, 2], [0.5, -0.3, 2], [-0.6, 0.4, 1.5]]) {
    const pixel = projectCameraPoint(calibration, x, y, z);
    assert.ok(pixel);
    const ray = cameraRay(calibration, pixel.x, pixel.y);
    assert.ok(ray);
    assert.ok(Math.abs(ray.x - x / z) < 1e-5 && Math.abs(ray.y - y / z) < 1e-5);
  }
});

test('invalid calibration and points behind the camera are rejected', () => {
  assert.equal(validCalibration({ ...calibration, fx: 0 }), false);
  assert.equal(validCalibration({ width: 640, height: 480, fx: 600, fy: 610 } as typeof calibration), false);
  assert.equal(projectCameraPoint(calibration, 0, 0, -1), null);
  assert.equal(cameraRay(calibration, NaN, 1), null);
});

test('calibration assessment samples the image and flags implausible profiles', () => {
  const good = assessCalibrationModel(calibration);
  assert.equal(good.usable, true);
  assert.equal(good.sampledPoints, 49);
  assert.equal(good.failedPoints, 0);
  assert.ok(good.maxRoundTripErrorPx !== null && good.maxRoundTripErrorPx < 0.05);
  const implausible = assessCalibrationModel({ ...calibration, fx: 1, fy: 1, cx: 4000 });
  assert.equal(implausible.usable, false);
  assert.ok(implausible.warnings.some(warning => warning.includes('Focal length')));
  assert.ok(implausible.warnings.some(warning => warning.includes('Principal point')));
  assert.throws(() => assessCalibrationModel(calibration, 2), /grid/);
});
