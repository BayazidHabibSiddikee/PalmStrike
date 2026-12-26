import assert from 'node:assert/strict';
import { test } from 'node:test';
import { restoreVrmSlot } from '../src/game/restoreVrm.ts';

test('one slow avatar does not delay another slot', async () => {
  let finish!: (avatar: { dispose(): void }) => void;
  const attached: string[] = [];
  const slow = restoreVrmSlot({ read: async () => 'p1', decode: () => new Promise(resolve => { finish = resolve; }),
    current: () => true, attach: () => attached.push('p1'), fallback: async () => assert.fail('unexpected fallback') });
  const fast = restoreVrmSlot({ read: async () => 'p2', decode: async () => ({ dispose() {} }),
    current: () => true, attach: () => attached.push('p2'), fallback: async () => assert.fail('unexpected fallback') });
  await fast;
  assert.deepEqual(attached, ['p2']);
  finish({ dispose() {} });
  await slow;
  assert.deepEqual(attached, ['p2', 'p1']);
});

test('corrupt records fall back and superseded decoded avatars are disposed', async () => {
  let fallbacks = 0;
  await restoreVrmSlot({ read: async () => 'bad', decode: async () => { throw new Error('invalid'); },
    current: () => true, attach: () => assert.fail('invalid avatar'), fallback: async () => { fallbacks++; } });
  let current = true;
  let disposed = 0;
  await restoreVrmSlot({ read: async () => 'old', decode: async () => {
    current = false;
    return { dispose() { disposed++; } };
  }, current: () => current, attach: () => assert.fail('stale avatar'), fallback: async () => { fallbacks++; } });
  assert.equal(fallbacks, 1);
  assert.equal(disposed, 1);
});
