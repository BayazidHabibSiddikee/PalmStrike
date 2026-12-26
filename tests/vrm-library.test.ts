import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { BUNDLED_VRM_MODELS, bundledVrmIdForUrl, isBundledVrmId } from '../src/vrmLibrary.ts';

test('bundled identities accept only known same-origin model URLs', () => {
  const origin = 'https://game.example';
  assert.equal(bundledVrmIdForUrl('/vrm/long-hair.vrm', origin), 'long-hair');
  assert.equal(bundledVrmIdForUrl(origin + '/vrm/space-suit.vrm', origin), 'space-suit');
  for (const url of [
    'https://other.example/vrm/long-hair.vrm',
    '/vrm/long-hair.vrm?other=1',
    '/vrm/long-hair.vrm#other',
    '/vrm/missing.vrm',
    'http://[',
  ]) assert.equal(bundledVrmIdForUrl(url, origin), undefined);
  assert.equal(isBundledVrmId('long-hair'), true);
  assert.equal(isBundledVrmId('unknown'), false);
  assert.equal(isBundledVrmId(null), false);
});

test('each bundled model has a distinct WebP preview', () => {
  const hashes = new Set<string>();
  for (const model of BUNDLED_VRM_MODELS) {
    const bytes = readFileSync(new URL('../public/vrm-previews/' + model.id + '.webp', import.meta.url));
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    assert.ok(bytes.length > 1000 && bytes.length < 100_000);
    hashes.add(createHash('sha256').update(bytes).digest('hex'));
  }
  assert.equal(hashes.size, BUNDLED_VRM_MODELS.length);
});
