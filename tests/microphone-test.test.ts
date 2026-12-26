import assert from 'node:assert/strict';
import test from 'node:test';
import { MicrophoneTest, microphoneRms, type MicrophoneTestState } from '../src/input/microphoneTest.ts';

function replaceGlobal(name: string, value: unknown): () => void {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  return () => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else Reflect.deleteProperty(globalThis, name);
  };
}

test('microphone level is silent at midpoint and bounded for full-scale samples', () => {
  assert.equal(microphoneRms(new Uint8Array()), 0);
  assert.equal(microphoneRms(new Uint8Array([128, 128])), 0);
  assert.equal(microphoneRms(new Uint8Array([0, 0])), 1);
  assert.equal(microphoneRms(new Uint8Array([64, 192])), 0.5);
});

test('stopping during permission closes the context and stops a late stream', async () => {
  let resolveStream!: (stream: unknown) => void;
  let closed = 0;
  let stopped = 0;
  let constraints: unknown;
  class FakeContext {
    resume() { return Promise.resolve(); }
    close() { closed++; return Promise.resolve(); }
  }
  const restore = [
    replaceGlobal('window', globalThis),
    replaceGlobal('AudioContext', FakeContext),
    replaceGlobal('navigator', { mediaDevices: { getUserMedia: (value: unknown) => {
      constraints = value;
      return new Promise(resolve => { resolveStream = resolve; });
    } } }),
  ];
  try {
    const states: MicrophoneTestState[] = [];
    const preview = new MicrophoneTest(state => states.push(state));
    const starting = preview.start('selected');
    preview.stop();
    resolveStream({ getTracks: () => [{ stop: () => { stopped++; } }] });
    await starting;
    assert.equal(stopped, 1);
    assert.equal(closed, 1);
    assert.deepEqual(constraints, { audio: { echoCancellation: true, noiseSuppression: true,
      autoGainControl: true, deviceId: { exact: 'selected' } }, video: false });
    assert.equal(states.at(-1)?.status, 'off');
    assert.ok(!states.some(state => state.status === 'testing'));
  } finally { restore.reverse().forEach(fn => fn()); }
});

test('permission denial releases audio context and reports recovery guidance', async () => {
  let closed = 0;
  class FakeContext {
    resume() { return Promise.resolve(); }
    close() { closed++; return Promise.resolve(); }
  }
  const restore = [
    replaceGlobal('window', globalThis),
    replaceGlobal('AudioContext', FakeContext),
    replaceGlobal('navigator', { mediaDevices: { getUserMedia: async () => {
      throw new DOMException('denied', 'NotAllowedError');
    } } }),
  ];
  try {
    const states: MicrophoneTestState[] = [];
    await new MicrophoneTest(state => states.push(state)).start('');
    assert.equal(closed, 1);
    assert.equal(states.at(-1)?.status, 'error');
    assert.match(states.at(-1)?.message ?? '', /Allow microphone access/);
  } finally { restore.reverse().forEach(fn => fn()); }
});
