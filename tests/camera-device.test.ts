import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraVideoConstraints, readCameraDevice, saveCameraDevice } from '../src/input/cameraDevice.ts';

test('explicit camera selection uses an exact device constraint', () => {
  assert.deepEqual(cameraVideoConstraints('camera-123'), {
    width: { ideal: 320 }, height: { ideal: 240 }, deviceId: { exact: 'camera-123' },
  });
  assert.deepEqual(cameraVideoConstraints(''), {
    width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user',
  });
});

test('camera preference tolerates unavailable browser storage', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  assert.equal(readCameraDevice(), '');
  assert.doesNotThrow(() => saveCameraDevice('camera-123'));
});
