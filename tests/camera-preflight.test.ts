import { expect, test } from 'bun:test';
import { cameraPreflightIdle, prefersCpuHandTracking } from '../src/game/cameraPreflight.ts';
import { GamePhase } from '../src/types.ts';

const base = {phase: GamePhase.TITLE, cameraStatus: 'active' as const, tutorialOpen:false, studioOpen:false, xrPresenting:false};
test('title camera startup and active hand preflight avoid background 3D work', () => {
  expect(cameraPreflightIdle(base)).toBe(true);
  expect(cameraPreflightIdle({...base,cameraStatus:'loading'})).toBe(true);
  for (const cameraStatus of ['off','denied','unavailable','error'] as const)
    expect(cameraPreflightIdle({...base,cameraStatus})).toBe(false);
});
test('combat, replay, studio, tutorial and XR retain live rendering', () => {
  for (const phase of Object.values(GamePhase)) {
    if (phase !== GamePhase.TITLE) expect(cameraPreflightIdle({...base,phase})).toBe(false);
  }
  expect(cameraPreflightIdle({...base,tutorialOpen:true})).toBe(false);
  expect(cameraPreflightIdle({...base,studioOpen:true})).toBe(false);
  expect(cameraPreflightIdle({...base,xrPresenting:true})).toBe(false);
});

test('explicit software rendering gets CPU-first; actual or masked GPUs retain GPU-first', () => {
  for (const renderer of ['ANGLE (Google, Vulkan SwiftShader Device)', 'llvmpipe (LLVM 18)', 'Microsoft Basic Render Driver'])
    expect(prefersCpuHandTracking(renderer)).toBe(true);
  for (const renderer of ['Adreno 610', 'Mali-G52', 'ANGLE', '', 'Apple GPU'])
    expect(prefersCpuHandTracking(renderer)).toBe(false);
});

test('online room overlay is not a live character studio; camera recovery gets the preflight budget',()=>{
 expect(cameraPreflightIdle({...base,studioOpen:true,onlineRoomOpen:true})).toBe(true);
 expect(cameraPreflightIdle({...base,studioOpen:true,onlineRoomOpen:false})).toBe(false);
 expect(cameraPreflightIdle({...base,phase:GamePhase.PAUSED,recoveringCamera:true})).toBe(true);
 expect(cameraPreflightIdle({...base,phase:GamePhase.PAUSED,recoveringCamera:false})).toBe(false);
 expect(cameraPreflightIdle({...base,phase:GamePhase.PAUSED,recoveringCamera:true,xrPresenting:true})).toBe(false);
});
