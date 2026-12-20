import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SoundEngine } from '../src/audio.ts';

test('blade audio loads only in sword mode and ignores a late decode after disposal', async t => {
  let complete!: (value: AudioBuffer) => void;
  const pending = new Promise<AudioBuffer>(resolve => { complete = resolve; });
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return new Response(new Uint8Array(8));
  });
  const sound = new SoundEngine();
  sound['ctx'] = { decodeAudioData: () => pending, close: async () => {} } as unknown as AudioContext;
  sound.setGamePack('hand_combat');
  assert.equal(requests, 0);
  sound.setGamePack('sword_duel');
  sound.setGamePack('sword_duel');
  assert.equal(requests, 3);
  await new Promise(resolve => setImmediate(resolve));
  sound.dispose();
  complete({} as AudioBuffer);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sound['bladeBuffers'].size, 0);
});
