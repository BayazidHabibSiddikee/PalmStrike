import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { HandReading } from './handWorkerProtocol.ts';

export type HandSide = 'Left' | 'Right';
const SIDES = ['Left', 'Right'] as const;
const MEMORY_MS = 400;
export const MAX_CONTINUOUS_HAND_FRAME_MS = 400;
const PALM_INDICES = [0, 5, 9, 13, 17] as const;

export interface PalmCenter { x: number; y: number; z: number; scale: number }
interface Candidate { lm: NormalizedLandmark[]; palm: PalmCenter; preferred?: HandSide; score: number }
interface Track { palm: PalmCenter; at: number; vx: number; vy: number; frame: number }
export interface AssignedHand extends Candidate {
  side: HandSide;
  // False on a newly seen, reacquired or spatially ambiguous hand. The
  // observation still counts as visible, but must never inherit strike speed.
  continuous: boolean;
}

function validLandmarks(lm: NormalizedLandmark[]): boolean {
  return Array.isArray(lm) && lm.length === 21 && lm.every(p =>
    Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
}

/** A rigid-ish palm average is less noisy than a single MCP or fingertip. */
export function palmCenter(lm: NormalizedLandmark[]): PalmCenter {
  let x = 0, y = 0, z = 0;
  for (const i of PALM_INDICES) { x += 1 - lm[i].x; y += lm[i].y; z += lm[i].z; }
  const distance = (a: number, b: number) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
  // Both dimensions reduce size changes from rotating a hand in its plane.
  const scale = Math.max(0.03, Math.hypot(distance(0, 9), distance(5, 17)) / Math.SQRT2);
  return { x: x / 5, y: y / 5, z: z / 5, scale };
}

/**
 * Maintain anatomical slots using short-lived spatial continuity. Detector
 * handedness is useful evidence, not an ID: it can flip during crosses,
 * occlusion and wrist turns. Preserve the game's front-camera mirroring.
 * Never return a remembered but currently invisible hand.
 */
export class HandIdentityTracker {
  private tracks = new Map<HandSide, Track>();
  private frame = 0;

  reset(): void { this.tracks.clear(); this.frame = 0; }

  update(result: HandReading, now: number): AssignedHand[] {
    const frame = ++this.frame;
    for (const side of SIDES) {
      const track = this.tracks.get(side);
      if (track && (now <= track.at || now - track.at > MEMORY_MS)) this.tracks.delete(side);
    }
    const candidates: Candidate[] = (result.landmarks ?? []).slice(0, 2).flatMap((lm, index) => {
      if (!validLandmarks(lm)) return [];
      const cat = result.handedness?.[index]?.[0];
      const preferred = cat?.categoryName === 'Left' ? 'Right'
        : cat?.categoryName === 'Right' ? 'Left' : undefined;
      const score = Number.isFinite(cat?.score) ? Math.min(1, Math.max(0, cat!.score)) : 0.5;
      return [{ lm, palm: palmCenter(lm), preferred, score }];
    });
    if (candidates.length === 0) return [];

    const distanceTo = (candidate: Candidate, side: HandSide) => {
      const track = this.tracks.get(side);
      if (!track) return undefined;
      const dt = Math.min(0.12, (now - track.at) / 1000);
      return Math.hypot(candidate.palm.x - track.palm.x - track.vx * dt,
        candidate.palm.y - track.palm.y - track.vy * dt);
    };
    const cost = (candidate: Candidate, side: HandSide) => {
      const track = this.tracks.get(side);
      const labelMismatch = candidate.preferred !== undefined && candidate.preferred !== side;
      const distance = distanceTo(candidate, side);
      if (track && distance !== undefined) {
        // Spatial continuity outweighs a momentary label flip. Size is only
        // weak evidence, since a hand can move toward the camera.
        return distance + Math.min(0.04, Math.abs(track.palm.scale - candidate.palm.scale) * 0.25)
          + (labelMismatch ? 0.025 + candidate.score * 0.055 : 0);
      }
      // With no prior slot, prefer confident detector labels and use mirrored
      // frame position as a deterministic tie-break for missing/equal labels.
      const frameMismatch = side === 'Left' ? candidate.palm.x : 1 - candidate.palm.x;
      return 0.16 + frameMismatch * 0.03 + (labelMismatch ? 0.05 + candidate.score * 0.13 : 0);
    };
    const forward = cost(candidates[0], 'Left') +
      (candidates[1] ? cost(candidates[1], 'Right') : 0);
    const reverse = cost(candidates[0], 'Right') +
      (candidates[1] ? cost(candidates[1], 'Left') : 0);
    const order = forward <= reverse ? SIDES : ['Right', 'Left'] as const;
    const ambiguous = Math.abs(forward - reverse) < 0.035 &&
      (candidates.length === 1
        ? this.tracks.size === 2
        : Math.hypot(candidates[0].palm.x - candidates[1].palm.x,
          candidates[0].palm.y - candidates[1].palm.y) < 0.16);

    return candidates.map((candidate, i) => {
      const side = order[i];
      const prior = this.tracks.get(side);
      const distance = distanceTo(candidate, side);
      const age = prior ? now - prior.at : Infinity;
      // A fast legitimate jab can travel farther than .23 of the frame.
      // Relax only with an unambiguous, matching detector label, consecutive
      // visible frames, and no competing duplicate label; never on reacquire.
      const corroborated = candidate.preferred === side && candidate.score >= .8 &&
        candidates.filter(h=>h.preferred===side).length===1 && !ambiguous;
      const maxDistance = corroborated ? .40 : .23;
      const continuous = !!prior && prior.frame === frame - 1 &&
        age <= MAX_CONTINUOUS_HAND_FRAME_MS && distance !== undefined && distance < maxDistance && !ambiguous;
      const dt = Math.max(0.025, age / 1000);
      const clamp = (v: number) => Math.max(-2.5, Math.min(2.5, v));
      const vx = continuous && prior ? clamp((candidate.palm.x - prior.palm.x) / dt) : 0;
      const vy = continuous && prior ? clamp((candidate.palm.y - prior.palm.y) / dt) : 0;
      // Do not update the velocity from an ambiguous crossing; keep bounded
      // prediction through short overlaps rather than teaching it a label jump.
      this.tracks.set(side, {
        palm: candidate.palm, at: now, frame,
        vx: continuous ? vx : ambiguous && prior ? prior.vx : 0,
        vy: continuous ? vy : ambiguous && prior ? prior.vy : 0,
      });
      return { ...candidate, side, continuous };
    });
  }
}
