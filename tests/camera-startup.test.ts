import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cameraStartupStage } from '../src/input/cameraStartup.ts';
import { cameraStartupFailureMessage } from '../src/input/cameraErrors.ts';

test('startup timeouts explain which camera stage needs a retry', () => {
  assert.match(cameraStartupFailureMessage('permission', 'TimeoutError'), /permission timed out/);
  assert.match(cameraStartupFailureMessage('model', 'TimeoutError'), /tracking could not load in time/);
});

test('startup stages resolve and propagate errors before the deadline', async () => {
  assert.equal(await cameraStartupStage(Promise.resolve(42), 100), 42);
  await assert.rejects(cameraStartupStage(Promise.reject(new Error('failed')), 100), /failed/);
});

test('a timed-out stage releases a resource that arrives later', async () => {
  let finish!: (resource: { closed: boolean }) => void;
  const resource = { closed: false };
  const stage = cameraStartupStage(new Promise<{ closed: boolean }>(resolve => { finish = resolve; }), 5,
    late => { late.closed = true; });
  await assert.rejects(stage, { name: 'TimeoutError' });
  finish(resource);
  await Promise.resolve();
  assert.equal(resource.closed, true);
});

test('late rejection after a timeout is handled', async () => {
  let fail!: (error: Error) => void;
  const stage = cameraStartupStage(new Promise<never>((_, reject) => { fail = reject; }), 5);
  await assert.rejects(stage, { name: 'TimeoutError' });
  fail(new Error('late failure'));
  await Promise.resolve();
});
