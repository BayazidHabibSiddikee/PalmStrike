import { validCalibration, type CameraCalibration } from './cameraCalibration.ts';

const prefix = 'palmstrike.camera-calibration.v1:';
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function key(deviceId: string, width: number, height: number): string | null {
  if (!deviceId || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return null;
  return `${prefix}${encodeURIComponent(deviceId)}:${width}x${height}`;
}

export function saveCameraCalibration(storage: StorageLike, deviceId: string, calibration: CameraCalibration): boolean {
  if (!validCalibration(calibration)) return false;
  const id=key(deviceId,calibration.width,calibration.height);
  if (!id) return false;
  try { storage.setItem(id, JSON.stringify(calibration)); return true; } catch { return false; }
}

export function loadCameraCalibration(storage: StorageLike, deviceId: string, width: number, height: number): CameraCalibration | null {
  const id=key(deviceId,width,height); if(!id)return null;
  try {
    const raw=storage.getItem(id); if(!raw)return null;
    const calibration=JSON.parse(raw) as CameraCalibration;
    return calibration && validCalibration(calibration) && calibration.width===width && calibration.height===height ? calibration : null;
  } catch { return null; }
}

export function resetCameraCalibration(storage: StorageLike, deviceId: string, width: number, height: number): boolean {
  const id=key(deviceId,width,height); if(!id)return false;
  try { storage.removeItem(id); return true; } catch { return false; }
}
