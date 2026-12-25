import test from 'node:test';
import assert from 'node:assert/strict';
import { getDefaultSave, persistSave, retryPendingSave, subscribeSaveHealth } from '../src/storage.ts';

test('failed saves retain the latest progress and report recovery', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let blocked = true;
  let stored = '';
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
    setItem: (_key: string, value: string) => {
      if (blocked) throw new Error('Storage unavailable');
      stored = value;
    },
  } } });
  const states: boolean[] = [];
  const unsubscribe = subscribeSaveHealth(failed => states.push(failed));
  try {
    const save = getDefaultSave();
    save.wins = 1;
    assert.equal(persistSave(save), false);
    save.wins = 2;
    assert.equal(persistSave(save), false);
    assert.equal(retryPendingSave(), false);
    blocked = false;
    assert.equal(retryPendingSave(), true);
    assert.equal(JSON.parse(stored).wins, 2);
    assert.deepEqual(states, [false, true, false]);
  } finally {
    unsubscribe();
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
