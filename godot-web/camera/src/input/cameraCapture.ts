// Keep camera permission acquisition in the click's activation window, but own
// any stream until the tracking engine actually accepts it.
export const CAMERA_FRAME_MAX_AGE_MS = 400;
// This deadline is for already-started capture, not permission/model download.
export const CAMERA_DATA_RECOVERY_LIMIT_MS = 12000;

// Restore the earlier responsive 320×240 camera negotiation; the detector
// still receives the whole frame and the adaptive cap bounds larger devices.
// Use ideals, not mandatory constraints, so older cameras still work.
export const HAND_CAMERA_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 }, facingMode: 'user',
};

export class PendingCameraCapture {
  private cancelled = false;
  private stream: MediaStream | null = null;
  private readonly result: Promise<MediaStream | null>;
  private releaseWait!: () => void;
  private readonly cancelledWait = new Promise<null>(resolve => { this.releaseWait = () => resolve(null); });

  constructor(request: Promise<MediaStream>) {
    this.result = request.then(stream => {
      if (this.cancelled) {
        stream.getTracks().forEach(track => track.stop());
        return null;
      }
      this.stream = stream;
      return stream;
    });
    // Model import can take longer than permission denial.
    void this.result.catch(() => undefined);
  }

  async waitGranted(): Promise<boolean> {
    return (await Promise.race([this.result, this.cancelledWait])) !== null && !this.cancelled;
  }

  async take(): Promise<MediaStream | null> {
    const stream = await Promise.race([this.result, this.cancelledWait]);
    if (this.cancelled || this.stream !== stream) return null;
    this.stream = null;
    return stream;
  }

  cancel(): void {
    this.cancelled = true;
    this.releaseWait();
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
  }
}
