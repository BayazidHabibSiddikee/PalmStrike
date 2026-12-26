/** Bound a shared motion load even if a browser never settles its request. */
export async function withMotionLoadDeadline<T>(
  load: Promise<T>, abort: () => void, timeoutMs = 20_000,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('Animation loading timed out.'));
      try { abort(); } catch { /* The deadline still settles the load. */ }
    }, timeoutMs);
  });
  try {
    return await Promise.race([load, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
