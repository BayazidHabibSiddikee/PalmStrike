import type { HandPose } from '../types.ts';
import type { AnatomicalHandSide } from './handMapping.ts';

export interface KickGestureSample {
  side: AnatomicalHandSide;
  x: number;
  y: number;
  timestamp: number;
  pose: HandPose;
  confidence: number;
  valid: boolean;
}

interface HandState {
  lastAt: number;
  candidateAt: number;
  candidateX: number;
  candidateY: number;
  armedAt: number;
  anchorX: number;
  anchorY: number;
  armed: boolean;
  latched: boolean;
}

const emptyState = (): HandState => ({
  lastAt: -Infinity,
  candidateAt: -Infinity,
  candidateX: 0,
  candidateY: 0,
  armedAt: -Infinity,
  anchorX: 0,
  anchorY: 0,
  armed: false,
  latched: false,
});

/**
 * A held two-finger pose anywhere in view also fires once after 350 ms.
 * The alternate kick is commanded by a hand: hold two fingers extended below y=0.58 for
 * 120 ms, then close to a fist and sweep upward at least 0.16 normalized y
 * (0.18 total distance) within 360 ms, at 1.15 normalized units/second or
 * faster and with no more than 0.12 horizontal drift. Camera y grows downward.
 * Tracking confidence must be >=0.72. The command fires once, then requires
 * returning to the two-finger preparation pose; kicks have a 750 ms cooldown.
 */
export class KickGestureDetector {
  private readonly states = new Map<AnatomicalHandSide, HandState>([
    ['left', emptyState()], ['right', emptyState()],
  ]);
  private readonly holds = new Map<AnatomicalHandSide, { start: number; last: number; fired: boolean }>();
  private lastKickAt = -Infinity;
  private readonly cooldownMs: number;

  constructor(cooldownMs = 750) {
    this.cooldownMs = Number.isFinite(cooldownMs) ? Math.max(0, cooldownMs) : 750;
  }

  reset(side?: AnatomicalHandSide): void {
    if (side) this.holds.delete(side); else this.holds.clear();
    if (side) this.states.set(side, emptyState());
    else {
      this.states.set('left', emptyState());
      this.states.set('right', emptyState());
      this.lastKickAt = -Infinity;
    }
  }

  isReady(side?: AnatomicalHandSide): boolean {
    if (side) return this.states.get(side)?.armed === true;
    return [...this.states.values()].some(state => state.armed);
  }

  update(sample: KickGestureSample): boolean {
    const state = this.states.get(sample.side)!;
    const hold = this.holds.get(sample.side);
    if (!sample.valid || !Number.isFinite(sample.timestamp) || !Number.isFinite(sample.confidence) ||
        !Number.isFinite(sample.x) || !Number.isFinite(sample.y) || sample.confidence < 0.55) {
      // Brief uncertain frames must not reset a confirmed two-finger hold.
      if (hold && sample.timestamp - hold.last > 500 && !hold.fired) this.holds.delete(sample.side);
    } else if (sample.pose !== 'two_fingers') {
      this.holds.delete(sample.side);
    } else if (hold?.fired) {
      return false;
    } else if (!hold || sample.timestamp <= hold.last || sample.timestamp - hold.last > 500) {
      this.holds.set(sample.side, { start: sample.timestamp, last: sample.timestamp, fired: false });
    } else {
      hold.last = sample.timestamp;
      if (sample.timestamp - hold.start >= 350 && sample.timestamp - this.lastKickAt >= this.cooldownMs) {
        hold.fired = true;
        this.states.set(sample.side, emptyState());
        this.lastKickAt = sample.timestamp;
        return true;
      }
    }
    if (!sample.valid || sample.confidence < 0.72 ||
        ![sample.x, sample.y, sample.timestamp, sample.confidence].every(Number.isFinite)) {
      this.states.set(sample.side, emptyState());
      return false;
    }
    if (sample.timestamp <= state.lastAt || sample.timestamp - state.lastAt > 120) {
      this.states.set(sample.side, emptyState());
      return this.beginPreparation(sample, this.states.get(sample.side)!);
    }
    state.lastAt = sample.timestamp;

    if (state.latched) {
      if (sample.pose === 'two_fingers' && sample.y >= 0.58) {
        state.latched = false;
        state.candidateAt = sample.timestamp;
        state.candidateX = sample.x;
        state.candidateY = sample.y;
      }
      return false;
    }

    if (!state.armed) {
      if (sample.pose !== 'two_fingers' || sample.y < 0.58) {
        state.candidateAt = -Infinity;
        return false;
      }
      if (!Number.isFinite(state.candidateAt)) {
        state.candidateAt = sample.timestamp;
        state.candidateX = sample.x;
        state.candidateY = sample.y;
        return false;
      }
      if (Math.hypot(sample.x - state.candidateX, sample.y - state.candidateY) > 0.07) {
        state.candidateAt = sample.timestamp;
        state.candidateX = sample.x;
        state.candidateY = sample.y;
        return false;
      }
      if (sample.timestamp - state.candidateAt >= 120) {
        state.armed = true;
        state.armedAt = sample.timestamp;
        state.anchorX = sample.x;
        state.anchorY = sample.y;
      }
      return false;
    }

    const elapsedMs = sample.timestamp - state.armedAt;
    if (elapsedMs > 360) {
      this.states.set(sample.side, emptyState());
      return this.beginPreparation(sample, this.states.get(sample.side)!);
    }
    if (sample.pose !== 'fist') {
      if (sample.pose !== 'two_fingers') this.states.set(sample.side, emptyState());
      return false;
    }

    const dx = sample.x - state.anchorX;
    const upward = state.anchorY - sample.y;
    const distance = Math.hypot(dx, upward);
    const speed = elapsedMs > 0 ? distance / (elapsedMs / 1000) : 0;
    if (upward < 0.16 || distance < 0.18 || Math.abs(dx) > 0.12 || speed < 1.15) return false;

    state.armed = false;
    state.latched = true;
    if (sample.timestamp - this.lastKickAt < this.cooldownMs) return false;
    this.lastKickAt = sample.timestamp;
    return true;
  }

  private beginPreparation(sample: KickGestureSample, state: HandState): false {
    state.lastAt = sample.timestamp;
    if (sample.pose === 'two_fingers' && sample.y >= 0.58) {
      state.candidateAt = sample.timestamp;
      state.candidateX = sample.x;
      state.candidateY = sample.y;
    }
    return false;
  }
}
