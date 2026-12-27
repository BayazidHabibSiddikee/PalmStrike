import { MoveType } from '../types.ts';
import type { InputProvider, InputProviderInfo, NormalizedActionEvent, NormalizedInputFrame } from './types.ts';

const KEYBOARD_ACTIONS: Readonly<Record<string, MoveType>> = {
  KeyJ: MoveType.LEFT_PUNCH,
  KeyK: MoveType.RIGHT_PUNCH,
  KeyH: MoveType.HEAVY_STRIKE,
  KeyV: MoveType.KICK,
  KeyU: MoveType.SPECIAL,
  KeyQ: MoveType.DODGE_LEFT,
  KeyE: MoveType.DODGE_RIGHT,
};

/**
 * 2. Keyboard & Touch Pad Adapter
 */
export class KeyboardTouchProvider implements InputProvider {
  public readonly id = 'keyboard_touch';
  public readonly label = 'Keyboard & Touch';
  public readonly kind = 'keyboard_touch' as const;
  private enabled = true;
  private heldKeys = new Set<string>();
  private queuedActions: NormalizedActionEvent[] = [];
  private touchBlock = false;
  private touchGuard = false;
  private allowArrows = true;

  public setAllowArrows(allow: boolean): void {
    this.allowArrows = allow;
  }

  public setKeyState(code: string, down: boolean): void {
    if (!this.enabled) return;
    const action = KEYBOARD_ACTIONS[code];
    const movement = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyL', 'KeyG'].includes(code);
    if (!action && !movement) return;
    if (down && !this.heldKeys.has(code) && action) this.pushAction(action, true);
    if (down) this.heldKeys.add(code);
    else this.heldKeys.delete(code);
  }

  public handlesKey(code: string): boolean {
    return code in KEYBOARD_ACTIONS || ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyL', 'KeyG'].includes(code);
  }

  public clearKeys(): void {
    this.heldKeys.clear();
    this.queuedActions = [];
    this.touchBlock = false;
    this.touchGuard = false;
  }

  public isKeyHeld(code: string): boolean {
    return this.heldKeys.has(code);
  }

  public pushAction(move: MoveType, pressed: boolean, intensity = 1): void {
    if (!this.enabled) return;
    if (move === MoveType.BLOCK) this.touchBlock = pressed;
    if (move === MoveType.STRONG_GUARD) this.touchGuard = pressed;
    this.queuedActions.push({
      action: move,
      pressed,
      intensity,
      sourceId: this.id,
      sourceKind: this.kind,
      timestamp: performance.now(),
    });
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clearKeys();
  }

  public getInfo(): InputProviderInfo {
    return {
      id: this.id,
      label: this.label,
      kind: this.kind,
      enabled: this.enabled,
      connected: true,
      statusText: 'Always Ready',
    };
  }

  public poll(_dt: number, nowMs: number): NormalizedInputFrame | null {
    if (!this.enabled) return null;
    let moveZ = 0;
    let moveX = 0;
    if (this.heldKeys.has('KeyW') || (this.allowArrows && this.heldKeys.has('ArrowUp'))) moveZ += 1;
    if (this.heldKeys.has('KeyS') || (this.allowArrows && this.heldKeys.has('ArrowDown'))) moveZ -= 1;
    if (this.heldKeys.has('KeyA') || (this.allowArrows && this.heldKeys.has('ArrowLeft'))) moveX -= 1;
    if (this.heldKeys.has('KeyD') || (this.allowArrows && this.heldKeys.has('ArrowRight'))) moveX += 1;

    const actions = this.queuedActions.splice(0, this.queuedActions.length);
    return {
      timestamp: nowMs,
      moveX,
      moveZ,
      aimYaw: 0,
      leftIntensity: 0,
      rightIntensity: 0,
      guardHeld: this.touchBlock || this.heldKeys.has('KeyL'),
      strongGuardHeld: this.touchGuard || this.heldKeys.has('KeyG'),
      actions,
    };
  }

  public dispose(): void {
    this.clearKeys();
    this.queuedActions = [];
  }
}

