import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, summarize } from '../scripts/benchmark-live-camera.mjs';

test('live camera benchmark arguments are bounded and deterministic', () => {
  assert.deepEqual(parseArgs([]), { device: '/dev/video0', width: 640, height: 480, processWidth: 320,
    processHeight: 240, durationMs: 5000, fps: 30, inputFormat: 'mjpeg' });
  assert.equal(parseArgs(['--device', '/dev/video2', '--duration-ms', '1200', '--input-format', 'yuyv422']).durationMs, 1200);
  assert.throws(() => parseArgs(['--duration-ms', '999']), /integer from 1000 to 60000/);
  assert.throws(() => parseArgs(['--input-format', 'h264']), /mjpeg or yuyv422/);
  assert.throws(() => parseArgs(['--fps', '0']), /integer from 1 to 120/);
  assert.throws(() => parseArgs(['--process-width', '319']), /dimensions must be even/);
  assert.throws(() => parseArgs(['--unknown', 'value']), /Unknown option/);
});

test('live camera summary reports nearest-rank median and p95 without storing frames', () => {
  const report = summarize([5, 1, 4, 2, 3], [7, 3, 6, 4, 5], 100, 500, 2, 3,
    { chevalier_sword: 2, soulsucker_sword: 1 }, 1, 600, 7);
  assert.equal(report.framesProcessed, 5);
  assert.equal(report.cameraFps, 10);
  assert.deepEqual(report.detectorLatencyMs, { median: 3, p95: 5, max: 5 });
  assert.deepEqual(report.detectorAndTrackingLatencyMs, { median: 5, p95: 7, max: 7 });
  assert.equal(report.framesWithMarkers, 2);
  assert.equal(report.markersDetected, 3);
  assert.deepEqual(report.detectionsByWeapon, { chevalier_sword: 2, soulsucker_sword: 1 });
  assert.equal(report.trackIdentitySwitches, 1);
  assert.equal(report.trailingPartialFrameBytes, 7);
  assert.equal(report.frameStorage, 'none; processed synchronously in memory');
  assert.throws(() => summarize([], [], 0, 0, 0, 0, { chevalier_sword: 0, soulsucker_sword: 0 }, 0, 0, 0), /no complete frames/);
  assert.throws(() => summarize([1], [], 0, 0, 0, 0, { chevalier_sword: 0, soulsucker_sword: 0 }, 0, 0, 0), /inconsistent timing/);
});
