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

export { cameraReadinessMessage } from './cameraStartup.ts';
