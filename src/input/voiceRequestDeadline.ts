/** Bound the entire voice request, including response-body reads. */
export async function withVoiceRequestDeadline<T>(
  request: (signal: AbortSignal) => Promise<T>,
  timeoutMs = 12_000,
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new RangeError('Voice request timeout must be positive and finite.');
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('The voice service did not respond. Check your connection and rejoin voice.'));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(() => request(controller.signal)), deadline]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
