import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportSaveBackup, getDefaultSave, loadSave, parseSaveBackup, persistSave, restoreSave, retryPendingSave } from '../src/storage.ts';

test('backup round trips progress, settings and checkpoint through save migration', () => {
  const save = getDefaultSave();
  save.wins = 8;
  save.highScore = 4200;
  save.sensitivity = 1.4;
  save.arcadeRun = { seed: 42, stage: 2, score: 1000, difficulty: 'master' };
  assert.deepEqual(parseSaveBackup(exportSaveBackup(save)), save);
});

test('invalid and unsupported backups cannot be restored', () => {
  for (const raw of ['{', 'null', '{}', '{"format":"palmstrike-save","version":2,"save":{}}',
    '{"format":"palmstrike-save","version":1,"save":{"wins":-1,"highScore":0}}', 'x'.repeat(1_000_001)]) {
    assert.throws(() => parseSaveBackup(raw));
  }
});

test('a failed restore never replaces the pending current save', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let available = false;
  let stored = '';
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
    setItem: (_: string, value: string) => { if (!available) throw new Error('quota'); stored = value; },
    getItem: () => stored,
  } } });
  try {
    const current = { ...getDefaultSave(), wins: 3 };
    const backup = { ...getDefaultSave(), wins: 99 };
    assert.equal(persistSave(current), false);
    assert.equal(restoreSave(backup), false);
    available = true;
    assert.equal(retryPendingSave(), true);
    assert.equal(loadSave().wins, 3);
    assert.equal(restoreSave(backup), true);
    assert.equal(loadSave().wins, 99);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
