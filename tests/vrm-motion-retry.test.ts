import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { VrmAvatarController } from '../src/vrmAvatar.ts';

function makeAvatar(load: () => Promise<boolean>) {
  return Object.assign(Object.create(VrmAvatarController.prototype), {
    loadedPackMotions: new Set(), pendingPackMotions: new Map(), packRetries: new Map(),
    loadPackMotions: load, disposed: false,
  });
}

test('animation pack retries after backoff and stops after recovery', async () => {
  let attempts = 0;
  const avatar = makeAvatar(async () => ++attempts === 2);
  avatar.queuePackMotions('hand_combat', 0);
  avatar.queuePackMotions('hand_combat', 1);
  await setImmediate();
  assert.equal(attempts, 1);
  avatar.queuePackMotions('hand_combat', 0.5);
  assert.equal(attempts, 1);
  avatar.queuePackMotions('hand_combat', 0.5);
  await setImmediate();
  assert.equal(attempts, 2);
  assert.equal(avatar.packRetries.size, 0);
});

test('failed or disposed animation loads do not retry indefinitely', async () => {
  let attempts = 0;
  const avatar = makeAvatar(async () => { attempts++; throw new Error('offline'); });
  for (let i = 0; i < 8; i++) {
    avatar.queuePackMotions('hand_combat', 10);
    await setImmediate();
  }
  assert.equal(attempts, 3);
  let finish!: (value: boolean) => void;
  const disposed = makeAvatar(() => new Promise(resolve => { finish = resolve; }));
  disposed.queuePackMotions('hand_combat', 0);
  disposed.disposed = true;
  finish(false);
  await setImmediate();
  assert.equal(disposed.pendingPackMotions.size, 0);
  assert.equal(disposed.packRetries.get('hand_combat').delay, 0);
});
