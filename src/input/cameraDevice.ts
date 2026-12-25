const CAMERA_DEVICE_KEY = 'palmstrike_camera_device_v1';

export function readCameraDevice(): string {
  try { return localStorage.getItem(CAMERA_DEVICE_KEY) ?? ''; } catch { return ''; }
}

export function saveCameraDevice(id: string): void {
  try {
    if (id) localStorage.setItem(CAMERA_DEVICE_KEY, id);
    else localStorage.removeItem(CAMERA_DEVICE_KEY);
  } catch {
    // Camera selection still works for this session.
  }
}

export function cameraVideoConstraints(deviceId: string): MediaTrackConstraints {
  return {
    width: { ideal: 320 },
    height: { ideal: 240 },
    ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
  };
}
