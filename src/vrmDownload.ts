/** Read a VRM download with a hard byte limit, including responses without Content-Length. */
export async function downloadVrm(
  url: string,
  maxBytes: number,
  timeoutMs = 60_000,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Failed to fetch VRM (${response.status} ${response.statusText}).`);
    const length = Number(response.headers.get('content-length'));
    if (Number.isFinite(length) && length > maxBytes) {
      await response.body?.cancel();
      throw new Error('Remote VRM exceeds the 40 MB size limit.');
    }
    if (!response.body) throw new Error('The VRM download was empty.');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          throw new Error('Remote VRM exceeds the 40 MB size limit.');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    if (!size) throw new Error('The VRM download was empty.');
    const result = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return result.buffer;
  } catch (error) {
    if (signal?.aborted) throw new DOMException('VRM import canceled.', 'AbortError');
    if (controller.signal.aborted) throw new Error('VRM download timed out. Check the connection and retry.');
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

/** VRM files use the binary glTF container. Reject malformed containers before parsing. */
export function validateVrmContainer(buffer: ArrayBuffer, maxBytes: number): void {
  if (buffer.byteLength > maxBytes) throw new Error('VRM exceeds the 40 MB size limit.');
  if (buffer.byteLength < 12) throw new Error('The file is not a valid binary VRM.');
  const header = new DataView(buffer);
  if (header.getUint32(0, true) !== 0x46546c67 ||
      header.getUint32(4, true) !== 2 ||
      header.getUint32(8, true) !== buffer.byteLength) {
    throw new Error('The file is not a valid binary VRM.');
  }
}
