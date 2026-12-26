import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyUiTextSize, readUiTextSize, saveUiTextSize } from '../src/game/uiTextSize.ts';

test('interface text preference persists and applies without affecting game rendering', t => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const document = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const values = new Map<string, string>();
  const dataset: Record<string, string> = {};
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement: { dataset } } });
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
    if (document) Object.defineProperty(globalThis, 'document', document);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  assert.equal(readUiTextSize(), 'standard');
  saveUiTextSize('large');
  assert.equal(readUiTextSize(), 'large');
  applyUiTextSize('large');
  assert.equal(dataset.uiTextSize, 'large');
  saveUiTextSize('standard');
  assert.equal(readUiTextSize(), 'standard');
});
