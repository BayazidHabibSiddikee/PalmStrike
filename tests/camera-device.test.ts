import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraVideoConstraints, readCameraDevice, saveCameraDevice, cameraPreviewX, readCameraMirrored, saveCameraMirrored } from '../src/input/cameraDevice.ts';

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

test('mirrored input preferences are independent per camera', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  assert.equal(readCameraMirrored(''), false);
  saveCameraMirrored('virtual', true);
  assert.equal(readCameraMirrored('virtual'), true);
  assert.equal(readCameraMirrored('physical'), false);
  saveCameraMirrored('virtual', false);
  assert.equal(readCameraMirrored('virtual'), false);
});

test('preview coordinates account for input mirroring', () => {
  assert.equal(cameraPreviewX(0.25, false), 0.75);
  assert.equal(cameraPreviewX(0.75, true), 0.75);
});
