import * as xb from 'xrblocks';
import { MoveType } from '../types.ts';
import {
  ExternalSensorPayload,
  InputProvider,
  InputProviderInfo,
  NormalizedActionEvent,
  NormalizedInputFrame,
} from './types.ts';

export { KeyboardTouchProvider } from './keyboardTouchProvider.ts';
export { WebcamHandProvider } from './webcamHandProvider.ts';

/**
 * 3. Phone Gyroscope & Accelerometer IMU Adapter (Android / iOS DeviceMotion + DeviceOrientation)
 */
export class PhoneGyroProvider implements InputProvider {
  public readonly id = 'gyroscope';
  public readonly label = 'Phone Gyro / IMU';
  public readonly kind = 'gyroscope' as const;
  private enabled = false;
  private active = false;
  private lastEventMs = 0;
  private moveX = 0;
  private moveZ = 0;
  private rollDeg = 0;
  private lastStrikeMs = 0;
  private queuedActions: NormalizedActionEvent[] = [];

  private onOrientationBound = (e: DeviceOrientationEvent) => {
    if (!this.enabled) return;
    this.active = true;
    this.lastEventMs = performance.now();
    const gamma = e.gamma ?? 0; // left/right tilt (-90..90)
    const beta = e.beta ?? 0; // front/back tilt (-180..180)
    this.rollDeg = gamma;
    this.moveX = Math.max(-1, Math.min(1, gamma / 32));
    this.moveZ = Math.max(-1, Math.min(1, (45 - beta) / 30));
  };

  private onMotionBound = (e: DeviceMotionEvent) => {
    if (!this.enabled) return;
    const acc = e.acceleration ?? e.accelerationIncludingGravity;
    if (!acc) return;
    this.active = true;
    const now = performance.now();
    this.lastEventMs = now;
    const mag = Math.hypot(acc.x ?? 0, acc.y ?? 0, acc.z ?? 0);
    if (mag > 16 && now - this.lastStrikeMs > 320) {
      this.lastStrikeMs = now;
      const move =
        mag > 26
          ? MoveType.HEAVY_STRIKE
          : this.rollDeg < -4
            ? MoveType.LEFT_PUNCH
            : MoveType.RIGHT_PUNCH;
      this.queuedActions.push({
        action: move,
        pressed: true,
        intensity: Math.min(1.5, mag / 20),
        sourceId: this.id,
        sourceKind: this.kind,
        timestamp: now,
      });
    }
  };

  public async requestEnable(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    try {
      const devMotion = DeviceMotionEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof devMotion?.requestPermission === 'function') {
        const res = await devMotion.requestPermission();
        if (res !== 'granted') return false;
      }
      this.setEnabled(true);
      return true;
    } catch {
      return false;
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled) {
      window.addEventListener('deviceorientation', this.onOrientationBound);
      window.addEventListener('devicemotion', this.onMotionBound);
    } else {
      window.removeEventListener('deviceorientation', this.onOrientationBound);
      window.removeEventListener('devicemotion', this.onMotionBound);
      this.active = false;
      this.moveX = 0;
      this.moveZ = 0;
    }
  }

  public getInfo(): InputProviderInfo {
    const live = this.enabled && this.active && performance.now() - this.lastEventMs < 2500;
    return {
      id: this.id,
      label: this.label,
      kind: this.kind,
      enabled: this.enabled,
      connected: live,
      statusText: !this.enabled
        ? 'Off'
        : live
          ? `Live (${Math.round(this.rollDeg)}°)`
          : 'Waiting IMU...',
    };
  }

  public poll(_dt: number, nowMs: number): NormalizedInputFrame | null {
    if (!this.enabled) return null;
    const actions = this.queuedActions.splice(0, this.queuedActions.length);
    return {
      timestamp: nowMs,
      moveX: Math.abs(this.moveX) < 0.14 ? 0 : this.moveX,
      moveZ: Math.abs(this.moveZ) < 0.14 ? 0 : this.moveZ,
      aimYaw: 0,
      leftIntensity: 0,
      rightIntensity: 0,
      guardHeld: false,
      strongGuardHeld: false,
      actions,
    };
  }

  public dispose(): void {
    this.setEnabled(false);
    this.queuedActions = [];
  }
}

/**
 * 4. WebXR Controller / VR Grips Adapter (XRInputSource gamepad axes + trigger buttons)
 */
export class WebXRControllerProvider implements InputProvider {
  public readonly id = 'webxr';
  public readonly label = 'XR Controllers';
  public readonly kind = 'webxr' as const;
  private enabled = true;
  private prevTriggers = new Map<string, boolean>();
  private connectedCount = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public getInfo(): InputProviderInfo {
    return {
      id: this.id,
      label: this.label,
      kind: this.kind,
      enabled: this.enabled,
      connected: this.connectedCount > 0,
      statusText:
        this.connectedCount > 0 ? `${this.connectedCount} XR sources` : 'No XR Session',
    };
  }

  public poll(_dt: number, nowMs: number): NormalizedInputFrame | null {
    if (!this.enabled) return null;
    const renderer = xb.core?.renderer;
    const session = renderer?.xr?.getSession?.();
    if (!session) {
      this.connectedCount = 0;
      return null;
    }

    this.connectedCount = session.inputSources.length;
    let moveX = 0;
    let moveZ = 0;
    let guardHeld = false;
    let strongGuardHeld = false;
    const actions: NormalizedActionEvent[] = [];

    let gripCount = 0;
    for (const src of session.inputSources) {
      const gp = src.gamepad;
      if (!gp) continue;
      const axX = gp.axes[2] ?? gp.axes[0] ?? 0;
      const axY = gp.axes[3] ?? gp.axes[1] ?? 0;
      if (Math.abs(axX) > 0.16) moveX += axX;
      if (Math.abs(axY) > 0.16) moveZ -= axY;

      const triggerDown = !!gp.buttons[0]?.pressed;
      const gripDown = !!gp.buttons[1]?.pressed;
      if (gripDown) gripCount++;

      const key = src.handedness || 'none';
      const wasDown = this.prevTriggers.get(key) ?? false;
      if (triggerDown && !wasDown) {
        const action =
          src.handedness === 'left'
            ? MoveType.LEFT_PUNCH
            : src.handedness === 'right'
              ? MoveType.RIGHT_PUNCH
              : MoveType.HEAVY_STRIKE;
        actions.push({
          action,
          pressed: true,
          intensity: 1,
          sourceId: this.id,
          sourceKind: this.kind,
          timestamp: nowMs,
        });
      }
      this.prevTriggers.set(key, triggerDown);
    }

    if (gripCount >= 2) strongGuardHeld = true;
    else if (gripCount === 1) guardHeld = true;

    return {
      timestamp: nowMs,
      moveX: Math.max(-1, Math.min(1, moveX)),
      moveZ: Math.max(-1, Math.min(1, moveZ)),
      aimYaw: 0,
      leftIntensity: 0,
      rightIntensity: 0,
      guardHeld,
      strongGuardHeld,
      actions,
    };
  }

  public dispose(): void {
    this.prevTriggers.clear();
  }
}

/**
 * 5. External Hardware Bridge Adapter (Arduino / Leap Motion / Custom Optical Bridge)
 * Listens on window `palmstrike:sensor` CustomEvents or programmatic `pushSensorFrame(...)`.
 */
export class HardwareBridgeProvider implements InputProvider {
  public readonly id = 'hardware_bridge';
  public readonly label = 'Hardware Bridge (Leap / Arduino)';
  public readonly kind = 'hardware_bridge' as const;
  private enabled = true;
  private lastPacketMs = 0;
  private deviceLabel = 'Awaiting JSON Stream';
  private latestPayload: ExternalSensorPayload = {};
  private queuedActions: NormalizedActionEvent[] = [];

  private onWindowSensorBound = (ev: Event) => {
    const custom = ev as CustomEvent<ExternalSensorPayload>;
    if (custom?.detail) {
      this.pushSensorFrame(custom.detail);
    }
  };

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('palmstrike:sensor', this.onWindowSensorBound);
    }
  }

  public pushSensorFrame(payload: ExternalSensorPayload): void {
    if (!this.enabled) return;
    const now = performance.now();
    this.lastPacketMs = now;
    this.latestPayload = payload;
    if (payload.deviceId) this.deviceLabel = payload.deviceId;
    if (payload.action && payload.action !== MoveType.NONE) {
      this.queuedActions.push({
        action: payload.action,
        pressed: payload.pressed ?? true,
        intensity: Math.max(payload.leftVel ?? 1, payload.rightVel ?? 1),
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
  }

  public getInfo(): InputProviderInfo {
    const live = performance.now() - this.lastPacketMs < 3000;
    return {
      id: this.id,
      label: this.label,
      kind: this.kind,
      enabled: this.enabled,
      connected: live,
      statusText: live ? this.deviceLabel : 'Event API Ready',
    };
  }

  public poll(_dt: number, nowMs: number): NormalizedInputFrame | null {
    if (!this.enabled) return null;
    const stale = nowMs - this.lastPacketMs > 600;
    const p = stale ? {} : this.latestPayload;
    const actions = this.queuedActions.splice(0, this.queuedActions.length);
    if (stale && actions.length === 0) return null;

    return {
      timestamp: nowMs,
      moveX: Math.max(-1, Math.min(1, p.moveX ?? 0)),
      moveZ: Math.max(-1, Math.min(1, p.moveZ ?? 0)),
      aimYaw: 0,
      leftIntensity: p.leftVel ?? 0,
      rightIntensity: p.rightVel ?? 0,
      guardHeld: !!p.guard,
      strongGuardHeld: !!p.strongGuard,
      actions,
    };
  }

  public dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('palmstrike:sensor', this.onWindowSensorBound);
    }
    this.queuedActions = [];
  }
}
