import type { MoveType } from '../types.ts';

/** Render-only interpolation of server snapshots using local receipt times. */
export interface RemotePose {
  id: string;
  x: number;
  z: number;
  yaw: number;
  ko: boolean;
  move: MoveType;
  moveProgress: number;
  blocking: boolean;
  strongGuard: boolean;
  hitstun: boolean;
}

export interface RemoteMotionSample {
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  move: MoveType;
  moveProgress: number;
  blocking: boolean;
  strongGuard: boolean;
  hitstun: boolean;
  ko: boolean;
}

interface TimedPose extends RemotePose { time: number }

export function interpolateAngle(from: number, to: number, t: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * t;
}

export class RemoteMotionBuffer {
  private readonly tracks = new Map<string, TimedPose[]>();
  private lastSnapshot: readonly RemotePose[] | null = null;

  clear(): void {
    this.tracks.clear();
    this.lastSnapshot = null;
  }

  push(fighters: readonly RemotePose[], time: number, selfId: string): void {
    if (!Number.isFinite(time) || fighters === this.lastSnapshot) return;
    this.lastSnapshot = fighters;
    const present = new Set<string>();
    for (const fighter of fighters) {
      if (fighter.id === selfId || ![fighter.x, fighter.z, fighter.yaw].every(Number.isFinite)) continue;
      present.add(fighter.id);
      let track = this.tracks.get(fighter.id);
      const last = track?.[track.length - 1];
      // Never interpolate across a respawn, a teleport, or a long connection gap.
      if (!track || !last || time < last.time || time - last.time > 250 ||
          fighter.ko !== last.ko || Math.hypot(fighter.x - last.x, fighter.z - last.z) > 3) {
        track = [];
        this.tracks.set(fighter.id, track);
      }
      const pose = { id: fighter.id, x: fighter.x, z: fighter.z, yaw: fighter.yaw, ko: fighter.ko,
        move: fighter.move, moveProgress: fighter.moveProgress, blocking: fighter.blocking,
        strongGuard: fighter.strongGuard, hitstun: fighter.hitstun, time };
      if (track.length && track[track.length - 1].time === time) track[track.length - 1] = pose;
      else track.push(pose);
      if (track.length > 8) track.shift();
    }
    for (const id of this.tracks.keys()) if (!present.has(id)) this.tracks.delete(id);
  }

  sample(id: string, now: number, out: RemoteMotionSample): boolean {
    const track = this.tracks.get(id);
    if (!track?.length || !Number.isFinite(now)) return false;
    const target = now - 75;
    let a = track[0], b = a;
    if (target >= a.time) {
      for (let i = 1; i < track.length; i++) {
        b = track[i];
        if (target <= b.time) break;
        a = b;
      }
    }
    const span = b.time - a.time;
    const t = span > 0 ? Math.max(0, Math.min(1, (target - a.time) / span)) : 0;
    out.x = a.x + (b.x - a.x) * t;
    out.z = a.z + (b.z - a.z) * t;
    out.yaw = interpolateAngle(a.yaw, b.yaw, t);
    out.vx = span > 0 ? (b.x - a.x) * 1000 / span : 0;
    out.vz = span > 0 ? (b.z - a.z) * 1000 / span : 0;
    // Discrete animation states switch on the same delayed timeline as position.
    const state = t >= 1 ? b : a;
    out.move = state.move;
    const sameAction = a.move === b.move && b.moveProgress >= a.moveProgress;
    out.moveProgress = sameAction ? a.moveProgress + (b.moveProgress - a.moveProgress) * t : state.moveProgress;
    out.blocking = state.blocking;
    out.strongGuard = state.strongGuard;
    out.hitstun = state.hitstun;
    out.ko = state.ko;
    return true;
  }
}
