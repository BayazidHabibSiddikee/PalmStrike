import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localId } from '../src/game/localId.ts';

test('local IDs work when secure-context randomUUID is unavailable', () => {
  const source = { getRandomValues: (bytes: Uint8Array) => { bytes.fill(0xab); return bytes; } } as unknown as Crypto;
  assert.equal(localId(source), 'abababab-abab-4bab-abab-abababababab');
  assert.match(localId({} as Crypto), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('local IDs prefer the native UUID implementation', () => {
  const source = { randomUUID: () => 'native-id' } as unknown as Crypto;
  assert.equal(localId(source), 'native-id');
});
