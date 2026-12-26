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
export function requestMicrophone(deviceId: string, timeoutMs = 30_000): Promise<MediaStream> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      reject(new Error('Microphone permission timed out. Check the browser prompt and retry.'));
    }, timeoutMs);
    try {
      navigator.mediaDevices.getUserMedia({ audio: microphoneConstraints(deviceId), video: false }).then(stream => {
        if (settled) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(stream);
      }, error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      });
    } catch (error) {
      settled = true;
      clearTimeout(timer);
      reject(error);
    }
  });
}
