import { CAMERA_FRAME_MAX_AGE_MS } from './cameraCapture.ts';

// A ready detector is not yet a ready player. Require consecutive distinct
// observations of at least one hand; two hands are recommended, not mandatory.
export class CameraReadiness {
  private last = -Infinity;
  private count = 0;

  observe(hands: number, timestamp: number): void {
    if (!Number.isFinite(timestamp) || !Number.isInteger(hands) || hands < 1 || hands > 2) {
      this.reset();
      return;
    }
    if (timestamp === this.last) return; // duplicate frame cannot advance readiness
    if (timestamp < this.last || timestamp - this.last > CAMERA_FRAME_MAX_AGE_MS) this.count = 0;
    this.last = timestamp;
    this.count = Math.min(3, this.count + 1);
  }

  ready(now: number): boolean {
    return this.count >= 3 && Number.isFinite(now) && now >= this.last &&
      now - this.last <= CAMERA_FRAME_MAX_AGE_MS;
  }

  reset(): void { this.last = -Infinity; this.count = 0; }
}

export function cameraReadinessMessage(s: {cameraStatus: string; cameraReady: boolean; cameraWaiting: boolean; handsDetected: number; gestureLabel?: string}): string {
  if (s.cameraStatus === 'loading') return s.gestureLabel?.includes('permission') ? 'Allow camera access…' : 'Loading local hand tracking…';
  if (s.cameraStatus === 'denied') return 'Camera denied · enable permission and retry';
  if (s.cameraStatus === 'unavailable') return 'No camera found · connect a camera';
  if (s.cameraStatus === 'error') return s.gestureLabel === 'Camera busy' ? 'Camera busy · close other camera apps' : 'Tracking unavailable · enable camera to retry';
  if (s.cameraStatus !== 'active') return 'Camera off · enable to fight';
  if (!s.cameraReady && s.gestureLabel === 'Waiting for camera frames') return 'Waiting for fresh camera frames…';
  if (!s.cameraReady) return s.handsDetected > 0 ? 'Hold your hand in view…' : s.cameraWaiting ? 'Show a hand to continue · waiting for tracking' : 'Show a hand to the camera to get ready';
  return s.handsDetected === 2 ? 'Ready · both hands detected' : 'Ready · one hand detected (two for movement)';
}
