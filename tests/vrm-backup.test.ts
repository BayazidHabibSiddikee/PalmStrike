import assert from 'node:assert/strict';
import { test } from 'node:test';
import { customVrmBackup } from '../src/game/vrmBackup.ts';
import type { StoredVrmRecord } from '../src/vrmStore.ts';

test('custom VRM backups preserve bytes and use a safe filename', () => {
  const buffer = new ArrayBuffer(32);
  const record: StoredVrmRecord = { slot: 'p1', kind: 'file', fileName: '../fighter.VRM', buffer, savedAt: 1 };
  const backup = customVrmBackup(record);
  assert.equal(backup?.buffer, buffer);
  assert.equal(backup?.name, '.._fighter.vrm');
  assert.equal(customVrmBackup({ ...record, bundledModelId: 'long-hair' }), null);
  assert.equal(customVrmBackup({ ...record, kind: 'preset' }), null);
  assert.equal(customVrmBackup({ ...record, buffer: new ArrayBuffer(3) }), null);
  assert.equal(customVrmBackup(null), null);
});
