/** Bound a startup stage and release resources that arrive after its timeout. */
export function cameraStartupStage<T>(
  task: Promise<T>, timeoutMs: number, releaseLate?: (value: T) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(new DOMException('Camera startup timed out.', 'TimeoutError'));
    }, timeoutMs);
    task.then(value => {
      clearTimeout(timer);
      if (expired) {
        try { releaseLate?.(value); } catch { /* The late resource is already closed. */ }
      }
      else resolve(value);
    }, error => {
      clearTimeout(timer);
      if (!expired) reject(error);
    });
  });
}
