import test from 'node:test';
import assert from 'node:assert/strict';
import { VrmPersistenceStore } from '../src/vrmStore.ts';
import { setImmediate } from 'node:timers/promises';

test('blocked database opens fail promptly and close a late connection', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  let closed = 0;
  let request: any;
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: {
    open() {
      request = { result: { close() { closed++; } } };
      queueMicrotask(() => request.onblocked());
      return request;
    },
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
    else Reflect.deleteProperty(globalThis, 'indexedDB');
  });
  const store = new VrmPersistenceStore();
  assert.equal(await store.loadSlot('p1'), null);
  request.onsuccess();
  assert.equal(closed, 1);
});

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

test('reset waits for an earlier save and reads wait for queued writes', async () => {
  const records = new Map<string, unknown>();
  const commits: Array<() => void> = [];
  const operations: string[] = [];
  const db = {
    transaction(_name: string, mode: string) {
      let change = () => {};
      const tx: any = { objectStore: () => ({
        put(record: { slot: string }) {
          operations.push('save:' + record.slot);
          change = () => { records.set(record.slot, record); };
        },
        delete(slot: string) {
          operations.push('clear:' + slot);
          change = () => { records.delete(slot); };
        },
        get(slot: string) {
          const request: any = {};
          queueMicrotask(() => { request.result = records.get(slot); request.onsuccess?.(); });
          return request;
        },
      }) };
      if (mode === 'readwrite') commits.push(() => { change(); tx.oncomplete?.(); });
      return tx;
    },
  };
  const store = new VrmPersistenceStore();
  (store as any).getDb = async () => db;
  const record = { slot: 'p1' as const, kind: 'file' as const, fileName: 'avatar.vrm', savedAt: 1 };
  const saving = store.saveSlot(record);
  const clearing = store.clearSlot('p1');
  const reading = store.loadSlot('p1');
  await setImmediate();
  assert.deepEqual(operations, ['save:p1']);
  commits.shift()!();
  await setImmediate();
  assert.deepEqual(operations, ['save:p1', 'clear:p1']);
  commits.shift()!();
  assert.equal(await saving, true);
  await clearing;
  assert.equal(await reading, null);
});
