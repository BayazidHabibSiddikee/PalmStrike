import * as THREE from 'three';
import { LOCOMOTION_DATA } from './locomotionData.ts';
import type { FighterAnimState } from '../fighterRig.ts';

// The source clips were converted from the actual mannequin inverse bind
// matrices. No root, pelvis, upper body or translation track is applied.
export const MOTION_LEGS = [
  'leftUpperLeg','leftLowerLeg','leftFoot',
  'rightUpperLeg','rightLowerLeg','rightFoot',
] as const;
type Clip = typeof LOCOMOTION_DATA.walk;
const TAU_SECONDS = 1.1; // presentation only; game controls the actual movement
const FRAME_STRIDE = MOTION_LEGS.length * 4;
export const LICENSED_MOTION_BETA =
  (import.meta as ImportMeta & { env?: Record<string,string> }).env?.VITE_LICENSED_MOTION_BETA === '1';

export function allowsLegMotion(state: FighterAnimState): boolean {
  return state === 'walk';
}

export function motionSpeed(speed: number): number {
  return Number.isFinite(speed) ? Math.max(0,Math.min(1,speed)) : 0;
}

export function normalizedMotionPhase(timeSeconds: number): number {
  const cycles = Number.isFinite(timeSeconds) ? timeSeconds / TAU_SECONDS : 0;
  return cycles - Math.floor(cycles);
}

function sampleClip(
  clip: Clip, phase: number, bone: number,
  out: THREE.Quaternion, scratch: THREE.Quaternion,
): THREE.Quaternion {
  const frame = phase * clip.frames;
  const lo = Math.floor(frame) % clip.frames, hi = (lo + 1) % clip.frames;
  out.fromArray(clip.quaternions,lo*FRAME_STRIDE+bone*4).normalize();
  scratch.fromArray(clip.quaternions,hi*FRAME_STRIDE+bone*4).normalize();
  return out.slerp(scratch,frame-Math.floor(frame));
}

/** No per-frame allocations. At max input, blend a portion of the jog
 * sample with walk; both use the same normalized phase, avoiding a phase
 * jump when movement strength changes. All other states keep authored poses. */
export class LicensedLegMotion {
  private readonly walk = new THREE.Quaternion();
  private readonly jog = new THREE.Quaternion();
  private readonly scratch = new THREE.Quaternion();
  public sample(bone: number, timeSec: number, speed: number, out: THREE.Quaternion): boolean {
    if (!Number.isInteger(bone) || bone < 0 || bone >= MOTION_LEGS.length || !Number.isFinite(timeSec)) return false;
    const phase = normalizedMotionPhase(timeSec);
    // Explicit walk state sometimes has speed=0 on an opponent. Use a
    // conservative walk in that case, never infer running from missing data.
    const normalized = motionSpeed(speed);
    const jogMix = Math.max(0,(normalized-.70)/.30)*.45;
    sampleClip(LOCOMOTION_DATA.walk,phase,bone,this.walk,this.scratch);
    if (jogMix > 0) {
      sampleClip(LOCOMOTION_DATA.jog,phase,bone,this.jog,this.scratch);
      this.walk.slerp(this.jog,jogMix);
    }
    out.copy(this.walk);
    return true;
  }
}
