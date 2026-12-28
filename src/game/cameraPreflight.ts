import { GamePhase, type CameraStatus } from '../types.ts';

/** Camera setup needs the device, not an animated arena behind an opaque menu. */
export function cameraPreflightIdle(state: {
  phase: GamePhase;
  cameraStatus: CameraStatus;
  tutorialOpen: boolean;
  studioOpen: boolean;
  xrPresenting: boolean;
}): boolean {
  return state.phase === GamePhase.TITLE &&
    (state.cameraStatus === 'loading' || state.cameraStatus === 'active') &&
    !state.tutorialOpen && !state.studioOpen && !state.xrPresenting;
}

// Only recognize explicit software implementations. An absent or masked
// renderer name is not evidence of slow hardware; retain GPU-first there.
export function prefersCpuHandTracking(rendererName: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software rasterizer|basic render driver/i.test(rendererName);
}
