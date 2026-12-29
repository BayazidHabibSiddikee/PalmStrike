/** A permission prompt is allowed to remain unanswered. Only stages after
 * permission are bounded so the player can recover from a stalled component. */
export type CameraStartupStage = 'component' | 'video' | 'detector';
export class CameraStartupTimeout extends Error {
  constructor(readonly stage: CameraStartupStage) {
    super('Camera startup timed out: ' + stage);
    this.name = 'CameraStartupTimeout';
  }
}
export const CAMERA_STARTUP_TIMEOUT_MS = {component: 30000, video: 12000, detector: 180000} as const;

export async function startupDeadline<T>(promise: Promise<T>, stage: CameraStartupStage,
  timeoutMs = CAMERA_STARTUP_TIMEOUT_MS[stage]): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new CameraStartupTimeout(stage)), timeoutMs);
    })]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Wait for actual current video data rather than treating play() as evidence.
 * An aborted/replaced stream cannot advance another startup generation. */
export async function waitForFirstCameraFrame(video: Pick<HTMLVideoElement,'readyState'|'videoWidth'>,
  current: () => boolean, timeoutMs = CAMERA_STARTUP_TIMEOUT_MS.video): Promise<boolean> {
  const deadline = performance.now() + timeoutMs;
  while (current()) {
    if (video.readyState >= 2 && video.videoWidth > 0) return true;
    if (performance.now() >= deadline) throw new CameraStartupTimeout('video');
    await new Promise<void>(resolve => setTimeout(resolve, 50));
  }
  return false;
}

export function cameraReadinessMessage(s: {cameraStatus: string; cameraReady: boolean; cameraWaiting: boolean; handsDetected: number; gestureLabel?: string}): string {
  if (s.cameraStatus === 'loading') {
    if (s.gestureLabel?.includes('permission')) return 'Allow camera access…';
    if (s.gestureLabel === 'Loading camera component') return 'Camera allowed · loading component…';
    if (s.gestureLabel === 'Waiting for first camera frame') return 'Waiting for first camera frame…';
    if (s.gestureLabel === 'Recovering hand tracking') return 'Recovering hand tracking…';
    return 'Loading local hand tracking…';
  }
  if (s.cameraStatus === 'denied') return 'Camera denied · enable permission and retry';
  if (s.cameraStatus === 'unavailable') return 'No camera found · connect a camera';
  if (s.cameraStatus === 'error') {
    if (s.gestureLabel === 'Camera busy') return 'Camera busy · close other camera apps';
    if (s.gestureLabel === 'No first camera frame') return 'Camera allowed, but no video · retry';
    if (s.gestureLabel === 'Camera component timed out') return 'Camera component timed out · retry';
    if (s.gestureLabel === 'Hand AI timed out') return 'Hand tracking timed out · retry';
    if (s.gestureLabel === 'No fresh camera frames — retry') return 'No fresh camera frames · retry';
    return 'Tracking unavailable · enable camera to retry';
  }
  if (s.cameraStatus !== 'active') return 'Camera off · enable to fight';
  if (!s.cameraReady && s.gestureLabel === 'Waiting for camera frames') return 'Waiting for fresh camera frames…';
  if (!s.cameraReady) return s.handsDetected > 0 ? 'Hold your hand in view…' : s.cameraWaiting ? 'Show a hand to continue · waiting for tracking' : 'Show a hand to the camera to get ready';
  return s.handsDetected === 2 ? 'Ready · both hands detected' : 'Ready · one hand detected (two for movement)';
}

export function cameraStartupHelp(s: {cameraStatus: string; gestureLabel: string}): string {
  if (s.cameraStatus === 'denied') return 'Allow camera in your browser site permissions, then retry Enter Arena.';
  if (s.cameraStatus === 'unavailable') return 'Connect a webcam or use a phone with a working camera.';
  if (s.cameraStatus === 'error') {
    if (s.gestureLabel === 'Camera busy') return 'Close other apps or tabs using your camera, then retry.';
    if (s.gestureLabel === 'No first camera frame') return 'Close other camera apps, then retry in your browser.';
    if (s.gestureLabel === 'No fresh camera frames — retry') return 'Camera data stayed frozen or too slow. Try Smooth graphics or close other camera apps, then retry.';
    return 'Tracking could not start. Retry or open Settings for camera calibration.';
  }
  if (s.cameraStatus === 'loading') {
    if (s.gestureLabel.includes('permission')) return 'Allow access in the browser permission prompt.';
    if (s.gestureLabel === 'Waiting for first camera frame') return 'Waiting for video from your camera.';
    if (s.gestureLabel === 'Recovering hand tracking') return 'The local detector is restarting. Keep your hands visible.';
    return 'Loading local game components. First launch may take a minute.';
  }
  if (s.cameraStatus === 'active' && s.gestureLabel === 'Waiting for camera frames') return 'Waiting for fresh local camera data. Keep your hands visible.';
  return 'Hold an open hand in view. Two hands let you move. Camera stays on your device.';
}
