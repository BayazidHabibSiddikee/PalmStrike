import test from 'node:test';
import assert from 'node:assert/strict';
import { microphoneConstraints, readMicrophoneDevice, saveMicrophoneDevice } from '../src/input/microphoneDevice.ts';

test('microphone selection uses exact constraints and tolerates unavailable storage', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  assert.equal(readMicrophoneDevice(), '');
  assert.doesNotThrow(() => saveMicrophoneDevice('mic'));
  assert.deepEqual(microphoneConstraints('mic').deviceId, { exact: 'mic' });
  assert.equal(microphoneConstraints('').deviceId, undefined);
});
