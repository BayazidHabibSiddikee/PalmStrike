import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';
export type HandReading = Pick<HandLandmarkerResult,'landmarks'|'handedness'>;
export type HandWorkerRequest =
  | {kind:'init'; cpuFirst:boolean}
  | {kind:'frame'; id:number; bitmap:ImageBitmap; timestamp:number};
export type HandWorkerReply =
  | {kind:'ready'}
  | ({kind:'result'; id:number} & HandReading)
  | {kind:'failure'; id?:number};
