import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cameraFailureLabel, cameraFailureStatus, cameraStartupFailureMessage } from '../src/input/cameraErrors.ts';

test('camera permission and device errors have actionable states', () => {
  for (const name of ['NotAllowedError','PermissionDeniedError','SecurityError']) {
    assert.equal(cameraFailureStatus(name), 'denied');
  }
  for (const name of ['NotFoundError','DevicesNotFoundError','OverconstrainedError']) {
    assert.equal(cameraFailureStatus(name), 'unavailable');
  }
  assert.equal(cameraFailureStatus('AbortError'), 'error');
  assert.equal(cameraFailureLabel('denied'), 'Camera permission denied');
  assert.equal(cameraFailureLabel('unavailable'), 'No camera found');
});

test('startup failures distinguish permissions, video, model and inference', () => {
  assert.match(cameraStartupFailureMessage('model', 'NotAllowedError'), /browser.*settings/);
  assert.match(cameraStartupFailureMessage('video', 'TimeoutError'), /video could not start/);
  assert.match(cameraStartupFailureMessage('model', 'TimeoutError'), /could not load/);
  assert.match(cameraStartupFailureMessage('inference', 'TimeoutError'), /process camera frames/);
  assert.match(cameraStartupFailureMessage('permission', 'NotFoundError'), /select another camera/);
});
