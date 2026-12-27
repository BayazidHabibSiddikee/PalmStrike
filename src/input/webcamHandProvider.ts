import type { GestureEngine } from '../gestureEngine.ts';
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

  /** Discard camera input when the stream stops or changes. */
  public reset(): void {
    this.guardHeld = false;
    this.strongGuardHeld = false;
    this.guardClearAt = 0;
    this.queuedActions = [];
  }

  public pushGestureEdge(move: MoveType, isEdge: boolean): void {
    if (!this.enabled) return;
    const now = performance.now();
    if (now > this.guardClearAt) this.guardHeld = this.strongGuardHeld = false;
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
      this.guardHeld = this.strongGuardHeld = false;
      const snap = this.gesture.getSnapshot();
      const hand = move === MoveType.LEFT_PUNCH ? 'left' : move === MoveType.RIGHT_PUNCH ? 'right' : undefined;
      const intensity =
        move === MoveType.LEFT_PUNCH
          ? snap.leftPower
          : move === MoveType.RIGHT_PUNCH
            ? snap.rightPower
            : 1;
      this.queuedActions.push({
        action: move,
        pressed: true,
        hand,
        strikePath: hand ? snap.trackedHands[hand]?.intent?.path : undefined,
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
    if (!enabled) this.reset();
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

  public poll(_dt: number, nowMs: number): NormalizedInputFrame | null {
    if (!this.enabled) return null;
    const snap = this.gesture.getSnapshot();
    const age = nowMs - snap.timestamp;
    // A stopped or frozen camera cannot hold guard or deliver queued actions.
    if (this.gesture.getStatus() !== 'active' || snap.handsDetected === 0 || !Number.isFinite(age) || age < 0 || age > 300) {
      this.reset();
      return null;
    }
    if (nowMs > this.guardClearAt) {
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

    const actions = this.queuedActions.splice(0).filter(event =>
      nowMs >= event.timestamp && nowMs - event.timestamp <= 300);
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
      trackedHands: snap.trackedHands,
    };
  }

  public dispose(): void {
    this.reset();
  }
}

