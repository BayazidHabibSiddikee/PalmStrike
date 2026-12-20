import { HandPose, MoveType, TrackedHands } from '../types.ts';

export type InputProviderKind =
  | 'webcam'
  | 'keyboard_touch'
  | 'gyroscope'
  | 'webxr'
  | 'hardware_bridge';

export interface NormalizedActionEvent {
  hand?: 'left' | 'right';
  strikePath?: import('./handIntent.ts').StrikePath;
  action: MoveType;
  pressed: boolean;
  intensity: number; // 0..1+ normalized strike/guard strength
  sourceId: string;
  sourceKind: InputProviderKind;
  timestamp: number;
}

export interface NormalizedInputFrame {
  timestamp: number;
  /** Normalized strafe axis: -1 (left) .. +1 (right) */
  moveX: number;
  /** Normalized forward/back axis: -1 (back) .. +1 (forward) */
  moveZ: number;
  /** Optional yaw steering delta in radians */
  aimYaw: number;
  leftIntensity: number;
  rightIntensity: number;
  guardHeld: boolean;
  strongGuardHeld: boolean;
  actions: NormalizedActionEvent[];
  rawPoses?: { left: HandPose; right: HandPose };
  trackedHands?: TrackedHands;
}

export interface InputProviderInfo {
  id: string;
  label: string;
  kind: InputProviderKind;
  enabled: boolean;
  connected: boolean;
  statusText: string;
}

/**
 * Sensor-independent contract implemented by every input source
 * (webcam hand AI, keyboard/touch, phone IMU, WebXR controllers, Arduino/Leap bridges).
 * Game engines consume only NormalizedInputFrame and never depend on hardware SDKs.
 */
export interface InputProvider {
  readonly id: string;
  readonly label: string;
  readonly kind: InputProviderKind;
  isEnabled(): boolean;
  setEnabled(enabled: boolean): void;
  getInfo(): InputProviderInfo;
  poll(dt: number, nowMs: number): NormalizedInputFrame | null;
  dispose(): void;
}

/**
 * Open JSON schema for external hardware bridges (Arduino IMU, Leap Motion daemon,
 * custom optical trackers) over WebSocket or window.postMessage.
 */
export interface ExternalSensorPayload {
  deviceId?: string;
  moveX?: number;
  moveZ?: number;
  leftVel?: number;
  rightVel?: number;
  guard?: boolean;
  strongGuard?: boolean;
  action?: MoveType;
  pressed?: boolean;
}
