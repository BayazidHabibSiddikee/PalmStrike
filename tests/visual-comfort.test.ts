import test from 'node:test';
import assert from 'node:assert/strict';
import { readVisualComfort, saveVisualComfort, reduceVisuals } from '../src/game/visualComfort.ts';

test('system motion preference is always respected', () => {
  assert.equal(reduceVisuals('system', false), false);
  assert.equal(reduceVisuals('system', true), true);
  assert.equal(reduceVisuals('reduced', false), true);
  assert.equal(reduceVisuals('reduced', true), true);
});

test('visual comfort preference persists and safely handles unavailable storage', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  try {
    assert.equal(readVisualComfort(), 'system');
    saveVisualComfort('reduced');
    assert.equal(readVisualComfort(), 'reduced');
    saveVisualComfort('system');
    assert.equal(readVisualComfort(), 'system');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
    assert.equal(readVisualComfort(), 'system');
    assert.doesNotThrow(() => saveVisualComfort('reduced'));
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
