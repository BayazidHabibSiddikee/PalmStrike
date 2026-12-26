import test from 'node:test';
import assert from 'node:assert/strict';
import { withMotionLoadDeadline } from '../src/game/motionLoadDeadline.ts';

test('motion load clears its deadline on success or failure', async () => {
  let aborted = 0;
  const abort = () => { aborted++; };
  assert.equal(await withMotionLoadDeadline(Promise.resolve(42), abort, 10), 42);
  await assert.rejects(withMotionLoadDeadline(Promise.reject(new Error('offline')), abort, 10), /offline/);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(aborted, 0);
});

test('a stalled motion load times out and requests cancellation', async () => {
  let aborted = 0;
  await assert.rejects(withMotionLoadDeadline(new Promise(() => {}), () => { aborted++; }, 5), /timed out/);
  assert.equal(aborted, 1);
  await assert.rejects(withMotionLoadDeadline(new Promise(() => {}), () => { throw new Error('abort failed'); }, 5), /timed out/);
});
