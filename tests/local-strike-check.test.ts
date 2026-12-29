import { describe, expect, test } from 'bun:test';
import { canLocalStrikeConnect } from '../src/game/localStrikeCheck.ts';

describe('local strike contact gate', () => {
  test('requires range and a forward facing attack like authoritative rooms', () => {
    expect(canLocalStrikeConnect(0, 0, 0, 0, 1.8, 2.2)).toBe(true);
    expect(canLocalStrikeConnect(0, 0, 0, 0, 2.3, 2.2)).toBe(false);
    expect(canLocalStrikeConnect(0, 0, 0, 1, 0, 2.2)).toBe(false);
    expect(canLocalStrikeConnect(0, 0, Math.PI / 2, 1, 0, 2.2)).toBe(true);
  });

  test('keeps close contact and explicit special facing bypass behavior', () => {
    expect(canLocalStrikeConnect(0, 0, 0, 0.1, 0, 1)).toBe(true);
    expect(canLocalStrikeConnect(0, 0, 0, 1, 0, 1, true)).toBe(true);
    expect(canLocalStrikeConnect(0, 0, 0, 1.01, 0, 1, true)).toBe(false);
    expect(canLocalStrikeConnect(0, 0, 0, 1, 0, -1)).toBe(false);
    expect(canLocalStrikeConnect(0, 0, Number.NaN, 0, 1, 2)).toBe(false);
  });
});
