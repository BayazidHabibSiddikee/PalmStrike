import type { GestureEngine } from '../gestureEngine.ts';
import { CAMERA_FRAME_MAX_AGE_MS } from './cameraCapture.ts';
import { MoveType } from '../types.ts';
import type { InputProvider, InputProviderInfo, NormalizedActionEvent, NormalizedInputFrame } from './types.ts';

/**
 * 1. Webcam Hand-Tracking Adapter (MediaPipe implementation behind InputProvider)
 */
export class WebcamHandProvider implements InputProvider {
  public readonly id = 'webcam';
  public readonly label = 'Webcam Hand AI';
  public readonly kind = 'webcam' as const;
  private enabled = true;
  private queuedActions: NormalizedActionEvent[] = [];
  private guardHeld = false;
  private strongGuardHeld = false;
  private guardClearAt = 0;
  private readonly gesture: GestureEngine;

  constructor(gesture: GestureEngine) {
    this.gesture = gesture;
  }

  public pushGestureEdge(move: MoveType, isEdge: boolean): void {
    if (!this.enabled || this.gesture.getStatus() !== 'active') return;
    const now = performance.now();
    if (move === MoveType.BLOCK) {
      if (!this.guardHeld) {
        this.queuedActions.push({
          action: MoveType.BLOCK,
          pressed: true,
          intensity: 1,
          sourceId: this.id,
          sourceKind: this.kind,
          timestamp: now,
        });
      }
      this.guardHeld = true;
      this.strongGuardHeld = false;
      this.guardClearAt = now + 240;
      return;
    }
    if (move === MoveType.STRONG_GUARD) {
      if (!this.strongGuardHeld) {
        this.queuedActions.push({
          action: MoveType.STRONG_GUARD,
          pressed: true,
          intensity: 1,
          sourceId: this.id,
          sourceKind: this.kind,
          timestamp: now,
        });
      }
      this.strongGuardHeld = true;
      this.guardHeld = false;
      this.guardClearAt = now + 260;
      return;
    }
    if (isEdge && move !== MoveType.NONE) {
      // A recognized attack leaves the defensive pose immediately rather
      // than carrying the previous 240–260ms guard into the strike.
      this.guardHeld = false;
      this.strongGuardHeld = false;
      this.guardClearAt = 0;
      const snap = this.gesture.getSnapshot();
      const intensity =
        move === MoveType.LEFT_PUNCH
          ? snap.leftPower
          : move === MoveType.RIGHT_PUNCH
            ? snap.rightPower
            : 1;
      this.queuedActions.push({
        action: move,
        pressed: true,
        intensity: Math.max(0.5, intensity),
        sourceId: this.id,
        sourceKind: this.kind,
        timestamp: now,
      });
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  public getInfo(): InputProviderInfo {
    const st = this.gesture.getStatus();
    return {
      id: this.id,
      label: this.label,
      kind: this.kind,
      enabled: this.enabled,
      connected: st === 'active',
      statusText:
        st === 'active'
          ? `${this.gesture.getSnapshot().handsDetected} hands`
          : st === 'off'
            ? 'Standby'
            : st.toUpperCase(),
    };
  }

  public clear(): void {
    this.guardHeld = false;
    this.strongGuardHeld = false;
    this.guardClearAt = 0;
    this.queuedActions = [];
  }

  public poll(_dt: number, nowMs: number): NormalizedInputFrame | null {
    const snap = this.gesture.getSnapshot();
    if (!this.enabled || this.gesture.getStatus() !== 'active' ||
        !snap.handsDetected || nowMs - snap.timestamp > CAMERA_FRAME_MAX_AGE_MS) {
      this.clear();
      return null;
    }
    // A fresh non-guard pose releases guard immediately instead of leaving a
    // 240ms movement slowdown after the player separates their hands.
    if (nowMs > this.guardClearAt || (this.guardHeld && snap.move !== MoveType.BLOCK) ||
        (this.strongGuardHeld && snap.move !== MoveType.STRONG_GUARD)) {
      if (this.guardHeld) {
        this.guardHeld = false;
        this.queuedActions.push({
          action: MoveType.BLOCK,
          pressed: false,
          intensity: 0,
          sourceId: this.id,
          sourceKind: this.kind,
          timestamp: nowMs,
        });
      }
      if (this.strongGuardHeld) {
        this.strongGuardHeld = false;
        this.queuedActions.push({
          action: MoveType.STRONG_GUARD,
          pressed: false,
          intensity: 0,
          sourceId: this.id,
          sourceKind: this.kind,
          timestamp: nowMs,
        });
      }
    }

    const actions = this.queuedActions.splice(0, this.queuedActions.length)
      .filter(event => nowMs - event.timestamp <= CAMERA_FRAME_MAX_AGE_MS);
    return {
      timestamp: nowMs,
      moveX: snap.moveX,
      moveZ: snap.moveZ,
      aimYaw: 0,
      leftIntensity: snap.leftPower,
      rightIntensity: snap.rightPower,
      guardHeld: this.guardHeld,
      strongGuardHeld: this.strongGuardHeld,
      actions,
      rawPoses: { left: snap.leftPose, right: snap.rightPose },
    };
  }

  public dispose(): void {
    this.queuedActions = [];
  }
}

