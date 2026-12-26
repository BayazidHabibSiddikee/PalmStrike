import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { downloadVrm, validateVrmContainer } from '../src/vrmDownload.ts';

function fetchResponse(response: Response): typeof fetch {
  return (async () => response) as typeof fetch;
}

test('bounded download joins streamed chunks and rejects oversized bodies', async () => {
  const body = () => new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2]));
      controller.enqueue(new Uint8Array([3, 4]));
      controller.close();
    },
  });
  const result = await downloadVrm('https://example.test/a', 4, 1000, fetchResponse(new Response(body())));
  assert.deepEqual([...new Uint8Array(result)], [1, 2, 3, 4]);
  await assert.rejects(downloadVrm('https://example.test/a', 3, 1000, fetchResponse(new Response(body()))), /size limit/);
  await assert.rejects(downloadVrm('https://example.test/a', 3, 1000,
    fetchResponse(new Response(body(), { headers: { 'content-length': '4' } }))), /size limit/);
});

test('download timeout aborts an outstanding request', async () => {
  const fetcher = ((_url: unknown, options: RequestInit) => new Promise<Response>((_, reject) => {
    options.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  })) as typeof fetch;
  await assert.rejects(downloadVrm('https://example.test/a', 100, 10, fetcher), /timed out/);
});

test('canceling a VRM download aborts the request without reporting a timeout', async () => {
  const controller = new AbortController();
  let requestSignal: AbortSignal | undefined;
  const fetcher = ((_url: unknown, options: RequestInit) => new Promise<Response>((_, reject) => {
    requestSignal = options.signal!;
    if (requestSignal.aborted) reject(new Error('aborted'));
    else requestSignal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  })) as typeof fetch;
  const pending = downloadVrm('https://example.test/a', 100, 1000, fetcher, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError', message: 'VRM import canceled.' });
  assert.equal(requestSignal?.aborted, true);
  await assert.rejects(downloadVrm('https://example.test/a', 100, 1000, fetcher, controller.signal), { name: 'AbortError' });
});

test('bundled VRM containers pass and malformed or truncated files fail', () => {
  for (const name of ['dress-style', 'long-hair', 'retro-26', 'space-suit']) {
    const bytes = readFileSync(new URL('../public/vrm/' + name + '.vrm', import.meta.url));
    const buffer = Uint8Array.from(bytes).buffer;
    validateVrmContainer(buffer, 40 * 1024 * 1024);
    assert.throws(() => validateVrmContainer(buffer.slice(0, 20), 40 * 1024 * 1024), /valid binary VRM/);
  }
  assert.throws(() => validateVrmContainer(new ArrayBuffer(4), 100), /valid binary VRM/);
});
