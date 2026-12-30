import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { HAND_MODEL_PATH, HAND_WASM_PATH } from './handTrackerAssets.ts';
import type { HandWorkerRequest, HandWorkerReply } from './handWorkerProtocol.ts';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<HandWorkerRequest>) => void) | null;
  postMessage(message: HandWorkerReply): void;
};
let detector: HandLandmarker | null = null;

scope.onmessage = async ({data}) => {
  if (data.kind === 'init') {
    try {
      // The module WASM loader explicitly exports its factory on globalThis.
      const vision = await FilesetResolver.forVisionTasks(HAND_WASM_PATH, true);
      const create = (delegate: 'CPU' | 'GPU') => HandLandmarker.createFromOptions(vision, {
        baseOptions: {modelAssetPath: HAND_MODEL_PATH, delegate},
        runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: 0.55, minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.5,
      });
      try { detector = await create(data.cpuFirst ? 'CPU' : 'GPU'); }
      catch { detector = await create(data.cpuFirst ? 'GPU' : 'CPU'); }
      scope.postMessage({kind:'ready'});
    } catch { scope.postMessage({kind:'failure'}); }
    return;
  }
  try {
    if (!detector) throw new Error('Detector not ready');
    const result = detector.detectForVideo(data.bitmap, data.timestamp);
    scope.postMessage({kind:'result', id:data.id, landmarks:result.landmarks, handedness:result.handedness});
  } catch {
    scope.postMessage({kind:'failure', id:data.id});
  } finally {
    data.bitmap.close();
  }
};
