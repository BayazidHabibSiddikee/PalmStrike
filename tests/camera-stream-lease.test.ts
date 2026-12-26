import test from 'node:test';
import assert from 'node:assert/strict';
import { CameraStreamLease } from '../src/input/cameraStreamLease.ts';

function fakeStream() {
  let stops = 0;
  const stream = { getTracks: () => [{ stop: () => { stops++; } }] } as unknown as MediaStream;
  return { stream, stops: () => stops };
}

test('canceling before permission resolves releases the eventual stream', async () => {
  const { stream, stops } = fakeStream();
  let grant!: (stream: MediaStream) => void;
  const lease = new CameraStreamLease(new Promise(resolve => { grant = resolve; }));
  lease.cancel();
  grant(stream);
  await lease.ready;
  assert.equal(stops(), 1);
  assert.equal(lease.take(), null);
});

test('canceling after permission releases an untransferred stream once', async () => {
  const { stream, stops } = fakeStream();
  const lease = new CameraStreamLease(Promise.resolve(stream));
  await lease.ready;
  lease.cancel();
  lease.cancel();
  assert.equal(stops(), 1);
  assert.equal(lease.take(), null);
});

test('transferred streams belong to the tracker even after cancellation', async () => {
  const { stream, stops } = fakeStream();
  const lease = new CameraStreamLease(Promise.resolve(stream));
  await lease.ready;
  assert.equal(lease.take(), stream);
  assert.equal(lease.take(), null);
  lease.cancel();
  assert.equal(stops(), 0);
});

test('permission rejection remains observable', async () => {
  const lease = new CameraStreamLease(Promise.reject(new Error('denied')));
  await assert.rejects(lease.ready, /denied/);
  lease.cancel();
});

test('canceling settles readiness even if the browser never answers permission', async () => {
  const { stream, stops } = fakeStream();
  let grant!: (stream: MediaStream) => void;
  const lease = new CameraStreamLease(new Promise(resolve => { grant = resolve; }));
  lease.cancel();
  await lease.ready;
  assert.equal(lease.take(), null);
  grant(stream);
  await Promise.resolve();
  assert.equal(stops(), 1);
});
