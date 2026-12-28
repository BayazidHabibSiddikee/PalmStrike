import { MoveType, GamePhase, type MatchMode } from '../types.ts';
import type { AggregatedInputState } from './inputHub.ts';

const keys = {
  KeyW:'forward', ArrowUp:'forward', KeyS:'back', ArrowDown:'back',
  KeyA:'left', ArrowLeft:'left', KeyD:'right', ArrowRight:'right',
  KeyJ:'jab', KeyK:'cross', KeyL:'heavy', KeyU:'block', KeyI:'guard', KeyO:'special',
} as const;
export type PracticeControl = typeof keys[keyof typeof keys];
const attacks: Partial<Record<PracticeControl, MoveType>> = {
  jab:MoveType.LEFT_PUNCH, cross:MoveType.RIGHT_PUNCH, heavy:MoveType.HEAVY_STRIKE, special:MoveType.SPECIAL,
};
export function practiceKey(code: string): PracticeControl | undefined {
  return Object.hasOwn(keys,code) ? keys[code as keyof typeof keys] : undefined;
}
export function practiceActive(selected: boolean, phase: GamePhase, mode: MatchMode, blocked: boolean): boolean {
  return selected && phase === GamePhase.TRAINING && mode === 'solo' && !blocked;
}

/** Deliberately not registered with the shared input hub or any network adapter. */
export class LocalPracticeInput {
  private held = new Map<string,PracticeControl>();
  private edges: MoveType[] = [];
  press(owner: string, action: PracticeControl): void {
    if (this.held.has(owner) || this.held.size >= 24) return;
    this.held.set(owner,action);
    const move = attacks[action];
    if (move && this.edges.length < 8) this.edges.push(move);
  }
  release(owner: string): void { this.held.delete(owner); }
  clear(): void { this.held.clear(); this.edges.length=0; }
  poll(now: number, active: boolean): AggregatedInputState {
    if (!active) this.clear();
    const held = new Set(this.held.values());
    let moveX = Number(held.has('right'))-Number(held.has('left'));
    let moveZ = Number(held.has('forward'))-Number(held.has('back'));
    const mag=Math.hypot(moveX,moveZ);
    if(mag>1){ moveX/=mag; moveZ/=mag; }
    return {
      moveX, moveZ, aimYaw:0, guardHeld:held.has('block'), strongGuardHeld:held.has('guard'),
      leftIntensity:1, rightIntensity:1, activeSources:[],
      actions:this.edges.splice(0).map(action=>({
        action, pressed:true, intensity:1, sourceId:'local-practice', sourceKind:'keyboard_touch', timestamp:now,
      })),
    };
  }
}
