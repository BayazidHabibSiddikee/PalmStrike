/** Owns a pending camera request until its stream is transferred to the tracker. */
export class CameraStreamLease {
  private stream: MediaStream | null = null;
  private canceled = false;
  private transferred = false;
  readonly ready: Promise<void>;

  constructor(request: Promise<MediaStream>) {
    this.ready = request.then(stream => {
      if (this.canceled) {
        for (const track of stream.getTracks()) track.stop();
      } else {
        this.stream = stream;
      }
    });
    // The caller may still be loading the tracker when permission is denied.
    void this.ready.catch(() => undefined);
  }

  take(): MediaStream | null {
    if (this.canceled || this.transferred || !this.stream) return null;
    const stream = this.stream;
    this.stream = null;
    this.transferred = true;
    return stream;
  }

  cancel(): void {
    this.canceled = true;
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
  }
}
