import type { CameraStatus } from '../types.ts';

export function cameraFailureStatus(name: string): CameraStatus {
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return 'unavailable';
  return 'error';
}

export function cameraFailureLabel(status: CameraStatus): string {
  if (status === 'denied') return 'Camera permission denied';
  if (status === 'unavailable') return 'No camera found';
  return 'Hand tracking failed';
}
