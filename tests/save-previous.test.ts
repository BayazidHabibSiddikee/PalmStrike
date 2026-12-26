import assert from 'node:assert/strict';
import test from 'node:test';
import { getDefaultSave, loadSave, persistSave } from '../src/storage.ts';

test('a damaged current save recovers the last valid version', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const items = new Map<string, string>();
  let blockBackup = false;
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (blockBackup && key === 'palmstrike_save_previous_v1') throw new Error('quota');
      items.set(key, value);
    },
  } } });
  try {
    const save = getDefaultSave();
    save.wins = 3;
    assert.equal(persistSave(save), true);
    save.wins = 4;
    assert.equal(persistSave(save), true);
    items.set('palmstrike_save_v1', '{broken');
    assert.equal(loadSave().wins, 3);
    assert.equal(persistSave(save), true);
    assert.equal(loadSave().wins, 4);
    blockBackup = true;
    save.wins = 5;
    assert.equal(persistSave(save), true);
    assert.equal(loadSave().wins, 5);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'window', descriptor);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
