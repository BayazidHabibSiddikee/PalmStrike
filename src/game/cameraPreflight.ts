import { GamePhase, type CameraStatus } from '../types.ts';

/** Camera setup needs the device, not an animated arena behind an opaque menu. */
export function cameraPreflightIdle(state: {
  phase: GamePhase;
  cameraStatus: CameraStatus;
  tutorialOpen: boolean;
  studioOpen: boolean;
  onlineRoomOpen?: boolean;
  recoveringCamera?: boolean;
  xrPresenting: boolean;
}): boolean {
  return (state.phase === GamePhase.TITLE || (state.phase === GamePhase.PAUSED && state.recoveringCamera === true)) &&
    (state.cameraStatus === 'loading' || state.cameraStatus === 'active') &&
    !state.tutorialOpen && (!state.studioOpen || state.onlineRoomOpen === true) && !state.xrPresenting;
}

// Only recognize explicit software implementations. An absent or masked
// renderer name is not evidence of slow hardware; retain GPU-first there.
export function prefersCpuHandTracking(rendererName: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software rasterizer|basic render driver/i.test(rendererName);
}
