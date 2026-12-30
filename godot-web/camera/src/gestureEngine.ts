import {
  FilesetResolver,
  HandLandmarker,
  NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import { clampCalibration, DEFAULT_CALIBRATION } from './storage.ts';
import {
  CameraStatus,
  GestureCalibration,
  GestureSnapshot,
  HandPose,
  MoveType,
} from './types.ts';

interface HandHistory {
  rawX: number;
  rawY: number;
  rawZ: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  rawScale: number;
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

import { HAND_MODEL_PATH, HAND_WASM_PATH } from './input/handTrackerAssets.ts';

import { CAMERA_FRAME_MAX_AGE_MS, CAMERA_DATA_RECOVERY_LIMIT_MS, HAND_CAMERA_CONSTRAINTS } from './input/cameraCapture.ts';
import { HandIdentityTracker, MAX_CONTINUOUS_HAND_FRAME_MS } from './input/handIdentity.ts';
import { HandCaptureBudget } from './input/handCaptureBudget.ts';
import { CameraStartupTimeout, startupDeadline, waitForFirstCameraFrame } from './input/cameraStartup.ts';
import { HandWorkerClient, canUseHandWorker, captureHandBitmap, handBitmapSize } from './input/handWorkerClient.ts';
import type { HandReading } from './input/handWorkerProtocol.ts';

export class GestureEngine {
  private video: HTMLVideoElement;
  private pipCanvas: HTMLCanvasElement | null = null;
  private pipCtx: CanvasRenderingContext2D | null = null;
  private landmarker: HandLandmarker | null = null;
  private handWorker: HandWorkerClient | null = null;
  private workerFrame: {capturedAt:number} | null = null;
  private workerRecoveryAttempted = false;
  private mainCaptureCanvas: HTMLCanvasElement | null = null;
  private mainCaptureCtx: CanvasRenderingContext2D | null = null;
  private stream: MediaStream | null = null;
  private status: CameraStatus = 'off';
  private pollTimer: number | null = null;
  private lastVideoTime = -1;
  private nextCaptureAt=0;
  private sensitivity = 1.0;
  private calibration: GestureCalibration = { ...DEFAULT_CALIBRATION };
  private calibrationOverlay = false;
  private lumaCanvas: HTMLCanvasElement;
  private lumaCtx: CanvasRenderingContext2D | null;
  private lastLumaSampleMs = 0;
  private frameLuma = 0.5;
  private startGeneration = 0;
  private streamEnded: (() => void) | null = null;
  private lastGoodFrameMs = 0;
  private lastResultArrivalMs = 0;
  private lastResultCaptureMs: number | null = null;
  private lastProcessingMs = 0;
  private lastCadenceMs = 0;
  private lastRawHands: number | null = null;
  private readonly recentReadings: {at:number; age:number; raw:number; accepted:number}[] = [];
  private dataRecoverySince: number | null = null;
  private disposed = false;

  private readonly handIdentity = new HandIdentityTracker();
  private readonly captureBudget = new HandCaptureBudget();
  private prevHands = new Map<'Left' | 'Right', HandHistory>();
  private displayLandmarks = new Map<'Left' | 'Right', NormalizedLandmark[]>();
  private lastDisplayFrameMs = 0;
  private lastPunchTime = 0;
  private kickPoseSince: number | null = null;
  private kickPoseLatched = false;
  private kickHeldSide: 'Left' | 'Right' | null = null;
  private kickLatchedSide: 'Left' | 'Right' | null = null;
  private specialPoseSince: number | null = null;
  private specialAvailable:()=>boolean=()=>true;
  private specialPoseLatched = false;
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
  private rigObservation?: (obs:{capturedAt:number,left:number[]|null,right:number[]|null,leftCurls?:number[]|null,rightCurls?:number[]|null})=>void;
  public setRigObservationListener(fn:typeof this.rigObservation):void{this.rigObservation=fn;}

  constructor(
    onGesture: (move: MoveType, isEdge: boolean) => void,
    onStatusChange: (status: CameraStatus, label: string) => void,
    onFingertips?: (
      left: Array<{ x: number; y: number; z: number; speed: number }> | null,
      right: Array<{ x: number; y: number; z: number; speed: number }> | null,
      move: MoveType,
    ) => void,
    onTelemetry?: (snap: GestureSnapshot) => void,
    private readonly cpuFirst = false,
    private readonly preferDirect = false,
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
    if (!enabled) this.pipCtx?.clearRect(0, 0, this.pipCanvas?.width ?? 0, this.pipCanvas?.height ?? 0);
  }

  public setSensitivity(sens: number): void {
    this.sensitivity = Math.min(2.0, Math.max(0.5, sens));
  }

  public setCalibration(cal: GestureCalibration): void {
    this.calibration = clampCalibration(cal);
  }

  public setSpecialAvailability(check:()=>boolean):void { this.specialAvailable=check; }

  public getCalibration(): GestureCalibration {
    return { ...this.calibration };
  }

  public getStatus(): CameraStatus {
    return this.status;
  }

  public isWorkerTracking(): boolean { return this.handWorker !== null; }
  public isWorkerFramePending(): boolean { return this.workerFrame !== null; }
  public isDataRecovering(): boolean { return this.dataRecoverySince !== null; }

  /** Initial detector startup does not count as a usable frame. An empty
   * but fresh inference is sufficient for unscored camera practice. */
  public hasFreshObservation(now=performance.now()):boolean{
    const reading=this.recentReadings.at(-1);
    return this.status==='active'&&!this.isDataRecovering()&&!!reading&&now>=reading.at&&reading.age+now-reading.at<=CAMERA_FRAME_MAX_AGE_MS;
  }

  /** Local-only measurements; no frames, identities or landmarks are saved. */
  public getTiming(): { processingMs: number; cadenceMs: number; pressureMs: number; edge: number; rawHands: number | null } {
    return { processingMs: this.lastProcessingMs, cadenceMs: this.lastCadenceMs,
      pressureMs: Math.max(this.lastProcessingMs, this.lastCadenceMs, this.isDataRecovering() ? CAMERA_FRAME_MAX_AGE_MS : 0, this.workerFrame ? Math.max(0,performance.now()-this.workerFrame.capturedAt) : 0),
      edge: this.captureBudget.maxEdge, rawHands: this.lastRawHands };
  }

  /** A bounded in-memory summary; no images, landmarks or identifying data. */
  public getRecentReadingTiming(now = performance.now()) {
    const samples = this.recentReadings.filter(s=>s.at >= now-2000 && s.at<=now);
    const seconds = samples.length>1 ? (samples[samples.length-1].at-samples[0].at)/1000 : 0;
    const timely = samples.filter(s=>s.age<=CAMERA_FRAME_MAX_AGE_MS);
    const accepted = timely.filter(s=>s.accepted>0);
    const ages = samples.map(s=>s.age).sort((a,b)=>a-b);
    return { samples:samples.length, raw:samples.filter(s=>s.raw>0).length,
      timely:timely.length, accepted:accepted.length,
      readingsPerSecond:seconds>=.25 ? Math.max(0,accepted.length-1)/seconds : null,
      medianAgeMs:ages.length?ages[Math.floor(ages.length/2)]:null };
  }

  private addReadingTiming(captured:number, arrived:number, raw:number, accepted:number):void {
    this.recentReadings.push({at:arrived,age:Math.max(0,arrived-captured),raw,accepted});
    while(this.recentReadings.length>120 || this.recentReadings[0].at<arrived-2000) this.recentReadings.shift();
  }

  private recordTiming(captured: number, arrived: number): void {
    this.lastProcessingMs = Math.max(0, arrived - captured);
    this.lastCadenceMs = this.lastResultCaptureMs === null ? 0 : Math.max(0, captured - this.lastResultCaptureMs);
    this.lastResultCaptureMs = captured;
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
    if (this.disposed || this.status === 'active' || this.status === 'loading') {
      // start takes ownership of a supplied stream, including a rejected start.
      if (providedStream && providedStream !== this.stream) {
        providedStream.getTracks().forEach(t => t.stop());
      }
      return;
    }
    if (!providedStream && !navigator.mediaDevices?.getUserMedia) {
      this.setStatus('unavailable', 'No Camera API');
      return;
    }

    const gen = ++this.startGeneration;
    this.captureBudget.reset();
    this.nextCaptureAt=0;
    // Explicit software-rendering browsers use a smaller whole frame from
    // the first observation, then recover detail on a sustained fast run.
    if (this.cpuFirst) this.captureBudget.reduceForRecovery();
    this.lastResultCaptureMs = null;
    this.lastProcessingMs = this.lastCadenceMs = 0;
    this.lastRawHands = null;
    this.recentReadings.length = 0;
    this.clearDataRecovery();
    this.workerRecoveryAttempted = false;
    this.setStatus('loading', providedStream ? 'Waiting for first camera frame' : 'Requesting camera permission');
    try {
      const stream = providedStream ?? await navigator.mediaDevices.getUserMedia({
        video: HAND_CAMERA_CONSTRAINTS,
        audio: false,
      });
      if (gen !== this.startGeneration) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      this.stream = stream;
      const videoTracks = stream.getVideoTracks();
      if (!videoTracks.some(t => t.readyState === 'live')) {
        throw new Error('Camera stream has no live video');
      }
      // Do not leave an accidentally supplied audio track running.
      stream.getAudioTracks().forEach(t => t.stop());
      this.streamEnded = () => {
        if (gen !== this.startGeneration || stream !== this.stream) return;
        if (!videoTracks.some(t => t.readyState === 'live')) {
          this.failCamera('error', 'Camera disconnected');
        }
      };
      videoTracks.forEach(t => t.addEventListener('ended', this.streamEnded!));
      this.setStatus('loading', 'Waiting for first camera frame');
      this.video.srcObject = stream;
      await startupDeadline(Promise.resolve(this.video.play()), 'video');
      if (gen !== this.startGeneration) return;
      if (!await waitForFirstCameraFrame(this.video, () => gen === this.startGeneration)) return;

      // The early working PalmStrike detector read HTMLVideoElement directly.
      // On hardware GL this avoids an ImageBitmap resize/transfer round trip.
      // Keep the worker as an alternative on explicit request or init failure.
      if(this.preferDirect&&!this.landmarker){
        try{await startupDeadline(this.initMainDetector(gen),'detector');}
        catch(error){if(gen!==this.startGeneration)return;if(error instanceof CameraStartupTimeout)throw error;}
      }
      if (!this.landmarker && canUseHandWorker()) {
        this.setStatus('loading', 'Loading Hand AI...');
        try {
          const worker = HandWorkerClient.create();
          this.handWorker = worker;
          await worker.start(this.cpuFirst);
          if (gen !== this.startGeneration) { worker.close(); return; }
        } catch {
          if (gen !== this.startGeneration) return;
          this.closeHandWorker();
        }
      }
      if (!this.handWorker) await startupDeadline(this.initMainDetector(gen), 'detector');
      if (gen !== this.startGeneration) return;
      this.lastGoodFrameMs = this.lastResultArrivalMs = performance.now();
      this.setStatus('active', 'Ready');
      if (gen === this.startGeneration) this.startPolling();
    } catch (err) {
      // Only the current request can change current camera state.
      if (gen !== this.startGeneration) return;
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.failCamera('denied', 'Camera Denied');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.failCamera('unavailable', 'No Camera Found');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        this.failCamera('error', 'Camera busy');
      } else if (err instanceof CameraStartupTimeout) {
        this.failCamera('error', err.stage === 'video' ? 'No first camera frame' : 'Hand AI timed out');
      } else {
        this.failCamera('error', 'Hand AI unavailable — retry');
      }
    }
  }

  private async initMainDetector(gen: number, label = 'Loading Hand AI...'): Promise<void> {
    if (this.landmarker || gen !== this.startGeneration) return;
    this.setStatus('loading', label);
    const vision = await FilesetResolver.forVisionTasks(HAND_WASM_PATH);
    if (gen !== this.startGeneration) return;
    const create = (delegate: 'GPU' | 'CPU') => HandLandmarker.createFromOptions(vision, {
      baseOptions: {modelAssetPath: HAND_MODEL_PATH, delegate},
      runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.55, minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.5,
    });
    let detector: HandLandmarker;
    try { detector = await create(this.cpuFirst ? 'CPU' : 'GPU'); }
    catch {
      if (gen !== this.startGeneration) return;
      detector = await create(this.cpuFirst ? 'GPU' : 'CPU');
    }
    if (gen !== this.startGeneration) { detector.close(); return; }
    this.landmarker = detector;
  }

  private closeHandWorker(): void {
    const worker = this.handWorker;
    this.handWorker = null;
    this.workerFrame = null;
    worker?.close();
  }

  private async fallbackFromWorker(worker: HandWorkerClient, gen: number): Promise<void> {
    if (gen !== this.startGeneration || this.handWorker !== worker) return;
    this.closeHandWorker();
    this.stopPolling();
    this.clearDataRecovery();
    const priorTime = this.lastVideoTime;
    this.resetTracking('Recovering hand tracking');
    this.lastVideoTime = priorTime; // a stalled capture is not a new observation
    this.captureBudget.reduceForRecovery();
    // Clear held input immediately and try one lightweight worker restart before
    // risking main-thread inference while the 3D arena is rendering.
    this.setStatus('loading', 'Recovering hand tracking');
    if (gen !== this.startGeneration) return;
    if (!this.workerRecoveryAttempted && canUseHandWorker()) {
      this.workerRecoveryAttempted = true;
      try {
        const replacement = HandWorkerClient.create(30000);
        this.handWorker = replacement;
        await replacement.start(true);
        if (gen !== this.startGeneration) { replacement.close(); return; }
      } catch {
        if (gen !== this.startGeneration) return;
        this.closeHandWorker();
      }
    }
    try {
      if (!this.handWorker) await startupDeadline(this.initMainDetector(gen, 'Recovering hand tracking'), 'detector');
      if (gen !== this.startGeneration) return;
      this.lastGoodFrameMs = this.lastResultArrivalMs = performance.now();
      this.setStatus('active', 'Ready');
      if (gen === this.startGeneration) this.startPolling();
    } catch {
      if (gen === this.startGeneration) this.failCamera('error', 'Hand AI unavailable — retry');
    }
  }

  /** Same adaptive, aspect-preserving input budget on browsers where a
   * worker cannot run. The resized frame remains local and is never logged. */
  private mainCaptureFrame(): HTMLVideoElement | HTMLCanvasElement {
    const video = this.video;
    const {width,height}=handBitmapSize(video.videoWidth,video.videoHeight,this.captureBudget.maxEdge);
    if (width === video.videoWidth && height === video.videoHeight) return video;
    if (!this.mainCaptureCanvas) {
      this.mainCaptureCanvas = document.createElement('canvas');
      this.mainCaptureCtx = this.mainCaptureCanvas.getContext('2d');
    }
    const canvas = this.mainCaptureCanvas;
    if (!this.mainCaptureCtx) return video;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    this.mainCaptureCtx.drawImage(video, 0, 0, width, height);
    return canvas;
  }

  private failCamera(status: CameraStatus, label: string): void {
    this.startGeneration++;
    this.stopPolling();
    this.closeHandWorker();
    this.stopStreamOnly();
    this.clearDataRecovery();
    this.resetTracking(label);
    this.setStatus(status, label);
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

  private startPolling(): void {
    this.stopPolling();
    // Poll at camera cadence; a worker still owns at most one outstanding frame.
    this.pollTimer = window.setInterval(() => this.processFrame(), this.handWorker?33:45);
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private stopStreamOnly(): void {
    if (this.stream) {
      if (this.streamEnded) this.stream.getVideoTracks().forEach(t => t.removeEventListener('ended', this.streamEnded!));
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.streamEnded = null;
    this.video.srcObject = null;
    this.mainCaptureCanvas = null;
    this.mainCaptureCtx = null;
  }

  public stop(): void {
    this.startGeneration++;
    this.stopPolling();
    this.closeHandWorker();
    this.stopStreamOnly();
    this.clearDataRecovery();
    this.resetTracking('Camera Off');
    this.setStatus('off', 'Camera Off');
  }

  private clearDataRecovery(): void {
    this.dataRecoverySince = null;
  }

  /** Keep polling local capture while neutralizing stale controls.
   * Successful slow/empty results are not disconnected cameras. */
  private waitForFreshData(now: number, inFlight = false): void {
    const first = this.dataRecoverySince === null;
    if (first) this.dataRecoverySince = now;
    const priorTime = this.lastVideoTime;
    const priorPunchTime = this.lastPunchTime;
    const priorKickLatch = this.kickPoseLatched, priorKickSide = this.kickLatchedSide;
    const priorSpecialLatch = this.specialPoseLatched;
    // Old held controls expire immediately. If a new capture is genuinely
    // in flight, keep only the previous motion sample for timestamp-checked
    // comparison. A late/empty result or a >400ms sample gap cannot strike.
    this.resetTracking('Waiting for camera frames', inFlight);
    this.lastPunchTime = priorPunchTime;
    // Losing camera samples is not an observed pose release. Reset timing
    // and identity as needed, but do not repeat an already latched action.
    this.kickPoseLatched = priorKickLatch; this.kickLatchedSide = priorKickSide;
    this.specialPoseLatched = priorSpecialLatch;
    this.lastVideoTime = priorTime;
    // Set recovery state before telemetry/status callbacks, so even training
    // (which normally allows no hands) cannot consume an old ready action.
    if (first && this.status === 'active') this.setStatus('active', 'Waiting for camera frames');
    this.checkDataRecoveryDeadline(now);
  }

  /** A timely observation proves the running detector is alive. Entry to
   * a new fight still requires three hand observations via CameraReadiness;
   * an existing player should not lose three extra usable frames. */
  private noteFreshData(timestamp: number): void {
    if (!this.isDataRecovering() || !Number.isFinite(timestamp)) return;
    this.clearDataRecovery();
    this.setStatus('active', 'Ready');
  }

  private checkDataRecoveryDeadline(now: number): boolean {
    if (this.dataRecoverySince === null ||
        now - Math.max(this.dataRecoverySince, this.lastResultArrivalMs) < CAMERA_DATA_RECOVERY_LIMIT_MS) return false;
    this.failCamera('error', 'No fresh camera frames — retry');
    return true;
  }

  private resetTracking(label: string, preserveMotion = false): void {
    if (!preserveMotion) {
      this.handIdentity.reset();
      this.prevHands.clear();
    }
    this.displayLandmarks.clear();
    this.lastDisplayFrameMs = 0;
    this.lastVideoTime = -1;
    this.holdLabel = '';
    this.holdLabelUntil = 0;
    this.lastPunchTime = performance.now();
    if (!preserveMotion) {
      this.kickPoseSince = null;
      this.kickPoseLatched = false;
      this.kickHeldSide = this.kickLatchedSide = null;
      this.specialPoseSince = null;
      this.specialPoseLatched = false;
    }
    this.lastLumaSampleMs = 0;
    this.frameLuma = 0.5;
    this.lastGoodFrameMs = 0;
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
      timestamp: performance.now(),
    };
    this.pipCtx?.clearRect(0, 0, this.pipCanvas?.width ?? 0, this.pipCanvas?.height ?? 0);
    this.lumaCtx?.clearRect(0, 0, this.lumaCanvas.width, this.lumaCanvas.height);
    this.onFingertips?.(null, null, MoveType.NONE);
    this.rigObservation?.({capturedAt:performance.now(),left:null,right:null});
    this.onTelemetry?.(this.lastSnapshot);
  }

  /**
   * Tilt-invariant 3D finger-curl pose classification driven by user calibration thresholds.
   */
  private classifyPose(lm: NormalizedLandmark[]): { pose: HandPose; curlRatio: number; curls: number[]; kick?: boolean } {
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
    const fingers: Array<'curl' | 'extend' | 'unknown'> = [];
    const ratios: number[] = [];
    for (let i = 0; i < 4; i++) {
      const tipDist = dist3(lm[tips[i]], wrist);
      const pipDist = Math.max(0.01, dist3(lm[pips[i]], wrist));
      const mcpDist = Math.max(0.01, dist3(lm[mcps[i]], wrist));
      ratios.push(tipDist / pipDist);
      // Joint directions provide a second view when a fist points into
      // the camera and wrist-to-tip distances become foreshortened.
      const m = lm[mcps[i]], p = lm[pips[i]], t = lm[tips[i]];
      const a = [p.x - m.x, p.y - m.y, (p.z - m.z) * 0.65];
      const b = [t.x - p.x, t.y - p.y, (t.z - p.z) * 0.65];
      const denom = Math.hypot(...a) * Math.hypot(...b);
      const cosine = denom > 0.0001 ? a.reduce((sum, v, j) => sum + v * b[j], 0) / denom : null;
      const radiallyCurled = tipDist < pipDist * fistThr || tipDist < mcpDist * fistMcpThr;
      const radiallyExtended = tipDist > pipDist * palmThr && tipDist > mcpDist * palmMcpThr;
      if (radiallyCurled || (cosine !== null && cosine < 0.05 && !radiallyExtended)) {
        curled++; fingers.push('curl');
      } else if (radiallyExtended || (cosine !== null && cosine > 0.75 && tipDist >= pipDist * palmThr)) {
        extended++; fingers.push('extend');
      } else fingers.push('unknown');
    }

    const ta=lm[2], tb=lm[3], tc=lm[4];
    const u=[tb.x-ta.x,tb.y-ta.y,(tb.z-ta.z)*0.65];
    const v=[tc.x-tb.x,tc.y-tb.y,(tc.z-tb.z)*0.65];
    const thumbDenom=Math.hypot(...u)*Math.hypot(...v);
    const thumb=thumbDenom>0.0001?Math.round(Math.max(0,Math.min(1,(1-u.reduce((sum,x,i)=>sum+x*v[i],0)/thumbDenom)*1.7))*100)/100:0.5;
    const curls=[thumb,...fingers.map(f=>f==='curl'?0.9:f==='extend'?0.1:0.5)];
    ratios.sort((a, b) => a - b);
    // Average of the two middle fingers gives a stable curl reading for calibration UI
    const curlRatio = (ratios[1] + ratios[2]) * 0.5;

    // V-sign: index and middle extended, ring and little finger curled.
    // Thumb position is irrelevant. Never classify the V as a fist.
    if (fingers[0] === 'extend' && fingers[1] === 'extend' && fingers[2] === 'curl' && fingers[3] === 'curl')
      return { pose: 'neutral', curlRatio, curls, kick: true };
    if (curled >= 3) return { pose: 'fist', curlRatio, curls: curls.map((v,i)=>i>0&&v===0.5?0.8:v) };
    if (extended >= 3) return { pose: 'palm', curlRatio, curls: curls.map((v,i)=>i>0&&v===0.5?0.2:v) };
    // Fallback for straight-on foreshortened fists: tips tucked close to palm center
    const palmSize = Math.max(0.04, dist3(lm[9], wrist));
    let nearPalm = 0;
    for (let i = 0; i < 4; i++) {
      if (dist3(lm[tips[i]], lm[9]) < palmSize * (0.85 * (fistThr / 1.07))) nearPalm++;
    }
    if (nearPalm >= 3 || (curled >= 2 && extended === 0 && nearPalm >= 2)) return { pose: 'fist', curlRatio, curls: curls.map((v,i)=>i>0&&v===0.5?0.8:v) };
    return { pose: 'neutral', curlRatio, curls };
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

  private processFrame(): void {
    const now = performance.now();
    if (this.status !== 'active') return;
    // Frozen frames or repeated inference errors must never hold a gesture.
    if (this.checkDataRecoveryDeadline(now)) return;
    if (this.lastGoodFrameMs > 0 && now - this.lastGoodFrameMs > CAMERA_FRAME_MAX_AGE_MS) {
      this.waitForFreshData(now, this.workerFrame !== null);
    }
    if (
      this.status !== 'active' ||
      (!this.landmarker && !this.handWorker) ||
      this.workerFrame || now<this.nextCaptureAt ||
      this.video.readyState < 2 ||
      this.video.videoWidth === 0
    ) {
      return;
    }

    if (this.lastVideoTime >= 0 && this.video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.video.currentTime;
    // Pixel readback is only needed for the explicit lighting diagnostic.
    if (this.calibrationOverlay) this.sampleFrameLuma(now);

    if (this.handWorker) {
      const worker = this.handWorker, gen = this.startGeneration;
      const ticket = {capturedAt:now};
      this.workerFrame = ticket;
      void this.processWorkerFrame(worker, gen, ticket, now);
      return;
    }
    let result;
    try {
      result = this.landmarker!.detectForVideo(this.mainCaptureFrame(), now);
    } catch {
      return;
    } finally {
      this.captureBudget.observe(Math.max(performance.now() - now, this.lastGoodFrameMs > 0 ? now - this.lastGoodFrameMs : 0));
    }

    this.applyReading(result, now);
  }

  private async processWorkerFrame(worker: HandWorkerClient, gen:number, ticket:object, now:number):Promise<void> {
    const current = () => gen === this.startGeneration && this.handWorker === worker &&
      this.workerFrame === ticket && this.status === 'active';
    try {
      const bitmap = await captureHandBitmap(this.video, 5000, this.captureBudget.maxEdge);
      if (!current()) { bitmap.close(); return; }
      if (performance.now() - now > CAMERA_FRAME_MAX_AGE_MS) {
        const arrived = performance.now();
        this.recordTiming(now, arrived);
        this.lastRawHands = null;
        this.addReadingTiming(now, arrived, 0, 0);
        this.captureBudget.observe(Math.max(this.lastProcessingMs, this.lastCadenceMs));
        bitmap.close();
        this.waitForFreshData(arrived);
        return;
      }
      const result = await worker.detect(bitmap, now);
      if (current()) {
        this.captureBudget.observe(Math.max(performance.now() - now, this.lastGoodFrameMs > 0 ? now - this.lastGoodFrameMs : 0));
        this.applyReading(result, now);
      }
    } catch (error) {
      if (current()) {
        console.warn('Hand worker recovering:', error instanceof Error ? error.message : 'capture failed');
        await this.fallbackFromWorker(worker,gen);
      }
    } finally {
      if (this.workerFrame === ticket) {
        this.workerFrame=null;
        if(gen===this.startGeneration&&this.handWorker===worker&&this.status==='active'){
          if(Math.max(this.lastProcessingMs,this.lastCadenceMs)>=180){
            // Leave one render opportunity between slow inference jobs. This
            // stops the camera worker and a new expensive draw from repeatedly
            // competing from the same instant. Watchdog takes the newest frame.
            this.nextCaptureAt=performance.now()+18;
          }else if(this.video.currentTime!==this.lastVideoTime){
            queueMicrotask(()=>{if(gen===this.startGeneration&&this.handWorker===worker)this.processFrame();});
          }
        }
      }
    }
  }

  private applyReading(result: HandReading, now:number):void {
    // Both worker and synchronous inference may stall on a slow device. Never emit an attack
    // or readiness observation from a result that is already stale.
    const arrived = performance.now();
    // A completed inference (even an empty or late one) proves liveness.
    // It never extends the independent permission to use stale landmarks.
    this.recordTiming(now, arrived);
    this.lastRawHands = result.landmarks.length;
    this.lastResultArrivalMs = arrived;
    if (arrived - now > CAMERA_FRAME_MAX_AGE_MS) {
      this.addReadingTiming(now, arrived, result.landmarks.length, 0);
      this.waitForFreshData(arrived);
      return;
    }
    const gen = this.startGeneration;
    this.noteFreshData(now);
    // A readiness callback may cancel capture (for instance when hidden).
    if (this.status !== 'active' || gen !== this.startGeneration) return;
    this.lastGoodFrameMs = now;
    const assigned = this.handIdentity.update(result, now);
    this.addReadingTiming(now, arrived, result.landmarks.length, assigned.length);

    const displayDt = this.lastDisplayFrameMs > 0
      ? Math.min(0.1, Math.max(0.001, (now - this.lastDisplayFrameMs) / 1000))
      : 1 / 30;
    this.lastDisplayFrameMs = now;
    const displayBlend = 1 - Math.exp(-displayDt * 28);
    const displayAssigned = assigned.map(({ side, lm, continuous }) => {
      const previous = continuous ? this.displayLandmarks.get(side) : undefined;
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

    const seenSides = new Set<'Left' | 'Right'>();
    let leftSpeed = 0;
    let rightSpeed = 0;
    let leftRelScaleVel = 0;
    let rightRelScaleVel = 0;
    let leftZVel = 0;
    let rightZVel = 0;
    let leftLm: NormalizedLandmark[] | null = null;
    let rightLm: NormalizedLandmark[] | null = null;
    let leftCurls: number[] | null = null;
    let rightCurls: number[] | null = null;
    let leftPose: HandPose = 'none';
    let rightPose: HandPose = 'none';
    let leftKick = false;
    let rightKick = false;
    let leftCurlRatio = 0;
    let rightCurlRatio = 0;
    let handScaleSum = 0;
    let handScaleCount = 0;

    for (const entry of assigned) {
      const { side, lm, continuous } = entry;
      seenSides.add(side);
      // Restore the earlier middle-knuckle control reference and
      // wrist-to-knuckle scale. Palm averaging remains useful for identity
      // assignment, but changing the gameplay anchor shifted the steering
      // center and damped the original stroke response.
      const cx = 1 - lm[9].x, cy = lm[9].y, cz = lm[9].z;
      const rawScale = Math.max(.03, Math.hypot(lm[9].x-lm[0].x,lm[9].y-lm[0].y,
        lm[17].x-lm[5].x,lm[17].y-lm[5].y));
      handScaleSum += rawScale;
      handScaleCount++;
      const prev = continuous ? this.prevHands.get(side) : undefined;

      let spd = 0;
      let relScVel = 0;
      let zVel = 0;
      let smoothedScale = rawScale;
      let smoothX = cx;
      let smoothY = cy;
      if (prev && now - prev.time <= MAX_CONTINUOUS_HAND_FRAME_MS) {
        const dt = Math.max(0.025, (now - prev.time) / 1000);
        const moveBlend = 1 - Math.exp(-dt * 18);
        smoothX = prev.x + (cx - prev.x) * moveBlend;
        smoothY = prev.y + (cy - prev.y) * moveBlend;
        smoothedScale = rawScale * 0.65 + prev.scale * 0.35;
        const moveDist = Math.hypot(cx - prev.rawX, cy - prev.rawY);
        // Ignore tiny pixel jitter without delaying a genuine quick gesture.
        spd = Math.max(0, moveDist - 0.003) / dt;
        // Raw apparent palm growth is strike evidence; smoothed scale delayed
        // thrusts, especially when the next valid frame arrives 200–350ms later.
        // A large observed growth can count as a thrust even at low cadence.
        const priorScale = Math.max(.04,prev.rawScale);
        const growth=(rawScale-prev.rawScale)/priorScale;
        const delta=Math.max(0,Math.abs(growth)-.025);
        relScVel=Math.sign(growth)*delta/dt;
        if(growth>=.10)relScVel=Math.max(relScVel,delta/.18);
        // Landmark Z is relative to the wrist, not a global camera-depth
        // measurement. Use it only as supporting evidence of growing scale.
        zVel = relScVel > 0.15 ? Math.max(0, prev.rawZ - cz - 0.004) / dt : 0;
      }
      const { pose, curlRatio, curls, kick } = this.classifyPose(lm);
      this.prevHands.set(side, {
        rawX: cx,
        rawY: cy,
        rawZ: cz,
        x: smoothX,
        y: smoothY,
        z: cz,
        scale: smoothedScale,
        rawScale,
        time: now,
      });

      if (side === 'Left') {
        leftLm = lm;
        leftCurls = curls;
        leftSpeed = spd;
        leftRelScaleVel = relScVel;
        leftZVel = zVel;
        leftPose = pose;
        leftKick = kick === true;
        leftCurlRatio = curlRatio;
      } else {
        rightLm = lm;
        rightCurls = curls;
        rightSpeed = spd;
        rightRelScaleVel = relScVel;
        rightZVel = zVel;
        rightPose = pose;
        rightKick = kick === true;
        rightCurlRatio = curlRatio;
      }
    }
    const avgHandScale = handScaleCount > 0 ? handScaleSum / handScaleCount : 0;
    const peakThrustVel = Math.max(0, leftRelScaleVel, rightRelScaleVel);

    // Prune stale histories for hands no longer visible
    for (const side of ['Left', 'Right'] as const) {
      if (!seenSides.has(side)) {
        this.prevHands.delete(side);
        this.displayLandmarks.delete(side);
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
    const leftPower = leftLm
      ? Math.max(
          0,
          leftSpeed / punchThreshold,
          leftRelScaleVel / relThrustThreshold,
          leftZVel / zThrustThreshold,
        )
      : 0;
    const rightPower = rightLm
      ? Math.max(
          0,
          rightSpeed / punchThreshold,
          rightRelScaleVel / relThrustThreshold,
          rightZVel / zThrustThreshold,
        )
      : 0;

    const cooldownOk = now - this.lastPunchTime > 250;

    let move = MoveType.NONE;
    let label = assigned.length === 0 ? 'Show Hands' : 'Stance';
    let isEdge = false;

    // Chest height varies with a landscape selfie camera's mounting angle.
    // Require both knuckles in the useful frame, not a fixed upper-half pose.
    const bothHigh =
      !!leftLm && !!rightLm && leftLm[9].y < 0.84 && rightLm[9].y < 0.84;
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
    const toMovementAxis = (offset: number): number => {
      const deadzone = 0.1;
      const magnitude = Math.abs(offset);
      return magnitude <= deadzone
        ? 0
        : Math.sign(offset) * Math.min(1, (magnitude - deadzone) / 0.28);
    };
    // A punch stance or V-sign must not also steer the entire fighter away
    // from the target. Keep open/neutral two-hand steering tolerant, as in
    // the earlier palm-driven control scheme.
    const canSteer=bothHandsTracked&&!handsClose&&!leftFist&&!rightFist&&!leftKick&&!rightKick;
    let moveX = canSteer ? toMovementAxis(palmCenterX - 0.5) : 0;
    let moveZ = canSteer ? toMovementAxis(0.56 - palmCenterY) : 0;

    const leftCanPunch =
      !!leftLm && !leftKick && leftFist && leftPower >= 0.85;
    const rightCanPunch =
      !!rightLm && !rightKick && rightFist && rightPower >= 0.85;

    // An ordinary jab can pass through the close-hands zone. Guard and
    // special used to win before punch detection, so a visible fist could
    // never reach combat. A special is a deliberate, stationary two-fist
    // pose held briefly and fires once until the pose is released.
    const magicReady=this.specialAvailable();
    // Close fists at the chest are normal when standing farther from a
    // camera. Measure separation against hand size and distinguish them
    // from actually crossed/stacked wrists (which keep cross guard).
    const castSeparation = Math.max(.065, Math.min(.14, avgHandScale * .65));
    const castHorizontal = leftLm && rightLm ? Math.abs(leftLm[9].x - rightLm[9].x) : 0;
    const castVertical = leftLm && rightLm ? Math.abs(leftLm[9].y - rightLm[9].y) : 1;
    const uncrossed = !!leftLm && !!rightLm &&
      leftLm[9].x > rightLm[9].x && leftLm[0].x > rightLm[0].x;
    const castGeometry = bothHigh && castHorizontal >= castSeparation &&
      castVertical <= Math.max(.12, avgHandScale * 1.4) &&
      castHorizontal >= castVertical * .8 && (!handsClose || uncrossed);
    const specialPose = magicReady && castGeometry && leftFist && rightFist;
    const specialQuiet = specialPose && !leftCanPunch && !rightCanPunch &&
      leftSpeed < .40 && rightSpeed < .40;
    const specialStill = specialQuiet && assigned.every(hand => hand.continuous);
    if (!specialPose) {
      this.specialPoseSince = null;
      // Missing camera observations and CSS/UI readiness are not release.
      // A clearly open/lowered hand or a verified crossed guard is.
      if ((leftLm && rightLm && handsClose && !uncrossed) ||
          (leftLm && (!leftFist || leftLm[9].y >= 0.84)) ||
          (rightLm && (!rightFist || rightLm[9].y >= 0.84))) this.specialPoseLatched = false;
    } else if (!specialQuiet) {
      this.specialPoseSince = null;
    } else if (!specialStill) {
      // Start a new timer after a missed/ambiguous sample. A single frame
      // can never complete the hold; the next must be a timely continuous
      // observation, including slower 300–400ms camera cadences.
      this.specialPoseSince = now;
    } else {
      this.specialPoseSince ??= now;
    }

    // One hand can request a kick with an unmistakable V-sign. No
    // requirement on height or the presence of a second hand. Hold for
    // 150ms of consecutive observations; a verified release rearms.
    const kickPose = leftKick || rightKick;
    const kickHand = leftKick ? 'Left' : 'Right';
    const kickContinuous = assigned.some(hand => hand.side === kickHand && hand.continuous);
    const kickStill = kickPose && kickContinuous;
    if ((this.kickLatchedSide === 'Left' && leftLm && !leftKick) ||
        (this.kickLatchedSide === 'Right' && rightLm && !rightKick)) {
      this.kickPoseLatched = false; this.kickLatchedSide = null;
    }
    if (!kickStill) {
      this.kickPoseSince = null; this.kickHeldSide = null;
    } else {
      if (this.kickHeldSide !== kickHand) this.kickPoseSince = null;
      this.kickHeldSide = kickHand;
      this.kickPoseSince ??= now;
      moveX = moveZ = 0;
      label = this.kickPoseLatched ? 'Release V-sign to repeat' : 'Hold V-sign · Kick';
    }
    const kickReady = kickStill && !this.kickPoseLatched &&
      this.kickPoseSince !== null && now - this.kickPoseSince >= 150;

    // Moving both fists together to get into a pose is common. Do not
    // convert it into a heavy attack, or into an arbitrary left/right jab.
    const pairedReposition = leftCanPunch && rightCanPunch &&
      Math.max(leftPower, rightPower) < 1.35 * Math.min(leftPower, rightPower);
    if (cooldownOk && kickReady) {
      move = MoveType.HEAVY_STRIKE;
      label = 'Kick / Heavy';
      this.kickPoseLatched = true; this.kickLatchedSide = kickHand;
      isEdge = true;
      this.lastPunchTime = now;
      this.holdLabel = 'KICK / HEAVY!';
      this.holdLabelUntil = now + 480;
    } else if (cooldownOk && !pairedReposition && leftCanPunch && (!rightCanPunch || leftPower >= rightPower)) {
      move = MoveType.LEFT_PUNCH;
      label = 'Left Punch';
      isEdge = true;
      this.lastPunchTime = now;
      this.holdLabel = 'Left Punch!';
      this.holdLabelUntil = now + 420;
    } else if (cooldownOk && !pairedReposition && rightCanPunch) {
      move = MoveType.RIGHT_PUNCH;
      label = 'Right Punch';
      isEdge = true;
      this.lastPunchTime = now;
      this.holdLabel = 'Right Punch!';
      this.holdLabelUntil = now + 420;
    } else if (specialStill && !this.specialPoseLatched && this.specialPoseSince !== null &&
        now - this.specialPoseSince >= 300 && cooldownOk) {
      move = MoveType.SPECIAL;
      label = 'SPECIAL!';
      isEdge = true;
      this.lastPunchTime = now;
      this.specialPoseLatched = true;
      this.holdLabel = 'SPECIAL!';
      this.holdLabelUntil = now + 520;
    } else if (kickPose || specialPose) {
      moveX = moveZ = 0;
      if (specialPose) label = this.specialPoseLatched ? 'Release fists to repeat' : 'Hold both fists still · Spell';
    } else if (handsClose) {
      move = MoveType.STRONG_GUARD;
      label = 'Cross Guard';
    } else if (bothPalms || (bothHandsTracked && !handsClose && Math.hypot(moveX, moveZ) > 0.10)) {
      // Let intentional two-hand steering win over a single open palm or
      // uncertain pose. Otherwise that incidental guard slows the player
      // from 2.9 to 0.6 units/sec even while trying to move.
      label = Math.hypot(moveX, moveZ) > 0.10 ? 'Move' : 'Open Palms';
    } else if (
      (leftOpen && !!leftLm && leftLm[9].y < 0.86) ||
      (rightOpen && !!rightLm && rightLm[9].y < 0.86)
    ) {
      move = MoveType.BLOCK;
      label = 'Block';
    }

    const displayLabel =
      move === MoveType.NONE && now < this.holdLabelUntil && this.holdLabel
        ? this.holdLabel
        : label;

    this.lastSnapshot = {
      move,
      label: displayLabel,
      moveX,
      moveZ,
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
      handsDetected: assigned.length,
      confidence: assigned.length > 0 ? 1 : 0,
      timestamp: now,
    };

    if (move !== MoveType.NONE) {
      this.onGesture(move, isEdge);
    }
    this.onTelemetry?.(this.lastSnapshot);

    const wrist=(lm:NormalizedLandmark[]|null)=>lm?[1-lm[0].x,lm[0].y]:null;
    this.rigObservation?.({capturedAt:now,left:wrist(leftLm),right:wrist(rightLm),leftCurls,rightCurls});
    if (this.onFingertips) {
      const tipIndices = [4, 8, 12, 16, 20];
      const mapTips = (lm: NormalizedLandmark[] | null, speed: number) =>
        lm
          ? tipIndices.map((idx) => ({
              x: 1 - lm[idx].x,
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

    // Show raw pixels only in the local, explicitly opened calibration view.
    // In matches the preview is a skeleton, never a face or room image.
    ctx.fillStyle = '#10131c';
    ctx.fillRect(0, 0, w, h);
    if (this.calibrationOverlay && this.video.readyState >= 2 && this.video.videoWidth > 0) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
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
        ctx.moveTo((1 - pa.x) * w, pa.y * h);
        ctx.lineTo((1 - pb.x) * w, pb.y * h);
      }
      ctx.stroke();

      // Draw pose indicator halo around palm center
      const px = (1 - lm[9].x) * w;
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
        ctx.arc((1 - pt.x) * w, pt.y * h, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Compact live pose badges at top corners
    ctx.font = 'bold 9px monospace';
    if (leftPose !== 'none') {
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(4, 4, 58, 14);
      ctx.fillStyle = leftPose === 'fist' ? '#5fb8ff' : leftPose === 'palm' ? '#38c29a' : '#d4c39c';
      ctx.fillText(`L:${leftPose.toUpperCase()}`, 8, 14);
    }
    if (rightPose !== 'none') {
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(w - 62, 4, 58, 14);
      ctx.fillStyle = rightPose === 'fist' ? '#ff7744' : rightPose === 'palm' ? '#38c29a' : '#d4c39c';
      ctx.fillText(`R:${rightPose.toUpperCase()}`, w - 58, 14);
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
    this.disposed = true;
    this.stop();
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }
  }
}
