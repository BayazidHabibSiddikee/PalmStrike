import { expect, test } from 'bun:test';
import { PendingCameraCapture } from '../src/input/cameraCapture.ts';
import { CameraStartupTimeout, startupDeadline, waitForFirstCameraFrame } from '../src/input/cameraStartup.ts';
import { cameraReadinessMessage } from '../src/input/cameraReadiness.ts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return {promise, resolve};
}

test('permission grant is observed independently while capture retains ownership until component load', async () => {
  const grant = deferred<MediaStream>();
  let stopped = 0;
  const stream = {getTracks: () => [{stop: () => stopped++}]} as unknown as MediaStream;
  const capture = new PendingCameraCapture(grant.promise);
  let observed = false;
  const wait = capture.waitGranted().then(value => { observed = value; });
  await Promise.resolve();
  expect(observed).toBe(false);
  grant.resolve(stream);
  await wait;
  expect(observed).toBe(true);
  expect(stopped).toBe(0);
  capture.cancel(); // still owned while awaiting component
  expect(stopped).toBe(1);
  expect(await capture.take()).toBeNull();
});

test('an unanswered permission prompt can be cancelled promptly and late streams stop', async () => {
  const grant = deferred<MediaStream>();
  const capture = new PendingCameraCapture(grant.promise);
  const wait = capture.waitGranted();
  capture.cancel();
  expect(await wait).toBe(false);
  expect(await capture.take()).toBeNull();
  let stopped = 0;
  grant.resolve({getTracks: () => [{stop: () => stopped++}]} as unknown as MediaStream);
  await Promise.resolve();
  await Promise.resolve();
  expect(stopped).toBe(1);
});

test('only non-permission steps have bounded deadlines and identify their stage', async () => {
  for (const stage of ['component','video','detector'] as const) {
    expect(await startupDeadline(Promise.resolve('ready'), stage, 50)).toBe('ready');
    const never = deferred<void>();
    try {
      await startupDeadline(never.promise, stage, 1);
      throw Error('Unbounded startup');
    } catch (err) {
      expect(err).toBeInstanceOf(CameraStartupTimeout);
      expect((err as CameraStartupTimeout).stage).toBe(stage);
    }
    never.resolve();
  }
});

test('first frame must contain real current data and can be abandoned on cancel', async () => {
  const video = {readyState: 0, videoWidth: 0};
  await expect(waitForFirstCameraFrame(video, () => true, 0)).rejects.toBeInstanceOf(CameraStartupTimeout);
  video.readyState = 2;
  await expect(waitForFirstCameraFrame(video, () => true, 0)).rejects.toBeInstanceOf(CameraStartupTimeout);
  video.videoWidth = 320;
  expect(await waitForFirstCameraFrame(video, () => true, 0)).toBe(true);
  expect(await waitForFirstCameraFrame(video, () => false, 0)).toBe(false);
  video.readyState = 0;
  let current = true;
  const waiting = waitForFirstCameraFrame(video, () => current, 100);
  current = false;
  expect(await waiting).toBe(false);
});

test('camera statuses distinguish permission, granted import, video startup, and detector', () => {
  const s = {cameraStatus:'loading', cameraReady:false, cameraWaiting:true, handsDetected:0};
  expect(cameraReadinessMessage({...s, gestureLabel:'Requesting camera permission'})).toContain('Allow camera access');
  expect(cameraReadinessMessage({...s, gestureLabel:'Loading camera component'})).toContain('Camera allowed');
  expect(cameraReadinessMessage({...s, gestureLabel:'Waiting for first camera frame'})).toContain('first camera frame');
  expect(cameraReadinessMessage({...s, gestureLabel:'Loading Hand AI...'})).toContain('local hand tracking');
  expect(cameraReadinessMessage({...s,cameraStatus:'error',gestureLabel:'No first camera frame'})).toContain('no video');
});
