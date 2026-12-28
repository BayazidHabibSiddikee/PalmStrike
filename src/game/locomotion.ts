import * as THREE from 'three';
import { LOCOMOTION_DATA } from './locomotionData.ts';
import { DIRECTIONAL_DATA } from './directionalData.ts';
import type { Footwork } from './footwork.ts';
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
  private readonly side = new THREE.Quaternion();
  private readonly kneeEuler = new THREE.Euler(0,0,0,'YXZ');
  public sample(bone: number, timeSec: number, speed: number, out: THREE.Quaternion, footwork?:Readonly<Footwork>): boolean {
    if (!Number.isInteger(bone) || bone < 0 || bone >= MOTION_LEGS.length || !Number.isFinite(timeSec)) return false;
    const phase = normalizedMotionPhase(timeSec);
    // Explicit walk state sometimes has speed=0 on an opponent. Use a
    // conservative walk in that case, never infer running from missing data.
    const normalized = motionSpeed(speed);
    if(footwork && (![footwork.forward,footwork.lateral,footwork.strength].every(Number.isFinite)||
      footwork.strength<=0||Math.hypot(footwork.forward,footwork.lateral)<.01))return false;
    const back = !!footwork && footwork.forward < 0;
    const jogMix = back ? 0 : Math.max(0,(normalized-.70)/.30)*.45;
    sampleClip(back?DIRECTIONAL_DATA.back:LOCOMOTION_DATA.walk,phase,bone,this.walk,this.scratch);
    if (jogMix > 0) {
      sampleClip(LOCOMOTION_DATA.jog,phase,bone,this.jog,this.scratch);
      this.walk.slerp(this.jog,jogMix);
    }
    if(footwork){
      const sideMix=Math.abs(footwork.lateral)/(Math.abs(footwork.forward)+Math.abs(footwork.lateral));
      if(sideMix>0){
        sampleClip(footwork.lateral>0?DIRECTIONAL_DATA.left:DIRECTIONAL_DATA.right,phase,bone,this.side,this.scratch);
        this.walk.slerp(this.side,sideMix);
      }
      // The new source includes a small negative knee extension in
      // sideways clips. Prevent visible reverse knee bending at the rig.
      if(bone%3===1){
        this.kneeEuler.setFromQuaternion(this.walk,'YXZ');
        this.kneeEuler.x=Math.max(.025,this.kneeEuler.x);
        this.walk.setFromEuler(this.kneeEuler);
      }
    }
    out.copy(this.walk);
    return true;
  }
}
