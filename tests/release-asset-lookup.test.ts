import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReleaseAssetLookup } from '../src/game/releaseAssets.ts';

test('staged exclusions are shared and full builds allow optional assets', async () => {
  let requests = 0;
  const lookup = createReleaseAssetLookup(async () => {
    requests++;
    return Response.json({ excluded: ['animations/private.glb'] });
  });
  assert.deepEqual(await Promise.all([
    lookup('/animations/private.glb'), lookup('animations/public.glb'),
  ]), [false, true]);
  assert.equal(requests, 1);
  assert.equal(await lookup.status('animations/private.glb'), 'excluded');
  assert.equal(await lookup.status('animations/public.glb'), 'available');
  const missing = createReleaseAssetLookup(async () => new Response(null, { status: 404 }));
  assert.equal(await missing('animations/public.glb'), true);
  const html = createReleaseAssetLookup(async () => new Response('<html></html>', {
    headers: { 'content-type': 'text/html' },
  }));
  assert.equal(await html('animations/public.glb'), true);
});

test('stalled or malformed manifests suppress optional loads and allow retry', async () => {
  let requests = 0;
  let signal: AbortSignal | null | undefined;
  const lookup = createReleaseAssetLookup(async (_, options) => {
    requests++;
    signal = options?.signal;
    if (requests === 1) return new Promise<Response>(() => {});
    if (requests === 2) return Response.json({ excluded: [42] });
    return Response.json({ excluded: ['animations/private.glb'] });
  }, 15);
  assert.equal(await lookup.status('animations/public.glb'), 'unknown');
  assert.equal(signal?.aborted, true);
  assert.equal(await lookup('animations/public.glb'), false);
  assert.equal(await lookup('animations/public.glb'), true);
  assert.equal(await lookup('animations/private.glb'), false);
  assert.equal(requests, 3);
});
