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

const CAMERA_MIRRORED_KEY = 'palmstrike_camera_mirrored_v1:';

/** Some virtual cameras deliver already-mirrored frames. */
export function readCameraMirrored(deviceId: string): boolean {
  try { return localStorage.getItem(CAMERA_MIRRORED_KEY + deviceId) === 'true'; } catch { return false; }
}

export function saveCameraMirrored(deviceId: string, mirrored: boolean): void {
  try {
    if (mirrored) localStorage.setItem(CAMERA_MIRRORED_KEY + deviceId, 'true');
    else localStorage.removeItem(CAMERA_MIRRORED_KEY + deviceId);
  } catch {
    // The active camera setting still works for this session.
  }
}

/** Convert input coordinates to a consistent selfie preview. */
export function cameraPreviewX(x: number, inputMirrored: boolean): number {
  return inputMirrored ? x : 1 - x;
}
