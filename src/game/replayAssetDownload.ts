// A healthy slow stream may take longer than the old 20-second total deadline.
// Bound inactivity, total duration and decoded bytes independently.
export const REPLAY_IDLE_TIMEOUT_MS = 20_000;
export const REPLAY_TOTAL_TIMEOUT_MS = 240_000;

export type ReplayAssetFailure = 'cancelled' | 'idle' | 'deadline' | 'network' | 'http' | 'size' | 'integrity';
export class ReplayAssetError extends Error {
  constructor(public readonly kind: ReplayAssetFailure, message: string, public readonly retryable = false) {
    super(message);
    this.name = 'ReplayAssetError';
  }
}
export interface ReplayDownloadOptions {
  signal: AbortSignal;
  maxBytes: number;
  onBytes?: (received: number) => void;
  idleMs?: number;
  totalMs?: number;
  fetcher?: typeof fetch;
}

/** Abort even if a custom stream fails to reject its outstanding read promptly. */
function untilAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) {
      // Observe any late rejection from the underlying operation.
      void promise.catch(() => {});
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    promise.then(
      value => { signal.removeEventListener('abort', abort); resolve(value); },
      error => { signal.removeEventListener('abort', abort); reject(error); },
    );
  });
}

/** Caller supplies only a pinned same-origin asset URL, never replay-supplied URLs. */
export async function downloadReplayAsset(url: string, options: ReplayDownloadOptions): Promise<ArrayBuffer> {
  const { signal, maxBytes, onBytes, fetcher = fetch,
    idleMs = REPLAY_IDLE_TIMEOUT_MS, totalMs = REPLAY_TOTAL_TIMEOUT_MS } = options;
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || idleMs <= 0 || totalMs <= 0) {
    throw new RangeError('Invalid replay download limits');
  }
  const controller = new AbortController();
  const cancel = () => controller.abort(new ReplayAssetError('cancelled', 'Download cancelled'));
  if (signal.aborted) cancel();
  else signal.addEventListener('abort', cancel, { once: true });
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let limitTimer: ReturnType<typeof setTimeout> | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let completed = false;
  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => controller.abort(new ReplayAssetError('idle', 'Connection stalled', true)), idleMs);
  };
  try {
    if (controller.signal.aborted) throw controller.signal.reason;
    resetIdle();
    limitTimer = setTimeout(() => controller.abort(new ReplayAssetError('deadline', 'Download exceeded time limit', true)), totalMs);
    // Do not follow redirects away from the intended bundled path.
    const response = await untilAbort(fetcher(url, { signal: controller.signal, redirect: 'error' }), controller.signal);
    resetIdle();
    if (!response.ok) {
      const status = response.status;
      throw new ReplayAssetError('http', `Server returned HTTP ${status}`, status === 408 || status === 429 || status >= 500);
    }
    const declared = response.headers.get('content-length');
    if (declared !== null && Number(declared) > maxBytes) {
      throw new ReplayAssetError('size', 'Model exceeds size limit');
    }
    if (!response.body) throw new ReplayAssetError('network', 'No download stream', true);
    reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    onBytes?.(0);
    while (true) {
      const result = await untilAbort(reader.read(), controller.signal);
      if (result.done) break;
      const chunk = result.value;
      if (!chunk.byteLength) continue; // Empty chunks are not progress.
      if (chunk.byteLength > maxBytes - received) throw new ReplayAssetError('size', 'Model exceeds size limit');
      received += chunk.byteLength;
      chunks.push(chunk);
      resetIdle();
      onBytes?.(received);
    }
    if (controller.signal.aborted) throw controller.signal.reason;
    if (!received) throw new ReplayAssetError('network', 'Empty download', true);
    const assembled = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      assembled.set(chunk, offset);
      offset += chunk.byteLength;
    }
    completed = true;
    return assembled.buffer;
  } catch (error) {
    if (controller.signal.aborted) throw controller.signal.reason;
    if (error instanceof ReplayAssetError) throw error;
    throw new ReplayAssetError('network', 'Could not download model', true);
  } finally {
    clearTimeout(idleTimer);
    clearTimeout(limitTimer);
    signal.removeEventListener('abort', cancel);
    if (!completed) {
      controller.abort();
      // Cancel also a synthetic/custom stream that ignores the fetch abort.
      if (reader) void reader.cancel().catch(() => {});
    }
    try { reader?.releaseLock(); } catch { /* A cancelled read may still be settling. */ }
  }
}
