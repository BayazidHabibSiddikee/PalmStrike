// Local, free transport smoke: serve an actual bundled model at roughly 6 Mbps.
// This tests fetch/body streaming and identity, not browser decode or mobile FPS.
import { downloadReplayAsset } from '../src/game/replayAssetDownload.ts';
import { avatarDigest, BUNDLED_REPLAY_CAST } from '../src/game/replayCast.ts';
const [digest, asset] = Object.entries(BUNDLED_REPLAY_CAST).find(([, path]) => path.endsWith('space-suit.vrm'))!;
const bytes = new Uint8Array(await Bun.file('public' + asset).arrayBuffer());
const chunkBytes = 150_000;
const intervalMs = 200;
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  idleTimeout: 120,
  fetch(request) {
    if (new URL(request.url).pathname !== asset) return new Response(null, { status: 404 });
    let offset = 0;
    return new Response(new ReadableStream<Uint8Array>({
      async pull(controller) {
        await Bun.sleep(intervalMs);
        if (offset >= bytes.length) { controller.close(); return; }
        const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + chunkBytes));
        offset += chunk.byteLength;
        controller.enqueue(chunk);
      }
    }), { headers: { 'Content-Length': String(bytes.length), 'Content-Type': 'model/gltf-binary' } });
  },
});
try {
  const start = performance.now();
  let previous = 0;
  const result = await downloadReplayAsset(new URL(asset, server.url).href, {
    signal: new AbortController().signal, maxBytes: 40 * 1024 * 1024,
    onBytes: received => {
      if (received < previous) throw Error('Progress regressed');
      previous = received;
    },
  });
  const seconds = (performance.now()-start)/1000;
  if (seconds <= 20 || result.byteLength !== bytes.length || previous !== bytes.length || await avatarDigest(result) !== digest) {
    throw Error('Slow transfer failed or identity mismatch');
  }
  console.log(JSON.stringify({bytes: result.byteLength, seconds: Number(seconds.toFixed(2)), sha256: digest, idealMbps: 6, verified: true}));
} finally {
  server.stop(true);
}
