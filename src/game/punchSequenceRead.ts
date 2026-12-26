import { MoveType } from '../types.ts';

type Punch = MoveType.LEFT_PUNCH | MoveType.RIGHT_PUNCH;

/** Recognize repeated short punch sequences using only observed actions. */
export class PunchSequenceRead {
  private readonly history: Punch[] = [];
  private matches = 0;
  private age = 0;

  reset(): void {
    this.history.length = 0;
    this.matches = 0;
    this.age = 0;
  }

  advance(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.age += dt;
    if (this.age > 2.5) this.reset();
  }

  record(move: MoveType): void {
    if (move !== MoveType.LEFT_PUNCH && move !== MoveType.RIGHT_PUNCH) {
      this.reset();
      return;
    }
    const length = this.history.length;
    let prediction: Punch | undefined;
    // Require two matching repetitions before predicting the next side.
    for (let period = 2; period <= 4 && period * 2 <= length; period++) {
      let repeated = true;
      for (let i = 0; i < period; i++) {
        if (this.history[length - 1 - i] !== this.history[length - 1 - i - period]) {
          repeated = false;
          break;
        }
      }
      if (repeated) {
        prediction = this.history[length - period];
        break;
      }
    }
    this.matches = prediction === undefined ? 0 : prediction === move ? Math.min(3, this.matches + 1) : 0;
    this.history.push(move);
    if (this.history.length > 12) this.history.shift();
    this.age = 0;
  }

  isPredictable(): boolean {
    return this.matches >= 2;
  }
}
