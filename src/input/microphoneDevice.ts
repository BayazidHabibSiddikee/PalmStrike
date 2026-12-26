import { browserMediaAccessIssue } from './mediaAccess.ts';

const MICROPHONE_DEVICE_KEY = 'palmstrike_microphone_device_v1';

export function readMicrophoneDevice(): string {
  try { return localStorage.getItem(MICROPHONE_DEVICE_KEY) ?? ''; } catch { return ''; }
}

export function saveMicrophoneDevice(id: string): void {
  try {
    if (id) localStorage.setItem(MICROPHONE_DEVICE_KEY, id);
    else localStorage.removeItem(MICROPHONE_DEVICE_KEY);
  } catch { /* The selection can still be used for this session. */ }
}

export function microphoneConstraints(deviceId: string): MediaTrackConstraints {
  return {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
  };
}

/** Stop late grants after the browser permission prompt has timed out. */
export function requestMicrophone(deviceId: string, timeoutMs = 30_000, signal?: AbortSignal): Promise<MediaStream> {
  const issue = browserMediaAccessIssue('microphone');
  if (issue) return Promise.reject(new Error(issue));
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    };
    const cancel = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Microphone request canceled.', 'AbortError'));
    };
    const timer = setTimeout(() => {
      settled = true;
      cleanup();
      reject(new Error('Microphone permission timed out. Check the browser prompt and retry.'));
    }, timeoutMs);
    if (signal?.aborted) { cancel(); return; }
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      navigator.mediaDevices.getUserMedia({ audio: microphoneConstraints(deviceId), video: false }).then(stream => {
        if (settled) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        settled = true;
        cleanup();
        resolve(stream);
      }, error => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      });
    } catch (error) {
      settled = true;
      cleanup();
      reject(error);
    }
  });
}
