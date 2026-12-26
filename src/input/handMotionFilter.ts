import type { AnatomicalHandSide, VrmHandTarget } from './handMapping.ts';

type Point = VrmHandTarget;
export interface HandMotionSample {
  position: Point;
  velocity: Point;
}

interface History extends HandMotionSample {
  raw: Point;
  time: number;
  missing: boolean;
}

const zero = (): Point => ({ x: 0, y: 0, z: 0 });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Filters visual hand positions independently of the strike detector. */
export class HandMotionFilter {
  private readonly hands = new Map<AnatomicalHandSide, History>();

  reset(): void {
    this.hands.clear();
  }

  miss(side: AnatomicalHandSide, time: number): void {
    const hand = this.hands.get(side);
    if (!hand) return;
    if (time < hand.time) {
      this.hands.delete(side);
      return;
    }
    hand.missing = true;
    hand.velocity = zero();
  }

  update(side: AnatomicalHandSide, raw: Point, time: number, trusted = true): HandMotionSample | null {
    if (![raw.x, raw.y, raw.z, time].every(Number.isFinite)) {
      this.miss(side, time);
      return null;
    }
    const old = this.hands.get(side);
    const elapsed = old ? (time - old.time) / 1000 : 0;
    if (!old || elapsed < 0) {
      const initial = { position: { ...raw }, velocity: zero(), raw: { ...raw }, time, missing: !trusted };
      this.hands.set(side, initial);
      return { position: { ...initial.position }, velocity: zero() };
    }
    if (elapsed === 0) return { position: { ...old.position }, velocity: zero() };

    // A gap cannot establish a strike velocity. Reacquisition uses a bounded
    // visual step even when the hand reappears far from its previous position.
    const continuous = trusted && !old.missing && elapsed <= 0.18;
    const dt = continuous ? elapsed : Math.min(elapsed, 0.045);
    const velocity = zero();
    if (continuous) {
      const speed = distance(raw, old.raw) / dt;
      const scale = speed > 4 ? 4 / speed : 1;
      const blend = 1 - Math.exp(-20 * dt);
      for (const axis of ['x', 'y', 'z'] as const) {
        const measured = (raw[axis] - old.raw[axis]) / dt * scale;
        velocity[axis] = old.velocity[axis] + (measured - old.velocity[axis]) * blend;
      }
    }
    const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
    const blend = 1 - Math.exp(-(16 + Math.min(1, speed / 2) * 18) * dt);
    const delta = distance(raw, old.position);
    const step = delta > 0 ? Math.min(blend, (5 * dt) / delta) : 0;
    const position = {
      x: old.position.x + (raw.x - old.position.x) * step,
      y: old.position.y + (raw.y - old.position.y) * step,
      z: old.position.z + (raw.z - old.position.z) * step,
    };
    this.hands.set(side, { position, velocity, raw: { ...raw }, time, missing: !trusted });
    return { position: { ...position }, velocity: { ...velocity } };
  }
}
