import test from 'node:test';
import assert from 'node:assert/strict';
import { VrmPersistenceStore } from '../src/vrmStore.ts';

test('unavailable storage reports an unsaved VRM and permits later retries', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
    else Reflect.deleteProperty(globalThis, 'indexedDB');
  });
  const store = new VrmPersistenceStore();
  const record = { slot: 'p1' as const, kind: 'file' as const, fileName: 'test.vrm', buffer: new ArrayBuffer(12), savedAt: 1 };
  assert.equal(await store.saveSlot(record), false);
  let attempts = 0;
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: {
    open() { attempts++; throw new Error('Unavailable'); },
  } });
  assert.equal(await store.saveSlot(record), false);
  assert.equal(attempts, 1);
});
