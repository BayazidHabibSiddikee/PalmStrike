import { PalmSteering } from './input/palmSteering.ts';
import { publicAssetUrl } from './game/publicAssetUrl.ts';
import {
  FilesetResolver,
  HandLandmarker,
  NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import { clampCalibration, DEFAULT_CALIBRATION } from './storage.ts';
import {
  CameraStatus,
  FighterStyleId,
  GestureCalibration,
  GestureSnapshot,
  HandPose,
  MoveType,
} from './types.ts';
import { associateMarkers, MarkerDetector, MarkerTracker, type MarkerPoint } from './input/weaponMarker.ts';
import { readHandIntent } from './input/handIntent.ts';
import { assignAnatomicalHandSides } from './input/handMapping.ts';
import { cameraPreviewX } from './input/cameraDevice.ts';
import { HandMotionFilter, type HandMotionSample } from './input/handMotionFilter.ts';
import { HandDepth } from './input/handDepth.ts';
import { browserMediaAccessIssue } from './input/mediaAccess.ts';
import { cameraFailureStatus, cameraStartupFailureMessage, type CameraStartupPhase } from './input/cameraErrors.ts';
import { cameraStartupStage } from './input/cameraStartup.ts';
import { loadCameraCalibration } from './input/calibrationStore.ts';
import type { CameraCalibration } from './input/cameraCalibration.ts';
import { CalibratedWeaponMarkerTracker } from './input/calibratedWeaponMarker.ts';
import { KickGestureDetector } from './input/kickGesture.ts';

interface HandHistory {
  rawX: number;
  rawY: number;
  rawZ: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  time: number;
}

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const MODEL_URL = new URL(publicAssetUrl('mediapipe/hand_landmarker.task'), window.location.href).toString();
const WASM_BASE_URL = new URL(publicAssetUrl('mediapipe/wasm'), window.location.href).toString();

export class GestureEngine {
  private video: HTMLVideoElement;
  private pipCanvas: HTMLCanvasElement | null = null;
  private pipCtx: CanvasRenderingContext2D | null = null;
  private landmarker: HandLandmarker | null = null;
  private landmarkerDelegate: 'GPU' | 'CPU' | null = null;
  private preferCpu = false;
  private stream: MediaStream | null = null;
  private status: CameraStatus = 'off';
  private pollTimer: number | null = null;
  private lastVideoTime = -1;
  private sensitivity = 1.0;
  private inputMirrored = false;
  private calibration: GestureCalibration = { ...DEFAULT_CALIBRATION };
  private calibrationOverlay = false;
  private lumaCanvas: HTMLCanvasElement;
  private lumaCtx: CanvasRenderingContext2D | null;
  private lastLumaSampleMs = 0;
  private frameLuma = 0.5;
  private startGeneration = 0;
  private lastGoodFrameAt = 0;
  private lastPollAt = 0;

  private prevHands = new Map<'Left' | 'Right', HandHistory>();
  private readonly handMotion = new HandMotionFilter();
  private readonly handDepth = new HandDepth();
  private readonly kickGesture = new KickGestureDetector();
  private displayLandmarks = new Map<'Left' | 'Right', NormalizedLandmark[]>();
  private lastDisplayFrameMs = 0;
  private previousDetectionMs = -Infinity;
  private previousIdentityMs = -Infinity;
  private style = FighterStyleId.BOXING;
  private useMarker = false;
  private readonly leftMarkerTracker = new MarkerTracker();
  private readonly rightMarkerTracker = new MarkerTracker();
  private detector?: MarkerDetector;
  private markerCtx?: CanvasRenderingContext2D | null;
  private readonly calibratedMarkerTracker=new CalibratedWeaponMarkerTracker();
  private cameraCalibration?:CameraCalibration;
  private lastMarkerTime = -Infinity;

  public setInputMirrored(mirrored: boolean): void {
    if (this.inputMirrored === mirrored) return;
    this.inputMirrored = mirrored;
    this.prevHands.clear();
    this.kickGesture.reset();
    this.handMotion.reset();
    this.handDepth.reset();
    this.displayLandmarks.clear();
    this.previousDetectionMs = this.previousIdentityMs = -Infinity;
    this.lastDisplayFrameMs = 0;
    this.leftArmed = this.rightArmed = true;
    this.palmSteering.reset();
    this.guardSince = null;
    this.specialHeld = false;
    this.holdLabel = '';
    this.holdLabelUntil = 0;
    this.lastSnapshot = { ...this.lastSnapshot, move: MoveType.NONE, moveX: 0, moveZ: 0,
      leftSpeed: 0, rightSpeed: 0, leftPower: 0, rightPower: 0,
      leftPose: 'none', rightPose: 'none', handsDetected: 0, confidence: 0,
      trackedHands: { left: null, right: null }, timestamp: performance.now() };
  }

  private previewX(x: number): number {
    return cameraPreviewX(x, this.inputMirrored);
  }

  public setCombatProfile(style: FighterStyleId, swords: boolean): void {
    if (this.style === style && this.useMarker === swords) return;
    this.style = style;
    this.useMarker = swords;
    this.leftMarkerTracker.reset();
    this.rightMarkerTracker.reset();
    this.calibratedMarkerTracker.reset();
    this.lastMarkerTime = -Infinity;
  }

  private readMarkers(): MarkerPoint[] {
    if (!this.useMarker) return [];
    if (!this.markerCtx) {
      this.detector = new MarkerDetector();
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      this.markerCtx = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (!this.markerCtx || !this.detector) return [];
    const { width, height } = this.detector;
    try {
      this.markerCtx.drawImage(this.video, 0, 0, width, height);
      const pixels=this.markerCtx.getImageData(0, 0, width, height).data;
      const squareMarkers=this.calibratedMarkerTracker.detectAll(pixels,this.video.videoWidth,this.video.videoHeight,performance.now());
      return squareMarkers.length?squareMarkers:this.detector.detectAll(pixels,2);
    } catch {
      return [];
    }
  }

  private lastPunchTime = -Infinity;
  private readonly palmSteering = new PalmSteering();
  private guardSince: number | null = null;
  private leftArmed = true;
  private rightArmed = true;
  private specialHeld = false;
  private holdLabel = '';
  private holdLabelUntil = 0;
  private lastSnapshot: GestureSnapshot = {
    move: MoveType.NONE,
    label: 'Camera Off',
    moveX: 0,
    moveZ: 0,
    leftSpeed: 0,
    rightSpeed: 0,
    leftPower: 0,
    rightPower: 0,
    leftPose: 'none',
    rightPose: 'none',
    leftCurlRatio: 0,
    rightCurlRatio: 0,
    avgHandScale: 0,
    frameLuma: 0.5,
    peakThrustVel: 0,
    handsDetected: 0,
    confidence: 0,
    trackedHands: { left: null, right: null },
    timestamp: 0,
  };

  private onGesture: (move: MoveType, isEdge: boolean) => void;
  private onStatusChange: (status: CameraStatus, label: string) => void;
  private onFingertips?: (
    left: Array<{ x: number; y: number; z: number; speed: number }> | null,
    right: Array<{ x: number; y: number; z: number; speed: number }> | null,
    move: MoveType,
  ) => void;
  private onTelemetry?: (snap: GestureSnapshot) => void;

  constructor(
    onGesture: (move: MoveType, isEdge: boolean) => void,
    onStatusChange: (status: CameraStatus, label: string) => void,
    onFingertips?: (
      left: Array<{ x: number; y: number; z: number; speed: number }> | null,
      right: Array<{ x: number; y: number; z: number; speed: number }> | null,
      move: MoveType,
    ) => void,
    onTelemetry?: (snap: GestureSnapshot) => void,
  ) {
    this.onGesture = onGesture;
    this.onStatusChange = onStatusChange;
    this.onFingertips = onFingertips;
    this.onTelemetry = onTelemetry;
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.autoplay = true;
    this.lumaCanvas = document.createElement('canvas');
    this.lumaCanvas.width = 24;
    this.lumaCanvas.height = 18;
    this.lumaCtx = this.lumaCanvas.getContext('2d', { willReadFrequently: true });
  }

  public attachCanvas(canvas: HTMLCanvasElement | null): void {
    this.pipCanvas = canvas;
    this.pipCtx = canvas ? canvas.getContext('2d') : null;
  }

  public setCalibrationOverlay(enabled: boolean): void {
    this.calibrationOverlay = enabled;
  }

  public setSensitivity(sens: number): void {
    this.sensitivity = Math.min(2.0, Math.max(0.5, sens));
  }

  public setCalibration(cal: GestureCalibration): void {
    this.calibration = clampCalibration(cal);
  }

  public getCalibration(): GestureCalibration {
    return { ...this.calibration };
  }

  public cameraForCall(): MediaStreamTrack | undefined {
    return this.stream?.getVideoTracks().find(track => track.readyState === 'live');
  }

  public getStatus(): CameraStatus {
    return this.status;
  }

  public getSnapshot(): GestureSnapshot {
    return this.lastSnapshot;
  }

  public async toggle(): Promise<void> {
    if (this.status === 'active' || this.status === 'loading') {
      this.stop();
    } else {
      await this.start();
    }
  }

  public async start(providedStream?: MediaStream): Promise<void> {
    if (this.status === 'active' || this.status === 'loading') {
      providedStream?.getTracks().forEach(track => track.stop());
      return;
    }
    if (!providedStream) {
      const issue = browserMediaAccessIssue('camera');
      if (issue) { this.setStatus('error', issue); return; }
    }

    const gen = ++this.startGeneration;
    let startupPhase: CameraStartupPhase = 'permission';
    this.setStatus('loading', 'Starting Camera...');
    try {
      const stream =
        providedStream ??
        (await cameraStartupStage(navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 320 },
            height: { ideal: 240 },
            facingMode: 'user',
          },
          audio: false,
        }), 30_000, late => late.getTracks().forEach(track => track.stop())));
      if (gen !== this.startGeneration) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => {
          this.handleVideoTrackEnded(stream, gen);
        }, { once: true });
      }
      this.video.srcObject = this.stream;
      startupPhase = 'video';
      // Video playback can start slowly while the first WebGL scene and camera
      // pipeline initialize, especially with software rendering.
      await cameraStartupStage(this.video.play(), 30000);
      if (gen !== this.startGeneration) {
        this.stopStreamOnly(stream);
        return;
      }
      this.cameraCalibration=undefined;
      try {
        const deviceId=stream.getVideoTracks()[0]?.getSettings().deviceId??'';
        this.cameraCalibration=loadCameraCalibration(localStorage,deviceId,this.video.videoWidth,this.video.videoHeight)??undefined;
      } catch { this.cameraCalibration=undefined; }
      this.calibratedMarkerTracker.setCalibration(this.cameraCalibration);

      if (!this.landmarker) {
        startupPhase = 'model';
        this.setStatus('loading', 'Loading Hand AI...');
        const vision = await cameraStartupStage(FilesetResolver.forVisionTasks(WASM_BASE_URL), 20000);
        if (gen !== this.startGeneration) {
          this.stopStreamOnly(stream);
          return;
        }
        let landmarker: HandLandmarker | null = null;
        let delegate: 'GPU' | 'CPU' = 'GPU';
        if (!this.preferCpu) {
          try {
            landmarker = await this.createLandmarker(vision, 'GPU');
          } catch {
            if (gen !== this.startGeneration) return;
            this.preferCpu = true;
          }
        }
        if (!landmarker) {
          if (gen !== this.startGeneration) return;
          landmarker = await this.createLandmarker(vision, 'CPU');
          delegate = 'CPU';
        }
        if (gen !== this.startGeneration) {
          landmarker.close();
          this.stopStreamOnly(stream);
          return;
        }
        this.landmarker = landmarker;
        this.landmarkerDelegate = delegate;
      }

      // Permission and model initialization alone do not prove tracking works.
      let first: Awaited<ReturnType<GestureEngine['firstTrackingFrame']>>;
      startupPhase = 'inference';
      try {
        first = await this.firstTrackingFrame(gen);
      } catch (error) {
        if (gen !== this.startGeneration || this.landmarkerDelegate !== 'GPU' || this.video.readyState < 2) throw error;
        // Some devices initialize the GPU delegate successfully but fail on inference.
        this.preferCpu = true;
        this.closeLandmarker();
        startupPhase = 'model';
        const vision = await cameraStartupStage(FilesetResolver.forVisionTasks(WASM_BASE_URL), 20000);
        if (gen !== this.startGeneration) return;
        const cpu = await this.createLandmarker(vision, 'CPU');
        if (gen !== this.startGeneration) { cpu.close(); return; }
        this.landmarker = cpu;
        this.landmarkerDelegate = 'CPU';
        startupPhase = 'inference';
        first = await this.firstTrackingFrame(gen);
      }
      if (gen !== this.startGeneration) return;
      this.lastVideoTime = this.video.currentTime;
      this.lastGoodFrameAt = this.lastPollAt = performance.now();
      this.processLandmarks(first.result, first.time);
      this.setStatus('active', 'Ready');
      this.startPolling();
    } catch (err) {
      if (gen !== this.startGeneration) return;
      const name = err instanceof DOMException ? err.name : '';
      const status = cameraFailureStatus(name);
      this.setStatus(status, cameraStartupFailureMessage(startupPhase, name));
      this.closeLandmarker();
      this.stopStreamOnly();
    }
  }

  private createLandmarker(vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, delegate: 'GPU' | 'CPU') {
    return cameraStartupStage(HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55, minTrackingConfidence: 0.5,
    }), 20000, late => late.close());
  }

  private closeLandmarker(): void {
    try { this.landmarker?.close(); } catch { /* A failed delegate may already be closed. */ }
    this.landmarker = null;
    this.landmarkerDelegate = null;
  }

  private async firstTrackingFrame(generation: number): Promise<{
    result: ReturnType<HandLandmarker['detectForVideo']>; time: number;
  }> {
    const deadline = performance.now() + 5000;
    while (generation === this.startGeneration && performance.now() < deadline) {
      if (this.landmarker && this.video.readyState >= 2 && this.video.videoWidth > 0) {
        const time = performance.now();
        try {
          return { result: this.landmarker.detectForVideo(this.video, time), time };
        } catch {
          // A newly playing video can briefly lack a usable frame.
        }
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new DOMException('No usable tracking frame arrived.', generation === this.startGeneration ? 'TimeoutError' : 'AbortError');
  }

  private setStatus(status: CameraStatus, label: string): void {
    this.status = status;
    this.lastSnapshot = {
      ...this.lastSnapshot,
      label,
      handsDetected: status === 'active' ? this.lastSnapshot.handsDetected : 0,
    };
    this.onStatusChange(status, label);
  }

  private handleVideoTrackEnded(stream: MediaStream, generation: number): void {
    if (generation !== this.startGeneration || this.stream !== stream) return;
    this.startGeneration++;
    this.stopPolling();
    this.stopStreamOnly();
    this.resetTrackingState('Camera Disconnected', performance.now());
    this.setStatus('unavailable', 'Camera Disconnected');
  }

  private startPolling(): void {
    this.stopPolling();
    // ~22 Hz detection loop catches rapid jabs and depth thrusts cleanly
    this.pollTimer = window.setInterval(() => this.processFrame(), 45);
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private stopStreamOnly(expectedStream?: MediaStream): void {
    // A stale startup must never release a newer generation's camera.
    if (expectedStream && this.stream !== expectedStream) return;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.srcObject = null;
  }

  public stop(): void {
    this.startGeneration++;
    this.stopPolling();
    this.stopStreamOnly();
    this.resetTrackingState('Camera Off', performance.now());
    this.setStatus('off', 'Camera Off');
  }

  /** Clear all held input and detector history before a camera can restart. */
  private resetTrackingState(label: string, timestamp: number): void {
    this.prevHands.clear();
    this.kickGesture.reset();
    this.handMotion.reset();
    this.handDepth.reset();
    this.leftMarkerTracker.reset();
    this.rightMarkerTracker.reset();
    this.calibratedMarkerTracker.reset();
    this.cameraCalibration=undefined;
    this.lastMarkerTime = -Infinity;
    this.lastPunchTime = -Infinity;
    this.leftArmed = this.rightArmed = true;
    this.palmSteering.reset();
    this.guardSince = null;
    this.specialHeld = false;
    this.displayLandmarks.clear();
    this.previousDetectionMs = this.previousIdentityMs = -Infinity;
    this.lastDisplayFrameMs = 0;
    this.lastVideoTime = -1;
    this.holdLabel = '';
    this.holdLabelUntil = 0;
    this.lastSnapshot = {
      move: MoveType.NONE,
      label,
      moveX: 0,
      moveZ: 0,
      leftSpeed: 0,
      rightSpeed: 0,
      leftPower: 0,
      rightPower: 0,
      leftPose: 'none',
      rightPose: 'none',
      leftCurlRatio: 0,
      rightCurlRatio: 0,
      avgHandScale: 0,
      frameLuma: 0.5,
      peakThrustVel: 0,
      handsDetected: 0,
      confidence: 0,
      trackedHands: { left: null, right: null },
      timestamp,
    };
  }

  /**
   * Tilt-invariant 3D finger-curl pose classification driven by user calibration thresholds.
   */
  private classifyPose(lm: NormalizedLandmark[]): { pose: HandPose; curlRatio: number } {
    const wrist = lm[0];
    const tips = [8, 12, 16, 20];
    const pips = [6, 10, 14, 18];
    const mcps = [5, 9, 13, 17];
    const dist3 = (a: NormalizedLandmark, b: NormalizedLandmark) =>
      Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.65);

    const fistThr = this.calibration.fistCurlThreshold;
    const fistMcpThr = fistThr + 0.17;
    const palmThr = Math.max(fistThr + 0.04, this.calibration.palmOpenThreshold);
    const palmMcpThr = palmThr + 0.25;

    let curled = 0;
    let extended = 0;
    let extendedMask = 0;
    const ratios: number[] = [];
    for (let i = 0; i < 4; i++) {
      const tipDist = dist3(lm[tips[i]], wrist);
      const pipDist = Math.max(0.01, dist3(lm[pips[i]], wrist));
      const mcpDist = Math.max(0.01, dist3(lm[mcps[i]], wrist));
      ratios.push(tipDist / pipDist);
      if (tipDist < pipDist * fistThr || tipDist < mcpDist * fistMcpThr) {
        curled++;
      } else if (tipDist > pipDist * palmThr && tipDist > mcpDist * palmMcpThr) {
        extended++;
        extendedMask |= 1 << i;
      }
    }

    ratios.sort((a, b) => a - b);
    // Average of the two middle fingers gives a stable curl reading for calibration UI
    const curlRatio = (ratios[1] + ratios[2]) * 0.5;

    if (extendedMask === 3 && curled === 2) return { pose: 'two_fingers', curlRatio };
    if (extendedMask === 1 && curled === 3) return { pose: 'point', curlRatio };
    if (curled >= 3) return { pose: 'fist', curlRatio };
    if (extended >= 3) return { pose: 'palm', curlRatio };
    // Fallback for straight-on foreshortened fists: tips tucked close to palm center
    const palmSize = Math.max(0.04, dist3(lm[9], wrist));
    let nearPalm = 0;
    for (let i = 0; i < 4; i++) {
      if (dist3(lm[tips[i]], lm[9]) < palmSize * (0.85 * (fistThr / 1.07))) nearPalm++;
    }
    if (nearPalm >= 3) return { pose: 'fist', curlRatio };
    return { pose: 'neutral', curlRatio };
  }

  private sampleFrameLuma(now: number): void {
    if (!this.lumaCtx || now - this.lastLumaSampleMs < 260) return;
    if (this.video.readyState < 2 || this.video.videoWidth === 0) return;
    this.lastLumaSampleMs = now;
    try {
      this.lumaCtx.drawImage(this.video, 0, 0, this.lumaCanvas.width, this.lumaCanvas.height);
      const img = this.lumaCtx.getImageData(0, 0, this.lumaCanvas.width, this.lumaCanvas.height).data;
      let sum = 0;
      const pixels = img.length / 4;
      for (let i = 0; i < img.length; i += 4) {
        sum += img[i] * 0.299 + img[i + 1] * 0.587 + img[i + 2] * 0.114;
      }
      this.frameLuma = Math.min(1, Math.max(0, sum / (pixels * 255)));
    } catch {
      // Ignore tainted-canvas or transient readback errors.
    }
  }

  private handScale(lm: NormalizedLandmark[]): number {
    return Math.hypot(lm[9].x - lm[0].x, lm[9].y - lm[0].y);
  }

  private processFrame(): void {
    if (this.status !== 'active' || !this.landmarker) return;
    const now = performance.now();
    // Background tabs and suspended devices can stop polling altogether.
    if (document.hidden || now - this.lastPollAt > 10000) this.lastGoodFrameAt = now;
    this.lastPollAt = now;
    if (document.hidden) return;
    if (this.video.readyState < 2 || this.video.videoWidth === 0 ||
        (this.lastVideoTime > 0 && this.video.currentTime === this.lastVideoTime)) {
      this.checkTrackingHealth(now);
      return;
    }

    this.lastVideoTime = this.video.currentTime;
    this.sampleFrameLuma(now);

    let result;
    try {
      result = this.landmarker.detectForVideo(this.video, now);
    } catch {
      this.checkTrackingHealth(now);
      return;
    }

    this.lastGoodFrameAt = now;
    this.processLandmarks(result, now);
  }

  private checkTrackingHealth(now: number): void {
    if (now - this.lastGoodFrameAt <= 5000) return;
    this.startGeneration++;
    this.stopPolling();
    this.stopStreamOnly();
    if (this.landmarkerDelegate === 'GPU') this.preferCpu = true;
    this.closeLandmarker();
    const message = cameraStartupFailureMessage('inference', '');
    this.resetTrackingState(message, now);
    this.setStatus('error', message);
  }

  private processLandmarks(result: ReturnType<HandLandmarker['detectForVideo']>, now: number): void {

    const hands = (result.landmarks ?? []).map((lm, i) => ({
      lm, classification: result.handedness?.[i]?.[0],
    })).filter(({ lm, classification }) =>
      classification?.score >= 0.55 && /^(left|right)$/i.test(classification.categoryName) &&
      lm.length === 21 && lm.every(pt => Number.isFinite(pt.x) && Number.isFinite(pt.y) && Number.isFinite(pt.z)));

    // Correct labels when the camera itself already mirrors its frames.
    const previewXs = hands.map(({ lm }) => this.previewX(lm[9].x));
    const recentX = (side: 'Left' | 'Right') => {
      const hand = this.prevHands.get(side);
      return hand && hand.time === this.previousIdentityMs && now > hand.time && now - hand.time < 180 ? hand.rawX : undefined;
    };
    const resolvedSides = assignAnatomicalHandSides(
      hands.map(({ classification }) => classification.categoryName),
      previewXs,
      {
        left: recentX('Left'),
        right: recentX('Right'),
      },
      this.inputMirrored,
    );
    const inferred = hands.length === 2 &&
      hands[0].classification.categoryName.toLowerCase() === hands[1].classification.categoryName.toLowerCase();
    const assigned = resolvedSides.length === 0 ? [] : hands.map(({ lm, classification }, index) => ({
      classification,
      side: resolvedSides[index] === 'left' ? 'Left' as const : 'Right' as const,
      lm,
    }));

    const displayDt = this.lastDisplayFrameMs > 0
      ? Math.min(0.1, Math.max(0.001, (now - this.lastDisplayFrameMs) / 1000))
      : 1 / 30;
    this.lastDisplayFrameMs = now;
    const displayBlend = 1 - Math.exp(-displayDt * 28);
    const displayAssigned = assigned.map(({ side, lm }) => {
      const previous = this.displayLandmarks.get(side);
      const filtered = previous && previous.length === lm.length
        ? lm.map((point, index) => ({
            ...point,
            x: previous[index].x + (point.x - previous[index].x) * displayBlend,
            y: previous[index].y + (point.y - previous[index].y) * displayBlend,
            z: previous[index].z + (point.z - previous[index].z) * displayBlend,
          }))
        : lm.map((point) => ({ ...point }));
      this.displayLandmarks.set(side, filtered);
      return { side, lm: filtered };
    });
    const handSamples: Partial<Record<'Left' | 'Right', HandMotionSample>> = {};
    for (const side of ['Left', 'Right'] as const) {
      const hand = assigned.find(entry => entry.side === side);
      const anatomicalSide = side === 'Left' ? 'left' : 'right';
      if (!hand) {
        this.handMotion.miss(anatomicalSide, now);
        continue;
      }
      const palm = hand.lm[9];
      // A spatially resolved duplicate label can still animate the hands.
      // Its motion cannot establish a strike or movement velocity.
      // Landmark z is wrist-relative. Palm size adds a bounded estimate of
      // forward/backward translation for continuous visual control only.
      const aspect = this.video.videoHeight > 0 ? this.video.videoWidth / this.video.videoHeight : 1;
      const depth = this.handDepth.sample(anatomicalSide, hand.lm, aspect, !inferred);
      const sample = this.handMotion.update(anatomicalSide,
        { x: this.previewX(palm.x), y: palm.y, z: -palm.z * 1.1 + depth }, now, !inferred);
      if (sample) handSamples[side] = sample;
    }

    const seenSides = new Set<'Left' | 'Right'>();
    let leftSpeed = 0;
    let rightSpeed = 0;
    let leftRelScaleVel = 0;
    let rightRelScaleVel = 0;
    let leftZVel = 0;
    let rightZVel = 0;
    let leftVelocity = { x: 0, y: 0, z: 0 };
    let rightVelocity = { x: 0, y: 0, z: 0 };
    let leftConfidence = 0;
    let rightConfidence = 0;
    let leftLm: NormalizedLandmark[] | null = null;
    let rightLm: NormalizedLandmark[] | null = null;
    let leftPose: HandPose = 'none';
    let rightPose: HandPose = 'none';
    let leftCurlRatio = 0;
    let rightCurlRatio = 0;
    let handScaleSum = 0;
    let handScaleCount = 0;

    let leftMeasured = false;
    let rightMeasured = false;
    for (const { side, lm, classification } of assigned) {
      seenSides.add(side);
      const cx = this.previewX(lm[9].x);
      const cy = lm[9].y;
      const cz = lm[9].z;
      const rawScale = Math.max(0.03, this.handScale(lm));
      handScaleSum += rawScale;
      handScaleCount++;
      const prev = this.prevHands.get(side);

      let spd = 0;
      let relScVel = 0;
      let zVel = 0;
      let vx = 0;
      let vy = 0;
      let smoothedScale = rawScale;
      let smoothX = cx;
      let smoothY = cy;
      if (!inferred && prev && prev.time === this.previousDetectionMs && now > prev.time && now - prev.time < 180) {
        if (side === 'Left') leftMeasured = true;
        else rightMeasured = true;
        const dt = Math.max(0.025, (now - prev.time) / 1000);
        const moveBlend = 1 - Math.exp(-dt * 18);
        smoothX = prev.x + (cx - prev.x) * moveBlend;
        smoothY = prev.y + (cy - prev.y) * moveBlend;
        smoothedScale = rawScale * 0.65 + prev.scale * 0.35;
        const moveDist = Math.hypot(cx - prev.rawX, cy - prev.rawY);
        spd = moveDist / dt;
        vx = (cx - prev.rawX) / dt;
        vy = (cy - prev.rawY) / dt;
        relScVel = (smoothedScale - prev.scale) / (Math.max(0.04, prev.scale) * dt);
        // MediaPipe negative Z = closer to webcam
        zVel = (prev.rawZ - cz) / dt;
      }
      this.prevHands.set(side, {
        rawX: cx,
        rawY: cy,
        rawZ: cz,
        x: smoothX,
        y: smoothY,
        z: cz,
        scale: smoothedScale,
        time: now,
      });

      const { pose, curlRatio } = this.classifyPose(lm);
      if (side === 'Left') {
        leftLm = lm;
        leftSpeed = spd;
        leftRelScaleVel = relScVel;
        leftZVel = zVel;
        leftVelocity = { x: vx, y: vy, z: zVel };
        leftPose = pose;
        leftCurlRatio = curlRatio;
        leftConfidence = classification.score;
      } else {
        rightLm = lm;
        rightSpeed = spd;
        rightRelScaleVel = relScVel;
        rightZVel = zVel;
        rightVelocity = { x: vx, y: vy, z: zVel };
        rightPose = pose;
        rightCurlRatio = curlRatio;
        rightConfidence = classification.score;
      }
    }
    // Inferred positions can smooth the preview but cannot establish strike velocity.
    this.previousDetectionMs = inferred ? -Infinity : now;
    this.previousIdentityMs = assigned.length ? now : -Infinity;
    const avgHandScale = handScaleCount > 0 ? handScaleSum / handScaleCount : 0;
    const peakThrustVel = Math.max(0, leftRelScaleVel, rightRelScaleVel);

    // Prune stale histories for hands no longer visible
    for (const side of ['Left', 'Right'] as const) {
      if (!seenSides.has(side)) {
        const prev = this.prevHands.get(side);
        if (prev && now - prev.time > 600) {
          this.prevHands.delete(side);
          this.displayLandmarks.delete(side);
        }
      }
    }

    const leftFist = leftPose === 'fist';
    const rightFist = rightPose === 'fist';
    const leftOpen = leftPose === 'palm';
    const rightOpen = rightPose === 'palm';

    // Unified strike power combining 2D jab speed + forward depth/scale thrust
    const punchThreshold = this.calibration.punchVelocityThreshold / this.sensitivity;
    const relThrustThreshold = this.calibration.depthThrustThreshold / this.sensitivity;
    const zThrustThreshold =
      (0.16 * (this.calibration.depthThrustThreshold / 0.42)) / this.sensitivity;
    let leftPower = leftLm
      ? Math.max(
          0,
          leftSpeed / punchThreshold,
          leftRelScaleVel / relThrustThreshold,
          leftZVel / zThrustThreshold,
        )
      : 0;
    let rightPower = rightLm
      ? Math.max(
          0,
          rightSpeed / punchThreshold,
          rightRelScaleVel / relThrustThreshold,
          rightZVel / zThrustThreshold,
        )
      : 0;

    const tags = this.useMarker && !inferred && (leftLm || rightLm) ? this.readMarkers() : [];
    const leftGrip = leftLm && { x: this.previewX(leftLm[9].x), y: leftLm[9].y, confidence: leftConfidence };
    const rightGrip = rightLm && { x: this.previewX(rightLm[9].x), y: rightLm[9].y, confidence: rightConfidence };
    const recent = now >= this.lastSnapshot.timestamp && now - this.lastSnapshot.timestamp <= 220;
    const paired = associateMarkers(tags,leftGrip,rightGrip,recent ? {
      left:this.lastSnapshot.trackedHands.left?.marker?.weaponId,
      right:this.lastSnapshot.trackedHands.right?.marker?.weaponId,
    } : {});
    const leftMarker = this.leftMarkerTracker.update(paired.left, leftGrip, null, now);
    const rightMarker = this.rightMarkerTracker.update(paired.right, null, rightGrip, now);
    if (leftMarker && (leftMarker.confidence ?? 0) < 0.7) leftMarker.weaponId = undefined;
    if (rightMarker && (rightMarker.confidence ?? 0) < 0.7) rightMarker.weaponId = undefined;
    const marker = leftMarker?.swing ? leftMarker : rightMarker?.swing ? rightMarker : leftMarker ?? rightMarker;
    if (tags.length) this.lastMarkerTime = now;
    const markerMode = now - this.lastMarkerTime < 220;
    if (marker?.side === 'left') leftPower = marker.speed / 0.84;
    if (marker?.side === 'right') rightPower = marker.speed / 0.84;
    let leftIntent = readHandIntent('left', this.style, leftPose, leftConfidence, leftPower,
      leftVelocity.x, leftVelocity.y, Math.max(leftRelScaleVel / relThrustThreshold, leftZVel / zThrustThreshold));
    let rightIntent = readHandIntent('right', this.style, rightPose, rightConfidence, rightPower,
      rightVelocity.x, rightVelocity.y, Math.max(rightRelScaleVel / relThrustThreshold, rightZVel / zThrustThreshold));
    if (marker) {
      const intent = { action: marker.swing ? (marker.side === 'left' ? MoveType.LEFT_PUNCH : MoveType.RIGHT_PUNCH) : MoveType.NONE,
        technique: (marker.side === 'left' ? 'Left' : 'Right') + (marker.swing ? ' slash' : ' blade'), strike: marker.swing };
      if (marker.side === 'left') leftIntent = intent;
      else rightIntent = intent;
    }
    const cooldownOk = now - this.lastPunchTime > 250;

    const kickMotion = (side: 'left' | 'right', lm: NormalizedLandmark[] | null,
      pose: HandPose, confidence: number, inferredSample: boolean): boolean => this.kickGesture.update({
      side,
      x: lm ? this.previewX(lm[9].x) : 0,
      y: lm?.[9].y ?? 0,
      timestamp: now,
      pose,
      confidence,
      valid: !!lm && !inferredSample && !markerMode,
    });
    const leftKickTriggered = kickMotion('left', leftLm, leftPose, leftConfidence, inferred);
    const rightKickTriggered = kickMotion('right', rightLm, rightPose, rightConfidence, inferred);
    const kickTriggered = leftKickTriggered || rightKickTriggered;

    let move = MoveType.NONE;
    let label = assigned.length === 0 ? 'Show Hands' : 'Stance';
    let isEdge = false;

    const bothHigh =
      !!leftLm && !!rightLm && leftLm[9].y < 0.5 && rightLm[9].y < 0.5;
    const handDist =
      leftLm && rightLm
        ? Math.hypot(leftLm[9].x - rightLm[9].x, leftLm[9].y - rightLm[9].y)
        : 999;
    const wristDist =
      leftLm && rightLm
        ? Math.hypot(leftLm[0].x - rightLm[0].x, leftLm[0].y - rightLm[0].y)
        : 999;
    const handsClose =
      !!leftLm &&
      !!rightLm &&
      (handDist < 0.21 || wristDist < 0.2) &&
      leftLm[9].y < 0.85 &&
      rightLm[9].y < 0.85;

    // Hold both open palms apart to move. Shift the pair left/right and up/down
    // inside the camera frame; the center area is a neutral dead zone.
    const bothHandsTracked = !!leftLm && !!rightLm;
    const bothPalms = bothHandsTracked && leftOpen && rightOpen;
    const leftHistory = this.prevHands.get('Left');
    const rightHistory = this.prevHands.get('Right');
    const palmCenterX = bothHandsTracked && leftHistory && rightHistory
      ? (leftHistory.x + rightHistory.x) * 0.5
      : 0.5;
    const palmCenterY = bothHandsTracked && leftHistory && rightHistory
      ? (leftHistory.y + rightHistory.y) * 0.5
      : 0.56;
    // Use only confirmed anatomical tracks and the existing filtered positions.
    const steer = bothPalms && !handsClose && !markerMode && !inferred &&
      leftMeasured && rightMeasured && leftConfidence >= 0.65 && rightConfidence >= 0.65;
    this.palmSteering.update(steer, palmCenterX - 0.5, 0.56 - palmCenterY);
    const moveX = this.palmSteering.x, moveZ = this.palmSteering.z;
    const confirmedClose = handsClose && !inferred && leftConfidence >= 0.65 && rightConfidence >= 0.65;
    this.guardSince = confirmedClose ? (this.guardSince ?? now) : null;
    const crossGuard = this.guardSince !== null && now - this.guardSince >= 65;

    // A single sweep can outlast the cooldown. Require a quieter sample
    // before that same hand can start another strike.
    if (leftMeasured && leftPower < 0.55) this.leftArmed = true;
    if (rightMeasured && rightPower < 0.55) this.rightArmed = true;
    // A fast outward single palm commands a sidestep; two palms remain steering.
    if (!bothPalms && !markerMode && !inferred && !handsClose) {
      if (leftOpen && leftMeasured && leftConfidence >= 0.75 && leftVelocity.x < -1.35 &&
          -leftVelocity.x > Math.abs(leftVelocity.y) * 1.5)
        leftIntent = { action: MoveType.DODGE_LEFT, technique: 'Left slip', strike: true };
      if (rightOpen && rightMeasured && rightConfidence >= 0.75 && rightVelocity.x > 1.35 &&
          rightVelocity.x > Math.abs(rightVelocity.y) * 1.5)
        rightIntent = { action: MoveType.DODGE_RIGHT, technique: 'Right slip', strike: true };
    }
    const leftCanPunch = this.leftArmed && leftIntent.strike;
    const rightCanPunch = this.rightArmed && rightIntent.strike;
    if (leftCanPunch) this.leftArmed = false;
    if (rightCanPunch) this.rightArmed = false;

    const specialPose = bothHigh && leftFist && rightFist && handDist < 0.42;
    const newSpecial = !inferred && specialPose && !this.specialHeld;
    if (bothHandsTracked && !inferred) this.specialHeld = specialPose;
    else if (!this.prevHands.size) this.specialHeld = false;

    if (markerMode) {
      if (marker) {
        const intent = marker.side === 'left' ? leftIntent : rightIntent;
        label = intent.technique;
        if (marker.swing && cooldownOk) {
          move = intent.action;
          isEdge = true;
        } else if (marker.side === 'left' ? rightOpen : leftOpen) {
          move = MoveType.BLOCK;
          label = marker.side === 'left' ? 'Right guard' : 'Left guard';
        }
      } else label = 'Find marker';
    } else if (cooldownOk && newSpecial) {
      move = MoveType.SPECIAL;
      label = 'SPECIAL';
      isEdge = true;
    } else if (cooldownOk && kickTriggered) {
      move = MoveType.KICK;
      label = 'KICK!';
      isEdge = true;
    } else if (crossGuard && !specialPose) {
      move = MoveType.STRONG_GUARD;
      label = 'Cross Guard';
    } else if (cooldownOk && leftCanPunch && rightCanPunch && leftFist && rightFist) {
      move = MoveType.HEAVY_STRIKE;
      label = 'Heavy strike';
      isEdge = true;
    } else if (cooldownOk && (leftCanPunch || rightCanPunch) && !bothPalms && !specialPose) {
      const intent = leftCanPunch && (!rightCanPunch || leftPower >= rightPower) ? leftIntent : rightIntent;
      move = intent.action;
      label = intent.technique;
      isEdge = true;
    } else if (bothPalms) {
      label = Math.hypot(moveX, moveZ) > 0.12 ? 'Move' : 'Open Palms';
    } else if ((leftOpen && leftLm && leftLm[9].y < 0.86) || (rightOpen && rightLm && rightLm[9].y < 0.86)) {
      const intent = leftOpen ? leftIntent : rightIntent;
      if (!intent.strike) {
        move = intent.action;
        label = intent.technique;
      }
    }
    if (move === MoveType.NONE && !markerMode && !inferred) {
      if (leftPose === 'two_fingers' || rightPose === 'two_fingers') label = 'HOLD ✌ TO KICK · RELEASE TO RESET';
      else if (bothPalms && !moveX && !moveZ) label = 'MOVE BOTH PALMS UP TO ADVANCE';
    }
    if (inferred) {
      move = MoveType.NONE;
      isEdge = false;
    }
    if (isEdge) {
      this.lastPunchTime = now;
      this.holdLabel = label + '!';
      this.holdLabelUntil = now + 420;
    }

    const displayLabel =
      move === MoveType.NONE && now < this.holdLabelUntil && this.holdLabel
        ? this.holdLabel
        : label;

    this.lastSnapshot = {
      move,
      label: displayLabel,
      moveX: inferred ? 0 : moveX,
      moveZ: inferred ? 0 : moveZ,
      leftSpeed,
      rightSpeed,
      leftPower,
      rightPower,
      leftPose,
      rightPose,
      leftCurlRatio,
      rightCurlRatio,
      avgHandScale,
      frameLuma: this.frameLuma,
      peakThrustVel,
      handsDetected: seenSides.size,
      confidence: (leftConfidence + rightConfidence) / Math.max(1, seenSides.size),
      trackedHands: {
        left: leftLm
          ? {
              position: handSamples.Left?.position ?? { x: this.previewX(leftLm[9].x), y: leftLm[9].y, z: -leftLm[9].z * 1.1 },
              velocity: handSamples.Left?.velocity ?? { x: 0, y: 0, z: 0 },
              pose: leftPose,
              intent: leftIntent,
              marker: leftMarker ?? undefined,
              power: leftPower,
              confidence: leftConfidence,
              valid: !!handSamples.Left && leftConfidence >= 0.55,
            }
          : null,
        right: rightLm
          ? {
              position: handSamples.Right?.position ?? { x: this.previewX(rightLm[9].x), y: rightLm[9].y, z: -rightLm[9].z * 1.1 },
              velocity: handSamples.Right?.velocity ?? { x: 0, y: 0, z: 0 },
              pose: rightPose,
              intent: rightIntent,
              marker: rightMarker ?? undefined,
              power: rightPower,
              confidence: rightConfidence,
              valid: !!handSamples.Right && rightConfidence >= 0.55,
            }
          : null,
      },
      timestamp: now,
    };

    if (move !== MoveType.NONE) {
      this.onGesture(move, isEdge);
    }
    this.onTelemetry?.(this.lastSnapshot);

    if (this.onFingertips) {
      const tipIndices = [4, 8, 12, 16, 20];
      const mapTips = (lm: NormalizedLandmark[] | null, speed: number) =>
        lm
          ? tipIndices.map((idx) => ({
              x: this.previewX(lm[idx].x),
              y: lm[idx].y,
              z: -lm[idx].z * 1.1,
              speed,
            }))
          : null;
      this.onFingertips(mapTips(leftLm, leftSpeed), mapTips(rightLm, rightSpeed), move);
    }

    this.drawPip(displayAssigned, displayLabel, leftPower, rightPower, leftPose, rightPose);
  }

  private drawPip(
    assigned: Array<{ side: 'Left' | 'Right'; lm: NormalizedLandmark[] }>,
    label: string,
    leftPower: number,
    rightPower: number,
    leftPose: HandPose,
    rightPose: HandPose,
  ): void {
    const canvas = this.pipCanvas;
    const ctx = this.pipCtx;
    if (!canvas || !ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.save();
    ctx.clearRect(0, 0, w, h);

    // Mirrored webcam feed
    if (this.video.readyState >= 2 && this.video.videoWidth > 0) {
      if (!this.inputMirrored) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(this.video, 0, 0, w, h);
    }
    ctx.restore();

    // Subtle dark vignette for skeleton readability
    ctx.fillStyle = 'rgba(10, 9, 11, 0.28)';
    ctx.fillRect(0, 0, w, h);

    // Optional framing guide during settings calibration
    if (this.calibrationOverlay) {
      ctx.save();
      ctx.strokeStyle =
        assigned.length > 0
          ? 'rgba(56, 194, 154, 0.55)'
          : 'rgba(232, 194, 114, 0.55)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(18, 16, w - 36, h - 38);
      ctx.restore();
    }

    // Draw landmarks mirrored, color-coded by hand side & pose
    for (const { side, lm } of assigned) {
      const pose = side === 'Left' ? leftPose : rightPose;
      const stroke =
        pose === 'fist'
          ? side === 'Left'
            ? '#5fb8ff'
            : '#ff7744'
          : pose === 'palm'
            ? '#38c29a'
            : '#d4c39c';

      ctx.strokeStyle = stroke;
      ctx.lineWidth = pose === 'fist' ? 2.6 : 2;
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        const pa = lm[a];
        const pb = lm[b];
        ctx.moveTo(this.previewX(pa.x) * w, pa.y * h);
        ctx.lineTo(this.previewX(pb.x) * w, pb.y * h);
      }
      ctx.stroke();

      // Draw pose indicator halo around palm center
      const px = this.previewX(lm[9].x) * w;
      const py = lm[9].y * h;
      if (pose === 'fist' || pose === 'palm') {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(px, py, pose === 'fist' ? 12 : 16, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = '#f7dc9b';
      for (const pt of lm) {
        ctx.beginPath();
        ctx.arc(this.previewX(pt.x) * w, pt.y * h, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.save();
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const labelX = Math.max(10, Math.min(w - 10, px));
      const labelY = Math.max(10, py - 23);
      ctx.fillStyle = 'rgba(12, 16, 22, 0.9)';
      ctx.fillRect(labelX - 9, labelY - 8, 18, 16);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(side === 'Left' ? 'L' : 'R', labelX, labelY);
      ctx.restore();
    }

    const grips = this.lastSnapshot.trackedHands;
    const markers = [grips.left?.marker, grips.right?.marker].filter((marker): marker is NonNullable<typeof marker> => !!marker);
    for (const [index, marker] of markers.entries()) {
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(marker.x * w, marker.y * h, marker.radius * w + 3, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.save();
      ctx.translate(marker.x * w, marker.y * h);
      ctx.rotate(marker.rotation ?? 0);
      ctx.beginPath();
      ctx.moveTo(0, -marker.radius * w * 1.5);
      ctx.lineTo(-4, -marker.radius * w * 1.05);
      ctx.lineTo(4, -marker.radius * w * 1.05);
      ctx.closePath();
      ctx.fillStyle = '#ffd166';
      ctx.fill();
      ctx.restore();
      const markerName = marker.weaponId === 'soulsucker_sword' ? 'SOULSUCKER'
        : marker.weaponId === 'chevalier_sword' ? 'CHEVALIER' : 'RING ONLY';
      const markerText = `${markerName} ${(100 * (marker.confidence ?? 0)).toFixed(0)}% · ${((marker.rotation ?? 0) * 180 / Math.PI).toFixed(0)}°`;
      ctx.font = 'bold 9px monospace';
      ctx.fillStyle = 'rgba(0,0,0,0.78)';
      const textWidth = Math.min(w - 8, ctx.measureText(markerText).width + 8);
      const textX = Math.max(4, Math.min(w - textWidth - 4, marker.x * w - textWidth / 2));
      const textY = h - 25 - index * 15;
      ctx.fillRect(textX, textY, textWidth, 13);
      ctx.fillStyle = marker.weaponId ? '#ffd166' : '#f3a36b';
      ctx.fillText(markerText, textX + 4, textY + 10, textWidth - 8);
    }

    ctx.font = 'bold 10px monospace';
    const badgeWidth = w / 2 - 6;
    for (const side of ['left', 'right'] as const) {
      const hand = grips[side];
      if (!hand) continue;
      const left = side === 'left';
      const x = left ? 4 : w / 2 + 2;
      const technique = hand.intent?.technique;
      const caption = technique && technique !== 'Ready'
        ? technique.replace(/^(Left|Right) /, '')
        : (left ? leftPose : rightPose).replace('_', ' ');
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.fillRect(x, 4, badgeWidth, 15);
      ctx.fillStyle = hand.marker ? '#ffd166' : left ? '#5fb8ff' : '#ff9977';
      ctx.fillText((left ? 'L ' : 'R ') + caption.toUpperCase(), x + 4, 15, badgeWidth - 8);
    }

    // Dual punch-power bars along bottom edge with trigger threshold notch at 66%
    const barW = w / 2 - 6;
    const lFill = Math.min(1, leftPower / 1.5);
    const rFill = Math.min(1, rightPower / 1.5);
    const threshX = barW * (1 / 1.5);

    ctx.fillStyle = 'rgba(0,0,0,0.62)';
    ctx.fillRect(4, h - 9, barW, 5);
    ctx.fillRect(w / 2 + 2, h - 9, barW, 5);

    ctx.fillStyle = leftPower >= 1 ? '#ffffff' : '#5fb8ff';
    ctx.fillRect(4, h - 9, barW * lFill, 5);
    ctx.fillStyle = rightPower >= 1 ? '#ffffff' : '#f05a46';
    ctx.fillRect(w / 2 + 2, h - 9, barW * rFill, 5);

    // Trigger threshold ticks
    ctx.fillStyle = 'rgba(247, 220, 155, 0.9)';
    ctx.fillRect(4 + threshX, h - 11, 1.5, 9);
    ctx.fillRect(w / 2 + 2 + threshX, h - 11, 1.5, 9);

    if (label && assigned.length === 0) {
      ctx.fillStyle = 'rgba(245, 239, 227, 0.78)';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('SHOW HANDS TO CAMERA', w / 2, h / 2);
      ctx.textAlign = 'left';
    }
  }

  public dispose(): void {
    this.stop();
    this.closeLandmarker();
  }
}
