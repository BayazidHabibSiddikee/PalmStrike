import { MoveType } from '../types.ts';
import type { TrackedHands } from '../types.ts';
import {
  InputProvider,
  InputProviderInfo,
  NormalizedActionEvent,
  NormalizedInputFrame,
} from './types.ts';

export interface AggregatedInputState {
  moveX: number;
  moveZ: number;
  aimYaw: number;
  guardHeld: boolean;
  strongGuardHeld: boolean;
  leftIntensity: number;
  rightIntensity: number;
  trackedHands: TrackedHands | null;
  actions: NormalizedActionEvent[];
  activeSources: InputProviderInfo[];
}

/**
 * Universal Input Hub: aggregates any combination of pluggable sensor providers
 * (Webcam AI, Keyboard/Touch, Phone Gyroscope, WebXR Controllers, Hardware Bridge)
 * into one sensor-agnostic normalized stream of movement axes and combat actions.
 */
export class InputHub {
  private providers: InputProvider[] = [];
  private listeners = new Set<(ev: NormalizedActionEvent) => void>();
  private lastState: AggregatedInputState = {
    moveX: 0,
    moveZ: 0,
    aimYaw: 0,
    guardHeld: false,
    strongGuardHeld: false,
    leftIntensity: 0,
    rightIntensity: 0,
    trackedHands: null,
    actions: [],
    activeSources: [],
  };

  public register(provider: InputProvider): void {
    if (this.providers.some((p) => p.id === provider.id)) return;
    this.providers.push(provider);
  }

  public unregister(id: string): void {
    const idx = this.providers.findIndex((p) => p.id === id);
    if (idx >= 0) {
      this.providers[idx].dispose();
      this.providers.splice(idx, 1);
    }
  }

  public getProvider<T extends InputProvider = InputProvider>(id: string): T | undefined {
    return this.providers.find((p) => p.id === id) as T | undefined;
  }

  public getProviderInfos(): InputProviderInfo[] {
    return this.providers.map((p) => p.getInfo());
  }

  public setProviderEnabled(id: string, enabled: boolean): void {
    const p = this.providers.find((item) => item.id === id);
    if (p) p.setEnabled(enabled);
  }

  public onAction(cb: (ev: NormalizedActionEvent) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public poll(dt: number, nowMs = performance.now()): AggregatedInputState {
    let moveX = 0;
    let moveZ = 0;
    let aimYaw = 0;
    let guardHeld = false;
    let strongGuardHeld = false;
    let leftIntensity = 0;
    let rightIntensity = 0;
    let trackedHands: TrackedHands | null = null;
    const actions: NormalizedActionEvent[] = [];
    const activeSources: InputProviderInfo[] = [];

    for (const provider of this.providers) {
      const info = provider.getInfo();
      activeSources.push(info);
      if (!provider.isEnabled()) continue;

      const frame: NormalizedInputFrame | null = provider.poll(dt, nowMs);
      if (!frame) continue;

      moveX += frame.moveX;
      moveZ += frame.moveZ;
      aimYaw += frame.aimYaw;
      if (frame.guardHeld) guardHeld = true;
      if (frame.strongGuardHeld) strongGuardHeld = true;
      if (frame.leftIntensity > leftIntensity) leftIntensity = frame.leftIntensity;
      if (frame.rightIntensity > rightIntensity) rightIntensity = frame.rightIntensity;
      if (frame.trackedHands) trackedHands = frame.trackedHands;

      for (const ev of frame.actions) {
        if (ev.action === MoveType.NONE) continue;
        actions.push(ev);
        for (const cb of this.listeners) cb(ev);
      }
    }

    const mag = Math.hypot(moveX, moveZ);
    if (mag > 1) {
      moveX /= mag;
      moveZ /= mag;
    }

    this.lastState = {
      moveX: Math.max(-1, Math.min(1, moveX)),
      moveZ: Math.max(-1, Math.min(1, moveZ)),
      aimYaw,
      guardHeld,
      strongGuardHeld,
      leftIntensity,
      rightIntensity,
      trackedHands,
      actions,
      activeSources,
    };
    return this.lastState;
  }

  public getLastState(): AggregatedInputState {
    return this.lastState;
  }

  public dispose(): void {
    for (const p of this.providers) {
      p.dispose();
    }
    this.providers = [];
    this.listeners.clear();
  }
}
