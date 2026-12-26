import type { CameraStatus } from '../types.ts';

export type CameraStartupPhase = 'permission' | 'video' | 'model' | 'inference';

export function cameraStartupFailureMessage(phase: CameraStartupPhase, name: string): string {
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') return 'Allow camera access in your browser’s site settings, then retry.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'Check your camera connection or select another camera in Settings.';
  if (name === 'TimeoutError') {
    if (phase === 'permission') return 'Camera permission timed out. Check the browser prompt and retry.';
    if (phase === 'model') return 'Hand tracking could not load in time. Check the connection and retry.';
  }
  if (phase === 'model') return 'Hand tracking could not load. Check the connection and retry.';
  if (phase === 'inference') return 'Hand tracking could not process camera frames. Close other camera apps and retry.';
  if (phase === 'video') return 'The camera opened but video could not start. Check the camera and retry.';
  return 'The camera could not be opened. Check browser permissions and retry.';
}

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
