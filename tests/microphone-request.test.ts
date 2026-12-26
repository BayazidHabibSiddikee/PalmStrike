import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestMicrophone } from '../src/input/microphoneDevice.ts';

test('a timed-out microphone prompt stops a late stream', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let allow!: (stream: unknown) => void;
  let stopped = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { getUserMedia: () => new Promise(resolve => { allow = resolve; }) },
  } });
  try {
    await assert.rejects(requestMicrophone('', 5), /permission timed out/);
    allow({ getTracks: () => [{ stop: () => { stopped++; } }] });
    await Promise.resolve();
    assert.equal(stopped, 1);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
});

test('canceling a microphone request settles immediately and stops a later grant', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let allow!: (stream: unknown) => void;
  let stopped = 0;
  let requests = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { getUserMedia: () => {
      requests++;
      return new Promise(resolve => { allow = resolve; });
    } },
  } });
  try {
    const controller = new AbortController();
    const pending = requestMicrophone('', 30_000, controller.signal);
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    allow({ getTracks: () => [{ stop: () => { stopped++; } }] });
    await Promise.resolve();
    assert.equal(stopped, 1);
    await assert.rejects(requestMicrophone('', 30_000, controller.signal), { name: 'AbortError' });
    assert.equal(requests, 1);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
});
