import type { GestureSnapshot } from '../types.ts';
import type { NormalizedInputFrame } from '../input/types.ts';
import type { AuthRoomSnapshot } from '../authoritativeClient.ts';

const LIMIT_MS = 180_000;
const round = (n: number) => Math.round(n * 100) / 100;
function percentile(values: number[], fraction: number): number | null {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  return round(sorted[Math.floor((sorted.length - 1) * fraction)]);
}
const increment = (counts: Record<string, number>, key: string) => { counts[key] = (counts[key] ?? 0) + 1; };

/** Short, opt-in local diagnostics. No camera images, coordinates, identities or room codes are retained. */
export class DeviceTest {
  running = false;
  private startAt = 0;
  private endAt = 0;
  private previousFrame = 0;
  private previousRender: number | null = null;
  private intervals: number[] = [];
  private renderSubmissions = 0;
  private gestureFrames = 0;
  private trackedFrames = 0;
  private lastGestureTimestamp = -1;
  private lostHands = 0;
  private hadHands = false;
  private actions: Record<string, number> = {};
  private movingSamples = 0;
  private guardSamples = 0;
  private serverMoves: Record<string, number> = {};
  private serverOpponent: 'none' | 'bot' | 'human' | 'mixed' = 'none';
  private lastSelf: {x: number; z: number; hp: number; move: string; progress: number} | null = null;
  private lastOpponentHp: number | null = null;
  private selfTravel = 0;
  private selfDamage = 0;
  private opponentDamage = 0;
  private room = '';
  private rtts: number[] = [];

  start(now: number): void {
    Object.assign(this, new DeviceTest());
    this.running = true;
    this.startAt = now;
  }

  stop(now: number): void {
    if (!this.running) return;
    this.running = false;
    this.endAt = Math.min(now, this.startAt + LIMIT_MS);
    this.lastSelf = null;
    this.lastOpponentHp = null;
    this.room = '';
  }

  frame(now: number, render: number | null, active: boolean): void {
    if (!this.running) return;
    if (now - this.startAt >= LIMIT_MS) { this.stop(now); return; }
    if (!active) { this.previousFrame = 0; this.previousRender = null; this.lastSelf = null; this.lastOpponentHp = null; return; }
    if (this.previousFrame > 0 && now > this.previousFrame && this.intervals.length < 36_000) {
      this.intervals.push(now - this.previousFrame);
      if (render !== null && this.previousRender !== null) this.renderSubmissions += Math.max(0, render - this.previousRender);
    }
    this.previousFrame = now;
    this.previousRender = render;
  }

  gesture(snap: GestureSnapshot): void {
    if (!this.running || !this.previousFrame || snap.timestamp === this.lastGestureTimestamp) return;
    this.lastGestureTimestamp = snap.timestamp;
    const hands = snap.handsDetected > 0;
    this.gestureFrames++;
    if (hands) this.trackedFrames++;
    if (!hands && this.hadHands) this.lostHands++;
    this.hadHands = hands;
  }

  input(input: Pick<NormalizedInputFrame, 'moveX' | 'moveZ' | 'guardHeld' | 'strongGuardHeld' | 'actions'>): void {
    if (!this.running || !this.previousFrame) return;
    if (Math.hypot(input.moveX, input.moveZ) > 0.1) this.movingSamples++;
    if (input.guardHeld || input.strongGuardHeld) this.guardSamples++;
    for (const event of input.actions) if (event.pressed) increment(this.actions, event.sourceKind + ':' + event.action);
  }

  server(snap: AuthRoomSnapshot): void {
    if (!this.running || !this.previousFrame) return;
    if (!snap.connected || snap.phase !== 'fighting' || snap.countdown || snap.roundTransitionTimer > 0 || snap.mode !== '1v1') {
      this.lastSelf = null; this.lastOpponentHp = null; return;
    }
    if (this.room !== snap.roomCode) { this.room = snap.roomCode; this.lastSelf = null; this.lastOpponentHp = null; }
    const self = snap.fighters.find(f => f.id === snap.selfId);
    const opponent = snap.fighters.find(f => f.id !== snap.selfId);
    if (!self || !opponent) return;
    const kind = opponent.id === 'bot-hard' ? 'bot' : 'human';
    this.serverOpponent = this.serverOpponent === 'none' || this.serverOpponent === kind ? kind : 'mixed';
    if (Number.isFinite(snap.rttMs) && snap.rttMs > 0 && this.rtts.length < 36_000) this.rtts.push(snap.rttMs);
    if (this.lastSelf) {
      this.selfTravel += Math.hypot(self.x - this.lastSelf.x, self.z - this.lastSelf.z);
      this.selfDamage += Math.max(0, this.lastSelf.hp - self.hp);
      if (self.move !== 'none' && (self.move !== this.lastSelf.move || self.moveProgress < this.lastSelf.progress)) increment(this.serverMoves, self.move);
    } else if (self.move !== 'none') increment(this.serverMoves, self.move);
    if (this.lastOpponentHp !== null) this.opponentDamage += Math.max(0, this.lastOpponentHp - opponent.hp);
    this.lastSelf = {x: self.x, z: self.z, hp: self.hp, move: self.move, progress: self.moveProgress};
    this.lastOpponentHp = opponent.hp;
  }

  report(now: number) {
    const activeMs = this.intervals.reduce((sum, v) => sum + v, 0);
    return {
      version: 1,
      durationSeconds: round(Math.max(0, (this.running ? now : this.endAt) - this.startAt) / 1000),
      activeSeconds: round(activeMs / 1000),
      updateSamples: this.intervals.length,
      updateRatePerSecond: activeMs ? round(this.intervals.length * 1000 / activeMs) : null,
      frameIntervalMs: { median: percentile(this.intervals, 0.5), p95: percentile(this.intervals, 0.95) },
      webglSubmissionsPerSecond: activeMs && this.renderSubmissions ? round(this.renderSubmissions * 1000 / activeMs) : null,
      camera: { samples: this.gestureFrames, samplesWithHands: this.trackedFrames, trackedToLostTransitions: this.lostHands },
      input: { pressedActions: {...this.actions}, movingSamples: this.movingSamples, guardSamples: this.guardSamples },
      online1v1: { opponent: this.serverOpponent, selfTravel: round(this.selfTravel), selfHpLost: round(this.selfDamage), opponentHpLost: round(this.opponentDamage), observedSelfMoves: {...this.serverMoves}, rttMedianMs: percentile(this.rtts, .5) },
    };
  }
}
