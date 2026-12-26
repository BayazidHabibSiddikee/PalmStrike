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
